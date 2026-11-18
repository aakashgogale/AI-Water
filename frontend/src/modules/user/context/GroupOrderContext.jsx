import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { env } from '@/shared/config/env';
import { WebSocketClient } from '@/shared/realtime/websocket-client';
import {
  SESSION_ENDED_EVENT,
  SESSION_STARTED_EVENT,
  getTableSession,
  userApiService,
} from '../services/userApiService';
import { useUserCart } from './UserCartContext';
import { useUserSession } from './UserSessionContext';

export const PENDING_GROUP_KEY = 'ht.pendingGroupCode';

/** Pleasant, accessible avatar/badge colors indexed by participant.color_index (0..7). */
export const GROUP_COLORS = [
  { bg: 'bg-zinc-900', text: 'text-white', soft: 'bg-zinc-100 text-zinc-800 border-zinc-200' },
  { bg: 'bg-emerald-600', text: 'text-white', soft: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { bg: 'bg-amber-600', text: 'text-white', soft: 'bg-amber-50 text-amber-800 border-amber-200' },
  { bg: 'bg-sky-600', text: 'text-white', soft: 'bg-sky-50 text-sky-800 border-sky-200' },
  { bg: 'bg-violet-600', text: 'text-white', soft: 'bg-violet-50 text-violet-800 border-violet-200' },
  { bg: 'bg-rose-600', text: 'text-white', soft: 'bg-rose-50 text-rose-800 border-rose-200' },
  { bg: 'bg-teal-600', text: 'text-white', soft: 'bg-teal-50 text-teal-800 border-teal-200' },
  { bg: 'bg-orange-600', text: 'text-white', soft: 'bg-orange-50 text-orange-800 border-orange-200' },
];

export function colorFor(index = 0) {
  return GROUP_COLORS[Math.abs(Number(index) || 0) % GROUP_COLORS.length];
}

export function initialsFor(name = '') {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function readPendingGroupCode() {
  try {
    return sessionStorage.getItem(PENDING_GROUP_KEY) || '';
  } catch {
    return '';
  }
}

export function savePendingGroupCode(code) {
  try {
    const clean = String(code || '').trim().toUpperCase();
    if (clean) sessionStorage.setItem(PENDING_GROUP_KEY, clean);
    else sessionStorage.removeItem(PENDING_GROUP_KEY);
  } catch {
    // private mode
  }
}

const GroupOrderContext = createContext(null);

export function GroupOrderProvider({ children }) {
  const { refreshCart, resetAfterOrder } = useUserCart();
  const { updateSession } = useUserSession();

  const [activeGroup, setActiveGroup] = useState(null);
  const [tableGroup, setTableGroup] = useState(null);
  const [mySessionId, setMySessionId] = useState(null);
  const [wsStatus, setWsStatus] = useState('disconnected');
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sheetTab, setSheetTab] = useState('auto'); // 'auto' | 'start' | 'join' | 'manage'
  const [prefillCode, setPrefillCode] = useState('');
  const [dismissedTableGroupId, setDismissedTableGroupId] = useState(null);

  // Transient live feedback banners
  const [activityToast, setActivityToast] = useState(null); // { id, text }
  const [orderPlacedBanner, setOrderPlacedBanner] = useState(null); // { order, placedBy }

  const activeGroupRef = useRef(activeGroup);
  activeGroupRef.current = activeGroup;
  const mySessionIdRef = useRef(mySessionId);
  mySessionIdRef.current = mySessionId;
  const seenOrderIdsRef = useRef(new Set());
  const toastTimerRef = useRef(null);

  const showToast = useCallback((text) => {
    if (!text) return;
    clearTimeout(toastTimerRef.current);
    setActivityToast({ id: Date.now(), text });
    toastTimerRef.current = setTimeout(() => setActivityToast(null), 3500);
  }, []);

  const refreshGroupState = useCallback(async ({ syncCart = false } = {}) => {
    if (!getTableSession()) {
      setActiveGroup(null);
      setTableGroup(null);
      setMySessionId(null);
      return null;
    }
    try {
      const data = await userApiService.getGroupState();
      const prevVersion = activeGroupRef.current?.version;
      const nextGroup = data.active_group || null;
      setMySessionId(data.my_session_id || null);
      setActiveGroup(nextGroup);
      setTableGroup(data.table_group || null);

      // If the host placed an order while this member's WS missed the event, still pick it up via last_order!
      if (nextGroup?.last_order?.order_id && nextGroup?.last_order?.tracking_token && !nextGroup.is_host) {
        const lo = nextGroup.last_order;
        if (!seenOrderIdsRef.current.has(lo.order_id)) {
          seenOrderIdsRef.current.add(lo.order_id);
          // Only notify if placed within the last 2 minutes and not already in local history
          const placedMs = Date.parse(lo.placed_at || '');
          const alreadyTracked = userApiService.peekOrderHistory().some((o) => o.id === lo.order_id);
          if (!alreadyTracked) {
            const saved = userApiService.saveGroupOrderToHistory({
              id: lo.order_id,
              orderId: lo.order_no,
              trackingToken: lo.tracking_token,
              totalAmount: (lo.total_paise || 0) / 100,
              tableNumber: nextGroup.table_number,
              placedAt: lo.placed_at,
              createdAt: lo.placed_at,
              items: [],
            });
            if (saved && (!placedMs || Date.now() - placedMs < 120_000)) {
              setOrderPlacedBanner({ order: saved, placedBy: lo.placed_by });
              resetAfterOrder();
            }
          }
        }
      }

      if (syncCart || (nextGroup && prevVersion != null && nextGroup.version !== prevVersion)) {
        await refreshCart();
      }
      return data;
    } catch {
      return null;
    }
  }, [refreshCart, resetAfterOrder]);

  // Open pending ?group=CODE invite automatically once a table session is live
  const consumePendingInvite = useCallback(() => {
    const pending = readPendingGroupCode();
    if (!pending || !getTableSession()) return;
    if (activeGroupRef.current?.code === pending) {
      savePendingGroupCode('');
      return;
    }
    setPrefillCode(pending);
    setSheetTab('join');
    setSheetOpen(true);
    savePendingGroupCode('');
  }, []);

  // Lifecycle: initial fetch + session start/end events
  useEffect(() => {
    let active = true;
    const boot = async () => {
      if (!getTableSession()) return;
      setLoading(true);
      await refreshGroupState();
      if (active) {
        setLoading(false);
        consumePendingInvite();
      }
    };
    boot();

    const onStart = () => {
      boot();
    };
    const onEnd = () => {
      setActiveGroup(null);
      setTableGroup(null);
      setMySessionId(null);
      setSheetOpen(false);
      setOrderPlacedBanner(null);
    };
    window.addEventListener(SESSION_STARTED_EVENT, onStart);
    window.addEventListener(SESSION_ENDED_EVENT, onEnd);
    return () => {
      active = false;
      window.removeEventListener(SESSION_STARTED_EVENT, onStart);
      window.removeEventListener(SESSION_ENDED_EVENT, onEnd);
      clearTimeout(toastTimerRef.current);
    };
  }, [refreshGroupState, consumePendingInvite]);

  // Real-time WebSocket connection for instant multi-phone sync
  useEffect(() => {
    let client = null;
    let unsubMsg = null;
    let unsubStatus = null;

    const connectSocket = () => {
      if (!getTableSession()) return;
      if (client) client.close();
      client = new WebSocketClient(env.NEXT_PUBLIC_WS_URL, {
        fetchTicket: () => userApiService.getCustomerWsTicket(),
        maxReconnectAttempts: Infinity,
      });
      unsubStatus = client.onStatusChange((st) => setWsStatus(st));
      unsubMsg = client.subscribe((event) => {
        const type = event?.type;
        const data = event?.data || {};
        const me = mySessionIdRef.current;

        if (type === 'group.started') {
          refreshGroupState();
        } else if (type === 'group.updated') {
          refreshGroupState();
          if (data.actor_session_id && data.actor_session_id !== me) {
            if (data.action === 'joined' && data.actor_name) showToast(`${data.actor_name} joined the group`);
            else if (data.action === 'left' && data.actor_name) showToast(`${data.actor_name} left the group`);
            else if (data.action === 'ready_changed' && data.actor_name && data.is_ready) showToast(`${data.actor_name} is ready`);
            else if (data.action === 'locked') showToast(`${data.actor_name || 'Host'} locked the cart to place the order`);
            else if (data.action === 'unlocked') showToast(`${data.actor_name || 'Host'} unlocked the cart`);
            else if (data.action === 'host_transferred' && data.new_host_name) showToast(`${data.new_host_name} is now the host`);
          }
        } else if (type === 'group.cart_updated') {
          refreshCart();
          refreshGroupState();
          if (data.actor_session_id && data.actor_session_id !== me) {
            if (data.action === 'added' && data.item_name) {
              showToast(`${data.actor_name || 'A friend'} added ${data.item_name}`);
            } else if (data.action === 'removed' && data.item_name) {
              showToast(`${data.actor_name || 'A friend'} removed ${data.item_name}`);
            } else if (data.action === 'cleared') {
              showToast(`${data.actor_name || 'Host'} cleared the group cart`);
            }
          }
        } else if (type === 'group.order_placed') {
          resetAfterOrder();
          refreshGroupState();
          const placedOrder = data.order;
          if (placedOrder?.id && placedOrder?.trackingToken) {
            seenOrderIdsRef.current.add(placedOrder.id);
            const saved = userApiService.saveGroupOrderToHistory(placedOrder);
            if (data.host_session_id !== me) {
              setOrderPlacedBanner({
                order: saved || placedOrder,
                placedBy: data.placed_by || 'Host',
              });
            }
          }
        } else if (type === 'group.kicked') {
          setActiveGroup(null);
          refreshCart();
          refreshGroupState();
          showToast(`${data.host_name || 'Host'} removed you from the group order`);
        } else if (type === 'group.closed') {
          setActiveGroup(null);
          setTableGroup(null);
          refreshCart();
          if (data.closed_by) showToast(`${data.closed_by} ended the group order`);
        }
      });
      client.connect();
    };

    connectSocket();
    const onStart = () => connectSocket();
    const onEnd = () => {
      client?.close();
      client = null;
      setWsStatus('disconnected');
    };
    window.addEventListener(SESSION_STARTED_EVENT, onStart);
    window.addEventListener(SESSION_ENDED_EVENT, onEnd);
    return () => {
      window.removeEventListener(SESSION_STARTED_EVENT, onStart);
      window.removeEventListener(SESSION_ENDED_EVENT, onEnd);
      unsubMsg?.();
      unsubStatus?.();
      client?.close();
    };
  }, [refreshCart, refreshGroupState, resetAfterOrder, showToast]);

  // Resilient fallback polling + visibility sync (keeps phones in sync even if a cafe proxy drops WebSockets)
  useEffect(() => {
    const inGroup = Boolean(activeGroup);
    const intervalMs = wsStatus === 'connected' ? (inGroup ? 20_000 : 30_000) : (inGroup ? 4_000 : 12_000);
    const tick = () => {
      if (document.visibilityState === 'visible' && getTableSession()) {
        refreshGroupState({ syncCart: inGroup && wsStatus !== 'connected' });
      }
    };
    const timer = setInterval(tick, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === 'visible' && getTableSession()) {
        refreshGroupState({ syncCart: Boolean(activeGroupRef.current) });
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeGroup, wsStatus, refreshGroupState]);

  // --------------------------------------------------------------------------- actions

  const startGroup = useCallback(async (name) => {
    setActionBusy(true);
    try {
      const cleanName = String(name || '').trim();
      const group = await userApiService.startGroupOrder(cleanName);
      setActiveGroup(group);
      setTableGroup(null);
      setMySessionId(group.my_session_id);
      if (cleanName) updateSession({ guestName: cleanName });
      await refreshCart();
      return group;
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart, updateSession]);

  const joinGroup = useCallback(async ({ name, code, mergeCart = true }) => {
    setActionBusy(true);
    try {
      const cleanName = String(name || '').trim();
      const group = await userApiService.joinGroupOrder({ name: cleanName, code, mergeCart });
      setActiveGroup(group);
      setTableGroup(null);
      setMySessionId(group.my_session_id);
      setPrefillCode('');
      if (cleanName) updateSession({ guestName: cleanName });
      await refreshCart();
      return group;
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart, updateSession]);

  const updateMe = useCallback(async ({ name, isReady }) => {
    setActionBusy(true);
    try {
      const group = await userApiService.updateGroupMe({ name, isReady });
      setActiveGroup(group);
      if (name) updateSession({ guestName: name.trim() });
      await refreshCart();
      return group;
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart, updateSession]);

  const setLocked = useCallback(async (locked) => {
    setActionBusy(true);
    try {
      const group = await userApiService.lockGroupOrder(locked);
      setActiveGroup(group);
      await refreshCart();
      return group;
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart]);

  const transferHost = useCallback(async (targetSessionId) => {
    setActionBusy(true);
    try {
      const group = await userApiService.transferGroupHost(targetSessionId);
      setActiveGroup(group);
      return group;
    } finally {
      setActionBusy(false);
    }
  }, []);

  const removeParticipant = useCallback(async (targetSessionId, { removeItems = false } = {}) => {
    setActionBusy(true);
    try {
      const group = await userApiService.removeGroupParticipant(targetSessionId, { removeItems });
      setActiveGroup(group);
      if (removeItems) await refreshCart();
      return group;
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart]);

  const leaveGroup = useCallback(async ({ removeMyItems = false } = {}) => {
    setActionBusy(true);
    try {
      await userApiService.leaveGroupOrder({ removeMyItems });
      setActiveGroup(null);
      await refreshGroupState();
      await refreshCart();
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart, refreshGroupState]);

  const closeGroup = useCallback(async () => {
    setActionBusy(true);
    try {
      await userApiService.closeGroupOrder();
      setActiveGroup(null);
      setTableGroup(null);
      await refreshCart();
    } finally {
      setActionBusy(false);
    }
  }, [refreshCart]);

  const openSheet = useCallback((tab = 'auto', code = '') => {
    if (code) setPrefillCode(String(code).toUpperCase());
    setSheetTab(tab);
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => setSheetOpen(false), []);

  const isInGroup = Boolean(activeGroup);
  const isHost = Boolean(activeGroup?.is_host);
  const isLocked = Boolean(activeGroup?.locked);
  const participants = activeGroup?.participants || [];
  const myParticipant = useMemo(
    () => participants.find((p) => p.session_id === (activeGroup?.my_session_id || mySessionId)) || null,
    [participants, activeGroup, mySessionId],
  );
  const participantMap = useMemo(() => {
    const map = new Map();
    participants.forEach((p) => map.set(p.session_id, p));
    return map;
  }, [participants]);

  const canEditLine = useCallback(
    (line) => {
      if (!isInGroup) return true;
      if (isHost) return true;
      if (isLocked) return false;
      const myId = activeGroup?.my_session_id || mySessionId;
      return !line?.addedBySessionId || !myId || line.addedBySessionId === myId;
    },
    [isInGroup, isHost, isLocked, activeGroup, mySessionId],
  );

  const value = {
    activeGroup,
    tableGroup: tableGroup && tableGroup.group_id !== dismissedTableGroupId ? tableGroup : null,
    rawTableGroup: tableGroup,
    mySessionId: activeGroup?.my_session_id || mySessionId,
    isInGroup,
    isHost,
    isLocked,
    participants,
    myParticipant,
    participantMap,
    canEditLine,
    wsStatus,
    loading,
    actionBusy,
    sheetOpen,
    sheetTab,
    prefillCode,
    openSheet,
    closeSheet,
    dismissTableGroup: () => tableGroup && setDismissedTableGroupId(tableGroup.group_id),
    refreshGroupState,
    startGroup,
    joinGroup,
    updateMe,
    setLocked,
    transferHost,
    removeParticipant,
    leaveGroup,
    closeGroup,
    activityToast,
    dismissActivityToast: () => setActivityToast(null),
    orderPlacedBanner,
    dismissOrderPlacedBanner: () => setOrderPlacedBanner(null),
  };

  return <GroupOrderContext.Provider value={value}>{children}</GroupOrderContext.Provider>;
}

/** Read-only no-op provider for the panel's Storefront preview iframe. */
export function PreviewGroupOrderProvider({ children }) {
  const noop = () => {};
  const asyncNoop = async () => null;
  const value = {
    activeGroup: null,
    tableGroup: null,
    rawTableGroup: null,
    mySessionId: null,
    isInGroup: false,
    isHost: false,
    isLocked: false,
    participants: [],
    myParticipant: null,
    participantMap: new Map(),
    canEditLine: () => true,
    wsStatus: 'disconnected',
    loading: false,
    actionBusy: false,
    sheetOpen: false,
    sheetTab: 'auto',
    prefillCode: '',
    openSheet: noop,
    closeSheet: noop,
    dismissTableGroup: noop,
    refreshGroupState: asyncNoop,
    startGroup: asyncNoop,
    joinGroup: asyncNoop,
    updateMe: asyncNoop,
    setLocked: asyncNoop,
    transferHost: asyncNoop,
    removeParticipant: asyncNoop,
    leaveGroup: asyncNoop,
    closeGroup: asyncNoop,
    activityToast: null,
    dismissActivityToast: noop,
    orderPlacedBanner: null,
    dismissOrderPlacedBanner: noop,
  };
  return <GroupOrderContext.Provider value={value}>{children}</GroupOrderContext.Provider>;
}

export function useGroupOrder() {
  const ctx = useContext(GroupOrderContext);
  if (!ctx) {
    throw new Error('useGroupOrder must be used within a GroupOrderProvider');
  }
  return ctx;
}

export default GroupOrderContext;

