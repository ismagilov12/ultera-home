'use strict';

// Read-only, owner-only operating ledger. No financial data in scripts or client cache.
const TABLE='ulhome_finance_ledger';
const FIELDS='source_key,source_url,kind,status,occurred_on,paid_on,party,memo,amount_minor,paid_minor,currency,evidence_note';
const KINDS=new Set(['procurement']);
const STATUSES=new Set(['requested','paid','partial','unverified']);
const MAX_PAGE=400,MAX_ROWS=4000;
function validDate(value){
  if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const d=new Date(value+'T00:00:00Z');
  return Number.isFinite(+d)&&d.toISOString().slice(0,10)===value;
}
function amt(v){
  if(v==null||v==='')return null;
  if(typeof v==='string'&&!/^\d{1,12}$/.test(v))return null;
  const n=Number(v);
  return Number.isSafeInteger(n)&&n>=0&&n<=999999999999?n:null;
}
function dataRow(v){
  if(!v||!KINDS.has(v.kind)||!STATUSES.has(v.status)||!validDate(v.occurred_on)||!/^[A-Z]{3}$/.test(v.currency||''))return null;
  const paid=v.status==='paid'||v.status==='partial';
  const paidMinor=amt(v.paid_minor);
  if(paid&&(!validDate(v.paid_on)||!paidMinor))return null;
  const clean=(key,n)=>typeof v[key]==='string'?v[key].trim().slice(0,n):'';
  return {source_key:clean('source_key',180),source_url:clean('source_url',350),kind:v.kind,status:v.status,
    occurred_on:v.occurred_on,paid_on:paid?v.paid_on:null,party:clean('party',160),memo:clean('memo',500),
    amount_minor:amt(v.amount_minor),paid_minor:paid?paidMinor:null,currency:v.currency,evidence_note:clean('evidence_note',500)};
}
function makeHandler({fetcher=fetch,env=process.env}={}){
  return async function financeLedger(req,res){
    res.setHeader('Cache-Control','private, no-store, max-age=0');
    res.setHeader('Vary','Authorization');
    res.setHeader('X-Content-Type-Options','nosniff');
    const send=(status,body)=>res.status(status).json(body);
    if(req.method!=='GET'){res.setHeader('Allow','GET');return send(405,{code:'METHOD'});}
    const token=/^Bearer ([^\s]{1,8192})$/.exec(req.headers.authorization||'')?.[1];
    if(!token)return send(401,{code:'AUTH'});
    const base=env.SUPABASE_URL?.replace(/\/$/,''),service=env.SUPABASE_SERVICE_ROLE_KEY;
    if(env.ULTERA_FINANCE_ENABLED!=='1'||!base||!service)return send(503,{code:'FINANCE_LOCKED'});
    const owner=(env.ULTERA_FINANCE_OWNER_EMAIL||env.ULTERA_NP_OWNER_EMAIL||'ulteracompany@gmail.com').trim().toLowerCase();
    if(!owner)return send(503,{code:'FINANCE_LOCKED'});
    const supa=(path,headers)=>fetcher(base+path,{method:'GET',headers,redirect:'error',signal:AbortSignal.timeout(7000)});
    const bearer={apikey:service,Authorization:'Bearer '+service};
    try{
      const auth=await supa('/auth/v1/user',{apikey:service,Authorization:'Bearer '+token});
      if(auth.status===401||auth.status===403)return send(401,{code:'AUTH'});
      if(!auth.ok)throw new Error('AUTH_SERVICE');
      const user=await auth.json();
      if(!user.id||!user.email_confirmed_at||user.is_anonymous||typeof user.email!=='string'||user.email.toLowerCase()!==owner)
        return send(403,{code:'OWNER_REQUIRED'});
      const params=new URLSearchParams({select:'email',email:'eq.'+user.email,limit:'1'});
      const check=await supa('/rest/v1/ulhome_admins?'+params,bearer);
      if(!check.ok)throw new Error('ADMIN_SERVICE');
      const admin=await check.json();
      if(!Array.isArray(admin)||!admin.some(x=>x.email===user.email))return send(403,{code:'OWNER_REQUIRED'});
      const url=new URL(req.url,'https://ultera.in.ua');
      const from=url.searchParams.get('from'),to=url.searchParams.get('to');
      if(!validDate(from)||!validDate(to)||from>to||Date.parse(to)-Date.parse(from)>365*86400000)
        return send(400,{code:'DATE_RANGE'});
      const all=[];
      for(let offset=0;offset<=MAX_ROWS;offset+=MAX_PAGE){
        const q=new URLSearchParams({select:FIELDS,kind:'eq.procurement',or:'(and(occurred_on.gte.'+from+',occurred_on.lte.'+to+'),and(paid_on.gte.'+from+',paid_on.lte.'+to+'))',
          order:'occurred_on.desc,source_key.asc',offset:String(offset),limit:String(MAX_PAGE)});
        const request=await supa('/rest/v1/'+TABLE+'?'+q,bearer);
        if(!request.ok){
          const err=await request.json().catch(()=>null);
          if(request.status===404&&(err?.code==='42P01'||err?.code==='PGRST205'))return send(503,{code:'LEDGER_NOT_CONFIGURED'});
          throw new Error('LEDGER_SERVICE');
        }
        const block=await request.json();
        if(!Array.isArray(block)||block.length>MAX_PAGE)throw new Error('LEDGER_FORMAT');
        if(offset+block.length>MAX_ROWS)return send(422,{code:'NARROW_RANGE'});
        for(const item of block){
          const row=dataRow(item);
          if(!row||!row.source_key)throw new Error('LEDGER_ROW');
          all.push(row);
        }
        if(block.length<MAX_PAGE)break;
      }
      return send(200,{from,to,rows:all});
    }catch{
      return send(502,{code:'LEDGER_UNAVAILABLE'});
    }
  };
}
module.exports=makeHandler();
module.exports.makeHandler=makeHandler;
module.exports.validDate=validDate;
