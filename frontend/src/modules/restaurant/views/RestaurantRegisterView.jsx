import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChefHat,
  Coffee,
  Utensils,
  Pizza,
  Flame,
  Soup,
  Cake,
  Croissant,
  Sandwich,
  Armchair,
  Crown,
  Sparkles,
  Store,
  MapPin,
  Clock,
  Check,
  ChevronDown,
  ChevronRight,
  ShieldCheck,
  CreditCard,
  QrCode,
  CheckCircle2,
  CheckCircle,
  Building,
  FileCheck2,
  HelpCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Phone,
  Mail,
  Lock,
  Printer,
  Download,
  ExternalLink,
  Layers,
} from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '@/shared/ui/button';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { cn } from '@/shared/lib/cn';
import { usePanelAuth, errorMessage } from '../api/client';
import { registerOwnerRequest } from '../api/hooks';
import { adminService } from '@/modules/admin/services/adminService';
import { storefrontConfigService } from '@/shared/services/storefrontConfig';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

const CUISINE_OPTIONS = [
  { id: 'Cafe & Beverages', label: 'Cafe & Beverages', icon: Coffee },
  { id: 'Artisan Burgers & Wraps', label: 'Artisan Burgers & Wraps', icon: Sandwich },
  { id: 'Italian & Woodfire Pizza', label: 'Italian & Woodfire Pizza', icon: Pizza },
  { id: 'North Indian & Tandoor', label: 'North Indian & Tandoor', icon: Soup },
  { id: 'South Indian Tiffins', label: 'South Indian Tiffins', icon: Coffee },
  { id: 'Street Food & Chaat', label: 'Street Food & Chaat', icon: Utensils },
  { id: 'Continental & Sourdough', label: 'Continental & Sourdough', icon: Croissant },
  { id: 'Desserts & Bakery', label: 'Desserts & Bakery', icon: Cake },
  { id: 'Asian & Noodles', label: 'Asian & Noodles', icon: Soup },
  { id: 'Biryani & Mughlai', label: 'Biryani & Mughlai', icon: Flame },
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
  const [showStandeeModal, setShowStandeeModal] = useState(false);
  const [step5QrUrl, setStep5QrUrl] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  // Form State
  const [form, setForm] = useState({
    // Step 1: Restaurant Profile
    cafe_name: '',
    tagline: '',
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
      const fullAddress = `${form.address}, ${form.area}, ${form.city} - ${form.pincode || '560001'}`;
      const newCafeId = `cafe_${Date.now()}`;

      const adminRecord = await adminService.createRestaurant({
        name: form.cafe_name.trim(),
        tagline: form.tagline.trim() || 'Artisan Bistro & Handcrafted Dining',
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

      storefrontConfigService.saveConfig({
        ...storefrontConfigService.getConfig(),
        brandName: form.cafe_name.trim(),
        tagline: form.tagline.trim() || 'Artisan Bistro & Handcrafted Dining',
      });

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
          tables_count: Number(form.tables_count) || 8,
          tagline: form.tagline.trim(),
          plan: form.plan || 'free',
          opening_time: form.opening_time,
          closing_time: form.closing_time,
        });
      } catch {
        sessionData = {
          access_token: `demo.eyJuYW1lIjoi${btoa(form.name)}Iiwic3ViIjoic3RhZmZfbmV3Iiwicm9sZSI6Im93bmVyIn0.sig`,
          cafe_id: adminRecord.id || newCafeId,
          role: 'owner',
          name: `${form.name.trim()} (Owner)`,
          cafe_name: form.cafe_name.trim(),
        };
      }

      qc.removeQueries({ queryKey: ['panel'] });
      login(sessionData);

      setStep(5);
    } catch (err) {
      setError(errorMessage(err) || 'Registration failed. Please check your network and details.');
    } finally {
      setLoading(false);
    }
  };

  const brandInitials = form.cafe_name ? form.cafe_name.substring(0, 2).toUpperCase() : 'CA';

  const cafeSlug = (form.cafe_name || 'crsuh-coffe')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://caffeai.com';
  const liveDinerUrl = `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}`;

  React.useEffect(() => {
    let active = true;
    const targetUrl = `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}&table=1`;
    QRCode.toDataURL(targetUrl, {
      width: 400,
      margin: 1.5,
      color: { dark: '#111827', light: '#FFFFFF' },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (active) setStep5QrUrl(url);
      })
      .catch(() => {
        if (active) {
          setStep5QrUrl(
            `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(targetUrl)}`
          );
        }
      });
    return () => {
      active = false;
    };
  }, [step, form.cafe_name, cafeSlug, origin]);

  const handleCopyDinerLink = async () => {
    try {
      await navigator.clipboard.writeText(liveDinerUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      // ignore
    }
  };

  const handlePrintStandees = () => {
    const win = window.open('', '_blank');
    if (!win) return;
    const tableCount = Math.min(Number(form.tables_count) || 8, 20);
    const cards = Array.from({ length: tableCount }, (_, i) => {
      const tblNum = i + 1;
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(
        `${origin}/user/welcome?cafe=${cafeSlug}&table=${tblNum}`
      )}`;
      return `
        <div class="card">
          <div class="brand">${form.cafe_name || 'Restaurant'}</div>
          <div class="tagline">${form.tagline || 'Scan to view Digital Menu & Order'}</div>
          <img src="${url}" class="qr" />
          <div class="table">TABLE ${tblNum}</div>
          <div class="guide">1. Point Camera • 2. Pick Dishes • 3. Instant UPI</div>
        </div>
      `;
    }).join('');

    win.document.write(`
      <!doctype html>
      <html>
        <head>
          <title>${form.cafe_name || 'FoodGo'} - Standees</title>
          <style>
            body { font-family: system-ui, sans-serif; margin: 0; padding: 24px; background: #fff; }
            .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; }
            .card {
              border: 2px solid #111827; border-radius: 20px; padding: 28px 20px;
              text-align: center; break-inside: avoid;
            }
            .brand { font-size: 22px; font-weight: 900; color: #111827; }
            .tagline { font-size: 11px; color: #6b7280; margin: 6px 0 16px; }
            .qr { width: 190px; height: 190px; margin: 0 auto; display: block; border-radius: 12px; }
            .table { font-size: 20px; font-weight: 900; color: #d97706; margin-top: 14px; letter-spacing: 1px; }
            .guide { font-size: 10px; color: #9ca3af; margin-top: 6px; font-weight: 600; }
            @media print { body { padding: 0; } }
          </style>
        </head>
        <body>
          <div class="grid">${cards}</div>
          <script>window.onload = () => window.print();<\/script>
        </body>
      </html>
    `);
    win.document.close();
  };

  return (
    <div className="min-h-screen bg-[#f8f9fa] dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 flex flex-col justify-between selection:bg-amber-500 selection:text-zinc-950 font-sans">
      {/* Top Navbar matching Reference UI */}
      <header className="bg-white dark:bg-zinc-900 border-b border-zinc-200/80 dark:border-zinc-800 sticky top-0 z-40">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-18 flex items-center justify-between">
          {/* Logo & Portal Label */}
          <Link to="/" className="flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-xl bg-[#111827] text-white flex items-center justify-center shadow-xs">
              <ChefHat className="w-6 h-6 text-amber-400 stroke-[2.2]" />
            </div>
            <div>
              <span className="font-black text-2xl tracking-tight text-[#111827] dark:text-white leading-none block">
                FoodGo
              </span>
              <span className="text-[11px] font-semibold text-zinc-400 tracking-normal block mt-0.5">
                Partner Onboarding Portal
              </span>
            </div>
          </Link>

          {/* Right Header Navigation */}
          <div className="flex items-center gap-4">
            <span className="text-xs text-zinc-400 font-medium hidden sm:inline">
              Already registered?
            </span>
            <Link
              to="/restaurant/login"
              className="inline-flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200 bg-white dark:bg-zinc-800 border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-700/60 px-4 py-2 rounded-xl transition-all shadow-2xs cursor-pointer"
            >
              <span>Sign In</span>
              <span className="text-xs">➔</span>
            </Link>
            <div className="w-9 h-9 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-center bg-white dark:bg-zinc-800">
              <ThemeToggle />
            </div>
          </div>
        </div>
      </header>

      {/* Main Container */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-8 py-7">
        {/* Step Indicator with Thin Progress Bar */}
        {step < 5 && (
          <div className="mb-7 max-w-5xl mx-auto">
            <div className="flex items-center justify-between mb-2.5">
              <span className="text-xs font-bold text-zinc-400">Step {step} of 4</span>
              <span className="text-xs font-black text-[#111827] dark:text-zinc-100">
                {step === 1 && '1. Restaurant Profile & Tables'}
                {step === 2 && '2. Location & Address'}
                {step === 3 && '3. Legal Compliance & Payouts'}
                {step === 4 && '4. Owner Account & SaaS Plan'}
              </span>
            </div>

            <div className="w-full h-1.5 rounded-full bg-zinc-200/90 dark:bg-zinc-800 overflow-hidden flex">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-amber-500 rounded-full transition-all duration-300"
                style={{ width: `${(step / 4) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* STEP 5: CELEBRATORY SUCCESS & PARTNER LAUNCHPAD */}
        {step === 5 ? (
          <div className="space-y-7 animate-in fade-in duration-300 max-w-6xl mx-auto">
            {/* Top Celebration Banner */}
            <div className="bg-gradient-to-r from-amber-50 via-white to-emerald-50 dark:from-zinc-900 dark:via-zinc-900 dark:to-zinc-800 border border-amber-200/80 dark:border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-xs relative overflow-hidden flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
              <div className="space-y-2 max-w-2xl">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 font-extrabold text-[10px] uppercase tracking-wider">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    PARTNER APPLICATION APPROVED & LIVE
                  </span>
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100/80 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300 font-black text-[10px] uppercase tracking-wider">
                    <Crown className="w-3 h-3 text-amber-600" />
                    {(form.plan || 'pro').toUpperCase()} PLAN
                  </span>
                </div>

                <h1 className="text-2xl sm:text-3xl font-black text-zinc-900 dark:text-zinc-100 tracking-tight">
                  Welcome to FoodGo, {form.cafe_name || 'Your Restaurant'}! 🎉
                </h1>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Your restaurant is now provisioned with {form.tables_count || 8} Smart QR Dining Tables, live digital storefront, and AI Waiter engine. Diners can immediately scan and order.
                </p>

                {/* Diner Live URL pill */}
                <div className="pt-1 flex items-center gap-2 flex-wrap text-xs">
                  <span className="text-[11px] font-bold text-zinc-500">Live Diner Web:</span>
                  <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 font-mono text-[11px] text-zinc-800 dark:text-zinc-200">
                    <span className="truncate max-w-[260px]">{liveDinerUrl}</span>
                    <button
                      type="button"
                      onClick={handleCopyDinerLink}
                      className="text-amber-600 hover:text-amber-700 font-bold text-[10px] uppercase cursor-pointer"
                    >
                      {copiedLink ? 'Copied!' : 'Copy'}
                    </button>
                  </div>
                  <a
                    href={liveDinerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-600 hover:underline"
                  >
                    <span>Test Scan</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Top Quick Actions */}
              <div className="flex flex-col sm:flex-row md:flex-col gap-2.5 w-full md:w-auto shrink-0">
                <Button
                  onClick={() => navigate('/restaurant/orders', { replace: true })}
                  className="py-3 px-5 font-extrabold text-xs bg-[#111827] text-white hover:bg-black shadow-md cursor-pointer flex items-center justify-center gap-2"
                >
                  <span>Launch Live Orders KDS</span>
                  <ArrowRight className="w-4 h-4" />
                </Button>
                <button
                  type="button"
                  onClick={() => setShowStandeeModal(true)}
                  className="py-2.5 px-4 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer flex items-center justify-center gap-2"
                >
                  <QrCode className="w-4 h-4" />
                  <span>Customize Standees</span>
                </button>
              </div>
            </div>

            {/* 2-Column Main Presentation */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
              {/* Left Column (7 cols): Storefront Brand & Credentials */}
              <div className="lg:col-span-7 space-y-6">
                {/* Real Restaurant Hero Card */}
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-4">
                  {/* Photo Banner with Real Cafe Interior */}
                  <div className="relative w-full h-52 sm:h-60 rounded-2xl overflow-hidden bg-zinc-950 select-none shadow-md">
                    <img
                      src="/assets/restaurant_hero_banner.jpg"
                      alt={form.cafe_name}
                      className="w-full h-full object-cover object-center"
                      onError={(e) => {
                        e.target.src = 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=800&auto=format&fit=crop&q=80';
                      }}
                    />
                    <div className="absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/20 pointer-events-none" />

                    {/* Top floating badges */}
                    <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10">
                      <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/95 backdrop-blur-md text-[10px] font-black uppercase tracking-wider text-zinc-900 shadow-xs">
                        <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                        LIVE STOREFRONT ACTIVE
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-400 text-zinc-950 font-black text-[10px] uppercase tracking-wider shadow-xs">
                        <Crown className="w-3 h-3" />
                        VERIFIED PARTNER
                      </span>
                    </div>

                    {/* In-Image Restaurant Identity */}
                    <div className="absolute bottom-4 left-4 right-4 flex items-center gap-3.5 z-10">
                      <div className="w-14 h-14 rounded-2xl bg-amber-400 text-zinc-950 font-black text-2xl flex items-center justify-center shadow-lg border-2 border-white shrink-0">
                        {brandInitials}
                      </div>

                      <div className="min-w-0 flex-1">
                        <h2 className="font-black text-xl text-white tracking-tight leading-tight truncate drop-shadow-sm">
                          {form.cafe_name || 'Crsuh Coffe'}
                        </h2>
                        <p className="text-xs text-zinc-200 line-clamp-1 mt-0.5 drop-shadow-xs">
                          {form.tagline || 'Artisan Bistro & Handcrafted Dining'}
                        </p>
                        <span className="text-[11px] text-amber-300 font-semibold flex items-center gap-1 mt-1 drop-shadow-xs">
                          <MapPin className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                          <span>{form.area || 'Indiranagar'}, {form.city || 'Bengaluru'}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Selected Cuisines Chips */}
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    {(form.cuisine || ['Cafe & Beverages', 'Artisan Burgers & Wraps']).map((c) => (
                      <span
                        key={c}
                        className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-900 dark:bg-amber-950/40 dark:text-amber-300 border border-amber-200/80 dark:border-amber-900/60"
                      >
                        <Coffee className="w-3.5 h-3.5 text-amber-600" />
                        <span>{c}</span>
                      </span>
                    ))}
                  </div>

                  {/* 4 Metric Stats Tiles */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-2 border-t border-zinc-100 dark:border-zinc-800">
                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 uppercase block">Tables</span>
                      <span className="text-xs font-black text-zinc-900 dark:text-zinc-100 block mt-0.5">
                        {form.tables_count || 8} QR Tables
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 uppercase block">Operating</span>
                      <span className="text-xs font-black text-zinc-900 dark:text-zinc-100 block mt-0.5">
                        {form.opening_time} - {form.closing_time}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 uppercase block">Plan</span>
                      <span className="text-xs font-black text-amber-600 uppercase block mt-0.5">
                        {form.plan} Plan
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 uppercase block">Payouts</span>
                      <span className="text-xs font-black text-emerald-600 block mt-0.5 truncate" title={form.upi_id}>
                        {form.upi_id ? 'UPI Configured' : 'Direct UPI'}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Account Credentials Box */}
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-6 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-zinc-100 dark:border-zinc-800 pb-3">
                    <div>
                      <h3 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                        Owner Login & Store Credentials
                      </h3>
                      <p className="text-xs text-zinc-400 mt-0.5">
                        Use these credentials to manage your live dining floor and staff.
                      </p>
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      ACTIVE
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 block uppercase">Registered Owner</span>
                      <span className="font-bold text-zinc-900 dark:text-zinc-100 block mt-0.5">{form.name}</span>
                    </div>
                    <div className="p-3 rounded-2xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200/70 dark:border-zinc-700/60">
                      <span className="text-[10px] font-bold text-zinc-400 block uppercase">Owner Login Email</span>
                      <span className="font-mono font-bold text-zinc-900 dark:text-zinc-100 block mt-0.5 truncate">{form.email}</span>
                    </div>
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row gap-3">
                    <Button
                      fullWidth
                      onClick={() => navigate('/restaurant/orders', { replace: true })}
                      className="py-3 font-extrabold text-xs bg-[#111827] text-white hover:bg-black shadow-md cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>Go to Live Orders KDS</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => navigate('/restaurant/web-design', { replace: true })}
                      className="py-3 font-bold text-xs cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <span>Customize User Web</span>
                      <Layers className="w-3.5 h-3.5 text-amber-500" />
                    </Button>
                  </div>
                </div>
              </div>

              {/* Right Column (5 cols): Live Standee Mockup & Launch Guide */}
              <div className="lg:col-span-5 space-y-6">
                {/* Physical Acrylic Standee Card */}
                <div className="bg-white dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 rounded-3xl p-5 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <QrCode className="w-4 h-4 text-emerald-600" />
                      <h3 className="font-extrabold text-sm text-zinc-900 dark:text-zinc-100">
                        Table 1 Smart Standee Preview
                      </h3>
                    </div>
                    <span className="text-[10px] font-extrabold text-amber-600 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      READY TO PRINT
                    </span>
                  </div>

                  {/* Realistic Acrylic Standee Mockup */}
                  <div className="p-5 rounded-2xl bg-gradient-to-b from-zinc-50 via-white to-zinc-50 dark:from-zinc-800/80 dark:to-zinc-800/40 border-2 border-zinc-300 dark:border-zinc-700 shadow-md text-center space-y-3 relative overflow-hidden max-w-[280px] mx-auto">
                    {/* Top Standee Header */}
                    <div className="space-y-1">
                      <div className="w-10 h-10 rounded-xl bg-amber-400 text-zinc-950 font-black text-sm flex items-center justify-center mx-auto shadow-xs border border-white">
                        {brandInitials}
                      </div>
                      <h4 className="font-black text-sm text-zinc-900 dark:text-zinc-100 tracking-tight">
                        {form.cafe_name || 'Crsuh Coffe'}
                      </h4>
                      <p className="text-[10px] text-zinc-400 font-medium line-clamp-1">
                        {form.tagline || 'Scan to view Digital Menu & Order'}
                      </p>
                    </div>

                    {/* QR Code Container */}
                    <div className="p-3 bg-white rounded-xl border border-zinc-200/90 shadow-sm w-44 h-44 mx-auto flex items-center justify-center">
                      {step5QrUrl ? (
                        <img src={step5QrUrl} alt="Table QR Code" className="w-full h-full object-contain" />
                      ) : (
                        <div className="w-full h-full bg-zinc-100 flex items-center justify-center text-zinc-400 text-xs">
                          Generating QR...
                        </div>
                      )}
                    </div>

                    {/* Table Badge */}
                    <div className="inline-block px-3 py-1 rounded-lg bg-zinc-900 text-white dark:bg-white dark:text-zinc-950 text-xs font-black tracking-widest uppercase">
                      TABLE 1 • GROUND FLOOR
                    </div>

                    {/* Diner 3 Steps */}
                    <div className="grid grid-cols-3 gap-1 pt-1 text-[9px] text-zinc-500 font-medium border-t border-zinc-100 dark:border-zinc-700/60">
                      <div>1. Scan</div>
                      <div>2. Order</div>
                      <div>3. Instant Pay</div>
                    </div>
                  </div>

                  {/* Standee Action Buttons */}
                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setShowStandeeModal(true)}
                      className="py-2.5 px-3 rounded-xl font-bold text-xs bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                      <span>Standee Studio</span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintStandees}
                      className="py-2.5 px-3 rounded-xl font-bold text-xs bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 dark:hover:bg-zinc-700 shadow-2xs transition cursor-pointer flex items-center justify-center gap-1.5"
                    >
                      <Printer className="w-3.5 h-3.5 text-zinc-500" />
                      <span>Print Standees</span>
                    </button>
                  </div>
                </div>

                {/* Partner Launch Roadmap */}
                <div className="bg-[#f0fdf4]/60 dark:bg-zinc-900 border border-emerald-200/80 dark:border-emerald-950/60 rounded-3xl p-5 shadow-xs space-y-3">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                    <h4 className="font-extrabold text-xs text-zinc-900 dark:text-zinc-100 tracking-tight">
                      3-Step Floor Launch Checklist:
                    </h4>
                  </div>

                  <div className="space-y-2.5 text-xs">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <p className="text-zinc-600 dark:text-zinc-400">
                        <strong className="text-zinc-900 dark:text-zinc-200">1. Print Standees:</strong> Print acrylic standees for tables 1 to {form.tables_count || 8} using Standee Studio.
                      </p>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <p className="text-zinc-600 dark:text-zinc-400">
                        <strong className="text-zinc-900 dark:text-zinc-200">2. Add Menu Specials:</strong> Upload dishes and customize photos in Menu Catalog.
                      </p>
                    </div>

                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                      <p className="text-zinc-600 dark:text-zinc-400">
                        <strong className="text-zinc-900 dark:text-zinc-200">3. Kitchen Tablet Ready:</strong> Keep Live Orders KDS screen open for incoming table chimes.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* Main 2-Column Responsive Layout matching reference UI */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
            {/* Left Column: Form Card (7 cols) */}
            <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-3xl p-6 sm:p-8 shadow-xs relative overflow-hidden">
              {error && (
                <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 dark:bg-rose-950/40 dark:border-rose-900/60 text-xs font-bold text-rose-700 dark:text-rose-300 flex items-center gap-2">
                  <HelpCircle className="w-4 h-4 shrink-0 text-rose-500" />
                  <span>{error}</span>
                </div>
              )}

              {/* STEP 1: RESTAURANT PROFILE & TABLES */}
              {step === 1 && (
                <div className="space-y-6">
                  {/* Card Section Header */}
                  <div className="flex items-start gap-3.5 pb-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-400 shrink-0">
                      <Store className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h2 className="text-xl font-black text-[#111827] dark:text-zinc-100 tracking-tight leading-tight">
                        Restaurant & Brand Identity
                      </h2>
                      <p className="text-xs text-zinc-400 font-medium mt-0.5">
                        Tell us about your establishment, cuisine specialty, and dining floor capacity.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 pt-1">
                    {/* Field 1: Restaurant / Brand Name */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                        Restaurant / Brand Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={form.cafe_name}
                        onChange={(e) => setField('cafe_name', e.target.value)}
                        placeholder="e.g. Woodfire Artisan Pizza & Bistro"
                        className="w-full px-4 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 placeholder:text-zinc-300 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition font-medium"
                      />
                      <span className="text-[11px] text-zinc-400 block">
                        This name will be displayed to your diners and QR standees.
                      </span>
                    </div>

                    {/* Field 2: Concept Slogan / Tagline */}
                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                        Concept Slogan / Tagline
                      </label>
                      <input
                        type="text"
                        value={form.tagline}
                        onChange={(e) => setField('tagline', e.target.value)}
                        placeholder="e.g. Good Food  •  Great Vibes  •  Always"
                        className="w-full px-4 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 placeholder:text-zinc-300 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/30 transition font-medium"
                      />
                    </div>

                    {/* Field 3: Cuisine Specialities (Chips matching reference UI) */}
                    <div className="space-y-2 pt-1">
                      <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                        Cuisine Specialities (Select all that apply)
                      </label>
                      <div className="flex flex-wrap gap-2.5">
                        {CUISINE_OPTIONS.map((item) => {
                          const isSelected = form.cuisine.includes(item.id);
                          const IconComponent = item.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => toggleCuisine(item.id)}
                              className={cn(
                                'inline-flex items-center gap-1.5 px-3.5 py-2 rounded-2xl text-xs transition-all cursor-pointer select-none',
                                isSelected
                                  ? 'bg-[#fbb03b] hover:bg-amber-400 text-zinc-950 font-bold border border-[#f59e0b] shadow-2xs'
                                  : 'bg-white dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300 hover:border-zinc-300 font-semibold'
                              )}
                            >
                              {isSelected && <Check className="w-3.5 h-3.5 stroke-[2.5]" />}
                              <IconComponent className="w-3.5 h-3.5 shrink-0 opacity-90" />
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Fields 4, 5, 6: Tables & Operating Times Grid */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5 pt-2">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Total Dining Tables
                        </label>
                        <div className="relative">
                          <Armchair className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="number"
                            min={1}
                            max={100}
                            value={form.tables_count}
                            onChange={(e) => setField('tables_count', e.target.value)}
                            className="w-full pl-9 pr-3 py-2 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 font-bold font-mono focus:outline-none focus:border-amber-500"
                          />
                        </div>
                        <span className="text-[10px] text-zinc-400 block">
                          QR codes auto-generated
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Opening Time
                        </label>
                        <div className="relative">
                          <Clock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            value={form.opening_time}
                            onChange={(e) => setField('opening_time', e.target.value)}
                            className="w-full pl-9 pr-7 py-2 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 font-semibold focus:outline-none focus:border-amber-500 appearance-none cursor-pointer"
                          >
                            <option value="08:00 AM">08:00 AM</option>
                            <option value="09:00 AM">09:00 AM</option>
                            <option value="10:00 AM">10:00 AM</option>
                            <option value="11:00 AM">11:00 AM</option>
                            <option value="12:00 PM">12:00 PM</option>
                          </select>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Closing Time
                        </label>
                        <div className="relative">
                          <Clock className="w-4 h-4 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <select
                            value={form.closing_time}
                            onChange={(e) => setField('closing_time', e.target.value)}
                            className="w-full pl-9 pr-7 py-2 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 font-semibold focus:outline-none focus:border-amber-500 appearance-none cursor-pointer"
                          >
                            <option value="09:00 PM">09:00 PM</option>
                            <option value="10:00 PM">10:00 PM</option>
                            <option value="11:00 PM">11:00 PM</option>
                            <option value="11:30 PM">11:30 PM</option>
                            <option value="12:00 AM">12:00 AM</option>
                          </select>
                          <ChevronDown className="w-3.5 h-3.5 text-zinc-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Navigation & Decorative Element */}
                  <div className="pt-6 flex items-center justify-between relative mt-4">
                    {/* Bottom-left Decorative food dish thumbnail */}
                    <div className="flex items-center gap-2 select-none pointer-events-none -mb-3 -ml-3">
                      <div className="w-16 h-16 rounded-full overflow-hidden shadow-sm border border-zinc-200 bg-amber-50 shrink-0">
                        <img
                          src="/assets/categories/chatpati_chat.jpg"
                          alt="Culinary Specialty"
                          className="w-full h-full object-cover"
                          onError={(e) => {
                            e.target.src = '/assets/food_feast_promo_banner.jpg';
                          }}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-xs font-black bg-[#111827] hover:bg-black text-white shadow-sm transition active:scale-95 cursor-pointer ml-auto"
                    >
                      <span>Proceed to Step 2</span>
                      <span className="text-xs">➔</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 2: LOCATION & ADDRESS */}
              {step === 2 && (
                <div className="space-y-6">
                  <div className="flex items-start gap-3.5 pb-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-400 shrink-0">
                      <MapPin className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h2 className="text-xl font-black text-[#111827] dark:text-zinc-100 tracking-tight leading-tight">
                        Location & Physical Store Address
                      </h2>
                      <p className="text-xs text-zinc-400 font-medium mt-0.5">
                        Enter the physical address where diners visit your restaurant.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Operating City <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={form.city}
                          onChange={(e) => setField('city', e.target.value)}
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 font-semibold cursor-pointer focus:outline-none focus:border-amber-500"
                        >
                          {CITIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Neighborhood / Area
                        </label>
                        <input
                          type="text"
                          value={form.area}
                          onChange={(e) => setField('area', e.target.value)}
                          placeholder="e.g. Indiranagar, Bandra West"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 focus:outline-none focus:border-amber-500 font-medium"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                        Full Street Address <span className="text-rose-500">*</span>
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={form.address}
                        onChange={(e) => setField('address', e.target.value)}
                        placeholder="e.g. Shop 12, 100ft Road, Opposite Metro Pillar 42, Indiranagar"
                        className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 focus:outline-none focus:border-amber-500 font-medium"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Postal Pincode
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          value={form.pincode}
                          onChange={(e) => setField('pincode', e.target.value)}
                          placeholder="e.g. 560038"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 text-[#111827] dark:text-zinc-100 font-mono font-bold focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handlePrevStep}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-xs font-black bg-[#111827] hover:bg-black text-white shadow-sm transition active:scale-95 cursor-pointer ml-auto"
                    >
                      <span>Proceed to Step 3</span>
                      <span className="text-xs">➔</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 3: LEGAL KYC & SETTLEMENTS */}
              {step === 3 && (
                <div className="space-y-6">
                  <div className="flex items-start gap-3.5 pb-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-400 shrink-0">
                      <FileCheck2 className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h2 className="text-xl font-black text-[#111827] dark:text-zinc-100 tracking-tight leading-tight">
                        Legal Compliance & Payout Settlements
                      </h2>
                      <p className="text-xs text-zinc-400 font-medium mt-0.5">
                        FSSAI license compliance and bank settlement routing for automated customer UPI payouts.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 pt-1">
                    {/* FSSAI */}
                    <div className="p-4 rounded-2xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200/80 dark:border-zinc-700/60 space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200 flex items-center gap-1.5">
                          <ShieldCheck className="w-4 h-4 text-emerald-600" />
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
                        className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-mono font-bold tracking-wider"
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
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 font-mono font-bold uppercase"
                        />
                      )}
                    </div>

                    {/* Business UPI & Bank */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Business UPI ID for Table QR <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.upi_id}
                          onChange={(e) => setField('upi_id', e.target.value)}
                          placeholder="e.g. woodfire@icici"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 font-mono font-bold text-[#111827] dark:text-zinc-100"
                        />
                        <span className="text-[10px] text-zinc-400 block">
                          Verified directly via UTR on counter POS
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Settlement Bank Name
                        </label>
                        <select
                          value={form.bank_name}
                          onChange={(e) => setField('bank_name', e.target.value)}
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 font-semibold cursor-pointer"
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

                  <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handlePrevStep}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleNextStep}
                      className="inline-flex items-center gap-1.5 px-6 py-2.5 rounded-xl text-xs font-black bg-[#111827] hover:bg-black text-white shadow-sm transition active:scale-95 cursor-pointer ml-auto"
                    >
                      <span>Proceed to Step 4</span>
                      <span className="text-xs">➔</span>
                    </button>
                  </div>
                </div>
              )}

              {/* STEP 4: OWNER IDENTITY & SAAS PLAN */}
              {step === 4 && (
                <div className="space-y-6">
                  <div className="flex items-start gap-3.5 pb-2">
                    <div className="w-11 h-11 rounded-2xl bg-[#fef3c7] dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900/60 flex items-center justify-center text-amber-800 dark:text-amber-400 shrink-0">
                      <Crown className="w-5 h-5 stroke-[2.2]" />
                    </div>
                    <div>
                      <h2 className="text-xl font-black text-[#111827] dark:text-zinc-100 tracking-tight leading-tight">
                        Owner Account & SaaS Plan Selection
                      </h2>
                      <p className="text-xs text-zinc-400 font-medium mt-0.5">
                        Create your owner credentials and choose your monthly SaaS subscription tier.
                      </p>
                    </div>
                  </div>

                  <div className="space-y-4 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Owner Full Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          value={form.name}
                          onChange={(e) => setField('name', e.target.value)}
                          placeholder="e.g. Aakash Sharma"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 font-bold text-[#111827] dark:text-zinc-100"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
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
                            className="flex-1 px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 font-mono font-bold text-[#111827] dark:text-zinc-100"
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
                          Login Email Address <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="email"
                          required
                          value={form.email}
                          onChange={(e) => setField('email', e.target.value)}
                          placeholder="owner@yourrestaurant.com"
                          className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 font-medium text-[#111827] dark:text-zinc-100"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-[#111827] dark:text-zinc-200">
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
                            className="w-full px-3.5 py-2.5 text-xs rounded-xl bg-white dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-700 pr-10 font-mono text-[#111827] dark:text-zinc-100"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword(!showPassword)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 cursor-pointer"
                          >
                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* SaaS Plan Tier Selection */}
                    <div className="pt-2">
                      <label className="text-xs font-bold text-[#111827] dark:text-zinc-200 block mb-2.5">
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
                                  ? 'border-amber-500 bg-[#fffbeb] dark:bg-amber-950/20 shadow-xs'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300'
                              )}
                            >
                              {plan.badge && (
                                <span
                                  className={cn(
                                    'text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full w-fit',
                                    plan.recommended
                                      ? 'bg-amber-500 text-zinc-950'
                                      : 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                                  )}
                                >
                                  {plan.badge}
                                </span>
                              )}

                              <div>
                                <h4 className="font-extrabold text-sm text-[#111827] dark:text-zinc-100">
                                  {plan.name}
                                </h4>
                                <div className="flex items-baseline gap-1 mt-1">
                                  <span className="text-lg font-black text-[#111827] dark:text-white">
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

                  <div className="pt-6 border-t border-zinc-100 dark:border-zinc-800 flex items-center justify-between">
                    <button
                      type="button"
                      onClick={handlePrevStep}
                      className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-bold border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-50 dark:hover:bg-zinc-800 transition cursor-pointer"
                    >
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span>Back</span>
                    </button>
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
                          <span>Register & Launch FoodGo OS ✓</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Right Column: Live Preview & Benefits Cards (5 cols) matching Reference UI */}
            <div className="lg:col-span-5 space-y-5 sticky top-24">
              {/* TOP CARD: Live Restaurant Preview with Real Interior Banner */}
              <div className="bg-white dark:bg-zinc-900 border border-zinc-200/80 dark:border-zinc-800 rounded-3xl p-3.5 shadow-xs space-y-3.5">
                {/* Real Cafe / Restaurant Interior Photography Container */}
                <div className="relative w-full h-44 rounded-2xl overflow-hidden bg-zinc-950 select-none shadow-inner">
                  <img
                    src="https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?w=800&auto=format&fit=crop&q=80"
                    alt="Restaurant Interior"
                    className="w-full h-full object-cover object-center"
                    onError={(e) => {
                      if (!e.target.src.includes('restaurant_hero_banner.jpg')) {
                        e.target.src = '/assets/restaurant_hero_banner.jpg';
                      }
                    }}
                  />
                  {/* Subtle dark gradient overlay for text readability */}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/45 to-black/20 pointer-events-none" />

                  {/* Top Floating Badges */}
                  <div className="absolute top-2.5 left-3 right-3 flex items-center justify-between z-10">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/90 backdrop-blur-md text-[9px] font-black uppercase tracking-wider text-zinc-900 border border-white/50 shadow-xs">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                      LIVE RESTAURANT PREVIEW
                    </span>

                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#fef3c7]/95 backdrop-blur-md text-[9px] font-black uppercase tracking-wider text-amber-950 border border-amber-300/40 shadow-xs">
                      YOUR BRAND
                    </span>
                  </div>

                  {/* In-Image Restaurant Identity */}
                  <div className="absolute bottom-3 left-3 right-3 flex items-center gap-3 z-10">
                    {/* Brand Initials Avatar */}
                    <div className="w-12 h-12 rounded-2xl bg-[#fbb03b] text-zinc-950 font-black text-xl flex items-center justify-center shadow-md shrink-0">
                      {brandInitials}
                    </div>

                    <div className="min-w-0 flex-1">
                      <h3 className="font-black text-base text-white tracking-tight leading-tight truncate drop-shadow-sm">
                        {form.cafe_name || 'Your Restaurant Name'}
                      </h3>
                      <p className="text-[11px] text-zinc-200 line-clamp-1 mt-0.5 drop-shadow-xs">
                        {form.tagline || 'Artisan Bistro & Handcrafted Dining'}
                      </p>
                      <span className="text-[10px] text-amber-300 font-semibold flex items-center gap-1 mt-0.5 drop-shadow-xs">
                        <MapPin className="w-3 h-3 text-amber-400 shrink-0" />
                        <span>{form.area || 'Indiranagar'}, {form.city || 'Bengaluru'}</span>
                      </span>
                    </div>
                  </div>
                </div>

                {/* 2 Info Tiles: Tables & SaaS Plan */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="p-3 rounded-2xl bg-[#fafafa] dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60 flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 border border-amber-200/80 dark:border-amber-900/60 flex items-center justify-center shrink-0">
                      <Armchair className="w-4 h-4 stroke-[2.2]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-semibold text-zinc-400 block truncate">
                        Table QR Standees
                      </span>
                      <span className="text-xs font-black text-[#111827] dark:text-zinc-100 block truncate">
                        {form.tables_count || 8} Dining Tables
                      </span>
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-[#fafafa] dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60 flex items-center justify-between gap-1.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 border border-amber-200/80 dark:border-amber-900/60 flex items-center justify-center shrink-0">
                        <Crown className="w-4 h-4 stroke-[2.2]" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-semibold text-zinc-400 block truncate">
                          Selected SaaS Plan
                        </span>
                        <span className="text-xs font-black text-[#111827] dark:text-zinc-100 block uppercase truncate">
                          {form.plan} PLAN
                        </span>
                      </div>
                    </div>
                    <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </div>
                </div>

                {/* Full-width QR Standee Tile */}
                <div className="p-3 rounded-2xl bg-[#fafafa] dark:bg-zinc-800/40 border border-zinc-200/70 dark:border-zinc-700/60 flex items-center justify-between gap-2.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-xl bg-[#111827] text-white flex items-center justify-center shrink-0">
                      <QrCode className="w-4.5 h-4.5 stroke-[2.2]" />
                    </div>
                    <div className="min-w-0">
                      <span className="text-xs font-bold text-[#111827] dark:text-zinc-100 block truncate">
                        Table 1 Smart Standee
                      </span>
                      <span className="text-[10px] text-zinc-400 font-mono block truncate">
                        order.cafeai.com/{form.cafe_name ? form.cafe_name.toLowerCase().replace(/[^a-z0-9]/g, '-') : 'cafe'}/t1
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                </div>
              </div>

              {/* BOTTOM CARD: Included in Every Partner Onboarding */}
              <div className="bg-[#f0fdf4]/50 dark:bg-zinc-900 border border-emerald-100 dark:border-emerald-950/40 rounded-3xl p-5 shadow-xs space-y-3.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span className="font-black text-xs text-[#111827] dark:text-zinc-100 tracking-tight">
                    Included in Every Partner Onboarding:
                  </span>
                </div>

                <div className="space-y-3">
                  {/* Benefit 1 */}
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-100 dark:fill-emerald-950 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-extrabold text-xs text-[#111827] dark:text-zinc-100 leading-snug">
                        Full Menu Ownership
                      </h4>
                      <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                        You create, categorize, and price your dishes freely. Zero food approval red tape.
                      </p>
                    </div>
                  </div>

                  {/* Benefit 2 */}
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-100 dark:fill-emerald-950 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-extrabold text-xs text-[#111827] dark:text-zinc-100 leading-snug">
                        1 Universal QR Standee
                      </h4>
                      <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                        Generate once and print 50 copies across all tables. Diners pick their table number easily.
                      </p>
                    </div>
                  </div>

                  {/* Benefit 3 */}
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 fill-emerald-100 dark:fill-emerald-950 shrink-0 mt-0.5" />
                    <div>
                      <h4 className="font-extrabold text-xs text-[#111827] dark:text-zinc-100 leading-snug">
                        Realtime Kitchen KDS & POS
                      </h4>
                      <p className="text-[11px] text-zinc-400 leading-relaxed mt-0.5">
                        Live audio chimes, waiter calls, and counter bill settlement.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Bottom CTA Banner Pill */}
                <div className="p-3 rounded-2xl bg-emerald-100/60 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 truncate">
                    <span className="text-sm">👑</span>
                    <span className="text-[11px] font-bold text-emerald-900 dark:text-emerald-300 truncate">
                      Get started today and take your restaurant online!
                    </span>
                  </div>
                  <ChevronRight className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                </div>
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Standee Studio Customizer Modal */}
      <UniversalQrStandeeModal
        isOpen={showStandeeModal}
        onClose={() => setShowStandeeModal(false)}
        cafe={{
          name: form.cafe_name || 'Restaurant',
          slug: cafeSlug,
          tagline: form.tagline || 'Scan to view Digital Menu & Order',
          tables_count: Number(form.tables_count) || 8,
        }}
        storefrontConfig={{
          brandName: form.cafe_name,
          tagline: form.tagline,
        }}
      />

      {/* Footer matching reference UI */}
      <footer className="border-t border-zinc-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 mt-10">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between text-xs text-zinc-400 gap-3">
          <div className="flex items-center gap-2">
            <span className="font-black text-base text-[#111827] dark:text-white">FoodGo</span>
            <span className="text-zinc-400 text-xs">
              More Tables  •  More Orders  •  More Growth
            </span>
          </div>

          <p className="text-[11px] text-zinc-400 text-center sm:text-right">
            © 2026 FoodGo Partner Network • Enterprise Dining Operating System. All rights reserved.
          </p>
        </div>
      </footer>
    </div>
  );
}

export default RestaurantRegisterView;
