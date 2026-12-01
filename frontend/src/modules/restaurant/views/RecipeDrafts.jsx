'use client';

import * as React from 'react';
import { Sparkles, Trash2 } from 'lucide-react';
import { panelFetch, errorMessage } from '../api/client';
import { useInventoryWrite } from '../api/hooks';
import { Badge, Button, Drawer, Input, Skeleton } from '../components/ui';

/**
 * AI recipe drafts (M5c): pick dishes (those without a recipe first), the AI drafts one portion of each, the owner
 * fixes quantities, drops lines or adds an untracked ingredient as key, then saves them all at once. Nothing is
 * saved before "Save". 25 dishes per round, so a 60-dish menu is three rounds.
 */
const UNITS = { g: ['g', 'kg'], ml: ['ml', 'l'], pcs: ['pcs', 'dozen'] };

export function RecipeDrafts({ dishes, withRecipe, onClose }) {
  const missing = dishes.filter((d) => !withRecipe.has(d.id));
  const [picked, setPicked] = React.useState(() => new Set(missing.slice(0, 25).map((d) => d.id)));
  const [drafts, setDrafts] = React.useState(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState('');
  const save = useInventoryWrite((r) => `${r.saved} recipe${r.saved === 1 ? '' : 's'} saved`);

  const run = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await panelFetch('/v1/inventory/recipes/ai-draft', { method: 'POST', body: { dish_ids: [...picked] }, noMock: true });
      setDrafts(res.drafts.map((d) => ({ ...d, include: d.lines.length > 0 && !d.has_recipe })));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const update = (i, fn) => setDrafts((all) => all.map((d, j) => (j === i ? fn(d) : d)));
  const chosen = (drafts ?? []).filter((d) => d.include && d.lines.length);
  const submit = () => save.mutate({
    path: '/recipes/bulk',
    body: { recipes: chosen.map((d) => ({ dish_id: d.dish_id, lines: d.lines.map((l) => (l.ingredient_id
      ? { ingredient_id: l.ingredient_id, quantity: l.quantity, unit: l.unit }
      : { name: l.name, base: l.base, quantity: l.quantity, unit: l.unit })) })) },
  }, { onSuccess: (r) => (r.failed?.length ? setError(`${r.failed.length} could not be saved: ${r.failed[0].error}`) : onClose()) });

  return (
    <Drawer open wide onOpenChange={(o) => !o && onClose()} title="Draft recipes with AI · AI से रेसिपी"
      description={drafts ? 'Check each one: fix a quantity, remove a line, or untick a dish. Nothing is saved until you press Save.' : 'Pick up to 25 dishes. The AI suggests what one portion uses; you review it.'}
      footer={drafts ? (
        <><Button onClick={() => setDrafts(null)}>Back</Button><Button variant="primary" loading={save.isPending} disabled={!chosen.length} onClick={submit}>Save {chosen.length} recipe{chosen.length === 1 ? '' : 's'}</Button></>
      ) : (
        <><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!picked.size} onClick={run}><Sparkles /> Draft {picked.size}</Button></>
      )}>
      {error && <p className="mb-3 text-[13px] text-tone-red-fg">{error}</p>}
      {!drafts ? (
        <div>
          <p className="mb-2 text-xs text-text-muted">{missing.length} of {dishes.length} dishes have no recipe yet.</p>
          <ul className="divide-y divide-border rounded-lg border border-border">
            {dishes.map((d) => (
              <li key={d.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[13px]">
                  <input type="checkbox" checked={picked.has(d.id)} className="size-4 accent-tone-blue"
                    disabled={!picked.has(d.id) && picked.size >= 25}
                    onChange={() => setPicked((p) => { const n = new Set(p); if (n.has(d.id)) n.delete(d.id); else n.add(d.id); return n; })} />
                  <span className="flex-1">{d.name}</span>
                  {withRecipe.has(d.id) && <Badge tone="gray">has recipe</Badge>}
                </label>
              </li>
            ))}
          </ul>
        </div>
      ) : busy ? <Skeleton className="h-64" /> : (
        <div className="space-y-3">
          {drafts.map((d, i) => (
            <div key={d.dish_id} className="rounded-lg border border-border">
              <label className="flex items-center gap-2 border-b border-border px-3 py-2 text-[13px] font-semibold">
                <input type="checkbox" checked={d.include} disabled={!d.lines.length} onChange={(e) => update(i, (x) => ({ ...x, include: e.target.checked }))} className="size-4 accent-tone-blue" />
                <span className="flex-1">{d.dish_name}</span>
                {d.has_recipe && <Badge tone="amber">replaces the current recipe</Badge>}
                {!d.lines.length && <span className="text-xs font-normal text-text-muted">nothing tracked in it</span>}
              </label>
              <ul className="space-y-1.5 px-3 py-2">
                {d.lines.map((l, k) => (
                  <li key={`${l.name}-${k}`} className="flex items-center gap-2 text-[13px]">
                    <span className="flex-1">{l.name}{l.new && <Badge tone="blue" className="ml-1.5">new</Badge>}</span>
                    <Input value={l.quantity} inputMode="decimal" className="h-8 w-20" aria-label={`${l.name} quantity`}
                      onChange={(e) => update(i, (x) => ({ ...x, lines: x.lines.map((y, m) => (m === k ? { ...y, quantity: e.target.value } : y)) }))} />
                    <select value={l.unit} className="h-8 rounded-md border border-border bg-surface px-1 text-[13px]" aria-label={`${l.name} unit`}
                      onChange={(e) => update(i, (x) => ({ ...x, lines: x.lines.map((y, m) => (m === k ? { ...y, unit: e.target.value } : y)) }))}>
                      {(UNITS[l.base] || [l.unit]).map((u) => <option key={u} value={u}>{u}</option>)}
                    </select>
                    <button type="button" aria-label={`Remove ${l.name}`} className="text-text-subtle hover:text-tone-red-fg"
                      onClick={() => update(i, (x) => ({ ...x, lines: x.lines.filter((_, m) => m !== k) }))}><Trash2 className="size-4" /></button>
                  </li>
                ))}
                {d.not_tracked?.length > 0 && (
                  <li className="pt-1 text-xs text-text-muted">
                    Not tracked:{' '}
                    {d.not_tracked.map((l, k) => (
                      <button key={`${l.name}-${k}`} type="button" className="mr-1.5 underline decoration-dotted hover:text-text"
                        onClick={() => update(i, (x) => ({ ...x, include: true, lines: [...x.lines, { ...l, ingredient_id: l.ingredient_id, new: !l.ingredient_id }],
                          not_tracked: x.not_tracked.filter((_, m) => m !== k) }))}>
                        + {l.name} ({l.quantity} {l.unit})
                      </button>
                    ))}
                  </li>
                )}
              </ul>
            </div>
          ))}
        </div>
      )}
    </Drawer>
  );
}
