/**
 * Spoken (Hinglish) order → ticket lines, on the phone itself (works offline, no AI cost):
 *   "do paneer tikka aur ek masala dosa half" → [{item: Paneer Tikka, quantity: 2}, {item: Masala Dosa, quantity: 1, variant: Half}]
 * Split on "aur / and / plus / comma", read a quantity word (Hindi or English, or a digit) and a size word, and find the
 * dish with the counter's own search. Anything that matches nothing comes back in `unmatched`.
 */
import { searchItems } from './posSearch.js';

const NUMBERS = {
  ek: 1, one: 1, a: 1, an: 1, do: 2, two: 2, teen: 3, three: 3, char: 4, chaar: 4, four: 4, paanch: 5, panch: 5, five: 5,
  chhe: 6, chhah: 6, cheh: 6, six: 6, saat: 7, seven: 7, aath: 8, eight: 8, nau: 9, nine: 9, das: 10, ten: 10,
};
const SIZES = { half: 'half', full: 'full', small: 'small', regular: 'regular', medium: 'medium', large: 'large', bada: 'large', chhota: 'small' };
const FILLER = new Set(['please', 'plz', 'bhai', 'bhaiya', 'dena', 'de', 'do', 'chahiye', 'lao', 'laao', 'aur', 'and', 'plate', 'plates', 'piece', 'pieces', 'glass', 'x']);

export function splitParts(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[।.!?]/g, ',')
    .split(/,|\baur\b|\band\b|\bplus\b|\bphir\b|\bthen\b/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/** {quantity, size, query} for one spoken part. */
export function readPart(part) {
  let quantity = null;
  let size = null;
  const words = [];
  for (const w of part.split(/\s+/)) {
    if (/^\d{1,2}$/.test(w) && quantity === null) quantity = Number(w);
    else if (NUMBERS[w] !== undefined && quantity === null && !(w === 'do' && words.length)) quantity = NUMBERS[w];
    else if (SIZES[w]) size = SIZES[w];
    else if (!FILLER.has(w)) words.push(w);
  }
  return { quantity: quantity || 1, size, query: words.join(' ') };
}

export function parseSpokenOrder(text, index) {
  const lines = [];
  const unmatched = [];
  for (const part of splitParts(text)) {
    const { quantity, size, query } = readPart(part);
    if (!query) continue;
    const item = searchItems(index, query, 1)[0];
    if (!item) {
      unmatched.push(query);
      continue;
    }
    const variant = size ? (item.variants || []).find((v) => String(v.name || '').toLowerCase().includes(size)) || null : null;
    lines.push({ item, quantity: Math.min(50, quantity), variant });
  }
  return { lines, unmatched };
}
