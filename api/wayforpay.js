// api/wayforpay.js
// SEASON v9 (2026-08-28):
//   - [v9] FIX: season_id тепер доходить до compute_order_total. Раніше карткова
//          гілка рахувала суму без надбавки за осінню (Cordura) версію: items
//          пересобирались як {uid, qty, promo_pct} і сезон губився.
//          Сума надбавки зашита в RPC — з фронту приходить лише ознака.
// SECURITY v8 (2026-06-22):
//   - [v8] COD prepayment unified to 200₴ sitewide (was 500₴ for sneakers, 200₴ for tees).
//          Single env COD_PREPAYMENT_AMOUNT (default 200) now controls all COD orders.
// SECURITY v7 (2026-05-15):
//   - [v7] TEES COD prepayment: orders with any tee-* uid use 200₴ (env COD_PREPAYMENT_AMOUNT_TEES);
//          all other orders keep 500₴ (env COD_PREPAYMENT_AMOUNT). Backward compatible.
// SECURITY v6 (earlier):
//   - [v6] returnUrl now points at /api/wfp-return so WFP's POST-back doesn't
//          hit the static homepage and bounce with 405. /api/wfp-return
//          accepts POST/GET and 302-redirects to /?paid=1&order=...
// SECURITY v5 (earlier):
//   - [v5] PER-LINE PROMO: items[].promo_pct (e.g. Shape "second pair −30%") forwarded
//          to compute_order_total RPC. Backend now matches frontend cart total.
//          SALE1 (-5%) NO LONGER applies to lines with promo_pct>0 (no stacking).
// SECURITY v4 (earlier):
//   - [v4] promoCode hardcoded table: SALE1 → -5% pro-rata on card path; cod unchanged
// SECURITY v3 (earlier):
//   - CORS whitelist (ultera.in.ua + *.vercel.app)
//   - Rate limit 30 req/min по IP (Supabase RPC)
//   - СЕРВЕРНЫЙ пересчёт amount из ulhome_products
//   - Фронт присылает items: [{uid, qty, promo_pct?}]; legacy products через title-mapping
//   - formHtml для backwards-compat
//   - paymentMode === 'cod' → передплата фіксованої суми з env COD_PREPAYMENT_AMOUNT

const crypto = require('crypto');
const {isCampaign, validateOfferSizes} = require('../lib/black-friday-offers.cjs');

// [v4] Hardcoded promo codes — keep in sync with api/order.js
const PROMOS = { 'SALE1': 5, 'ULTERA10': 10 };

const ALLOWED_ORIGINS_EXACT = new Set([
  'https://ultera.in.ua',
  'https://www.ultera.in.ua',
  'https://ultera-home.vercel.app',
  'http://localhost:3000',
  'http://localhost:5173'
]);

function setCors(req, res) {
  const origin = req.headers.origin || '';
  const isAllowed = ALLOWED_ORIGINS_EXACT.has(origin) || origin.endsWith('.vercel.app');
  if (isAllowed) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  return isAllowed;
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (fwd) return String(fwd).split(',')[0].trim();
  return req.headers['x-real-ip'] || (req.socket && req.socket.remoteAddress) || 'unknown';
}

async function checkRateLimit(ip, endpoint, limit) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) return { allowed: true, skipped: true };
  try {
    const r = await fetch(supabaseUrl + '/rest/v1/rpc/check_and_increment_rate_limit', {
      method: 'POST',
      headers: {
        'apikey': supabaseKey,
        'Authorization': 'Bearer ' + supabaseKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ p_ip: ip, p_endpoint: endpoint, p_limit: limit })
    });
    if (!r.ok) return { allowed: true, skipped: true };
    return await r.json();
  } catch (e) { return { allowed: true, skipped: true }; }
}

async function computeAuthoritativeTotal(items) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) return { ok: false, error: 'Supabase not configured on server' };
  const r = await fetch(supabaseUrl + '/rest/v1/rpc/compute_order_total', {
    method: 'POST',
    headers: {
      'apikey': supabaseKey,
      'Authorization': 'Bearer ' + supabaseKey,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ p_items: items })
  });
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    return { ok: false, error: 'price RPC failed', detail: t };
  }
  return await r.json();
}

async function getProductNames(uids) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey || !uids.length) return {};
  try {
    const q = encodeURIComponent('(' + uids.map(u => '"' + u + '"').join(',') + ')');
    const r = await fetch(supabaseUrl + '/rest/v1/ulhome_products?uid=in.' + q + '&select=uid,title,color_name', {
      headers: { 'apikey': supabaseKey, 'Authorization': 'Bearer ' + supabaseKey }
    });
    if (!r.ok) return {};
    const rows = await r.json();
    const byUid = {};
    for (const row of rows) {
      const name = [row.title, row.color_name].filter(Boolean).join(' / ');
      byUid[row.uid] = name || row.title || row.uid;
    }
    return byUid;
  } catch (e) { return {}; }
}

async function deriveItemsFromLegacyProducts(products) {
  const supabaseUrl = process.env.SUPABASE_URL;
  const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseKey) return null;
  try {
    const r = await fetch(supabaseUrl + '/rest/v1/ulhome_products?select=uid,title,color_name&published=eq.true', {
      headers: { 'apikey': supabaseKey, 'Authorization': 'Bearer ' + supabaseKey }
    });
    if (!r.ok) return null;
    const rows = await r.json();
    const items = [];
    for (const p of products) {
      const name = String(p.name || '').toLowerCase().trim();
      let uid = null;
      for (const row of rows) {
        const t = String(row.title || '').toLowerCase().trim();
        if (t && name && (t === name || t.includes(name) || name.includes(t))) { uid = row.uid; break; }
      }
      if (!uid) return null;
      items.push({ uid, qty: parseInt(p.count || 1, 10) });
    }
    return items;
  } catch (e) { return null; }
}

// The order already includes the final price, redeemed promo codes and reserved stock.
async function savedInstallmentTotal(orderReference, phone) {
  const base = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!base || !key) throw new Error('Order store unavailable');
  const query = new URLSearchParams({
    select: 'total', payment_ref: 'eq.' + orderReference, customer_phone: 'eq.' + phone,
    payment_method: 'eq.parts', payment_status: 'eq.pending', limit: '2'
  });
  const response = await fetch(base + '/rest/v1/ulhome_orders?' + query, {
    headers: {apikey: key, Authorization: 'Bearer ' + key},
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Order lookup failed');
  const rows = await response.json();
  const total = rows.length === 1 ? Number(rows[0].total) : 0;
  return Number.isFinite(total) && total > 0 ? total : null;
}

module.exports = async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });

  const merchantAccount = process.env.WAYFORPAY_MERCHANT;
  const secretKey = process.env.WAYFORPAY_SECRET;
  const merchantDomainName = process.env.WAYFORPAY_DOMAIN || 'ultera.in.ua';
  if (!merchantAccount || !secretKey) return res.status(500).json({ error: 'Payment system not configured' });

  const ip = getClientIp(req);
  const rl = await checkRateLimit(ip, 'wayforpay', 30);
  if (!rl.allowed) {
    res.setHeader('Retry-After', String(rl.retry_after || 60));
    return res.status(429).json({ error: 'Too many requests', retry_after: rl.retry_after });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return res.status(400).json({ error: 'Invalid JSON body' }); }
  }
  body = body || {};

  const { orderReference, items, products, clientPhone } = body;
  const merchant = { merchantAccount, secretKey, merchantDomainName };
  const paymentMode = String(body.paymentMode || '').toLowerCase();
  const isCOD = paymentMode === 'cod';

  if (!orderReference || typeof orderReference !== 'string') return res.status(400).json({ error: 'orderReference is required' });

  if (paymentMode === 'parts') {
    if (typeof clientPhone !== 'string' || !clientPhone.trim()) return res.status(400).json({error: 'Order phone required'});
    let total;
    try {
      total = await savedInstallmentTotal(orderReference, clientPhone);
    } catch {
      return res.status(503).json({error: 'Не вдалося перевірити суму замовлення.'});
    }
    if (!total) return res.status(409).json({error: 'Замовлення для оплати частинами не знайдено.'});
    const amountStr = total.toFixed(2);
    return sendPaymentForm(res, body, merchant, {
      mode: 'parts', authoritativeAmount: total, amountStr, breakdown: [],
      productName: ['Замовлення ULTERA ' + orderReference], productCount: ['1'], productPrice: [amountStr]
    });
  }

  let resolvedItems = null;
  if (Array.isArray(items) && items.length > 0) {
    resolvedItems = items.map(it => {
      const pct = Number(it.promo_pct || 0);
      const safePct = Math.max(0, Math.min(90, pct));
      // season_id -> RPC. Autumn is already included in the catalog price.
      const seasonRaw = String(it.season_id || it.seasonId || '').trim().toLowerCase();
      const seasonLabel = String(it.season || '');
      const seasonId = seasonRaw || (/зим/i.test(seasonLabel) ? 'winter' : (/осін|весна/i.test(seasonLabel) ? 'autumn' : ''));
      return {
        uid: String(it.uid || ''),
        qty: Math.max(parseInt(it.qty || 1, 10), 1),
        size: it.size,
        promo_pct: isCampaign(it.uid) ? 0 : safePct,
        season_id: seasonId === 'winter' ? 'winter' : (seasonId === 'spring' || seasonId === 'autumn' ? 'autumn' : null)
      };
    });
  } else if (Array.isArray(products) && products.length > 0) {
    resolvedItems = await deriveItemsFromLegacyProducts(products);
    if (!resolvedItems) return res.status(400).json({ error: 'Legacy products could not be mapped to SKUs. Update frontend to send items: [{uid, qty}].' });
  } else {
    return res.status(400).json({ error: 'items or products array is required' });
  }

  try {
    const error=await validateOfferSizes(resolvedItems);
    if (error) return res.status(409).json({ok:false,error});
  } catch { return res.status(503).json({ok:false,error:'Не вдалося перевірити акційний розмір.'}); }
  const priceResult = await computeAuthoritativeTotal(resolvedItems);
  if (!priceResult.ok) return res.status(400).json({ error: priceResult.error || 'Price calculation failed', missing: priceResult.missing || null });
  const authoritativeAmount = Number(priceResult.total);
  if (!(authoritativeAmount > 0)) return res.status(400).json({ error: 'Computed amount is not positive' });

  let amountStr, productName, productCount, productPrice;
  if (isCOD) {
    // [v8 2026-06-22] COD prepayment unified to 200₴ sitewide (was 500₴ for sneakers, 200₴ tees).
    const codPrepayment = Number(process.env.COD_PREPAYMENT_AMOUNT || 200);
    if (!(codPrepayment > 0)) return res.status(500).json({ error: 'COD prepayment misconfigured' });
    if (codPrepayment > authoritativeAmount) {
      return res.status(400).json({
        error: 'Prepayment exceeds order total',
        detail: { prepayment: codPrepayment, total: authoritativeAmount }
      });
    }
    amountStr      = codPrepayment.toFixed(2);
    productName    = ['Передплата за замовлення ' + orderReference];
    productCount   = ['1'];
    productPrice   = [codPrepayment.toFixed(2)];
  } else {
    const promoCodeRaw = String(body.promoCode || '').toUpperCase().trim();
    const promoPct = (promoCodeRaw && PROMOS[promoCodeRaw]) || 0;
    const uids = resolvedItems.map(it => String(it.uid || ''));
    const names = await getProductNames(uids);
    productName  = [];
    productCount = [];
    productPrice = [];
    for (const line of priceResult.breakdown) {
      const baseName = names[line.uid] || line.uid;
      // [v9] показуємо версію в назві позиції, щоб клієнт бачив, за що надбавка
      const uplift = Number(line.season_uplift || 0);
      productName.push(uplift > 0 ? (baseName + ' / Зимові термо') : baseName);
      productCount.push(String(line.qty));
      let unit = Number(line.unit_price);
      const linePromoPct = Number(line.promo_pct || 0);
      if (promoPct > 0 && linePromoPct <= 0 && !isCampaign(line.uid)) {
        unit = Math.round(unit * (100 - promoPct)) / 100;
      }
      productPrice.push(unit.toFixed(2));
    }
    let discountedTotal = 0;
    priceResult.breakdown.forEach((line, i) => {
      discountedTotal += Number(productPrice[i]) * Number(productCount[i]);
    });
    amountStr = discountedTotal.toFixed(2);
  }

  return sendPaymentForm(res, body, merchant, {
    mode: isCOD ? 'cod-prepayment' : 'full', authoritativeAmount, amountStr,
    productName, productCount, productPrice, breakdown: priceResult.breakdown
  });
};

function sendPaymentForm(res, body, merchant, charge) {
  const {merchantAccount, secretKey, merchantDomainName} = merchant;
  const {orderReference, clientFirstName, clientLastName, clientEmail, clientPhone} = body;
  const {mode, authoritativeAmount, amountStr, productName, productCount, productPrice, breakdown} = charge;
  const orderDate = Math.floor(Date.now() / 1000);
  const currency = 'UAH';

  const signatureFields = [
    merchantAccount, merchantDomainName, orderReference, String(orderDate), amountStr, currency,
    ...productName, ...productCount, ...productPrice
  ];
  const merchantSignature = crypto.createHmac('md5', secretKey).update(signatureFields.join(';'), 'utf8').digest('hex');

  const base = 'https://' + merchantDomainName;
  const returnUrl = base + '/api/wfp-return?order=' + encodeURIComponent(orderReference);
  const serviceUrl = base + '/api/wayforpay-callback';

  const formData = {
    merchantAccount, merchantAuthType: 'SimpleSignature', merchantDomainName, merchantSignature,
    orderReference, orderDate: String(orderDate), amount: amountStr, currency,
    productName, productCount, productPrice,
    clientFirstName: clientFirstName || '', clientLastName: clientLastName || '',
    clientEmail: clientEmail || '', clientPhone: clientPhone || '',
    returnUrl, serviceUrl, language: 'UA'
  };

  // [v174] опційний фільтр платіжних методів для форми WayForPay.
  // Не входить у merchantSignature, тож підпис лишається валідним.
  const ALLOWED_PS = ['card', 'privat24', 'payParts', 'payPartsMono', 'payPartsKredit',
                      'googlePay', 'applePay', 'qrCode', 'masterPass', 'visaCheckout', 'credit', 'lpTerminal'];
  const psRaw = String(body.paymentSystems || '').trim();
  if (mode === 'parts') {
    // Let WayForPay present the banks enabled for this merchant. Do not force
    // monobank: a buyer may use another bank, or the merchant may not offer it.
    formData.paymentSystems = 'payPartsMono;payPartsPrivat;payParts;payPartsAbank;instantAbank;payPartsPumb;payPartsOtp;globusPlus';
  } else if (psRaw) {
    const ps = psRaw.split(';').map(s => s.trim()).filter(s => ALLOWED_PS.indexOf(s) !== -1);
    if (ps.length) formData.paymentSystems = ps.join(';');
  }

  const formHtml = buildAutoSubmitForm(formData);
  return res.status(200).json({
    ok: true,
    paymentUrl: 'https://secure.wayforpay.com/pay',
    formData, formHtml,
    authoritativeAmount,
    chargedAmount: Number(amountStr),
    mode,
    breakdown
  });
}

function buildAutoSubmitForm(data) {
  const inputs = [];
  for (const [key, val] of Object.entries(data)) {
    if (Array.isArray(val)) {
      for (const v of val) inputs.push('<input type="hidden" name="' + esc(key) + '[]" value="' + esc(v) + '">');
    } else {
      inputs.push('<input type="hidden" name="' + esc(key) + '" value="' + esc(val) + '">');
    }
  }
  return '<!DOCTYPE html><html lang="uk"><head><meta charset="utf-8"><title>Payment redirect</title><style>body{font-family:-apple-system,Inter,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#0c0c0c;color:#fff}.box{text-align:center;padding:40px}.spinner{width:40px;height:40px;border:3px solid #333;border-top-color:#fff;border-radius:50%;animation:spin 1s linear infinite;margin:0 auto 20px}@keyframes spin{to{transform:rotate(360deg)}}</style></head><body><div class="box"><div class="spinner"></div><div>Redirecting to WayForPay...</div></div><form id="wfp" method="POST" action="https://secure.wayforpay.com/pay" accept-charset="utf-8">' + inputs.join('') + '</form><script>document.getElementById("wfp").submit();</script></body></html>';
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
