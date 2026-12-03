(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.ULTERA_BF_FULFILLMENT = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  // Confirmed lead time for these campaign offers only, not warehouse pairs
  // or their separately priced counterparts in the regular catalogue.
  const uids = new Set([
    'bfoffer-aganta-thermo-oreo', 'bfoffer-hunk-thermo-black',
    'bfoffer-aganta-aqva', 'bfoffer-aganta-salvia'
  ]);
  const details = Object.freeze({
    type: 'made_to_order', productionDaysMin: 10, productionDaysMax: 12,
    label: 'Під замовлення', leadTime: 'Виготовлення 10–12 днів'
  });
  const get = uid => uids.has(uid) ? details : null;
  function cardHtml(uid) {
    const info = get(uid);
    return info ? '<p class="pair-fulfillment"><strong>'+info.label+'</strong><span>'+info.leadTime+'</span></p>' : '';
  }
  function cartHtml(uid) {
    const info = get(uid);
    return info ? '<div class="cd-item-fulfillment"><strong>'+info.label+'</strong><br>'+info.leadTime+'</div>' : '';
  }
  return {get, cardHtml, cartHtml};
});
