// Private admin summary of COD. Never returns waybills, recipient data or API keys.
const {createCipheriv,createDecipheriv,hkdfSync,randomBytes}=require('node:crypto');
const NP='https://api.novaposhta.ua/v2.0/json/';
const ACCOUNT='Кодацька';
const SETTING='secret:finance.np_cod_v1';
const POST_CODES=new Set([2,3,4,5,6,7,8,41,42,101]);
class Unavailable extends Error {
  constructor(stage='configuration',detail={}){super(stage);this.stage=stage;this.detail=detail;}
}
class WrongAccount extends Error {}
const jsonString = v => v==null?'':String(v).trim();
function dates(now){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(p=>[p.type,p.value]));
  return [30,0].map(n=>new Date(Date.UTC(+parts.year,+parts.month-1,+parts.day-n)).toISOString().slice(0,10).split('-').reverse().join('.'));
}
function encryptionKey(serviceKey){
  return hkdfSync('sha256',Buffer.from(serviceKey),Buffer.from('ultera-home-settings/1'),Buffer.from(SETTING),32);
}
function seal(value,serviceKey){
  const iv=randomBytes(12),c=createCipheriv('aes-256-gcm',encryptionKey(serviceKey),iv);
  c.setAAD(Buffer.from(SETTING));
  const encrypted=Buffer.concat([c.update(value,'utf8'),c.final()]);
  return ['v1',iv.toString('base64url'),c.getAuthTag().toString('base64url'),encrypted.toString('base64url')].join('.');
}
function unseal(value,serviceKey){
  const [v,iv,tag,cipher,...extra]=String(value??'').split('.');
  if(v!=='v1'||extra.length||!cipher)throw new Error('Invalid sealed configuration');
  const c=createDecipheriv('aes-256-gcm',encryptionKey(serviceKey),Buffer.from(iv,'base64url'),{authTagLength:16});
  c.setAAD(Buffer.from(SETTING));c.setAuthTag(Buffer.from(tag,'base64url'));
  return Buffer.concat([c.update(Buffer.from(cipher,'base64url')),c.final()]).toString('utf8');
}
function isKey(key){return typeof key==='string'&&/^[a-zA-Z0-9_-]{20,128}$/.test(key);}
function cents(value){
  const m=/^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(jsonString(value));
  return m?Number(m[1])*100+Number((m[2]||'').padEnd(2,'0')):null;
}
function totalHint(info){
  const n=jsonString(info?.totalCount??info?.TotalCount??info?.total??info?.Total);
  return /^\d{1,8}$/.test(n)?Number(n):null;
}
// Nova Poshta can return a throttle as HTTP 200 with an error code.
const NP_THROTTLE='20000401501';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function npFetch(fetcher,key,model,method,props,deadline){
  const page=Number(props.Page)||1;
  let throttles=0,transientRetries=0;
  async function backoff(retryAfter){
    const delays=[1500,3200,6500];
    if(throttles>=delays.length)return false;
    const seconds=retryAfter==null?null:Number(retryAfter);
    const requested=Number.isFinite(seconds)&&seconds>=0?seconds*1000:null;
    const wait=Math.max(delays[throttles],requested??0);
    if(deadline-Date.now()<=wait+2300)return false;
    throttles++;
    await sleep(wait);
    return true;
  }
  while(true){
    const ms=Math.min(10500,deadline-Date.now());
    if(ms<1)throw new Unavailable('np_deadline',{page});
    let response;
    try{
      response=await fetcher(NP,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({apiKey:key,modelName:model,calledMethod:method,methodProperties:props}),signal:AbortSignal.timeout(ms)});
    }catch(err){
      if(transientRetries++===0&&deadline-Date.now()>3500)continue;
      throw new Unavailable(err?.name==='TimeoutError'||err?.name==='AbortError'?'np_timeout':'np_network',{page});
    }
    if(!response.ok){
      if(response.status===429){
        if(await backoff(response.headers?.get('Retry-After')))continue;
        throw new Unavailable('np_throttled',{page,status:429});
      }
      if(response.status>=500&&transientRetries++===0&&deadline-Date.now()>3500)continue;
      throw new Unavailable('np_http',{page,status:response.status});
    }
    let result;
    try{result=await response.json();}
    catch{throw new Unavailable('np_json',{page});}
    if(result?.success!==true||!Array.isArray(result.data)){
      const codes=Array.isArray(result?.errorCodes)?result.errorCodes.map(String).filter(x=>/^\d{1,12}$/.test(x)).slice(0,4):[];
      if(codes.includes(NP_THROTTLE)){
        if(await backoff(null))continue;
        throw new Unavailable('np_throttled',{page,codes});
      }
      throw new Unavailable('np_rejected',{page,codes});
    }
    return result;
  }
}
async function verifyAccount(fetcher,key,deadline){
  const d=await npFetch(fetcher,key,'Counterparty','getCounterparties',{CounterpartyProperty:'Sender',Page:'1'},deadline);
  const matched=d.data.some(r=>[r.LastName,r.Description,r.CounterpartyFullName].some(n=>/кодацьк[а-яіїєґ]*/iu.test(jsonString(n))));
  if(!matched)throw new WrongAccount();
}
async function calculate(fetcher,key,now,deadline=Date.now()+28000){
  const [from,to]=dates(now);
  const totals={work:{count:0,cents:0},post:{count:0,cents:0}};
  let expected=null,complete=false,missingAmount=0;
  const seen=new Set();
  for(let page=1;page<=40;page++){
    if(page>1&&deadline-Date.now()>3700)await sleep(1000);
    const {data,info}=await npFetch(fetcher,key,'InternetDocument','getDocumentList',
      {DateTimeFrom:from,DateTimeTo:to,GetFullList:'1',Page:String(page)},deadline);
    const hint=totalHint(info);
    if(hint!==null)expected=Math.max(expected??0,hint);
    if(!data.length){complete=expected===null||expected===seen.size;break;}
    const before=seen.size;
    for(const row of data){
      const id=jsonString(row?.IntDocNumber);
      if(!id||seen.has(id))continue;
      seen.add(id);
      const status=Number(row.StateId),bucket=status===1?totals.work:POST_CODES.has(status)?totals.post:null;
      if(!bucket)continue;
      const amount=cents(row.AfterpaymentOnGoodsCost);
      if(amount===null){missingAmount++;continue;}
      if(amount>0){bucket.count++;bucket.cents+=amount;}
    }
    if(expected!==null&&seen.size>=expected){complete=true;break;}
    if(seen.size===before)break;
  }
  if(!complete)throw new Unavailable('np_incomplete',{scanned:seen.size,expected});
  if(missingAmount)throw new Unavailable('np_missing_amount',{count:missingAmount,scanned:seen.size});
  return {account:ACCOUNT,from,to,scanned:seen.size,...totals};
}
function createHandler({fetcher=globalThis.fetch,env=process.env,now=()=>new Date()}={}){
  return async function npCod(req,res){
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    res.setHeader('Vary','Authorization');
    res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status,body)=>res.status(status).json(body);
    if(req.method!=='GET'&&req.method!=='POST'){res.setHeader('Allow','GET, POST');return send(405,{code:'METHOD'});}
    const token=/^Bearer ([^\s]{1,8192})$/.exec(req.headers.authorization||'')?.[1];
    if(!token)return send(401,{code:'AUTH'});
    if(env.ULTERA_FINANCE_ENABLED!=='1')return send(503,{code:'FINANCE_LOCKED'});
    const base=env.SUPABASE_URL?.replace(/\/$/,''),service=env.SUPABASE_SERVICE_ROLE_KEY;
    if(!base||!service)return send(503,{code:'FINANCE_LOCKED'});
    const bearer={apikey:service,Authorization:'Bearer '+service};
    const sb=(path,headers,extra={})=>fetcher(base+path,{redirect:'error',headers,signal:AbortSignal.timeout(6500),...extra});
    const settingsPath='/rest/v1/ulhome_settings';
    try{
      const auth=await sb('/auth/v1/user',{apikey:service,Authorization:'Bearer '+token});
      if(!auth.ok)return send(401,{code:'AUTH'});
      const user=await auth.json();
      if(!user.id||!user.email||!user.email_confirmed_at||user.is_anonymous)return send(403,{code:'ACCESS'});
      const admin=await sb('/rest/v1/ulhome_admins?'+new URLSearchParams({select:'email',email:'eq.'+user.email,limit:'1'}),bearer);
      if(!admin.ok)throw new Unavailable('admin_read',{status:admin.status});
      const allowed=await admin.json();
      if(!Array.isArray(allowed)||!allowed.some(a=>a.email===user.email))return send(403,{code:'ACCESS'});
      let key;
      if(req.method==='POST'){
        if(user.email.toLowerCase()!==(env.ULTERA_NP_OWNER_EMAIL||'ulteracompany@gmail.com').toLowerCase())return send(403,{code:'OWNER_REQUIRED'});
        if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||'')||Number(req.headers['content-length']||0)>2048)
          return send(400,{code:'INVALID_KEY'});
        const raw=typeof req.body==='string'?JSON.parse(req.body):req.body;
        key=typeof raw?.apiKey==='string'?raw.apiKey.trim():null;
        if(!isKey(key))return send(400,{code:'INVALID_KEY'});
      }else{
        const config=await sb(settingsPath+'?'+new URLSearchParams({select:'value',key:'eq.'+SETTING,limit:'1'}),bearer);
        if(!config.ok)throw new Unavailable('config_read',{status:config.status});
        const rows=await config.json();
        if(!Array.isArray(rows))throw new Unavailable('config_shape');
        if(!rows.length)return send(409,{code:'NOT_CONFIGURED'});
        try{key=unseal(rows[0].value,service);}
        catch{return send(409,{code:'RECONNECT'});}
        if(!isKey(key))return send(409,{code:'RECONNECT'});
      }
      const deadline=Date.now()+28000;
      if(req.method==='POST')await verifyAccount(fetcher,key,deadline);
      const snapshot=await calculate(fetcher,key,now(),deadline);
      if(req.method==='POST'){
        const write=await sb(settingsPath+'?on_conflict=key',{...bearer,'Content-Type':'application/json',Prefer:'resolution=merge-duplicates,return=minimal'},
          {method:'POST',body:JSON.stringify({key:SETTING,value:seal(key,service),updated_at:now().toISOString()})});
        if(!write.ok)throw new Unavailable('config_write',{status:write.status});
      }
      return send(200,{...snapshot,updatedAt:now().toISOString()});
    }catch(e){
      if(e instanceof WrongAccount)return send(422,{code:'WRONG_ACCOUNT'});
      // Diagnostics are deliberately stage-only: no raw error, credentials, waybills or amounts.
      console.warn('[np-cod-summary]',JSON.stringify(e instanceof Unavailable?{stage:e.stage,...e.detail}:{stage:'internal'}));
      return send(502,{code:'UNAVAILABLE'});
    }
  };
}
module.exports=createHandler();
module.exports.createHandler=createHandler;
module.exports.calculate=calculate;
module.exports.dates=dates;
