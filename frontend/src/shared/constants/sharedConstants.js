export const RESTAURANT_CONFIG = {
  NAME: 'The Good Food House',
  TAGLINE: 'Great food. Better moments.',
  DEFAULT_TABLE: {
    number: '5',
    verified: true,
    capacity: '3 people',
    status: 'Active Dining',
  },
};

export const DIETARY_PREFERENCES = [
  { id: 'veg_only', label: 'Veg only', iconType: 'veg' },
  { id: 'eggless', label: 'Eggless', iconType: 'eggless' },
  { id: 'jain', label: 'Jain', iconType: 'jain' },
  { id: 'vegan', label: 'Vegan', iconType: 'vegan' },
  { id: 'no_nuts', label: 'No nuts', iconType: 'no_nuts' },
  { id: 'no_dairy', label: 'No dairy', iconType: 'no_dairy' },
  { id: 'no_gluten', label: 'No gluten', iconType: 'no_gluten' },
];

export const MENU_CATEGORIES = [
  {
    id: 'bhelpuri',
    label: 'Bhelpuri',
    image: '/assets/categories/bhelpuri.jpg',
    iconType: 'bhelpuri',
    description: 'Crisp, spicy & tangy Mumbai street bhel',
  },
  {
    id: 'burgers',
    label: 'Burger',
    image: '/assets/categories/burger.jpg',
    iconType: 'burger',
    description: 'Grilled & crispy artisan burgers',
  },
  {
    id: 'chaap',
    label: 'Chaap',
    image: '/assets/categories/chaap.jpg',
    iconType: 'chaap',
    description: 'Tandoori roasted masala soya chaap',
  },
  {
    id: 'chatpati-chat',
    label: 'Chatpati Chat',
    image: '/assets/categories/chatpati_chat.jpg',
    iconType: 'chat',
    description: 'Dahi papdi, sev puri & tangy street chaat',
  },
  {
    id: 'pizzas',
    label: 'Pizza',
    image: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=400&auto=format&fit=crop&q=80',
    iconType: 'pizza',
    description: 'Stone-baked thin crust pizza',
  },
  {
    id: 'pastas',
    label: 'Pastas',
    image: 'https://images.unsplash.com/photo-1621996346565-e3d5d62817d2?w=400&auto=format&fit=crop&q=80',
    iconType: 'pasta',
    description: 'Creamy Alfredo & tangy Arrabbiata',
  },
  {
    id: 'drinks',
    label: 'Drinks',
    image: 'https://images.unsplash.com/photo-1551024709-8f23befc6f87?w=400&auto=format&fit=crop&q=80',
    iconType: 'drink',
    description: 'Chilled iced sodas & mocktails',
  },
  {
    id: 'desserts',
    label: 'Desserts',
    image: 'https://images.unsplash.com/photo-1587314168485-3236d6710814?w=400&auto=format&fit=crop&q=80',
    iconType: 'dessert',
    description: 'Choco lava & sweet delights',
  },
];

export const SHARED_STORAGE_KEYS = {
  USER_SESSION: 'tgfh_user_session',
  USER_CART: 'tgfh_user_cart',
  ORDER_HISTORY: 'tgfh_order_history',
  APP_THEME: 'tgfh_theme',
  LANGUAGE: 'tgfh_language',
};
