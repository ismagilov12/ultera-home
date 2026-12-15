'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');
const { describeOnlinePayment } = require('../lib/order-payment-status.cjs');

const total = 4290;
const event = (transaction_status, amount = total, currency = 'UAH') => ({ transaction_status, amount, currency });

test('a selected installment method is not a payment; no callback stays pending', () => {
  assert.equal(describeOnlinePayment([], total).state, 'pending');
  assert.equal(describeOnlinePayment(null, total).state, 'unavailable');
});
test('approval must match the order amount and currency; a transfer or hold is not settlement', () => {
  assert.equal(describeOnlinePayment([event('Approved', 200)], total).state, 'unavailable');
  assert.equal(describeOnlinePayment([event('Approved', total, 'USD')], total).state, 'unavailable');
  assert.equal(describeOnlinePayment([event('WaitingAuthComplete')], total).state, 'processing');
  assert.equal(describeOnlinePayment([event('Declined'), event('Approved')], total).state, 'paid');
});
test('failed, cancelled and refunded are not shown as paid', () => {
  for (const [status, state] of [['Declined', 'failed'], ['Expired', 'failed'], ['Voided', 'cancelled'], ['Refunded', 'refund'], ['RefundInProcessing', 'refund']]) {
    const events = [event(status, status.startsWith('Refund') ? 200 : total)];
    if (state === 'refund' || state === 'cancelled') events.push(event('Approved'));
    assert.equal(describeOnlinePayment(events, total).state, state);
  }
});

function loadTrackingPage(query) {
  const html = readFileSync(require('node:path').join(__dirname, '../order.html'), 'utf8');
  const script = html.match(/<script>\s*([\s\S]*?)<\/script>/)[1];
  const elements = {};
  function element() {
    return {
      textContent: '', className: '', innerHTML: '',
      classList: { add() {}, remove() {}, toggle() {} },
      appendChild() {}, addEventListener() {}
    };
  }
  const el = id => elements[id] ||= element();
  let render;
  const inject = script.replace('  var loading = false;', '  expose(render);\n  var loading = false;');
  vm.runInNewContext(inject, {
    document: { getElementById: el, createElement: element }, location: { search: query },
    URLSearchParams, localStorage: { getItem() { return null; } }, expose(fn) { render = fn; }
  });
  return { el, render };
}
test('return hint never supplies confirmation; verified API renders method and status separately', () => {
  const { el, render } = loadTrackingPage('?ref=ULT-TEST&paid=1');
  assert.doesNotMatch(el('payBanner').textContent, /отримано|підтвердив/);
  const base = { number: 7718, status: { label: 'Прийнято', stage: 1 } };
  render({ ...base, payment: { label: 'Оплата частинами', confirmation: describeOnlinePayment([], total) } });
  assert.equal(el('rPay').textContent, 'Оплата частинами');
  assert.equal(el('rPayStatus').textContent, 'Очікує оплати');
  render({ ...base, payment: { label: 'Оплата частинами', confirmation: describeOnlinePayment([event('Approved')], total) } });
  assert.equal(el('rPayStatus').textContent, 'Оплату підтверджено');
  assert.equal(el('payBanner').className, 'banner ok');
  render({ ...base, payment: { label: 'Накладений платіж', confirmation: null } });
  assert.equal(el('rPayStatus').textContent, '');
  assert.equal(el('payBanner').textContent, '');
});

test('order API reads only minimal provider evidence after verifying customer and skips COD', async () => {
  const path = require('node:path').join(__dirname, '../api/order-status.js');
  process.env.SUPABASE_URL = 'https://db.invalid';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-only';
  const saved = global.fetch;
  const calls = [];
  let method = 'parts', evidence = [event('Approved')], dbStatus = 200;
  global.fetch = async (input) => {
    const url = new URL(input);
    calls.push(url);
    if (url.pathname.endsWith('/check_and_increment_rate_limit')) return Response.json({ allowed: true });
    if (url.pathname.endsWith('/ulhome_orders')) return Response.json([{ total, payment_method: method, payment_status: 'pending', customer_phone: '+380501112233' }]);
    if (url.pathname.endsWith('/wayforpay_events')) return Response.json(evidence, {status: dbStatus});
    return Response.json([]);
  };
  const handler = require(path);
  async function get(phone) {
    const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(body) { return { code: this.code, body }; } };
    return handler({ method: 'GET', headers: {}, query: { ref: 'ULT-LOCAL-T7718', phone } }, res);
  }
  try {
    assert.equal((await get('0509999999')).code, 403);
    assert.equal(calls.some(u => u.pathname.endsWith('/wayforpay_events')), false);
    const approved = await get('0501112233');
    assert.equal(approved.body.payment.confirmation.state, 'paid');
    const provider = calls.find(u => u.pathname.endsWith('/wayforpay_events'));
    assert.equal(provider.searchParams.get('order_ref'), 'eq.ULT-LOCAL-T7718');
    assert.equal(provider.searchParams.get('select'), 'transaction_status,amount,currency');
    evidence = [];
    assert.equal((await get('0501112233')).body.payment.confirmation.state, 'pending');
    dbStatus = 503;
    assert.equal((await get('0501112233')).body.payment.confirmation.state, 'unavailable');
    const count = calls.filter(u => u.pathname.endsWith('/wayforpay_events')).length;
    method = 'np';
    const cod = await get('0501112233');
    assert.equal(cod.body.payment.confirmation, null);
    assert.equal(calls.filter(u => u.pathname.endsWith('/wayforpay_events')).length, count);
  } finally {
    global.fetch = saved;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  }
});
