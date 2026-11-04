import React, { useState, useEffect } from 'react';
import {
  Tag,
  Plus,
  Trash2,
  FolderTree,
  Sparkles,
  Layers,
  CheckCircle2,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminCategoriesView() {
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('🍔');
  const [showAddModal, setShowAddModal] = useState(false);
  const [actionNotice, setActionNotice] = useState('');

  const loadCategories = async () => {
    setLoading(true);
    const data = await adminService.getCategories();
    setCategories(data);
    setLoading(false);
  };

  useEffect(() => {
    loadCategories();
  }, []);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    try {
      const added = await adminService.addCategory(newCatName.trim(), newCatIcon);
      setCategories((prev) => [...prev, added]);
      setNewCatName('');
      setShowAddModal(false);
      showNotice(`Created category "${added.name}"!`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleDelete = async (catId, name) => {
    if (!window.confirm(`Delete category "${name}"?`)) return;
    try {
      await adminService.deleteCategory(catId);
      setCategories((prev) => prev.filter((c) => c.id !== catId));
      showNotice(`Deleted category "${name}"`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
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
            Taxonomy & Catalog
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Menu Categories
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Organize global food categories across restaurants for intuitive discovery on customer apps.
          </p>
        </div>

        <button
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer w-fit"
        >
          <Plus className="w-4 h-4" />
          Add Category
        </button>
      </div>

      {/* Categories Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
        {categories.map((cat) => (
          <div
            key={cat.id}
            className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl p-4 shadow-xs hover:border-zinc-300 dark:hover:border-zinc-700 transition-all flex items-center justify-between group"
          >
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-zinc-100 dark:bg-zinc-800 flex items-center justify-center text-2xl select-none shrink-0 border border-zinc-200/60 dark:border-zinc-700/60">
                {cat.icon || '🍽️'}
              </div>
              <div>
                <h3 className="font-bold text-sm text-zinc-800 dark:text-zinc-100 leading-tight">
                  {cat.name}
                </h3>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  {cat.itemCount} items listed
                </p>
              </div>
            </div>

            <button
              onClick={() => handleDelete(cat.id, cat.name)}
              className="opacity-0 group-hover:opacity-100 p-2 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all cursor-pointer"
              title="Delete category"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Modal for adding category */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95 duration-150">
            <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100 mb-1">
              Add New Category
            </h3>
            <p className="text-xs text-zinc-400 mb-4">
              Enter a name and choose an emoji symbol for the new category.
            </p>

            <form onSubmit={handleAdd} className="space-y-4">
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Category Name
                </label>
                <input
                  type="text"
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="e.g. Biryani & Rice Bowls"
                  required
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Emoji Icon
                </label>
                <div className="flex gap-2">
                  {['🍔', '🍕', '🌯', '🥤', '🍟', '🍰', '🍲', '☕', '🍛', '🥗'].map((emoji) => (
                    <button
                      type="button"
                      key={emoji}
                      onClick={() => setNewCatIcon(emoji)}
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-lg border cursor-pointer transition-colors ${
                        newCatIcon === emoji
                          ? 'bg-amber-500/10 border-amber-500 text-amber-600'
                          : 'bg-zinc-50 dark:bg-zinc-800 border-zinc-200 dark:border-zinc-700'
                      }`}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 cursor-pointer shadow-xs"
                >
                  Create Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminCategoriesView;

