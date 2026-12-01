/**
 * Counter search for fast billing. Built once per menu, then each keystroke ranks every dish in a single pass
 * (well under 100 ms for 2,000+ dishes).
 *
 * What a cashier can type:
 *   12          the dish whose short code is 12 (exact code first, then codes starting with 12)
 *   pt          initials: Paneer Tikka
 *   pnr tk      shorthand: each word is the start of a dish word with letters skipped (pnr = paneer, tk = tikka)
 *   pan tik     word starts, in order
 *   tikka       any word, or part of the name
 *   3*pt  3*12  a quantity first: adds 3 of the top match
 */

const norm = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '');
const wordsOf = (s) => norm(s).split(/[^a-z0-9]+/).filter(Boolean);

/** "pnr" fits "paneer": same first letter, and the rest appear in order. */
function shorthandFits(token, word) {
  if (!token || token[0] !== word[0]) return false;
  let at = 1;
  for (let i = 1; i < token.length; i += 1) {
    at = word.indexOf(token[i], at);
    if (at < 0) return false;
    at += 1;
  }
  return true;
}

/** Each token matches a later word than the one before (word order kept). */
function tokensInOrder(tokens, words, fits) {
  let w = 0;
  for (const token of tokens) {
    while (w < words.length && !fits(token, words[w])) w += 1;
    if (w >= words.length) return false;
    w += 1;
  }
  return true;
}

/** Characters of q appear in s in order (loose fallback). */
function subsequence(q, s) {
  let at = 0;
  for (const ch of q) {
    at = s.indexOf(ch, at);
    if (at < 0) return false;
    at += 1;
  }
  return true;
}

export function buildIndex(items) {
  return (items || []).map((item, order) => {
    const name = norm(item.name);
    const words = wordsOf(item.name);
    return {
      item,
      order,
      code: String(item.short_code || '').toLowerCase(),
      name,
      compact: name.replace(/[^a-z0-9]/g, ''),
      words,
      initials: words.map((w) => w[0]).join(''),
      category: norm(item.category),
    };
  });
}

/** "3*pt" -> { quantity: 3, query: "pt" }; "pt" -> { quantity: 1, query: "pt" }. */
export function parseQuery(raw) {
  const text = String(raw || '').trim();
  const m = text.match(/^(\d{1,2})\s*[*×]\s*(.*)$/);
  if (m) return { quantity: Math.max(1, Math.min(50, Number(m[1]))), query: m[2].trim() };
  return { quantity: 1, query: text };
}

function score(entry, q, tokens, qCompact) {
  if (entry.code) {
    if (entry.code === q) return 1000;
    if (!q.includes(' ') && entry.code.startsWith(q)) return 900;
  }
  if (entry.name.startsWith(q)) return 800;
  if (tokens.length === 1 && entry.words.some((w) => w.startsWith(q))) return 700;
  if (tokens.length === 1 && q.length >= 2 && entry.initials.startsWith(q)) return 650;
  if (tokens.length > 1 && tokensInOrder(tokens, entry.words, (t, w) => w.startsWith(t))) return 620;
  if (tokens.length > 1 && tokensInOrder(tokens, entry.words, shorthandFits)) return 580;
  if (tokens.length === 1 && q.length >= 2 && entry.words.some((w) => shorthandFits(q, w))) return 560;
  if (entry.name.includes(q)) return 400;
  if (entry.category && entry.category.startsWith(q)) return 200;
  if (qCompact.length >= 3 && subsequence(qCompact, entry.compact)) return 100;
  return 0;
}

/** Dishes matching `query`, best first (ties: shorter name, then menu order). Empty query: none. */
export function searchItems(index, query, limit = 60) {
  const q = norm(query).trim().replace(/\s+/g, ' ');
  if (!q) return [];
  const tokens = q.split(' ');
  const qCompact = q.replace(/[^a-z0-9]/g, '');
  const hits = [];
  for (const entry of index) {
    const s = score(entry, q, tokens, qCompact);
    if (s > 0) hits.push([s, entry]);
  }
  hits.sort((a, b) => b[0] - a[0] || a[1].name.length - b[1].name.length || a[1].order - b[1].order);
  return hits.slice(0, limit).map(([, entry]) => entry.item);
}

// -------------------------------------------------------------------- recent dishes (this device)

const RECENT_KEY = 'panel_pos_recent';
const RECENT_MAX = 12;

export function readRecent(storage = globalThis.localStorage) {
  try {
    const ids = JSON.parse(storage?.getItem(RECENT_KEY) || '[]');
    return Array.isArray(ids) ? ids.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function rememberRecent(id, storage = globalThis.localStorage) {
  const ids = [id, ...readRecent(storage).filter((x) => x !== id)].slice(0, RECENT_MAX);
  try {
    storage?.setItem(RECENT_KEY, JSON.stringify(ids));
  } catch {
    // storage unavailable (private mode): recent dishes are just not kept
  }
  return ids;
}
