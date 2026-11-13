'use client';

import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Loader2, Search } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { useDebounce } from '@/shared/hooks/useDebounce';
import { panelFetch } from '../api/client';
import { orderNo, orderPlace } from '../lib/order-flow';
import { Kbd, OrderStatusBadge } from './ui';

/**
 * Ctrl/Cmd+K palette: jump to any panel page, or find an order by number, guest name or phone.
 * `pages` comes from the shell's navigation so the two never drift apart.
 */
export function CommandPalette({ open, onOpenChange, pages, onOpenOrder }) {
  const navigate = useNavigate();
  const [query, setQuery] = React.useState('');
  const [active, setActive] = React.useState(0);
  const inputRef = React.useRef(null);
  const listRef = React.useRef(null);
  const q = useDebounce(query.trim(), 200);

  const { data: found, isFetching } = useQuery({
    queryKey: ['panel', 'palette-orders', q],
    queryFn: () => panelFetch('/v1/admin/orders', { query: { q, limit: 6 } }),
    enabled: open && q.length >= 2,
    staleTime: 10_000,
  });

  // Reset on close, not on open: resetting after opening would wipe keystrokes typed right after Ctrl+K.
  React.useEffect(() => {
    if (open) {
      inputRef.current?.focus();
    } else {
      setQuery('');
      setActive(0);
    }
  }, [open]);

  const items = React.useMemo(() => {
    const needle = query.trim().toLowerCase();
    const pageItems = pages
      .filter((p) => !needle || p.label.toLowerCase().includes(needle) || p.section.toLowerCase().includes(needle))
      .map((p) => ({ kind: 'page', key: p.href, ...p }));
    // While the debounce catches up, `found` still belongs to the previous term; never show those results.
    const current = q === query.trim();
    const orderItems = current ? (found?.orders ?? []).map((o) => ({ kind: 'order', key: o.id, order: o })) : [];
    return [...orderItems, ...pageItems];
  }, [pages, query, q, found]);

  React.useEffect(() => setActive(0), [query, found]);

  React.useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  if (!open) return null;

  const choose = (item) => {
    onOpenChange(false);
    if (item.kind === 'page') navigate(item.href);
    else onOpenOrder(item.order.id);
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, items.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && items[active]) {
      e.preventDefault();
      choose(items[active]);
    } else if (e.key === 'Escape') {
      e.stopPropagation(); // close only the palette, not a drawer open underneath it
      onOpenChange(false);
    }
  };

  const orderCount = items.filter((i) => i.kind === 'order').length;

  return (
    <div className="fixed inset-0 z-[60] flex items-start justify-center px-4 pt-[12vh]">
      <div
        className="fixed inset-0 animate-overlay-in bg-black/20 backdrop-blur-[2px] dark:bg-black/55"
        onClick={() => onOpenChange(false)}
        aria-hidden="true"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Search"
        className="relative w-full max-w-[600px] animate-page-in overflow-hidden rounded-[16px] border border-border/70 bg-surface/90 shadow-pop backdrop-blur-2xl backdrop-saturate-150"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search className="size-4 shrink-0 text-text-subtle" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="Search pages, order number, guest name or phone…"
            className="h-14 flex-1 bg-transparent text-[17px] tracking-[-0.015em] text-text placeholder:text-text-subtle outline-none"
            role="combobox"
            aria-expanded="true"
            aria-controls="palette-list"
            aria-activedescendant={items[active] ? `palette-${items[active].key}` : undefined}
          />
          {isFetching && <Loader2 className="size-4 animate-spin text-text-subtle" />}
          <Kbd>Esc</Kbd>
        </div>

        <div ref={listRef} id="palette-list" role="listbox" className="max-h-[min(60vh,420px)] overflow-y-auto overscroll-contain p-1.5">
          {items.length === 0 ? (
            <p className="px-3 py-8 text-center text-[13px] text-text-muted">
              {q.length >= 2 && !isFetching ? 'No pages or orders match.' : 'Nothing matches.'}
            </p>
          ) : (
            items.map((item, i) => (
              <React.Fragment key={item.key}>
                {(i === 0 || items[i - 1].kind !== item.kind || (item.kind === 'page' && items[i - 1].section !== item.section)) && (
                  <p className="px-2.5 pb-1 pt-2.5 text-xs font-medium text-text-subtle first:pt-1">
                    {item.kind === 'order' ? 'Orders' : item.section}
                  </p>
                )}
                <button
                  type="button"
                  id={`palette-${item.key}`}
                  role="option"
                  aria-selected={i === active}
                  data-active={i === active}
                  onMouseMove={() => setActive(i)}
                  onClick={() => choose(item)}
                  className={cn(
                    'flex w-full items-center gap-3 rounded-[9px] px-2.5 py-2 text-left text-[13.5px] text-text',
                    i === active && 'bg-accent text-accent-fg [&_*]:!text-accent-fg/90'
                  )}
                >
                  {item.kind === 'page' ? (
                    <>
                      <item.icon className="size-4 shrink-0 text-text-muted" />
                      <span className="flex-1 truncate">{item.label}</span>
                    </>
                  ) : (
                    <>
                      <span className="w-[68px] shrink-0 font-mono text-xs text-text-muted">
                        {item.order.order_no || orderNo(item.order.id)}
                      </span>
                      <span className="flex-1 truncate">
                        {orderPlace(item.order)}
                        {item.order.customer_name && <span className="text-text-muted"> · {item.order.customer_name}</span>}
                      </span>
                      <OrderStatusBadge status={item.order.order_status} />
                      <span className="w-16 shrink-0 text-right tabular-nums text-text-muted">{formatCurrency(item.order.total_paise)}</span>
                    </>
                  )}
                  {i === active && <CornerDownLeft className="size-3.5 shrink-0 text-text-subtle" />}
                </button>
              </React.Fragment>
            ))
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border bg-surface-alt/50 px-4 py-2 text-xs text-text-subtle">
          <span className="flex items-center gap-1.5">
            <Kbd>↑</Kbd>
            <Kbd>↓</Kbd> to move <Kbd className="ml-1.5">Enter</Kbd> to open
          </span>
          {orderCount > 0 && <span>{orderCount} order{orderCount === 1 ? '' : 's'}</span>}
        </div>
      </div>
    </div>
  );
}
