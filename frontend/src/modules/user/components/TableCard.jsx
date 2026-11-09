import React, { useState } from 'react';
import { Utensils } from 'lucide-react';
import { Badge } from '@/shared/components/Badge';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { useUserSession } from '../context/UserSessionContext';
import { startTableSession, userApiService } from '../services/userApiService';

export function TableCard() {
  const { session, updateSession } = useUserSession();
  const [isChangeOpen, setIsChangeOpen] = useState(false);
  const [inputTable, setInputTable] = useState(session.tableNumber || '');
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');

  const handleUpdateTable = async () => {
    const wanted = inputTable.trim();
    if (!wanted) {
      setError('Enter the table number printed on your table.');
      return;
    }
    setChecking(true);
    setError('');
    try {
      const info = await userApiService.getCafeInfo(session.cafeId, wanted);
      if (info.table_valid !== true) {
        setError(`Table ${wanted} was not found at this restaurant.`);
        return;
      }
      // Orders go to the table the server session belongs to, so moving tables opens a session for the new one
      // (with its own, empty cart).
      if (wanted !== String(session.tableNumber)) await startTableSession(session.cafeId, wanted);
      updateSession({ tableNumber: wanted, isTableVerified: true });
      setIsChangeOpen(false);
    } catch (err) {
      setError(err.message || 'Could not check that table. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="bg-zinc-50/70 border border-zinc-200/80 rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-full bg-zinc-200/60 flex items-center justify-center text-zinc-800 shrink-0">
            <Utensils className="w-5 h-5 stroke-[2]" />
          </div>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-extrabold text-zinc-950 tracking-tight">
                You're at Table {session.tableNumber}
              </h3>
              {session.isTableVerified && <Badge variant="verified">Verified</Badge>}
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5 font-normal">Dine-in at {session.cafeName}</p>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between px-1 text-xs text-zinc-500">
        <span className="font-medium text-zinc-400">Not Table {session.tableNumber}?</span>
        <button
          type="button"
          onClick={() => {
            setInputTable(session.tableNumber || '');
            setError('');
            setIsChangeOpen(true);
          }}
          className="text-zinc-900 font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Change table</span>
          <span className="text-zinc-400">&gt;</span>
        </button>
      </div>

      <Modal isOpen={isChangeOpen} onClose={() => setIsChangeOpen(false)} title="Change table">
        <div className="space-y-4 text-center">
          <p className="text-xs text-zinc-500">
            Enter the table number printed on your table. We check it with the restaurant before switching.
          </p>

          <div className="flex items-center justify-center gap-2 pt-2">
            <span className="text-xs font-semibold text-zinc-700">Table:</span>
            <input
              type="text"
              value={inputTable}
              maxLength={10}
              onChange={(e) => setInputTable(e.target.value)}
              className="bg-zinc-50 border border-zinc-300 rounded-xl px-3 py-2 text-sm font-bold text-center w-20 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-900"
            />
            <Button size="sm" variant="primary" isLoading={checking} onClick={handleUpdateTable}>
              Confirm
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs font-semibold text-rose-600">
              {error}
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
}

export default TableCard;
