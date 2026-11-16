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

/** The cloche mark from the logo (transparent), as on the website. Size it with a height class; width follows. */
export const MARK_SRC = '/brand/hellotable-mark.png';

export function HelloTableCloche({ className, title }) {
  return (
    <img
      src={MARK_SRC}
      alt={title ?? ''}
      aria-hidden={title ? undefined : true}
      className={cn('inline-block h-6 w-auto shrink-0 object-contain align-middle', className)}
      style={{ aspectRatio: '355 / 257' }}
      draggable={false}
    />
  );
}

/** The app icon: the cloche on a white rounded tile (the favicon), for tight spots like a collapsed sidebar. */
export function HelloTableMark({ className }) {
  return (
    <span
      role="img"
      aria-label={PRODUCT_NAME}
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-[22%] bg-white ring-1 ring-black/5', className)}
    >
      <HelloTableCloche className="h-[58%]" />
    </span>
  );
}

/** Mark and wordmark together, the way the website shows the logo. Size with a height class on the wordmark. */
export function HelloTableLockup({ className, wordmarkClassName = 'h-6', markClassName, tone }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <HelloTableCloche className={cn('h-[1.6em]', markClassName)} />
      <HelloTableLogo className={wordmarkClassName} tone={tone} />
    </span>
  );
}

export default HelloTableLogo;
