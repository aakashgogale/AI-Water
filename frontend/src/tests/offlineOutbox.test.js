// Run with: node src/tests/offlineOutbox.test.js
import assert from 'node:assert/strict';
import { discard, enqueue, flush, queued } from '../modules/restaurant/lib/offlineOutbox.js';

let passed = 0;
const test = async (name, fn) => {
  await fn();
  passed += 1;
  console.log(`✅ PASS: ${name}`);
};
const memory = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
};
const order = (key, table = '4') => ({ idempotency_key: key, order_type: 'dine_in', table_number: table, items: [{ id: 'a', quantity: 1 }] });

await test('queued once per key, sent once, oldest first', async () => {
  const s = memory();
  enqueue(order('k1'), s, 1);
  enqueue(order('k2'), s, 2);
  enqueue(order('k1'), s, 3); // the same ticket saved again: still one
  assert.equal(queued(s).length, 2);
  const sentKeys = [];
  const res = await flush(async (body) => { sentKeys.push(body.idempotency_key); }, s);
  assert.deepEqual(sentKeys, ['k1', 'k2']); // in the order they were taken
  assert.deepEqual(res, { sent: 2, failed: 0, left: 0 });
});

await test('still offline: nothing lost, order kept', async () => {
  const s = memory();
  enqueue(order('a'), s);
  enqueue(order('b'), s);
  const calls = [];
  const res = await flush(async (body) => { calls.push(body.idempotency_key); throw Object.assign(new Error('offline'), { status: 0 }); }, s);
  assert.deepEqual(calls, ['a']); // stops at the first network failure
  assert.deepEqual(res, { sent: 0, failed: 0, left: 2 });
});

await test('a refused ticket waits for staff and does not block the rest', async () => {
  const s = memory();
  enqueue(order('bad'), s);
  enqueue(order('good'), s);
  const res = await flush(async (body) => {
    if (body.idempotency_key === 'bad') throw Object.assign(new Error('Dish not available'), { status: 400 });
  }, s);
  assert.deepEqual(res, { sent: 1, failed: 1, left: 1 });
  assert.equal(queued(s)[0].error, 'Dish not available');
  discard('bad', s);
  assert.equal(queued(s).length, 0);
});

console.log(`\n🎉 Offline Outbox Test Results: ${passed} Passed, 0 Failed.`);
