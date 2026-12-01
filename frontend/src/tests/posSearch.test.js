import assert from 'node:assert/strict';
import { buildIndex, parseQuery, readRecent, rememberRecent, searchItems } from '../modules/restaurant/lib/posSearch.js';

const MENU = [
  { id: 'a', name: 'Paneer Tikka', category: 'Starters', short_code: '12' },
  { id: 'b', name: 'Paneer Butter Masala', category: 'Mains', short_code: '21' },
  { id: 'c', name: 'Chicken Tikka Masala', category: 'Mains', short_code: '120' },
  { id: 'd', name: 'Masala Chai', category: 'Hot Drinks', short_code: 'MC' },
  { id: 'e', name: 'Cold Coffee', category: 'Cold Drinks' },
  { id: 'f', name: 'Pav Bhaji', category: 'Street Food' },
];
const index = buildIndex(MENU);
const ids = (q) => searchItems(index, q).map((i) => i.id);
let passed = 0;
const test = (name, fn) => {
  fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
};

test('a short code finds its dish first, then codes starting with it', () => {
  assert.equal(ids('12')[0], 'a');
  assert.equal(ids('12')[1], 'c'); // 120
  assert.equal(ids('mc')[0], 'd'); // letters work, any case
});

test('initials: "pt" is Paneer Tikka, "pbm" is Paneer Butter Masala', () => {
  assert.equal(ids('pt')[0], 'a');
  assert.equal(ids('pbm')[0], 'b');
  assert.equal(ids('ctm')[0], 'c');
});

test('shorthand with letters skipped: "pnr tk", "chkn tk", "cld cf"', () => {
  assert.equal(ids('pnr tk')[0], 'a');
  assert.deepEqual(ids('chkn tk'), ['c']);
  assert.equal(ids('cld cf')[0], 'e');
});

test('word starts in order: "pan tik", "pav"', () => {
  assert.equal(ids('pan tik')[0], 'a');
  assert.equal(ids('pav')[0], 'f');
  assert.ok(!ids('tik pan').includes('a')); // order matters for several words
});

test('a word anywhere in the name, and nothing for empty input', () => {
  assert.deepEqual(ids('masala').sort(), ['b', 'c', 'd']);
  assert.deepEqual(ids('   '), []);
  assert.deepEqual(ids('zzzz'), []);
});

test('quantity first: "3*pt" and "2 * 12"', () => {
  assert.deepEqual(parseQuery('3*pt'), { quantity: 3, query: 'pt' });
  assert.deepEqual(parseQuery('2 * 12'), { quantity: 2, query: '12' });
  assert.deepEqual(parseQuery('pt'), { quantity: 1, query: 'pt' });
  assert.deepEqual(parseQuery('99*x'), { quantity: 50, query: 'x' }); // capped like the ticket
});

test('recent dishes: newest first, no repeats, at most 12', () => {
  const mem = new Map();
  const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
  ['a', 'b', 'a'].forEach((id) => rememberRecent(id, storage));
  assert.deepEqual(readRecent(storage), ['a', 'b']);
  for (let i = 0; i < 20; i += 1) rememberRecent(`x${i}`, storage);
  assert.equal(readRecent(storage).length, 12);
});

test('2,000-dish menu: index once, then every search well under 100 ms', () => {
  const words = ['paneer', 'tikka', 'butter', 'masala', 'chicken', 'dal', 'makhani', 'naan', 'garlic', 'jeera', 'rice', 'lassi'];
  const big = Array.from({ length: 2000 }, (_, n) => ({
    id: `d${n}`,
    name: `${words[n % 12]} ${words[(n * 7) % 12]} ${words[(n * 5) % 12]} ${n}`,
    category: words[(n * 3) % 12],
    short_code: String(n + 1),
  }));
  const bigIndex = buildIndex(big);
  let slowest = 0;
  for (const q of ['1500', 'pt', 'pnr tk', 'ckn msl', 'garlic naan', 'zzz', 'm']) {
    const t0 = performance.now();
    searchItems(bigIndex, q);
    slowest = Math.max(slowest, performance.now() - t0);
  }
  assert.ok(slowest < 100, `slowest search took ${slowest.toFixed(1)} ms`);
  assert.equal(searchItems(bigIndex, '1500')[0].id, 'd1499');
  console.log(`   slowest search on 2,000 dishes: ${slowest.toFixed(2)} ms`);
});

console.log(`\n🎉 POS Search Test Results: ${passed} Passed, 0 Failed.`);
