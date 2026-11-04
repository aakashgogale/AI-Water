'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  UtensilsCrossed,
  X,
} from 'lucide-react';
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
import { paiseToRupeesInput, rupeesToPaise } from '../lib/order-flow';
import {
  Badge,
  Button,
  Card,
  ChipToggle,
  Drawer,
  EmptyState,
  FieldLabel,
  FormSection,
  IconButton,
  Input,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatGroup,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  Textarea,
  Toggle,
} from '../components/ui';

const DIETARY_TAGS = [
  { id: 'veg', label: 'Veg', tone: 'green' },
  { id: 'non-veg', label: 'Non-veg', tone: 'red' },
  { id: 'egg', label: 'Egg', tone: 'gray' },
  { id: 'vegan', label: 'Vegan', tone: 'green' },
  { id: 'jain', label: 'Jain', tone: 'gray' },
];

const ALLERGENS = ['peanuts', 'tree_nuts', 'dairy', 'gluten', 'eggs', 'soy', 'fish', 'shellfish', 'mustard', 'sesame'];

const isVegItem = (item) => ['veg', 'vegan', 'jain'].some((t) => item.dietary_tags.includes(t));
const isNonVegItem = (item) => item.dietary_tags.includes('non-veg') || item.dietary_tags.includes('egg');

export function MenuView() {
  const { data, isLoading } = useFullMenu();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const [activeCat, setActiveCat] = React.useState('__all');
  const [search, setSearch] = React.useState('');
  const [dietFilter, setDietFilter] = React.useState('all');
  const [stockFilter, setStockFilter] = React.useState('all');
  const [viewMode, setViewMode] = React.useState('list');
  const [editing, setEditing] = React.useState(null);

  const categories = React.useMemo(() => mergeCategories(data?.categories ?? [], data?.items ?? []), [data]);
  const allItems = data?.items ?? [];
  const soldOutCount = allItems.filter((i) => !i.is_available).length;
  const promotedCount = allItems.filter((i) => i.is_promoted).length;

  const filteredItems = React.useMemo(
    () =>
      allItems.filter((item) => {
        if (activeCat !== '__all' && item.category !== activeCat) return false;
        if (search.trim()) {
          const q = search.trim().toLowerCase();
          const hit =
            item.name.toLowerCase().includes(q) ||
            item.description?.toLowerCase().includes(q) ||
            item.category?.toLowerCase().includes(q);
          if (!hit) return false;
        }
        if (dietFilter === 'veg' && (!isVegItem(item) || isNonVegItem(item))) return false;
        if (dietFilter === 'non-veg' && !isNonVegItem(item)) return false;
        if (stockFilter === 'sold_out' && item.is_available) return false;
        return true;
      }),
    [allItems, activeCat, search, dietFilter, stockFilter]
  );

  return (
    <div>
      <PageHeader
        title="Menu"
        description="Changes go live on table menus and the AI waiter immediately."
        meta={soldOutCount > 0 ? <Badge tone="amber" dot>{soldOutCount} sold out</Badge> : null}
        actions={
          <Button variant="primary" onClick={() => setEditing('new')}>
            <Plus />
            Add item
          </Button>
        }
      />

      <StatGroup className="mb-6">
        <Stat label="Items" value={allItems.length} sub={`${categories.length} categor${categories.length === 1 ? 'y' : 'ies'}`} />
        <Stat label="Available" tone="green" value={allItems.length - soldOutCount} sub="Orderable right now" />
        <Stat label="Sold out" tone="amber" value={soldOutCount} sub="Hidden from ordering" />
        <Stat label="AI waiter picks" tone="violet" value={promotedCount} sub="Recommended to diners" />
      </StatGroup>

      {isLoading ? (
        <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <Skeleton className="h-80 rounded-card" />
          <Skeleton className="h-96 rounded-card" />
        </div>
      ) : (
        <div className="grid items-start gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
          <CategoryPanel categories={categories} items={allItems} active={activeCat} onSelect={setActiveCat} isOwner={isOwner} />

          <Card className="min-w-0 overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-border p-3 md:flex-row md:items-center">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-text-subtle" />
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search items or ingredients"
                  aria-label="Search menu items"
                  className="h-8 pl-8 pr-8"
                />
                {search && (
                  <IconButton label="Clear search" size="icon-sm" onClick={() => setSearch('')} className="absolute right-0.5 top-1/2 -translate-y-1/2">
                    <X />
                  </IconButton>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Segmented
                  label="Dietary filter"
                  value={dietFilter}
                  onChange={setDietFilter}
                  options={[
                    { value: 'all', label: 'All' },
                    { value: 'veg', label: 'Veg' },
                    { value: 'non-veg', label: 'Non-veg' },
                  ]}
                />
                <Segmented
                  label="Stock filter"
                  value={stockFilter}
                  onChange={setStockFilter}
                  options={[
                    { value: 'all', label: 'Any stock' },
                    { value: 'sold_out', label: 'Sold out' },
                  ]}
                />
                <Segmented
                  label="Layout"
                  value={viewMode}
                  onChange={setViewMode}
                  options={[
                    { value: 'list', label: 'List', icon: List },
                    { value: 'grid', label: 'Grid', icon: LayoutGrid },
                  ]}
                />
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <EmptyState
                bare
                icon={<UtensilsCrossed />}
                title={search ? 'No matching items' : 'No items here yet'}
                description={
                  search
                    ? `Nothing matched "${search}". Try a different name or ingredient.`
                    : 'Add dishes with a price, dietary tags and an optional photo.'
                }
                action={
                  <Button variant="primary" onClick={() => setEditing('new')}>
                    <Plus />
                    Add item{activeCat === '__all' ? '' : ` to ${activeCat}`}
                  </Button>
                }
              />
            ) : viewMode === 'list' ? (
              <Table>
                <THead>
                  <tr>
                    <TH>Item</TH>
                    <TH className="hidden md:table-cell">Category</TH>
                    <TH className="hidden sm:table-cell">Dietary</TH>
                    <TH align="right">Price</TH>
                    <TH>Available</TH>
                    <TH align="right">
                      <span className="sr-only">Actions</span>
                    </TH>
                  </tr>
                </THead>
                <TBody>
                  {filteredItems.map((item) => (
                    <ItemRow key={item.id} item={item} isOwner={isOwner} onEdit={() => setEditing(item)} />
                  ))}
                </TBody>
              </Table>
            ) : (
              <div className="grid gap-3 p-3 sm:grid-cols-2 xl:grid-cols-3">
                {filteredItems.map((item) => (
                  <ItemTile key={item.id} item={item} onEdit={() => setEditing(item)} />
                ))}
              </div>
            )}
          </Card>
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
    </div>
  );
}

function mergeCategories(categories, items) {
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

function CategoryPanel({ categories, items, active, onSelect, isOwner }) {
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const [newName, setNewName] = React.useState('');

  const move = (index, dir) => {
    const a = categories[index];
    const b = categories[index + dir];
    if (!a || !b || a.id.startsWith('derived:') || b.id.startsWith('derived:')) return;
    update.mutate({ id: a.id, patch: { sort_order: index + dir } });
    update.mutate({ id: b.id, patch: { sort_order: index } });
  };

  const rowClass = (selected) =>
    cn(
      'flex h-8 w-full items-center justify-between gap-2 rounded-md px-2 text-left text-[13px] font-medium transition-colors',
      selected ? 'bg-surface-alt text-text' : 'text-text-muted hover:bg-surface-alt/60 hover:text-text'
    );

  return (
    <Card className="overflow-hidden">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-sm font-semibold text-text">Categories</h2>
        <span className="text-xs tabular-nums text-text-subtle">{categories.length}</span>
      </div>

      <div className="max-h-[460px] space-y-px overflow-y-auto p-1.5">
        <button type="button" onClick={() => onSelect('__all')} className={rowClass(active === '__all')}>
          <span>All items</span>
          <span className="text-xs tabular-nums text-text-subtle">{items.length}</span>
        </button>

        {categories.map((c, idx) => {
          const count = items.filter((i) => i.category === c.name).length;
          const derived = c.id.startsWith('derived:');
          return (
            <div key={c.id} className="group relative">
              <button type="button" onClick={() => onSelect(c.name)} className={rowClass(active === c.name)}>
                <span className={cn('truncate', !c.is_active && 'text-text-subtle line-through')}>{c.name}</span>
                <span className="text-xs tabular-nums text-text-subtle group-hover:opacity-0 group-focus-within:opacity-0">{count}</span>
              </button>
              {!derived && (
                <div className="absolute right-0.5 top-1/2 flex -translate-y-1/2 items-center rounded-md bg-surface-alt opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100">
                  <IconButton label="Move up" size="icon-sm" className="size-6" onClick={() => move(idx, -1)} disabled={idx === 0}>
                    <ArrowUp />
                  </IconButton>
                  <IconButton label="Move down" size="icon-sm" className="size-6" onClick={() => move(idx, 1)} disabled={idx === categories.length - 1}>
                    <ArrowDown />
                  </IconButton>
                  <IconButton
                    label="Rename"
                    size="icon-sm"
                    className="size-6"
                    onClick={() => {
                      const name = window.prompt('Rename category (existing items will update):', c.name);
                      if (name && name.trim() && name.trim() !== c.name) update.mutate({ id: c.id, patch: { name: name.trim() } });
                    }}
                  >
                    <Pencil />
                  </IconButton>
                  <IconButton
                    label={c.is_active ? 'Hide from diners' : 'Show to diners'}
                    size="icon-sm"
                    className="size-6"
                    onClick={() => update.mutate({ id: c.id, patch: { is_active: !c.is_active } })}
                  >
                    {c.is_active ? <EyeOff /> : <Eye />}
                  </IconButton>
                  {isOwner && (
                    <IconButton
                      label="Delete category"
                      size="icon-sm"
                      variant="danger-ghost"
                      className="size-6"
                      onClick={() => window.confirm(`Delete category "${c.name}"?`) && remove.mutate(c.id)}
                    >
                      <Trash2 />
                    </IconButton>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <form
        className="flex gap-1.5 border-t border-border p-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (!newName.trim()) return;
          create.mutate({ name: newName.trim(), sort_order: categories.length }, { onSuccess: () => setNewName('') });
        }}
      >
        <Input
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
          placeholder="New category"
          aria-label="New category name"
          className="h-8"
        />
        <IconButton label="Add category" type="submit" variant="secondary" loading={create.isPending}>
          {!create.isPending && <Plus />}
        </IconButton>
      </form>
    </Card>
  );
}

function Thumb({ item, className }) {
  return item.image_url ? (
    <img src={item.image_url} alt="" loading="lazy" className={cn('rounded-md border border-border object-cover', className)} />
  ) : (
    <div className={cn('flex items-center justify-center rounded-md border border-border bg-surface-alt text-text-subtle', className)}>
      <UtensilsCrossed className="size-4" />
    </div>
  );
}

function DietaryBadges({ tags }) {
  const shown = DIETARY_TAGS.filter((t) => tags.includes(t.id));
  if (!shown.length) return <span className="text-xs text-text-subtle">—</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((t) => (
        <Badge key={t.id} tone={t.tone}>
          {t.label}
        </Badge>
      ))}
    </div>
  );
}

function ItemFlags({ item }) {
  return (
    <>
      {item.is_promoted && <Badge tone="violet">AI pick</Badge>}
      {item.status === 'draft' && <Badge>Draft</Badge>}
      {!item.allergens.is_verified && <Badge>Allergens not verified</Badge>}
    </>
  );
}

function ItemRow({ item, isOwner, onEdit }) {
  const save = useSaveMenuItem();
  const remove = useDeleteMenuItem();
  return (
    <TR>
      <TD>
        <div className="flex min-w-[220px] items-center gap-3">
          <Thumb item={item} className="size-9 shrink-0" />
          <div className="min-w-0">
            <button type="button" onClick={onEdit} className="block max-w-full truncate text-left text-[13px] font-medium text-text hover:underline">
              {item.name}
            </button>
            {item.description && <p className="max-w-sm truncate text-xs text-text-muted">{item.description}</p>}
            <div className="mt-1 flex flex-wrap gap-1 empty:hidden">
              <ItemFlags item={item} />
              {item.add_ons.length > 0 && <Badge>{item.add_ons.length} add-on{item.add_ons.length === 1 ? '' : 's'}</Badge>}
            </div>
          </div>
        </div>
      </TD>
      <TD className="hidden whitespace-nowrap text-[13px] text-text-muted md:table-cell">{item.category}</TD>
      <TD className="hidden sm:table-cell">
        <DietaryBadges tags={item.dietary_tags} />
      </TD>
      <TD align="right" className="whitespace-nowrap text-[13px] font-medium">
        {formatCurrency(item.price_paise)}
      </TD>
      <TD>
        <div className="flex items-center gap-2">
          <Toggle
            size="sm"
            label={item.is_available ? `Mark ${item.name} sold out` : `Mark ${item.name} available`}
            checked={item.is_available}
            onChange={(v) => save.mutate({ id: item.id, data: { is_available: v } })}
          />
          <span className={cn('whitespace-nowrap text-xs', item.is_available ? 'text-text-muted' : 'text-tone-amber-fg')}>
            {item.is_available ? 'In stock' : 'Sold out'}
          </span>
        </div>
      </TD>
      <TD align="right">
        <div className="flex items-center justify-end gap-0.5">
          <IconButton
            label={item.is_promoted ? 'Stop recommending' : 'Recommend via AI waiter'}
            size="icon-sm"
            className={cn(item.is_promoted && 'text-tone-violet-fg')}
            onClick={() => save.mutate({ id: item.id, data: { is_promoted: !item.is_promoted } })}
          >
            <Sparkles />
          </IconButton>
          <IconButton label={`Edit ${item.name}`} size="icon-sm" onClick={onEdit}>
            <Pencil />
          </IconButton>
          {isOwner && (
            <IconButton
              label={`Delete ${item.name}`}
              size="icon-sm"
              variant="danger-ghost"
              onClick={() =>
                window.confirm(`Delete "${item.name}" permanently? Past customer orders keep their copy.`) && remove.mutate(item.id)
              }
            >
              <Trash2 />
            </IconButton>
          )}
        </div>
      </TD>
    </TR>
  );
}

function ItemTile({ item, onEdit }) {
  const save = useSaveMenuItem();
  return (
    <div className="flex flex-col overflow-hidden rounded-lg border border-border bg-surface">
      <button type="button" onClick={onEdit} className="block text-left" aria-label={`Edit ${item.name}`}>
        <div className="relative h-32 border-b border-border bg-surface-alt">
          {item.image_url ? (
            <img src={item.image_url} alt="" loading="lazy" className={cn('size-full object-cover', !item.is_available && 'opacity-50')} />
          ) : (
            <div className="flex size-full items-center justify-center text-text-subtle">
              <UtensilsCrossed className="size-6" />
            </div>
          )}
          {!item.is_available && (
            <Badge tone="amber" className="absolute left-2 top-2">
              Sold out
            </Badge>
          )}
        </div>
        <div className="p-3">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[13px] font-medium text-text">{item.name}</p>
            <span className="shrink-0 text-[13px] font-medium tabular-nums text-text">{formatCurrency(item.price_paise)}</span>
          </div>
          <p className="mt-0.5 text-xs text-text-muted">{item.category}</p>
          {item.description && <p className="mt-1.5 line-clamp-2 text-xs text-text-muted">{item.description}</p>}
          <div className="mt-2 flex flex-wrap gap-1 empty:hidden">
            {DIETARY_TAGS.filter((t) => item.dietary_tags.includes(t.id)).map((t) => (
              <Badge key={t.id} tone={t.tone}>
                {t.label}
              </Badge>
            ))}
            <ItemFlags item={item} />
          </div>
        </div>
      </button>
      <div className="mt-auto flex items-center justify-between gap-2 border-t border-border px-3 py-2">
        <label className="flex items-center gap-2 text-xs text-text-muted">
          <Toggle
            size="sm"
            label={item.is_available ? 'Mark sold out' : 'Mark available'}
            checked={item.is_available}
            onChange={(v) => save.mutate({ id: item.id, data: { is_available: v } })}
          />
          {item.is_available ? 'In stock' : 'Sold out'}
        </label>
        <IconButton
          label={item.is_promoted ? 'Stop recommending' : 'Recommend via AI waiter'}
          size="icon-sm"
          className={cn(item.is_promoted && 'text-tone-violet-fg')}
          onClick={() => save.mutate({ id: item.id, data: { is_promoted: !item.is_promoted } })}
        >
          <Sparkles />
        </IconButton>
      </div>
    </div>
  );
}

function emptyItem(category) {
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

function ItemEditor({ item, categories, defaultCategory, isOwner, onClose }) {
  const staffName = usePanelAuth((s) => s.session?.name) ?? 'Staff';
  const save = useSaveMenuItem();
  const remove = useDeleteMenuItem();
  const [form, setForm] = React.useState(() => {
    if (!item) return emptyItem(defaultCategory);
    const { id: _id, ...rest } = item;
    return rest;
  });
  const [price, setPrice] = React.useState(paiseToRupeesInput(item?.price_paise));
  const [newCategory, setNewCategory] = React.useState('');
  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

  const submit = (e) => {
    e.preventDefault();
    const category = form.category === '__new' ? newCategory.trim() : form.category;
    const data = {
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
      title={item ? `Edit ${item.name}` : 'Add item'}
      description="Price, dietary details, allergens and photo."
      wide
      footer={
        <>
          {item && isOwner && (
            <Button
              variant="danger-ghost"
              className="mr-auto"
              loading={remove.isPending}
              onClick={() =>
                window.confirm(`Delete "${item.name}" permanently? Past customer orders keep their copy.`) &&
                remove.mutate(item.id, { onSuccess: onClose })
              }
            >
              <Trash2 />
              Delete
            </Button>
          )}
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="item-form" variant="primary" loading={save.isPending}>
            {item ? 'Save changes' : 'Add item'}
          </Button>
        </>
      }
    >
      <form id="item-form" onSubmit={submit} className="divide-y divide-border">
        <FormSection title="Basics" description="What diners see on the menu. The AI waiter also reads the description.">
          <TextField label="Name" required value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Paneer butter masala" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <Select label="Category" value={form.category} onChange={(e) => set('category', e.target.value)} required>
                <option value="" disabled>
                  Choose a category
                </option>
                {categories.map((c) => (
                  <option key={c.id} value={c.name}>
                    {c.name}
                  </option>
                ))}
                <option value="__new">New category…</option>
              </Select>
              {form.category === '__new' && (
                <TextField
                  wrapperClassName="mt-2"
                  placeholder="New category name"
                  aria-label="New category name"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  required
                />
              )}
            </div>
            <Select label="Status" value={form.status} onChange={(e) => set('status', e.target.value)}>
              <option value="published">Published (visible to diners)</option>
              <option value="draft">Draft (hidden)</option>
            </Select>
          </div>
          <Textarea
            label="Description"
            optional
            rows={3}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
            placeholder="Key ingredients and how it's prepared"
          />
          <div>
            <TextField
              label="Image URL"
              optional
              value={form.image_url ?? ''}
              onChange={(e) => set('image_url', e.target.value)}
              placeholder="https://"
            />
            {form.image_url && (
              <div className="mt-2 flex items-center gap-3 rounded-lg border border-border p-2">
                <img src={form.image_url} alt="Preview" className="size-12 rounded-md border border-border object-cover" />
                <p className="min-w-0 truncate text-xs text-text-muted">{form.image_url}</p>
              </div>
            )}
          </div>
        </FormSection>

        <FormSection title="Pricing" description="Before GST. Tax settings apply at checkout.">
          <TextField
            label="Price (₹)"
            required
            inputMode="decimal"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            placeholder="240"
            wrapperClassName="sm:max-w-[200px]"
          />
        </FormSection>

        <FormSection title="Dietary & allergens" description="Until staff verify allergens, the AI waiter warns diners to confirm with staff.">
          <div>
            <FieldLabel>Dietary tags</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {DIETARY_TAGS.map((t) => (
                <ChipToggle key={t.id} active={form.dietary_tags.includes(t.id)} onClick={() => set('dietary_tags', toggleIn(form.dietary_tags, t.id))}>
                  {t.label}
                </ChipToggle>
              ))}
            </div>
          </div>
          <div>
            <FieldLabel>Contains</FieldLabel>
            <div className="flex flex-wrap gap-1.5">
              {ALLERGENS.map((a) => (
                <ChipToggle
                  key={a}
                  active={form.allergens.contains.includes(a)}
                  onClick={() => set('allergens', { ...form.allergens, contains: toggleIn(form.allergens.contains, a), is_verified: false })}
                  className="capitalize"
                >
                  {a.replace('_', ' ')}
                </ChipToggle>
              ))}
            </div>
          </div>
          <TextField
            label="Allergen notes"
            optional
            value={form.allergens.notes ?? ''}
            onChange={(e) => set('allergens', { ...form.allergens, notes: e.target.value })}
            placeholder="Prepared in a kitchen that handles nuts and gluten"
          />
          <SwitchRow
            title="Allergens verified by staff"
            description="Changing the allergen list clears verification."
            checked={form.allergens.is_verified}
            onChange={(v) => set('allergens', { ...form.allergens, is_verified: v, verified_by: null, verified_at: null })}
          />
        </FormSection>

        <FormSection title="Add-ons" description="Paid extras diners can add, like extra cheese or a dip.">
          <AddOnsEditor addOns={form.add_ons} onChange={(a) => set('add_ons', a)} />
        </FormSection>

        <FormSection title="Visibility">
          <SwitchRow
            title="Available"
            description={form.is_available ? 'Diners can order it now.' : 'Shown as sold out.'}
            checked={form.is_available}
            onChange={(v) => set('is_available', v)}
          />
          <SwitchRow
            title="Recommend via AI waiter"
            description="Highlighted on the menu and suggested by the AI waiter."
            checked={form.is_promoted}
            onChange={(v) => set('is_promoted', v)}
          />
        </FormSection>
      </form>
    </Drawer>
  );
}

function SwitchRow({ title, description, checked, onChange }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
      <div className="min-w-0">
        <p className="text-[13px] font-medium text-text">{title}</p>
        {description && <p className="mt-0.5 text-xs text-text-muted">{description}</p>}
      </div>
      <Toggle label={title} checked={checked} onChange={onChange} />
    </div>
  );
}

function AddOnsEditor({ addOns, onChange }) {
  const update = (i, patch) => onChange(addOns.map((a, idx) => (idx === i ? { ...a, ...patch } : a)));
  return (
    <div className="space-y-2">
      {addOns.length === 0 && <p className="text-[13px] text-text-muted">No add-ons yet.</p>}
      {addOns.map((a, i) => (
        <div key={a.id} className="flex items-center gap-2">
          <Input
            placeholder="Add-on name"
            aria-label="Add-on name"
            value={a.name}
            onChange={(e) => update(i, { name: e.target.value })}
            className="flex-1"
          />
          <div className="relative w-28 shrink-0">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle">₹</span>
            <Input
              inputMode="decimal"
              aria-label="Add-on price"
              defaultValue={paiseToRupeesInput(a.price_paise)}
              onChange={(e) => update(i, { price_paise: rupeesToPaise(e.target.value) })}
              className="pl-6 tabular-nums"
            />
          </div>
          <IconButton label="Remove add-on" variant="danger-ghost" onClick={() => onChange(addOns.filter((_, idx) => idx !== i))}>
            <Trash2 />
          </IconButton>
        </div>
      ))}
      <Button
        size="sm"
        onClick={() => onChange([...addOns, { id: `addon_${Date.now().toString(36)}`, name: '', price_paise: 0 }])}
      >
        <Plus />
        Add option
      </Button>
    </div>
  );
}

export default MenuView;
