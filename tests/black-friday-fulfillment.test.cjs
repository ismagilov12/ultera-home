const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const fulfillment = require('../assets/black-friday-fulfillment.js');
const compose = require('../lib/black-friday-page.cjs');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const shop = read('index.html');
const offerUids = ['bfoffer-aganta-thermo-oreo', 'bfoffer-hunk-thermo-black', 'bfoffer-aganta-aqva', 'bfoffer-aganta-salvia'];

test('only the four agreed campaign offers have the 10–12 day production term', () => {
  for (const uid of offerUids) {
    assert.deepEqual(fulfillment.get(uid), {
      type: 'made_to_order', productionDaysMin: 10, productionDaysMax: 12,
      label: 'Під замовлення', leadTime: 'Виготовлення 10–12 днів'
    });
    assert.match(fulfillment.cardHtml(uid), /Під замовлення.*Виготовлення 10–12 днів/);
    assert.match(fulfillment.cartHtml(uid), /Під замовлення.*Виготовлення 10–12 днів/);
  }
  for (const uid of ['550020261103', '550020260917', '260203663062', '977627506822',
    'bf26-winter-stock', 'bf26-summer-stock', 'bfoffer-unknown', 'insoles', null, '<script>']) {
    assert.equal(fulfillment.get(uid), null);
    assert.equal(fulfillment.cardHtml(uid), '');
    assert.equal(fulfillment.cartHtml(uid), '');
  }
});

test('browser and server share the same fulfillment source', () => {
  const browser = {};
  vm.runInNewContext(read('assets/black-friday-fulfillment.js'), browser);
  for (const uid of offerUids) {
    assert.equal(browser.ULTERA_BF_FULFILLMENT.cardHtml(uid), fulfillment.cardHtml(uid));
    assert.equal(browser.ULTERA_BF_FULFILLMENT.cartHtml(uid), fulfillment.cartHtml(uid));
  }
});

test('an older saved basket shows the term without changing titles, prices or warehouse lines', () => {
  const items = [
    {uid:'bfoffer-aganta-salvia', title:'Aganta Salvia', size:'42', qty:1, price:3890},
    {uid:'bf26-winter-stock', title:'Warehouse winter pair', size:'43', qty:1, price:1990}
  ];
  const before = JSON.stringify(items), elements = new Map();
  const get = id => {
    if (!elements.has(id)) elements.set(id, {style:{}, hidden:false, innerHTML:'', textContent:''});
    return elements.get(id);
  };
  const context = {
    CART: {items, refreshPrices(){}, count:()=>2, total:()=>5880},
    document: {getElementById:get}, window:{ULTERA_BF_FULFILLMENT:fulfillment},
    isCampaignPair:()=>true, campaignQtyLimit:item=>item.uid.startsWith('bf26-')?1:Infinity,
    itemPriceHtml:item=>item.price+' ₴', renderShapePromo(){}
  };
  const code = shop.slice(shop.indexOf('function renderCart(){'), shop.indexOf('function cartQty('));
  vm.runInNewContext(code+'\nrenderCart();', context);
  const html = get('cdList').innerHTML;
  assert.equal((html.match(/class="cd-item-fulfillment"/g)||[]).length, 1);
  assert.match(html, /Aganta Salvia/);
  assert.match(html, /Виготовлення 10–12 днів/);
  assert.match(html, /3890 ₴/);
  assert.match(html, /Warehouse winter pair/);
  assert.match(html, /1990 ₴/);
  assert.doesNotMatch(html.slice(html.indexOf('Warehouse winter pair')), /cd-item-fulfillment/);
  assert.equal(JSON.stringify(items), before);
});

test('listing, detail and basket display the term and mixed offers are not called in stock', () => {
  const client = read('assets/black-friday.js');
  assert.equal((client.match(/fulfillment\?\.cardHtml\(item.uid\)/g)||[]).length, 2);
  assert.match(client, /collection-title.*fulfillment\?\.get\(item.uid\).*Акційні пропозиції.*У наявності/);
  const page = compose(shop, read('templates/black-friday.html'));
  assert.equal((page.match(/src="\/assets\/black-friday-fulfillment.js/g)||[]).length, 1);
  // The native head follows the campaign head: this synchronous helper runs
  // during parsing, before the deferred campaign renderer and inline cart code.
  assert.match(page, /<script src="\/assets\/black-friday-fulfillment.js\?v=20261203"><\/script>/);
  assert.match(page, /<script src="\/assets\/black-friday.js\?v=dec03-fulfillment" defer>/);
  assert.ok(page.indexOf('black-friday-fulfillment.js') < page.indexOf('function renderCart(){'));
  assert.match(page, /black-friday\.js\?v=dec03-fulfillment/);
  assert.match(page, /black-friday\.css\?v=dec03-fulfillment/);
});
