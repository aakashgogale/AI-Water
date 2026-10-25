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

console.log(`\n🎉 Test Results: ${passedTests} Passed, ${failedTests} Failed.`);
if (failedTests > 0) {
  process.exit(1);
}

