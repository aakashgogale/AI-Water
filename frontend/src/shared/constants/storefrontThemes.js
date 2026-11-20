/**
 * Accent presets a restaurant can pick for its diner page (saved as storefront.theme_color). Values are
 * space-separated RGB so Tailwind's `diner` colour (tailwind.config.js) supports opacity modifiers.
 * `amber` is the diner app's original look (amber-400 accents on a zinc/amber-950 hero), so restaurants
 * that never customise see no change.
 */
export const STOREFRONT_THEMES = {
  amber: { label: 'Saffron', accent: '251 191 36', deep: '69 26 3', fg: '9 9 11', swatch: '#fbbf24' },
  emerald: { label: 'Mint', accent: '52 211 153', deep: '2 44 34', fg: '6 26 20', swatch: '#34d399' },
  rose: { label: 'Rose', accent: '251 113 133', deep: '76 5 25', fg: '40 4 14', swatch: '#fb7185' },
  indigo: { label: 'Indigo', accent: '129 140 248', deep: '30 27 75', fg: '17 15 48', swatch: '#818cf8' },
  violet: { label: 'Violet', accent: '167 139 250', deep: '46 16 101', fg: '26 9 60', swatch: '#a78bfa' },
  // All-dark hero; the accent is light so chips and icons stay visible on it.
  zinc: { label: 'Charcoal', accent: '244 244 245', deep: '9 9 11', fg: '9 9 11', swatch: '#27272a' },
};

export const DEFAULT_STOREFRONT = {
  theme_color: 'amber',
  logo_url: null,
  cover_image_url: null,
  banner_link: null,
  banners: [],
  welcome_message: null,
  announcement: null,
  wifi_name: null,
  wifi_password: null,
  show_specials: true,
  show_categories: true,
};

/** Same rule as the server (cafes/models.py StorefrontConfig): a web link, or a page of the diner app. */
export function bannerLinkError(value) {
  const link = String(value ?? '').trim();
  if (!link || /^https?:\/\//i.test(link) || (link.startsWith('/') && !link.startsWith('//'))) return '';
  return 'Start the link with https:// (for example https://instagram.com/yourcafe) or use a menu page such as /user/menu.';
}

export function storefrontTheme(key) {
  return STOREFRONT_THEMES[key] || STOREFRONT_THEMES.amber;
}

/** CSS variables for an element (e.g. the panel's phone preview) so `diner` colours resolve to this theme. */
export function storefrontThemeStyle(key) {
  const theme = storefrontTheme(key);
  return { '--diner-accent': theme.accent, '--diner-accent-deep': theme.deep, '--diner-accent-fg': theme.fg };
}

/** Applies the theme to the whole document (the diner app). */
export function applyStorefrontTheme(key, el = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!el) return;
  Object.entries(storefrontThemeStyle(key)).forEach(([name, value]) => el.style.setProperty(name, value));
}
