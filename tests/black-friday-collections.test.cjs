const test = require('node:test');
const assert = require('node:assert/strict');
const {groups, normalize, visibleVariants, pairCount, pairLabel, selection} = require('../assets/black-friday-collections');
const items = [
  {uid:'bf26-a', variants:[{size:'41',available:true,quantity:2},{size:'44',available:true,quantity:1}]},
  {uid:'bf26-b', size:'42',available:true},
  {uid:'bf26-c', variants:[{size:'37',available:true,quantity:1},{size:'40',available:false,quantity:0}]},
  {uid:'bfoffer-x',unlimited:true,variants:[{size:'42',available:true,quantity:9999},{size:'43',available:true}]}
];
test('collections count warehouse pairs, not cards or made-to-order offers', () => {
  assert.equal(pairCount(items),5);
  assert.equal(pairCount(items,'41-42'),3);
  assert.equal(pairCount(items,'37-40'),1);
  assert.equal(pairCount(items,'44'),1);
  assert.deepEqual(selection(items,'41-42').map(item=>item.uid),['bf26-a','bf26-b']);
  assert.equal(selection(items).length,4);
});
test('size filtering intersects a collection and hides unavailable or unrelated variants', () => {
  assert.equal(pairCount(items,'41-42','42'),1);
  assert.deepEqual(visibleVariants(items[0],'41-42').map(v=>v.size),['41']);
  assert.deepEqual(selection(items,'41-42','44'),[]);
  assert.deepEqual(selection(items,'37-40','40'),[]);
  assert.equal(pairCount(selection(items,'44'),'44'),1);
  const source = require('node:fs').readFileSync(require('node:path').join(__dirname,'../assets/black-friday.js'),'utf8');
  assert.match(source,/pairCount\(selection,activeGroup,activeSize\)/);
});
test('links only accept the named collections and tolerate empty stock', () => {
  for(const group of groups) assert.equal(normalize(group.key),group.key);
  assert.equal(normalize('43'), '');
  assert.equal(normalize(null), '');
  assert.equal(pairCount([],'41-42'),0);
  assert.deepEqual(selection([]),[]);
  assert.equal(pairCount([{uid:'bf26-zero',size:'42',available:true,quantity:0}]),0);
});
test('Ukrainian counts distinguish one, few and many pairs', () => {
  assert.equal(pairLabel(1),'1 пара');
  assert.equal(pairLabel(21),'21 пара');
  assert.equal(pairLabel(34),'34 пари');
  assert.equal(pairLabel(8),'8 пар');
  assert.equal(pairLabel(11),'11 пар');
});
