'use client';

import * as React from 'react';
import { cn } from '@/shared/lib/cn';
import { ArrowDown, ArrowLeft, ArrowUp, FolderPlus, LayoutList, Pencil, Plus, Trash2 } from 'lucide-react';
import { usePanelAuth } from '../../api/client';
import { useCreateCategory, useDeleteCategory, useFullMenu, useUpdateCategory } from '../../api/hooks';
import {
  Badge,
  Button,
  ButtonLink,
  Card,
  ChipToggle,
  Drawer,
  EmptyState,
  IconButton,
  PageHeader,
  Skeleton,
  Table,
  TBody,
  TD,
  TH,
  THead,
  TR,
  TextField,
  Toggle,
} from '../../components/ui';
import { PhotoField, PhotoThumb, SLOT_PRESETS, menuCategories, slotLabel, slotOpenNow } from './menuShared';

/**
 * Menu categories: the sections of the menu, each with an optional photo and an on/off switch. Switching a
 * category off hides all its dishes from diners. Changes go live at once; nothing waits for approval.
 */
export function MenuCategoriesView() {
  const { data: menu, isLoading, isError, refetch } = useFullMenu();
  const isOwner = usePanelAuth((s) => s.session?.role) !== 'staff';
  const update = useUpdateCategory();
  const remove = useDeleteCategory();
  const create = useCreateCategory();
  const [editing, setEditing] = React.useState(null); // null | 'new' | category

  const items = menu?.items ?? [];
  const categories = React.useMemo(() => menuCategories(menu), [menu]);
  const countFor = (name) => items.filter((i) => i.category === name).length;

  const move = (index, dir) => {
    const a = categories[index];
    const b = categories[index + dir];
    if (!a || !b || a.derived || b.derived) return;
    update.mutate({ id: a.id, patch: { sort_order: index + dir } });
    update.mutate({ id: b.id, patch: { sort_order: index } });
  };

  return (
    <div>
      <ButtonLink to="/restaurant/menu" variant="ghost" size="sm" className="-ml-2.5 mb-2">
        <ArrowLeft />
        Menu
      </ButtonLink>
      <PageHeader
        title="Menu categories"
        description="The sections of your menu, in the order diners see them. Turn a category off to hide all its dishes without deleting anything."
        meta={!isLoading && <Badge>{categories.length}</Badge>}
        actions={
          isOwner && (
            <Button variant="primary" onClick={() => setEditing('new')}>
              <Plus />
              Add category
            </Button>
          )
        }
      />

      {isLoading ? (
        <Card className="space-y-2 p-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <Skeleton key={i} className="h-12" />
          ))}
        </Card>
      ) : isError ? (
        <EmptyState
          title="Could not load categories"
          description="Check the connection and try again."
          action={<Button onClick={() => refetch()}>Try again</Button>}
        />
      ) : categories.length === 0 ? (
        <EmptyState
          icon={<LayoutList />}
          title="No categories yet"
          description="Start with sections such as Starters, Main course or Drinks."
          action={
            isOwner && (
              <Button variant="primary" onClick={() => setEditing('new')}>
                <Plus />
                Add category
              </Button>
            )
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <Table>
            <THead>
              <tr>
                <TH>Category</TH>
                <TH align="right">Dishes</TH>
                <TH>Visible to diners</TH>
                {isOwner && <TH align="right">Actions</TH>}
              </tr>
            </THead>
            <TBody>
              {categories.map((c, index) => {
                const isOn = c.is_active !== false;
                const count = countFor(c.name);
                return (
                  <TR key={c.id}>
                    <TD>
                      <div className="flex items-center gap-3">
                        <PhotoThumb url={c.image_url} className="size-10" />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-text">{c.name}</p>
                          {c.derived ? (
                            <p className="text-xs text-text-muted">Used by dishes but not saved as a category</p>
                          ) : !isOn ? (
                            <p className="text-xs text-text-muted">Its dishes are hidden from diners</p>
                          ) : c.time_slot ? (
                            <p className={cn('text-xs', slotOpenNow(c.time_slot) ? 'text-text-muted' : 'text-tone-amber-fg')}>
                              Served {slotLabel(c.time_slot)}
                              {slotOpenNow(c.time_slot) ? '' : ' · hidden right now'}
                            </p>
                          ) : null}
                        </div>
                      </div>
                    </TD>
                    <TD align="right">{count}</TD>
                    <TD>
                      {c.derived ? (
                        isOwner ? (
                          <Button size="sm" onClick={() => create.mutate({ name: c.name, sort_order: categories.length })} loading={create.isPending}>
                            <FolderPlus />
                            Save as category
                          </Button>
                        ) : (
                          <Badge>Not saved</Badge>
                        )
                      ) : (
                        <div className="flex items-center gap-2">
                          <Toggle
                            label={`${c.name} visible to diners`}
                            checked={isOn}
                            disabled={!isOwner}
                            onChange={(v) => update.mutate({ id: c.id, patch: { is_active: v } })}
                          />
                          <span className="text-[13px] text-text-muted">{isOn ? 'On' : 'Off'}</span>
                        </div>
                      )}
                    </TD>
                    {isOwner && (
                      <TD align="right">
                        {!c.derived && (
                          <div className="flex items-center justify-end gap-0.5">
                            <IconButton label="Move up" size="icon-sm" onClick={() => move(index, -1)} disabled={index === 0 || categories[index - 1]?.derived}>
                              <ArrowUp />
                            </IconButton>
                            <IconButton
                              label="Move down"
                              size="icon-sm"
                              onClick={() => move(index, 1)}
                              disabled={index === categories.length - 1 || categories[index + 1]?.derived}
                            >
                              <ArrowDown />
                            </IconButton>
                            <IconButton label={`Edit ${c.name}`} size="icon-sm" onClick={() => setEditing(c)}>
                              <Pencil />
                            </IconButton>
                            <IconButton
                              label={`Delete ${c.name}`}
                              size="icon-sm"
                              variant="danger-ghost"
                              onClick={() =>
                                window.confirm(`Delete "${c.name}"? Its ${count} dish${count === 1 ? '' : 'es'} stay on the menu under the same name.`) &&
                                remove.mutate(c.id)
                              }
                            >
                              <Trash2 />
                            </IconButton>
                          </div>
                        )}
                      </TD>
                    )}
                  </TR>
                );
              })}
            </TBody>
          </Table>
        </Card>
      )}

      {editing && <CategoryDrawer category={editing === 'new' ? null : editing} categories={categories} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** Create or edit a category: name, photo and visibility. */
export function CategoryDrawer({ category, categories, onClose }) {
  const create = useCreateCategory();
  const update = useUpdateCategory();
  const [name, setName] = React.useState(category?.name ?? '');
  const [imageUrl, setImageUrl] = React.useState(category?.image_url ?? '');
  const [isActive, setIsActive] = React.useState(category ? category.is_active !== false : true);
  const [timed, setTimed] = React.useState(Boolean(category?.time_slot));
  const [start, setStart] = React.useState(category?.time_slot?.start ?? '07:00');
  const [end, setEnd] = React.useState(category?.time_slot?.end ?? '11:30');
  const slotError = timed && (!start || !end) ? 'Set both times.' : timed && start === end ? "Start and end can't be the same." : '';

  const clean = name.trim();
  const taken = categories.some((c) => c.id !== category?.id && c.name.toLowerCase() === clean.toLowerCase());

  const submit = (e) => {
    e.preventDefault();
    if (!clean || taken || slotError) return;
    const body = { name: clean, image_url: imageUrl || null, is_active: isActive, time_slot: timed ? { start, end } : null };
    if (category) update.mutate({ id: category.id, patch: body }, { onSuccess: onClose });
    else create.mutate({ ...body, sort_order: categories.length }, { onSuccess: onClose });
  };

  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      title={category ? `Edit ${category.name}` : 'Add category'}
      description="Changes show on your menu immediately."
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" form="category-form" variant="primary" disabled={!clean || taken || Boolean(slotError)} loading={create.isPending || update.isPending}>
            {category ? 'Save changes' : 'Add category'}
          </Button>
        </>
      }
    >
      <form id="category-form" onSubmit={submit} className="space-y-5">
        <TextField
          label="Category name"
          required
          autoFocus
          maxLength={80}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Starters"
          error={taken ? 'A category with this name already exists' : undefined}
          hint={category ? 'Dishes in this category move with it.' : undefined}
        />
        <div>
          <p className="mb-1.5 text-[13px] font-medium text-text">
            Photo <span className="font-normal text-text-subtle">Optional</span>
          </p>
          <PhotoField value={imageUrl} onChange={setImageUrl} previewClassName="aspect-[16/9] w-full" hint="Shown on the category button diners tap. JPG, PNG or WebP, up to 5 MB." />
        </div>
        <div className="flex items-center justify-between gap-4 rounded-lg border border-border px-3 py-2.5">
          <div>
            <p className="text-[13px] font-medium text-text">Visible to diners</p>
            <p className="mt-0.5 text-xs text-text-muted">When off, every dish in this category is hidden.</p>
          </div>
          <Toggle label="Visible to diners" checked={isActive} onChange={setIsActive} />
        </div>
        <div className="rounded-lg border border-border px-3 py-2.5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-[13px] font-medium text-text">Serve only at certain times</p>
              <p className="mt-0.5 text-xs text-text-muted">Outside these times its dishes disappear from the diner menu and cannot be ordered (Indian time).</p>
            </div>
            <Toggle label="Serve only at certain times" checked={timed} onChange={setTimed} />
          </div>
          {timed && (
            <div className="mt-3 space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {SLOT_PRESETS.map((p) => (
                  <ChipToggle key={p.label} active={start === p.start && end === p.end} onClick={() => { setStart(p.start); setEnd(p.end); }}>
                    {p.label}
                  </ChipToggle>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <TextField label="From" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
                <TextField label="Until" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
              </div>
              {slotError ? (
                <p className="text-xs text-tone-red-fg">{slotError}</p>
              ) : (
                <p className="text-xs text-text-muted">
                  Served {slotLabel({ start, end })}
                  {end < start ? ' (past midnight)' : ''} · {slotOpenNow({ start, end }) ? 'available right now' : 'not available right now'}
                </p>
              )}
            </div>
          )}
        </div>
      </form>
    </Drawer>
  );
}

export default MenuCategoriesView;
