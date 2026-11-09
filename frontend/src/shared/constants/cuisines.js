/**
 * Cuisines a restaurant can pick at sign-up and in Settings, grouped for the dropdown. "Other" lets the owner
 * type their own (e.g. Naga, Kashmiri); that text is stored as the cuisine.
 */
export const CUISINE_GROUPS = [
  {
    label: 'Most common',
    options: ['Multi-Cuisine', 'North Indian', 'South Indian', 'Chinese & Indo-Chinese', 'Fast Food', 'Street Food & Chaat'],
  },
  {
    label: 'Indian',
    options: [
      'Mughlai',
      'Biryani',
      'Kebabs & Tandoor',
      'Punjabi',
      'Gujarati',
      'Rajasthani',
      'Maharashtrian',
      'Bengali',
      'Hyderabadi',
      'Kerala',
      'Chettinad',
      'Thali',
    ],
  },
  {
    label: 'Cafe & sweets',
    options: ['Cafe & Coffee', 'Tea & Snacks', 'Bakery', 'Desserts & Ice Cream', 'Sweets & Mithai', 'Juices & Shakes'],
  },
  {
    label: 'World',
    options: [
      'Pizza & Italian',
      'Burgers & Sandwiches',
      'Continental',
      'Pan-Asian (Thai, Japanese, Korean)',
      'Mexican',
      'Middle Eastern & Shawarma',
      'Momos & Tibetan',
      'Seafood',
      'Healthy & Salads',
      'Bar & Pub Food',
    ],
  },
];

/** Select value for "Other"; never stored. */
export const OTHER_CUISINE = '__other__';

export const ALL_CUISINES = CUISINE_GROUPS.flatMap((g) => g.options);

export const isListedCuisine = (value) => ALL_CUISINES.includes(value);
