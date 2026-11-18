import React, { useEffect, useState } from 'react';
import {
  Users,
  Crown,
  Check,
  Copy,
  Lock,
  Unlock,
  LogOut,
  Trash2,
  UserMinus,
  AlertCircle,
  QrCode,
  User as UserIcon,
  Hash,
  CheckCircle2,
  Pencil,
} from 'lucide-react';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { Input } from '@/shared/components/Input';
import { WhatsAppIcon } from '@/shared/components/WhatsAppIcon';
import { formatCurrency } from '@/shared/utils/formatters';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder, colorFor, initialsFor } from '../context/GroupOrderContext';
import { userApiService } from '../services/userApiService';

export function GroupOrderSheet() {
  const { session } = useUserSession();
  const { cartCount } = useUserCart();
  const {
    activeGroup,
    rawTableGroup,
    isInGroup,
    isHost,
    isLocked,
    participants,
    myParticipant,
    mySessionId,
    actionBusy,
    sheetOpen,
    sheetTab,
    prefillCode,
    closeSheet,
    startGroup,
    joinGroup,
    updateMe,
    setLocked,
    transferHost,
    removeParticipant,
    leaveGroup,
    closeGroup,
  } = useGroupOrder();

  const [mode, setMode] = useState('start'); // 'start' | 'join'
  const [nameInput, setNameInput] = useState(session?.guestName || '');
  const [codeInput, setCodeInput] = useState('');
  const [mergeCart, setMergeCart] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [removeMyItemsOnLeave, setRemoveMyItemsOnLeave] = useState(false);

  // Sync modal mode and inputs whenever sheet opens
  useEffect(() => {
    if (!sheetOpen) return;
    setError('');
    setCopied(false);
    setConfirmEnd(false);
    setConfirmLeave(false);
    setEditingName(false);
    setNameInput((prev) => prev || session?.guestName || '');

    if (sheetTab === 'join') {
      setMode('join');
      setCodeInput(prefillCode || rawTableGroup?.code || '');
    } else if (sheetTab === 'start') {
      setMode('start');
    } else if (rawTableGroup && !isInGroup) {
      setMode('join');
      setCodeInput(rawTableGroup.code || '');
    } else {
      setMode('start');
    }
  }, [sheetOpen, sheetTab, prefillCode, rawTableGroup, isInGroup, session?.guestName]);

  const handleStart = async (e) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      setError('Enter your name so friends know who added what.');
      return;
    }
    setError('');
    try {
      await startGroup(clean);
    } catch (err) {
      setError(err?.message || 'Could not start the group order.');
    }
  };

  const handleJoin = async (e) => {
    e.preventDefault();
    const clean = nameInput.trim();
    if (!clean) {
      setError('Enter your name so friends know who added what.');
      return;
    }
    setError('');
    try {
      await joinGroup({ name: clean, code: codeInput.trim() || undefined, mergeCart });
    } catch (err) {
      setError(err?.message || 'Could not join the group order.');
    }
  };

  const handleCopyInvite = async () => {
    if (!activeGroup) return;
    const url = userApiService.groupInviteUrl(session.cafeId, activeGroup.table_number, activeGroup.code);
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    } catch {
      // Fallback: copy code
      setCopied(true);
      setTimeout(() => setCopied(false), 2200);
    }
  };

  const handleRename = async (e) => {
    e.preventDefault();
    const clean = renameValue.trim();
    if (!clean) return;
    setError('');
    try {
      await updateMe({ name: clean });
      setEditingName(false);
    } catch (err) {
      setError(err?.message || 'Could not update your name.');
    }
  };

  const handleToggleReady = async () => {
    if (!myParticipant) return;
    setError('');
    try {
      await updateMe({ isReady: !myParticipant.is_ready });
    } catch (err) {
      setError(err?.message || 'Could not update your status.');
    }
  };

  const handleToggleLock = async () => {
    setError('');
    try {
      await setLocked(!isLocked);
    } catch (err) {
      setError(err?.message || 'Could not change cart lock.');
    }
  };

  const handleTransferHost = async (targetSessionId) => {
    setError('');
    try {
      await transferHost(targetSessionId);
    } catch (err) {
      setError(err?.message || 'Could not transfer host.');
    }
  };

  const handleKick = async (targetSessionId) => {
    setError('');
    try {
      await removeParticipant(targetSessionId, { removeItems: false });
    } catch (err) {
      setError(err?.message || 'Could not remove participant.');
    }
  };

  const handleLeave = async () => {
    setError('');
    try {
      await leaveGroup({ removeMyItems: removeMyItemsOnLeave });
      setConfirmLeave(false);
      closeSheet();
    } catch (err) {
      setError(err?.message || 'Could not leave group.');
    }
  };

  const handleCloseGroup = async () => {
    setError('');
    try {
      await closeGroup();
      setConfirmEnd(false);
      closeSheet();
    } catch (err) {
      setError(err?.message || 'Could not end group order.');
    }
  };

  const title = isInGroup
    ? `Group Order · Table ${activeGroup.table_number}`
    : mode === 'join'
      ? 'Join Group Order'
      : 'Start Group Order';

  return (
    <Modal isOpen={sheetOpen} onClose={closeSheet} title={title}>
      <div className="space-y-4">
        {error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs font-medium text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {/* ============================================================ ACTIVE GROUP MANAGE VIEW */}
        {isInGroup && activeGroup ? (
          <>
            {/* Invite & Share Card */}
            <div className="rounded-2xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <span className="block text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                    Group Code
                  </span>
                  <span className="text-xl font-black tracking-[0.18em] text-zinc-950 tabular-nums">
                    {activeGroup.code}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 bg-white hover:bg-zinc-100 px-3 py-2 text-xs font-bold text-zinc-800 transition cursor-pointer"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy link'}</span>
                  </button>
                  <a
                    href={userApiService.groupWhatsAppUrl({
                      cafeName: session.cafeName,
                      cafeSlug: session.cafeId,
                      tableNumber: activeGroup.table_number,
                      code: activeGroup.code,
                      hostName: activeGroup.host_name,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-bold transition"
                  >
                    <WhatsAppIcon className="w-3.5 h-3.5" />
                    <span>Share</span>
                  </a>
                </div>
              </div>

              <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                <QrCode className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                <span>Friends who scan Table {activeGroup.table_number}&apos;s QR can join in 1 tap — no code needed!</span>
              </p>
            </div>

            {/* Participants List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-bold uppercase tracking-wider text-zinc-500">
                  At the table ({participants.length})
                </h4>
                <span className="text-[11px] font-semibold text-zinc-500">
                  {activeGroup.total_items} {activeGroup.total_items === 1 ? 'item' : 'items'} ·{' '}
                  {formatCurrency((activeGroup.subtotal_paise || 0) / 100)}
                </span>
              </div>

              <div className="rounded-2xl border border-zinc-200 divide-y divide-zinc-100 overflow-hidden">
                {participants.map((p) => {
                  const isMe = p.session_id === mySessionId;
                  const c = colorFor(p.color_index);
                  return (
                    <div key={p.session_id} className="px-3 py-2.5 bg-white flex items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-extrabold ${c.bg} ${c.text}`}
                        >
                          {initialsFor(p.name)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold text-zinc-900 truncate">
                              {p.name}
                              {isMe && <span className="text-zinc-400 font-medium"> (You)</span>}
                            </span>
                            {p.is_host && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[9px] font-extrabold text-amber-800">
                                <Crown className="w-2.5 h-2.5" />
                                Host
                              </span>
                            )}
                            {!p.is_host && p.is_ready && (
                              <span className="inline-flex items-center gap-0.5 rounded-full bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 text-[9px] font-extrabold text-emerald-700">
                                <CheckCircle2 className="w-2.5 h-2.5" />
                                Ready
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-zinc-500">
                            {p.item_count === 0
                              ? 'Browsing menu...'
                              : `${p.item_count} ${p.item_count === 1 ? 'item' : 'items'} · ${formatCurrency((p.subtotal_paise || 0) / 100)}`}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {isMe && !editingName && (
                          <button
                            type="button"
                            onClick={() => {
                              setRenameValue(p.name);
                              setEditingName(true);
                            }}
                            title="Change your name"
                            className="p-1.5 text-zinc-400 hover:text-zinc-800 rounded-lg hover:bg-zinc-100 cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                        )}
                        {isHost && !isMe && (
                          <>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleTransferHost(p.session_id)}
                              title={`Make ${p.name} host`}
                              className="rounded-lg border border-zinc-200 bg-zinc-50 hover:bg-zinc-100 px-2 py-1 text-[10px] font-bold text-zinc-700 cursor-pointer disabled:opacity-50"
                            >
                              Make host
                            </button>
                            <button
                              type="button"
                              disabled={actionBusy}
                              onClick={() => handleKick(p.session_id)}
                              title={`Remove ${p.name}`}
                              className="p-1.5 text-zinc-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer disabled:opacity-50"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {editingName && (
                <form onSubmit={handleRename} className="flex items-center gap-2 pt-1">
                  <input
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    maxLength={40}
                    placeholder="Your display name"
                    className="flex-1 rounded-xl border border-zinc-300 px-3 py-1.5 text-xs font-medium text-zinc-900 focus:outline-none focus:ring-1 focus:ring-zinc-900"
                  />
                  <Button type="submit" variant="primary" size="sm" isLoading={actionBusy}>
                    Save
                  </Button>
                  <Button type="button" variant="secondary" size="sm" onClick={() => setEditingName(false)}>
                    Cancel
                  </Button>
                </form>
              )}
            </div>

            {/* Role-specific controls */}
            {isHost ? (
              <div className="space-y-2.5 pt-1 border-t border-zinc-100">
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={handleToggleLock}
                  className={`w-full rounded-xl border px-3.5 py-2.5 flex items-center justify-between text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                    isLocked
                      ? 'border-amber-300 bg-amber-50 text-amber-900'
                      : 'border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800'
                  }`}
                >
                  <span className="flex items-center gap-2">
                    {isLocked ? <Lock className="w-4 h-4 text-amber-600" /> : <Unlock className="w-4 h-4 text-zinc-500" />}
                    <span>{isLocked ? 'Cart is locked (tap to unlock)' : 'Lock cart while paying'}</span>
                  </span>
                  <span className="text-[10px] font-semibold opacity-75">{isLocked ? 'Locked' : 'Open'}</span>
                </button>

                {confirmEnd ? (
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 space-y-2.5">
                    <p className="text-xs font-semibold text-rose-800">
                      End this group order for everyone and clear the shared cart?
                    </p>
                    <div className="flex gap-2 justify-end">
                      <Button variant="secondary" size="sm" onClick={() => setConfirmEnd(false)}>
                        Cancel
                      </Button>
                      <Button variant="danger" size="sm" isLoading={actionBusy} onClick={handleCloseGroup}>
                        End Group
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center gap-2">
                    {participants.length > 1 && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="flex-1"
                        onClick={() => setConfirmLeave(true)}
                      >
                        <LogOut className="w-3.5 h-3.5 mr-1.5" />
                        Leave (Pass Host)
                      </Button>
                    )}
                    <Button
                      variant="secondary"
                      size="sm"
                      className="flex-1 text-rose-600 hover:bg-rose-50 border-rose-200"
                      onClick={() => setConfirmEnd(true)}
                    >
                      <Trash2 className="w-3.5 h-3.5 mr-1.5" />
                      End Group
                    </Button>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-2.5 pt-1 border-t border-zinc-100">
                <Button
                  variant={myParticipant?.is_ready ? 'secondary' : 'primary'}
                  size="full"
                  isLoading={actionBusy}
                  onClick={handleToggleReady}
                  className="rounded-full font-bold"
                >
                  {myParticipant?.is_ready ? "You're marked Ready ✓ (Tap to undo)" : "I'm done adding — Mark Ready ✓"}
                </Button>
                {!confirmLeave && (
                  <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="w-full py-2 text-xs font-semibold text-zinc-500 hover:text-rose-600 flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Leave group order</span>
                  </button>
                )}
              </div>
            )}

            {confirmLeave && (
              <div className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 space-y-2.5">
                <p className="text-xs font-semibold text-zinc-800">
                  {isHost
                    ? 'Leave the group? Another member at your table will automatically become the host.'
                    : 'Leave this group order and switch back to your personal cart?'}
                </p>
                <label className="flex items-center gap-2 text-xs text-zinc-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={removeMyItemsOnLeave}
                    onChange={(e) => setRemoveMyItemsOnLeave(e.target.checked)}
                    className="h-4 w-4 accent-zinc-900"
                  />
                  <span>Also remove the items I added from the shared cart</span>
                </label>
                <div className="flex gap-2 justify-end">
                  <Button variant="secondary" size="sm" onClick={() => setConfirmLeave(false)}>
                    Cancel
                  </Button>
                  <Button variant="danger" size="sm" isLoading={actionBusy} onClick={handleLeave}>
                    Leave Group
                  </Button>
                </div>
              </div>
            )}
          </>
        ) : (
          /* ============================================================ START / JOIN VIEW */
          <>
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 rounded-xl bg-zinc-100 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('start');
                  setError('');
                }}
                className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                  mode === 'start' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                Start a Group
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('join');
                  setError('');
                  if (!codeInput && rawTableGroup?.code) setCodeInput(rawTableGroup.code);
                }}
                className={`rounded-lg py-2 text-xs font-bold transition cursor-pointer ${
                  mode === 'join' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                Join a Group
              </button>
            </div>

            {mode === 'start' ? (
              <form onSubmit={handleStart} className="space-y-4">
                <div className="rounded-xl bg-zinc-50 border border-zinc-200/80 p-3.5 space-y-1.5 text-xs text-zinc-600">
                  <p className="font-bold text-zinc-900 flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-zinc-800" />
                    One shared cart for Table {session.tableNumber}
                  </p>
                  <p>
                    Friends scan the same table QR (or open your link) to add their dishes from their own phone. You review and place the single combined order.
                  </p>
                </div>

                {rawTableGroup && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-emerald-900">
                      <strong>{rawTableGroup.host_name}</strong> already has a group open on Table {rawTableGroup.table_number}!
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('join');
                        setCodeInput(rawTableGroup.code);
                      }}
                      className="shrink-0 rounded-lg bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-bold cursor-pointer"
                    >
                      Join instead
                    </button>
                  </div>
                )}

                <Input
                  label="Your name"
                  leftIcon={UserIcon}
                  placeholder="e.g. Rahul"
                  value={nameInput}
                  maxLength={40}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    setError('');
                  }}
                />

                {cartCount > 0 && (
                  <p className="text-[11px] text-zinc-500">
                    Your {cartCount} {cartCount === 1 ? 'item' : 'items'} currently in cart will automatically move into the shared group cart.
                  </p>
                )}

                <Button type="submit" variant="primary" size="full" isLoading={actionBusy} className="rounded-full font-bold">
                  Start Group Order
                </Button>
              </form>
            ) : (
              <form onSubmit={handleJoin} className="space-y-4">
                {rawTableGroup && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-900">
                    <span className="font-bold">{rawTableGroup.host_name}&apos;s group</span> is live at Table{' '}
                    {rawTableGroup.table_number} ({rawTableGroup.participant_count}{' '}
                    {rawTableGroup.participant_count === 1 ? 'person' : 'people'}).
                  </div>
                )}

                <Input
                  label="Your name"
                  leftIcon={UserIcon}
                  placeholder="e.g. Priya"
                  value={nameInput}
                  maxLength={40}
                  onChange={(e) => {
                    setNameInput(e.target.value);
                    setError('');
                  }}
                />

                <Input
                  label="Group code"
                  leftIcon={Hash}
                  placeholder={rawTableGroup ? rawTableGroup.code : '6-character code (optional on same table)'}
                  value={codeInput}
                  maxLength={12}
                  onChange={(e) => {
                    setCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''));
                    setError('');
                  }}
                  helperText={
                    rawTableGroup
                      ? 'Pre-filled from your table — just enter your name and tap Join.'
                      : 'Ask the host for the 6-character code, or leave blank if a group is active on your table.'
                  }
                />

                {cartCount > 0 && (
                  <label className="flex items-start gap-2.5 text-xs text-zinc-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mergeCart}
                      onChange={(e) => setMergeCart(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-zinc-900 shrink-0"
                    />
                    <span>
                      Move my {cartCount} {cartCount === 1 ? 'item' : 'items'} into the shared group cart
                    </span>
                  </label>
                )}

                <Button type="submit" variant="primary" size="full" isLoading={actionBusy} className="rounded-full font-bold">
                  Join Group Cart
                </Button>
              </form>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

export default GroupOrderSheet;

