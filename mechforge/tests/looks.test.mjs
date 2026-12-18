// Cosmetics: catalog, shop items, stock odds and the ownership filter.
import assert from 'node:assert/strict';
import { LOOKS, cleanLooks, lookItemId } from '../shared/looks.js';
import { ITEMS, rollStock, SLOTS_PER_WINDOW, SHELVES, GRADE_ODDS } from '../shared/shop.js';
import { GRADES } from '../shared/parts.js';

const looks = Object.values(ITEMS).filter((it) => it.type === 'look');
const total = Object.values(LOOKS).reduce((a, c) => a + Object.keys(c).length, 0);
assert.equal(looks.length, total);
for (const it of looks) { assert.ok(it.name && it.desc, it.id); assert.equal(it.price, GRADES[it.grade].price); }
for (let g = 0; g < GRADES.length; g++) assert.ok(Object.values(ITEMS).some((it) => it.grade === g), 'grade ' + g + ' has items');

// stock: right size, no repeats, both shelves full; cosmetic grades follow the odds
const count = GRADES.map(() => 0), pcount = GRADES.map(() => 0);
const N = 3000;
for (let w = 0; w < N; w++) {
  const st = rollStock(w);
  assert.equal(st.length, SLOTS_PER_WINDOW);
  assert.equal(new Set(st.map((x) => x.item)).size, st.length);
  assert.equal(st.filter((x) => ITEMS[x.item].type === 'part').length, SHELVES.part);
  for (const x of st) (ITEMS[x.item].type === 'look' ? count : pcount)[ITEMS[x.item].grade]++;
}
const pct = count.map((n) => (n / (N * SHELVES.look)) * 100);
pct.forEach((p, g) => assert.ok(Math.abs(p - GRADE_ODDS[g]) < 3, `look grade ${g}: ${p.toFixed(1)}% vs ${GRADE_ODDS[g]}%`));
const ppct = pcount.map((n) => (n / (N * SHELVES.part)) * 100);
assert.ok(ppct[4] < 5 && ppct[3] < 12, 'parts: high grades stay rare');
console.log('look shelf grades %', pct.map((p) => p.toFixed(1)).join(' / '));
console.log('part shelf grades %', ppct.map((p) => p.toFixed(1)).join(' / '));

// cleanLooks keeps known, owned ids only
const c = { main: '#fff', skin: 'gold', head: 'nope', back: 'cape', trail: 7 };
assert.deepEqual(cleanLooks(c), { skin: 'gold', back: 'cape' });
assert.deepEqual(cleanLooks(c, new Set([lookItemId('back', 'cape')])), { back: 'cape' });
console.log('looks ok:', looks.length, 'items');
