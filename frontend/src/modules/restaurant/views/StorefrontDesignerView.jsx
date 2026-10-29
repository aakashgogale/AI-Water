import React, { useState } from 'react';
import {
  Palette,
  Sparkles,
  Plus,
  Trash2,
  Pencil,
  Eye,
  RefreshCw,
  Check,
  ExternalLink,
  Layers,
  Image as ImageIcon,
  Tag,
  Sliders,
  Smartphone,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Utensils,
  Flame,
  Clock,
  ArrowRight,
  ChevronRight,
  ChevronLeft,
  Wifi,
  Phone,
  Copy,
  ShoppingBag,
  MapPin,
  Search,
  Star,
  Info,
  QrCode,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import {
  useStorefrontConfig,
  DEFAULT_STOREFRONT_CONFIG,
} from '@/shared/services/storefrontConfig';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

const PRESET_THEMES = [
  {
    id: 'artisan-bistro',
    name: 'Artisan Bistro & Burger Bar',
    desc: 'Warm golden amber, high contrast feast banners, gourmet burger combos.',
    color: 'amber',
    accentHex: '#f59e0b',
    brandName: 'The Good Food House',
    tagline: 'Great food. Better moments.',
    heroImage: '/assets/food_feast_promo_banner.jpg',
    ticker: '🎉 Flat 20% OFF on all gourmet mocktails & burgers! Use code TASTE20',
  },
  {
    id: 'fresh-emerald',
    name: 'Green Leaf & Healthy Cafe',
    desc: 'Vibrant emerald, salads, sourdough sandwiches & cold-pressed juices.',
    color: 'emerald',
    accentHex: '#10b981',
    brandName: 'The Green Fork Cafe',
    tagline: '100% Organic, Crisp & Fresh.',
    heroImage: '/assets/restaurant_hero_banner.jpg',
    ticker: '🌿 Farm-to-Table Specials: Free detox smoothie on orders above ₹399!',
  },
  {
    id: 'desi-street',
    name: 'Desi Street Food & Chaat Hub',
    desc: 'Spicy crimson rose, spicy Mumbai bhelpuri, papdi chaat & soya chaap.',
    color: 'rose',
    accentHex: '#f43f5e',
    brandName: 'Chaat Chatore Express',
    tagline: 'Asli Desi Swad, Har Bite Mein!',
    heroImage: '/assets/categories/bhelpuri.jpg',
    ticker: '🌶️ Unlimited Pani Puri festival this weekend! Only ₹99 per person.',
  },
  {
    id: 'fine-indigo',
    name: 'Midnight Luxury Bistro & Bar',
    desc: 'Deep royal indigo, artisan stone-baked pizzas, creamy pastas & cocktails.',
    color: 'indigo',
    accentHex: '#6366f1',
    brandName: 'Aura Artisan Lounge',
    tagline: 'Elevated Culinary Craft & Libations.',
    heroImage: '/assets/food_feast_promo_banner.jpg',
    ticker: '🍸 Twilight Happy Hours: 1+1 on all handcrafted mocktails till 8 PM.',
  },
];

const PRESET_BANNER_IMAGES = [
  { label: 'Feast Platter Promo', url: '/assets/food_feast_promo_banner.jpg' },
  { label: 'Cafe Counter & Table', url: '/assets/restaurant_hero_banner.jpg' },
  { label: 'Artisan Burger', url: '/assets/categories/burger.jpg' },
  { label: 'Mumbai Street Bhelpuri', url: '/assets/categories/bhelpuri.jpg' },
  { label: 'Tandoori Soya Chaap', url: '/assets/categories/chaap.jpg' },
  { label: 'Chatpati Chaat Bowl', url: '/assets/categories/chatpati_chat.jpg' },
  {
    label: 'Stone-Baked Pizza',
    url: 'https://images.unsplash.com/photo-1513104890138-7c749659a591?w=800&auto=format&fit=crop&q=80',
  },
  {
    label: 'Creamy Pasta Bowl',
    url: 'https://images.unsplash.com/photo-1621996346565-e3d5d62817d2?w=800&auto=format&fit=crop&q=80',
  },
];

export function StorefrontDesignerView() {
  const { config, updateConfig, resetToDefaults } = useStorefrontConfig();

  // Active Design Tab
  const [activeTab, setActiveTab] = useState('branding'); // 'branding' | 'banners' | 'sections' | 'categories' | 'combos' | 'presets'
  const [previewScreen, setPreviewScreen] = useState('home'); // 'home' | 'menu' | 'welcome'
  const [saveToast, setSaveToast] = useState('');
  const [showQrModal, setShowQrModal] = useState(false);

  // Banner editing state
  const [editingBannerId, setEditingBannerId] = useState(null);
  const [bannerForm, setBannerForm] = useState({
    title: '',
    subtitle: '',
    badge: '',
    code: '',
    extra: '',
    imageUrl: '/assets/food_feast_promo_banner.jpg',
    isActive: true,
  });
  const [showAddBannerModal, setShowAddBannerModal] = useState(false);

  // Category editing state
  const [editingCatId, setEditingCatId] = useState(null);
  const [newCatLabel, setNewCatLabel] = useState('');
  const [newCatImage, setNewCatImage] = useState('');

  const triggerToast = (msg) => {
    setSaveToast(msg);
    setTimeout(() => setSaveToast(''), 3000);
  };

  // 1. Branding Handlers
  const handleBrandChange = (field, val) => {
    updateConfig({ [field]: val });
  };

  const handleAnnouncementChange = (field, val) => {
    updateConfig((prev) => ({
      ...prev,
      announcement: {
        ...prev.announcement,
        [field]: val,
      },
    }));
  };

  const handleSectionToggle = (sectionKey) => {
    updateConfig((prev) => ({
      ...prev,
      sections: {
        ...prev.sections,
        [sectionKey]: !prev.sections[sectionKey],
      },
    }));
    triggerToast('Updated section visibility live!');
  };

  // 2. Banner Handlers
  const handleSaveBanner = () => {
    if (!bannerForm.title.trim()) return;

    if (editingBannerId) {
      updateConfig((prev) => ({
        ...prev,
        banners: prev.banners.map((b) => (b.id === editingBannerId ? { ...b, ...bannerForm } : b)),
      }));
      setEditingBannerId(null);
      triggerToast('Promo banner updated!');
    } else {
      const newBanner = {
        ...bannerForm,
        id: `banner-${Date.now()}`,
      };
      updateConfig((prev) => ({
        ...prev,
        banners: [...prev.banners, newBanner],
      }));
      setShowAddBannerModal(false);
      triggerToast('New promo banner added to User Web!');
    }
  };

  const handleDeleteBanner = (bannerId) => {
    updateConfig((prev) => ({
      ...prev,
      banners: prev.banners.filter((b) => b.id !== bannerId),
    }));
    triggerToast('Promo banner removed.');
  };

  const handleToggleBannerActive = (bannerId) => {
    updateConfig((prev) => ({
      ...prev,
      banners: prev.banners.map((b) =>
        b.id === bannerId ? { ...b, isActive: !b.isActive } : b
      ),
    }));
  };

  // 3. Category Handlers
  const handleToggleCategoryVisibility = (catId) => {
    updateConfig((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId ? { ...c, isVisible: !c.isVisible } : c
      ),
    }));
  };

  const handleUpdateCategoryLabel = (catId, newLabel) => {
    updateConfig((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === catId ? { ...c, label: newLabel } : c
      ),
    }));
  };

  const handleAddCategory = () => {
    if (!newCatLabel.trim()) return;
    const newCat = {
      id: `cat-${Date.now()}`,
      label: newCatLabel.trim(),
      image: newCatImage.trim() || '/assets/categories/burger.jpg',
      description: 'Handcrafted delight',
      isVisible: true,
    };
    updateConfig((prev) => ({
      ...prev,
      categories: [...prev.categories, newCat],
    }));
    setNewCatLabel('');
    setNewCatImage('');
    triggerToast(`Added category "${newCat.label}" to User Web!`);
  };

  // 4. Special Combo Handlers
  const handleComboChange = (field, val) => {
    updateConfig((prev) => ({
      ...prev,
      specialCombo: {
        ...prev.specialCombo,
        [field]: val,
      },
    }));
  };

  // 5. Preset Applied
  const handleApplyPreset = (preset) => {
    updateConfig((prev) => ({
      ...prev,
      brandName: preset.brandName,
      tagline: preset.tagline,
      themeColor: preset.color,
      announcement: {
        ...prev.announcement,
        text: preset.ticker,
        bgColor: preset.color,
      },
      banners: prev.banners.map((b, i) =>
        i === 0 ? { ...b, imageUrl: preset.heroImage } : b
      ),
    }));
    triggerToast(`Applied "${preset.name}" preset theme!`);
  };

  // Theme Color Accents
  const themeColors = [
    { id: 'amber', name: 'Warm Amber', bg: 'bg-amber-500', ring: 'ring-amber-500' },
    { id: 'emerald', name: 'Fresh Emerald', bg: 'bg-emerald-500', ring: 'ring-emerald-500' },
    { id: 'rose', name: 'Crimson Rose', bg: 'bg-rose-500', ring: 'ring-rose-500' },
    { id: 'indigo', name: 'Royal Indigo', bg: 'bg-indigo-500', ring: 'ring-indigo-500' },
    { id: 'violet', name: 'Deep Violet', bg: 'bg-violet-500', ring: 'ring-violet-500' },
    { id: 'dark', name: 'Midnight Charcoal', bg: 'bg-zinc-900', ring: 'ring-zinc-900' },
  ];

  return (
    <div className="space-y-6 max-w-[1700px] mx-auto pb-16">
      {/* Toast Notice */}
      {saveToast && (
        <div className="fixed bottom-6 right-6 z-50 bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2 text-xs font-semibold animate-in fade-in slide-in-from-bottom-2 duration-200">
          <Sparkles className="w-4 h-4 text-amber-400" />
          <span>{saveToast}</span>
        </div>
      )}

      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-zinc-200 dark:border-zinc-800 pb-5">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10px] font-extrabold uppercase tracking-widest text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800 px-2 py-0.5 rounded-md">
              LIVE CUSTOMIZER STUDIO
            </span>
            <span className="text-xs text-zinc-400">• Dynamic User Storefront Engine</span>
          </div>
          <h1 className="text-2xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight mt-1 flex items-center gap-2">
            <span>Storefront & User Web Designer</span>
          </h1>
          <p className="text-xs text-zinc-500 dark:text-zinc-400 mt-1 max-w-2xl">
            Design your customer's ordering experience. Customize your hero banners, promotional coupons, category bubbles, food combo showcases, announcement ticker, and brand aesthetics. All changes sync dynamically with your diner QR scans.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <button
            onClick={() => {
              resetToDefaults();
              triggerToast('Reset to original default theme.');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-zinc-400" />
            <span>Reset Defaults</span>
          </button>

          <button
            type="button"
            onClick={() => setShowQrModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition active:scale-95 cursor-pointer"
          >
            <QrCode className="w-3.5 h-3.5" />
            <span>Generate Live QR Standee</span>
          </button>

          <a
            href="/user/home"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-zinc-950 shadow-xs transition active:scale-95 cursor-pointer"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>View Live Customer Web ↗</span>
          </a>
        </div>
      </div>

      {/* Main Dual-Pane Studio Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Studio Controls (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Navigation Tabs */}
          <div className="flex items-center gap-1 bg-zinc-100 dark:bg-zinc-800/80 p-1.5 rounded-2xl overflow-x-auto no-scrollbar border border-zinc-200/80 dark:border-zinc-700/60">
            <button
              type="button"
              onClick={() => setActiveTab('branding')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'branding'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <Palette className="w-3.5 h-3.5" />
              <span>Brand & Theme</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('banners')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'banners'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <ImageIcon className="w-3.5 h-3.5" />
              <span>Promo Banners ({config.banners.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('combos')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'combos'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <Utensils className="w-3.5 h-3.5" />
              <span>Featured Combos</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('categories')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'categories'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Category Bubbles</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sections')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'sections'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Component Toggles</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('presets')}
              className={cn(
                'flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer',
                activeTab === 'presets'
                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-white shadow-xs'
                  : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900'
              )}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>1-Click Presets</span>
            </button>

            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 transition whitespace-nowrap cursor-pointer border border-emerald-200 dark:border-emerald-800/60"
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>QR Standee Generator</span>
            </button>
          </div>

          {/* TAB 1: BRANDING & THEME */}
          {activeTab === 'branding' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                  Storefront Branding & Visual Aesthetics
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Set your restaurant's digital storefront name, theme color palette, curvature style, and top marquee notice.
                </p>
              </div>

              {/* Brand Name & Tagline */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Restaurant Brand Name
                  </label>
                  <input
                    type="text"
                    value={config.brandName}
                    onChange={(e) => handleBrandChange('brandName', e.target.value)}
                    placeholder="e.g. The Good Food House"
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 font-semibold focus:outline-none focus:border-amber-500"
                  />
                  <span className="text-[10px] text-zinc-400">Displayed on user header, table card & checkout</span>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Slogan / Tagline
                  </label>
                  <input
                    type="text"
                    value={config.tagline}
                    onChange={(e) => handleBrandChange('tagline', e.target.value)}
                    placeholder="e.g. Great food. Better moments."
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                  />
                  <span className="text-[10px] text-zinc-400">Appears under brand name on welcome screen</span>
                </div>
              </div>

              {/* Accent Theme Colors */}
              <div className="space-y-2">
                <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                  Primary Theme Color Palette
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {themeColors.map((color) => {
                    const isSelected = config.themeColor === color.id;
                    return (
                      <button
                        key={color.id}
                        type="button"
                        onClick={() => handleBrandChange('themeColor', color.id)}
                        className={cn(
                          'flex items-center gap-2.5 p-2.5 rounded-xl border text-xs font-semibold transition cursor-pointer text-left',
                          isSelected
                            ? 'border-zinc-900 bg-zinc-50 dark:border-white dark:bg-zinc-800/80 shadow-xs'
                            : 'border-zinc-200/80 dark:border-zinc-800 hover:border-zinc-300'
                        )}
                      >
                        <span className={cn('w-4 h-4 rounded-full shrink-0 shadow-xs', color.bg)} />
                        <span className="truncate">{color.name}</span>
                        {isSelected && <Check className="w-3.5 h-3.5 ml-auto text-emerald-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Hero Banner Curve Style */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Hero Bottom Curve Style
                  </label>
                  <select
                    value={config.heroCurve || 'curved'}
                    onChange={(e) => handleBrandChange('heroCurve', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
                  >
                    <option value="curved">Pronounced Organic Curve (3rem radius)</option>
                    <option value="soft">Modern Rounded Pill (1.5rem radius)</option>
                    <option value="sharp">Full Bleed Flush (Square edge)</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Hero Photography Height
                  </label>
                  <select
                    value={config.heroHeight || 'standard'}
                    onChange={(e) => handleBrandChange('heroHeight', e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 focus:outline-none cursor-pointer"
                  >
                    <option value="standard">Standard Height (h-80 / 320px)</option>
                    <option value="tall">Expansive Showcase (h-96 / 384px)</option>
                    <option value="compact">Compact Minimalist (h-64 / 256px)</option>
                  </select>
                </div>
              </div>

              {/* Announcement Marquee Ticker */}
              <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-xs font-bold text-zinc-900 dark:text-zinc-100 block">
                      Top Announcement Marquee Ticker
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      Displays a pulsating flash deal banner right above your menu.
                    </span>
                  </div>
                  <label className="relative inline-flex items-center cursor-pointer">
                    <input
                      type="checkbox"
                      checked={config.announcement?.enabled ?? true}
                      onChange={(e) => handleAnnouncementChange('enabled', e.target.checked)}
                      className="sr-only peer"
                    />
                    <div className="w-9 h-5 bg-zinc-300 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                  </label>
                </div>

                {config.announcement?.enabled && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 pt-2">
                    <div className="sm:col-span-4 space-y-1">
                      <span className="text-[10px] uppercase font-bold text-zinc-400">Badge Text</span>
                      <input
                        type="text"
                        value={config.announcement?.badge || 'FLASH OFFER'}
                        onChange={(e) => handleAnnouncementChange('badge', e.target.value)}
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-bold"
                      />
                    </div>
                    <div className="sm:col-span-8 space-y-1">
                      <span className="text-[10px] uppercase font-bold text-zinc-400">Announcement Copy</span>
                      <input
                        type="text"
                        value={config.announcement?.text || ''}
                        onChange={(e) => handleAnnouncementChange('text', e.target.value)}
                        placeholder="e.g. Flat 20% off on all mocktails!"
                        className="w-full px-3 py-1.5 text-xs rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700"
                      />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: HERO PROMO BANNERS */}
          {activeTab === 'banners' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <div>
                  <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                    Hero Promo Banners & Discounts Carousel
                  </h3>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Manage rotating high-resolution festival offers, coupons, BOGO deals, and food photography slides.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setEditingBannerId(null);
                    setBannerForm({
                      title: 'FLAT 25% OFF',
                      subtitle: 'Savor our signature gourmet treats today',
                      badge: 'TODAY SPECIAL',
                      code: 'FEAST25',
                      extra: 'Valid on all dine-in orders',
                      imageUrl: '/assets/food_feast_promo_banner.jpg',
                      isActive: true,
                    });
                    setShowAddBannerModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 hover:bg-zinc-800 transition shadow-xs cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add New Banner</span>
                </button>
              </div>

              {/* Banners List */}
              <div className="space-y-3.5">
                {config.banners.map((banner, index) => (
                  <div
                    key={banner.id}
                    className="p-4 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-850/40 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 transition flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-16 h-16 rounded-xl overflow-hidden bg-zinc-900 shrink-0 border border-zinc-200 dark:border-zinc-700 relative">
                        <img
                          src={banner.imageUrl}
                          alt={banner.title}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute top-1 left-1 bg-black/60 backdrop-blur-xs text-white text-[9px] font-bold px-1.5 py-0.2 rounded">
                          #{index + 1}
                        </span>
                      </div>

                      <div className="min-w-0 space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[9px] font-extrabold uppercase bg-amber-400 text-zinc-950 px-2 py-0.2 rounded-full">
                            {banner.badge}
                          </span>
                          <span className="text-[10px] font-mono font-bold text-zinc-600 dark:text-zinc-300 bg-zinc-200/60 dark:bg-zinc-700/60 px-1.5 py-0.2 rounded">
                            CODE: {banner.code}
                          </span>
                        </div>
                        <h4 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                          {banner.title}
                        </h4>
                        <p className="text-[11px] text-zinc-500 truncate">{banner.subtitle}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-200/60 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => handleToggleBannerActive(banner.id)}
                        className={cn(
                          'text-[10px] font-bold px-2.5 py-1 rounded-lg border transition cursor-pointer',
                          banner.isActive
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300'
                            : 'bg-zinc-200/50 text-zinc-500 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-400'
                        )}
                      >
                        {banner.isActive ? 'Active on Web' : 'Hidden'}
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEditingBannerId(banner.id);
                          setBannerForm({
                            title: banner.title,
                            subtitle: banner.subtitle,
                            badge: banner.badge,
                            code: banner.code,
                            extra: banner.extra || '',
                            imageUrl: banner.imageUrl,
                            isActive: banner.isActive,
                          });
                          setShowAddBannerModal(true);
                        }}
                        className="p-1.5 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 dark:hover:bg-zinc-700 transition cursor-pointer"
                        title="Edit Banner"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteBanner(banner.id)}
                        className="p-1.5 rounded-lg text-rose-500 hover:text-rose-700 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                        title="Delete Banner"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Add / Edit Banner Modal Dialog */}
              {showAddBannerModal && (
                <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 rounded-3xl p-6 w-full max-w-lg shadow-2xl space-y-4 animate-in zoom-in-95">
                    <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                      <h4 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                        {editingBannerId ? 'Edit Promo Banner' : 'Create New Promo Banner'}
                      </h4>
                      <button
                        onClick={() => setShowAddBannerModal(false)}
                        className="text-zinc-400 hover:text-zinc-600 text-xs font-bold cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>

                    <div className="space-y-3 text-xs">
                      <div>
                        <label className="font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Offer Headline (Big Bold Title)
                        </label>
                        <input
                          type="text"
                          value={bannerForm.title}
                          onChange={(e) => setBannerForm({ ...bannerForm, title: e.target.value })}
                          placeholder="e.g. FLAT 30% OFF or BUY 1 GET 1"
                          className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-extrabold"
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label className="font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                            Offer Badge
                          </label>
                          <input
                            type="text"
                            value={bannerForm.badge}
                            onChange={(e) => setBannerForm({ ...bannerForm, badge: e.target.value })}
                            placeholder="e.g. SPECIAL OFFER"
                            className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 uppercase"
                          />
                        </div>
                        <div>
                          <label className="font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                            Promo Coupon Code
                          </label>
                          <input
                            type="text"
                            value={bannerForm.code}
                            onChange={(e) => setBannerForm({ ...bannerForm, code: e.target.value })}
                            placeholder="e.g. TASTE30"
                            className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 uppercase font-mono font-bold"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Subtitle & Terms
                        </label>
                        <input
                          type="text"
                          value={bannerForm.subtitle}
                          onChange={(e) => setBannerForm({ ...bannerForm, subtitle: e.target.value })}
                          placeholder="e.g. Delicious feast for every celebration"
                          className="w-full px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700"
                        />
                      </div>

                      {/* Image Picker */}
                      <div>
                        <label className="font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Select Banner Food Photograph
                        </label>
                        <div className="grid grid-cols-4 gap-2 mb-2">
                          {PRESET_BANNER_IMAGES.map((img, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setBannerForm({ ...bannerForm, imageUrl: img.url })}
                              className={cn(
                                'h-14 rounded-lg overflow-hidden border-2 relative cursor-pointer',
                                bannerForm.imageUrl === img.url
                                  ? 'border-amber-500 ring-2 ring-amber-500/30'
                                  : 'border-zinc-200 dark:border-zinc-700 opacity-70 hover:opacity-100'
                              )}
                            >
                              <img src={img.url} alt={img.label} className="w-full h-full object-cover" />
                            </button>
                          ))}
                        </div>
                        <input
                          type="text"
                          value={bannerForm.imageUrl}
                          onChange={(e) => setBannerForm({ ...bannerForm, imageUrl: e.target.value })}
                          placeholder="Or paste external custom image URL"
                          className="w-full px-3 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-[11px]"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-zinc-100 dark:border-zinc-800">
                      <button
                        type="button"
                        onClick={() => setShowAddBannerModal(false)}
                        className="px-4 py-2 rounded-xl text-xs font-semibold text-zinc-500 hover:text-zinc-800"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={handleSaveBanner}
                        className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-500 text-zinc-950 hover:bg-amber-600 shadow-xs cursor-pointer"
                      >
                        Save & Apply Banner ✓
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: FEATURED COMBOS & FOOD SHOWCASE */}
          {activeTab === 'combos' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                  Today's Special & Featured Food Showcase
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Highlight your chef's signature food combos, promotional bundles, and bestseller dishes prominently on the customer homepage.
                </p>
              </div>

              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Combo Display Name
                    </label>
                    <input
                      type="text"
                      value={config.specialCombo?.name || ''}
                      onChange={(e) => handleComboChange('name', e.target.value)}
                      placeholder="e.g. Chef's Signature Feast Combo"
                      className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-bold"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Discount Badge Tag
                    </label>
                    <input
                      type="text"
                      value={config.specialCombo?.badge || ''}
                      onChange={(e) => handleComboChange('badge', e.target.value)}
                      placeholder="e.g. SAVE ₹120 TODAY"
                      className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 uppercase"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Offer Price (₹)
                    </label>
                    <input
                      type="number"
                      value={config.specialCombo?.price || 249}
                      onChange={(e) => handleComboChange('price', Number(e.target.value))}
                      className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono font-bold"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                      Original MRP (₹)
                    </label>
                    <input
                      type="number"
                      value={config.specialCombo?.originalPrice || 369}
                      onChange={(e) => handleComboChange('originalPrice', Number(e.target.value))}
                      className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono"
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Combo Food Description
                  </label>
                  <textarea
                    rows={2}
                    value={config.specialCombo?.description || ''}
                    onChange={(e) => handleComboChange('description', e.target.value)}
                    placeholder="e.g. Juicy artisanal burger + seasoned crispy French fries + chilled beverage."
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300">
                    Food Image URL
                  </label>
                  <input
                    type="text"
                    value={config.specialCombo?.image || ''}
                    onChange={(e) => handleComboChange('image', e.target.value)}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: CATEGORY BUBBLES CAROUSEL */}
          {activeTab === 'categories' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                  Circular Category Bubbles Bar
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Control which category dish bubbles appear on the top horizontal scrolling bar. Rename labels, toggle visibility, and add custom categories.
                </p>
              </div>

              {/* Add New Category Quick Bar */}
              <div className="p-3.5 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/80 dark:border-zinc-700/60 flex flex-col sm:flex-row items-center gap-2.5">
                <input
                  type="text"
                  placeholder="New category name (e.g. Sizzlers, Shakes)..."
                  value={newCatLabel}
                  onChange={(e) => setNewCatLabel(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 w-full"
                />
                <input
                  type="text"
                  placeholder="Optional image URL..."
                  value={newCatImage}
                  onChange={(e) => setNewCatImage(e.target.value)}
                  className="flex-1 px-3 py-1.5 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 w-full"
                />
                <button
                  type="button"
                  onClick={handleAddCategory}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-bold bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 shrink-0 cursor-pointer w-full sm:w-auto"
                >
                  + Add Category
                </button>
              </div>

              {/* Categories Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {config.categories.map((cat) => (
                  <div
                    key={cat.id}
                    className="p-3 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex items-center justify-between gap-3 shadow-2xs"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-100 border border-zinc-200 shrink-0">
                        <img
                          src={cat.image}
                          alt={cat.label}
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.target.src = '/assets/food_feast_promo_banner.jpg';
                          }}
                        />
                      </div>
                      <div className="min-w-0">
                        {editingCatId === cat.id ? (
                          <input
                            type="text"
                            defaultValue={cat.label}
                            onBlur={(e) => {
                              handleUpdateCategoryLabel(cat.id, e.target.value);
                              setEditingCatId(null);
                            }}
                            autoFocus
                            className="text-xs font-bold text-zinc-900 dark:text-zinc-100 border-b border-amber-500 bg-transparent focus:outline-none"
                          />
                        ) : (
                          <p className="text-xs font-bold text-zinc-900 dark:text-zinc-100 truncate">
                            {cat.label}
                          </p>
                        )}
                        <span className="text-[10px] text-zinc-400 block truncate">
                          {cat.description || 'Category Item'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setEditingCatId(cat.id)}
                        className="p-1 rounded text-zinc-400 hover:text-zinc-700"
                        title="Rename"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleCategoryVisibility(cat.id)}
                        className={cn(
                          'text-[10px] font-bold px-2 py-0.5 rounded-md border transition cursor-pointer',
                          cat.isVisible !== false
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-zinc-100 text-zinc-400 border-zinc-200'
                        )}
                      >
                        {cat.isVisible !== false ? 'Shown' : 'Hidden'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 5: COMPONENT & SECTION TOGGLES */}
          {activeTab === 'sections' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                  Storefront Component Visibility Toggles
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Turn customer-facing sections on or off with instant live reactivity.
                </p>
              </div>

              <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {[
                  {
                    key: 'showHeroBanner',
                    title: 'Hero Promotional Photography Banner',
                    desc: 'Full-bleed rotating festival promo banner with curved bottom.',
                  },
                  {
                    key: 'showAnnouncementTicker',
                    title: 'Top Flash Deal Announcement Marquee',
                    desc: 'Notice ticker above the menu with custom promo announcements.',
                  },
                  {
                    key: 'showCategoryBubbles',
                    title: 'Circular Category Dishes Carousel',
                    desc: 'Horizontal scroll of circular food avatars (Bhelpuri, Burger, Chaap).',
                  },
                  {
                    key: 'showSpecialCombo',
                    title: "Today's Special Combo Showcase",
                    desc: 'Special Chef discount combo card with 1-click add to cart.',
                  },
                  {
                    key: 'showPopularItems',
                    title: 'Popular Items & Bestseller List',
                    desc: 'Displays the trending and top ordered dishes of your cafe.',
                  },
                  {
                    key: 'showDietaryFilterBar',
                    title: 'Veg / Non-Veg Quick Dietary Filter',
                    desc: 'Lets diners filter the whole menu by Pure Veg, Non-Veg, or All.',
                  },
                  {
                    key: 'showPrepTimes',
                    title: 'Kitchen Preparation Time Badges (⏱ 12-15m)',
                    desc: 'Displays estimated preparation time on dish cards.',
                  },
                  {
                    key: 'showVegToggleInHero',
                    title: 'Pure Veg Switch in Hero Header',
                    desc: 'Instant green Pure Veg toggle button inside the top banner bar.',
                  },
                ].map((item) => (
                  <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                    <div>
                      <h4 className="text-xs font-bold text-zinc-900 dark:text-zinc-100">
                        {item.title}
                      </h4>
                      <p className="text-[11px] text-zinc-400 mt-0.5">{item.desc}</p>
                    </div>

                    <label className="relative inline-flex items-center cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={config.sections[item.key] ?? true}
                        onChange={() => handleSectionToggle(item.key)}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-zinc-300 peer-focus:outline-none rounded-full peer dark:bg-zinc-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-zinc-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-600"></div>
                    </label>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 6: 1-CLICK PRO PRESETS */}
          {activeTab === 'presets' && (
            <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="border-b border-zinc-100 dark:border-zinc-800 pb-4">
                <h3 className="font-extrabold text-base text-zinc-900 dark:text-zinc-100">
                  Ready-to-Use 1-Click Concept Presets
                </h3>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Select a pre-designed theme to instantly apply curated color schemes, brand names, hero photography, and promotional banners.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {PRESET_THEMES.map((preset) => (
                  <div
                    key={preset.id}
                    className="p-5 rounded-2xl border border-zinc-200/80 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-850/40 hover:border-zinc-400 dark:hover:border-zinc-700 transition flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3.5 h-3.5 rounded-full shadow-xs shrink-0"
                          style={{ backgroundColor: preset.accentHex }}
                        />
                        <h4 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                          {preset.name}
                        </h4>
                      </div>
                      <p className="text-xs text-zinc-500 leading-relaxed">{preset.desc}</p>
                      <div className="p-2.5 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 text-[11px] text-zinc-600 dark:text-zinc-300 space-y-0.5">
                        <p>
                          <strong>Brand:</strong> {preset.brandName}
                        </p>
                        <p className="truncate">
                          <strong>Ticker:</strong> {preset.ticker}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="w-full py-2 px-3 rounded-xl text-xs font-bold bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 hover:bg-zinc-800 transition shadow-xs cursor-pointer"
                    >
                      Apply This Concept ✓
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right Pane: Live Interactive Mobile Phone Mockup (5 cols) */}
        <div className="lg:col-span-5 sticky top-6">
          <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-4">
            {/* Mockup Toolbar */}
            <div className="flex items-center justify-between pb-3 border-b border-zinc-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-500" />
                <span className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                  Live Customer Screen Preview
                </span>
              </div>

              {/* Screen switcher */}
              <div className="flex items-center bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg text-[10px] font-bold">
                <button
                  type="button"
                  onClick={() => setPreviewScreen('home')}
                  className={cn(
                    'px-2 py-1 rounded-md transition cursor-pointer',
                    previewScreen === 'home'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-500'
                  )}
                >
                  Home
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewScreen('menu')}
                  className={cn(
                    'px-2 py-1 rounded-md transition cursor-pointer',
                    previewScreen === 'menu'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-500'
                  )}
                >
                  Menu
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewScreen('welcome')}
                  className={cn(
                    'px-2 py-1 rounded-md transition cursor-pointer',
                    previewScreen === 'welcome'
                      ? 'bg-white dark:bg-zinc-900 text-zinc-950 dark:text-white shadow-xs'
                      : 'text-zinc-500'
                  )}
                >
                  Welcome
                </button>
              </div>
            </div>

            {/* Realistic iPhone Bezel Container */}
            <div className="mx-auto w-[330px] sm:w-[350px] bg-zinc-950 rounded-[2.5rem] p-3 shadow-2xl ring-1 ring-zinc-800 relative">
              {/* Speaker & Camera Notch */}
              <div className="absolute top-5 left-1/2 -translate-x-1/2 w-24 h-4 bg-zinc-950 rounded-full z-40 flex items-center justify-center">
                <div className="w-2.5 h-2.5 rounded-full bg-zinc-800" />
              </div>

              {/* Phone Inner Screen Screen */}
              <div className="w-full h-[620px] bg-white rounded-[2rem] overflow-y-auto no-scrollbar relative flex flex-col text-zinc-900 select-none">
                {/* Status Bar */}
                <div className="h-6 w-full flex items-center justify-between px-6 pt-2 text-[10px] font-bold text-zinc-400 shrink-0 z-30">
                  <span>9:41</span>
                  <div className="flex items-center gap-1.5">
                    <Wifi className="w-3 h-3" />
                    <span className="text-[9px]">5G</span>
                    <div className="w-4 h-2 rounded-xs border border-zinc-400 p-0.2">
                      <div className="w-full h-full bg-zinc-400 rounded-2xs" />
                    </div>
                  </div>
                </div>

                {/* SIMULATED SCREEN: HOME */}
                {previewScreen === 'home' && (
                  <div className="flex-1 space-y-4 pb-14">
                    {/* Announcement Marquee Ticker */}
                    {config.announcement?.enabled && config.sections.showAnnouncementTicker && (
                      <div className="bg-amber-400 text-zinc-950 text-[10px] font-bold px-3 py-1.5 flex items-center justify-between shadow-2xs">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="bg-zinc-950 text-amber-400 text-[8px] font-black uppercase px-1.5 py-0.2 rounded">
                            {config.announcement.badge}
                          </span>
                          <span className="truncate">{config.announcement.text}</span>
                        </div>
                      </div>
                    )}

                    {/* Simulated Hero Banner */}
                    {config.sections.showHeroBanner && (
                      <div
                        className={cn(
                          'relative w-full overflow-hidden bg-zinc-900 select-none',
                          config.heroCurve === 'curved'
                            ? 'rounded-b-[2.5rem]'
                            : config.heroCurve === 'soft'
                            ? 'rounded-b-2xl'
                            : 'rounded-none'
                        )}
                        style={{ height: config.heroHeight === 'tall' ? '220px' : '180px' }}
                      >
                        <img
                          src={config.banners[0]?.imageUrl || '/assets/food_feast_promo_banner.jpg'}
                          alt="Hero"
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/20" />

                        {/* Top bar */}
                        <div className="absolute top-2 left-3 right-3 flex items-center justify-between z-20">
                          <div className="flex items-center gap-1 bg-black/50 backdrop-blur-xs text-white rounded-full px-2.5 py-1 text-[10px] font-bold">
                            <MapPin className="w-3 h-3 text-amber-400" />
                            <span>Table 5</span>
                          </div>

                          <div className="w-7 h-7 rounded-full bg-black/50 text-white flex items-center justify-center">
                            <ShoppingBag className="w-3.5 h-3.5" />
                          </div>
                        </div>

                        {/* Banner Copy */}
                        <div className="absolute bottom-4 left-3 right-3 text-white space-y-0.5 z-20">
                          <span className="inline-block bg-amber-400 text-zinc-950 text-[8px] font-black uppercase px-2 py-0.2 rounded-full">
                            {config.banners[0]?.badge || 'OFFER'}
                          </span>
                          <h3 className="text-base font-black leading-tight">
                            {config.banners[0]?.title || 'SPECIAL OFFER'}
                          </h3>
                          <p className="text-[10px] text-zinc-200 line-clamp-1">
                            {config.banners[0]?.subtitle}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="px-3.5 space-y-4">
                      {/* Category Icons Carousel */}
                      {config.sections.showCategoryBubbles && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-zinc-900">Categories</span>
                            <span className="text-[9px] text-zinc-400">View All</span>
                          </div>
                          <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar py-1">
                            {config.categories
                              .filter((c) => c.isVisible !== false)
                              .map((cat) => (
                                <div key={cat.id} className="flex flex-col items-center shrink-0">
                                  <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-100 border border-zinc-200 shadow-2xs">
                                    <img
                                      src={cat.image}
                                      alt={cat.label}
                                      className="w-full h-full object-cover"
                                    />
                                  </div>
                                  <span className="text-[9px] font-bold text-zinc-700 mt-1 truncate max-w-[50px] text-center">
                                    {cat.label}
                                  </span>
                                </div>
                              ))}
                          </div>
                        </div>
                      )}

                      {/* Today's Special Combo */}
                      {config.sections.showSpecialCombo && config.specialCombo && (
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] font-bold text-zinc-900">
                              Today's Special
                            </span>
                            <span className="text-[9px] text-amber-600 font-bold">
                              {config.specialCombo.badge}
                            </span>
                          </div>

                          <div className="p-2.5 rounded-xl border border-zinc-200/90 bg-white shadow-2xs flex items-center justify-between gap-2.5">
                            <img
                              src={config.specialCombo.image || '/assets/categories/burger.jpg'}
                              alt="Combo"
                              className="w-12 h-12 rounded-lg object-cover bg-zinc-100 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <h4 className="text-[11px] font-bold text-zinc-900 truncate">
                                {config.specialCombo.name}
                              </h4>
                              <p className="text-[9px] text-zinc-400 truncate">
                                {config.specialCombo.description}
                              </p>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <span className="text-xs font-black text-zinc-900">
                                  ₹{config.specialCombo.price}
                                </span>
                                <span className="text-[10px] text-zinc-400 line-through">
                                  ₹{config.specialCombo.originalPrice}
                                </span>
                              </div>
                            </div>
                            <button className="w-6 h-6 rounded-full bg-zinc-900 text-white flex items-center justify-center text-xs font-bold shrink-0">
                              +
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Popular Items preview */}
                      {config.sections.showPopularItems && (
                        <div className="space-y-1.5">
                          <span className="text-[11px] font-bold text-zinc-900">
                            Popular Items
                          </span>
                          <div className="p-2.5 rounded-xl border border-zinc-200/90 bg-white flex items-center justify-between">
                            <div className="space-y-0.5">
                              <span className="text-[10px] font-bold text-zinc-800">
                                Gourmet Veggie Burger
                              </span>
                              <p className="text-[9px] text-zinc-400">Crispy patty & fries</p>
                              {config.sections.showPrepTimes && (
                                <span className="text-[8px] text-zinc-500 font-semibold flex items-center gap-1">
                                  ⏱ 12-15m
                                </span>
                              )}
                            </div>
                            <span className="text-xs font-black">₹189</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* SIMULATED SCREEN: MENU */}
                {previewScreen === 'menu' && (
                  <div className="flex-1 p-3.5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-black">{config.brandName} Menu</span>
                      <Search className="w-4 h-4 text-zinc-400" />
                    </div>

                    {/* Category pills */}
                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                      {config.categories.slice(0, 4).map((c, i) => (
                        <span
                          key={c.id}
                          className={cn(
                            'text-[9px] font-bold px-2.5 py-1 rounded-full whitespace-nowrap',
                            i === 0
                              ? 'bg-zinc-950 text-white'
                              : 'bg-zinc-100 text-zinc-700'
                          )}
                        >
                          {c.label}
                        </span>
                      ))}
                    </div>

                    {/* Dietary bar */}
                    {config.sections.showDietaryFilterBar && (
                      <div className="flex items-center gap-1 bg-zinc-100 p-1 rounded-lg text-[9px] font-bold">
                        <span className="bg-white px-2 py-0.5 rounded shadow-2xs">All</span>
                        <span className="text-emerald-700 px-2 py-0.5">🟢 Pure Veg</span>
                        <span className="text-rose-700 px-2 py-0.5">🔴 Non-Veg</span>
                      </div>
                    )}

                    <div className="space-y-2 pt-1">
                      {[1, 2, 3].map((n) => (
                        <div key={n} className="p-2.5 rounded-xl border border-zinc-200 bg-white flex justify-between items-center">
                          <div>
                            <span className="text-[10px] font-bold text-zinc-900 block">Artisan Dish #{n}</span>
                            <span className="text-[9px] text-zinc-400">Freshly made on order</span>
                            {config.sections.showPrepTimes && (
                              <span className="text-[8px] text-zinc-500 block">⏱ 10-15m</span>
                            )}
                          </div>
                          <span className="text-xs font-bold">₹{140 + n * 40}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* SIMULATED SCREEN: WELCOME */}
                {previewScreen === 'welcome' && (
                  <div className="flex-1 p-4 flex flex-col justify-between text-center space-y-4">
                    <div className="pt-6 space-y-2">
                      <div className="w-14 h-14 rounded-2xl bg-amber-400 text-zinc-950 font-black text-xl flex items-center justify-center mx-auto shadow-md">
                        {config.brandName.substring(0, 2).toUpperCase()}
                      </div>
                      <h3 className="font-black text-lg text-zinc-900">{config.brandName}</h3>
                      <p className="text-xs text-zinc-400">{config.tagline}</p>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-zinc-50 border border-zinc-200 text-left space-y-1.5 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-zinc-400">Dining Table</span>
                        <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-2 py-0.2 rounded">
                          Table 5 Verified
                        </span>
                      </div>
                      <p className="text-[11px] text-zinc-500">Scan & order directly from your mobile without waiting.</p>
                      <div className="pt-2 border-t border-zinc-200 flex items-center justify-between text-[10px] text-zinc-400">
                        <span>WiFi: {config.welcome?.wifiSsid || 'CafeGuest'}</span>
                        <span>Pass: {config.welcome?.wifiPassword || 'FreshFood2026'}</span>
                      </div>
                    </div>

                    <button className="w-full py-2.5 rounded-xl bg-zinc-950 text-white font-bold text-xs shadow-md">
                      Start Ordering ➔
                    </button>
                  </div>
                )}

                {/* Bottom Navigation Pill Simulation */}
                <div className="h-11 w-full bg-white/95 backdrop-blur-xs border-t border-zinc-100 flex items-center justify-around text-zinc-400 text-[9px] font-bold shrink-0">
                  <span className="text-zinc-950">Home</span>
                  <span>Menu</span>
                  <span>Orders</span>
                  <span>Cart</span>
                </div>
              </div>
            </div>

            <div className="pt-2 flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className="w-full py-2.5 px-4 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition flex items-center justify-center gap-2 cursor-pointer active:scale-98"
              >
                <QrCode className="w-4 h-4" />
                <span>Generate Acrylic QR Standee</span>
              </button>
              <p className="text-center text-[11px] text-zinc-400">
                Changes update immediately in both simulator & live diner sessions.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Universal QR Standee Modal for Restaurant */}
      <UniversalQrStandeeModal
        isOpen={showQrModal}
        onClose={() => setShowQrModal(false)}
        cafe={{
          name: config.brandName || 'The Good Food House',
          tagline: config.tagline || 'Scan to view Digital Menu & Order with AI Waiter',
          slug: (config.brandName || 'The Good Food House')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)+/g, ''),
          city: 'Bengaluru',
          tables_count: 8,
          email: 'contact@goodfoodhouse.com',
        }}
        storefrontConfig={config}
        isAdmin={false}
      />
    </div>
  );
}

export default StorefrontDesignerView;

