'use client';

import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { LayoutList, Pencil, Plus, ScanText, Search, Sparkles, Star, UtensilsCrossed, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../../api/client';
import { useAccess, useCafe, useFullMenu, useMenuImports, useSaveMenuItem } from '../../api/hooks';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  EmptyState,
  IconButton,
  Input,
  PageHeader,
  Segmented,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
} from '../../components/ui';
import { CategoryDrawer } from './MenuCategoriesView';
import { AvailabilityControl } from '../../components/AvailabilityControl';
import { FoodTypeMark, PhotoThumb, StockPill, foodTypeOf, isSoldOutByStock, menuCategories } from './menuShared';

// Sentinel for "every category"; cannot collide with a real category name.
const ALL = '__all__';

const FILTERS = [
  { value: 'all', label: 'All', test: () => true },
  { value: 'recommended', label: 'Recommended', test: (i) => i.is_promoted },
  { value: 'out', label: 'Out of stock', test: (i) => i.is_available === false || isSoldOutByStock(i) },
  { value: 'no-photo', label: 'No photo', test: (i) => !i.image_url },
  { value: 'not-live', label: 'Not live', test: (i) => i.status !== 'published' },
];

/**
 * Menu: dishes by category with search, quick filters and inline stock / recommended switches. Adding or
 * editing a dish opens the item page; every save goes straight to the live menu with no approval step.
 */
export function HubMenuView() {
  const navigate = useNavigate();
  const { data: cafe } = useCafe();
  const { data: menu, isLoading, isError, refetch } = useFullMenu();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  // Staff given only "Mark dishes sold out" switch dishes in and out of stock; editing is for "Edit the menu".
  const canEdit = useAccess().can('menu_edit');
  const [category, setCategory] = React.useState(ALL);
  const [filter, setFilter] = React.useState('all');
  const [query, setQuery] = React.useState('');
  const [addingCategory, setAddingCategory] = React.useState(false);
  const { data: importDrafts } = useMenuImports();
  const pendingImport = (importDrafts ?? [])[0];

  const items = menu?.items ?? [];
  const categories = React.useMemo(() => menuCategories(menu), [menu]);
  const activeFilter = FILTERS.find((f) => f.value === filter) ?? FILTERS[0];
  const q = query.trim().toLowerCase();

  const inCategory = category === ALL ? items : items.filter((i) => i.category === category);
  const shown = inCategory
    .filter(activeFilter.test)
    .filter((i) => !q || [i.name, i.description, i.category].some((v) => String(v || '').toLowerCase().includes(q)))
    .sort((a, b) => {
      const ca = categories.findIndex((c) => c.name === a.category);
      const cb = categories.findIndex((c) => c.name === b.category);
      return ca - cb || a.name.localeCompare(b.name);
    });

  const outCount = items.filter((i) => i.is_available === false || isSoldOutByStock(i)).length;
  const selectedCategory = categories.find((c) => c.name === category);
  const newItem = () => navigate('/restaurant/menu/item/new', { state: { category: category === ALL ? undefined : category } });

  return (
    <div>
      <PageHeader
        title="Menu"
        description={`${cafe?.name ? `${cafe.name} · ` : ''}Dishes go live on table menus and the AI waiter as soon as you save. No approval needed.`}
        actions={
          canEdit && (
          <>
            <ButtonLink to="/restaurant/menu/categories">
              <LayoutList />
              Categories
            </ButtonLink>
            <ButtonLink to="/restaurant/menu/import">
              <ScanText />
              Import from photo
            </ButtonLink>
            {isOwner && (
              <Button onClick={() => setAddingCategory(true)}>
                <Plus />
                Add category
              </Button>
            )}
            <Button variant="primary" onClick={newItem}>
              <Plus />
              Add item
            </Button>
          </>
          )
        }
      />

      {pendingImport && (
        <Callout
          tone="amber"
          icon={<ScanText />}
          title="An imported menu is waiting for your review"
          className="mb-6"
          actions={
            <ButtonLink to={`/restaurant/menu/import/${pendingImport.id}`} variant="primary" size="sm">
              Review {pendingImport.item_count} dishes
            </ButtonLink>
          }
        >
          Nothing from it is live yet. Check the dishes and prices, then approve to publish them.
        </Callout>
      )}

      <StatGroup className="mb-6">
        <Stat label="Dishes" value={items.length} sub={`${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}`} />
        <Stat label="In stock" tone="green" value={items.length - outCount} sub="Orderable right now" />
        <Stat label="Out of stock" tone="amber" value={outCount} sub="Shown as sold out" />
        <Stat label="Today's special" tone="amber" value={items.filter((i) => i.special_today).length} sub="Top of the diner menu, ends at midnight" />
        <Stat label="Recommended" tone="violet" value={items.filter((i) => i.is_promoted).length} sub="Bestsellers & AI waiter picks" />
        <Stat label="Without photo" value={items.filter((i) => !i.image_url).length} sub="Add photos to sell more" />
      </StatGroup>

      {isLoading ? (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <Skeleton className="h-72 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </div>
      ) : isError ? (
        <EmptyState
          title="Could not load the menu"
          description="Check the connection and try again."
          action={<Button onClick={() => refetch()}>Try again</Button>}
        />
      ) : items.length === 0 && categories.length === 0 ? (
        <EmptyState
          icon={<UtensilsCrossed />}
          title="Your menu is empty"
          description="Add a category such as Starters, then add dishes with a photo, price and sizes."
          action={
            <>
              {isOwner && <Button onClick={() => setAddingCategory(true)}>Add category</Button>}
              {canEdit && <Button variant="primary" onClick={newItem}>
                <Plus />
                Add item
              </Button>}
            </>
          }
        />
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          {/* Categories */}
          <Card className="overflow-hidden lg:sticky lg:top-20">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <h2 className="text-sm font-semibold text-text">Categories</h2>
              <span className="text-xs tabular-nums text-text-subtle">{categories.length}</span>
            </div>
            <nav className="max-h-[60vh] overflow-y-auto p-1.5" aria-label="Filter by category">
              {[{ id: ALL, name: ALL, label: 'All dishes', count: items.length }, ...categories.map((c) => ({ ...c, label: c.name, count: items.filter((i) => i.category === c.name).length }))].map(
                (c) => {
                  const active = category === c.name;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCategory(c.name)}
                      aria-current={active ? 'true' : undefined}
                      className={cn(
                        'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-[13px] transition-colors',
                        active ? 'bg-surface-alt font-medium text-text' : 'text-text-muted hover:bg-surface-alt/60 hover:text-text'
                      )}
                    >
                      <span className="min-w-0 flex-1 truncate">{c.label}</span>
                      {c.is_active === false && <Badge className="shrink-0">Off</Badge>}
                      <span className="shrink-0 tabular-nums text-text-subtle">{c.count}</span>
                    </button>
                  );
                }
              )}
            </nav>
          </Card>

          {/* Dishes */}
          <Card className="min-w-0 overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
                <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search dishes" aria-label="Search dishes" className="pl-8 pr-8" />
                {query && (
                  <IconButton label="Clear search" size="icon-sm" onClick={() => setQuery('')} className="absolute right-0.5 top-1/2 -translate-y-1/2">
                    <X />
                  </IconButton>
                )}
              </div>
              <Segmented
                label="Filter dishes"
                value={filter}
                onChange={setFilter}
                options={FILTERS.map((f) => ({ value: f.value, label: f.label, count: inCategory.filter(f.test).length }))}
              />
            </div>

            {selectedCategory?.is_active === false && (
              <p className="border-b border-border bg-tone-amber-soft px-4 py-2 text-xs text-tone-amber-fg">
                {selectedCategory.name} is switched off, so diners don&apos;t see these dishes. Turn it on from Categories.
              </p>
            )}

            {shown.length === 0 ? (
              <EmptyState
                bare
                title={inCategory.length === 0 ? 'No dishes in this category yet' : 'No dishes match'}
                description={inCategory.length === 0 ? 'Add the first dish with a photo and price.' : 'Try another filter or search.'}
                action={
                  inCategory.length === 0 && canEdit && (
                    <Button variant="primary" onClick={newItem}>
                      <Plus />
                      Add item
                    </Button>
                  )
                }
              />
            ) : (
              <Table>
                <THead>
                  <tr>
                    <TH>Dish</TH>
                    {category === ALL && <TH>Category</TH>}
                    <TH align="right">Price</TH>
                    <TH>Prep time</TH>
                    <TH>In stock</TH>
                    <TH align="right">
                      <span className="sr-only">Actions</span>
                    </TH>
                  </tr>
                </THead>
                <TBody>
                  {shown.map((item) => (
                    <DishRow key={item.id} item={item} showCategory={category === ALL} canEdit={canEdit} onOpen={() => navigate(`/restaurant/menu/item/${item.id}`)} />
                  ))}
                </TBody>
              </Table>
            )}
          </Card>
        </div>
      )}

      {addingCategory && <CategoryDrawer category={null} categories={categories} onClose={() => setAddingCategory(false)} />}
    </div>
  );
}

function DishRow({ item, showCategory, onOpen, canEdit = true }) {
  const save = useSaveMenuItem();
  const sizes = item.variants ?? [];
  const live = item.status === 'published';
  const stop = (e) => e.stopPropagation();

  return (
    <TR onClick={canEdit ? onOpen : undefined} className={cn(!live && 'opacity-60')}>
      <TD>
        <div className="flex items-center gap-3">
          <PhotoThumb url={item.image_url} className="size-11" />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-medium text-text">
              <FoodTypeMark type={foodTypeOf(item)} />
              <span className="truncate">{item.name}</span>
              <StockPill item={item} />
            </p>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {item.description && <span className="max-w-[320px] truncate text-xs text-text-muted">{item.description}</span>}
              {item.special_today && <Badge tone="amber">Today&apos;s special{item.special_note ? ` · ${item.special_note}` : ''}</Badge>}
              {item.is_promoted && <Badge tone="violet">Recommended</Badge>}
              {!live && <Badge>Not live</Badge>}
              {sizes.length > 0 && <Badge>{sizes.length} sizes</Badge>}
            </div>
          </div>
        </div>
      </TD>
      {showCategory && <TD className="whitespace-nowrap text-[13px] text-text-muted">{item.category}</TD>}
      <TD align="right" className="whitespace-nowrap">
        <span className="font-medium">{formatCurrency(item.price_paise)}</span>
        {sizes.length > 0 && (
          <span className="block text-xs text-text-muted">{sizes.map((s) => `${s.name} ${formatCurrency(s.price_paise)}`).join(' · ')}</span>
        )}
      </TD>
      <TD className="whitespace-nowrap text-[13px] text-text-muted">{item.preparation_time || '—'}</TD>
      <TD onClick={stop}>
        <AvailabilityControl item={item} save={save} />
      </TD>
      <TD align="right" onClick={stop}>
        {canEdit && (
        <div className="flex items-center justify-end gap-0.5">
          <IconButton
            label={item.special_today ? "Remove from today's special" : "Make today's special"}
            size="icon-sm"
            className={cn(item.special_today && 'text-tone-amber-fg [&_svg]:fill-current')}
            onClick={() => save.mutate({ id: item.id, data: { special_today: !item.special_today } })}
          >
            <Star />
          </IconButton>
          <IconButton
            label={item.is_promoted ? 'Remove from recommended' : 'Mark as recommended'}
            size="icon-sm"
            className={cn(item.is_promoted && 'text-tone-violet-fg')}
            onClick={() => save.mutate({ id: item.id, data: { is_promoted: !item.is_promoted } })}
          >
            <Sparkles />
          </IconButton>
          <IconButton label={`Edit ${item.name}`} size="icon-sm" onClick={onOpen}>
            <Pencil />
          </IconButton>
        </div>
        )}
      </TD>
    </TR>
  );
}

export default HubMenuView;
