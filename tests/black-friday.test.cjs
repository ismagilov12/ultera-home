const test = require('node:test');
const assert = require('node:assert/strict');
const order = require('../api/order');
const payment = require('../api/wayforpay');
const catalogue = require('../api/black-friday');
const arrivals = require('../lib/black-friday-nov23.cjs');

const pair = {uid:'bf26-07-slip-on-black-suede-42', title:'Сліпони', size:'42', qty:1, price:999, saleItem:true, promo_pct:30};
const regular = {uid:'regular', title:'Regular', size:'42', qty:1, price:2000};
const body = {num:'ULT-BF-abcd1234abcd1234', fio:'Fixture', phone:'fixture', payment:'card', promoCode:'SALE1'};
const reply = (data, status = 200) => new Response(JSON.stringify(data), {status});

function setup(t, upstream, clearancePrice = 1990) {
  for (const [key,value] of Object.entries({
    SUPABASE_URL:'https://store.example.invalid', SUPABASE_SERVICE_ROLE_KEY:'fixture',
    KEYCRM_TOKEN:'fixture', WAYFORPAY_MERCHANT:'fixture', WAYFORPAY_SECRET:'fixture', TURNSTILE_SECRET:''
  })) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  t.mock.method(globalThis, 'fetch', async (url, opts = {}) => {
    const path = new URL(url).pathname;
    if (path.endsWith('/check_and_increment_rate_limit')) return reply({allowed:true});
    if (path.endsWith('/compute_order_total')) {
      const input = JSON.parse(opts.body).p_items;
      const breakdown = input.map(line => {
        const campaignPrices = {'bfoffer-aganta-thermo-oreo':4890, 'bfoffer-hunk-thermo-black':4890,
          'bfoffer-aganta-aqva':3890, 'bfoffer-aganta-salvia':3890};
        const unit = campaignPrices[line.uid] ?? (arrivals.has(line.uid) ? clearancePrice : line.uid === pair.uid ? pair.price : regular.price);
        if (line.uid.startsWith('bf26-')) assert.equal(line.promo_pct,0);
        return {...line, unit_price:unit, line_total:unit*line.qty};
      });
      return reply({ok:true, breakdown, total:breakdown.reduce((n,line)=>n+line.line_total,0)});
    }
    return upstream(path,opts,url);
  });
}
async function invoke(handler, input) {
  const result = {setHeader(){}, status(code){ this.code = code; return this; }, json(data){ this.body = data; }};
  await handler({method:'POST',headers:{},body:input},result);
  return result;
}

test('campaign cards use the recorded insole length and season while stock remains keyed by EU size', async t => {
  setup(t, path => {
    if (path.endsWith('/ulhome_products')) return reply([
      {uid:'bf26-leo', title:'Hunk Leo', article:'ЮА 1', category:'ULTERA;Осінь', size_list:[{eu:'40',cm:'26'}]},
      {uid:'bf26-other', article:null, category:'Розпродаж', size_list:[{eu:'41'}]},
      {uid:'bf26-thermo', article:'Thermo', category:'ULTERA;Зима', price:4890, price_old:5600,
       size_list:[{eu:'40',cm:26},{eu:'41',cm:27},{eu:'45',cm:30}]},
      {uid:'bf26-unlisted', size_list:[{eu:'42'}]}
    ]);
    if (path.endsWith('/ulhome_sale_stock')) return reply([
      {uid:'bf26-leo',size:'40',qty:1},{uid:'bf26-other',size:'41',qty:0},
      {uid:'bf26-thermo',size:'40',qty:0},{uid:'bf26-thermo',size:'41',qty:1}
    ]);
    assert.fail(path);
  });
  const res = {setHeader(){}, status(code){ this.code=code; return this; }, json(body){ this.body=body; }};
  await catalogue({method:'GET'},res);
  assert.equal(res.code,200);
  assert.deepEqual(res.body.items.map(({size,cm,season,article,available})=>({size,cm,season,article,available})),[
    {size:'40',cm:26,season:'Осінь',article:'ЮА 1',available:true},
    {size:'41',cm:27,season:'Зима',article:'Thermo',available:true}
  ]);
  assert.deepEqual(res.body.items[1].variants,[{size:'41',cm:27,available:true}]);
  assert.equal(res.body.items[1].oldPrice,5600);
});

test('campaign catalogue adds production terms only to the four offers, preserving prices, seasons and sizes', async t => {
  const {offers} = require('../lib/black-friday-offers.cjs');
  const fulfillment = require('../assets/black-friday-fulfillment.js');
  const products = [...offers].flatMap(([uid, offer], i) => [
    {uid, title:uid, price:i<2?4890:3890, category:i<2?'ULTERA;Зима':'ULTERA;Весна-Осінь'},
    {uid:offer.source, published:true, size_list:offer.sizes.map(eu=>({eu, qty:9999}))}
  ]);
  products.push({uid:'bf26-winter-stock', price:1990, category:'ULTERA;Зима', size_list:[{eu:'42'}]});
  setup(t, path => {
    if (path.endsWith('/ulhome_products')) return reply(products);
    if (path.endsWith('/ulhome_sale_stock')) return reply([{uid:'bf26-winter-stock', size:'42', qty:1}]);
    assert.fail(path);
  });
  const res={setHeader(){},status(code){this.code=code;return this;},json(data){this.body=data;}};
  await catalogue({method:'GET'},res);
  assert.equal(res.code,200);
  assert.equal(res.body.items.length,5);
  for (const item of res.body.items.slice(0,4)) {
    assert.deepEqual(item.fulfillment,fulfillment.get(item.uid));
    assert.deepEqual(item.variants.map(v=>v.size),offers.get(item.uid).sizes);
    const original=products.find(p=>p.uid===item.uid);
    assert.equal(item.price,original.price);
    assert.equal(item.season,original.category.split(';')[1]);
    assert.equal(item.unlimited,true);
  }
  const stock=res.body.items[4];
  assert.equal('fulfillment' in stock,false);
  assert.equal(stock.unlimited,false);
  assert.equal(stock.price,1990);
  assert.equal(stock.season,'Зима');
  assert.deepEqual(stock.variants,[{size:'42',cm:null,available:true}]);
});

test('a new card exposes only its free sizes, with the original image and exact available quantities', async t => {
  const green=arrivals.get('bf26-n23-ua1-brf-pistachio'), red=arrivals.get('bf26-n23-ua10-bordeaux-39');
  const keds = require('../supabase/seed-black-friday-nov24.cjs').records.find(item => item.article === 'Кед 02');
  setup(t, path=>{
    if(path.endsWith('/ulhome_products')) return reply([green,red,keds].map(item=>({
      uid:item.uid, article:item.article, title:item.title, photo:item.photo, size_list:item.sizes, price:1990
    })));
    if(path.endsWith('/ulhome_sale_stock')) return reply([
      {uid:green.uid,size:'37',qty:0},{uid:green.uid,size:'40',qty:1},{uid:green.uid,size:'44',qty:1},
      {uid:red.uid,size:'39',qty:2},{uid:keds.uid,size:'40',qty:0},{uid:keds.uid,size:'41',qty:2}
    ]);
    assert.fail(path);
  });
  const res={setHeader(){},status(n){this.code=n;return this;},json(data){this.data=data;}};
  await catalogue({method:'GET'},res);
  assert.equal(res.code,200);
  const [first, second, newest]=res.data.items;
  assert.equal(first.batch,'nov23');
  assert.equal(first.price,1990);
  assert.equal(first.pairPhoto,green.original);
  assert.deepEqual(first.variants.map(v=>[v.size,v.cm,v.quantity]),[['40',26,1],['44',29,1]]);
  assert.deepEqual(second.variants.map(v=>[v.size,v.cm,v.quantity]),[['39',25.5,2]]);
  assert.equal(newest.batch,'nov24');
  assert.equal(newest.pairPhoto,'/photos/black-friday/nov24/pairs/ked02-black-leather.jpg');
  assert.deepEqual(newest.variants.map(v=>[v.size,v.cm,v.quantity]),[['41',27,2]]);
});

test('installments use the saved discounted order total and open only bank installment methods', async t => {
  let saved, crm, promoUses = 0, lookup;
  setup(t, (path, opts, url) => {
    if (path.endsWith('/ulhome_redeem_promo')) {
      promoUses++;
      return reply([{discount_pct: 12, remaining_uses: 0}]);
    }
    if (path.endsWith('/ulhome_orders')) {
      if (opts.method === 'POST') {
        saved = JSON.parse(opts.body);
        return reply([{id: saved.id, number: 42}]);
      }
      if (opts.method === 'PATCH') return reply({});
      lookup = new URL(url).searchParams;
      const matches = ['payment_ref','customer_phone','payment_method','payment_status']
        .every(field => lookup.get(field) === 'eq.' + saved[field]);
      return reply(matches ? [{total: saved.total}] : []);
    }
    if (path.endsWith('/ulhome_sale_stock_decrement')) return reply({changed: []});
    if (path === '/v1/order') { crm = JSON.parse(opts.body); return reply({id: 42}); }
    assert.fail(path);
  });
  const input = {...body, phone: '+380 00 000 00 00', payment: 'parts', promoCode: 'FIXTURE12', items: [pair, regular]};
  assert.equal((await invoke(order, input)).code, 200);
  assert.equal(saved.payment_status, 'pending');
  assert.equal(saved.payment_method, 'parts');
  assert.match(crm.manager_comment, /Оплата частинами/);
  assert.equal(saved.total, 2759);
  const request = {paymentMode: 'parts', orderReference: input.num, clientPhone: input.phone, amount: 200, paymentSystems: 'card'};
  const result = await invoke(payment, request);
  assert.equal(result.code, 200);
  const {formData, formHtml, chargedAmount} = result.body;
  assert.equal(chargedAmount, saved.total);
  assert.equal(formData.amount, '2759.00');
  assert.deepEqual(formData.productPrice, ['2759.00']);
  assert.equal(formData.defaultPaymentSystem, undefined);
  assert.deepEqual(formData.paymentSystems.split(';'), ['payPartsMono','payPartsPrivat','payParts','payPartsAbank','instantAbank','payPartsPumb','payPartsOtp','globusPlus']);
  assert.ok(!formHtml.includes('name="defaultPaymentSystem"'));
  assert.ok(formHtml.includes('name="paymentSystems" value="' + formData.paymentSystems + '"'));
  assert.equal((await invoke(payment, request)).body.chargedAmount, chargedAmount);
  assert.equal(promoUses, 1);
  assert.equal((await invoke(payment, {...request, clientPhone: '+380 00 000 00 01'})).code, 409);
  assert.equal((await invoke(payment, {...request, orderReference: 'ULT-unknown'})).code, 409);
  saved.payment_status = 'paid';
  assert.equal((await invoke(payment, request)).code, 409);
});

test('a card checkout uses the full amount and postal prepayment uses the deposit', async t => {
  setup(t, path => {
    if (path.endsWith('/ulhome_products')) return reply([regular]);
    assert.fail(path);
  });
  const request = {items: [regular], orderReference: 'ULT-payment-modes'};
  const card = await invoke(payment, {...request, paymentMode: 'card', paymentSystems: 'card;googlePay;applePay'});
  assert.equal(card.body.chargedAmount, 2000);
  assert.equal(card.body.formData.paymentSystems, 'card;googlePay;applePay');
  assert.equal(card.body.formData.defaultPaymentSystem, undefined);
  const postal = await invoke(payment, {...request, paymentMode: 'cod'});
  assert.equal(postal.body.chargedAmount, 200);
  assert.equal(postal.body.mode, 'cod-prepayment');
});

test('two burgundy pairs keep their fixed unit price in the order, CRM and card payment', async t => {
  const red=arrivals.get('bf26-n23-ua10-bordeaux-39');
  const line={uid:red.uid,title:red.title,size:'39',qty:2,price:1990,saleItem:true,promo_pct:30};
  let saved, crm;
  setup(t,(path,opts)=>{
    if(path.endsWith('/ulhome_orders')){
      if(opts.method==='PATCH') return reply({});
      saved=JSON.parse(opts.body);
      return reply([{id:saved.id,number:125}]);
    }
    if(path.endsWith('/ulhome_products')) return reply([red]);
    if(path==='/v1/order') {crm=JSON.parse(opts.body);return reply({id:125});}
    assert.fail(path);
  });
  const cart={...body,items:[line]};
  assert.equal((await invoke(order,cart)).code,200);
  assert.equal(saved.total,3980);
  assert.deepEqual(crm.products.map(p=>[p.price,p.quantity]),[[1990,2]]);
  const confirmation=await invoke(payment,{...cart,orderReference:body.num});
  assert.equal(confirmation.code,200);
  assert.equal(confirmation.body.chargedAmount,3980);
});

test('summer clearance uses the current server price in the saved order, CRM and payment, not the old cart price', async t => {
  const summer = arrivals.get('bf26-n23-ua1-mint-mesh');
  assert.ok(summer);
  const line = {uid:summer.uid, title:summer.title, size:'42', qty:2, price:1990, saleItem:true, promo_pct:30};
  let saved, crm;
  setup(t, (path, opts) => {
    if (path.endsWith('/ulhome_orders')) {
      if (opts.method === 'PATCH') return reply({});
      saved = JSON.parse(opts.body);
      return reply([{id:saved.id, number:126}]);
    }
    if (path.endsWith('/ulhome_products')) return reply([summer]);
    if (path === '/v1/order') {crm = JSON.parse(opts.body); return reply({id:126});}
    assert.fail(path);
  }, 1590);
  const cart = {...body, items:[line]};
  assert.equal((await invoke(order,cart)).code,200);
  assert.equal(saved.total,3180);
  assert.deepEqual(crm.products.map(p=>[p.price,p.quantity]),[[1590,2]]);
  assert.equal((await invoke(payment,{...cart,orderReference:body.num})).body.chargedAmount,3180);
});

test('a sold pair stops checkout before CRM and legacy deductions', async t => {
  const calls = [];
  setup(t, (path,opts) => {
    calls.push(path);
    if (path.endsWith('/ulhome_orders') && opts.method === 'POST') return reply({message:'black_friday_unavailable'},400);
    if (path.endsWith('/ulhome_orders')) return reply([]);
    assert.fail(path);
  });
  const result = await invoke(order,{...body,items:[pair]});
  assert.equal(result.code,409);
  assert.equal(result.body.code,'pair_unavailable');
  assert.deepEqual(calls,['/rest/v1/ulhome_orders','/rest/v1/ulhome_orders']);
});

test('all four unlimited offers keep their colour, eligible sizes and campaign price on retries', async t => {
  const oreo={uid:'bfoffer-aganta-thermo-oreo',size:'44',qty:2,price:4890,saleItem:true};
  const hunk={uid:'bfoffer-hunk-thermo-black',size:'45',qty:3,price:4890,saleItem:true};
  const aqva={uid:'bfoffer-aganta-aqva',size:'45',qty:1,price:3890,saleItem:true};
  const salvia={uid:'bfoffer-aganta-salvia',size:'40',qty:2,price:3890,saleItem:true};
  const sizes=['40','41','42','43','44','45'].map(eu=>({eu,qty:'9999'}));
  let saved, crm, orderWrites=0;
  setup(t,(path,opts)=>{
    if (path.endsWith('/ulhome_products')) return reply([
      {uid:'550020261103',published:true,size_list:sizes},{uid:'550020260917',published:true,size_list:sizes},
      {uid:'260203663062',published:true,size_list:sizes},{uid:'977627506822',published:true,size_list:sizes}
    ]);
    if (path.endsWith('/ulhome_orders')) {
      if (opts.method==='PATCH') return reply({});
      if (opts.method==='POST') {
        const incoming=JSON.parse(opts.body);
        if(saved) {
          assert.equal(incoming.id,saved.id);
          return reply({message:'duplicate key value violates unique constraint "ulhome_orders_pkey"'},409);
        }
        saved=incoming; orderWrites++; return reply([{id:incoming.id,number:324}]);
      }
      return reply([{...saved, number:324}]);
    }
    if(path==='/v1/order'){crm=JSON.parse(opts.body); return reply({id:324});}
    assert.fail(path);
  });
  const ineligible={...body,items:[{...oreo,size:'45'}]};
  assert.equal((await invoke(order,ineligible)).code,409);
  assert.equal((await invoke(payment,{...ineligible,orderReference:body.num})).code,409);
  assert.equal(orderWrites,0);
  const cart={...body,items:[oreo,hunk,aqva,salvia]};
  assert.equal((await invoke(order,cart)).code,200);
  assert.equal(saved.total,36120);
  assert.deepEqual(crm.products.map(x=>[x.sku,x.price,x.quantity]),[
    ['550020261103',4890,2],['550020260917',4890,3],['260203663062',3890,1],['977627506822',3890,2]
  ]);
  assert.equal((await invoke(order,cart)).body.supabase_order,324);
  assert.equal(orderWrites,1);
  const charge=await invoke(payment,{...cart,orderReference:body.num});
  assert.equal(charge.body.chargedAmount,36120);
  assert.deepEqual(charge.body.formData.productPrice,['4890.00','4890.00','3890.00','3890.00']);
});

test('a repeated campaign checkout recovers the same saved order', async t => {
  setup(t,(path,opts) => {
    assert.ok(path.endsWith('/ulhome_orders'));
    if(opts.method==='POST') return reply({message:'black_friday_unavailable'},400);
    return reply([{customer_phone:body.phone,payment_method:'card',items:[pair],total:999,number:123}]);
  });
  const result=await invoke(order,{...body,items:[pair]});
  assert.equal(result.code,200);
  assert.equal(result.body.supabase_order,123);
});

test('checkout, CRM and payment keep campaign price fixed in a mixed cart', async t => {
  let savedTotal, crmPrices, legacyUids;
  setup(t, (path,opts) => {
    if (path.endsWith('/ulhome_orders')) {
      if (opts.method==='PATCH') return reply({});
      savedTotal = JSON.parse(opts.body).total;
      return reply([{id:'fixture',number:123}]);
    }
    if (path.endsWith('/ulhome_sale_stock_decrement')) {
      legacyUids = JSON.parse(opts.body).p_items.map(x=>x.uid);
      return reply({changed:[]});
    }
    if (path==='/v1/order') {
      crmPrices=JSON.parse(opts.body).products.map(x=>x.price);
      return reply({id:123});
    }
    if (path.endsWith('/ulhome_products')) return reply([pair,regular]);
    assert.fail(path);
  });
  const input = {...body, items:[pair,regular]};
  const placed = await invoke(order,input);
  assert.equal(placed.code,200);
  assert.equal(savedTotal,2899);
  assert.deepEqual(crmPrices,[999,1900]);
  assert.deepEqual(legacyUids,[regular.uid]);
  const charged=await invoke(payment,{...input,orderReference:body.num});
  assert.equal(charged.code,200);
  assert.equal(charged.body.chargedAmount,2899);
  assert.deepEqual(charged.body.formData.productPrice,['999.00','1900.00']);
});

for (const failure of ['401','timeout','missing_key','invalid_success']) {
  test('saved ordinary checkout is accepted as pending after CRM '+failure, async t => {
    let crmCalls=0;
    setup(t,(path,opts)=>{
      if(path.endsWith('/ulhome_orders'))return reply([{id:'fixture',number:888}]);
      if(path.endsWith('/ulhome_sale_stock_decrement'))return reply({changed:[]});
      if(path==='/v1/order'){
        crmCalls++;assert.equal(JSON.parse(opts.body).source_uuid,'888');
        if(failure==='timeout')throw new Error('Simulated timeout');
        return reply({},failure==='401'?401:200);
      }
      assert.fail(path);
    });
    if(failure==='missing_key')delete process.env.KEYCRM_TOKEN;
    const result=await invoke(order,{...body,items:[regular]});
    assert.equal(result.code,200);assert.equal(result.body.keycrm_pending,true);
    assert.equal(result.body.supabase_order,888);assert.equal(result.body.authoritative_total,1900);
    assert.equal(crmCalls,failure==='missing_key'?0:1);
  });
}

test('unsaved ordinary checkout is never falsely accepted after CRM failure',async t=>{
  setup(t,(path,opts)=>{
    if(path.endsWith('/ulhome_orders'))return reply({message:'unavailable'},503);
    if(path.endsWith('/ulhome_sale_stock_decrement'))return reply({changed:[]});
    if(path==='/v1/order')return reply({},401);
    assert.fail(path);
  });
  const result=await invoke(order,{...body,items:[regular]});assert.equal(result.code,502);assert.equal(result.body.ok,false);
});
