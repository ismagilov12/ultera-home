const assert=require('node:assert/strict');
const test=require('node:test');
const handler=require('../api/feed');
function item(xml,id){return [...xml.matchAll(/<item>[\s\S]+?<\/item>/g)].map(m=>m[0]).find(s=>s.includes('<g:id>'+id+'</g:id>'))||'';}
function field(xml,key){return xml.match(new RegExp('<g:'+key+'>(.*?)</g:'+key+'>'))?.[1]||'';}
test('advertises only the shop sizes for standard low Oreo, not a false EU 42',async()=>{
 const initial={...process.env},originalFetch=global.fetch;
 const low='924701650982',high='550020261103',control='809858137952';
 const product=(id,family,size_list)=>({id,uid:id,family,title:'Aganta',color_name:'Орео',price:'4290',price_old:'4490',size_list,
  sizes:[{price_old:'4490'}],description:'Тестовий опис.',photo:'https://ultera.in.ua/photos/test-approved.jpg',published:true,feed_enabled:true});
 const sizes=list=>list.map((eu,i)=>({eu,qty:i===9?'0':10}));
 const stock=sizes(['40','41','44','45','43','43']);stock.push({eu:'42',qty:0},{eu:'bad',qty:2});
 const products=[product(low,'Aganta',stock),product(high,'Aganta Thermo',sizes(['40','41','43','44','45'])),product(control,'Aganta',sizes(['43']))];
 process.env.SUPABASE_URL='https://fixture.invalid';process.env.SUPABASE_SERVICE_ROLE_KEY='fixture-not-a-secret';
 global.fetch=async url=>{
  const u=new URL(url);assert.equal(u.host,'fixture.invalid');
  return Response.json(u.pathname.endsWith('/ulhome_products')?products:[]);
 };
 let xml='';
 const render=async variant=>{
  xml='';const res={statusCode:200,setHeader(){},end(data){xml=data;}};
  await handler({method:'GET',query:variant?{variant}:{}},res);
  assert.equal(res.statusCode,200);return xml;
 };
 try{
  const normal=await render();
  const oreo=item(normal,low);
  assert.equal(field(oreo,'size'),'40,41,43,44,45');
  assert.equal(field(oreo,'availability'),'in stock');
  assert.equal(field(oreo,'price'),'4490.00 UAH');
  assert.equal(field(oreo,'sale_price'),'4290.00 UAH');
  assert.match(field(oreo,'link'),/924701650982/);
  assert.equal(field(item(normal,high),'size'),'40,41,43,44,45');
  assert.equal(field(item(normal,control),'size'),'40,41,42,43,44,45');
  // The separate winter SKU keeps the existing source and ordering.
  products[0].size_list=sizes(['40','41','44','45','43']);
  const winter=await render('airtex');
  assert.equal(field(item(winter,'airtex-winter-'+low),'size'),'40,41,44,45,43');
  products[0].size_list=[];
  const missing=item(await render(),low);
  assert.notEqual(missing,'');
  assert.equal(field(missing,'size'),'','missing data must not invent sizes');
 }finally{
  global.fetch=originalFetch;
  for(const k of ['SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY'])if(initial[k]===undefined)delete process.env[k];else process.env[k]=initial[k];
 }
});
