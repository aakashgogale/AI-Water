import { cn } from '@/shared/lib/cn';
import { PRODUCT_NAME } from './brand';

const HELLO_MASK = '/brand/hellotable-hello.png';
const TABLE_MASK = '/brand/hellotable-table.png';

const masked = (src) => ({
  WebkitMaskImage: `url(${src})`,
  maskImage: `url(${src})`,
  WebkitMaskSize: '100% 100%',
  maskSize: '100% 100%',
  WebkitMaskRepeat: 'no-repeat',
  maskRepeat: 'no-repeat',
});

/**
 * The HelloTable wordmark, drawn from the official logo in the text colour, so it follows the theme:
 * "Hello" in full colour, "Table" a step softer, as in the logo. Size it with a height class (e.g. `h-6`);
 * the width follows. Use `tone="light"` on dark surfaces so "Table" keeps the logo's subtle contrast.
 */
export function HelloTableLogo({ className, tone = 'dark', title = PRODUCT_NAME }) {
  return (
    <span
      role="img"
      aria-label={title}
      className={cn('relative inline-block h-6 shrink-0 align-middle', className)}
      style={{ aspectRatio: '1430 / 250' }}
    >
      <span className="absolute inset-0 bg-current" style={masked(HELLO_MASK)} aria-hidden="true" />
      <span
        className="absolute inset-0 bg-current"
        style={{ ...masked(TABLE_MASK), opacity: tone === 'light' ? 0.84 : 0.55 }}
        aria-hidden="true"
      />
    </span>
  );
}

/** The square "H" app mark (favicon / app icon), for tight spots like a collapsed sidebar. */
export function HelloTableMark({ className }) {
  return (
    <svg viewBox="0 0 32 32" className={cn('size-8 shrink-0', className)} role="img" aria-label={PRODUCT_NAME}>
      <rect width="32" height="32" rx="7" fill="#2f2f2f" />
      <g fill="#fff">
        <rect x="9.66" y="8" width="3.25" height="16" />
        <rect x="19.09" y="8" width="3.25" height="16" />
        <rect x="9.66" y="14.85" width="12.68" height="3.05" />
      </g>
    </svg>
  );
}

export default HelloTableLogo;
