// Run with: node src/tests/voiceOrder.test.js
import assert from 'node:assert/strict';
import { buildIndex } from '../modules/restaurant/lib/posSearch.js';
import { parseSpokenOrder, readPart, splitParts } from '../modules/restaurant/lib/voiceOrder.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
};

const items = [
  { id: '1', name: 'Paneer Tikka', category: 'Starters', price_paise: 28000 },
  { id: '2', name: 'Masala Dosa', category: 'South', price_paise: 12000, variants: [{ id: 'h', name: 'Half', price_paise: 8000 }, { id: 'f', name: 'Full', price_paise: 12000 }] },
  { id: '3', name: 'Sweet Lassi', category: 'Drinks', price_paise: 9000 },
  { id: '4', name: 'Butter Naan', category: 'Breads', price_paise: 5000 },
];
const index = buildIndex(items);

test('Hinglish parts and quantities', () => {
  assert.deepEqual(splitParts('do paneer tikka aur ek lassi, teen butter naan'), ['do paneer tikka', 'ek lassi', 'teen butter naan']);
  assert.deepEqual(readPart('do paneer tikka'), { quantity: 2, size: null, query: 'paneer tikka' });
  assert.deepEqual(readPart('3 butter naan dena'), { quantity: 3, size: null, query: 'butter naan' });
  assert.deepEqual(readPart('masala dosa half'), { quantity: 1, size: 'half', query: 'masala dosa' });
});

test('a spoken order becomes ticket lines', () => {
  const { lines, unmatched } = parseSpokenOrder('do paneer tikka aur ek masala dosa half aur char naan and one pizza', index);
  assert.deepEqual(lines.map((l) => [l.item.name, l.quantity, l.variant?.name || null]),
    [['Paneer Tikka', 2, null], ['Masala Dosa', 1, 'Half'], ['Butter Naan', 4, null]]);
  assert.deepEqual(unmatched, ['pizza']);
});

console.log(`\n🎉 Voice Order Test Results: ${passed} Passed, 0 Failed.`);
