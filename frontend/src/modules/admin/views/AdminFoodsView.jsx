import React, { useState, useEffect } from 'react';
import {
  UtensilsCrossed,
  Search,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  Filter,
  RefreshCw,
  Sparkles,
  Plus,
  Trash2,
  Edit2,
  X,
  Clock,
  Flame,
  Store,
  Tag,
  IndianRupee,
} from 'lucide-react';
import { adminService } from '../services/adminService';
import { errorMessage } from '@/modules/restaurant/api/client';

export function AdminFoodsView() {
  const [foods, setFoods] = useState([]);
  const [restaurants, setRestaurants] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [cafeFilter, setCafeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [dietaryFilter, setDietaryFilter] = useState('all'); // 'all' | 'veg' | 'nonveg'
  const [stockFilter, setStockFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [actionNotice, setActionNotice] = useState('');

  // Add / Edit Modal state
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState(null); // null = adding new
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    cafe_id: '',
    category: 'Burgers',
    price: '',
    is_veg: true,
    prep_time_mins: 12,
    spice_level: 'Medium',
    image_url: '',
    is_available: true,
  });

  const loadData = async () => {
    setLoading(true);
    const [foodsData, restData, catData] = await Promise.all([
      adminService.getFoods(),
      adminService.getRestaurants(),
      adminService.getCategories(),
    ]);
    setFoods(foodsData);
    setRestaurants(restData);
    setCategories(catData);
    setLoading(false);
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleToggleAvailability = async (foodId) => {
    try {
      const updated = await adminService.toggleFoodAvailability(foodId);
      setFoods((prev) =>
        prev.map((f) => (f.id === foodId ? { ...f, is_available: updated.is_available } : f))
      );
      showNotice(`${updated.name} is now ${updated.is_available ? 'Available' : 'Marked Sold Out'}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleApproveFood = async (foodId) => {
    try {
      const updated = await adminService.approveFood(foodId);
      setFoods((prev) => prev.map((f) => (f.id === foodId ? { ...f, status: 'approved' } : f)));
      showNotice(`Approved ${updated.name} for live diner menus!`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const handleDeleteFood = async (foodId, name) => {
    if (!window.confirm(`Delete "${name}" from platform menu catalog?`)) return;
    try {
      await adminService.deleteFood(foodId);
      setFoods((prev) => prev.filter((f) => f.id !== foodId));
      showNotice(`Deleted ${name}`);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const openAddModal = () => {
    setEditingItem(null);
    setFormData({
      name: '',
      description: '',
      cafe_id: restaurants[0]?.id || '',
      category: categories[0]?.name || 'Burgers',
      price: '',
      is_veg: true,
      prep_time_mins: 12,
      spice_level: 'Medium',
      image_url: '',
      is_available: true,
    });
    setShowItemModal(true);
  };

  const openEditModal = (food) => {
    setEditingItem(food);
    setFormData({
      name: food.name,
      description: food.description || '',
      cafe_id: food.cafe_id || restaurants[0]?.id || '',
      category: food.category,
      price: food.price,
      is_veg: food.is_veg,
      prep_time_mins: food.prep_time_mins || 12,
      spice_level: food.spice_level || 'Medium',
      image_url: food.image_url || '',
      is_available: food.is_available,
    });
    setShowItemModal(true);
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    if (!formData.name || !formData.price) {
      showNotice('Please fill dish name and price.');
      return;
    }
    if (!editingItem && !formData.cafe_id) {
      showNotice('Select the cafe this dish belongs to.');
      return;
    }

    const payload = { ...formData, price: parseFloat(formData.price) };
    try {
      if (editingItem) {
        const updated = await adminService.updateFood(editingItem.id, payload);
        setFoods((prev) => prev.map((f) => (f.id === editingItem.id ? { ...f, ...updated } : f)));
        showNotice(`Updated "${updated.name}" successfully!`);
      } else {
        const created = await adminService.addFood(payload);
        setFoods((prev) => [created, ...prev]);
        showNotice(`Created new recipe "${created.name}"!`);
      }
      setShowItemModal(false);
    } catch (err) {
      showNotice(errorMessage(err));
    }
  };

  const showNotice = (msg) => {
    setActionNotice(msg);
    setTimeout(() => setActionNotice(''), 3000);
  };

  const filtered = (foods || []).filter((f) => {
    if (!f) return false;
    const q = (searchQuery || '').toLowerCase().trim();
    const matchesSearch =
      !q ||
      (f.name && f.name.toLowerCase().includes(q)) ||
      (f.cafe_name && f.cafe_name.toLowerCase().includes(q)) ||
      (f.description && f.description.toLowerCase().includes(q)) ||
      (f.category && f.category.toLowerCase().includes(q));

    const matchesCafe = cafeFilter === 'all' || f.cafe_id === cafeFilter;
    const matchesCategory = categoryFilter === 'all' || f.category === categoryFilter;
    const matchesDietary =
      dietaryFilter === 'all'
        ? true
        : dietaryFilter === 'veg'
        ? f.is_veg
        : !f.is_veg;

    const matchesStock =
      stockFilter === 'all'
        ? true
        : stockFilter === 'in_stock'
        ? f.is_available
        : !f.is_available;

    const matchesStatus =
      statusFilter === 'all'
        ? true
        : statusFilter === 'approved'
        ? f.status === 'approved'
        : f.status === 'pending_approval';

    return (
      matchesSearch &&
      matchesCafe &&
      matchesCategory &&
      matchesDietary &&
      matchesStock &&
      matchesStatus
    );
  });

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
            Digital Menu Architecture
          </span>
          <h1 className="text-xl sm:text-2xl font-bold text-zinc-800 dark:text-zinc-100 tracking-tight">
            Food Catalog & Recipe Oversight
          </h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            Oversee dishes submitted by partner cafes, manage real-time table stock availability, and approve new recipes.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Add Food Item
          </button>
          <button
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Stats Summary Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Catalog Size</span>
          <p className="text-xl font-bold text-zinc-800 dark:text-zinc-100 mt-0.5">{foods.length}</p>
          <span className="text-[10px] text-zinc-400 font-medium">Across all partner cafes</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">In Stock Now</span>
          <p className="text-xl font-bold text-emerald-600 mt-0.5">
            {foods.filter((f) => f.is_available).length}
          </p>
          <span className="text-[10px] text-emerald-600/80 font-semibold">Live on diner QR menus</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Pure Veg Items</span>
          <p className="text-xl font-bold text-zinc-800 dark:text-zinc-100 mt-0.5">
            {foods.filter((f) => f.is_veg).length}
          </p>
          <span className="text-[10px] text-zinc-400 font-medium">Vegetarian selection</span>
        </div>
        <div className="p-4 rounded-2xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 shadow-2xs">
          <span className="text-[11px] font-bold uppercase text-zinc-400">Pending Review</span>
          <p className="text-xl font-bold text-amber-600 mt-0.5">
            {foods.filter((f) => f.status === 'pending_approval').length}
          </p>
          <span className="text-[10px] text-amber-600 font-semibold">Needs admin signoff</span>
        </div>
      </div>

      {/* Deep Filters Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 p-4 rounded-2xl shadow-xs space-y-3">
        {/* Row 1: Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search dish title, recipe description, cafe name..."
            className="w-full pl-9 pr-4 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 text-zinc-800 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-400"
          />
        </div>

        {/* Row 2: Selectors */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 pt-1">
          {/* Cafe Filter */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Store className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={cafeFilter}
              onChange={(e) => setCafeFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full truncate"
            >
              <option value="all">All Cafes</option>
              {restaurants.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </div>

          {/* Category Filter */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <Tag className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full truncate"
            >
              <option value="all">All Categories</option>
              {categories.map((c) => (
                <option key={c.id} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          {/* Dietary Veg/Non-Veg */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <select
              value={dietaryFilter}
              onChange={(e) => setDietaryFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
            >
              <option value="all">All Diets</option>
              <option value="veg">🟢 Pure Veg</option>
              <option value="nonveg">🔴 Non-Veg</option>
            </select>
          </div>

          {/* Stock Availability */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <select
              value={stockFilter}
              onChange={(e) => setStockFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
            >
              <option value="all">Stock: All</option>
              <option value="in_stock">In Stock Only</option>
              <option value="out_of_stock">Sold Out Only</option>
            </select>
          </div>

          {/* Approval Status */}
          <div className="flex items-center gap-1 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700/60 rounded-xl px-2.5 py-1.5 text-xs">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="bg-transparent text-xs font-medium text-zinc-700 dark:text-zinc-200 focus:outline-none cursor-pointer w-full"
            >
              <option value="all">Status: All</option>
              <option value="approved">Approved</option>
              <option value="pending">Pending Review</option>
            </select>
          </div>
        </div>
      </div>

      {/* Foods Table */}
      <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-2xl shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 dark:bg-zinc-800/50 border-b border-zinc-200/90 dark:border-zinc-800 text-[11px] font-bold uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-5 py-3.5">Recipe & Description</th>
                <th className="px-5 py-3.5">Cafe Branch</th>
                <th className="px-5 py-3.5">Category</th>
                <th className="px-5 py-3.5">Price</th>
                <th className="px-5 py-3.5">Prep & Spice</th>
                <th className="px-5 py-3.5">Approval</th>
                <th className="px-5 py-3.5">Live Stock</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/60">
              {filtered.map((food) => {
                const isPending = food.status === 'pending_approval';
                return (
                  <tr
                    key={food.id}
                    className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                  >
                    {/* Item & Description */}
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-3">
                        <img
                          src={food.image_url}
                          alt={food.name}
                          className="w-11 h-11 rounded-xl object-cover border border-zinc-200 dark:border-zinc-700 shrink-0"
                          onError={(e) => {
                            e.target.src =
                              'https://images.unsplash.com/photo-1546069901-ba9599a7e63c?w=400&auto=format&fit=crop&q=80';
                          }}
                        />
                        <div className="max-w-[260px]">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                                food.is_veg ? 'bg-emerald-500' : 'bg-rose-500'
                              }`}
                              title={food.is_veg ? 'Pure Veg' : 'Non-Veg'}
                            />
                            <p className="font-bold text-zinc-800 dark:text-zinc-100 leading-tight">
                              {food.name}
                            </p>
                          </div>
                          {food.description && (
                            <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                              {food.description}
                            </p>
                          )}
                          {food.badges && food.badges.length > 0 && (
                            <div className="flex gap-1 mt-1">
                              {food.badges.map((b) => (
                                <span
                                  key={b}
                                  className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 border border-amber-200/60"
                                >
                                  {b}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    {/* Restaurant */}
                    <td className="px-5 py-3.5">
                      <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                        {food.cafe_name}
                      </span>
                    </td>

                    {/* Category */}
                    <td className="px-5 py-3.5">
                      <span className="px-2 py-0.5 rounded-md bg-zinc-100 dark:bg-zinc-800 text-[11px] font-semibold text-zinc-600 dark:text-zinc-300">
                        {food.category}
                      </span>
                    </td>

                    {/* Price */}
                    <td className="px-5 py-3.5">
                      <div>
                        <span className="font-bold text-zinc-800 dark:text-zinc-100">
                          ₹{food.price.toFixed(2)}
                        </span>
                        <p className="text-[10px] text-zinc-400">{food.orders_count || 0} sold</p>
                      </div>
                    </td>

                    {/* Prep & Spice */}
                    <td className="px-5 py-3.5">
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1 text-[11px] text-zinc-500">
                          <Clock className="w-3 h-3 text-zinc-400" />
                          <span>{food.prep_time_mins || 12} mins</span>
                        </div>
                        <span className="text-[10px] text-zinc-400">{food.spice_level || 'Mild'}</span>
                      </div>
                    </td>

                    {/* Approval */}
                    <td className="px-5 py-3.5">
                      {isPending ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800">
                          <AlertCircle className="w-3 h-3" />
                          Pending Review
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800">
                          <CheckCircle2 className="w-3 h-3" />
                          Approved
                        </span>
                      )}
                    </td>

                    {/* Live Stock Toggle */}
                    <td className="px-5 py-3.5">
                      <button
                        onClick={() => handleToggleAvailability(food.id)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors cursor-pointer ${
                          food.is_available
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-400'
                            : 'bg-zinc-100 text-zinc-500 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400'
                        }`}
                      >
                        {food.is_available ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
                        {food.is_available ? 'In Stock' : 'Sold Out'}
                      </button>
                    </td>

                    {/* Actions */}
                    <td className="px-5 py-3.5 text-right">
                      <div className="flex items-center justify-end gap-1.5">
                        {isPending && (
                          <button
                            onClick={() => handleApproveFood(food.id)}
                            className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition-colors cursor-pointer"
                          >
                            Approve
                          </button>
                        )}
                        <button
                          onClick={() => openEditModal(food)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
                          title="Edit recipe & price"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteFood(food.id, food.name)}
                          className="p-1.5 rounded-lg text-zinc-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title="Delete dish"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {filtered.length === 0 && (
            <div className="p-8 text-center text-zinc-400 text-xs">
              No dishes found matching the current filter combination.
            </div>
          )}
        </div>
      </div>

      {/* MODAL: Add / Edit Food Recipe */}
      {showItemModal && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-4 sm:p-6 w-full max-w-xl shadow-2xl animate-in zoom-in-95 duration-150 my-auto max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
              <div>
                <h3 className="text-base font-bold text-zinc-800 dark:text-zinc-100">
                  {editingItem ? `Edit Recipe: ${editingItem.name}` : 'Add New Food Item'}
                </h3>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Configure dish pricing, prep time, spice profile, and cafe assignment.
                </p>
              </div>
              <button
                onClick={() => setShowItemModal(false)}
                className="p-1.5 rounded-xl text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} className="space-y-4 pt-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Dish Name */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Dish Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. Truffle Mushroom Risotto"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Selling Price */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Selling Price (₹) *
                  </label>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    required
                    value={formData.price}
                    onChange={(e) => setFormData({ ...formData, price: e.target.value })}
                    placeholder="e.g. 299"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                {/* Cafe Assignment */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Cafe Branch *
                  </label>
                  <select
                    value={formData.cafe_id}
                    onChange={(e) => setFormData({ ...formData, cafe_id: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    {restaurants.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Category */}
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Category *
                  </label>
                  <select
                    value={formData.category}
                    onChange={(e) => setFormData({ ...formData, category: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    {categories.map((c) => (
                      <option key={c.id} value={c.name}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Description */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Description & Ingredients
                </label>
                <textarea
                  rows={2}
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  placeholder="Tell diners what makes this dish delicious, spice notes, key toppings..."
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 resize-none"
                />
              </div>

              {/* Dietary, Prep Time, Spice Level */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Dietary Type
                  </label>
                  <select
                    value={formData.is_veg ? 'veg' : 'nonveg'}
                    onChange={(e) => setFormData({ ...formData, is_veg: e.target.value === 'veg' })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    <option value="veg">🟢 Pure Veg</option>
                    <option value="nonveg">🔴 Non-Veg</option>
                  </select>
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Prep Time (Minutes)
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="90"
                    value={formData.prep_time_mins}
                    onChange={(e) => setFormData({ ...formData, prep_time_mins: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                    Spice Level
                  </label>
                  <select
                    value={formData.spice_level}
                    onChange={(e) => setFormData({ ...formData, spice_level: e.target.value })}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400 cursor-pointer"
                  >
                    <option value="Mild">Mild / Zero Chili</option>
                    <option value="Medium">Medium Spiced</option>
                    <option value="Spicy">Hot & Spicy 🔥</option>
                  </select>
                </div>
              </div>

              {/* Image URL */}
              <div>
                <label className="text-[11px] font-bold uppercase tracking-wider text-zinc-500 block mb-1">
                  Food Photo URL
                </label>
                <input
                  type="url"
                  value={formData.image_url}
                  onChange={(e) => setFormData({ ...formData, image_url: e.target.value })}
                  placeholder="https://images.unsplash.com/..."
                  className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-100 focus:outline-none focus:border-zinc-400"
                />
              </div>

              {/* Submit Buttons */}
              <div className="flex justify-end gap-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => setShowItemModal(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-zinc-800 hover:bg-zinc-700 text-white dark:bg-zinc-100 dark:text-zinc-900 shadow-xs cursor-pointer"
                >
                  {editingItem ? 'Save Recipe Changes' : 'Publish Dish to Menu'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminFoodsView;
