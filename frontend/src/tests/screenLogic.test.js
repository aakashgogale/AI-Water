// Run with: node src/tests/screenLogic.test.js
import assert from 'node:assert/strict';
import { activeSlot, minutesIST, retryDelay } from '../modules/screens/screenLogic.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
};

const slots = [
  { from: '07:00', to: '11:00', categories: ['Breakfast'] },
  { from: '22:00', to: '02:00', categories: ['Late night'] },
];

test('a board shows the slot it is in', () => {
  assert.equal(activeSlot(slots, 8 * 60).categories[0], 'Breakfast');
  assert.equal(activeSlot(slots, 11 * 60), null); // the end is not included
  assert.equal(activeSlot(slots, 13 * 60), null);
});

test('a slot can run past midnight', () => {
  assert.equal(activeSlot(slots, 23 * 60).categories[0], 'Late night');
  assert.equal(activeSlot(slots, 60).categories[0], 'Late night');
  assert.equal(activeSlot([], 60), null);
});

test('retries back off to a minute', () => {
  assert.deepEqual([1, 2, 3, 4, 10].map(retryDelay), [2000, 4000, 8000, 16000, 60000]);
});

test('Indian time of day', () => {
  assert.equal(minutesIST(new Date('2026-12-01T00:00:00Z')), 5 * 60 + 30);
});

console.log(`\n🎉 Screen Logic Test Results: ${passed} Passed, 0 Failed.`);
