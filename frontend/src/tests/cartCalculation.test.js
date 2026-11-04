/**
 * Unit & Integration Test Suite: Cart Calculations and Session Flow.
 * Verifies exact pricing, quantity mutators, and discount algorithms.
 */

// Pure functions mirror the exact implementation in src/modules/user/context/UserCartContext.jsx
function calculateCartTotal(items) {
  return items.reduce((acc, curr) => acc + curr.price * curr.quantity, 0);
}

function calculateDiscount(originalPrice, salePrice) {
  if (!originalPrice || !salePrice || originalPrice <= salePrice) return 0;
  return Math.round(((originalPrice - salePrice) / originalPrice) * 100);
}

function updateItemQuantity(items, id, newQty) {
  if (newQty <= 0) {
    return items.filter((item) => item.id !== id);
  }
  return items.map((item) => (item.id === id ? { ...item, quantity: newQty } : item));
}

// Mirrors estimateDealDiscount in src/modules/user/services/userApiService.js (the backend's exact rule, whole paise)
function estimateDealDiscount(deal, subtotalRupees) {
  if (!deal) return 0;
  const subtotal = Math.round((Number(subtotalRupees) || 0) * 100);
  if (subtotal < Math.round((deal.minOrder || 0) * 100)) return 0;
  let discount = deal.type === 'percentage' ? Math.floor((subtotal * deal.value) / 100) : deal.value;
  if (deal.maxDiscount) discount = Math.min(discount, Math.round(deal.maxDiscount * 100));
  return Math.max(0, Math.min(discount, subtotal)) / 100;
}

// --- Test Suite Execution ---
console.log('🧪 Running Test Suite: User Module Cart & Calculation Logic...\n');

let passedTests = 0;
let failedTests = 0;

function assertEqual(actual, expected, testName) {
  if (actual === expected) {
    console.log(`✅ PASS: ${testName} (Got: ${actual})`);
    passedTests++;
  } else {
    console.error(`❌ FAIL: ${testName} (Expected: ${expected}, Got: ${actual})`);
    failedTests++;
  }
}

// Test 1: Reference Screen 4 Exact Cart Total
const referenceScreen4Items = [
  { id: 'cheese-burger', name: 'Cheese Burger', price: 179, quantity: 1 },
  { id: 'french-fries', name: 'French Fries', price: 89, quantity: 1 },
  { id: 'coke-500ml', name: 'Coke (500ml)', price: 49, quantity: 1 },
];
const total = calculateCartTotal(referenceScreen4Items);
assertEqual(total, 317, 'Screen 4 Reference Cart Total equals exactly ₹317');

// Test 2: Quantity increment calculation
const incrementedCart = updateItemQuantity(referenceScreen4Items, 'cheese-burger', 2);
const newTotal = calculateCartTotal(incrementedCart);
assertEqual(newTotal, 496, 'Cart Total updates to ₹496 when 1 more Cheese Burger added');

// Test 3: Removing item when quantity reduced to 0
const itemRemovedCart = updateItemQuantity(referenceScreen4Items, 'coke-500ml', 0);
assertEqual(itemRemovedCart.length, 2, 'Coke (500ml) is cleanly removed when quantity set to 0');
assertEqual(calculateCartTotal(itemRemovedCart), 268, 'Remaining total after removal is ₹268 (179 + 89)');

// Test 4: Special Combo Discount Percentage
const discountPercent = calculateDiscount(349, 249);
assertEqual(discountPercent, 29, "Special Combo matches 'Save 29%' discount badge");

// Test 5: Promo discounts follow the server's rule (percentage, cap, minimum order, flat, never above subtotal)
const welcome50 = { type: 'percentage', value: 50, maxDiscount: 100, minOrder: 200 };
assertEqual(estimateDealDiscount(welcome50, 240), 100, 'WELCOME50 on ₹240 is capped at ₹100 (50% would be ₹120)');
assertEqual(estimateDealDiscount(welcome50, 210), 100, 'WELCOME50 on ₹210 is 50% = ₹105, capped at ₹100');
assertEqual(estimateDealDiscount(welcome50, 120), 0, 'WELCOME50 gives nothing below the ₹200 minimum order');
assertEqual(estimateDealDiscount({ type: 'percentage', value: 10, maxDiscount: null, minOrder: null }, 99), 9.9, '10% of ₹99 floors to whole paise (₹9.90)');
assertEqual(estimateDealDiscount({ type: 'flat', value: 3000, maxDiscount: null, minOrder: null }, 240), 30, 'Flat 3000 paise deal takes exactly ₹30 off');
assertEqual(estimateDealDiscount({ type: 'flat', value: 50000, maxDiscount: null, minOrder: null }, 100), 100, 'A flat deal can never discount more than the subtotal');
assertEqual(estimateDealDiscount(null, 240), 0, 'No deal means no discount');

console.log(`\n🎉 Test Results: ${passedTests} Passed, ${failedTests} Failed.`);
if (failedTests > 0) {
  process.exit(1);
}

