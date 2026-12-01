/**
 * Orders taken with no internet (captain at the table, counter during an outage). Each queued ticket keeps the
 * idempotency key it was made with, so sending it again after a timeout never makes a second order: the server
 * returns the first one. Sent oldest first; a ticket the server refuses (e.g. a dish was removed) is kept with the
 * reason for staff to fix, and doesn't block the rest. Storage is injectable for tests.
 */
const KEY = 'panel_pos_outbox';

function load(storage) {
  try {
    return JSON.parse(storage.getItem(KEY) || '[]');
  } catch {
    return [];
  }
}

function save(storage, rows) {
  try {
    storage.setItem(KEY, JSON.stringify(rows));
  } catch {
    // storage full: the ticket can't be kept (the caller tells staff)
    throw new Error('This device has no room to save the order offline');
  }
}

export function queued(storage = globalThis.localStorage) {
  return load(storage);
}

export function enqueue(body, storage = globalThis.localStorage, now = Date.now()) {
  if (!body?.idempotency_key) throw new Error('An offline order needs an idempotency key');
  const rows = load(storage);
  if (rows.some((r) => r.body.idempotency_key === body.idempotency_key)) return rows.length; // already waiting: keeps its place
  rows.push({ body, queuedAt: now, tries: 0, error: null });
  save(storage, rows);
  return rows.length;
}

export function discard(key, storage = globalThis.localStorage) {
  save(storage, load(storage).filter((r) => r.body.idempotency_key !== key));
}

/**
 * Sends what is waiting with `send(body)` (a promise; a rejection with status 0 / no status = still offline).
 * Returns {sent, failed, left}. Stops at the first network failure (still offline) to keep the order.
 */
export async function flush(send, storage = globalThis.localStorage) {
  let sent = 0;
  let failed = 0;
  for (const row of load(storage)) {
    if (row.error) continue; // refused before: waits for staff
    try {
      await send(row.body);
      discard(row.body.idempotency_key, storage);
      sent += 1;
    } catch (err) {
      const status = err?.status ?? 0;
      if (!status) break; // offline again: keep this and the rest, in order
      const rows = load(storage).map((r) => (r.body.idempotency_key === row.body.idempotency_key
        ? { ...r, tries: r.tries + 1, error: String(err?.message || 'Refused') } : r));
      save(storage, rows);
      failed += 1;
    }
  }
  return { sent, failed, left: load(storage).length };
}
