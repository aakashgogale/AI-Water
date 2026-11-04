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
      },
      animation: {
        'fade-up': 'fade-up 0.6s cubic-bezier(0.22, 1, 0.36, 1) both',
        float: 'float 6s ease-in-out infinite',
      },
      boxShadow: {
        soft: `0 2px 8px -2px ${shadow(0.06)}, 0 1px 4px -1px ${shadow(0.04)}`,
        card: `0 4px 16px -4px ${shadow(0.08)}, 0 2px 6px -2px ${shadow(0.04)}`,
        float: `0 10px 30px -5px ${shadow(0.12)}, 0 4px 10px -2px ${shadow(0.06)}`,
        hairline: `0 1px 0 0 ${shadow(0.03)}`,
        pop: `0 0 0 1px ${shadow(0.04)}, 0 8px 24px -6px ${shadow(0.14)}, 0 2px 6px -2px ${shadow(0.06)}`,
      },
    },
  },
  plugins: [],
};
