import React from 'react';
import { Users, Lock, UserPlus, ChevronRight, X } from 'lucide-react';
import { getTableSession } from '../services/userApiService';
import { useUserSession } from '../context/UserSessionContext';
import { useGroupOrder, colorFor, initialsFor } from '../context/GroupOrderContext';

/**
 * Refined, minimal group ordering strip:
 *  - Active group: clean light card with stacked avatars, live status dot, and Manage/Invite action
 *  - Table discovery: slim emerald bar when a friend at the same table started a group (1-tap Join)
 *  - Solo mode: subtle single-line row on Cart (hidden on Home/Menu when `hideWhenSolo` is set, since
 *    the top-bar frosted Group pill handles starting a group without cluttering the feed)
 */
export function GroupOrderBanner({ hideWhenSolo = false }) {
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

  // 1. Active group — sleek light pill card matching the diner app's white/zinc aesthetic
  if (isInGroup && activeGroup) {
    const readyCount = participants.filter((p) => p.is_ready && !p.is_host).length;
    const nonHostCount = Math.max(0, participants.length - 1);
    const visibleAvatars = participants.slice(0, 3);
    const extraCount = Math.max(0, participants.length - visibleAvatars.length);

    return (
      <button
        type="button"
        onClick={() => openSheet('manage')}
        className="w-full text-left rounded-2xl border border-zinc-200/90 bg-zinc-50/90 hover:bg-zinc-100/80 px-3 py-2.5 flex items-center justify-between gap-2.5 active:scale-[0.99] transition cursor-pointer"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex -space-x-1.5 shrink-0">
            {visibleAvatars.map((p) => {
              const c = colorFor(p.color_index);
              return (
                <span
                  key={p.session_id}
                  title={p.name}
                  className={`w-6 h-6 rounded-full ring-2 ring-white flex items-center justify-center text-[9px] font-extrabold ${c.bg} ${c.text}`}
                >
                  {initialsFor(p.name)}
                </span>
              );
            })}
            {extraCount > 0 && (
              <span className="w-6 h-6 rounded-full ring-2 ring-white bg-zinc-700 text-white flex items-center justify-center text-[9px] font-bold">
                +{extraCount}
              </span>
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  wsStatus === 'connected' ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                }`}
                aria-hidden="true"
              />
              <span className="text-xs font-bold text-zinc-900 truncate">
                Group Cart · {participants.length} {participants.length === 1 ? 'person' : 'people'}
              </span>
              {isLocked && (
                <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[9px] font-bold shrink-0">
                  <Lock className="w-2.5 h-2.5" />
                  Locked
                </span>
              )}
            </div>
            <p className="text-[11px] text-zinc-500 truncate">
              {participants.length === 1
                ? `Code ${activeGroup.code} · Tap to invite friends`
                : isHost && nonHostCount > 0
                  ? `${readyCount}/${nonHostCount} ready · Code ${activeGroup.code}`
                  : `Host: ${activeGroup.host_name} · Table ${activeGroup.table_number}`}
            </p>
          </div>
        </div>

        <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-zinc-900 text-white px-2.5 py-1 text-[11px] font-bold">
          <UserPlus className="w-3 h-3" />
          <span>{participants.length === 1 ? 'Invite' : 'Manage'}</span>
        </span>
      </button>
    );
  }

  // 2. Auto-discovered active group on this exact table — clean slim emerald bar
  if (tableGroup) {
    return (
      <div
        role="region"
        aria-label="Active group order at your table"
        className="rounded-2xl border border-emerald-200/90 bg-emerald-50/80 px-3 py-2.5 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="w-7 h-7 shrink-0 rounded-full bg-emerald-600 text-white flex items-center justify-center">
            <Users className="w-3.5 h-3.5" />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-bold text-emerald-950 truncate">
              {tableGroup.host_name}&apos;s group order is live
            </p>
            <p className="text-[11px] text-emerald-800/80 truncate">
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
            className="rounded-full bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1 text-[11px] font-bold active:scale-95 transition cursor-pointer"
          >
            Join
          </button>
          <button
            type="button"
            onClick={dismissTableGroup}
            aria-label="Dismiss group order invite"
            className="p-1 text-emerald-700/60 hover:text-emerald-950 rounded-full cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  // 3. Solo mode — hidden on Home & Menu (top-bar Group pill handles it cleanly); minimal row on Cart
  if (hideWhenSolo) return null;

  return (
    <button
      type="button"
      onClick={() => openSheet('start')}
      className="w-full rounded-xl border border-zinc-200/80 bg-zinc-50/70 hover:bg-zinc-100/70 px-3 py-2 flex items-center justify-between gap-2 transition cursor-pointer"
    >
      <span className="flex items-center gap-2 min-w-0">
        <Users className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
        <span className="text-xs font-semibold text-zinc-700 truncate">
          Ordering with friends? <span className="font-bold text-zinc-950">Start group cart</span>
        </span>
      </span>
      <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
    </button>
  );
}

export default GroupOrderBanner;
