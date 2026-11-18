import assert from 'node:assert/strict';
import {
  smartSearchMenu,
  getDynamicQuickChips,
  getRecentSearches,
  addRecentSearch,
  removeRecentSearch,
  clearRecentSearches,
} from '../modules/user/lib/smartSearch.js';

// Minimal localStorage polyfill for Node test execution
const mem = new Map();
globalThis.window = {
  localStorage: {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  },
};

const MENU = [
  { id: '1', name: 'Paneer Tikka Sandwich', category: 'Sandwiches', description: 'Grilled cottage cheese with mint chutney', price: 180, foodType: 'veg', isPopular: true, spiceLevel: 'medium', isChefsSpecial: true, calories: 380 },
  { id: '2', name: 'Chilli Paneer Dry', category: 'Starters', description: 'Wok-tossed spicy paneer cubes with bell peppers', price: 220, foodType: 'veg', isPopular: false, spiceLevel: 'hot', isNew: true, calories: 420 },
  { id: '3', name: 'Cold Coffee', category: 'Cold Beverages', description: 'Creamy iced coffee blended with milk', price: 140, foodType: 'veg', isPopular: true, calories: 240 },
  { id: '4', name: 'Virgin Mojito', category: 'Cold Beverages', description: 'Chilled mint and lime cooler with soda', price: 120, foodType: 'veg', isPopular: false, calories: 110 },
  { id: '5', name: 'Masala Chai', category: 'Hot Beverages', description: 'Kadak ginger cardamom Indian tea', price: 60, foodType: 'veg', isPopular: true, calories: 120 },
  { id: '6', name: 'Cappuccino', category: 'Hot Beverages', description: 'Rich espresso with steamed milk foam', price: 150, foodType: 'veg', isPopular: true, calories: 130 },
  { id: '7', name: 'Double Espresso', category: 'Hot Beverages', description: 'Strong roasted coffee shot', price: 110, foodType: 'veg', isPopular: false, calories: 10 },
  { id: '8', name: 'Chicken Biryani', category: 'Mains', description: 'Aromatic basmati rice slow-cooked with spiced chicken', price: 290, foodType: 'non-veg', isPopular: true, spiceLevel: 'medium', calories: 560 },
  { id: '9', name: 'Margherita Pizza', category: 'Pizza', description: 'Classic mozzarella and basil wood-fired pizza', price: 240, foodType: 'veg', isPopular: false, spiceLevel: 'mild', calories: 520 },
  { id: '10', name: 'Peri Peri Fries', category: 'Snacks', description: 'Crispy potato fries tossed in fiery peri peri masala', price: 130, foodType: 'veg', isPopular: true, spiceLevel: 'hot', calories: 340 },
  { id: '11', name: 'Chocolate Brownie', category: 'Desserts', description: 'Warm fudgy walnut brownie served with chocolate sauce', price: 160, foodType: 'veg', isPopular: true, calories: 390 },
  { id: '12', name: 'Cheese Omelette', category: 'Breakfast', description: 'Fluffy two-egg omelette with melted cheddar', price: 110, foodType: 'egg', isPopular: false, spiceLevel: 'mild', calories: 260 },
  { id: '13', name: 'Mineral Water', category: 'Beverages', description: 'Packaged drinking water bottle', price: 30, foodType: 'veg', isPopular: false, calories: 0 },
];

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`✅ PASS: ${name}`);
    passed++;
  } catch (err) {
    console.error(`❌ FAIL: ${name}\n   ${err.message}`);
    failed++;
  }
}

console.log('🧪 Running Test Suite: Smarter Search (Typos, Hindi/Hinglish, Dynamic Chips, Recent Searches)...\n');

test('Typo "panir" finds Paneer dishes with correction hint', () => {
  const { items, meta } = smartSearchMenu(MENU, 'panir');
  assert.ok(items.length >= 2);
  assert.ok(items.every((i) => /paneer/i.test(i.name)));
  assert.match(meta.hint, /Paneer/i);
});

test('Typo "chiken briyani" finds Chicken Biryani', () => {
  const { items } = smartSearchMenu(MENU, 'chiken briyani');
  assert.equal(items[0]?.name, 'Chicken Biryani');
});

test('Typos "coffe", "cappucino", "expresso", "sandwitch", "piza" all match correctly', () => {
  assert.ok(smartSearchMenu(MENU, 'coffe').items.some((i) => i.name === 'Cold Coffee'));
  assert.equal(smartSearchMenu(MENU, 'cappucino').items[0]?.name, 'Cappuccino');
  assert.equal(smartSearchMenu(MENU, 'expresso').items[0]?.name, 'Double Espresso');
  assert.equal(smartSearchMenu(MENU, 'sandwitch').items[0]?.name, 'Paneer Tikka Sandwich');
  assert.equal(smartSearchMenu(MENU, 'piza').items[0]?.name, 'Margherita Pizza');
});

test('Hindi "thanda" finds cold drinks & chilled items', () => {
  const { items, meta } = smartSearchMenu(MENU, 'thanda');
  const names = items.map((i) => i.name);
  assert.ok(names.includes('Cold Coffee'));
  assert.ok(names.includes('Virgin Mojito'));
  assert.match(meta.hint, /cold drinks/i);
});

test('Hindi "garam" finds hot drinks like Masala Chai & Cappuccino', () => {
  const { items } = smartSearchMenu(MENU, 'garam');
  const names = items.map((i) => i.name);
  assert.ok(names.includes('Masala Chai'));
  assert.ok(names.includes('Cappuccino'));
});

test('Hindi "meetha" finds Desserts (Chocolate Brownie)', () => {
  const { items } = smartSearchMenu(MENU, 'meetha');
  assert.equal(items[0]?.name, 'Chocolate Brownie');
});

test('Hindi "teekha" finds spicy dishes (Peri Peri Fries, Chilli Paneer)', () => {
  const { items } = smartSearchMenu(MENU, 'teekha');
  const names = items.map((i) => i.name);
  assert.ok(names.includes('Peri Peri Fries'));
  assert.ok(names.includes('Chilli Paneer Dry'));
});

test('Hindi "paani", "aloo", "anda" match Water, Fries, Omelette', () => {
  assert.equal(smartSearchMenu(MENU, 'paani').items[0]?.name, 'Mineral Water');
  assert.equal(smartSearchMenu(MENU, 'aloo').items[0]?.name, 'Peri Peri Fries');
  assert.equal(smartSearchMenu(MENU, 'anda').items[0]?.name, 'Cheese Omelette');
});

test('Devanagari Hindi ("पनीर", "ठंडा", "चाय", "मीठा") works seamlessly', () => {
  assert.ok(smartSearchMenu(MENU, 'पनीर').items.some((i) => /paneer/i.test(i.name)));
  assert.ok(smartSearchMenu(MENU, 'ठंडा').items.some((i) => i.name === 'Cold Coffee'));
  assert.equal(smartSearchMenu(MENU, 'चाय').items[0]?.name, 'Masala Chai');
  assert.equal(smartSearchMenu(MENU, 'मीठा').items[0]?.name, 'Chocolate Brownie');
});

test('Combined Hinglish + typo ("thanda coffe", "teekha panir") ranks best dish #1', () => {
  assert.equal(smartSearchMenu(MENU, 'thanda coffe').items[0]?.name, 'Cold Coffee');
  assert.equal(smartSearchMenu(MENU, 'teekha panir').items[0]?.name, 'Chilli Paneer Dry');
});

test('Price intent ("under 120") filters dishes under ₹120 sorted by price', () => {
  const { items, meta } = smartSearchMenu(MENU, 'under 120');
  assert.ok(items.length >= 3);
  assert.ok(items.every((i) => i.price <= 120));
  assert.equal(items[0].name, 'Mineral Water');
  assert.equal(meta.priceCap, 120);
});

test('Dynamic quick chips only suggest moods that exist on this restaurant menu', () => {
  const coffeeOnly = [{ id: 'c1', name: 'Hot Espresso', category: 'Coffee', description: 'Hot shot', price: 100 }];
  const chips = getDynamicQuickChips(coffeeOnly, [{ id: 'coffee', label: 'Coffee' }], 6);
  const queries = chips.map((c) => c.query.toLowerCase());
  assert.ok(queries.includes('garam'));
  assert.ok(!queries.includes('meetha'));
  assert.ok(!queries.includes('thanda'));
});

test('Recent searches store per-cafe, dedupe case-insensitively, cap at 6, remove & clear', () => {
  clearRecentSearches('cafe-a');
  clearRecentSearches('cafe-b');
  ['panir', 'thanda', 'meetha', 'chai', 'pizza', 'fries', 'burger'].forEach((q) => addRecentSearch('cafe-a', q));
  addRecentSearch('cafe-a', 'THANDA'); // moves to top, dedupes
  addRecentSearch('cafe-b', 'momos');

  const a = getRecentSearches('cafe-a');
  assert.equal(a.length, 6);
  assert.equal(a[0], 'THANDA');
  assert.ok(!a.includes('panir')); // oldest evicted
  assert.deepEqual(getRecentSearches('cafe-b'), ['momos']);

  removeRecentSearch('cafe-a', 'thanda');
  assert.equal(getRecentSearches('cafe-a').length, 5);

  clearRecentSearches('cafe-a');
  assert.deepEqual(getRecentSearches('cafe-a'), []);
});

test('Spice level, Chef\'s Special, New ("naya") and calorie cap ("under 250 kcal") work in Smart Search', () => {
  const mild = smartSearchMenu(MENU, 'mild').items;
  assert.ok(mild.some((i) => i.name === 'Margherita Pizza' || i.name === 'Cheese Omelette'));

  const chef = smartSearchMenu(MENU, 'chef special').items;
  assert.equal(chef[0]?.name, 'Paneer Tikka Sandwich');

  const naya = smartSearchMenu(MENU, 'naya').items;
  assert.equal(naya[0]?.name, 'Chilli Paneer Dry');

  const lowCal = smartSearchMenu(MENU, 'under 250 kcal');
  assert.ok(lowCal.items.length >= 4);
  assert.ok(lowCal.items.every((i) => i.calories <= 250));
  assert.equal(lowCal.meta.calorieCap, 250);
});

console.log(`\n🎉 Smart Search Test Results: ${passed} Passed, ${failed} Failed.`);
if (failed > 0) process.exit(1);

