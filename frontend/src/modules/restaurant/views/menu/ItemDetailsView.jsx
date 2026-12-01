'use client';

import * as React from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Package, Plus, Sparkles, Trash2, X } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth } from '../../api/client';
import { useCafe, useCombosAvailable, useCreateCategory, useDeleteMenuItem, useFullMenu, useSaveMenuItem, useSuggestMenuItemMeta } from '../../api/hooks';
import { paiseToRupeesInput, rupeesToPaise } from '../../lib/order-flow';
import {
  Badge,
  Button,
  ButtonLink,
  Callout,
  Card,
  CardFooter,
  CardHeader,
  ChipToggle,
  EmptyState,
  FieldLabel,
  FormSection,
  IconButton,
  Input,
  PageHeader,
  Select,
  Skeleton,
  TextField,
  Textarea,
  Toggle,
} from '../../components/ui';
import { FoodTypeMark, PREP_TIMES, PhotoField, assetUrl, foodTypeOf, menuCategories, SIZE_PRESETS } from './menuShared';

const MAX_NAME = 70;
const MAX_DESCRIPTION = 500;
const MAX_SIZES = 12;
const FOOD_TYPES = ['Veg', 'Non-Veg', 'Egg'];
const SPICE_LEVELS = [
  { value: '', label: 'None' },
  { value: 'mild', label: 'Mild' },
  { value: 'medium', label: 'Medium' },
  { value: 'hot', label: 'Hot' },
];
const ALLERGENS = ['peanuts', 'tree_nuts', 'dairy', 'gluten', 'eggs', 'soy', 'fish', 'shellfish', 'mustard', 'sesame'];
const NEW_CATEGORY = '__new';

const newId = (prefix) => `${prefix}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const toggleIn = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

const MAX_COMBO_ITEMS = 12;
const MAX_COMBO_CHOICES = 6;
const FOOD_TYPE_LABEL = { veg: 'Veg', egg: 'Egg', 'non-veg': 'Non-Veg' };

/** The combo part of the form: always-included dishes and choice groups, prices as rupee text. */
function comboFormFrom(item, idea) {
  if (idea) {
    return {
      comboItems: (idea.items ?? []).map((p) => ({ key: newId('ci'), itemId: p.item_id, quantity: String(p.quantity || 1) })),
      comboChoices: (idea.choices ?? []).map((g) => ({
        id: g.id || newId('choice'),
        name: g.name,
        quantity: String(g.quantity || 1),
        options: (g.options ?? []).map((o) => ({ key: newId('opt'), itemId: o.item_id, extra: paiseToRupeesInput(o.extra_price_paise || 0) })),
      })),
    };
  }
  return {
    comboItems: (item?.combo_items ?? []).map((p) => ({ key: newId('ci'), itemId: p.item_id, quantity: String(p.quantity || 1) })),
    comboChoices: (item?.combo_choices ?? []).map((g) => ({
      id: g.id,
      name: g.name,
      quantity: String(g.quantity || 1),
      options: (g.options ?? []).map((o) => ({ key: newId('opt'), itemId: o.item_id, extra: paiseToRupeesInput(o.extra_price_paise || 0) })),
    })),
  };
}

function formFrom(item, defaultCategory, preset, kitchen = 'both') {
  const rawVariants = (item?.variants ?? []).map((v) => ({ id: v.id, name: v.name, price: paiseToRupeesInput(v.price_paise) }));
  // Sort variants ascending by price so lowest size is first and default
  const variants = [...rawVariants].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
  const variantPrices = variants.map((v) => Number(v.price)).filter((n) => n > 0);
  const minVariantPrice = variantPrices.length > 0 ? String(Math.min(...variantPrices)) : '';

  return {
    name: item?.name ?? '',
    description: item?.description ?? '',
    category: item?.category ?? defaultCategory ?? '',
    newCategory: '',
    // A new dish starts as the kitchen serves: veg in a pure veg place, non-veg in a non-veg one.
    foodType: item ? foodTypeOf(item) : kitchen === 'non_veg' ? 'Non-Veg' : 'Veg',
    extraTags: (item?.dietary_tags ?? []).filter((t) => t === 'vegan' || t === 'jain'),
    price: minVariantPrice || paiseToRupeesInput(item?.price_paise),
    variants,
    preparationTime: item?.preparation_time ?? '',
    imageUrl: item?.image_url ?? '',
    spiceLevel: item?.spice_level ?? '',
    isChefsSpecial: Boolean(item?.is_chefs_special),
    isNew: Boolean(item?.is_new),
    calories: item?.calories != null ? String(item.calories) : '',
    isRecommended: Boolean(item?.is_promoted),
    specialToday: Boolean(item?.special_today),
    specialNote: item?.special_note ?? '',
    shortCode: item?.short_code ?? '',
    posFavourite: Boolean(item?.pos_favourite),
    inStock: item ? item.is_available !== false : true,
    trackStock: Boolean(item?.track_stock),
    stock: item?.stock != null ? String(item.stock) : '',
    stockLowAt: String(item?.stock_low_at ?? 3),
    stockDaily: item?.stock_daily != null ? String(item.stock_daily) : '',
    live: item ? item.status === 'published' : true,
    allergens: item?.allergens ?? { contains: [], is_verified: false, notes: '' },
    addOns: (item?.add_ons ?? []).map((a) => ({ id: a.id, name: a.name, price: paiseToRupeesInput(a.price_paise) })),
    isCombo: Boolean(item?.is_combo) || Boolean(preset?.combo),
    ...comboFormFrom(item, preset?.idea),
    // A combo idea from the menu page fills in the name, description, price, photo and food type too.
    ...(preset?.idea
      ? {
          name: preset.idea.name ?? '',
          description: preset.idea.description ?? '',
          price: paiseToRupeesInput(preset.idea.suggested_price_paise),
          imageUrl: preset.idea.image_url ?? '',
          foodType: FOOD_TYPE_LABEL[preset.idea.food_type] ?? 'Veg',
        }
      : {}),
  };
}

/**
 * Add or edit one dish: details, price with optional sizes (Half / Full), preparation time, photo uploaded
 * from the device, availability, allergens and add-ons. Saving publishes straight to the menu.
 */
export function ItemDetailsView() {
  const { id } = useParams();
  const isNew = id === 'new';
  const navigate = useNavigate();
  const location = useLocation();
  const { data: menu, isLoading } = useFullMenu();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const staffName = usePanelAuth((s) => s.session?.name) ?? 'Staff';
  const save = useSaveMenuItem();
  const remove = useDeleteMenuItem();
  const createCategory = useCreateCategory();
  const suggestMeta = useSuggestMenuItemMeta();
  const combos = useCombosAvailable();
  const { data: cafe } = useCafe();
  // What the restaurant serves (Settings): a pure veg kitchen has only veg dishes.
  const kitchen = cafe?.food_type ?? 'both';
  const [aiMetaHint, setAiMetaHint] = React.useState('');

  const item = isNew ? null : (menu?.items ?? []).find((i) => i.id === id);
  const categories = React.useMemo(() => menuCategories(menu), [menu]);
  const [form, setForm] = React.useState(null);
  const [errors, setErrors] = React.useState({});

  React.useEffect(() => {
    if (form || isLoading || (isNew && !cafe)) return;
    if (isNew || item) setForm(formFrom(item, location.state?.category, isNew ? location.state : null, kitchen));
  }, [form, isLoading, isNew, item, location.state, cafe, kitchen]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const backToMenu = () => navigate('/restaurant/menu');

  if (isLoading || (!form && (isNew || item))) {
    return (
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <Skeleton className="h-[640px] rounded-card" />
        <Skeleton className="h-80 rounded-card" />
      </div>
    );
  }
  if (!form) {
    return (
      <EmptyState
        title="This dish no longer exists"
        description="It may have been deleted from another device."
        action={<ButtonLink to="/restaurant/menu">Back to menu</ButtonLink>}
      />
    );
  }

  const effectiveBasePricePaise = () => {
    const variantPrices = form.variants
      .map((v) => rupeesToPaise(v.price))
      .filter((p) => p > 0);
    if (variantPrices.length > 0) return Math.min(...variantPrices);
    return rupeesToPaise(form.price);
  };

  const validate = () => {
    const e = {};
    if (!form.name.trim()) e.name = 'Enter the dish name';
    if (form.category === NEW_CATEGORY ? !form.newCategory.trim() : !form.category) e.category = 'Choose or create a category';

    const hasSizes = form.variants.length > 0;
    if (hasSizes) {
      if (form.variants.some((v) => !v.name.trim() || rupeesToPaise(v.price) <= 0)) {
        e.variants = 'Give every size a name and a price above ₹0';
      }
      const names = form.variants.map((v) => v.name.trim().toLowerCase()).filter(Boolean);
      if (new Set(names).size !== names.length) {
        e.variants = 'Two sizes have the same name';
      }
    } else {
      if (rupeesToPaise(form.price) <= 0) {
        e.price = 'Enter a price above ₹0';
      }
    }

    if (form.isCombo) {
      const fixed = form.comboItems.filter((p) => p.itemId);
      const dishes =
        fixed.reduce((n, p) => n + (Number(p.quantity) || 1), 0) + form.comboChoices.reduce((n, g) => n + (Number(g.quantity) || 1), 0);
      if (form.comboItems.some((p) => !p.itemId)) e.combo = 'Choose a dish in every row, or remove the empty row';
      else if (form.comboChoices.some((g) => !g.name.trim())) e.combo = "Give every choice a name, e.g. 'Choose your drink'";
      else if (form.comboChoices.some((g) => !g.options.some((o) => o.itemId))) e.combo = 'Add at least one dish to every choice';
      else if (dishes < 2) e.combo = 'A combo needs at least two dishes';
    }

    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const persist = (categoryName) => {
    const data = {
      name: form.name.trim(),
      description: form.description.trim(),
      category: categoryName,
      price_paise: effectiveBasePricePaise(),
      dietary_tags: form.foodType === 'Non-Veg' ? ['non-veg'] : form.foodType === 'Egg' ? ['egg'] : ['veg', ...form.extraTags],
      variants: form.variants
        .map((v) => ({ id: v.id, name: v.name.trim(), price_paise: rupeesToPaise(v.price) }))
        .sort((a, b) => (a.price_paise || 0) - (b.price_paise || 0)),
      preparation_time: form.preparationTime || null,
      image_url: form.imageUrl || null,
      spice_level: form.spiceLevel || null,
      is_chefs_special: form.isChefsSpecial,
      is_new: form.isNew,
      calories: toCount(form.calories),
      is_promoted: form.isRecommended,
      special_today: form.specialToday,
      special_note: form.specialToday ? form.specialNote.trim() : '',
      short_code: form.shortCode.trim().toUpperCase(),
      pos_favourite: form.posFavourite,
      is_available: form.inStock,
      ...stockFields(form, item),
      status: form.live ? 'published' : 'draft',
      add_ons: form.addOns.filter((a) => a.name.trim()).map((a) => ({ id: a.id, name: a.name.trim(), price_paise: rupeesToPaise(a.price) })),
      // With combos off (Settings or plan) a combo's contents are locked; price, photo and the rest still save.
      ...(combos.active ? (form.isCombo || item?.is_combo ? comboPayload(form) : {}) : item?.is_combo && !form.isCombo ? { is_combo: false } : {}),
      allergens: {
        ...form.allergens,
        verified_by: form.allergens.is_verified ? form.allergens.verified_by || staffName : null,
        verified_at: form.allergens.is_verified ? form.allergens.verified_at || new Date().toISOString() : null,
      },
    };
    save.mutate({ id: item?.id, data }, { onSuccess: backToMenu });
  };

  const submit = (e) => {
    e?.preventDefault();
    if (!validate()) return;
    if (form.category === NEW_CATEGORY) {
      const name = form.newCategory.trim();
      const existing = categories.find((c) => c.name.toLowerCase() === name.toLowerCase());
      if (existing) persist(existing.name);
      else createCategory.mutate({ name, sort_order: categories.length }, { onSuccess: (c) => persist(c.name) });
    } else {
      persist(form.category);
    }
  };

  const saving = save.isPending || createCategory.isPending;
  const sizeRow = (patch, sizeId) => set({ variants: form.variants.map((x) => (x.id === sizeId ? { ...x, ...patch } : x)) });
  const addOnRow = (patch, addOnId) => set({ addOns: form.addOns.map((x) => (x.id === addOnId ? { ...x, ...patch } : x)) });
  const categoryName = form.category === NEW_CATEGORY ? form.newCategory.trim() : form.category;

  return (
    <div>
      <ButtonLink to="/restaurant/menu" variant="ghost" size="sm" className="-ml-2.5 mb-2">
        <ArrowLeft />
        Menu
      </ButtonLink>
      <PageHeader
        title={isNew ? (form.isCombo ? 'New combo' : 'Add item') : item.name}
        description="Saved changes go live on table menus and the AI waiter immediately."
        meta={!isNew && !item.is_available && <Badge tone="amber">Out of stock</Badge>}
        actions={
          <>
            {!isNew && isOwner && (
              <Button
                variant="danger-ghost"
                loading={remove.isPending}
                onClick={() => window.confirm(`Delete "${item.name}" from the menu? Past orders keep their copy.`) && remove.mutate(item.id, { onSuccess: backToMenu })}
              >
                <Trash2 />
                Delete
              </Button>
            )}
            <Button onClick={backToMenu}>Cancel</Button>
            <Button variant="primary" onClick={submit} loading={saving}>
              {isNew ? (form.isCombo ? 'Add combo' : 'Add item') : 'Save changes'}
            </Button>
          </>
        }
      />

      {form.isCombo && !combos.active && (
        <Callout tone="amber" icon={<Package />} title={combos.inPlan ? 'Combos are switched off' : 'Combos are not in your plan'} className="mb-6">
          {combos.inPlan
            ? 'Guests do not see this combo. Turn combos on in Settings to sell it; until then its dishes and choices cannot be changed.'
            : 'Upgrade your plan to sell combos.'}
        </Callout>
      )}

      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_340px] 2xl:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <form id="item-form" onSubmit={submit} className="divide-y divide-border px-5 sm:px-6">
            <FormSection stacked title="Basics" description="What diners see on the menu. The AI waiter also reads the description.">
              <TextField
                label="Item name"
                required
                maxLength={MAX_NAME}
                value={form.name}
                onChange={(e) => set({ name: e.target.value })}
                placeholder="Paneer butter masala"
                error={errors.name}
                hint={`${form.name.length} / ${MAX_NAME}`}
              />
              <div>
                <Select
                  label="Category"
                  required
                  value={form.category}
                  onChange={(e) => set({ category: e.target.value })}
                  error={form.category !== NEW_CATEGORY ? errors.category : undefined}
                >
                  <option value="" disabled>
                    Choose a category
                  </option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                      {c.is_active === false ? ' (off)' : ''}
                    </option>
                  ))}
                  <option value={NEW_CATEGORY}>+ New category…</option>
                </Select>
                {form.category === NEW_CATEGORY && (
                  <TextField
                    wrapperClassName="mt-2"
                    aria-label="New category name"
                    maxLength={80}
                    autoFocus
                    value={form.newCategory}
                    onChange={(e) => set({ newCategory: e.target.value })}
                    placeholder="New category name, e.g. Starters"
                    error={errors.category}
                    hint="Created when you save this dish."
                  />
                )}
              </div>
              <Textarea
                label="Description"
                optional
                rows={3}
                maxLength={MAX_DESCRIPTION}
                value={form.description}
                onChange={(e) => set({ description: e.target.value })}
                placeholder="Key ingredients and how it's prepared"
                hint={`${form.description.length} / ${MAX_DESCRIPTION}`}
              />
              {(combos.active || form.isCombo) && (
                <SwitchRow
                  title="This is a combo"
                  description={
                    form.isCombo
                      ? 'Several dishes sold together at this price. Choose the dishes below.'
                      : 'Turn on to sell several dishes together at one price, like Burger + Fries + a drink.'
                  }
                  checked={form.isCombo}
                  onChange={(v) => set({ isCombo: v })}
                />
              )}
              <div>
                <FieldLabel>Food type</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {FOOD_TYPES.filter((t) => kitchen !== 'veg' || t === 'Veg' || form.foodType === t).map((t) => (
                    <ChipToggle key={t} active={form.foodType === t} onClick={() => set({ foodType: t })}>
                      <FoodTypeMark type={t} className="bg-surface" />
                      {t}
                    </ChipToggle>
                  ))}
                  {form.foodType === 'Veg' &&
                    ['vegan', 'jain'].map((t) => (
                      <ChipToggle key={t} active={form.extraTags.includes(t)} onClick={() => set({ extraTags: toggleIn(form.extraTags, t) })} className="capitalize">
                        {t}
                      </ChipToggle>
                    ))}
                </div>
                {kitchen === 'veg' && (
                  <p className="mt-1.5 text-xs text-text-muted">
                    {form.foodType === 'Veg'
                      ? 'Your restaurant is pure veg (Settings), so every dish is veg. Guests see no veg marks.'
                      : 'Your restaurant is pure veg: mark this dish Veg to save it.'}
                  </p>
                )}
              </div>
            </FormSection>

            {form.isCombo && <ComboEditor form={form} set={set} menu={menu} itemId={item?.id} error={errors.combo} />}

            <FormSection stacked title="Price & sizes" description="Before GST; tax settings apply at checkout. Add sizes when a dish comes in portions like Half and Full.">
              <div className="grid gap-4 sm:grid-cols-2">
                <PriceField
                  label="Base price"
                  value={
                    form.variants.length > 0 && form.variants.some((v) => Number(v.price) > 0)
                      ? String(Math.min(...form.variants.map((v) => Number(v.price)).filter((n) => n > 0)))
                      : form.price
                  }
                  onChange={(v) => {
                    if (form.variants.length === 0) set({ price: v });
                  }}
                  error={form.variants.length === 0 ? errors.price : undefined}
                  required={form.variants.length === 0}
                  readOnly={form.variants.length > 0}
                  hint={
                    form.variants.length > 0
                      ? `Auto-synced from lowest size (₹${
                          form.variants.some((v) => Number(v.price) > 0)
                            ? Math.min(...form.variants.map((v) => Number(v.price)).filter((n) => n > 0))
                            : '—'
                        }). Diners see this starting price on the menu.`
                      : 'Price charged to diners when there are no sizes.'
                  }
                />
                <Select
                  label="Preparation time"
                  optional
                  hint={"Guests see “ready in about … min” from this. Left unset, it is learned from your kitchen’s past orders."}
                  value={form.preparationTime}
                  onChange={(e) => set({ preparationTime: e.target.value })}
                >
                  <option value="">Not set</option>
                  {[...new Set([...PREP_TIMES, form.preparationTime].filter(Boolean))].map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </div>

              <div>
                <FieldLabel optional>Sizes</FieldLabel>

                {/* Industry Standard Quick Presets */}
                <div className="mb-2 flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-medium text-text-subtle">Quick presets:</span>
                  {SIZE_PRESETS.map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => {
                        const base = form.price || '';
                        const newVariants = preset.sizes.map((name, index) => {
                          const existing = form.variants[index];
                          return {
                            id: existing?.id || newId('size'),
                            name,
                            price: existing?.price || (index === 0 ? base : ''),
                          };
                        });
                        const prices = newVariants.map((v) => Number(v.price)).filter((n) => n > 0);
                        set({
                          variants: newVariants,
                          price: prices.length ? String(Math.min(...prices)) : form.price,
                        });
                      }}
                      className="rounded-md border border-border/80 bg-surface px-2 py-0.5 text-[11px] font-medium text-text hover:border-accent hover:bg-accent/10 hover:text-accent transition-colors cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>

                {form.variants.length === 0 ? (
                  <p className="text-[13px] text-text-muted">No sizes. Diners order this dish at the base price.</p>
                ) : (
                  <div className="space-y-2">
                    {form.variants.map((v, i) => (
                      <div key={v.id} className="flex items-center gap-2">
                        <Input
                          aria-label="Size name"
                          maxLength={40}
                          value={v.name}
                          onChange={(e) => sizeRow({ name: e.target.value }, v.id)}
                          placeholder={i === 0 ? 'e.g. Half' : i === 1 ? 'e.g. Full' : 'Size name'}
                          className="flex-1 min-w-0"
                        />
                        <div className="relative w-28 sm:w-32 shrink-0">
                          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle">₹</span>
                          <Input
                            aria-label="Size price"
                            inputMode="decimal"
                            value={v.price}
                            onChange={(e) => {
                              const val = e.target.value;
                              const next = form.variants.map((x) => (x.id === v.id ? { ...x, price: val } : x));
                              const prices = next.map((x) => Number(x.price)).filter((n) => n > 0);
                              const minPrice = prices.length ? String(Math.min(...prices)) : form.price;
                              set({ variants: next, price: minPrice || form.price });
                            }}
                            className="pl-6 tabular-nums"
                          />
                        </div>
                        <IconButton
                          label="Remove size"
                          variant="danger-ghost"
                          onClick={() => {
                            const next = form.variants.filter((x) => x.id !== v.id);
                            const prices = next.map((x) => Number(x.price)).filter((n) => n > 0);
                            set({ variants: next, price: prices.length ? String(Math.min(...prices)) : form.price });
                          }}
                        >
                          <X />
                        </IconButton>
                      </div>
                    ))}
                    <div className="flex items-center justify-between pt-1">
                      <p className="text-xs text-text-muted">The base price shows on the menu; diners pick a size when they add the dish.</p>
                      <button
                        type="button"
                        onClick={() => set({ variants: [] })}
                        className="text-xs text-tone-red-fg hover:underline cursor-pointer"
                      >
                        Remove all sizes
                      </button>
                    </div>
                  </div>
                )}
                {errors.variants && <p className="mt-1.5 text-xs text-tone-red-fg">{errors.variants}</p>}
                <Button
                  size="sm"
                  className="mt-2"
                  disabled={form.variants.length >= MAX_SIZES}
                  onClick={() => set({ variants: [...form.variants, { id: newId('size'), name: '', price: '' }] })}
                >
                  <Plus />
                  Add size
                </Button>
              </div>
            </FormSection>

            <FormSection stacked title="Counter billing">
              <TextField
                label="Short code"
                optional
                value={form.shortCode}
                maxLength={6}
                onChange={(e) => set({ shortCode: e.target.value.replace(/[^0-9a-z]/gi, '').toUpperCase() })}
                placeholder="e.g. 12 or PT"
                hint="Type it on New order to add this dish in one go. Letters or digits, unique in your menu. Guests never see it."
                className="max-w-[180px] font-mono"
              />
              <SwitchRow
                title="Counter favourite"
                description="Pinned in the Favourites strip on New order, for dishes you bill all day."
                checked={form.posFavourite}
                onChange={(v) => set({ posFavourite: v })}
              />
            </FormSection>

            <FormSection stacked title="Availability">
              <SwitchRow title="Live on menu" description={form.live ? 'Diners can see this dish.' : 'Hidden from diners until you turn it on.'} checked={form.live} onChange={(v) => set({ live: v })} />
              <SwitchRow title="Available" description={form.inStock ? 'Diners can order it now.' : 'Switched off by hand: shown as sold out.'} checked={form.inStock} onChange={(v) => set({ inStock: v })} />
              <StockOption form={form} set={set} item={item} />
              <SwitchRow
                title="Today's special"
                description="Shown at the top of the diner menu and mentioned by the AI waiter. Ends at midnight on its own."
                checked={form.specialToday}
                onChange={(v) => set({ specialToday: v })}
              />
              {form.specialToday && (
                <TextField
                  label="Special note"
                  value={form.specialNote}
                  maxLength={60}
                  onChange={(e) => set({ specialNote: e.target.value })}
                  placeholder="e.g. Chef's pick, only till 4 pm"
                  hint="Optional. Shown next to the dish."
                />
              )}
              <SwitchRow
                title="Recommended"
                description="Shown on the diner home when there is no special today, and suggested by the AI waiter."
                checked={form.isRecommended}
                onChange={(v) => set({ isRecommended: v })}
              />
            </FormSection>

            <FormSection
              stacked
              title="Spice level, tags & nutrition"
              description="All optional — empty fields stay hidden on the menu. The AI waiter and smart search read these live."
            >
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-surface-alt/50 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-text">Let AI suggest spice level &amp; calories</p>
                  <p className="text-[11px] text-text-muted">
                    {aiMetaHint || 'Estimates from the dish name and description — review before saving.'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  loading={suggestMeta.isPending}
                  disabled={!form.name.trim()}
                  onClick={() => {
                    setAiMetaHint('');
                    suggestMeta.mutate(
                      {
                        name: form.name.trim(),
                        category: categoryName,
                        description: form.description.trim(),
                        food_type: form.foodType,
                      },
                      {
                        onSuccess: (res) => {
                          set({
                            spiceLevel: res?.spice_level ?? '',
                            calories: res?.calories != null ? String(res.calories) : form.calories,
                          });
                          setAiMetaHint(res?.reason || 'Filled estimate — adjust for your recipe before saving.');
                        },
                      },
                    );
                  }}
                >
                  <Sparkles className="size-3.5" />
                  AI Fill
                </Button>
              </div>

              <div>
                <FieldLabel optional>Spice level</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {SPICE_LEVELS.map((s) => (
                    <ChipToggle
                      key={s.value || 'none'}
                      active={form.spiceLevel === s.value}
                      onClick={() => set({ spiceLevel: s.value })}
                    >
                      {s.value === 'mild' ? '🌶 Mild' : s.value === 'medium' ? '🌶🌶 Medium' : s.value === 'hot' ? '🌶🌶🌶 Hot' : 'None'}
                    </ChipToggle>
                  ))}
                </div>
              </div>

              <div>
                <FieldLabel optional>Dish highlights</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  <ChipToggle active={form.isChefsSpecial} onClick={() => set({ isChefsSpecial: !form.isChefsSpecial })}>
                    ★ Chef&apos;s special
                  </ChipToggle>
                  <ChipToggle active={form.isNew} onClick={() => set({ isNew: !form.isNew })}>
                    New
                  </ChipToggle>
                </div>
                <p className="mt-1.5 text-xs text-text-muted">
                  Permanent badges on the menu card (unlike Today&apos;s special, which resets at midnight).
                </p>
              </div>

              <div className="max-w-xs">
                <TextField
                  label="Calories (kcal)"
                  optional
                  inputMode="numeric"
                  value={form.calories}
                  onChange={(e) => set({ calories: e.target.value.replace(/\D/g, '').slice(0, 5) })}
                  placeholder="e.g. 340"
                  hint="Per serving. Leave blank to hide nutrition on the menu."
                />
              </div>
            </FormSection>

            <FormSection stacked title="Allergens" description="Until staff verify allergens, the AI waiter asks diners to confirm with staff.">
              <div>
                <FieldLabel>Contains</FieldLabel>
                <div className="flex flex-wrap gap-1.5">
                  {ALLERGENS.map((a) => (
                    <ChipToggle
                      key={a}
                      active={form.allergens.contains.includes(a)}
                      onClick={() => set({ allergens: { ...form.allergens, contains: toggleIn(form.allergens.contains, a), is_verified: false } })}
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
                onChange={(e) => set({ allergens: { ...form.allergens, notes: e.target.value } })}
                placeholder="Prepared in a kitchen that handles nuts and gluten"
              />
              <SwitchRow
                title="Allergens verified by staff"
                description="Changing the allergen list clears verification."
                checked={form.allergens.is_verified}
                onChange={(v) => set({ allergens: { ...form.allergens, is_verified: v, verified_by: null, verified_at: null } })}
              />
            </FormSection>

            <FormSection stacked title="Add-ons" description="Paid extras, like extra cheese or a dip.">
              {form.addOns.length === 0 && <p className="text-[13px] text-text-muted">No add-ons.</p>}
              {form.addOns.map((a) => (
                <div key={a.id} className="flex items-center gap-2">
                  <Input aria-label="Add-on name" value={a.name} onChange={(e) => addOnRow({ name: e.target.value }, a.id)} placeholder="Extra cheese" className="flex-1 min-w-0" />
                  <div className="relative w-28 sm:w-32 shrink-0">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle">₹</span>
                    <Input aria-label="Add-on price" inputMode="decimal" value={a.price} onChange={(e) => addOnRow({ price: e.target.value }, a.id)} className="pl-6 tabular-nums" />
                  </div>
                  <IconButton label="Remove add-on" variant="danger-ghost" onClick={() => set({ addOns: form.addOns.filter((x) => x.id !== a.id) })}>
                    <X />
                  </IconButton>
                </div>
              ))}
              <Button size="sm" onClick={() => set({ addOns: [...form.addOns, { id: newId('addon'), name: '', price: '' }] })}>
                <Plus />
                Add add-on
              </Button>
            </FormSection>
          </form>
          <CardFooter>
            <Button onClick={backToMenu}>Cancel</Button>
            <Button type="submit" form="item-form" variant="primary" loading={saving}>
              {isNew ? 'Add item' : 'Save changes'}
            </Button>
          </CardFooter>
        </Card>

        <div className="grid gap-6 sm:grid-cols-2 xl:grid-cols-1 xl:sticky xl:top-20">
          <Card>
            <CardHeader title="Photo" description="Dishes with a photo get ordered more." />
            <div className="p-4">
              <PhotoField value={form.imageUrl} onChange={(url) => set({ imageUrl: url })} />
            </div>
          </Card>

          <Card>
            <CardHeader title="How diners see it" />
            <div className="p-4">
              <DinerCard form={form} category={categoryName} menu={menu} />
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function PriceField({ label, value, onChange, error, required, readOnly, hint }) {
  const inputId = React.useId();
  return (
    <div>
      <FieldLabel htmlFor={inputId}>{label}</FieldLabel>
      <div className="relative">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-text-subtle">₹</span>
        <Input
          id={inputId}
          required={required}
          readOnly={readOnly}
          inputMode="decimal"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="e.g. 180"
          aria-invalid={error ? true : undefined}
          className={cn(
            'pl-6 tabular-nums',
            readOnly && 'bg-surface-alt/70 text-text font-medium cursor-default focus:border-border'
          )}
        />
      </div>
      {hint && !error && <p className="mt-1 text-xs text-text-muted">{hint}</p>}
      {error && <p className="mt-1.5 text-xs text-tone-red-fg">{error}</p>}
    </div>
  );
}

const toCount = (text) => {
  const n = Number(String(text).trim());
  return String(text).trim() !== '' && Number.isInteger(n) && n >= 0 ? n : null;
};

/**
 * Only the stock fields that changed: re-sending an unchanged count would undo the portions sold while the
 * editor was open.
 */
function stockFields(form, item) {
  const out = {};
  const was = {
    trackStock: Boolean(item?.track_stock),
    stock: item?.stock != null ? String(item.stock) : '',
    stockLowAt: String(item?.stock_low_at ?? 3),
    stockDaily: item?.stock_daily != null ? String(item.stock_daily) : '',
  };
  if (form.trackStock !== was.trackStock) out.track_stock = form.trackStock;
  if (!form.trackStock) return out;
  if (form.stock !== was.stock || (form.trackStock && !was.trackStock)) out.stock = toCount(form.stock) ?? 0;
  if (form.stockLowAt !== was.stockLowAt) out.stock_low_at = toCount(form.stockLowAt) ?? 3;
  if (form.stockDaily !== was.stockDaily) out.stock_daily = toCount(form.stockDaily);
  return out;
}

/** Optional stock count: portions left, low-stock warning, and an optional refill every morning. */
function StockOption({ form, set, item }) {
  const left = toCount(form.stock);
  const bump = (d) => set({ stock: String(Math.max(0, (left ?? 0) + d)) });
  return (
    <div className="rounded-lg border border-border px-3 py-2.5">
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[13px] font-medium text-text">Track stock</p>
          <p className="mt-0.5 text-xs text-text-muted">
            {form.trackStock
              ? 'Every order takes from this count (cancelled orders give it back). At 0 the dish turns sold out by itself.'
              : 'Off: unlimited. Turn on for dishes made in batches, like brownies or biryani.'}
          </p>
        </div>
        <Toggle label="Track stock" checked={form.trackStock} onChange={(v) => set({ trackStock: v, stock: v && form.stock === '' ? String(form.stockDaily || 0) : form.stock })} />
      </div>
      {form.trackStock && (
        <div className="mt-3 grid gap-3 sm:grid-cols-3">
          <div>
            <p className="mb-1.5 text-[13px] font-medium text-text">Portions left</p>
            <div className="flex items-center gap-1">
              <Button size="icon" variant="secondary" onClick={() => bump(-1)} aria-label="One less">−</Button>
              <Input value={form.stock} onChange={(e) => set({ stock: e.target.value.replace(/\D/g, '') })} inputMode="numeric" className="text-center tabular-nums" aria-label="Portions left" />
              <Button size="icon" variant="secondary" onClick={() => bump(1)} aria-label="One more">+</Button>
            </div>
            {item && item.track_stock && item.stock != null && String(item.stock) !== form.stock && (
              <p className="mt-1 text-[11px] text-text-subtle">Was {item.stock} when you opened this dish.</p>
            )}
          </div>
          <TextField label="Warn when at or below" inputMode="numeric" value={form.stockLowAt} onChange={(e) => set({ stockLowAt: e.target.value.replace(/\D/g, '') })} hint="Shows “Only 2 left” and alerts the panel." />
          <TextField label="Refill every morning to" optional inputMode="numeric" value={form.stockDaily} onChange={(e) => set({ stockDaily: e.target.value.replace(/\D/g, '') })} placeholder="e.g. 20" hint="Leave empty to restock by hand." />
        </div>
      )}
    </div>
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

/** A plain sketch of the dish card on the diner menu, built from the unsaved form. */
function DinerCard({ form, category, menu }) {
  const price = rupeesToPaise(form.price);
  const sizes = form.variants.filter((v) => v.name.trim());
  const combo = form.isCombo ? comboTotals(form, menu) : null;
  return (
    <div className={cn('rounded-lg border border-border p-3', (!form.live || !form.inStock) && 'opacity-60')}>
      <div className="flex gap-3">
        <div className="size-16 shrink-0 overflow-hidden rounded-md bg-surface-alt">
          {form.imageUrl && <img src={assetUrl(form.imageUrl)} alt="" className="size-full object-cover" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-text">
            <FoodTypeMark type={form.foodType} />
            <span className="truncate">{form.name.trim() || 'Dish name'}</span>
          </p>
          {(form.isChefsSpecial || form.isNew || form.isCombo) && (
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {form.isCombo && <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-black uppercase text-white">Combo</span>}
              {form.isChefsSpecial && (
                <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">★ Chef&apos;s special</span>
              )}
              {form.isNew && (
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">New</span>
              )}
            </div>
          )}
          {combo?.summary ? (
            <p className="mt-0.5 line-clamp-2 text-xs text-text-muted">{combo.summary}</p>
          ) : (
            form.description.trim() && <p className="mt-0.5 line-clamp-2 text-xs text-text-muted">{form.description.trim()}</p>
          )}
          <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[13px] font-semibold tabular-nums text-text">
            {price > 0 ? formatCurrency(price) : '₹—'}
            {combo && combo.separate > price && price > 0 && (
              <>
                <span className="text-xs font-normal text-text-subtle line-through">{formatCurrency(combo.separate)}</span>
                <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">Save {formatCurrency(combo.separate - price)}</span>
              </>
            )}
            {form.spiceLevel && (
              <span className="rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-rose-700">
                {form.spiceLevel === 'mild' ? '🌶 Mild' : form.spiceLevel === 'medium' ? '🌶🌶 Medium' : '🌶🌶🌶 Hot'}
              </span>
            )}
            {form.calories && (
              <span className="rounded bg-surface-alt px-1.5 py-0.5 text-[10px] font-medium text-text-muted">
                {form.calories} kcal
              </span>
            )}
            {form.preparationTime && <span className="rounded bg-surface-alt px-1.5 py-0.5 text-[11px] font-medium text-text-muted">⏱ {form.preparationTime}</span>}
          </p>
        </div>
      </div>
      {sizes.length > 0 && (
        <div className="mt-3 space-y-1 border-t border-border pt-2.5">
          <p className="text-[11px] font-medium uppercase tracking-wide text-text-subtle">Choose a size</p>
          {sizes.map((s) => (
            <p key={s.id} className="flex justify-between text-xs text-text">
              <span>{s.name.trim()}</span>
              <span className="tabular-nums">{formatCurrency(rupeesToPaise(s.price))}</span>
            </p>
          ))}
        </div>
      )}
      <p className="mt-3 text-xs text-text-muted">
        {category ? `In ${category}` : 'No category yet'}
        {!form.live ? ' · hidden' : !form.inStock ? ' · sold out' : ''}
        {form.specialToday ? " · today's special" : ''}
        {form.isRecommended ? ' · recommended' : ''}
      </p>
    </div>
  );
}

/** The combo fields as the API takes them. */
function comboPayload(form) {
  if (!form.isCombo) return { is_combo: false };
  return {
    is_combo: true,
    combo_items: form.comboItems
      .filter((p) => p.itemId)
      .map((p) => ({ item_id: p.itemId, quantity: Math.min(10, Math.max(1, Number(p.quantity) || 1)) })),
    combo_choices: form.comboChoices.map((g) => ({
      id: g.id,
      name: g.name.trim(),
      quantity: Math.min(10, Math.max(1, Number(g.quantity) || 1)),
      options: g.options.filter((o) => o.itemId).map((o) => ({ item_id: o.itemId, extra_price_paise: rupeesToPaise(o.extra) || 0 })),
    })),
  };
}

/** What the combo's dishes cost bought separately (cheapest option per choice), and a one-line summary. */
function comboTotals(form, menu) {
  const byId = new Map((menu?.items ?? []).map((i) => [i.id, i]));
  let separate = 0;
  const bits = [];
  form.comboItems.forEach((p) => {
    const dish = byId.get(p.itemId);
    if (!dish) return;
    const qty = Number(p.quantity) || 1;
    separate += (dish.price_paise || 0) * qty;
    bits.push(qty > 1 ? `${qty} × ${dish.name}` : dish.name);
  });
  form.comboChoices.forEach((g) => {
    const prices = g.options.map((o) => byId.get(o.itemId)?.price_paise).filter((n) => n != null);
    if (prices.length) separate += Math.min(...prices) * (Number(g.quantity) || 1);
    if (g.name.trim()) bits.push(g.name.trim());
  });
  return { separate, summary: bits.join(' + ') };
}

/** A price about `off` under the separate price, ending in 9 rupees (₹249). */
function priceAt(separatePaise, off) {
  const rupees = Math.floor((separatePaise * (1 - off)) / 100);
  return String(rupees >= 20 ? rupees - (rupees % 10) - 1 : Math.max(rupees, 1));
}

/** Dishes to pick from, grouped by category (combos can only hold dishes, never another combo). */
function DishOptions({ dishes }) {
  const groups = React.useMemo(() => {
    const out = new Map();
    dishes.forEach((d) => {
      const cat = d.category || 'Other';
      if (!out.has(cat)) out.set(cat, []);
      out.get(cat).push(d);
    });
    return [...out.entries()];
  }, [dishes]);
  return (
    <>
      <option value="" disabled>
        Choose a dish
      </option>
      {groups.map(([cat, list]) => (
        <optgroup key={cat} label={cat}>
          {list.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name} · {formatCurrency(d.price_paise)}
              {d.is_available === false ? ' (sold out)' : ''}
              {d.status !== 'published' ? ' (not live)' : ''}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  );
}

/**
 * The combo's contents: dishes that always come with it, and choice groups where the guest picks one dish
 * (a dearer option can cost a little extra). Shows what the dishes cost separately and the guest's saving,
 * with one-tap prices at 10 / 15 / 20% off.
 */
function ComboEditor({ form, set, menu, itemId, error }) {
  const dishes = React.useMemo(
    () =>
      (menu?.items ?? [])
        .filter((i) => !i.is_combo && i.id !== itemId)
        .sort((a, b) => String(a.category).localeCompare(String(b.category)) || a.name.localeCompare(b.name)),
    [menu, itemId],
  );
  const byId = React.useMemo(() => new Map(dishes.map((d) => [d.id, d])), [dishes]);
  const { separate } = comboTotals(form, menu);
  const price = rupeesToPaise(form.price);
  const saving = separate - price;

  const setItems = (comboItems) => set({ comboItems });
  const setChoices = (comboChoices) => set({ comboChoices });
  const itemRow = (key, patch) => setItems(form.comboItems.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  const groupRow = (id, patch) => setChoices(form.comboChoices.map((g) => (g.id === id ? { ...g, ...patch } : g)));
  const optionRow = (groupId, key, patch) =>
    setChoices(
      form.comboChoices.map((g) => (g.id === groupId ? { ...g, options: g.options.map((o) => (o.key === key ? { ...o, ...patch } : o)) } : g)),
    );
  const sold = (id) => {
    const d = byId.get(id);
    return d && (d.is_available === false || d.status !== 'published');
  };

  return (
    <FormSection
      stacked
      title="What's in the combo"
      description="Dishes always included, and choices where the guest picks one (like a drink). Sold out dishes make the combo sold out; a sold out option just disappears from its choice."
    >
      <div>
        <FieldLabel>Always included</FieldLabel>
        {form.comboItems.length === 0 && <p className="text-[13px] text-text-muted">No fixed dishes yet.</p>}
        <div className="space-y-2">
          {form.comboItems.map((p) => (
            <div key={p.key} className="flex items-center gap-2">
              <Select aria-label="Dish" value={p.itemId} onChange={(e) => itemRow(p.key, { itemId: e.target.value })} wrapperClassName="min-w-0 flex-1">
                <DishOptions dishes={dishes} />
              </Select>
              <div className="relative w-20 shrink-0">
                <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] text-text-subtle">×</span>
                <Input
                  aria-label="How many"
                  inputMode="numeric"
                  value={p.quantity}
                  onChange={(e) => itemRow(p.key, { quantity: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                  className="pl-6 tabular-nums"
                />
              </div>
              <IconButton label="Remove dish" variant="danger-ghost" onClick={() => setItems(form.comboItems.filter((x) => x.key !== p.key))}>
                <X />
              </IconButton>
            </div>
          ))}
        </div>
        {form.comboItems.some((p) => sold(p.itemId)) && (
          <p className="mt-1.5 text-xs text-tone-amber-fg">A dish here is sold out or not live, so guests see this combo as sold out.</p>
        )}
        <Button
          size="sm"
          className="mt-2"
          disabled={form.comboItems.length >= MAX_COMBO_ITEMS}
          onClick={() => setItems([...form.comboItems, { key: newId('ci'), itemId: '', quantity: '1' }])}
        >
          <Plus />
          Add dish
        </Button>
      </div>

      <div>
        <FieldLabel optional>Guest chooses</FieldLabel>
        {form.comboChoices.length === 0 && (
          <p className="text-[13px] text-text-muted">No choices. Add one for things like “Choose your drink” or “Choose your side”.</p>
        )}
        <div className="space-y-3">
          {form.comboChoices.map((g) => (
            <div key={g.id} className="rounded-lg border border-border p-3">
              <div className="flex items-center gap-2">
                <Input
                  aria-label="Choice name"
                  maxLength={60}
                  value={g.name}
                  onChange={(e) => groupRow(g.id, { name: e.target.value })}
                  placeholder="Choose your drink"
                  className="min-w-0 flex-1"
                />
                <div className="relative w-20 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] text-text-subtle">×</span>
                  <Input
                    aria-label="How many of the chosen dish"
                    inputMode="numeric"
                    value={g.quantity}
                    onChange={(e) => groupRow(g.id, { quantity: e.target.value.replace(/\D/g, '').slice(0, 2) })}
                    className="pl-6 tabular-nums"
                  />
                </div>
                <IconButton label="Remove choice" variant="danger-ghost" onClick={() => setChoices(form.comboChoices.filter((x) => x.id !== g.id))}>
                  <X />
                </IconButton>
              </div>
              <div className="mt-2 space-y-2 border-l-2 border-border pl-3">
                {g.options.map((o) => (
                  <div key={o.key} className="flex items-center gap-2">
                    <Select
                      aria-label="Option"
                      value={o.itemId}
                      onChange={(e) => optionRow(g.id, o.key, { itemId: e.target.value })}
                      wrapperClassName="min-w-0 flex-1"
                    >
                      <DishOptions dishes={dishes} />
                    </Select>
                    <div className="relative w-28 shrink-0">
                      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[12px] text-text-subtle">+₹</span>
                      <Input
                        aria-label="Extra price for this option"
                        inputMode="decimal"
                        value={o.extra}
                        onChange={(e) => optionRow(g.id, o.key, { extra: e.target.value })}
                        placeholder="0"
                        className="pl-7 tabular-nums"
                      />
                    </div>
                    <IconButton
                      label="Remove option"
                      variant="danger-ghost"
                      onClick={() => groupRow(g.id, { options: g.options.filter((x) => x.key !== o.key) })}
                    >
                      <X />
                    </IconButton>
                  </div>
                ))}
                <button
                  type="button"
                  onClick={() => groupRow(g.id, { options: [...g.options, { key: newId('opt'), itemId: '', extra: '' }] })}
                  className="cursor-pointer text-xs font-medium text-accent hover:underline"
                >
                  + Add option
                </button>
              </div>
            </div>
          ))}
        </div>
        <Button
          size="sm"
          className="mt-2"
          disabled={form.comboChoices.length >= MAX_COMBO_CHOICES}
          onClick={() =>
            setChoices([
              ...form.comboChoices,
              { id: newId('choice'), name: form.comboChoices.length ? '' : 'Choose your drink', quantity: '1', options: [{ key: newId('opt'), itemId: '', extra: '' }] },
            ])
          }
        >
          <Plus />
          Add choice
        </Button>
      </div>

      {error && <p className="text-xs text-tone-red-fg">{error}</p>}

      {separate > 0 && (
        <div className="rounded-lg border border-border bg-surface-alt/50 px-3 py-2.5">
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] tabular-nums text-text">
            <span>
              Separately <b>{formatCurrency(separate)}</b>
            </span>
            <span>
              Combo <b>{price > 0 ? formatCurrency(price) : '₹—'}</b>
            </span>
            {price > 0 &&
              (saving > 0 ? (
                <Badge tone="green">
                  Guests save {formatCurrency(saving)} ({Math.round((saving / separate) * 100)}%)
                </Badge>
              ) : (
                <Badge tone="amber">Costs more than buying the dishes separately</Badge>
              ))}
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-text-subtle">Set price:</span>
            {[0.1, 0.15, 0.2].map((off) => (
              <button
                key={off}
                type="button"
                onClick={() => set({ price: priceAt(separate, off), variants: [] })}
                className="cursor-pointer rounded-md border border-border/80 bg-surface px-2 py-0.5 text-[11px] font-medium text-text transition-colors hover:border-accent hover:bg-accent/10 hover:text-accent"
              >
                {Math.round(off * 100)}% off · ₹{priceAt(separate, off)}
              </button>
            ))}
          </div>
        </div>
      )}
    </FormSection>
  );
}

export default ItemDetailsView;
