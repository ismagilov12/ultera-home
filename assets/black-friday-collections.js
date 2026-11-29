(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BFClearanceCollections = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const groups = [
    {key:'41-42', label:'EU 41–42', sizes:['41','42']},
    {key:'37-40', label:'EU 37–40', sizes:['37','38','39','40']},
    {key:'44', label:'EU 44', sizes:['44']}
  ];
  const stock = item => !item.unlimited && String(item.uid || '').startsWith('bf26-');
  const normalize = key => groups.some(group => group.key === key) ? key : '';
  const plural = new Intl.PluralRules('uk-UA');
  const pairLabel = count => count + ' ' + ({one:'пара',few:'пари'}[plural.select(count)] || 'пар');
  function visibleVariants(item, key = '', size = '') {
    const group = groups.find(group => group.key === key);
    if (group && !stock(item)) return [];
    return (item.variants || [item]).filter(variant => variant.available &&
      (!group || group.sizes.includes(String(variant.size))) &&
      (!size || String(variant.size) === String(size)));
  }
  function pairCount(items, key = '', size = '') {
    return items.filter(stock).reduce((sum, item) => sum + visibleVariants(item, key, size)
      .reduce((count, variant) => count + (variant.quantity == null ? 1 : Math.max(0, Number(variant.quantity) || 0)), 0), 0);
  }
  function selection(items, key = '', size = '') {
    return items.filter(item => visibleVariants(item, key, size).length > 0);
  }
  return {groups, stock, normalize, visibleVariants, pairCount, pairLabel, selection};
});
