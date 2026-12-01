'use client';

import * as React from 'react';
import { Check, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useInventorySetup, useInventoryWrite, useKeySuggestions } from '../api/hooks';
import { Button, Card, CardHeader, Drawer, Skeleton } from '../components/ui';

/**
 * Inventory setup (M5c): choose a level, pick the key ingredients (Smart Simple), then recipes and today's stock.
 * Every step resumes where the owner left it (the server says which steps are done).
 */

export const LEVELS = [
  { key: 'simple', title: 'Portions', hindi: 'पोर्शन', time: '2 min a day',
    text: 'Count how many plates of each dish are left (Stock page). Nothing else to set up.' },
  { key: 'smart', title: 'Smart Simple', hindi: 'स्मार्ट सिंपल', time: '15 min setup · 5 min a day', recommended: true,
    text: 'Track only your 15–20 costly ingredients (paneer, chicken, butter…). Orders take them from stock by themselves.' },
  { key: 'advanced', title: 'Full', hindi: 'पूरा', time: 'For kitchens with a store keeper',
    text: 'Every raw material, multi-stage recipes, vendors, purchase orders and the full stock ledger.' },
];

export function LevelPicker({ current, onPicked }) {
  const write = useInventoryWrite();
  return (
    <div className="grid gap-3 md:grid-cols-3">
      {LEVELS.map((l) => (
        <button key={l.key} type="button" disabled={write.isPending}
          onClick={() => write.mutate({ path: '/settings', method: 'PUT', body: { mode: l.key } }, { onSuccess: () => onPicked?.(l.key) })}
          className={cn('rounded-card border p-4 text-left transition-colors hover:border-accent',
            current === l.key ? 'border-accent ring-1 ring-accent' : 'border-border bg-surface')}>
          <span className="flex items-center justify-between gap-2">
            <span className="text-[15px] font-semibold">{l.title} <span className="text-[13px] font-normal text-text-muted">· {l.hindi}</span></span>
            {current === l.key ? <Check className="size-4 text-accent" /> : l.recommended && <span className="rounded bg-tone-green-soft px-1.5 text-[10px] font-semibold text-tone-green-fg">BEST START</span>}
          </span>
          <span className="mt-1 block text-[13px] text-text-muted">{l.text}</span>
          <span className="mt-2 block text-xs text-text-subtle">{l.time}</span>
        </button>
      ))}
    </div>
  );
}

const STEP_HINT = {
  level: 'Portions, Smart Simple or Full.',
  ingredients: 'Tick the suggested ones; add more any time.',
  recipes: 'How much of each key ingredient a dish uses (Recipes tab).',
  stock: 'Count what you have now (Ingredients → Count).',
};

export function SetupProgress({ onPickKey, onGo }) {
  const { data } = useInventorySetup();
  if (!data) return null;
  const steps = data.steps;
  if (steps.every((s) => s.done)) return null;
  const next = steps.find((s) => !s.done);
  return (
    <Card className="mb-4">
      <CardHeader title="Finish setting up" description="Most restaurants are done in 15 minutes." />
      <ol className="grid gap-2 px-5 pb-4 sm:grid-cols-4">
        {steps.map((s, i) => (
          <li key={s.key} className={cn('rounded-lg border p-3', s.key === next.key ? 'border-accent' : 'border-border', s.done && 'opacity-70')}>
            <p className="flex items-center gap-1.5 text-[13px] font-semibold">
              {s.done ? <Check className="size-4 text-tone-green-fg" /> : <span className="flex size-4 items-center justify-center rounded-full bg-text/10 text-[10px]">{i + 1}</span>}
              {s.label}
            </p>
            <p className="mt-0.5 text-xs text-text-muted">
              {s.of != null ? `${s.count} of ${s.of}` : s.count != null ? `${s.count} so far` : STEP_HINT[s.key]}
            </p>
            {s.key === next.key && s.key === 'ingredients' && data.level === 'smart' && <Button size="sm" variant="primary" className="mt-2" onClick={onPickKey}>Pick ingredients</Button>}
            {s.key === next.key && s.key === 'recipes' && <Button size="sm" variant="primary" className="mt-2" onClick={() => onGo('recipes')}>Add recipes</Button>}
            {s.key === next.key && s.key === 'stock' && <Button size="sm" variant="primary" className="mt-2" onClick={() => onGo('ingredients')}>Count stock</Button>}
          </li>
        ))}
      </ol>
    </Card>
  );
}

export function KeyIngredientsDrawer({ onClose }) {
  const { data, isLoading } = useKeySuggestions(true);
  const save = useInventoryWrite('Key ingredients saved');
  const [picked, setPicked] = React.useState(null);
  React.useEffect(() => {
    if (data && picked === null) setPicked(new Set(data.filter((s, i) => s.key || i < 12).map((s) => s.name)));
  }, [data, picked]);
  const toggle = (name) => setPicked((prev) => {
    const next = new Set(prev);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    return next;
  });
  const chosen = (data ?? []).filter((s) => picked?.has(s.name));
  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title="Key ingredients · मुख्य सामग्री"
      description="These are what cost you the most, worked out from your menu (and from what you used, once you have history). Tick the ones to track."
      footer={<><Button onClick={onClose}>Later</Button><Button variant="primary" loading={save.isPending} disabled={!chosen.length}
        onClick={() => save.mutate({ path: '/setup/key-ingredients', body: { items: chosen.map((s) => ({ name: s.name, base: s.base, category: s.category })) } }, { onSuccess: onClose })}>
        Track {chosen.length} ingredient{chosen.length === 1 ? '' : 's'}</Button></>}>
      {isLoading || !picked ? <Skeleton className="h-64" /> : !data.length ? (
        <p className="text-[13px] text-text-muted">No suggestions yet: add dishes to your menu first, or add ingredients by hand on the Ingredients tab.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {data.map((s) => (
            <li key={s.name}>
              <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-surface-alt/60">
                <input type="checkbox" checked={picked.has(s.name)} onChange={() => toggle(s.name)} className="mt-0.5 size-4 accent-tone-blue" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-medium">
                    {s.name}
                    {s.existing_id && <span className="text-[10px] text-text-subtle">already added</span>}
                  </span>
                  <span className="block text-xs text-text-muted"><Sparkles className="mr-1 inline size-3" />{s.reason}{s.dishes?.length ? `: ${s.dishes.slice(0, 4).join(', ')}${s.dishes.length > 4 ? '…' : ''}` : ''}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
