import React from 'react';
import { Users, Lock, UserPlus, ChevronRight, X, Sparkles } from 'lucide-react';
import { getTableSession } from '../services/userApiService';
import { useUserSession } from '../context/UserSessionContext';
import { useGroupOrder, colorFor, initialsFor } from '../context/GroupOrderContext';

/**
 * Compact, context-aware group ordering strip shown on Home, Menu, and Cart screens:
 *  1. In an active group -> stacked member avatars, live sync indicator, lock status, Manage/Invite tap
 *  2. Another group active on this table -> 1-tap Join discovery banner (zero friction on same-table QR scan)
 *  3. Solo mode -> sleek "Ordering with friends? Start a Group Order" trigger
 */
export function GroupOrderBanner({ compact = false }) {
  const { session } = useUserSession();
  const {
    activeGroup,
    tableGroup,
    isInGroup,
    isHost,
    isLocked,
    participants,
    wsStatus,
    openSheet,
    dismissTableGroup,
  } = useGroupOrder();

  if (session?.isPreview || !getTableSession()) return null;

  // 1. Currently inside an active group order
  if (isInGroup && activeGroup) {
    const readyCount = participants.filter((p) => p.is_ready && !p.is_host).length;
    const nonHostCount = Math.max(0, participants.length - 1);
    const visibleAvatars = participants.slice(0, 4);
    const extraCount = Math.max(0, participants.length - visibleAvatars.length);

    return (
      <button
        type="button"
        onClick={() => openSheet('manage')}
        className="w-full text-left rounded-2xl border border-zinc-200/90 bg-zinc-950 text-white px-3.5 py-2.5 shadow-sm flex items-center justify-between gap-3 active:scale-[0.99] transition-transform cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          {/* Stacked member avatars */}
          <div className="flex -space-x-2 shrink-0">
            {visibleAvatars.map((p) => {
              const c = colorFor(p.color_index);
              return (
                <span
                  key={p.session_id}
                  title={p.name}
                  className={`w-7 h-7 rounded-full ring-2 ring-zinc-950 flex items-center justify-center text-[10px] font-extrabold ${c.bg} ${c.text}`}
                >
                  {initialsFor(p.name)}
                </span>
              );
            })}
            {extraCount > 0 && (
              <span className="w-7 h-7 rounded-full ring-2 ring-zinc-950 bg-zinc-700 text-white flex items-center justify-center text-[10px] font-bold">
                +{extraCount}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  wsStatus === 'connected' ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-extrabold tracking-tight truncate">
                Group Cart · Table {activeGroup.table_number}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-400/20 text-amber-300 px-1.5 py-0.5 text-[9px] font-bold shrink-0">
                  <Lock className="w-2.5 h-2.5" />
                  Locked
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
              {participants.length === 1
                ? `Code ${activeGroup.code} · Invite friends at your table`
                : isHost && nonHostCount > 0
                  ? `${participants.length} people · ${readyCount}/${nonHostCount} ready`
                  : `${participants.length} people · Host: ${activeGroup.host_name}`}
            </p>
          </div>
        </div>

        <span className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-white/15 hover:bg-white/20 px-2.5 py-1.5 text-[11px] font-bold text-white">
          <UserPlus className="w-3.5 h-3.5" />
          <span>{participants.length === 1 ? 'Invite' : 'Manage'}</span>
        </span>
      </button>
    );
  }

  // 2. Auto-discovered active group on this exact table!
  if (tableGroup) {
    return (
      <div
        role="region"
        aria-label="Active group order at your table"
        className="rounded-2xl border border-emerald-200 bg-emerald-50/90 px-3.5 py-3 flex items-center justify-between gap-2.5 shadow-2xs"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-9 h-9 shrink-0 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
            <Users className="w-4 h-4" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-extrabold text-emerald-950 truncate">
              {tableGroup.host_name} started a group order
            </p>
            <p className="text-[11px] font-medium text-emerald-800/80 truncate">
              Table {tableGroup.table_number} · {tableGroup.participant_count}{' '}
              {tableGroup.participant_count === 1 ? 'person' : 'people'}
              {tableGroup.item_count > 0 ? ` · ${tableGroup.item_count} in cart` : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => openSheet('join', tableGroup.code)}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold shadow-xs active:scale-95 transition cursor-pointer"
          >
            Join
          </button>
          <button
            type="button"
            onClick={dismissTableGroup}
            aria-label="Dismiss group order invite"
            className="p-1.5 text-emerald-700/70 hover:text-emerald-950 rounded-lg cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // 3. Solo mode starter prompt
  if (compact) {
    return (
      <button
        type="button"
        onClick={() => openSheet('start')}
        className="w-full rounded-2xl border border-zinc-200/90 bg-zinc-50/90 hover:bg-zinc-100/80 px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition cursor-pointer"
      >
        <span className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 shrink-0 rounded-lg bg-zinc-900 text-white flex items-center justify-center">
            <Users className="w-3.5 h-3.5" />
          </span>
          <span className="text-xs font-bold text-zinc-800 truncate">
            Ordering with friends? Start a Group Order
          </span>
        </span>
        <ChevronRight className="w-4 h-4 text-zinc-400 shrink-0" />
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => openSheet('start')}
      className="w-full text-left rounded-2xl border border-zinc-200/90 bg-gradient-to-r from-zinc-50 to-white hover:border-zinc-300 px-3.5 py-3 flex items-center justify-between gap-3 shadow-2xs active:scale-[0.99] transition cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span className="w-9 h-9 shrink-0 rounded-xl bg-zinc-900 text-white flex items-center justify-center">
          <Users className="w-4 h-4" />
        </span>
        <div className="min-w-0">
          <p className="text-xs font-extrabold text-zinc-900 flex items-center gap-1">
            <span>Group order at Table {session?.tableNumber || ''}</span>
            <Sparkles className="w-3 h-3 text-amber-500 shrink-0" />
          </p>
          <p className="text-[11px] text-zinc-500 truncate mt-0.5">
            Everyone adds from their own phone into one shared cart
          </p>
        </div>
      </div>
      <span className="shrink-0 rounded-xl bg-zinc-900 text-white px-3 py-1.5 text-[11px] font-bold">
        Start
      </span>
    </button>
  );
}

export default GroupOrderBanner;

