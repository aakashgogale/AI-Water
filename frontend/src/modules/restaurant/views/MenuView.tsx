'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  Flame,
  FolderPlus,
  HelpCircle,
  ImageIcon,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Tag,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Badge } from '@/shared/ui/badge';
import { Skeleton } from '@/shared/ui/skeleton';
import { VegMarker } from '@/shared/ui/veg-marker';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../api/client';
import {
  useCreateCategory,
  useDeleteCategory,
  useDeleteMenuItem,
  useFullMenu,
  useSaveMenuItem,
  useUpdateCategory,
} from '../api/hooks';
import type { AddOn, Category, MenuItem, MenuItemInput } from '../api/types';
import { paiseToRupeesInput, rupeesToPaise } from '../lib/order-flow';
import { Drawer, EmptyState, FieldLabel, PageHeader, Select, TextField, Textarea, Toggle } from '../components/ui';

const DIETARY_TAGS = [
  { id: 'veg', label: 'Pure Veg', color: 'text-emerald-700 bg-emerald-50 border-emerald-200' },
  { id: 'non-veg', label: 'Non-Veg', color: 'text-rose-700 bg-rose-50 border-rose-200' },
  { id: 'egg', label: 'Contains Egg', color: 'text-amber-700 bg-amber-50 border-amber-200' },
  { id: 'vegan', label: 'Vegan', color: 'text-teal-700 bg-teal-50 border-teal-200' },
  { id: 'jain', label: 'Jain Friendly', color: 'text-sky-700 bg-sky-50 border-sky-200' },
];

const ALLERGENS = [
  'peanuts',
  'tree_nuts',
  'dairy',
  'gluten',
  'eggs',
  'soy',
  'fish',
  'shellfish',
  'mustard',
  'sesame',
];

export function MenuView() {
  const { data, isLoading } = useFullMenu();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [activeCat, setActiveCat] = React.useState<string>('__all');
  const [search, setSearch] = React.useState('');
  const [dietFilter, setDietFilter] = React.useState<'all' | 'veg' | 'non-veg'>('all');
  const [stockFilter, setStockFilter] = React.useState<'all' | 'in_stock' | 'sold_out'>('all');
  const [viewMode, setViewMode] = React.useState<'grid' | 'list'>('grid');
  const [editing, setEditing] = React.useState<MenuItem | 'new' | null>(null);

  const categories = React.useMemo(() => mergeCategories(data?.categories ?? [], data?.items ?? []), [data]);

  const allItems = data?.items ?? [];
  const totalCount = allItems.length;
  const soldOutCount = allItems.filter((i) => !i.is_available).length;
  const inStockCount = totalCount - soldOutCount;
  const promotedCount = allItems.filter((i) => i.is_promoted).length;

  const filteredItems = React.useMemo(() => {
    return allItems.filter((item) => {
      // Category filter
      if (activeCat !== '__all' && item.category !== activeCat) return false;

      // Search filter
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const matchesName = item.name.toLowerCase().includes(q);
        const matchesDesc = item.description?.toLowerCase().includes(q);
        const matchesCat = item.category?.toLowerCase().includes(q);
        if (!matchesName && !matchesDesc && !matchesCat) return false;
      }

      // Diet filter
      if (dietFilter === 'veg') {
        const isVeg = item.dietary_tags.includes('veg') || item.dietary_tags.includes('vegan') || item.dietary_tags.includes('jain');
        const isNonVeg = item.dietary_tags.includes('non-veg') || item.dietary_tags.includes('egg');
        if (!isVeg || isNonVeg) return false;
      } else if (dietFilter === 'non-veg') {
        const isNonVeg = item.dietary_tags.includes('non-veg') || item.dietary_tags.includes('egg');
        if (!isNonVeg) return false;
      }

      // Stock filter
      if (stockFilter === 'in_stock' && !item.is_available) return false;
      if (stockFilter === 'sold_out' && item.is_available) return false;

      return true;
    });
  }, [allItems, activeCat, search, dietFilter, stockFilter]);

  return (
    <>
      <PageHeader
        title="Menu & Catalog"
        subtitle={
          <span className="flex items-center gap-2">
            Instant live sync with customer tables and the AI waiter.
            {soldOutCount > 0 && (
              <span className="inline-flex items-center gap-1 font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-md text-xs">
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                {soldOutCount} sold out
              </span>
            )}
          </span>
        }
        actions={
          <Button size="sm" onClick={() => setEditing('new')} className="shadow-sm">
            <Plus className="w-4 h-4 mr-1.5" /> Add New Item
          </Button>
        }
      />

      {/* Top Level Metric Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-text-muted">Total Dishes</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{totalCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-brand-50 text-brand-600 flex items-center justify-center font-bold">
            <UtensilsCrossed className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">Available / In Stock</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{inStockCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
            <Check className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-rose-600 dark:text-rose-400">Sold Out</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{soldOutCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center font-bold">
            <X className="w-5 h-5" />
          </div>
        </div>

        <div className="p-4 rounded-xl border border-border/80 bg-surface shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-amber-600 dark:text-amber-400">AI Waiter&apos;s Picks</p>
            <p className="text-2xl font-black text-text mt-0.5 tabular-nums">{promotedCount}</p>
          </div>
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
            <Sparkles className="w-5 h-5" />
          </div>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
          <Skeleton className="h-96 rounded-2xl" />
          <div className="space-y-4">
            <Skeleton className="h-12 rounded-xl" />
            <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 6 }).map((_, i) => (
                <Skeleton key={i} className="h-48 rounded-2xl" />
              ))}
            </div>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
          {/* Categories Sidebar */}
          <CategoryPanel
            categories={categories}
            items={allItems}
            active={activeCat}
            onSelect={setActiveCat}
            isOwner={isOwner}
          />

          {/* Right Column: Filters + Dish Catalog */}
          <section className="space-y-4">
            {/* Filter toolbar */}
            <div className="p-3 bg-surface rounded-2xl border border-border/80 shadow-xs flex flex-col md:flex-row gap-3 items-stretch md:items-center justify-between">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
                <input
                  type="text"
                  placeholder="Search dishes by name or ingredients..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  className="w-full pl-9 pr-8 py-2 rounded-xl border border-border bg-bg text-sm text-text placeholder:text-text-muted focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all"
                />
                {search && (
                  <button
                    onClick={() => setSearch('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-text p-0.5 rounded-md"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Quick Filter Badges & View Switcher */}
              <div className="flex items-center gap-2 flex-wrap">
                <div className="flex items-center bg-surface-alt p-1 rounded-xl border border-border/60 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setDietFilter('all')}
                    className={cn('px-2.5 py-1 rounded-lg transition-all', dietFilter === 'all' ? 'bg-surface text-text shadow-xs' : 'text-text-muted hover:text-text')}
                  >
                    All
                  </button>
                  <button
                    type="button"
                    onClick={() => setDietFilter('veg')}
                    className={cn('px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all', dietFilter === 'veg' ? 'bg-emerald-50 text-emerald-700 shadow-xs font-bold' : 'text-text-muted hover:text-emerald-600')}
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500" /> Veg
                  </button>
                  <button
                    type="button"
                    onClick={() => setDietFilter('non-veg')}
                    className={cn('px-2.5 py-1 rounded-lg flex items-center gap-1 transition-all', dietFilter === 'non-veg' ? 'bg-rose-50 text-rose-700 shadow-xs font-bold' : 'text-text-muted hover:text-rose-600')}
                  >
                    <span className="w-2 h-2 rounded-full bg-rose-500" /> Non-Veg
                  </button>
                </div>

                <div className="flex items-center bg-surface-alt p-1 rounded-xl border border-border/60 text-xs font-semibold">
                  <button
                    type="button"
                    onClick={() => setStockFilter('all')}
                    className={cn('px-2.5 py-1 rounded-lg transition-all', stockFilter === 'all' ? 'bg-surface text-text shadow-xs' : 'text-text-muted hover:text-text')}
                  >
                    All Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => setStockFilter('sold_out')}
                    className={cn('px-2.5 py-1 rounded-lg transition-all', stockFilter === 'sold_out' ? 'bg-rose-50 text-rose-700 shadow-xs font-bold' : 'text-text-muted hover:text-rose-600')}
                  >
                    Sold Out
                  </button>
                </div>

                <div className="flex items-center bg-surface-alt p-1 rounded-xl border border-border/60 ml-auto md:ml-0">
                  <button
                    type="button"
                    onClick={() => setViewMode('grid')}
                    aria-label="Grid view"
                    className={cn('p-1.5 rounded-lg transition-all', viewMode === 'grid' ? 'bg-surface text-text shadow-xs' : 'text-text-muted hover:text-text')}
                  >
                    <LayoutGrid className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('list')}
                    aria-label="List view"
                    className={cn('p-1.5 rounded-lg transition-all', viewMode === 'list' ? 'bg-surface text-text shadow-xs' : 'text-text-muted hover:text-text')}
                  >
                    <List className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Dishes Listing */}
            {filteredItems.length === 0 ? (
              <div className="py-12 bg-surface rounded-2xl border border-border/80 shadow-xs">
                <EmptyState
                  icon={<UtensilsCrossed className="w-10 h-10 text-brand-500" />}
                  title={search ? 'No matching dishes found' : 'No items in this category'}
                  body={search ? `No items matched "${search}". Try searching something else.` : 'Add food items with high-res photos, veg/non-veg tags and pricing.'}
                  action={
                    <Button size="sm" onClick={() => setEditing('new')} className="mt-2">
                      <Plus className="w-4 h-4 mr-1.5" /> Add dish to {activeCat === '__all' ? 'menu' : activeCat}
                    </Button>
                  }
                />
              </div>
            ) : viewMode === 'grid' ? (
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {filteredItems.map((item) => (
                  <ItemCard key={item.id} item={item} onEdit={() => setEditing(item)} />
                ))}
              </div>
            ) : (
              <div className="overflow-hidden rounded-2xl border border-border/80 bg-surface shadow-xs">
                <ul className="divide-y divide-border/60">
                  {filteredItems.map((item) => (
                    <ItemRow key={item.id} item={item} onEdit={() => setEditing(item)} />
                  ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      )}

      {editing && (
        <ItemEditor
          item={editing === 'new' ? null : editing}
          categories={categories}
          defaultCategory={activeCat !== '__all' ? activeCat : categories[0]?.name ?? ''}
          isOwner={isOwner}
          onClose={() => setEditing(null)}
        />
      )}
    </>
  );
}

function mergeCategories(categories: Category[], items: MenuItem[]): Category[] {
  const merged = [...categories];
  const known = new Set(categories.map((c) => c.name));
  items.forEach((i) => {
    if (i.category && !known.has(i.category)) {
      known.add(i.category);
      merged.push({ id: `derived:${i.category}`, name: i.category, sort_order: 999, is_active: true });
    }
  });
  return merged.sort((a, b) => a.sort_order - b.sort_order);
}

function CategoryPanel({
  categories,
  items,
  active,
  onSelect,
  isOwner,
}: {
  categories: Category[];
  items: MenuItem[];
  active: string;
  onSelect: (name: string) => void;
  isOwner: boolean;
}) {
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [newName, setNewName] = React.useState('');

  const move = (index: number, dir: -1 | 1) => {
    const a = categories[index];
    const b = categories[index + dir];
    if (!a || !b || a.id.startsWith('derived:') || b.id.startsWith('derived:')) return;
    update.mutate({ id: a.id, patch: { sort_order: index + dir } });
    update.mutate({ id: b.id, patch: { sort_order: index } });
  };

  return (
    <aside className="rounded-2xl border border-border/80 bg-surface p-3 h-fit shadow-xs space-y-1.5">
      <div className="flex items-center justify-between px-2 py-1 mb-1">
        <span className="text-xs font-bold uppercase tracking-wider text-text-muted">Categories</span>
        <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-surface-alt text-text-muted">
          {categories.length}
        </span>
      </div>

      <button
        onClick={() => onSelect('__all')}
        className={cn(
          'w-full flex items-center justify-between px-3 py-2.5 rounded-xl text-sm font-semibold transition-all',
          active === '__all'
            ? 'bg-brand-500 text-white shadow-xs font-bold'
            : 'text-text hover:bg-surface-alt'
        )}
      >
        <span className="flex items-center gap-2">
          <UtensilsCrossed className="w-4 h-4 opacity-75" /> All Dishes
        </span>
        <span
          className={cn(
            'text-xs font-bold px-2 py-0.5 rounded-full',
            active === '__all' ? 'bg-white/20 text-white' : 'bg-surface-alt text-text-muted'
          )}
        >
          {items.length}
        </span>
      </button>

      <div className="space-y-1 max-h-[460px] overflow-y-auto pr-0.5 scrollbar-thin">
        {categories.map((c, idx) => {
          const count = items.filter((i) => i.category === c.name).length;
          const derived = c.id.startsWith('derived:');
          const isSelected = active === c.name;

          return (
            <div
              key={c.id}
              className={cn(
                'group flex items-center rounded-xl transition-all border',
                isSelected
                  ? 'bg-brand-50 border-brand-200 dark:bg-brand-950/40 dark:border-brand-800'
                  : 'border-transparent hover:bg-surface-alt'
              )}
            >
              <button
                onClick={() => onSelect(c.name)}
                className={cn(
                  'flex-1 flex items-center justify-between text-left px-3 py-2 text-sm',
                  isSelected ? 'text-brand-700 dark:text-brand-300 font-bold' : 'text-text',
                  !c.is_active && 'line-through opacity-50'
                )}
              >
                <span className="truncate pr-2">{c.name}</span>
                <span
                  className={cn(
                    'text-xs font-bold px-2 py-0.5 rounded-full shrink-0',
                    isSelected ? 'bg-brand-200/60 dark:bg-brand-800 text-brand-800 dark:text-brand-200' : 'bg-surface-alt text-text-muted'
                  )}
                >
                  {count}
                </span>
              </button>

              {!derived && (
                <div className="flex items-center opacity-0 group-hover:opacity-100 focus-within:opacity-100 pr-1 transition-opacity">
                  <IconBtn label="Move up" onClick={() => move(idx, -1)} disabled={idx === 0}>
                    <ArrowUp className="w-3.5 h-3.5" />
                  </IconBtn>
                  <IconBtn label="Move down" onClick={() => move(idx, 1)} disabled={idx === categories.length - 1}>
                    <ArrowDown className="w-3.5 h-3.5" />
                  </IconBtn>
                  <IconBtn
                    label="Rename"
                    onClick={() => {
                      const name = window.prompt('Rename category (existing items will update):', c.name);
                      if (name && name.trim() && name.trim() !== c.name) update.mutate({ id: c.id, patch: { name: name.trim() } });
                    }}
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </IconBtn>
                  <IconBtn
                    label={c.is_active ? 'Hide from customers' : 'Show to customers'}
                    onClick={() => update.mutate({ id: c.id, patch: { is_active: !c.is_active } })}
                  >
                    {c.is_active ? <EyeOff className="w-3.5 h-3.5 text-text-muted" /> : <Eye className="w-3.5 h-3.5 text-amber-600" />}
                  </IconBtn>
                  {isOwner && (
                    <IconBtn
                      label="Delete category"
                      onClick={() => window.confirm(`Delete category "${c.name}"?`) && remove.mutate(c.id)}
                    >
                      <Trash2 className="w-3.5 h-3.5 text-rose-500" />
                    </IconBtn>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Add Category Form */}
      <form
        className="pt-2 border-t border-border/70 flex gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newName.trim()) return;
          create.mutate({ name: newName.trim(), sort_order: categories.length }, { onSuccess: () => setNewName('') });
        }}
      >
        <input
          type="text"
          placeholder="New category..."
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          className="flex-1 px-3 py-1.5 text-xs rounded-xl border border-border bg-bg text-text placeholder:text-text-muted focus:outline-none focus:ring-1 focus:ring-brand-500"
        />
        <Button
          type="submit"
          size="sm"
          variant="secondary"
          isLoading={create.isPending}
          aria-label="Add category"
          className="h-8 px-2.5 text-xs"
        >
          <Plus className="w-3.5 h-3.5" />
        </Button>
      </form>
    </aside>
  );
}

function IconBtn({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="p-1 rounded-md text-text-muted hover:text-text hover:bg-surface-alt disabled:opacity-30 disabled:pointer-events-none transition-colors"
    >
      {children}
    </button>
  );
}

function ItemCard({ item, onEdit }: { item: MenuItem; onEdit: () => void }) {
  const save = useSaveMenuItem();
  const isVeg = item.dietary_tags.includes('veg') || item.dietary_tags.includes('vegan') || item.dietary_tags.includes('jain');
  const isNonVeg = item.dietary_tags.includes('non-veg') || item.dietary_tags.includes('egg');

  return (
    <div
      className={cn(
        'group relative rounded-2xl border bg-surface transition-all overflow-hidden flex flex-col justify-between shadow-xs hover:shadow-card',
        !item.is_available ? 'border-rose-200/70 bg-rose-50/20' : 'border-border/80'
      )}
    >
      <div>
        {/* Top Image Banner with Quick Badges */}
        <div className="relative h-40 bg-surface-alt overflow-hidden border-b border-border/50">
          {item.image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={item.image_url}
              alt={item.name}
              className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-text-muted/60">
              <UtensilsCrossed className="w-10 h-10 opacity-30" />
              <span className="text-xs mt-1 font-medium">No image</span>
            </div>
          )}

          {/* Floating tags */}
          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
            <div className="bg-surface/95 backdrop-blur-md px-2 py-0.5 rounded-lg border border-border/60 shadow-xs flex items-center gap-1.5">
              {(isVeg || isNonVeg) && <VegMarker isVeg={isVeg && !isNonVeg} />}
              <span className="text-[11px] font-bold text-text">{item.category}</span>
            </div>
            {item.is_promoted && (
              <span className="bg-amber-500 text-white text-[10px] font-bold px-2 py-0.5 rounded-lg shadow-xs flex items-center gap-1">
                <Sparkles className="w-3 h-3" /> Waiter&apos;s Pick
              </span>
            )}
          </div>

          <div className="absolute top-2.5 right-2.5">
            <button
              type="button"
              onClick={onEdit}
              className="w-8 h-8 rounded-xl bg-surface/90 backdrop-blur-md text-text hover:bg-surface flex items-center justify-center shadow-xs border border-border/80 transition-transform active:scale-95"
              aria-label={`Edit ${item.name}`}
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
          </div>

          {!item.is_available && (
            <div className="absolute inset-0 bg-black/45 backdrop-blur-[1px] flex items-center justify-center">
              <span className="bg-rose-600 text-white text-xs font-black uppercase tracking-wider px-3 py-1 rounded-xl shadow-lg">
                Sold Out
              </span>
            </div>
          )}
        </div>

        {/* Card Body */}
        <div className="p-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-bold text-text text-base leading-snug group-hover:text-brand-600 transition-colors">
              {item.name}
            </h3>
            <span className="text-base font-black text-text tabular-nums shrink-0">
              {formatCurrency(item.price_paise)}
            </span>
          </div>

          {item.description && (
            <p className="text-xs text-text-muted mt-1.5 line-clamp-2 leading-relaxed">
              {item.description}
            </p>
          )}

          {/* Add-ons & Allergens Meta */}
          <div className="mt-3 flex items-center gap-2 flex-wrap">
            {item.add_ons.length > 0 && (
              <span className="text-[11px] font-medium text-text-muted bg-surface-alt px-2 py-0.5 rounded-md border border-border/50">
                +{item.add_ons.length} add-ons
              </span>
            )}
            {item.status === 'draft' && (
              <Badge variant="neutral" className="text-[10px]">Draft</Badge>
            )}
            {!item.allergens.is_verified && (
              <Badge variant="warning" className="text-[10px]">Unverified Allergens</Badge>
            )}
          </div>
        </div>
      </div>

      {/* Card Footer: Quick Actions */}
      <div className="px-4 py-3 bg-surface-alt/60 border-t border-border/60 flex items-center justify-between gap-3 text-xs">
        {/* In Stock toggle */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => save.mutate({ id: item.id, data: { is_available: !item.is_available } })}
            className={cn(
              'px-2.5 py-1 rounded-lg font-bold text-xs transition-all flex items-center gap-1.5 border shadow-2xs',
              item.is_available
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:border-emerald-800'
                : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/40 dark:border-rose-800'
            )}
          >
            <span className={cn('w-1.5 h-1.5 rounded-full', item.is_available ? 'bg-emerald-500' : 'bg-rose-500')} />
            {item.is_available ? 'In Stock' : 'Sold Out'}
          </button>
        </div>

        {/* Waiter's Pick toggle button */}
        <button
          type="button"
          onClick={() => save.mutate({ id: item.id, data: { is_promoted: !item.is_promoted } })}
          title="Highlight dish to customers & AI waiter recommendation"
          className={cn(
            'px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1 transition-all',
            item.is_promoted
              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 font-bold'
              : 'text-text-muted hover:text-text'
          )}
        >
          <Sparkles className={cn('w-3.5 h-3.5', item.is_promoted ? 'text-amber-600 fill-amber-500' : 'text-text-muted')} />
          {item.is_promoted ? 'Pick Active' : 'Make Pick'}
        </button>
      </div>
    </div>
  );
}

function ItemRow({ item, onEdit }: { item: MenuItem; onEdit: () => void }) {
  const save = useSaveMenuItem();
  const isVeg = item.dietary_tags.includes('veg') || item.dietary_tags.includes('vegan') || item.dietary_tags.includes('jain');
  const isNonVeg = item.dietary_tags.includes('non-veg') || item.dietary_tags.includes('egg');

  return (
    <li className={cn('flex flex-wrap items-center gap-4 p-4 hover:bg-surface-alt/40 transition-colors', !item.is_available && 'bg-rose-50/20')}>
      {item.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={item.image_url} alt="" className="w-14 h-14 rounded-xl object-cover border border-border/80 shadow-2xs" />
      ) : (
        <div className="w-14 h-14 rounded-xl bg-surface-alt border border-border/80 flex items-center justify-center text-text-muted/50">
          <UtensilsCrossed className="w-6 h-6" />
        </div>
      )}

      <div className="flex-1 min-w-[200px]">
        <div className="flex items-center gap-2">
          {(isVeg || isNonVeg) && <VegMarker isVeg={isVeg && !isNonVeg} />}
          <button onClick={onEdit} className="text-left font-bold text-text hover:text-brand-600 transition-colors">
            {item.name}
          </button>
          {item.is_promoted && (
            <span className="bg-amber-50 text-amber-700 text-[10px] font-bold px-1.5 py-0.5 rounded border border-amber-200">
              Waiter Pick
            </span>
          )}
        </div>
        <p className="text-xs text-text-muted mt-0.5">
          <span className="font-semibold text-text">{item.category}</span>
          {item.add_ons.length > 0 && ` · ${item.add_ons.length} add-ons`}
          {item.description && ` · ${item.description.slice(0, 50)}...`}
        </p>
      </div>

      <div className="text-right">
        <span className="font-black text-text text-base tabular-nums">
          {formatCurrency(item.price_paise)}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => save.mutate({ id: item.id, data: { is_available: !item.is_available } })}
          className={cn(
            'px-3 py-1 rounded-lg text-xs font-bold border transition-all',
            item.is_available
              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
              : 'bg-rose-50 text-rose-700 border-rose-200'
          )}
        >
          {item.is_available ? 'In Stock' : 'Sold Out'}
        </button>

        <Button size="sm" variant="secondary" onClick={onEdit} aria-label={`Edit ${item.name}`}>
          <Pencil className="w-3.5 h-3.5 mr-1" /> Edit
        </Button>
      </div>
    </li>
  );
}

function emptyItem(category: string): MenuItemInput {
  return {
    name: '',
    description: '',
    category,
    price_paise: 0,
    is_available: true,
    is_promoted: false,
    dietary_tags: ['veg'],
    allergens: { contains: [], is_verified: false, notes: '' },
    add_ons: [],
    image_url: '',
    status: 'published',
  };
}

function ItemEditor({
  item,
  categories,
  defaultCategory,
  isOwner,
  onClose,
}: {
  item: MenuItem | null;
  categories: Category[];
  defaultCategory: string;
  isOwner: boolean;
  onClose: () => void;
}) {
  const staffName = usePanelAuth((s) => s.session?.name) ?? 'Staff';
  const save = useSaveMenuItem();
  const remove = useDeleteMenuItem();
  const [form, setForm] = React.useState<MenuItemInput>(() => {
    if (!item) return emptyItem(defaultCategory);
    const { id: _id, ...rest } = item;
    return rest;
  });
  const [price, setPrice] = React.useState(paiseToRupeesInput(item?.price_paise));
  const [newCategory, setNewCategory] = React.useState('');

  const set = <K extends keyof MenuItemInput>(key: K, value: MenuItemInput[K]) => setForm((f) => ({ ...f, [key]: value }));
  const toggleIn = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const category = form.category === '__new' ? newCategory.trim() : form.category;
    const data: MenuItemInput = {
      ...form,
      category,
      name: form.name.trim(),
      price_paise: rupeesToPaise(price),
      image_url: form.image_url?.trim() || null,
      add_ons: form.add_ons.filter((a) => a.name.trim()),
      allergens: {
        ...form.allergens,
        verified_by: form.allergens.is_verified ? form.allergens.verified_by || staffName : null,
        verified_at: form.allergens.is_verified ? form.allergens.verified_at || new Date().toISOString() : null,
      },
    };
    save.mutate({ id: item?.id, data }, { onSuccess: onClose });
  };

  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      title={item ? `Edit "${item.name}"` : 'Add New Menu Item'}
      description="Update pricing, dietary specifications, allergens, and photos."
      wide
      footer={
        <div className="flex gap-3">
          <Button type="submit" form="item-form" className="flex-1 shadow-sm font-bold" isLoading={save.isPending}>
            {item ? 'Save Changes' : 'Publish Dish to Menu'}
          </Button>
          {item && isOwner && (
            <Button
              variant="outlineDanger"
              isLoading={remove.isPending}
              onClick={() =>
                window.confirm(`Delete "${item.name}" permanently? Past customer orders keep their copy.`) &&
                remove.mutate(item.id, { onSuccess: onClose })
              }
            >
              <Trash2 className="w-4 h-4 mr-1.5" /> Delete
            </Button>
          )}
        </div>
      }
    >
      <form id="item-form" onSubmit={submit} className="space-y-6">
        {/* Basic Information */}
        <div className="p-4 rounded-2xl border border-border/80 bg-surface-alt/40 space-y-4">
          <h4 className="text-xs font-bold uppercase tracking-wider text-text-muted">Core Details</h4>

          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              label="Dish Name"
              required
              value={form.name}
              onChange={(e) => set('name', e.target.value)}
              placeholder="e.g. Paneer Butter Masala"
            />
            <TextField
              label="Price (₹)"
              required
              inputMode="decimal"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="240"
              hint="Price in Rupees before GST. Tax rates configured in Settings apply at checkout."
            />
            <div>
              <Select label="Category" value={form.category} onChange={(e) => set('category', e.target.value)} required>
                <option value="" disabled>
                  Choose Category…
                </option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
                <option value="__new">+ Add New Category…</option>
              </Select>
              {form.category === '__new' && (
                <TextField
                  className="mt-2"
                  placeholder="New category name"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  required
                />
              )}
            </div>
            <Select label="Catalog Status" value={form.status} onChange={(e) => set('status', e.target.value as MenuItemInput['status'])}>
              <option value="published">Published (Visible on Table QR Menu)</option>
              <option value="draft">Draft (Hidden from customers)</option>
            </Select>
          </div>

          <Textarea
            label="Dish Description"
            rows={2}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Crisp, tender description with key ingredients. The AI waiter uses this when answering diner questions."
          />

          <div>
            <TextField
              label="Image URL"
              value={form.image_url ?? ''}
              onChange={(e) => set('image_url', e.target.value)}
              placeholder="https://images.unsplash.com/photo-..."
              hint="Provide a high resolution image URL"
            />
            {form.image_url && (
              <div className="mt-2.5 flex items-center gap-3 p-2 bg-surface rounded-xl border border-border/80">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.image_url} alt="Preview" className="w-16 h-16 rounded-lg object-cover border" />
                <div className="text-xs">
                  <p className="font-semibold text-text">Image Preview</p>
                  <p className="text-text-muted truncate max-w-xs">{form.image_url}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Dietary Preferences */}
        <div className="p-4 rounded-2xl border border-border/80 bg-surface-alt/40 space-y-3">
          <FieldLabel>Dietary Classification</FieldLabel>
          <div className="flex flex-wrap gap-2">
            {DIETARY_TAGS.map((t) => {
              const active = form.dietary_tags.includes(t.id);
              return (
                <button
                  type="button"
                  key={t.id}
                  onClick={() => set('dietary_tags', toggleIn(form.dietary_tags, t.id))}
                  className={cn(
                    'px-3.5 py-1.5 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 shadow-2xs',
                    active ? t.color : 'bg-surface text-text-muted border-border hover:border-border/80'
                  )}
                >
                  {active && <Check className="w-3.5 h-3.5" />}
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Allergens & Safety */}
        <div className="p-4 rounded-2xl border border-border/80 bg-surface-alt/40 space-y-3">
          <div className="flex items-center justify-between">
            <FieldLabel>Allergen Warnings</FieldLabel>
            <span className="text-xs text-text-muted">Select all that apply</span>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {ALLERGENS.map((a) => {
              const has = form.allergens.contains.includes(a);
              return (
                <button
                  key={a}
                  type="button"
                  onClick={() => set('allergens', { ...form.allergens, contains: toggleIn(form.allergens.contains, a), is_verified: false })}
                  className={cn(
                    'px-3 py-1 rounded-xl text-xs font-semibold border transition-all capitalize',
                    has
                      ? 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/40 dark:border-rose-800'
                      : 'bg-surface text-text-muted border-border hover:bg-surface-alt'
                  )}
                >
                  {has && '⚠️ '}
                  {a.replace('_', ' ')}
                </button>
              );
            })}
          </div>

          <TextField
            label="Allergen Prep Notes"
            value={form.allergens.notes ?? ''}
            onChange={(e) => set('allergens', { ...form.allergens, notes: e.target.value })}
            placeholder="e.g. Prepared in a kitchen that handles nuts and gluten"
          />

          <div className="pt-2 border-t border-border/60 flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold text-text">Verify Allergen Safety</p>
              <p className="text-xs text-text-muted">
                Until verified by staff, AI waiter alerts customers with safety warnings.
              </p>
            </div>
            <Toggle
              checked={form.allergens.is_verified}
              onChange={(v) => set('allergens', { ...form.allergens, is_verified: v, verified_by: null, verified_at: null })}
            />
          </div>
        </div>

        {/* Add-ons & Customizations */}
        <AddOnsEditor addOns={form.add_ons} onChange={(a) => set('add_ons', a)} />

        {/* Quick Stock & Promotion Controls */}
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="p-3.5 rounded-2xl border border-border/80 bg-surface flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-text">Availability</p>
              <p className="text-xs text-text-muted">{form.is_available ? 'Ready to cook' : 'Marked sold out'}</p>
            </div>
            <Toggle checked={form.is_available} onChange={(v) => set('is_available', v)} />
          </div>

          <div className="p-3.5 rounded-2xl border border-border/80 bg-surface flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-text">Waiter&apos;s Pick</p>
              <p className="text-xs text-text-muted">Recommended by AI waiter</p>
            </div>
            <Toggle checked={form.is_promoted} onChange={(v) => set('is_promoted', v)} />
          </div>
        </div>
      </form>
    </Drawer>
  );
}

function AddOnsEditor({ addOns, onChange }: { addOns: AddOn[]; onChange: (a: AddOn[]) => void }) {
  const update = (i: number, patch: Partial<AddOn>) => onChange(addOns.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));

  return (
    <div className="p-4 rounded-2xl border border-border/80 bg-surface-alt/40 space-y-3">
      <div className="flex items-center justify-between">
        <div>
          <FieldLabel>Portion Add-ons & Extras</FieldLabel>
          <p className="text-xs text-text-muted">Extra cheese, gluten-free bun, extra dip, spicy gravy</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="text-xs"
          onClick={() => onChange([...addOns, { id: `addon_${Date.now().toString(36)}`, name: '', price_paise: 0 }])}
        >
          <Plus className="w-3.5 h-3.5 mr-1" /> Add Option
        </Button>
      </div>

      <div className="space-y-2">
        {addOns.map((a, i) => (
          <div key={a.id} className="flex gap-2 items-center">
            <input
              type="text"
              placeholder="Add-on Name (e.g. Extra Cheddar Cheese)"
              value={a.name}
              onChange={(e) => update(i, { name: e.target.value })}
              className="flex-1 px-3 py-2 text-sm rounded-xl border border-border bg-surface text-text focus:outline-none focus:ring-1 focus:ring-brand-500"
            />
            <div className="relative w-28">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-text-muted">₹</span>
              <input
                type="text"
                inputMode="decimal"
                defaultValue={paiseToRupeesInput(a.price_paise)}
                onChange={(e) => update(i, { price_paise: rupeesToPaise(e.target.value) })}
                className="w-full pl-6 pr-3 py-2 text-sm font-semibold rounded-xl border border-border bg-surface text-text focus:outline-none focus:ring-1 focus:ring-brand-500"
              />
            </div>
            <Button
              type="button"
              variant="tertiary"
              size="icon"
              aria-label="Remove add-on"
              onClick={() => onChange(addOns.filter((_, idx) => idx !== i))}
            >
              <Trash2 className="w-4 h-4 text-rose-500" />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
