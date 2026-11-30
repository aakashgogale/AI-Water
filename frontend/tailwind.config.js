/** @type {import('tailwindcss').Config} */
const token = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;
// Status tones for the restaurant panel (defined under html[data-app="panel"] in tokens.css).
const tone = (name) => ({
  DEFAULT: `rgb(var(--tone-${name}) / <alpha-value>)`,
  fg: `rgb(var(--tone-${name}-fg) / <alpha-value>)`,
  soft: `rgb(var(--tone-${name}-soft) / <alpha-value>)`,
  line: `rgb(var(--tone-${name}-line) / <alpha-value>)`,
});
const shadow = (alpha) => `rgb(var(--color-shadow) / calc(${alpha} * var(--shadow-strength, 1)))`;

export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      screens: {
        '2xs': '340px',
        xs: '380px',
      },
      colors: {
        bg: token('bg'),
        surface: {
          DEFAULT: token('surface'),
          alt: token('surface-alt'),
          strong: token('surface-strong'),
        },
        border: {
          DEFAULT: token('border'),
          strong: token('border-strong'),
        },
        text: {
          DEFAULT: token('text'),
          muted: token('text-muted'),
          subtle: token('text-subtle'),
        },
        brand: {
          50: token('brand-50'),
          100: token('brand-100'),
          200: token('brand-200'),
          500: token('brand-500'),
          600: token('brand-600'),
          700: token('brand-700'),
          800: token('brand-800'),
          foreground: token('brand-foreground'),
        },
        success: {
          DEFAULT: token('success'),
          bg: token('success-bg'),
        },
        warning: {
          DEFAULT: token('warning'),
          bg: token('warning-bg'),
        },
        danger: {
          DEFAULT: token('danger'),
          bg: token('danger-bg'),
        },
        info: {
          DEFAULT: token('info'),
          bg: token('info-bg'),
        },
        inverse: {
          DEFAULT: token('inverse'),
          fg: token('inverse-fg'),
        },
        ring: token('ring'),
        // Restaurant panel only (tokens.css): Apple system blue for actions and selection.
        accent: {
          DEFAULT: token('accent'),
          fg: token('accent-fg'),
        },
        sidebar: token('sidebar'),
        // The restaurant's chosen accent on the diner pages (src/shared/constants/storefrontThemes.js).
        // Defaults are the original amber look.
        diner: {
          DEFAULT: 'rgb(var(--diner-accent, 251 191 36) / <alpha-value>)',
          deep: 'rgb(var(--diner-accent-deep, 69 26 3) / <alpha-value>)',
          fg: 'rgb(var(--diner-accent-fg, 9 9 11) / <alpha-value>)',
        },
        tone: {
          gray: tone('gray'),
          blue: tone('blue'),
          violet: tone('violet'),
          green: tone('green'),
          amber: tone('amber'),
          red: tone('red'),
        },
        primary: {
          50: '#eef2ff',
          100: '#e0e7ff',
          200: '#c7d2fe',
          300: '#a5b4fc',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          800: '#3730a3',
          900: '#312e81',
          950: '#1e1b4b',
        },
      },
      borderRadius: {
        input: 'var(--radius-input, 12px)',
        card: 'var(--radius-card, 16px)',
        sheet: 'var(--radius-sheet, 24px)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'fade-up': {
          from: { opacity: '0', transform: 'translateY(14px)' },
          to: { opacity: '1', transform: 'translateY(0)' },
        },
        float: {
          '0%, 100%': { transform: 'translateY(0)' },
          '50%': { transform: 'translateY(-10px)' },
        },
        // Diner cart bar: slides up with a small overshoot, bumps on every add, slides away when emptied.
        'cart-in': {
          '0%': { opacity: '0', transform: 'translateY(140%)' },
          '70%': { opacity: '1', transform: 'translateY(-8%)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'cart-out': {
          from: { opacity: '1', transform: 'translateY(0)' },
          to: { opacity: '0', transform: 'translateY(140%)' },
        },
        'cart-bump': {
          '0%, 100%': { transform: 'scale(1)' },
          '35%': { transform: 'scale(1.035)' },
          '65%': { transform: 'scale(0.99)' },
        },
        'sheet-in': {
          from: { transform: 'translateX(24px)', opacity: '0' },
          to: { transform: 'translateX(0)', opacity: '1' },
        },
        'overlay-in': {
          from: { opacity: '0' },
          to: { opacity: '1' },
        },
        // Ends on `transform: none` with `backwards` fill (below): a transform left on the page wrapper
        // would make every position:fixed child (drawers, kitchen fullscreen) scroll with the page.
        'page-in': {
          from: { opacity: '0', transform: 'translateY(6px)' },
          to: { opacity: '1', transform: 'none' },
        },
        'badge-pop': {
          '0%': { transform: 'scale(0.4)' },
          '60%': { transform: 'scale(1.3)' },
          '100%': { transform: 'scale(1)' },
        },
      },
      animation: {
        'fade-up': 'fade-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) both',
        float: 'float 6s ease-in-out infinite',
        'cart-in': 'cart-in 0.45s cubic-bezier(0.22, 1, 0.36, 1) both',
        'cart-out': 'cart-out 0.25s ease-in both',
        'cart-bump': 'cart-bump 0.4s ease-out',
        'badge-pop': 'badge-pop 0.4s cubic-bezier(0.22, 1, 0.36, 1)',
        'sheet-in': 'sheet-in 0.32s cubic-bezier(0.32, 0.72, 0, 1) both',
        'overlay-in': 'overlay-in 0.2s ease-out both',
        'page-in': 'page-in 0.35s cubic-bezier(0.22, 1, 0.36, 1) backwards',
      },
      boxShadow: {
        soft: `0 2px 8px -2px ${shadow(0.06)}, 0 1px 4px -1px ${shadow(0.04)}`,
        card: `0 4px 16px -4px ${shadow(0.08)}, 0 2px 6px -2px ${shadow(0.04)}`,
        float: `0 10px 30px -5px ${shadow(0.12)}, 0 4px 10px -2px ${shadow(0.06)}`,
        hairline: `0 1px 0 0 ${shadow(0.03)}`,
        pop: `0 0 0 1px ${shadow(0.04)}, 0 8px 24px -6px ${shadow(0.14)}, 0 2px 6px -2px ${shadow(0.06)}`,
        // Apple-style resting elevation for grouped cards, and the raised thumb of segmented controls.
        apple: `0 0 0 0.5px ${shadow(0.05)}, 0 1px 2px ${shadow(0.04)}, 0 2px 8px -2px ${shadow(0.04)}`,
        thumb: `0 0 0 0.5px ${shadow(0.06)}, 0 2px 4px -1px ${shadow(0.12)}, 0 1px 1px ${shadow(0.04)}`,
      },
    },
  },
  plugins: [],
};
