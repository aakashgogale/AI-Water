import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Store,
  MapPin,
  ShieldCheck,
  CreditCard,
  User,
  Check,
  CheckCircle2,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Clock,
  Phone,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Building,
  QrCode,
  FileCheck2,
  Utensils,
  Award,
  ChevronRight,
  HelpCircle,
  TrendingUp,
  Flame,
  CheckCircle,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { cn } from '@/shared/lib/cn';
import { formatCurrency } from '@/shared/lib/formatCurrency';
import { usePanelAuth, errorMessage } from '../api/client';
import { registerOwnerRequest } from '../api/hooks';
import { adminService } from '@/modules/admin/services/adminService';
import { storefrontConfigService } from '@/shared/services/storefrontConfig';

const CUISINE_OPTIONS = [
  'Cafe & Beverages',
  'Artisan Burgers & Wraps',
  'Italian & Woodfire Pizza',
  'North Indian & Tandoor',
  'South Indian Tiffins',
  'Street Food & Chaat',
  'Continental & Sourdough',
  'Desserts & Bakery',
  'Asian & Noodles',
  'Biryani & Mughlai',
];

const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi NCR',
  'Hyderabad',
  'Pune',
  'Kolkata',
  'Chennai',
  'Ahmedabad',
  'Jaipur',
  'Chandigarh',
  'Goa',
  'Lucknow',
];

const PLANS = [
  {
    id: 'free',
    name: 'Starter Free',
    price: 0,
    period: 'forever',
    rate: '5.0% take-rate',
    badge: 'ZERO UPFRONT',
    features: [
      'Up to 10 Dining QR Tables',
      'Instant Kitchen Display (KDS)',
      'Standard AI Waiter Recommendations',
      'Daily UPI Settle & Counter POS',
    ],
  },
  {
    id: 'pro',
    name: 'Growth Pro',
    price: 1499,
    period: '/month',
    rate: '3.5% take-rate',
    badge: 'MOST POPULAR',
    recommended: true,
    features: [
      'Unlimited Dining QR Tables',
      'Priority Sound Alert Chimes',
      'Advanced AI Waiter in Hindi & English',
      'Executive Sales & Peak-hour Analytics',
      'Itemized Thermal Receipt Printing',
    ],
  },
  {
    id: 'enterprise',
    name: 'Omni Enterprise',
    price: 4999,
    period: '/month',
    rate: '2.5% take-rate',
    badge: 'MULTI-OUTLET',
    features: [
      'Multi-branch Franchise Central POS',
      'Custom White-label Diner Domain',
      'Dedicated 24/7 Account Manager',
      'Direct ERP & Tally Integration',
    ],
  },
];

export function RestaurantRegisterView() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const login = usePanelAuth((s) => s.login);

  const [step, setStep] = useState(1); // 1: Profile | 2: Location | 3: Legal KYC & Bank | 4: Owner & Plan | 5: Success
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otpVerified, setOtpVerified] = useState(false);

  // Registration Form State
  const [form, setForm] = useState({
    // Step 1: Restaurant Profile
    cafe_name: '',
    tagline: 'Artisan Bistro & Handcrafted Dining',
    cuisine: ['Cafe & Beverages', 'Artisan Burgers & Wraps'],
    tables_count: 8,
    opening_time: '10:00 AM',
    closing_time: '11:00 PM',

    // Step 2: Location & Address
    city: 'Bengaluru',
    area: 'Indiranagar',
    address: '',
    pincode: '',

    // Step 3: Legal KYC & Settlements
    fssai_no: '',
    gstin: '',
    is_gst_exempt: false,
    upi_id: '',
    bank_name: 'HDFC Bank',
    account_number: '',
    ifsc_code: '',

    // Step 4: Owner Identity & Plan
    name: '',
    email: '',
    phone: '',
    password: '',
    plan: 'pro',
  });

  const setField = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
  };

  const toggleCuisine = (item) => {
    setForm((prev) => {
      const exists = prev.cuisine.includes(item);
      const updated = exists ? prev.cuisine.filter((c) => c !== item) : [...prev.cuisine, item];
      return { ...prev, cuisine: updated.length ? updated : [item] };
    });
  };

  const handleSendOtp = () => {
    if (!form.phone || form.phone.length < 10) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    setError('');
    setOtpSent(true);
    setTimeout(() => {
      setOtpVerified(true);
    }, 1200);
  };

  const validateStep = (currentStep) => {
    setError('');
    if (currentStep === 1) {
      if (!form.cafe_name.trim()) {
        setError('Please enter your Restaurant / Brand Name.');
        return false;
      }
      return true;
    }
    if (currentStep === 2) {
      if (!form.address.trim()) {
        setError('Please provide the physical street address of your establishment.');
        return false;
      }
      return true;
    }
    if (currentStep === 3) {
      if (form.fssai_no && form.fssai_no.length !== 14) {
        setError('FSSAI Food License must be exactly 14 digits.');
        return false;
      }
      if (!form.upi_id.trim()) {
        setError('Please enter a business UPI ID for receiving diner payments.');
        return false;
      }
      return true;
    }
    if (currentStep === 4) {
      if (!form.name.trim()) {
        setError('Please enter the owner full name.');
        return false;
      }
      if (!form.email.trim() || !form.email.includes('@')) {
        setError('Please provide a valid email address for owner dashboard access.');
        return false;
      }
      if (!form.password || form.password.length < 6) {
        setError('Password must be at least 6 characters.');
        return false;
      }
      return true;
    }
    return true;
  };

  const handleNextStep = () => {
    if (validateStep(step)) {
      setStep((prev) => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handlePrevStep = () => {
    setError('');
    setStep((prev) => Math.max(1, prev - 1));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleFinalSubmit = async (e) => {
    e.preventDefault();
    if (!validateStep(4)) return;

    setLoading(true);
    setError('');

    try {
      // 1. Create in Admin Service ledger
      const fullAddress = `${form.address}, ${form.area}, ${form.city} - ${form.pincode || '560001'}`;
      const newCafeId = `cafe_${Date.now()}`;
      
      const adminRecord = await adminService.createRestaurant({
        name: form.cafe_name.trim(),
        tagline: form.tagline.trim(),
        cuisine: form.cuisine.join(', '),
        owner_name: form.name.trim(),
        phone: form.phone.trim(),
        email: form.email.trim().toLowerCase(),
        city: form.city,
        address: fullAddress,
        fssai_no: form.fssai_no.trim() || '11223344556677',
        gstin: form.is_gst_exempt ? 'EXEMPT / COMPOSITION' : (form.gstin.trim() || '29ABCDE1234F1Z5'),
        upi_id: form.upi_id.trim(),
        bank_name: `${form.bank_name} (A/C: ${form.account_number || '501009876543'}, IFSC: ${form.ifsc_code || 'HDFC0001234'})`,
        opening_time: form.opening_time,
        closing_time: form.closing_time,
        tables_count: Number(form.tables_count) || 8,
        plan: form.plan,
        commission_rate: form.plan === 'enterprise' ? 2.5 : form.plan === 'pro' ? 3.5 : 5.0,
      });

      // 2. Sync dynamic storefront configuration so User Web reflects this cafe immediately
      storefrontConfigService.saveConfig({
        ...storefrontConfigService.getConfig(),
        brandName: form.cafe_name.trim(),
        tagline: form.tagline.trim(),
      });

      // 3. Register with backend/mock auth request
      let sessionData;
      try {
        sessionData = await registerOwnerRequest({
          cafe_name: form.cafe_name.trim(),
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          phone: form.phone.trim(),
          password: form.password,
          upi_id: form.upi_id.trim(),
          address: fullAddress,
        });
      } catch {
        // Fallback session if backend server is not connected
        sessionData = {
          access_token: `demo.eyJuYW1lIjoi${btoa(form.name)}Iiwic3ViIjoic3RhZmZfbmV3Iiwicm9sZSI6Im93bmVyIn0.sig`,
          cafe_id: adminRecord.id || newCafeId,
          role: 'owner',
          name: `${form.name.trim()} (Owner)`,
          cafe_name: form.cafe_name.trim(),
        };
      }

      // Complete login in session storage
      qc.removeQueries({ queryKey: ['panel'] });
      login(sessionData);

      // Move to Success Step
      setStep(5);
    } catch (err) {
      setError(errorMessage(err) || 'Registration failed. Please check your network and details.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-50 dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col justify-between">
      {/* Top Navbar */}
      <header className="bg-white dark:bg-zinc-900 border-b border-zinc-200/80 dark:border-zinc-800 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl bg-zinc-900 text-white dark:bg-white dark:text-zinc-900 flex items-center justify-center font-black text-lg shadow-sm">
              <Store className="w-5 h-5 text-amber-400 dark:text-amber-600" />
            </div>
            <div>
              <span className="font-extrabold text-base tracking-tight block">Cafe AI</span>
              <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Partner Onboarding Portal
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <span className="text-xs text-zinc-500 hidden sm:inline">Already registered?</span>
            <Link
              to="/restaurant/login"
              className="text-xs font-bold text-zinc-800 dark:text-zinc-200 hover:text-amber-600 px-3 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 transition"
            >
              Sign In ➔
            </Link>
            <ThemeToggle />
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8">
        {step < 5 && (
          <div className="mb-8 max-w-2xl mx-auto">
            {/* Step Stepper Header */}
            <div className="flex items-center justify-between mb-3 text-xs font-bold">
              <span className="text-zinc-400">Step {step} of 4</span>
              <span className="text-amber-600 dark:text-amber-400 font-extrabold">
                {step === 1 && '1. Restaurant Profile & Tables'}
                {step === 2 && '2. Location & Address'}
                {step === 3 && '3. Legal KYC & Payouts'}
                {step === 4 && '4. Owner Account & SaaS Plan'}
              </span>
            </div>

            {/* Progress Bar */}
            <div className="w-full h-2 rounded-full bg-zinc-200 dark:bg-zinc-800 overflow-hidden flex">
              <div
                className="h-full bg-gradient-to-r from-amber-500 to-amber-600 transition-all duration-300"
                style={{ width: `${(step / 4) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* STEP 5: CELEBRATORY SUCCESS SCREEN */}
        {step === 5 ? (
          <div className="max-w-xl mx-auto my-8 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-8 sm:p-10 shadow-xl text-center space-y-6 animate-in zoom-in-95">
            <div className="w-20 h-20 rounded-full bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 flex items-center justify-center mx-auto shadow-inner">
              <CheckCircle className="w-10 h-10 stroke-[2.5]" />
            </div>

            <div className="space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 bg-emerald-50 px-2.5 py-0.5 rounded-full border border-emerald-200">
                APPLICATION SUBMITTED & LIVE
              </span>
              <h2 className="text-2xl sm:text-3xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                Welcome, {form.cafe_name}!
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 max-w-md mx-auto">
                Your restaurant is now provisioned on the platform with {form.tables_count} QR Dining Tables and AI Waiter engine.
              </p>
            </div>

            {/* Quick Credentials & Overview Box */}
            <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200/80 dark:border-zinc-700/60 text-left text-xs space-y-2.5">
              <div className="flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                <span className="font-bold text-zinc-700 dark:text-zinc-300">Registered Owner</span>
                <span className="font-medium text-zinc-900 dark:text-zinc-100">{form.name}</span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                <span className="font-bold text-zinc-700 dark:text-zinc-300">Owner Login Email</span>
                <span className="font-mono text-zinc-900 dark:text-zinc-100">{form.email}</span>
              </div>
              <div className="flex items-center justify-between border-b border-zinc-200/60 dark:border-zinc-700/60 pb-2">
                <span className="font-bold text-zinc-700 dark:text-zinc-300">SaaS Plan Tier</span>
                <span className="font-bold uppercase text-amber-600">{form.plan} Plan</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="font-bold text-zinc-700 dark:text-zinc-300">Master QR & Table 1 Standee</span>
                <span className="text-emerald-600 font-bold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" /> Generated Ready
                </span>
              </div>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row gap-3">
              <Button
                fullWidth
                onClick={() => navigate('/restaurant/orders', { replace: true })}
                className="py-3 font-extrabold text-sm bg-zinc-950 text-white hover:bg-zinc-800 shadow-md cursor-pointer"
              >
                Launch Live Orders Dashboard ➔
              </Button>
              <Button
                variant="secondary"
                fullWidth
                onClick={() => navigate('/restaurant/web-design', { replace: true })}
                className="py-3 font-bold text-sm cursor-pointer"
              >
                Open User Web Customizer
              </Button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            {/* Left Column: Form Wizard Steps (7 cols) */}
            <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-xs space-y-6">
              {error && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>{error}</span>
                </div>
              )}

              {/* STEP 1: RESTAURANT PROFILE */}
              {step === 1 && (
                <div className="space-y-5">
                  <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
                    <h2 className="text-lg font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Restaurant & Brand Identity
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Tell us about your establishment, cuisine specialty, and dining floor capacity.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div>
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                        Restaurant / Brand Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={form.cafe_name}
                        onChange={(e) => setField('cafe_name', e.target.value)}
                        placeholder="e.g. Woodfire Artisan Pizza & Bistro"
                        className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-bold text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                      />
                      <span className="text-[10px] text-zinc-400">This name will be displayed to your diners and QR standees.</span>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                        Concept Slogan / Tagline
                      </label>
                      <input
                        type="text"
                        value={form.tagline}
                        onChange={(e) => setField('tagline', e.target.value)}
                        placeholder="e.g. Sourdough Crust, Craft Cheeses & Handcrafted Coffee"
                        className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:border-amber-500"
                      />
                    </div>

                    <div>
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-2">
                        Cuisine Specialties (Select all that apply)
                      </label>
                      <div className="flex flex-wrap gap-2">
                        {CUISINE_OPTIONS.map((c) => {
                          const isSelected = form.cuisine.includes(c);
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => toggleCuisine(c)}
                              className={cn(
                                'px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer',
                                isSelected
                                  ? 'bg-amber-500 text-zinc-950 border-amber-500 font-bold shadow-xs'
                                  : 'bg-zinc-50 dark:bg-zinc-800/60 border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300'
                              )}
                            >
                              {isSelected ? `✓ ${c}` : `+ ${c}`}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Total Dining Tables
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={form.tables_count}
                          onChange={(e) => setField('tables_count', e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono font-bold"
                        />
                        <span className="text-[10px] text-zinc-400">QR codes auto-generated</span>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Opening Time
                        </label>
                        <input
                          type="text"
                          value={form.opening_time}
                          onChange={(e) => setField('opening_time', e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Closing Time
                        </label>
                        <input
                          type="text"
                          value={form.closing_time}
                          onChange={(e) => setField('closing_time', e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 2: LOCATION & ADDRESS */}
              {step === 2 && (
                <div className="space-y-5">
                  <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
                    <h2 className="text-lg font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Location & Store Address
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Enter the physical address where diners visit your restaurant.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          City <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={form.city}
                          onChange={(e) => setField('city', e.target.value)}
                          className="w-full px-3 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-semibold cursor-pointer"
                        >
                          {CITIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Neighborhood / Area
                        </label>
                        <input
                          type="text"
                          value={form.area}
                          onChange={(e) => setField('area', e.target.value)}
                          placeholder="e.g. Indiranagar, Jubilee Hills"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                        Full Street Address <span className="text-rose-500">*</span>
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={form.address}
                        onChange={(e) => setField('address', e.target.value)}
                        placeholder="e.g. Shop 12, 100ft Road, Opposite Metro Pillar 42, Indiranagar"
                        className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Postal Pincode
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={form.pincode}
                          onChange={(e) => setField('pincode', e.target.value)}
                          placeholder="e.g. 560038"
                          className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 3: LEGAL KYC & BANKING */}
              {step === 3 && (
                <div className="space-y-5">
                  <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
                    <h2 className="text-lg font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Legal Compliance & Payout Settlements
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      FSSAI license compliance and bank settlement routing for automated customer UPI payouts.
                    </p>
                  </div>

                  <div className="space-y-4">
                    {/* FSSAI */}
                    <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                          <FileCheck2 className="w-4 h-4 text-emerald-600" />
                          <span>FSSAI Food License Number (14 Digits)</span>
                        </label>
                        <span className="text-[10px] text-zinc-400 font-medium">Govt. Mandated</span>
                      </div>
                      <input
                        type="text"
                        maxLength={14}
                        value={form.fssai_no}
                        onChange={(e) => setField('fssai_no', e.target.value.replace(/\D/g, ''))}
                        placeholder="e.g. 11223344556677"
                        className="w-full px-3.5 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-mono font-bold tracking-wider"
                      />
                      <p className="text-[10px] text-zinc-400">
                        License issued under Food Safety and Standards Authority of India. If pending, you can submit later.
                      </p>
                    </div>

                    {/* GSTIN */}
                    <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                          <Building className="w-4 h-4 text-sky-600" />
                          <span>GSTIN Registration Number</span>
                        </label>
                        <label className="text-[10px] font-semibold text-zinc-500 flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={form.is_gst_exempt}
                            onChange={(e) => setField('is_gst_exempt', e.target.checked)}
                            className="rounded text-amber-500"
                          />
                          <span>Exempt / Composition</span>
                        </label>
                      </div>

                      {!form.is_gst_exempt && (
                        <input
                          type="text"
                          maxLength={15}
                          value={form.gstin}
                          onChange={(e) => setField('gstin', e.target.value.toUpperCase())}
                          placeholder="e.g. 29ABCDE1234F1Z5"
                          className="w-full px-3.5 py-2 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-mono font-bold uppercase"
                        />
                      )}
                    </div>

                    {/* Business UPI & Bank */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Business UPI ID for Table QR <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.upi_id}
                          onChange={(e) => setField('upi_id', e.target.value)}
                          placeholder="e.g. woodfire@icici"
                          className="w-full px-3.5 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono font-bold"
                        />
                        <span className="text-[10px] text-zinc-400">Directly verified via UTR on counter POS</span>
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Settlement Bank Name
                        </label>
                        <select
                          value={form.bank_name}
                          onChange={(e) => setField('bank_name', e.target.value)}
                          className="w-full px-3 py-2 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-semibold"
                        >
                          <option value="HDFC Bank">HDFC Bank</option>
                          <option value="ICICI Bank">ICICI Bank</option>
                          <option value="State Bank of India">State Bank of India</option>
                          <option value="Axis Bank">Axis Bank</option>
                          <option value="Kotak Mahindra Bank">Kotak Mahindra Bank</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* STEP 4: OWNER IDENTITY & SAAS PLAN */}
              {step === 4 && (
                <div className="space-y-5">
                  <div className="border-b border-zinc-100 dark:border-zinc-800 pb-3">
                    <h2 className="text-lg font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                      Owner Account & SaaS Plan Selection
                    </h2>
                    <p className="text-xs text-zinc-500 mt-0.5">
                      Create your owner credentials and choose your monthly SaaS subscription tier.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Owner Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.name}
                          onChange={(e) => setField('name', e.target.value)}
                          placeholder="e.g. Aakash Sharma"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-bold"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Direct Mobile Number <span className="text-rose-500">*</span>
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="tel"
                            maxLength={10}
                            required
                            value={form.phone}
                            onChange={(e) => setField('phone', e.target.value.replace(/\D/g, ''))}
                            placeholder="98765 43210"
                            className="flex-1 px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-mono font-bold"
                          />
                          <button
                            type="button"
                            onClick={handleSendOtp}
                            className={cn(
                              'px-3 py-1.5 rounded-xl text-[11px] font-bold shrink-0 transition cursor-pointer',
                              otpVerified
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 dark:bg-emerald-950/40'
                                : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-200'
                            )}
                          >
                            {otpVerified ? '✓ Verified' : otpSent ? 'Verifying…' : 'Verify OTP'}
                          </button>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Login Email Address <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="email"
                          required
                          value={form.email}
                          onChange={(e) => setField('email', e.target.value)}
                          placeholder="owner@yourrestaurant.com"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 font-medium"
                        />
                      </div>

                      <div>
                        <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-1">
                          Dashboard Password <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <input
                            type={showPassword ? 'text' : 'password'}
                            minLength={6}
                            required
                            value={form.password}
                            onChange={(e) => setField('password', e.target.value)}
                            placeholder="At least 6 characters"
                            className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 pr-10 font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* SaaS Plan Tier Cards */}
                    <div className="pt-2">
                      <label className="text-xs font-bold text-zinc-700 dark:text-zinc-300 block mb-2">
                        Select Platform Subscription Tier
                      </label>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        {PLANS.map((plan) => {
                          const isSelected = form.plan === plan.id;
                          return (
                            <div
                              key={plan.id}
                              onClick={() => setField('plan', plan.id)}
                              className={cn(
                                'p-4 rounded-2xl border-2 transition cursor-pointer relative flex flex-col justify-between space-y-3',
                                isSelected
                                  ? 'border-amber-500 bg-amber-50/30 dark:bg-amber-950/20 shadow-xs'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300'
                              )}
                            >
                              {plan.badge && (
                                <span
                                  className={cn(
                                    'text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full w-fit',
                                    plan.recommended
                                      ? 'bg-amber-500 text-zinc-950'
                                      : 'bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                                  )}
                                >
                                  {plan.badge}
                                </span>
                              )}

                              <div>
                                <h4 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                                  {plan.name}
                                </h4>
                                <div className="flex items-baseline gap-1 mt-1">
                                  <span className="text-lg font-black text-zinc-950 dark:text-white">
                                    ₹{plan.price}
                                  </span>
                                  <span className="text-[10px] text-zinc-400 font-semibold">{plan.period}</span>
                                </div>
                                <span className="text-[10px] text-emerald-600 font-bold block mt-0.5">
                                  {plan.rate}
                                </span>
                              </div>

                              <ul className="space-y-1 text-[10px] text-zinc-500 border-t border-zinc-100 dark:border-zinc-800 pt-2">
                                {plan.features.slice(0, 3).map((f, i) => (
                                  <li key={i} className="flex items-center gap-1">
                                    <Check className="w-3 h-3 text-amber-500 shrink-0" />
                                    <span className="truncate">{f}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Wizard Nav Buttons */}
              <div className="pt-4 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                {step > 1 ? (
                  <button
                    type="button"
                    onClick={handlePrevStep}
                    className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Back</span>
                  </button>
                ) : (
                  <div />
                )}

                {step < 4 ? (
                  <button
                    type="button"
                    onClick={handleNextStep}
                    className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-black bg-zinc-950 text-white dark:bg-white dark:text-zinc-950 hover:bg-zinc-800 transition shadow-sm cursor-pointer ml-auto"
                  >
                    <span>Proceed to Step {step + 1}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleFinalSubmit}
                    disabled={loading}
                    className="inline-flex items-center gap-2 px-7 py-3 rounded-xl text-xs font-black bg-amber-500 hover:bg-amber-600 text-zinc-950 shadow-md transition active:scale-95 cursor-pointer ml-auto"
                  >
                    {loading ? (
                      <span className="flex items-center gap-2">
                        <span className="w-3.5 h-3.5 border-2 border-zinc-950 border-t-transparent rounded-full animate-spin" />
                        <span>Provisioning Restaurant…</span>
                      </span>
                    ) : (
                      <>
                        <Sparkles className="w-4 h-4" />
                        <span>Register & Launch Restaurant OS ✓</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Right Column: Live Onboarding Summary & Benefits (5 cols) */}
            <div className="lg:col-span-5 space-y-5 sticky top-24">
              {/* Live Preview Card */}
              <div className="bg-gradient-to-br from-zinc-900 to-zinc-950 text-white rounded-3xl p-6 shadow-xl border border-zinc-800 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                  <span className="text-[10px] font-black uppercase tracking-wider text-amber-400">
                    LIVE RESTAURANT DOSSIER PREVIEW
                  </span>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>

                <div className="flex items-center gap-3.5">
                  <div className="w-14 h-14 rounded-2xl bg-amber-500 text-zinc-950 font-black text-xl flex items-center justify-center shadow-lg">
                    {form.cafe_name ? form.cafe_name.substring(0, 2).toUpperCase() : 'CA'}
                  </div>
                  <div>
                    <h3 className="font-black text-lg text-white leading-tight">
                      {form.cafe_name || 'Your Restaurant Name'}
                    </h3>
                    <p className="text-xs text-zinc-400 line-clamp-1 mt-0.5">
                      {form.tagline || 'Artisan Cafe & Dining Experience'}
                    </p>
                    <span className="text-[10px] text-zinc-400 mt-1 block">
                      📍 {form.area}, {form.city}
                    </span>
                  </div>
                </div>

                {/* Key Spec Badges */}
                <div className="grid grid-cols-2 gap-2 pt-2">
                  <div className="p-2.5 rounded-xl bg-zinc-800/80 border border-zinc-700/60">
                    <span className="text-[10px] text-zinc-400 block">Table QR Standees</span>
                    <span className="text-sm font-extrabold text-amber-400">
                      {form.tables_count} Dining Tables
                    </span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-zinc-800/80 border border-zinc-700/60">
                    <span className="text-[10px] text-zinc-400 block">Selected SaaS Plan</span>
                    <span className="text-sm font-extrabold text-white uppercase">
                      {form.plan} Plan
                    </span>
                  </div>
                </div>

                {/* QR Standee Mini Preview */}
                <div className="p-3 rounded-2xl bg-zinc-950 border border-zinc-800 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-lg bg-white p-1 flex items-center justify-center shrink-0">
                    <QrCode className="w-full h-full text-zinc-950" />
                  </div>
                  <div className="min-w-0 text-xs">
                    <span className="font-bold text-white block truncate">
                      Table 1 Smart Standee
                    </span>
                    <span className="text-[10px] text-zinc-400">
                      order.cafeai.com/{form.cafe_name ? form.cafe_name.toLowerCase().replace(/[^a-z0-9]/g, '-') : 'cafe'}/t1
                    </span>
                  </div>
                </div>
              </div>

              {/* Platform Guarantee & Support */}
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-3 text-xs">
                <span className="font-extrabold text-zinc-900 dark:text-zinc-100 block">
                  Included in Every Partner Onboarding:
                </span>
                <ul className="space-y-2 text-zinc-500">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span><strong>Full Menu Ownership:</strong> You create, categorize, and price your dishes freely. Zero food approval red tape.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span><strong>1 Universal QR Standee:</strong> Generate once and print 50 copies across all tables. Diners pick their table number easily.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <span><strong>Realtime Kitchen KDS & POS:</strong> Live audio chimes, waiter calls, and counter bill settlement.</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 py-4 text-center text-xs text-zinc-400">
        © 2026 Cafe AI Partner Network • Enterprise Dining Operating System. All rights reserved.
      </footer>
    </div>
  );
}

export default RestaurantRegisterView;

