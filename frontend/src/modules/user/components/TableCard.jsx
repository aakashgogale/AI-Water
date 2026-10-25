import React, { useState } from 'react';
import { Utensils, Users, QrCode } from 'lucide-react';
import { Badge } from '@/shared/components/Badge';
import { Modal } from '@/shared/components/Modal';
import { Button } from '@/shared/components/Button';
import { useUserSession } from '../context/UserSessionContext';

export function TableCard() {
  const { session, updateSession } = useUserSession();
  const [isScanOpen, setIsScanOpen] = useState(false);
  const [inputTable, setInputTable] = useState(session.tableNumber || '5');

  const handleUpdateTable = () => {
    updateSession({ tableNumber: inputTable });
    setIsScanOpen(false);
  };

  return (
    <div className="space-y-2">
      {/* Table Information Card */}
      <div className="bg-zinc-50/70 border border-zinc-200/80 rounded-2xl p-4 flex items-center justify-between">
        <div className="flex items-center gap-3.5">
          {/* Table Icon in Circle */}
          <div className="w-12 h-12 rounded-full bg-zinc-200/60 flex items-center justify-center text-zinc-800 shrink-0">
            <Utensils className="w-5 h-5 stroke-[2]" />
          </div>

          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-extrabold text-zinc-950 tracking-tight">
                You're at Table {session.tableNumber}
              </h3>
              {session.isTableVerified && (
                <Badge variant="verified">Verified</Badge>
              )}
              <span className="text-xs text-zinc-500 font-medium flex items-center gap-1.5 ml-0.5">
                <Users className="w-3.5 h-3.5 text-zinc-500 stroke-[2]" />
                <span>{session.tableCapacity || '3 people'}</span>
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 mt-0.5 font-normal">
              Read-only table number
            </p>
          </div>
        </div>
      </div>

      {/* Not Table 5? / Scan again link */}
      <div className="flex items-center justify-between px-1 text-xs text-zinc-500">
        <span className="font-medium text-zinc-400">Not Table {session.tableNumber}?</span>
        <button
          type="button"
          onClick={() => setIsScanOpen(true)}
          className="text-zinc-900 font-bold hover:underline inline-flex items-center gap-1 cursor-pointer"
        >
          <span>Scan again</span>
          <span className="text-zinc-400">&gt;</span>
        </button>
      </div>

      {/* QR Scanner / Change Table Modal */}
      <Modal
        isOpen={isScanOpen}
        onClose={() => setIsScanOpen(false)}
        title="Scan Table QR Code"
      >
        <div className="space-y-4 text-center">
          <div className="w-24 h-24 mx-auto bg-zinc-100 rounded-2xl flex items-center justify-center text-zinc-800 border-2 border-dashed border-zinc-300">
            <QrCode className="w-12 h-12 stroke-[1.8]" />
          </div>
          <p className="text-xs text-zinc-500">
            Point your camera at the QR code on your dining table, or enter the table number manually below:
          </p>

          <div className="flex items-center justify-center gap-2 pt-2">
            <span className="text-xs font-semibold text-zinc-700">Table:</span>
            <input
              type="text"
              value={inputTable}
              onChange={(e) => setInputTable(e.target.value)}
              className="bg-zinc-50 border border-zinc-300 rounded-xl px-3 py-2 text-sm font-bold text-center w-20 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-900"
            />
            <Button size="sm" variant="primary" onClick={handleUpdateTable}>
              Confirm
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

export default TableCard;
