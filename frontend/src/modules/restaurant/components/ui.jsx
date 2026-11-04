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

export { downloadCsv } from '@/shared/ui/csv';

/** Applies the panel design tokens to <html> (so portals and toasts get them) while mounted. */
export function usePanelScope() {
  React.useEffect(() => {
    document.documentElement.dataset.app = 'panel';
    return () => {
      delete document.documentElement.dataset.app;
    };
  }, []);
}

// ----------------------------------------------------------------------------- buttons

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-1.5 whitespace-nowrap font-medium transition-colors select-none disabled:pointer-events-none disabled:opacity-50 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        primary: 'bg-inverse text-inverse-fg hover:bg-inverse/85 shadow-hairline',
        secondary: 'bg-surface text-text border border-border hover:bg-surface-alt hover:border-border-strong shadow-hairline',
        ghost: 'text-text-muted hover:text-text hover:bg-surface-alt',
        danger: 'bg-tone-red text-white hover:bg-tone-red/90 shadow-hairline',
        'danger-ghost': 'text-tone-red-fg hover:bg-tone-red-soft',
        success: 'bg-tone-green text-white hover:bg-tone-green/90 shadow-hairline dark:text-black',
      },
      size: {
        sm: 'h-7 px-2.5 text-[13px] rounded-md [&_svg]:size-3.5',
        md: 'h-8 px-3 text-[13px] rounded-md [&_svg]:size-4',
        lg: 'h-9 px-3.5 text-sm rounded-lg [&_svg]:size-4',
        xl: 'h-11 px-4 text-[15px] rounded-lg [&_svg]:size-[18px]',
        'icon-sm': 'size-7 rounded-md [&_svg]:size-4',
        icon: 'size-8 rounded-md [&_svg]:size-4',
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
        'inline-flex h-[22px] items-center gap-1.5 rounded-md border px-2 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[t],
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
        'inline-flex h-5 min-w-5 items-center justify-center rounded border border-border bg-surface px-1 font-sans text-[11px] font-medium text-text-subtle',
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
    <div className={cn('mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3', className)}>
      <div className="min-w-0">
        <div className="flex items-center gap-2.5">
          <h1 className="truncate text-xl font-semibold leading-7 tracking-[-0.015em] text-text">{title}</h1>
          {meta}
        </div>
        {sub && <p className="mt-0.5 max-w-2xl text-[13px] leading-5 text-text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Card({ className, children, as: Tag = 'div', ...props }) {
  return (
    <Tag className={cn('rounded-card border border-border bg-surface shadow-hairline', className)} {...props}>
      {children}
    </Tag>
  );
}

export function CardHeader({ title, description, actions, className, children }) {
  return (
    <div className={cn('flex items-start justify-between gap-4 border-b border-border px-4 py-3', className)}>
      <div className="min-w-0">
        {title && <h2 className="text-sm font-semibold text-text">{title}</h2>}
        {description && <p className="mt-0.5 text-[13px] text-text-muted">{description}</p>}
        {children}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

export function CardBody({ className, children }) {
  return <div className={cn('p-4', className)}>{children}</div>;
}

export function CardFooter({ className, children }) {
  return (
    <div className={cn('flex items-center justify-end gap-2 border-t border-border bg-surface-alt/50 px-4 py-3 rounded-b-card', className)}>
      {children}
    </div>
  );
}

/** Settings-style row: label and explanation on the left, controls on the right. */
export function FormSection({ title, description, children, className }) {
  return (
    <section className={cn('grid gap-x-10 gap-y-4 py-6 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)]', className)}>
      <div>
        <h3 className="text-sm font-semibold text-text">{title}</h3>
        {description && <p className="mt-1 text-[13px] leading-5 text-text-muted">{description}</p>}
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
        'grid grid-cols-2 gap-px overflow-hidden rounded-card border border-border bg-border shadow-hairline',
        count >= 4 ? 'lg:grid-cols-4' : count === 3 ? 'lg:grid-cols-3' : '',
        className
      )}
    >
      {children}
    </div>
  );
}

export function Stat({ label, value, sub, tone, className }) {
  return (
    <div className={cn('min-w-0 bg-surface px-4 py-3.5', className)}>
      <p className="flex items-center gap-1.5 text-[13px] font-medium text-text-muted">
        {tone && <Dot tone={tone} />}
        <span className="truncate">{label}</span>
      </p>
      <p className="mt-1 truncate text-[22px] font-semibold leading-7 tracking-[-0.02em] text-text tabular-nums">{value}</p>
      {sub && <p className="mt-0.5 truncate text-xs text-text-subtle">{sub}</p>}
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
      className={cn('inline-flex items-center gap-0.5 rounded-lg border border-border bg-surface-alt p-0.5', className)}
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
              'inline-flex items-center gap-1.5 rounded-md px-2.5 font-medium transition-colors [&_svg]:size-3.5',
              size === 'sm' ? 'h-6 text-xs' : 'h-7 text-[13px]',
              active ? 'bg-surface text-text shadow-hairline ring-1 ring-border' : 'text-text-muted hover:text-text'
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
        'inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[13px] font-medium transition-colors',
        active
          ? 'border-transparent bg-inverse text-inverse-fg'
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
        'relative inline-flex shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        sm ? 'h-4 w-7' : 'h-5 w-9',
        checked ? 'bg-inverse' : 'bg-border-strong',
        className
      )}
    >
      <span
        className={cn(
          'inline-block rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.2)] transition-transform',
          sm ? 'size-3' : 'size-4',
          checked ? 'bg-inverse-fg' : 'bg-white dark:bg-text-muted',
          checked ? (sm ? 'translate-x-[14px]' : 'translate-x-[18px]') : 'translate-x-0.5'
        )}
      />
    </button>
  );
}

export { Toggle as Switch };

// ----------------------------------------------------------------------------- form fields

const controlBase =
  'w-full rounded-input border border-border bg-surface text-sm text-text placeholder:text-text-subtle transition-colors hover:border-border-strong focus:border-ring/60 focus:outline-none focus:ring-[3px] focus:ring-ring/15 disabled:cursor-not-allowed disabled:bg-surface-alt disabled:text-text-subtle aria-[invalid=true]:border-tone-red/60';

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
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full border-separate border-spacing-0 text-sm">{children}</table>
    </div>
  );
}

export function THead({ children }) {
  return <thead className="[&_th]:bg-surface-alt/60">{children}</thead>;
}

export function TBody({ children }) {
  return <tbody className="[&>tr:last-child>td]:border-b-0">{children}</tbody>;
}

export function TR({ className, onClick, children }) {
  return (
    <tr
      onClick={onClick}
      className={cn('transition-colors hover:bg-surface-alt/50', onClick && 'cursor-pointer', className)}
    >
      {children}
    </tr>
  );
}

export function TH({ className, align = 'left', children }) {
  return (
    <th
      className={cn(
        'h-9 whitespace-nowrap border-b border-border px-4 text-xs font-medium text-text-muted first:pl-4',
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
        'border-b border-border px-4 py-2.5 align-middle text-text',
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
  return <div className={cn('animate-pulse rounded-md bg-surface-strong/70', className)} />;
}

export function EmptyState({ icon, title, body, description, action, bare, className }) {
  const text = description ?? body;
  const content = (
    <div className={cn('flex flex-col items-center justify-center px-6 py-14 text-center', bare && className)}>
      {icon && (
        <div className="mb-4 flex size-10 items-center justify-center rounded-lg border border-border bg-surface text-text-subtle shadow-hairline [&_svg]:size-5">
          {icon}
        </div>
      )}
      <p className="text-sm font-semibold text-text">{title}</p>
      {text && <p className="mt-1 max-w-sm text-[13px] leading-5 text-text-muted">{text}</p>}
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
      <div className="fixed inset-0 bg-black/25 dark:bg-black/60" onClick={() => onOpenChange(false)} aria-hidden="true" />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        className={cn(
          'relative z-50 flex h-dvh w-full flex-col border-l border-border bg-surface shadow-pop outline-none',
          wide ? 'sm:max-w-[720px]' : 'sm:max-w-[480px]'
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-6 text-text">{title}</h2>
            {description && <div className="mt-0.5 text-[13px] text-text-muted">{description}</div>}
          </div>
          <IconButton label="Close" size="icon-sm" onClick={() => onOpenChange(false)} className="-mr-1.5">
            <X />
          </IconButton>
        </div>
        <div className="flex-1 overflow-y-auto px-5 py-5">{children}</div>
        {footer && <div className="flex items-center justify-end gap-2 border-t border-border bg-surface-alt/50 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}
