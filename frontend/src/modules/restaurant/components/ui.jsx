'use client';

/**
 * Restaurant panel component kit. Every panel screen is built from these pieces so spacing, type,
 * colour and states stay identical everywhere. Colours come from the panel tokens in styles/tokens.css:
 * neutrals for structure, `inverse` for primary actions, and `tone-*` only for status meaning.
 */

import * as React from 'react';
import { Link } from 'react-router-dom';
import { cva } from 'class-variance-authority';
import { ChevronDown, Loader2, Moon, Sun, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useThemeReveal } from '@/shared/ui/theme-toggle';
import { ORDER_STATUS_META, PAYMENT_STATUS_META } from '../lib/order-flow';
import { registerPanelWorker } from '../lib/push';

export { downloadCsv } from '@/shared/ui/csv';

/** Applies the panel design tokens to <html> (so portals and toasts get them) while mounted. */
export function usePanelScope() {
  React.useEffect(() => {
    document.documentElement.dataset.app = 'panel';
    // The panel can be installed (Add to Home Screen) and receive phone alerts; diner pages stay a plain site.
    const added = [
      // ?v= makes phones and browsers pick up the cloche icons instead of the old cached "H".
      ['link', { rel: 'manifest', href: '/panel.webmanifest?v=4' }],
      ['link', { rel: 'apple-touch-icon', href: '/panel-apple-touch-icon.png?v=4' }],
      ['meta', { name: 'apple-mobile-web-app-capable', content: 'yes' }],
      ['meta', { name: 'apple-mobile-web-app-title', content: 'HelloTable' }],
    ].map(([tag, attrs]) => {
      const el = document.createElement(tag);
      Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
      el.dataset.panel = '1';
      document.head.appendChild(el);
      return el;
    });
    registerPanelWorker();
    return () => {
      delete document.documentElement.dataset.app;
      added.forEach((el) => el.remove());
    };
  }, []);
}

// ----------------------------------------------------------------------------- buttons

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium tracking-[-0.01em] transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out select-none active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-fg hover:bg-accent/90 shadow-[0_1px_2px_rgb(0_0_0/0.12),inset_0_0.5px_0_rgb(255_255_255/0.18)]',
        secondary: 'bg-surface text-text border border-border-strong/70 hover:bg-surface-alt shadow-[0_0.5px_1.5px_rgb(0_0_0/0.06)] dark:bg-surface-alt dark:border-border-strong/50 dark:hover:bg-surface-strong',
        ghost: 'text-text-muted hover:text-text hover:bg-text/[0.06]',
        danger: 'bg-tone-red text-white hover:bg-tone-red/90 shadow-[0_1px_2px_rgb(0_0_0/0.12)]',
        'danger-ghost': 'text-tone-red-fg hover:bg-tone-red-soft',
        success: 'bg-tone-green text-white hover:bg-tone-green/90 shadow-[0_1px_2px_rgb(0_0_0/0.12)]',
      },
      size: {
        sm: 'h-7 px-2.5 text-[13px] rounded-[8px] [&_svg]:size-3.5',
        md: 'h-8 px-3.5 text-[13px] rounded-[9px] [&_svg]:size-4',
        lg: 'h-9 px-4 text-sm rounded-[10px] [&_svg]:size-4',
        xl: 'h-11 px-5 text-[15px] rounded-xl [&_svg]:size-[18px]',
        'icon-sm': 'size-7 rounded-[8px] [&_svg]:size-4',
        icon: 'size-8 rounded-[9px] [&_svg]:size-4',
      },
      fullWidth: { true: 'w-full' },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  }
);

export const Button = React.forwardRef(function Button(
  { className, variant, size, fullWidth, loading, isLoading, disabled, children, type = 'button', ...props },
  ref
) {
  const busy = loading ?? isLoading;
  return (
    <button
      ref={ref}
      type={type}
      className={cn(buttonVariants({ variant, size, fullWidth }), className)}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy && <Loader2 className="animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
});

export function ButtonLink({ to, variant, size, fullWidth, className, children, ...props }) {
  return (
    <Link to={to} className={cn(buttonVariants({ variant, size, fullWidth }), className)} {...props}>
      {children}
    </Link>
  );
}

export const IconButton = React.forwardRef(function IconButton(
  { label, size = 'icon', variant = 'ghost', className, children, ...props },
  ref
) {
  return (
    <Button ref={ref} variant={variant} size={size} aria-label={label} title={label} className={className} {...props}>
      {children}
    </Button>
  );
});

/** Light/dark switch with the circular reveal that sweeps out from the button. */
export function ThemeButton({ className }) {
  const { theme, isDark, toggleWithReveal } = useThemeReveal();
  return (
    <IconButton
      label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={toggleWithReveal}
      className={cn('group', className)}
    >
      <span className="inline-flex text-tone-amber transition-transform duration-300 group-hover:rotate-12 group-active:rotate-45">
        {theme !== null && isDark ? <Moon /> : <Sun />}
      </span>
    </IconButton>
  );
}

// ----------------------------------------------------------------------------- badges & status

const TONE_CLASSES = {
  gray: 'bg-tone-gray-soft text-tone-gray-fg border-tone-gray-line',
  blue: 'bg-tone-blue-soft text-tone-blue-fg border-tone-blue-line',
  violet: 'bg-tone-violet-soft text-tone-violet-fg border-tone-violet-line',
  green: 'bg-tone-green-soft text-tone-green-fg border-tone-green-line',
  amber: 'bg-tone-amber-soft text-tone-amber-fg border-tone-amber-line',
  red: 'bg-tone-red-soft text-tone-red-fg border-tone-red-line',
};

/** Badges are soft filled pills (no outline), like iOS status labels. */
const BADGE_CLASSES = {
  gray: 'bg-tone-gray-soft text-tone-gray-fg',
  blue: 'bg-tone-blue-soft text-tone-blue-fg',
  violet: 'bg-tone-violet-soft text-tone-violet-fg',
  green: 'bg-tone-green-soft text-tone-green-fg',
  amber: 'bg-tone-amber-soft text-tone-amber-fg',
  red: 'bg-tone-red-soft text-tone-red-fg',
};

const DOT_CLASSES = {
  gray: 'bg-tone-gray',
  blue: 'bg-tone-blue',
  violet: 'bg-tone-violet',
  green: 'bg-tone-green',
  amber: 'bg-tone-amber',
  red: 'bg-tone-red',
};

/** Order/payment metadata uses semantic names; map them onto the panel's tone palette. */
const META_TONE = { warning: 'amber', info: 'blue', brand: 'violet', success: 'green', neutral: 'gray', danger: 'red' };
export const toneOf = (tone) => META_TONE[tone] ?? tone ?? 'gray';

export function Dot({ tone = 'gray', pulse, className }) {
  return (
    <span className={cn('relative inline-flex size-1.5 shrink-0 rounded-full', DOT_CLASSES[toneOf(tone)], className)}>
      {pulse && <span className={cn('absolute inset-0 rounded-full animate-ping opacity-60', DOT_CLASSES[toneOf(tone)])} />}
    </span>
  );
}

export function Badge({ tone = 'gray', dot, className, children, ...props }) {
  const t = toneOf(tone);
  return (
    <span
      className={cn(
        'inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap',
        BADGE_CLASSES[t],
        className
      )}
      {...props}
    >
      {dot && <Dot tone={t} />}
      {children}
    </span>
  );
}

export function OrderStatusBadge({ status }) {
  const meta = ORDER_STATUS_META[status] ?? { label: status, tone: 'neutral' };
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>;
}

export function PaymentStatusBadge({ status }) {
  const meta = PAYMENT_STATUS_META[status] ?? { label: status, tone: 'warning' };
  return <Badge tone={meta.tone} dot>{meta.label}</Badge>;
}

export function Kbd({ children, className }) {
  return (
    <kbd
      className={cn(
        'inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-border bg-surface-alt px-1.5 font-sans text-[11px] font-medium text-text-subtle',
        className
      )}
    >
      {children}
    </kbd>
  );
}

// ----------------------------------------------------------------------------- layout

export function PageHeader({ title, subtitle, description, actions, meta, className }) {
  const sub = description ?? subtitle;
  return (
    <div className={cn('mb-6 sm:mb-7 flex flex-wrap sm:items-end items-start justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0 flex-1 max-w-full">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="truncate text-2xl sm:text-[26px] font-bold leading-8 tracking-[-0.025em] text-text">{title}</h1>
          {meta}
        </div>
        {sub && <p className="mt-1 max-w-2xl text-[13.5px] sm:text-[14px] leading-5 text-text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-w-full">{actions}</div>}
    </div>
  );
}

export function Card({ className, children, as: Tag = 'div', ...props }) {
  return (
    <Tag className={cn('rounded-card border border-border/70 bg-surface shadow-apple dark:border-border', className)} {...props}>
      {children}
    </Tag>
  );
}

export function CardHeader({ title, description, actions, className, children }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-border/80 px-5 py-3.5', className)}>
      <div className="min-w-0">
        {title && <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-text">{title}</h2>}
        {description && <p className="mt-0.5 text-[13px] text-text-muted">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, children }) {
  return <div className={cn('p-5', className)}>{children}</div>;
}

export function CardFooter({ className, children }) {
  return (
    <div className={cn('flex items-center justify-end gap-2 border-t border-border/80 bg-surface-alt/40 px-5 py-3 rounded-b-card', className)}>
      {children}
    </div>
  );
}

/** Settings-style row: label and explanation on the left, controls on the right (or stacked when stacked=true). */
export function FormSection({ title, description, children, className, stacked = false, action }) {
  if (stacked) {
    return (
      <section className={cn('py-6 first:pt-4 last:pb-4', className)}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-text">{title}</h3>
            {description && <p className="mt-0.5 text-[13px] leading-5 text-text-muted">{description}</p>}
          </div>
          {action}
        </div>
        <div className="min-w-0 space-y-4">{children}</div>
      </section>
    );
  }

  return (
    <section className={cn('grid gap-x-10 gap-y-4 py-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]', className)}>
      <div className="flex items-start justify-between gap-4 md:block">
        <div>
          <h3 className="text-[15px] font-semibold tracking-[-0.01em] text-text">{title}</h3>
          {description && <p className="mt-1 text-[13px] leading-5 text-text-muted">{description}</p>}
        </div>
        {action && <div className="md:mt-3">{action}</div>}
      </div>
      <div className="min-w-0 space-y-4">{children}</div>
    </section>
  );
}

/** Inline notice for things that need attention (open table calls, paused ordering, ...). */
export function Callout({ tone = 'gray', icon, title, children, actions, className }) {
  const t = toneOf(tone);
  return (
    <div className={cn('flex items-start gap-3 rounded-card border px-4 py-3', TONE_CLASSES[t], className)}>
      {icon && <span className="mt-0.5 shrink-0 [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 flex-1 text-[13px] leading-5">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={cn(title && 'mt-0.5', 'opacity-90')}>{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

// ----------------------------------------------------------------------------- stats

/** A row of metrics inside one card, separated by hairlines (reads as one instrument, not four widgets). */
export function StatGroup({ className, children }) {
  const count = React.Children.toArray(children).filter(Boolean).length;
  return (
    // 1px gaps over a border-coloured background draw the dividers at any column count.
    <div
      className={cn(
        'grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border/70 bg-border/70 shadow-apple dark:border-border dark:bg-border',
        // Full rows at any count: 6 as 3 + 3, 5 in one row, otherwise up to 4 across.
        count === 6
          ? 'md:grid-cols-3 lg:grid-cols-3'
          : count === 5
          ? 'sm:grid-cols-3 lg:grid-cols-5'
          : count >= 4
          ? 'md:grid-cols-4 lg:grid-cols-4'
          : count === 3
          ? 'sm:grid-cols-3 lg:grid-cols-3'
          : '',
        // An odd last card fills the row on phones instead of leaving a gap.
        count % 2 === 1 && 'max-sm:[&>*:last-child]:col-span-2',
        className
      )}
    >
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, tone, className }) {
  return (
    <div className={cn('min-w-0 bg-surface px-3.5 py-3 sm:px-5 sm:py-4', className)}>
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-text-muted">
        {tone && <Dot tone={tone} className="size-2" />}
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-1.5 truncate text-xl font-semibold leading-7 sm:text-[28px] sm:leading-8 tracking-[-0.03em] text-text tabular-nums">{value}</p>
      {sub && <p className="mt-1 truncate text-xs text-text-subtle">{sub}</p>}
    </div>
  );
}

export function StatTile({ label, value, sub, tone, className }) {
  return (
    <Card className={className}>
      <Stat label={label} value={value} sub={sub} tone={tone} />
    </Card>
  );
}

// ----------------------------------------------------------------------------- selection controls

export function Segmented({ value, onChange, options, size = 'md', className, label }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      // Never wider than its column: on a tablet the choices scroll sideways instead of breaking onto two lines.
      className={cn('inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-[10px] bg-text/[0.06] p-[3px] dark:bg-surface-alt', className)}
    >
      {options.map((o) => {
        const active = o.value === value;
        const Icon = o.icon;
        return (
          <button
            key={o.value}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[7px] px-3 font-medium transition-all duration-200 ease-out [&_svg]:size-3.5',
              size === 'sm' ? 'h-6 text-xs' : 'h-7 text-[13px]',
              active ? 'bg-surface text-text shadow-thumb dark:bg-surface-strong' : 'text-text-muted hover:text-text'
            )}
          >
            {Icon && <Icon />}
            {o.label}
            {o.count != null && <span className="tabular-nums text-text-subtle">{o.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function ChipToggle({ active, onClick, children, className }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-all duration-150 active:scale-[0.97]',
        active
          ? 'border-transparent bg-inverse text-inverse-fg shadow-[0_1px_2px_rgb(0_0_0/0.12)]'
          : 'border-border bg-surface text-text-muted hover:border-border-strong hover:text-text',
        className
      )}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, disabled, label, size = 'md', className }) {
  const sm = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative inline-flex shrink-0 items-center rounded-full transition-colors duration-200 ease-out disabled:opacity-50',
        sm ? 'h-[18px] w-[30px]' : 'h-6 w-10',
        checked ? 'bg-tone-green' : 'bg-text/[0.14] dark:bg-surface-strong',
        className
      )}
    >
      <span
        className={cn(
          'inline-block rounded-full bg-white shadow-[0_2px_4px_rgb(0_0_0/0.18),0_0_0_0.5px_rgb(0_0_0/0.04)] transition-transform duration-200 ease-[cubic-bezier(0.32,0.72,0,1)]',
          sm ? 'size-[14px]' : 'size-5',
          checked ? (sm ? 'translate-x-[14px]' : 'translate-x-[18px]') : 'translate-x-0.5'
        )}
      />
    </button>
  );
}

export { Toggle as Switch };

// ----------------------------------------------------------------------------- form fields

const controlBase =
  'w-full rounded-input border border-border-strong/60 bg-surface text-sm text-text shadow-[0_0.5px_1px_rgb(0_0_0/0.04)] placeholder:text-text-subtle transition-[border-color,box-shadow] duration-150 hover:border-border-strong focus:border-ring focus:outline-none focus:ring-4 focus:ring-ring/20 disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-text-subtle aria-[invalid=true]:border-tone-red/60 dark:bg-surface-alt dark:border-border-strong/50';

export function FieldLabel({ children, htmlFor, optional, className }) {
  return (
    <label htmlFor={htmlFor} className={cn('mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-text', className)}>
      {children}
      {optional && <span className="font-normal text-text-subtle">Optional</span>}
    </label>
  );
}

function FieldMessage({ hint, error }) {
  if (error) return <p className="mt-1.5 text-xs text-tone-red-fg">{error}</p>;
  if (hint) return <p className="mt-1.5 text-xs text-text-muted">{hint}</p>;
  return null;
}

export const Input = React.forwardRef(function Input({ className, ...props }, ref) {
  return <input ref={ref} className={cn(controlBase, 'h-9 px-3', className)} {...props} />;
});

export const TextField = React.forwardRef(function TextField(
  { label, hint, error, optional, className, wrapperClassName, id, ...props },
  ref
) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  return (
    <div className={cn('w-full', wrapperClassName)}>
      {label && <FieldLabel htmlFor={inputId} optional={optional}>{label}</FieldLabel>}
      <Input ref={ref} id={inputId} aria-invalid={error ? true : undefined} className={className} {...props} />
      <FieldMessage hint={hint} error={error} />
    </div>
  );
});

export const Select = React.forwardRef(function Select(
  { label, hint, error, optional, className, wrapperClassName, id, children, ...props },
  ref
) {
  const autoId = React.useId();
  const selectId = id ?? autoId;
  return (
    <div className={cn('w-full', wrapperClassName)}>
      {label && <FieldLabel htmlFor={selectId} optional={optional}>{label}</FieldLabel>}
      <div className="relative">
        <select
          ref={ref}
          id={selectId}
          aria-invalid={error ? true : undefined}
          className={cn(controlBase, 'h-9 appearance-none pl-3 pr-8', className)}
          {...props}
        >
          {children}
        </select>
        <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
      </div>
      <FieldMessage hint={hint} error={error} />
    </div>
  );
});

export const Textarea = React.forwardRef(function Textarea(
  { label, hint, error, optional, className, wrapperClassName, id, ...props },
  ref
) {
  const autoId = React.useId();
  const areaId = id ?? autoId;
  return (
    <div className={cn('w-full', wrapperClassName)}>
      {label && <FieldLabel htmlFor={areaId} optional={optional}>{label}</FieldLabel>}
      <textarea
        ref={ref}
        id={areaId}
        aria-invalid={error ? true : undefined}
        className={cn(controlBase, 'min-h-[88px] px-3 py-2 leading-5', className)}
        {...props}
      />
      <FieldMessage hint={hint} error={error} />
    </div>
  );
});

// ----------------------------------------------------------------------------- tables

export function Table({ className, children }) {
  return (
    // `relative`: absolutely positioned bits inside the table (screen-reader column labels) stay inside this
    // scroller. Without it they escape it and stretch the whole page sideways on phones and tablets.
    <div className={cn('relative overflow-x-auto', className)}>
      <table className="w-full border-separate border-spacing-0 text-sm">{children}</table>
    </div>
  );
}

export function THead({ children }) {
  return <thead className="[&_th]:bg-surface-alt/50">{children}</thead>;
}

export function TBody({ children }) {
  return <tbody className="[&>tr:last-child>td]:border-b-0">{children}</tbody>;
}

export function TR({ className, onClick, children }) {
  return (
    <tr
      onClick={onClick}
      className={cn('transition-colors hover:bg-surface-alt/60', onClick && 'cursor-pointer active:bg-surface-alt', className)}
    >
      {children}
    </tr>
  );
}

export function TH({ className, align = 'left', children }) {
  return (
    <th
      className={cn(
        'h-9 whitespace-nowrap border-b border-border/80 px-4 text-xs font-medium text-text-subtle first:pl-5',
        align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left',
        className
      )}
    >
      {children}
    </th>
  );
}

export function TD({ className, align = 'left', children, ...props }) {
  return (
    <td
      className={cn(
        'border-b border-border/70 px-4 py-3 align-middle text-text first:pl-5',
        align === 'right' ? 'text-right tabular-nums' : align === 'center' ? 'text-center' : 'text-left',
        className
      )}
      {...props}
    >
      {children}
    </td>
  );
}

// ----------------------------------------------------------------------------- feedback

export function Skeleton({ className }) {
  return <div className={cn('animate-pulse rounded-lg bg-surface-strong/60', className)} />;
}

export function EmptyState({ icon, title, body, description, action, bare, className }) {
  const text = description ?? body;
  const content = (
    <div className={cn('flex flex-col items-center justify-center px-6 py-16 text-center', bare && className)}>
      {icon && (
        <div className="mb-4 flex size-14 items-center justify-center rounded-[16px] bg-surface-alt text-text-subtle [&_svg]:size-6 [&_svg]:stroke-[1.75]">
          {icon}
        </div>
      )}
      <p className="text-[17px] font-semibold tracking-[-0.015em] text-text">{title}</p>
      {text && <p className="mt-1.5 max-w-sm text-[14px] leading-5 text-text-muted">{text}</p>}
      {action && <div className="mt-5 flex items-center gap-2">{action}</div>}
    </div>
  );
  if (bare) return content;
  return <Card className={className}>{content}</Card>;
}

export function OwnerOnly() {
  return <EmptyState title="Owner access only" body="Ask the restaurant owner to open this section." />;
}

// ----------------------------------------------------------------------------- overlays

/** Right-hand sheet for details and forms. Escape and the backdrop close it. */
export function Drawer({ open, onOpenChange, title, description, children, footer, wide }) {
  const panelRef = React.useRef(null);
  // Callers usually pass an inline callback; keep it in a ref so the effect below runs once per open,
  // otherwise every re-render would steal focus back into the drawer.
  const onOpenChangeRef = React.useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;

  React.useEffect(() => {
    if (!open) return undefined;
    const previous = document.body.style.overflow;
    const previousFocus = document.activeElement;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => e.key === 'Escape' && onOpenChangeRef.current(false);
    window.addEventListener('keydown', onKey);
    panelRef.current?.focus();
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener('keydown', onKey);
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div
        className="fixed inset-0 animate-overlay-in bg-black/20 backdrop-blur-[2px] dark:bg-black/55"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cn(
          'relative z-50 flex h-dvh w-full animate-sheet-in flex-col overflow-hidden bg-surface shadow-pop outline-none sm:m-2 sm:h-[calc(100dvh-1rem)] sm:rounded-sheet sm:border sm:border-border/70',
          wide ? 'sm:max-w-[min(720px,calc(100vw-1rem))]' : 'sm:max-w-[min(480px,calc(100vw-1rem))]'
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border/80 px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold leading-6 tracking-[-0.015em] text-text">{title}</h2>
            {description && <div className="mt-0.5 text-[13px] text-text-muted">{description}</div>}
          </div>
          <IconButton
            label="Close"
            size="icon-sm"
            onClick={() => onOpenChange(false)}
            className="-mr-1 rounded-full bg-text/[0.06] text-text-muted hover:bg-text/[0.1] [&_svg]:size-3.5"
          >
            <X />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/80 bg-surface-alt/40 px-4 py-3 sm:px-6">{footer}</div>}
      </div>
    </div>
  );
}
