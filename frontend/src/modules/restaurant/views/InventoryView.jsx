'use client';

import * as React from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, ArrowDownToLine, Boxes, ClipboardCheck, Plus, Sparkles, Trash2 } from 'lucide-react';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { panelFetch, usePanelAuth } from '../api/client';
import {
  useFullMenu,
  useIngredients,
  useInventoryReport,
  useInventorySettings,
  useInventoryWrite,
  useRecipes,
  useStockMovements,
} from '../api/hooks';
import {
  Badge,
  Button,
  Callout,
  Card,
  CardHeader,
  Drawer,
  EmptyState,
  PageHeader,
  Segmented,
  Select,
  Skeleton,
  StatTile,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  Toggle,
} from '../components/ui';
import { PurchasingReports, Purchases, Vendors } from './PurchasingPanels';
import { KeyIngredientsDrawer, LevelPicker, SetupProgress } from './InventorySetup';
import { RecipeDrafts } from './RecipeDrafts';
import { InventoryToday } from './InventoryToday';

/**
 * Advanced inventory (M5): raw materials and semi-finished preps, recipes per dish / size / add-on, stock in,
 * wastage and counts, the stock ledger, and food cost. Simple mode (portions per dish) stays on the Stock page.
 */

const UNITS = { g: ['g', 'kg'], ml: ['ml', 'l'], pcs: ['pcs', 'dozen'] };
const BASE_LABEL = { g: 'weight (g / kg)', ml: 'volume (ml / L)', pcs: 'count (pieces)' };
const KIND_LABEL = { sale: 'Sold', sale_reversal: 'Given back', purchase: 'Bought', wastage: 'Wasted', count: 'Count fix', adjustment: 'Adjusted',
  batch_in: 'Made (batch)', batch_out: 'Used in a batch' };
// Every inventory page, in the sidebar's order: title (with Hindi) and what it is for.
const TABS = [
  { value: 'today', label: 'Today · आज', desc: "The 5-minute routine: count the key items, see what to buy, check margins." },
  { value: 'stock', label: 'Current stock · मौजूदा स्टॉक', desc: 'What you have right now, what it is worth, and what is running low.' },
  { value: 'wastage', label: 'Wastage · बर्बादी', desc: 'Everything thrown away, why, and what it cost.' },
  { value: 'ingredients', label: 'Raw materials · सामग्री', desc: 'Raw materials and preps (gravy, dough…): units, levels, stock in, waste and counts.' },
  { value: 'recipes', label: 'Recipes · रेसिपी', desc: 'What one portion of each dish, size and add-on uses. Orders take it from stock by themselves.' },
  { value: 'purchases', label: 'Purchases · खरीद', desc: 'Purchase orders, goods received and supplier bills (scan a bill photo).' },
  { value: 'vendors', label: 'Vendors · सप्लायर', desc: 'Your suppliers, what you owe each one, and payments.' },
  { value: 'reports', label: 'Stock reports · रिपोर्ट', desc: 'Food cost, consumption, low stock, variance, dead stock, purchases by vendor.' },
  { value: 'ledger', label: 'Stock ledger · खाता', desc: 'Every stock movement, newest first. Nothing is edited: corrections are new lines.' },
];
const pct = (bp) => (bp == null ? '—' : `${(bp / 100).toFixed(1)}%`);
// avg_cost_mp is millipaise per base unit: show it per kg / L / piece.
const unitCost = (ing) => {
  const per = ing.base === 'pcs' ? 1 : 1000;
  return ing.avg_cost_mp ? `${formatCurrency(Math.round((ing.avg_cost_mp * per) / 1000))} / ${ing.base === 'g' ? 'kg' : ing.base === 'ml' ? 'L' : 'pc'}` : '—';
};
const newRef = () => (globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`);

export function InventoryView() {
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const settings = useInventorySettings();
  const write = useInventoryWrite();
  // The tab is in the address (/restaurant/inventory/<tab>), so the sidebar can open each part directly.
  const { tab: urlTab } = useParams();
  const navigate = useNavigate();
  const tab = TABS.some((t) => t.value === urlTab) ? urlTab : 'today';
  const setTab = React.useCallback((t) => navigate(`/restaurant/inventory/${t}`), [navigate]);
  const mode = settings.data?.mode;
  const advanced = mode === 'smart' || mode === 'advanced'; // ingredients are tracked
  const blocked = settings.isError;
  const [picking, setPicking] = React.useState(false);
  const [changing, setChanging] = React.useState(false);

  if (settings.isLoading) return <Skeleton className="h-64 rounded-card" />;
  if (blocked) {
    return (
      <div>
        <PageHeader title="Inventory" description="Raw materials, recipes and food cost." />
        <EmptyState icon={<Boxes />} title="Advanced inventory is not on your plan" description="Upgrade to track raw materials and recipes. Portions per dish stay on the Stock page." />
      </div>
    );
  }
  const page = TABS.find((t) => t.value === tab) || TABS[0];
  if (!advanced) {
    // Inventory is off (portions only): one clear start screen, whichever inventory page was opened.
    return (
      <div>
        <PageHeader title="Set up inventory · इन्वेंटरी शुरू करें"
          description="Right now you only count plates per dish (Portions). Pick Smart Simple to track your costly ingredients, or Full for every raw material, vendors and purchase orders." />
        {isOwner ? (
          <>
            <LevelPicker current={mode} onPicked={(m) => { if (m === 'smart') setPicking(true); }} />
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              {[['1', 'Pick a level', 'Smart Simple suits most restaurants.'], ['2', 'Key ingredients + AI recipes', 'Suggested from your menu; you review.'],
                ['3', "Count today's stock", 'Then orders take stock by themselves.']].map(([n, t, d]) => (
                <div key={n} className="rounded-card border border-border bg-surface p-4">
                  <p className="text-[13px] font-semibold"><span className="mr-2 inline-flex size-5 items-center justify-center rounded-full bg-accent text-[11px] text-accent-fg">{n}</span>{t}</p>
                  <p className="mt-1 text-xs text-text-muted">{d}</p>
                </div>
              ))}
            </div>
          </>
        ) : (
          <Callout tone="blue" title="Portions only">This restaurant counts portions per dish on the Portions page. Ask the owner to set up inventory.</Callout>
        )}
        {picking && <KeyIngredientsDrawer onClose={() => setPicking(false)} />}
      </div>
    );
  }
  return (
    <div>
      <PageHeader
        title={page.label}
        description={page.desc}
        actions={isOwner && advanced && (
          <>
            {mode === 'smart' && <Button onClick={() => setPicking(true)}>Key ingredients</Button>}
            <Button onClick={() => setChanging((c) => !c)}>{changing ? 'Close' : 'Change level'}</Button>
          </>
        )}
      />
      {isOwner && changing && (
        <div className="mb-4">
          <LevelPicker current={mode} onPicked={(m) => { setChanging(false); if (m === 'smart') setPicking(true); }} />
        </div>
      )}
      {(
        <>
          {isOwner && tab === 'today' && <SetupProgress onPickKey={() => setPicking(true)} onGo={setTab} />}
          {tab === 'today' && <InventoryToday />}
          {tab === 'stock' && <CurrentStock />}
          {tab === 'wastage' && <WastageLog />}
          {tab === 'ingredients' && <Ingredients />}
          {tab === 'recipes' && <Recipes />}
          {tab === 'purchases' && <Purchases />}
          {tab === 'vendors' && <Vendors />}
          {tab === 'ledger' && <Ledger />}
          {tab === 'reports' && <Reports />}
        </>
      )}
      {picking && <KeyIngredientsDrawer onClose={() => setPicking(false)} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ ingredients

function Ingredients() {
  const { data, isLoading } = useIngredients();
  const settings = useInventorySettings();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const write = useInventoryWrite();
  const autoOn = Boolean(settings.data?.auto_sold_out);
  const [adding, setAdding] = React.useState(false);
  const [acting, setActing] = React.useState(null); // {ingredient, action: purchase|wastage|count}
  const rows = data ?? [];
  return (
    <Card>
      <CardHeader
        title="Ingredients"
        description="Raw materials and preps (gravy, dough…). Stock goes down by itself as orders come in."
        actions={<Button variant="primary" onClick={() => setAdding(true)}><Plus /> Add ingredient</Button>}
      />
      {isOwner && (
        <div className="flex items-start justify-between gap-3 border-b border-border px-5 py-3">
          <span className="text-[13px]">
            <span className="font-medium">Auto sold-out · अपने-आप सोल्ड आउट</span>
            <span className="block text-xs text-text-muted">
              When a watched ingredient can't cover one more portion, its dishes go sold out on the QR menu, counter and AI waiter, and come back when
              you add stock. Two guests ordering the last portion: one gets it, the other is told it just sold out.
            </span>
          </span>
          <Toggle checked={autoOn} onChange={(v) => write.mutate({ path: '/auto-sold-out', method: 'PUT', body: { enabled: v } })} label="Auto sold-out" />
        </div>
      )}
      {isLoading ? <Skeleton className="m-5 h-40" /> : rows.length === 0 ? (
        <EmptyState icon={<Boxes />} title="No ingredients yet" description="Add milk, flour, paneer… then give your dishes recipes." />
      ) : (
        <Table>
          <THead><TR><TH>Ingredient</TH><TH>In stock</TH><TH>Average cost</TH><TH /></TR></THead>
          <TBody>
            {rows.map((ing) => (
              <TR key={ing.id}>
                <TD>
                  <span className="font-semibold text-text">{ing.name}</span>{ing.key && <Badge tone="green" className="ml-1.5">Key</Badge>}
                  {ing.kind === 'prep' && <Badge className="ml-2">Prep</Badge>}
                  {ing.category && <span className="block text-xs text-text-muted">{ing.category}</span>}
                  {isOwner && autoOn && (
                    <label className="mt-1 flex items-center gap-1.5 text-xs text-text-muted">
                      <input type="checkbox" checked={ing.guard} className="size-3.5 accent-tone-blue"
                        onChange={(e) => write.mutate({ path: `/ingredients/${ing.id}`, method: 'PATCH', body: { guard: e.target.checked } })} />
                      Watch for sold-out{ing.held_milli > 0 ? ` · ${ing.held_milli / 1000} ${ing.base} held by open orders` : ''}
                    </label>
                  )}
                </TD>
                <TD className="tabular-nums">
                  {ing.on_hand_text}
                  {ing.low && <Badge tone="red" className="ml-2"><AlertTriangle className="size-3" /> Low</Badge>}
                </TD>
                <TD className="tabular-nums text-text-muted">{unitCost(ing)}</TD>
                <TD className="whitespace-nowrap text-right">
                  {ing.kind === 'raw' && <Button size="sm" onClick={() => setActing({ ingredient: ing, action: 'purchase' })}><ArrowDownToLine /> Stock in · आया</Button>}
                  {ing.kind === 'prep' && <Button size="sm" variant="primary" onClick={() => setActing({ ingredient: ing, action: 'batch' })}>Made · बनाया</Button>}
                  <Button size="sm" className="ml-1" onClick={() => setActing({ ingredient: ing, action: 'wastage' })}><Trash2 /> Waste · बर्बाद</Button>
                  <Button size="sm" className="ml-1" onClick={() => setActing({ ingredient: ing, action: 'count' })}><ClipboardCheck /> Count · गिनती</Button>
                </TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <AddIngredient open={adding} onClose={() => setAdding(false)} />
      <StockAction acting={acting} onClose={() => setActing(null)} />
    </Card>
  );
}

function AddIngredient({ open, onClose }) {
  const write = useInventoryWrite('Ingredient added');
  const [form, setForm] = React.useState({ name: '', kind: 'raw', base: 'g', category: '', min_level: '', par_level: '', level_unit: 'kg' });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const save = () => write.mutate({ path: '/ingredients', body: { ...form, min_level: form.min_level || undefined, par_level: form.par_level || undefined } }, {
    onSuccess: () => { setForm((f) => ({ ...f, name: '', category: '', min_level: '', par_level: '' })); onClose(); },
  });
  return (
    <Drawer open={open} onOpenChange={(o) => !o && onClose()} title="Add ingredient" footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={write.isPending} disabled={!form.name.trim()} onClick={save}>Add</Button></>}>
      <div className="grid gap-4">
        <TextField label="Name" value={form.name} onChange={(e) => set({ name: e.target.value })} placeholder="e.g. Milk, Paneer, Tomato gravy" />
        <Select label="Type" value={form.kind} onChange={(e) => set({ kind: e.target.value })}>
          <option value="raw">Raw material (bought)</option>
          <option value="prep">Prep (made in the kitchen from other ingredients)</option>
        </Select>
        <Select label="Measured by" value={form.base} onChange={(e) => set({ base: e.target.value, level_unit: UNITS[e.target.value][1] })}>
          {Object.entries(BASE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </Select>
        <TextField label="Category" optional value={form.category} onChange={(e) => set({ category: e.target.value })} placeholder="Dairy, Vegetables…" />
        <div className="grid grid-cols-3 gap-2">
          <TextField label="Alert below" optional value={form.min_level} onChange={(e) => set({ min_level: e.target.value })} placeholder="2" />
          <TextField label="Refill to" optional value={form.par_level} onChange={(e) => set({ par_level: e.target.value })} placeholder="10" />
          <Select label="Unit" value={form.level_unit} onChange={(e) => set({ level_unit: e.target.value })}>
            {UNITS[form.base].map((u) => <option key={u} value={u}>{u}</option>)}
          </Select>
        </div>
      </div>
    </Drawer>
  );
}

const WASTE_REASONS = [['Burnt', 'जला'], ['Expired', 'एक्सपायर'], ['Spilled', 'गिरा'], ['Staff meal', 'स्टाफ खाना'], ['Guest returned', 'वापस आया']];

const ACTION_COPY = {
  purchase: { title: 'Stock in · माल आया', button: 'Add to stock', hint: 'What you bought and what it cost: the average cost updates on its own.' },
  wastage: { title: 'Record wastage · बर्बादी', button: 'Record', hint: 'Spoiled, spilt, expired: taken out of stock with the reason.' },
  count: { title: 'Count stock · गिनती', button: 'Save count', hint: 'What is physically there now. The difference is recorded as a count fix.' },
  batch: { title: 'Made a batch · बैच बनाया', button: 'Save batch', hint: 'How much you just made. What it used comes out of stock; this goes in at what it cost.' },
};

function StockAction({ acting, onClose }) {
  const write = useInventoryWrite();
  const ing = acting?.ingredient;
  const copy = ACTION_COPY[acting?.action] || ACTION_COPY.count;
  const [form, setForm] = React.useState({ quantity: '', unit: '', rupees: '', reason: '' });
  const [ref, setRef] = React.useState(newRef);
  const [result, setResult] = React.useState(null);
  React.useEffect(() => {
    if (ing) {
      setForm({ quantity: '', unit: UNITS[ing.base][1], rupees: '', reason: '' });
      setRef(newRef());
      setResult(null);
    }
  }, [ing, acting?.action]);
  if (!ing) return null;
  const body = { quantity: form.quantity, unit: form.unit, client_ref: ref };
  if (acting.action === 'purchase') body.total_paise = Math.round(Number(form.rupees || 0) * 100);
  if (acting.action === 'wastage') body.reason = form.reason;
  const save = () => write.mutate({ path: `/ingredients/${ing.id}/${acting.action}`, body }, {
    onSuccess: (res) => (acting.action === 'count' || acting.action === 'batch' ? setResult(res) : onClose()),
  });
  return (
    <Drawer open={Boolean(ing)} onOpenChange={(o) => !o && onClose()} title={`${copy.title}: ${ing.name}`} description={copy.hint}
      footer={<><Button onClick={onClose}>{result ? 'Done' : 'Cancel'}</Button>{!result && <Button variant="primary" loading={write.isPending} disabled={!form.quantity} onClick={save}>{copy.button}</Button>}</>}>
      <div className="grid gap-4">
        <p className="text-sm text-text-muted">In stock now: <span className="font-semibold text-text">{ing.on_hand_text}</span></p>
        <div className="grid grid-cols-[1fr_120px] gap-2">
          <TextField label="Quantity" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} inputMode="decimal" placeholder="e.g. 2.5" />
          <Select label="Unit" value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}>
            {UNITS[ing.base].map((u) => <option key={u} value={u}>{u}</option>)}
            {ing.pack_milli && <option value="pack">pack</option>}
          </Select>
        </div>
        {acting.action === 'purchase' && <TextField label="Total paid (₹)" value={form.rupees} onChange={(e) => setForm({ ...form, rupees: e.target.value })} inputMode="decimal" placeholder="e.g. 600" />}
        {acting.action === 'wastage' && (
          <div>
            <div className="mb-2 flex flex-wrap gap-1.5">
              {WASTE_REASONS.map(([label, hindi]) => (
                <button key={label} type="button" onClick={() => setForm({ ...form, reason: label })}
                  className={`rounded-full border px-3 py-1 text-xs ${form.reason === label ? 'border-accent bg-accent text-accent-fg' : 'border-border'}`}>
                  {label} · {hindi}
                </button>
              ))}
            </div>
            <TextField label="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Or type your own" />
          </div>
        )}
        {result && acting.action === 'batch' && (
          <Callout tone={result.short?.length ? 'amber' : 'green'} title={`Made: ${result.prep.on_hand_text} in stock now`}>
            Used {result.used.map((u) => `${u.text} ${u.name}`).join(', ')} · cost {formatCurrency(result.cost_paise)}.
            {result.short?.length > 0 && ` Stock went below zero for ${result.short.join(', ')}: count them or add the purchase.`}
          </Callout>
        )}
        {result && acting.action === 'count' && (
          <Callout tone={result.variance_milli === 0 ? 'green' : 'amber'} title="Count saved">
            Difference: {result.variance_text} ({formatCurrency(result.variance_paise)}). Stock is now {result.ingredient.on_hand_text}.
          </Callout>
        )}
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------------------------------------ recipes

function Recipes() {
  const { data: menu } = useFullMenu();
  const { data: ingredients } = useIngredients();
  const { data: recipes } = useRecipes();
  const { data: costs } = useInventoryReport('dish-costs', undefined);
  const [editing, setEditing] = React.useState(null); // {target, title, prep}
  const [drafting, setDrafting] = React.useState(false);
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const byTarget = new Map((recipes ?? []).map((r) => [r.target, r]));
  const costOf = new Map((costs ?? []).map((c) => [`${c.item_id}:${c.variant_id || ''}`, c]));
  const targets = [];
  (ingredients ?? []).filter((i) => i.kind === 'prep').forEach((p) => targets.push({ target: `prep:${p.id}`, title: p.name, sub: 'Prep', prep: p }));
  (menu?.items ?? []).filter((i) => (i.status ?? 'published') !== 'archived').forEach((item) => {
    targets.push({ target: `item:${item.id}`, title: item.name, sub: item.category, cost: costOf.get(`${item.id}:`) });
    (item.variants ?? []).forEach((v) => targets.push({ target: `variant:${item.id}:${v.id}`, title: `${item.name} (${v.name})`, sub: 'Size', cost: costOf.get(`${item.id}:${v.id}`) }));
    (item.add_ons ?? []).forEach((a) => targets.push({ target: `addon:${item.id}:${a.id}`, title: `${item.name} + ${a.name}`, sub: 'Add-on' }));
  });
  return (
    <Card>
      <CardHeader title="Recipes" description="What one portion uses. A size replaces the dish's recipe; an add-on is added on top. Preps are made in batches."
        actions={isOwner && <Button variant="primary" onClick={() => setDrafting(true)}><Sparkles /> Draft with AI</Button>} />
      <Table>
        <THead><TR><TH>Dish / prep</TH><TH>Recipe</TH><TH>Cost</TH><TH>Food cost</TH><TH /></TR></THead>
        <TBody>
          {targets.map((t) => {
            const r = byTarget.get(t.target);
            return (
              <TR key={t.target}>
                <TD><span className="font-semibold text-text">{t.title}</span><span className="block text-xs text-text-muted">{t.sub}</span></TD>
                <TD className="text-xs text-text-muted">{r ? `${r.lines.length} ingredient${r.lines.length === 1 ? '' : 's'}` : 'No recipe'}</TD>
                <TD className="tabular-nums">{t.cost ? formatCurrency(t.cost.cost_paise) : '—'}</TD>
                <TD className="tabular-nums">{t.cost ? pct(t.cost.food_cost_bp) : '—'}</TD>
                <TD className="text-right"><Button size="sm" onClick={() => setEditing(t)}>{r ? 'Edit' : 'Add recipe'}</Button></TD>
              </TR>
            );
          })}
        </TBody>
      </Table>
      <RecipeEditor target={editing} recipe={editing && byTarget.get(editing.target)} ingredients={ingredients ?? []} onClose={() => setEditing(null)} />
      {drafting && (
        <RecipeDrafts
          dishes={(menu?.items ?? []).filter((i) => (i.status ?? 'published') !== 'archived').map((i) => ({ id: i.id, name: i.name }))}
          withRecipe={new Set((recipes ?? []).filter((r) => r.target.startsWith('item:')).map((r) => r.target.slice(5)))}
          onClose={() => setDrafting(false)}
        />
      )}
    </Card>
  );
}

function RecipeEditor({ target, recipe, ingredients, onClose }) {
  const write = useInventoryWrite('Recipe saved');
  const byId = new Map(ingredients.map((i) => [i.id, i]));
  const [lines, setLines] = React.useState([]);
  const [wastage, setWastage] = React.useState('');
  const [yieldQty, setYieldQty] = React.useState('');
  const [batch, setBatch] = React.useState(true);
  React.useEffect(() => {
    if (!target) return;
    setLines((recipe?.lines ?? []).map((l) => ({ ingredient_id: l.ingredient_id, quantity: String(l.qty_milli / 1000), unit: byId.get(l.ingredient_id)?.base || 'g' })));
    setWastage(recipe?.wastage_bp ? String(recipe.wastage_bp / 100) : '');
    setYieldQty(recipe?.yield_milli ? String(recipe.yield_milli / 1000) : '');
    setBatch(recipe ? Boolean(recipe.batch) : true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, recipe]);
  if (!target) return null;
  const choices = ingredients.filter((i) => !i.archived && (!target.prep || i.id !== target.prep.id));
  const setLine = (n, patch) => setLines((ls) => ls.map((l, i) => (i === n ? { ...l, ...patch } : l)));
  const save = () => write.mutate({
    path: `/recipes/${encodeURIComponent(target.target)}`, method: 'PUT',
    body: { lines: lines.filter((l) => l.ingredient_id && l.quantity), wastage_percent: wastage || undefined,
            ...(target.prep ? { yield_quantity: yieldQty, yield_unit: target.prep.base, batch } : {}) },
  }, { onSuccess: onClose });
  return (
    <Drawer open onOpenChange={(o) => !o && onClose()} wide title={`Recipe: ${target.title}`} description={target.prep ? 'One batch of this prep: what goes in and how much it makes.' : 'One portion.'}
      footer={<><Button onClick={onClose}>Cancel</Button><Button variant="primary" loading={write.isPending} onClick={save}>Save recipe</Button></>}>
      <div className="grid gap-3">
        {lines.map((l, n) => {
          const ing = byId.get(l.ingredient_id);
          return (
            <div key={n} className="grid grid-cols-[1fr_90px_90px_auto] items-end gap-2">
              <Select label={n === 0 ? 'Ingredient' : undefined} value={l.ingredient_id} onChange={(e) => setLine(n, { ingredient_id: e.target.value, unit: byId.get(e.target.value)?.base || 'g' })}>
                <option value="">Choose…</option>
                {choices.map((i) => <option key={i.id} value={i.id}>{i.name}{i.kind === 'prep' ? ' (prep)' : ''}</option>)}
              </Select>
              <TextField label={n === 0 ? 'Quantity' : undefined} value={l.quantity} onChange={(e) => setLine(n, { quantity: e.target.value })} inputMode="decimal" />
              <Select label={n === 0 ? 'Unit' : undefined} value={l.unit} onChange={(e) => setLine(n, { unit: e.target.value })}>
                {(UNITS[ing?.base] || ['g']).map((u) => <option key={u} value={u}>{u}</option>)}
              </Select>
              <Button aria-label="Remove line" onClick={() => setLines((ls) => ls.filter((_, i) => i !== n))}><Trash2 /></Button>
            </div>
          );
        })}
        <Button onClick={() => setLines((ls) => [...ls, { ingredient_id: '', quantity: '', unit: 'g' }])}><Plus /> Add ingredient</Button>
        <div className="grid grid-cols-2 gap-2">
          <TextField label="Wastage %" optional value={wastage} onChange={(e) => setWastage(e.target.value)} hint="Extra taken for trimming, spills (e.g. 5)." inputMode="decimal" />
          {target.prep && <TextField label={`One batch makes (${target.prep.base})`} value={yieldQty} onChange={(e) => setYieldQty(e.target.value)} inputMode="decimal" />}
          {target.prep && (
            <label className="flex items-start gap-2 text-[13px]">
              <input type="checkbox" checked={batch} onChange={(e) => setBatch(e.target.checked)} className="mt-0.5 size-4 accent-tone-blue" />
              <span>Made in batches<span className="block text-xs text-text-muted">On: you tap “Made” when you cook it, and orders take it from its own stock. Off: orders take its raw materials directly.</span></span>
            </label>
          )}
        </div>
      </div>
    </Drawer>
  );
}

// ------------------------------------------------------------------------------------------------ ledger & reports

function Ledger() {
  const { data, isLoading } = useStockMovements();
  const rows = data?.items ?? [];
  return (
    <Card>
      <CardHeader title="Stock ledger" description="Every movement, newest first. Nothing is ever edited: corrections are new lines." />
      {isLoading ? <Skeleton className="m-5 h-40" /> : rows.length === 0 ? <EmptyState icon={<Boxes />} title="No movements yet" /> : (
        <Table>
          <THead><TR><TH>When</TH><TH>Ingredient</TH><TH>What</TH><TH>Quantity</TH><TH>By / for</TH></TR></THead>
          <TBody>
            {rows.map((m) => (
              <TR key={m.id}>
                <TD className="whitespace-nowrap text-xs text-text-muted">{new Date(m.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</TD>
                <TD className="font-semibold text-text">{m.name}</TD>
                <TD>{KIND_LABEL[m.kind] || m.kind}</TD>
                <TD className={m.qty_milli < 0 ? 'tabular-nums text-tone-red-fg' : 'tabular-nums text-tone-green-fg'}>{m.qty_milli > 0 ? '+' : ''}{m.qty_text}</TD>
                <TD className="text-xs text-text-muted">{m.ref?.order_no || m.ref?.reason || m.ref?.note || m.by || ''}</TD>
              </TR>
            ))}
          </TBody>
        </Table>
      )}
    </Card>
  );
}

function Reports() {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const weekAgo = new Date(Date.now() - 6 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const { data: todayCost } = useInventoryReport('food-cost', { start: today, end: today });
  const { data: weekCost } = useInventoryReport('food-cost', { start: weekAgo, end: today });
  const { data: low } = useInventoryReport('low-stock', undefined);
  const { data: used } = useInventoryReport('consumption', { start: weekAgo, end: today });
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <StatTile label="Food cost today" value={pct(todayCost?.food_cost_bp)} sub={todayCost ? `${formatCurrency(todayCost.cost_paise)} on ${formatCurrency(todayCost.sales_paise)} sales` : ''} />
        <StatTile label="Food cost, last 7 days" value={pct(weekCost?.food_cost_bp)} sub={weekCost ? `${formatCurrency(weekCost.cost_paise)} on ${formatCurrency(weekCost.sales_paise)} sales` : ''} />
      </div>
      <Card>
        <CardHeader title="Running low" description="Below the alert level, with how much to buy to get back to the refill level." />
        {(low ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">Nothing is running low.</p> : (
          <Table><THead><TR><TH>Ingredient</TH><TH>In stock</TH><TH>Buy</TH></TR></THead><TBody>
            {low.map((r) => <TR key={r.id}><TD className="font-semibold">{r.name}</TD><TD>{r.on_hand_text}</TD><TD>{r.suggest_text}</TD></TR>)}
          </TBody></Table>
        )}
      </Card>
      <Card>
        <CardHeader title="Used in the last 7 days" description="Sold (net of cancellations) and wasted." />
        {(used ?? []).length === 0 ? <p className="px-5 pb-5 text-sm text-text-muted">No usage yet.</p> : (
          <Table><THead><TR><TH>Ingredient</TH><TH>How</TH><TH>Quantity</TH></TR></THead><TBody>
            {used.map((r) => <TR key={`${r.ingredient_id}-${r.kind}`}><TD className="font-semibold">{r.name}</TD><TD>{KIND_LABEL[r.kind] || r.kind}</TD><TD>{r.used_text}</TD></TR>)}
          </TBody></Table>
        )}
      </Card>
      <PurchasingReports />
    </div>
  );
}

export default InventoryView;

// ------------------------------------------------------------------------------------------------ current stock

/** Everything in stock with its value (at average cost), what open orders hold, and what is low or out. */
function CurrentStock() {
  const { data, isLoading } = useIngredients();
  const [acting, setActing] = React.useState(null);
  const rows = (data ?? []).filter((i) => !i.archived);
  const value = (i) => Math.max(0, i.on_hand_milli) * i.avg_cost_mp / 1_000_000;
  const total = rows.reduce((s2, i) => s2 + value(i), 0);
  const out = rows.filter((i) => i.on_hand_milli <= 0).length;
  const low = rows.filter((i) => i.low && i.on_hand_milli > 0).length;
  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <StatTile label="Stock value" value={formatCurrency(total / 100)} />
        <StatTile label="Running low" value={low} tone={low ? 'amber' : undefined} />
        <StatTile label="Out of stock" value={out} tone={out ? 'red' : undefined} />
      </div>
      <Card>
        {isLoading ? <Skeleton className="m-5 h-40" /> : rows.length === 0 ? (
          <EmptyState icon={<Boxes />} title="Nothing in stock yet" description="Add raw materials, then Stock in what you buy or count what you have." />
        ) : (
          <Table>
            <THead><TR><TH>Item</TH><TH>In stock</TH><TH>Held by open orders</TH><TH>Minimum</TH><TH className="text-right">Value</TH><TH /></TR></THead>
            <TBody>
              {[...rows].sort((a, b) => Number(b.low) - Number(a.low) || a.name.localeCompare(b.name)).map((i) => (
                <TR key={i.id}>
                  <TD className="font-semibold">{i.name}{i.kind === 'prep' && <Badge className="ml-2">Prep</Badge>}</TD>
                  <TD className="tabular-nums">
                    {i.on_hand_text}
                    {i.on_hand_milli <= 0 ? <Badge tone="red" className="ml-2">Out</Badge> : i.low && <Badge tone="amber" className="ml-2">Low</Badge>}
                  </TD>
                  <TD className="tabular-nums text-text-muted">{i.held_milli ? `${i.held_milli / 1000} ${i.base}` : '—'}</TD>
                  <TD className="tabular-nums text-text-muted">{i.min_milli != null ? `${i.min_milli / 1000} ${i.base}` : '—'}</TD>
                  <TD className="text-right tabular-nums">{formatCurrency(value(i) / 100)}</TD>
                  <TD className="whitespace-nowrap text-right">
                    {i.kind === 'raw' && <Button size="sm" onClick={() => setActing({ ingredient: i, action: 'purchase' })}>Stock in · आया</Button>}
                    <Button size="sm" className="ml-1" onClick={() => setActing({ ingredient: i, action: 'count' })}>Count · गिनती</Button>
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <StockAction acting={acting} onClose={() => setActing(null)} />
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ wastage

/** Wastage: one tap to record (pick the item, how much, a reason), and the log with what it cost. */
function WastageLog() {
  const { data: ingredients } = useIngredients();
  const log = useQuery({
    queryKey: ['panel', 'inventory', 'movements', 'wastage'],
    queryFn: () => panelFetch('/v1/inventory/movements', { noMock: true, query: { kind: 'wastage', limit: 200 } }),
    retry: false,
  });
  const [pick, setPick] = React.useState('');
  const [acting, setActing] = React.useState(null);
  const rows = log.data?.items ?? [];
  const total = rows.reduce((s2, r) => s2 + (r.value_paise || 0), 0);
  const items = (ingredients ?? []).filter((i) => !i.archived);
  return (
    <div className="grid gap-4">
      <Card>
        <div className="flex flex-wrap items-end gap-2 p-5">
          <Select label="What was thrown away" value={pick} onChange={(e) => setPick(e.target.value)} wrapperClassName="w-64">
            <option value="">Pick an item…</option>
            {items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
          </Select>
          <Button variant="primary" disabled={!pick} onClick={() => setActing({ ingredient: items.find((i) => i.id === pick), action: 'wastage' })}>
            <Trash2 /> Record wastage
          </Button>
        </div>
      </Card>
      <Card>
        <CardHeader title={`Last ${rows.length} entries`} description={`Worth ${formatCurrency(total / 100)} at the cost when thrown away.`} />
        {log.isLoading ? <Skeleton className="m-5 h-40" /> : rows.length === 0 ? (
          <EmptyState icon={<Trash2 />} title="No wastage recorded" description="Burnt, expired, spilled or staff meals: record it so food cost stays true." />
        ) : (
          <Table>
            <THead><TR><TH>When</TH><TH>Item</TH><TH>Quantity</TH><TH>Reason</TH><TH>By</TH><TH className="text-right">Value</TH></TR></THead>
            <TBody>
              {rows.map((m) => (
                <TR key={m.id}>
                  <TD className="whitespace-nowrap text-xs text-text-muted">{new Date(m.at).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}</TD>
                  <TD className="font-medium">{m.name}</TD>
                  <TD className="tabular-nums">{m.qty_text.replace(/^-/, '')}</TD>
                  <TD>{m.ref?.reason || '—'}</TD>
                  <TD className="text-xs text-text-muted">{m.by || ''}</TD>
                  <TD className="text-right tabular-nums">{formatCurrency((m.value_paise || 0) / 100)}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <StockAction acting={acting} onClose={() => { setActing(null); setPick(''); log.refetch(); }} />
    </div>
  );
}
