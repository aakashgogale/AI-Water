import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, Minus, Package, Plus, ShieldCheck, X } from 'lucide-react';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserCart } from '../context/UserCartContext';
import { FoodImage } from './FoodImage';
import { FoodMark, SpiceBadge } from './FoodCard';
import { HeartButton } from './HeartButton';

const NOTE_MAX = 200;
const NOTE_IDEAS = ['Less spicy', 'Extra spicy', 'No onion', 'No garlic', 'Less oil'];

const titleCase = (s) => String(s).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

/**
 * What the restaurant says about allergens, honestly: confirmed contents, unconfirmed contents with a warning,
 * or a plain "not added yet". Guests with an allergy are always pointed to the staff.
 */
export function AllergenInfo({ allergens }) {
  const contains = allergens?.contains || [];
  const verified = Boolean(allergens?.verified);
  const list = contains.map(titleCase).join(', ');

  let body;
  if (verified && contains.length) {
    body = (
      <>
        <p className="text-[13px] font-semibold text-zinc-900">Contains: {list}</p>
        <p className="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-emerald-700">
          <ShieldCheck className="h-3.5 w-3.5" /> Confirmed by the restaurant
        </p>
      </>
    );
  } else if (verified) {
    body = (
      <p className="flex items-center gap-1 text-[13px] font-medium text-emerald-700">
        <ShieldCheck className="h-4 w-4" /> No common allergens, confirmed by the restaurant
      </p>
    );
  } else if (contains.length) {
    body = (
      <>
        <p className="text-[13px] font-semibold text-zinc-900">May contain: {list}</p>
        <p className="mt-0.5 flex items-start gap-1 text-[11px] font-medium text-amber-700">
          <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> Not confirmed by the restaurant. If you have an allergy, please ask the staff.
        </p>
      </>
    );
  } else {
    body = (
      <p className="flex items-start gap-1 text-[12px] font-medium text-amber-700">
        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" /> The restaurant hasn&apos;t added allergen information for this dish. If you have
        an allergy, please ask the staff.
      </p>
    );
  }
  return (
    <section aria-labelledby="dish-allergens" className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5">
      <h5 id="dish-allergens" className="mb-1 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
        Allergens
      </h5>
      {body}
      {allergens?.notes && <p className="mt-1 text-[12px] text-zinc-600">{allergens.notes}</p>}
    </section>
  );
}

/** Dishes inside a combo: always included ones, with their veg mark and how many. */
function ComboContents({ combo }) {
  if (!combo?.items?.length) return null;
  return (
    <section aria-labelledby="combo-inside" className="rounded-2xl border border-amber-200/80 bg-amber-50/50 p-3.5">
      <h5 id="combo-inside" className="mb-2 flex items-center gap-1.5 text-[13px] font-bold text-zinc-900">
        <Package className="h-4 w-4 text-amber-700" /> In this combo
      </h5>
      <ul className="space-y-1.5">
        {combo.items.map((p) => (
          <li key={p.itemId} className="flex items-center gap-2 text-[13px] font-semibold text-zinc-800">
            <FoodMark item={{ foodType: p.foodType }} />
            <span className="min-w-0 flex-1 truncate">{p.name}</span>
            {p.quantity > 1 && <span className="text-[12px] font-bold text-zinc-500 tabular-nums">× {p.quantity}</span>}
          </li>
        ))}
        {combo.choices.map((g) => (
          <li key={g.id} className="flex items-center gap-2 text-[13px] font-medium text-zinc-500">
            <span className="flex h-3.5 w-3.5 items-center justify-center rounded-sm border border-dashed border-zinc-400 text-[9px]">?</span>
            <span>{g.name}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The dish in full: big photo, whole description, sizes, extras with their price, allergens and a note for the
 * kitchen, then quantity and "Add" with the line's total. Opened by tapping a dish (or ADD on one with choices).
 * A combo also shows the dishes inside it, what it saves, and one choice per group ("Choose your drink").
 */
export function DishSheet({ item, onClose, source }) {
  const { addToCart } = useUserCart();
  const rawSizes = item.variants || [];
  // Sort sizes ascending by price so lowest price portion is first and pre-selected
  const sizes = useMemo(
    () => [...rawSizes].sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0)),
    [rawSizes]
  );
  const extras = item.addOns || [];
  const defaultSizeId = sizes[0]?.id || null;
  const [sizeId, setSizeId] = useState(defaultSizeId);
  const [picked, setPicked] = useState([]);
  const [note, setNote] = useState('');
  const [quantity, setQuantity] = useState(1);
  const available = item.isAvailable !== false;
  const choiceGroups = item.combo?.choices || [];
  // Each choice group starts on its cheapest dish, so "Add" works straight away; the guest can change it.
  const [picks, setPicks] = useState(() =>
    Object.fromEntries(
      choiceGroups.map((g) => [g.id, [...g.options].sort((a, b) => a.extra - b.extra)[0]?.itemId || null]),
    ),
  );
  const chosenOptions = choiceGroups
    .map((g) => ({ group: g, option: g.options.find((o) => o.itemId === picks[g.id]) }))
    .filter((c) => c.option);
  const comboExtra = chosenOptions.reduce((n, c) => n + c.option.extra, 0);

  useEffect(() => {
    if (defaultSizeId && (!sizeId || !sizes.some((s) => s.id === sizeId))) {
      setSizeId(defaultSizeId);
    }
  }, [defaultSizeId, sizeId, sizes]);

  // Esc closes; the page behind doesn't scroll while the sheet is open.
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = overflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const size = sizes.find((s) => s.id === sizeId) || sizes[0] || null;
  const chosenExtras = extras.filter((a) => picked.includes(a.id));
  const unit = useMemo(
    () => (size ? size.price : item.price) + chosenExtras.reduce((n, a) => n + a.price, 0) + comboExtra,
    [size, item.price, chosenExtras, comboExtra],
  );

  const toggleExtra = (id) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const addIdea = (idea) =>
    setNote((n) => {
      if (n.toLowerCase().includes(idea.toLowerCase())) return n;
      return (n.trim() ? `${n.trim().replace(/[,.\s]+$/, '')}, ${idea}` : idea).slice(0, NOTE_MAX);
    });

  const add = () => {
    addToCart(
      {
        ...item,
        itemId: item.id,
        variantId: size?.id || null,
        name: size ? `${item.name} (${size.name})` : item.name,
        price: unit,
        addOnIds: chosenExtras.map((a) => a.id),
        addOnNames: chosenExtras.map((a) => a.name),
        comboPicks: chosenOptions.map((c) => ({ group_id: c.group.id, item_id: c.option.itemId })),
        comboPartNames: [
          ...(item.combo?.items || []).map((p) => (p.quantity > 1 ? `${p.quantity} × ${p.name}` : p.name)),
          ...chosenOptions.map((c) => c.option.name),
        ],
        note: note.trim(),
        source,
      },
      quantity,
    );
    onClose();
  };

  // Rendered on top of the page (portal), and its clicks and keys stay inside: the sheet can be opened from
  // within a dish card, which would otherwise treat a tap or a typed space as "open this dish".
  return createPortal(
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <button type="button" aria-label="Close" className="absolute inset-0 cursor-pointer bg-black/45" onClick={onClose} />
      <div className="relative flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl bg-white shadow-xl sm:rounded-3xl">
        <div className="overflow-y-auto overscroll-contain">
          <div className="relative">
            <FoodImage src={item.imageUrl} alt={item.name} className="aspect-[4/3] w-full bg-zinc-100 object-cover" />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-3 top-3 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-white/90 text-zinc-800 shadow"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="space-y-5 p-4 sm:p-5">
            <div>
              <div className="flex items-start gap-2">
                <span className="mt-1">
                  <FoodMark item={item} />
                </span>
                <h3 className="text-lg font-black leading-tight tracking-tight text-zinc-950">{item.name}</h3>
                <HeartButton itemId={item.id} name={item.name} className="ml-auto -mt-0.5 [&_svg]:h-5 [&_svg]:w-5" />
              </div>
              {(item.isSpecialToday || item.isChefsSpecial || item.isNew || item.isCombo) && (
                <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                  {item.isCombo && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500 px-1.5 py-0.5 text-[11px] font-black uppercase tracking-wide text-white">
                      Combo
                    </span>
                  )}
                  {item.isSpecialToday && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-700">
                      ★ Today&apos;s special{item.specialNote ? ` · ${item.specialNote}` : ''}
                    </span>
                  )}
                  {item.isChefsSpecial && (
                    <span className="inline-flex items-center gap-0.5 rounded-md border border-amber-200/80 bg-amber-50 px-1.5 py-0.5 text-[11px] font-bold text-amber-800">
                      ★ Chef&apos;s special
                    </span>
                  )}
                  {item.isNew && (
                    <span className="inline-flex items-center rounded-md border border-emerald-200/80 bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      New
                    </span>
                  )}
                </div>
              )}
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-sm">
                <span className="font-extrabold text-zinc-950">{formatCurrency(size ? size.price : item.price)}</span>
                {item.isCombo && item.combo?.savings > 0 && !size && (
                  <>
                    <span className="text-xs text-zinc-400 line-through">{formatCurrency(item.combo.separatePrice)}</span>
                    <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-bold text-emerald-700">
                      Save {formatCurrency(item.combo.savings)}
                    </span>
                  </>
                )}
                <SpiceBadge level={item.spiceLevel} />
                {item.calories > 0 && (
                  <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600 tabular-nums">
                    {item.calories} kcal
                  </span>
                )}
                {item.prepTime && <span className="rounded-md bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600">⏱ {item.prepTime}</span>}
                {item.stockLeft > 0 && <span className="rounded-md bg-rose-50 px-1.5 py-0.5 text-[11px] font-bold text-rose-700">Only {item.stockLeft} left</span>}
              </div>
              {item.description && <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-600">{item.description}</p>}
            </div>

            {item.isCombo && <ComboContents combo={item.combo} />}

            {choiceGroups.map((g) => (
              <section key={g.id} aria-labelledby={`combo-choice-${g.id}`}>
                <h5 id={`combo-choice-${g.id}`} className="mb-2 text-[13px] font-bold text-zinc-900">
                  {g.name}
                  {g.quantity > 1 ? ` (× ${g.quantity})` : ''} <span className="font-medium text-zinc-400">· choose one</span>
                </h5>
                <div className="space-y-2" role="radiogroup" aria-labelledby={`combo-choice-${g.id}`}>
                  {g.options.map((o) => {
                    const on = picks[g.id] === o.itemId;
                    return (
                      <button
                        key={o.itemId}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        onClick={() => setPicks((p) => ({ ...p, [g.id]: o.itemId }))}
                        className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-2xl border px-4 py-2.5 text-left transition-colors ${
                          on ? 'border-emerald-600 bg-emerald-50/60' : 'border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        <span className="flex min-w-0 items-center gap-2 text-sm font-semibold text-zinc-900">
                          <span className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${on ? 'border-emerald-600' : 'border-zinc-300'}`}>
                            {on && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                          </span>
                          <FoodMark item={{ foodType: o.foodType }} />
                          <span className="truncate">{o.name}</span>
                        </span>
                        <span className="shrink-0 text-sm font-bold text-zinc-700">{o.extra > 0 ? `+${formatCurrency(o.extra)}` : 'Included'}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}

            {sizes.length > 0 && (
              <section aria-labelledby="dish-sizes">
                <h5 id="dish-sizes" className="mb-2 text-[13px] font-bold text-zinc-900">
                  Size <span className="font-medium text-zinc-400">· choose one</span>
                </h5>
                <div className="space-y-2" role="radiogroup" aria-labelledby="dish-sizes">
                  {sizes.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      role="radio"
                      aria-checked={sizeId === s.id}
                      onClick={() => setSizeId(s.id)}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border px-4 py-2.5 text-left transition-colors ${
                        sizeId === s.id ? 'border-emerald-600 bg-emerald-50/60' : 'border-zinc-200 hover:border-zinc-400'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                        <span className={`flex h-4 w-4 items-center justify-center rounded-full border ${sizeId === s.id ? 'border-emerald-600' : 'border-zinc-300'}`}>
                          {sizeId === s.id && <span className="h-2 w-2 rounded-full bg-emerald-600" />}
                        </span>
                        {s.name}
                      </span>
                      <span className="text-sm font-bold text-zinc-950">{formatCurrency(s.price)}</span>
                    </button>
                  ))}
                </div>
              </section>
            )}

            {extras.length > 0 && (
              <section aria-labelledby="dish-extras">
                <h5 id="dish-extras" className="mb-2 text-[13px] font-bold text-zinc-900">
                  Add-ons <span className="font-medium text-zinc-400">· optional</span>
                </h5>
                <div className="space-y-2">
                  {extras.map((a) => {
                    const on = picked.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => toggleExtra(a.id)}
                        className={`flex w-full cursor-pointer items-center justify-between rounded-2xl border px-4 py-2.5 text-left transition-colors ${
                          on ? 'border-emerald-600 bg-emerald-50/60' : 'border-zinc-200 hover:border-zinc-400'
                        }`}
                      >
                        <span className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
                          <span className={`flex h-4 w-4 items-center justify-center rounded border ${on ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-zinc-300'}`}>
                            {on && <Check className="h-3 w-3 stroke-[3]" />}
                          </span>
                          {a.name}
                        </span>
                        <span className="text-sm font-bold text-zinc-700">+{formatCurrency(a.price)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            <AllergenInfo allergens={item.allergens} />

            <section aria-labelledby="dish-note">
              <label id="dish-note" htmlFor="dish-note-box" className="mb-2 block text-[13px] font-bold text-zinc-900">
                Note for the kitchen <span className="font-medium text-zinc-400">· optional</span>
              </label>
              <textarea
                id="dish-note-box"
                value={note}
                maxLength={NOTE_MAX}
                rows={2}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. less spicy, no onion"
                className="w-full resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:ring-1 focus:ring-zinc-900"
              />
              <div className="mt-2 flex flex-wrap gap-1.5">
                {NOTE_IDEAS.map((idea) => (
                  <button
                    key={idea}
                    type="button"
                    onClick={() => addIdea(idea)}
                    className="cursor-pointer rounded-full border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-zinc-700 hover:bg-zinc-50"
                  >
                    {idea}
                  </button>
                ))}
              </div>
            </section>
          </div>
        </div>

        <div className="flex items-center gap-2.5 sm:gap-3 border-t border-zinc-100 bg-white p-3.5 sm:p-4">
          <div className="flex h-11 items-center rounded-xl border border-zinc-200">
            <button
              type="button"
              aria-label="One less"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="flex h-full cursor-pointer items-center px-3 text-zinc-700 disabled:opacity-40"
              disabled={quantity <= 1}
            >
              <Minus className="h-4 w-4 stroke-[3]" />
            </button>
            <span className="w-6 text-center text-sm font-extrabold tabular-nums text-zinc-950">{quantity}</span>
            <button
              type="button"
              aria-label="One more"
              onClick={() => setQuantity((q) => Math.min(50, q + 1))}
              className="flex h-full cursor-pointer items-center px-3 text-zinc-700"
            >
              <Plus className="h-4 w-4 stroke-[3]" />
            </button>
          </div>
          <button
            type="button"
            onClick={add}
            disabled={!available}
            className="flex h-11 flex-1 cursor-pointer items-center justify-between rounded-xl bg-emerald-600 px-3 sm:px-4 text-xs sm:text-sm font-extrabold text-white shadow-sm transition hover:bg-emerald-700 active:scale-[0.99] disabled:cursor-not-allowed disabled:bg-zinc-300"
          >
            <span>{available ? (size ? `Add ${size.name}` : 'Add to cart') : 'Sold out'}</span>
            {available && <span className="tabular-nums">{formatCurrency(unit * quantity)}</span>}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default DishSheet;
