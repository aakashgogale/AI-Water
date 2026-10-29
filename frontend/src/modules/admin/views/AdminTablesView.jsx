import React, { useState, useEffect } from 'react';
import {
  QrCode,
  Store,
  Plus,
  Download,
  Printer,
  Sparkles,
  Users,
  CheckCircle2,
  X,
  ExternalLink,
  Layers,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

export function AdminTablesView() {
  const [restaurants, setRestaurants] = useState(() => adminService.getRestaurantsSync());
  const [selectedCafeId, setSelectedCafeId] = useState(() => adminService.getRestaurantsSync()[0]?.id || '');
  const [loading, setLoading] = useState(false);
  const [actionNotice, setActionNotice] = useState('');
  const [showUniversalModal, setShowUniversalModal] = useState(false);

  // Add Table Modal state
  const [showAddTableModal, setShowAddTableModal] = useState(false);
  const [newTableName, setNewTableName] = useState('');
  const [newTableCapacity, setNewTableCapacity] = useState(4);
  const [newTableSection, setNewTableSection] = useState('Indoor Main Floor');

  // Preview QR Modal
  const [previewTable, setPreviewTable] = useState(null);

  useEffect(() => {
    let mounted = true;
    async function init() {
      const data = await adminService.getRestaurants();
      if (!mounted) return;
      setRestaurants(data);
      if (data.length > 0 && !selectedCafeId) {
        setSelectedCafeId(data[0].id);
      }
    }
    init();
    return () => {
      mounted = false;
    };
  }, []);

  const currentCafe = restaurants.find((r) => r.id === selectedCafeId) || restaurants[0];

  const tablesList = currentCafe?.tables || Array.from({ length: currentCafe?.tables_count || 8 }, (_, i) => ({
    id: i + 1,
    name: `Table ${i + 1}`,
    capacity: 4,
    section: i < 4 ? 'Indoor Main Floor' : 'Outdoor Garden Patio',
    status: i % 2 === 0 ? 'occupied' : 'free',
    qr_url: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https://order.cafeai.com/${currentCafe?.slug}/t${i + 1}`,
  }));

  const handleAddTable = (e) => {
    e.preventDefault();
    if (!newTableName) return;
    const newId = tablesList.length + 1;
    const newTable = {
      id: newId,
      name: newTableName,
      capacity: parseInt(newTableCapacity, 10) || 4,
      section: newTableSection,
      status: 'free',
      qr_url: `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https://order.cafeai.com/${currentCafe?.slug}/t${newId}`,
    };

    const updatedTables = [...tablesList, newTable];
    setRestaurants((prev) =>
      prev.map((r) => (r.id === currentCafe.id ? { ...r, tables: updatedTables, tables_count: updatedTables.length } : r))
    );
    setShowAddTableModal(false);
    setNewTableName('');
    showNotice(`Added ${newTableName} to ${currentCafe.name}! Generated QR code.`);
  };

  const handleBulkDownload = () => {
    showNotice(`Preparing high-res printable QR Standee PDF for ${currentCafe.name}...`);
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  return (
    <div className="space-y-6">
      {/* Toast Notice */}
      {actionNotice && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-lg flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <span>{actionNotice}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
            Table Architecture & Standees
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Tables & Floor QR Management
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Configure dining floor layouts, guest capacities, and generate unique dine-in table QR codes for each restaurant.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => setShowUniversalModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            Generate Standee QR
          </button>
          <button
            onClick={() => setShowAddTableModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Table
          </button>
          <button
            onClick={handleBulkDownload}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Bulk Download QRs
          </button>
        </div>
      </div>

      {/* Cafe Switcher & Stats Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Store className="w-5 h-5 text-zinc-400 shrink-0" />
          <div>
            <label className="text-[10px] font-bold uppercase tracking-wider text-zinc-400 block">
              Active Cafe Branch
            </label>
            <select
              value={selectedCafeId}
              onChange={(e) => setSelectedCafeId(e.target.value)}
              className="font-bold text-sm bg-transparent text-zinc-800 dark:text-zinc-100 focus:outline-none cursor-pointer"
            >
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.city})
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs font-semibold border-t sm:border-t-0 sm:border-l border-zinc-100 dark:border-zinc-800 pt-3 sm:pt-0 sm:pl-4">
          <div>
            <span className="text-[10px] text-zinc-400 block uppercase">Total Tables</span>
            <span className="font-bold text-zinc-800 dark:text-zinc-100">{tablesList.length} Tables</span>
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 block uppercase">Live Seating</span>
            <span className="font-bold text-emerald-600">
              {tablesList.reduce((acc, t) => acc + (t.capacity || 4), 0)} Seats
            </span>
          </div>
          <div>
            <span className="text-[10px] text-zinc-400 block uppercase">Occupied Now</span>
            <span className="font-bold text-amber-600">
              {tablesList.filter((t) => t.status === 'occupied').length} Tables
            </span>
          </div>
        </div>
      </div>

      {/* UNIVERSAL MASTER CAFE QR CARD (Single QR for All Tables) */}
      <div className="bg-gradient-to-r from-zinc-900 to-zinc-800 text-white rounded-3xl p-6 shadow-md border border-zinc-700/60 flex flex-col md:flex-row items-center justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-center gap-5 text-center sm:text-left">
          {/* Universal QR Code Thumbnail */}
          <div className="w-28 h-28 bg-white p-2.5 rounded-2xl shrink-0 shadow-lg flex items-center justify-center">
            <img
              src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=https://caffeai.com/user/welcome?cafe=${currentCafe?.slug || 'the-good-food-house'}`}
              alt={`${currentCafe?.name} Master QR`}
              className="w-full h-full object-contain rounded-lg"
            />
          </div>

          <div className="space-y-1.5 max-w-lg">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              <span>Universal Restaurant Master QR (Recommended)</span>
            </div>
            <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">
              1 QR Code for All Tables — Multi-Print Standee
            </h2>
            <p className="text-xs text-zinc-300 leading-relaxed">
              Print this single QR 20, 50, or 100 times for all tables! When diners scan, <span className="text-white font-bold">{currentCafe?.name}</span>'s branded web menu opens, and the diner confirms their table number on screen before ordering.
            </p>
            <div className="pt-1 flex items-center gap-2 text-[11px] text-zinc-400 font-mono">
              <span className="truncate max-w-[280px]">
                https://caffeai.com/user/welcome?cafe={currentCafe?.slug || 'the-good-food-house'}
              </span>
            </div>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 shrink-0 w-full md:w-auto">
          <button
            onClick={() => setShowUniversalModal(true)}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-white text-zinc-950 hover:bg-zinc-100 shadow-md transition-all active:scale-95 cursor-pointer"
          >
            <Sparkles className="w-4 h-4 text-emerald-600" />
            <span>Customize & Generate Standee</span>
          </button>
          <a
            href={`/user/welcome?cafe=${currentCafe?.slug || 'the-good-food-house'}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 shadow-xs transition-colors cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Test Scan (Open User Web)</span>
          </a>
        </div>
      </div>

      {/* Tables Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        {tablesList.map((table) => {
          const isOccupied = table.status === 'occupied';
          return (
            <div
              key={table.id}
              className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs flex flex-col justify-between space-y-4 hover:border-zinc-300 dark:hover:border-zinc-700 transition-all"
            >
              <div>
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="w-10 h-10 rounded-2xl bg-zinc-800 text-white font-bold text-sm flex items-center justify-center shrink-0">
                      T{table.id}
                    </span>
                    <div>
                      <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100">
                        {table.name}
                      </h3>
                      <p className="text-[11px] text-zinc-400">{table.section || 'Indoor Main Floor'}</p>
                    </div>
                  </div>

                  <span
                    className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      isOccupied
                        ? 'bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300'
                        : 'bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                    }`}
                  >
                    {isOccupied ? 'Occupied' : 'Free'}
                  </span>
                </div>

                {/* QR Code Graphic Preview */}
                <div className="mt-4 p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-100 dark:border-zinc-800 flex flex-col items-center text-center">
                  <img
                    src={table.qr_url || `https://api.qrserver.com/v1/create-qr-code/?size=140x140&data=https://order.cafeai.com/t${table.id}`}
                    alt={`QR Table ${table.id}`}
                    className="w-24 h-24 rounded-xl border border-white dark:border-zinc-700 shadow-2xs"
                  />
                  <span className="text-[10px] text-zinc-400 font-medium mt-2">
                    Dine-in Order QR • {table.capacity || 4} Guests
                  </span>
                </div>
              </div>

              {/* Actions */}
              <div className="flex items-center justify-between pt-2 border-t border-zinc-100 dark:border-zinc-800 text-xs">
                <button
                  onClick={() => setPreviewTable(table)}
                  className="font-semibold text-emerald-600 hover:text-emerald-700 transition-colors cursor-pointer"
                >
                  Print Standee
                </button>
                <a
                  href={table.qr_url}
                  download={`table_${table.id}_qr.png`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-zinc-400 hover:text-zinc-700 transition-colors"
                  title="Download single QR"
                >
                  <Download className="w-4 h-4" />
                </a>
              </div>
            </div>
          );
        })}
      </div>

      {/* Add Table Modal */}
      {showAddTableModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                  Add Dining Table
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Adding to {currentCafe?.name}
                </p>
              </div>
              <button
                onClick={() => setShowAddTableModal(false)}
                className="p-1 rounded-lg text-zinc-400 hover:text-zinc-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleAddTable} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Table Name / Number *
                </label>
                <input
                  type="text"
                  required
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  placeholder="e.g. Table 9 or Rooftop Booth 2"
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Seating Capacity (Guests)
                </label>
                <input
                  type="number"
                  min="1"
                  max="20"
                  value={newTableCapacity}
                  onChange={(e) => setNewTableCapacity(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Floor Section
                </label>
                <select
                  value={newTableSection}
                  onChange={(e) => setNewTableSection(e.target.value)}
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                >
                  <option value="Indoor Main Floor">Indoor Main Floor</option>
                  <option value="Outdoor Garden Patio">Outdoor Garden Patio</option>
                  <option value="Rooftop Lounge">Rooftop Lounge</option>
                  <option value="Bar Counter">Bar Counter</option>
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowAddTableModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs cursor-pointer"
                >
                  Generate QR & Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* QR Standee Print Preview Modal */}
      {previewTable && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-sm shadow-2xl text-center space-y-4">
            <div className="flex justify-between items-center">
              <span className="text-[10px] font-bold uppercase text-zinc-400">QR Standee Preview</span>
              <button onClick={() => setPreviewTable(null)} className="p-1 rounded-lg text-zinc-400">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 rounded-3xl border-2 border-dashed border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/40 space-y-3">
              <div className="w-10 h-10 rounded-2xl bg-zinc-800 text-white font-black text-sm flex items-center justify-center mx-auto">
                T{previewTable.id}
              </div>
              <h3 className="font-bold text-base text-zinc-800 dark:text-zinc-100">{currentCafe?.name}</h3>
              <p className="text-xs text-zinc-500">Scan to view Digital Menu & Order with AI Waiter</p>
              <img
                src={previewTable.qr_url}
                alt="QR Code"
                className="w-40 h-40 mx-auto rounded-2xl border-2 border-white shadow-md"
              />
              <p className="font-bold text-xs text-zinc-700 dark:text-zinc-300 font-mono">
                {previewTable.name} • {previewTable.section}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => window.print()}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold bg-zinc-800 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs flex items-center justify-center gap-2 cursor-pointer"
              >
                <Printer className="w-4 h-4" /> Print Acrylic Standee
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Admin Universal QR Standee Studio Modal */}
      <UniversalQrStandeeModal
        isOpen={showUniversalModal}
        onClose={() => setShowUniversalModal(false)}
        cafe={currentCafe}
        isAdmin={true}
      />
    </div>
  );
}

export default AdminTablesView;

