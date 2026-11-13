# HelloTable — Table Ordering Web Application

An enterprise-grade, pixel-accurate React.js implementation of the **HelloTable** QR table-ordering experience, following a strict 3-module enterprise architecture.

---

## 📸 Reference Screens Implemented (Pixel-Close)

1. **Screen 1: Welcome / Table Information (`/user/welcome`)**
   - Notification bell, language selector pill (`EN | हिन्दी`), theme switcher, and profile icon
   - Restaurant Branding: Fork & Knife logo, the cafe name (demo: **The Good Food House**), *"Great food. Better moments."*
   - Table Card: *"You're at Table 5"*, verified badge, `👥 3 people` count, *"Read-only table number"*
   - Table change option: *"Not Table 5?"* with working *"Scan again >"* QR scanner dialog
   - Guest Name field (`OPTIONAL`) with helper text
   - Phone Number field (`OPTIONAL`) with `🇮🇳 +91 ▾` country code selector
   - Dietary Preference chips: `🌱 Veg only` (preselected), `🥚 Eggless`, `☸ Jain`, `Vegan`, `No nuts`, `No dairy`, `No gluten`
   - Primary **Continue** pill button, **Skip for now** link, and *"No account or signup needed"* subtext

2. **Screen 2: Menu Home (`/user/home`)**
   - Top Header with back arrow, restaurant title, search trigger, and cart badge
   - Promotional Hero Card: *"Good Food Great Vibes"*, *"Fresh ingredients. Amazing taste."*, pagination dots, and burger graphic
   - Horizontal Category Icons: 🍔 Burgers, 🍕 Pizzas, 🍝 Pastas, 🥤 Drinks, 🧁 Desserts
   - **Today's Special**: Special Combo card (Burger + Fries + Drink, ₹249, struck-through ₹349, `Save 29%`)
   - **Popular Items**: Classic Veg Burger (₹149, `+` button), Cheese Pizza (₹249, `+` button)
   - Fixed Bottom Navigation: `Home`, `Menu`, `Orders`, `Profile`

3. **Screen 3: Menu Categories (`/user/menu`)**
   - Top Bar with back arrow, **Menu** title, and search trigger
   - Category Pills: `[ Burgers ]` (active solid black pill), `[ Pizzas ]`, `[ Pastas ]`, `[ Drinks ]`, `[ Desserts ]`
   - Category header with stacked food items:
     - Classic Veg Burger (₹149, *"Fresh lettuce, tomato, onion"*, `Add` button)
     - Cheese Burger (₹179, *"Extra cheese, special sauce"*, `Add` button)
     - Spicy Paneer Burger (₹189, *"Paneer patty, spicy mayo"*, `Add` button)
     - Chicken Burger (₹199, *"Grilled chicken, fresh veggies"*, `Add` button)
     - Double Patty Burger (₹249, *"Two patties, special sauce"*, `Add` button)
   - Floating cart summary badge showing live item count and total when items are in cart

4. **Screen 4: Your Cart (`/user/cart`)**
   - Top Bar with back arrow, **Your Cart** title, and trash icon (with clear cart confirmation)
   - Cart Items:
     - Cheese Burger (₹179) with `✕` remove and quantity stepper `[ - 1 + ]`
     - French Fries (₹89) with `✕` remove and quantity stepper `[ - 1 + ]`
     - Coke (500ml) (₹49) with `✕` remove and quantity stepper `[ - 1 + ]`
   - **Add more items** navigation row with `+` icon and chevron
   - Bottom Sticky Bar:
     - Total Amount: **₹317** (179 + 89 + 49 = 317)
     - Full-width **Proceed to Payment** pill button
   - Realistic Checkout & Payment Sheet (Instant UPI, Cards, Cash at Counter) and Live Order Confirmation

---

## 🏛️ 3-Module Architecture & Directory Structure

```
frontend/src/
├── app/                        # App entry point & provider orchestration
│   ├── providers/              # ErrorBoundary, BrowserRouter, UserSession, UserCart
│   └── App.jsx
│
├── modules/
│   ├── user/                   # USER MODULE (Fully implemented)
│   │   ├── components/         # TableCard, DietaryPreferences, UserHeader, PromoBanner,
│   │   │                       # CategoryIcons, CategoryPills, FoodCard, SpecialComboCard,
│   │   │                       # CartItemRow, BottomNav
│   │   ├── context/            # UserSessionContext (table, guest, prefs), UserCartContext
│   │   ├── pages/              # WelcomeTablePage, MenuHomePage, MenuCategoriesPage,
│   │   │                       # CartPage, OrdersPage, ProfilePage
│   │   ├── routes/             # userRoutes.jsx (lazy-loaded routes)
│   │   └── services/           # userApiService.js, menuData.js
│   │
│   ├── restaurant/             # RESTAURANT MODULE (Isolated boundary & placeholder)
│   │   ├── components/         # RestaurantBoundaryPlaceholder.jsx
│   │   ├── routes/             # restaurantRoutes.jsx
│   │   └── services/           # restaurantService.js
│   │
│   └── admin/                  # ADMIN MODULE (Isolated boundary & placeholder)
│       ├── components/         # AdminBoundaryPlaceholder.jsx
│       ├── routes/             # adminRoutes.jsx
│       └── services/           # adminService.js
│
├── shared/                     # Cross-module reusable code
│   ├── components/             # Button, Input, Card, Badge, Modal, Spinner, Skeleton, EmptyState
│   ├── constants/              # Restaurant config, dietary tags, categories, storage keys
│   ├── hooks/                  # useLocalStorage, useDebounce, useDocumentTitle
│   ├── services/               # apiClient (Axios), errorHandler
│   └── utils/                  # helpers (cn), formatters (currency ₹), validators (phone), storage
│
├── routes/                     # Application-level routing (AppRoutes.jsx, routePaths.js)
├── styles/                     # Tailwind CSS & global design tokens
└── tests/                      # cartCalculation.test.js
```

---

## 🧪 Testing & Verification

Run cart calculation tests:
```bash
npm run test
```
All tests verify exact values:
- Screen 4 Reference Cart Total equals **₹317** (179 + 89 + 49)
- Stepper increment (+1 Cheese Burger) updates total to **₹496**
- Decrementing to 0 removes item cleanly
- Special Combo discount calculation equals **29%**

Build production bundle:
```bash
npm run build
```
*(Verified: 1,633 modules transformed, 0 errors).*
