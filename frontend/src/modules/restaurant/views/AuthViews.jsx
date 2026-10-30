'use client';

import * as React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  ChefHat,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  Store,
  User,
  Sparkles,
  ArrowRight,
  ArrowLeft,
  ShieldCheck,
  Check,
  CheckCircle2,
  MapPin,
  Clock,
  CreditCard,
  FileText,
  UtensilsCrossed,
  Coffee,
  ShoppingBag,
  Wine,
  Building2,
  Building,
  AlertCircle,
} from 'lucide-react';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { errorMessage, usePanelAuth, panelFetch } from '../api/client';
import { loginRequest, registerOwnerRequest } from '../api/hooks';

function useCompleteLogin() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const login = usePanelAuth((s) => s.login);
  return (session) => {
    qc.removeQueries({ queryKey: ['panel'] });
    login(session);
    navigate('/restaurant/orders', { replace: true });
  };
}

const BUSINESS_TYPES = [
  { id: 'restaurant', label: 'Restaurant', icon: UtensilsCrossed, desc: 'Dine-in full service' },
  { id: 'cafe', label: 'Cafe & Bistro', icon: Coffee, desc: 'Coffee, snacks & beverages' },
  { id: 'qsr', label: 'Fast Food / QSR', icon: ShoppingBag, desc: 'Quick counter ordering' },
  { id: 'bakery', label: 'Bakery & Sweets', icon: Store, desc: 'Bakes, cakes & desserts' },
  { id: 'bar', label: 'Bar & Lounge', icon: Wine, desc: 'Drinks, cocktails & dining' },
  { id: 'cloud_kitchen', label: 'Cloud Kitchen', icon: Building2, desc: 'Delivery & takeaway hub' },
];

const POPULAR_CUISINES = [
  'Multi-Cuisine',
  'North Indian & Mughlai',
  'Cafe, Brews & Continental',
  'Fast Food, Burgers & Shakes',
  'Italian, Wood-fired Pizza & Pasta',
  'South Indian & Tiffin',
  'Chinese & Pan-Asian',
  'Bakery, Pastries & Desserts',
];

const POPULAR_CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi NCR',
  'Hyderabad',
  'Pune',
  'Kolkata',
  'Chennai',
  'Jaipur',
  'Ahmedabad',
  'Chandigarh',
  'Other',
];

export function RestaurantAuthShell({ mode = 'login', onToggleMode }) {
  const complete = useCompleteLogin();
  const { session, hydrated, hydrate, login } = usePanelAuth();
  const navigate = useNavigate();

  const isSignUp = mode === 'register';

  // Login form state
  const [loginEmail, setLoginEmail] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');

  // Sign up multi-step state
  const [signUpStep, setSignUpStep] = React.useState(1); // 1: Business, 2: Location, 3: Owner, 4: Legal/Payout
  const [regForm, setRegForm] = React.useState({
    // Step 1: Establishment
    businessType: 'restaurant',
    cafeName: '',
    cuisine: 'Multi-Cuisine',
    tagline: '',

    // Step 2: Location & Hours
    city: 'Bengaluru',
    address: '',
    pincode: '',
    openingTime: '10:00 AM',
    closingTime: '11:00 PM',

    // Step 3: Owner Credentials
    ownerName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',

    // Step 4: Compliance & Payout
    upiId: '',
    fssaiNo: '',
    gstin: '',
    agreeTerms: true,
  });

  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  // Success state (Verified Dossier, No QR code at onboarding)
  const [onboardSuccess, setOnboardSuccess] = React.useState(null);

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  React.useEffect(() => {
    if (hydrated && session && !onboardSuccess && !isSignUp) {
      navigate('/restaurant/orders', { replace: true });
    }
  }, [hydrated, session, navigate, onboardSuccess, isSignUp]);

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await loginRequest(loginEmail.trim(), loginPassword);
      complete(res);
    } catch (err) {
      setError(errorMessage(err) || 'Incorrect email or password.');
    } finally {
      setLoading(false);
    }
  };

  const validateStep = (stepNumber) => {
    setError('');
    if (stepNumber === 1) {
      if (!regForm.cafeName.trim()) {
        setError('Please enter your establishment or restaurant name.');
        return false;
      }
      return true;
    }
    if (stepNumber === 2) {
      if (!regForm.address.trim()) {
        setError('Please enter your physical street address or locality.');
        return false;
      }
      return true;
    }
    if (stepNumber === 3) {
      if (!regForm.ownerName.trim()) {
        setError('Please enter the owner or manager name.');
        return false;
      }
      if (!regForm.phone.trim() || regForm.phone.trim().length < 10) {
        setError('Please enter a valid 10-digit mobile number.');
        return false;
      }
      if (!regForm.email.trim() || !regForm.email.includes('@')) {
        setError('Please enter a valid email address.');
        return false;
      }
      if (!regForm.password || regForm.password.length < 6) {
        setError('Password must be at least 6 characters.');
        return false;
      }
      if (regForm.password !== regForm.confirmPassword) {
        setError('Passwords do not match. Please re-enter.');
        return false;
      }
      return true;
    }
    return true;
  };

  const handleNextStep = (e) => {
    e.preventDefault();
    if (validateStep(signUpStep)) {
      setSignUpStep((s) => Math.min(s + 1, 4));
    }
  };

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!validateStep(3)) {
      setSignUpStep(3);
      return;
    }

    if (!regForm.agreeTerms) {
      setError('Please agree to the Terms of Service & Privacy Policy.');
      return;
    }

    setLoading(true);
    try {
      const res = await registerOwnerRequest({
        cafe_name: regForm.cafeName.trim(),
        name: regForm.ownerName.trim(),
        email: regForm.email.trim().toLowerCase(),
        phone: regForm.phone.trim(),
        password: regForm.password,
        business_type: regForm.businessType,
        cuisine: regForm.cuisine,
        tagline: regForm.tagline.trim() || `${regForm.cuisine} & Handcrafted Dining`,
        city: regForm.city.trim() || 'Bengaluru',
        address: regForm.address.trim() || `${regForm.city.trim()} Center`,
        pincode: regForm.pincode.trim() || '',
        opening_time: regForm.openingTime,
        closing_time: regForm.closingTime,
        upi_id: regForm.upiId.trim() || 'cafe@upi',
        fssai_no: regForm.fssaiNo.trim() || null,
        gstin: regForm.gstin.trim() || null,
        plan: 'free',
      });

      const sessionData = {
        ...res,
        cafe_name: res.cafe_name || regForm.cafeName.trim(),
        cafe_slug: res.cafe_slug,
        business_type: res.business_type || regForm.businessType,
        cuisine: regForm.cuisine,
        owner_name: regForm.ownerName.trim(),
        phone: regForm.phone.trim(),
        email: regForm.email.trim(),
        city: regForm.city.trim(),
        address: regForm.address.trim(),
        upi_id: regForm.upiId.trim() || 'cafe@upi',
        opening_time: regForm.openingTime,
        closing_time: regForm.closingTime,
        role: 'owner',
        status: 'pending_approval',
      };

      // Real production approval: Do NOT auto-login. Restaurant stays pending until Platform Admin approves.
      setOnboardSuccess(sessionData);
    } catch (err) {
      setError(errorMessage(err) || 'Registration failed. Please check your details.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = async () => {
    try {
      setLoading(true);
      const res = await panelFetch('/v1/auth/demo-login', { method: 'POST', anonymous: true });
      complete({
        access_token: res.access_token,
        cafe_id: res.cafe_id,
        role: res.role,
        name: res.name || 'Aakash Sharma (Owner)',
        cafe_name: 'The Good Food House',
        business_type: 'cafe',
      });
    } catch {
      complete({
        access_token:
          'demo.eyJuYW1lIjoiQWFrYXNoIFNoYXJtYSIsInN1YiI6InN0YWZmXzEiLCJyb2xlIjoib3duZXIiLCJleHAiOjk5OTk5OTk5OTl9.sig',
        cafe_id: '6ae31ca9fbeef1ac770df592',
        role: 'owner',
        name: 'Aakash Sharma (Owner)',
        cafe_name: 'The Good Food House',
        business_type: 'cafe',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-[#96a0f5] dark:bg-zinc-950 font-sans selection:bg-[#8594ef] selection:text-white lg:h-screen lg:overflow-hidden">
      {/* ===================== LEFT FULL-BLEED PANEL: 3D WAITER HERO ===================== */}
      <aside className="lg:w-[46%] xl:w-[44%] h-full min-h-[460px] lg:min-h-screen bg-gradient-to-b from-[#96a0f5] via-[#8594ef] to-[#6973da] text-white p-8 sm:p-12 lg:p-14 xl:p-16 flex flex-col justify-between relative overflow-hidden select-none shrink-0">
        {/* Soft background ambient lighting */}
        <div className="absolute top-0 right-0 w-[460px] h-[460px] bg-white/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-[400px] h-[400px] bg-indigo-950/15 rounded-full blur-3xl pointer-events-none" />

        {/* Top Brand Name */}
        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="flex items-center gap-2 group">
            <span className="font-serif text-3xl sm:text-4xl tracking-wide font-normal text-white drop-shadow-xs">
              FoodGo
            </span>
          </Link>
          <span className="text-xs font-semibold text-white/95 px-3.5 py-1.5 rounded-full bg-white/20 backdrop-blur-md shadow-xs">
            Restaurant OS
          </span>
        </div>

        {/* Hero Headline & Subtitle */}
        <div className="relative z-10 my-2 lg:my-0 pt-2">
          <h2 className="font-serif text-3xl sm:text-4xl lg:text-[46px] text-white font-normal leading-[1.12] tracking-tight drop-shadow-xs">
            Smart Dining<br />Academy
          </h2>
          <p className="mt-2.5 text-xs sm:text-sm text-indigo-100/90 leading-relaxed max-w-sm font-light">
            AI Table Waiter, Realtime Kitchen KDS chimes, and Instant Customer Orders built for modern cafes and restaurants.
          </p>
        </div>

        {/* Center 3D Waiter Character Illustration */}
        <div className="relative z-10 my-auto py-2 flex items-center justify-center">
          <div className="relative group flex flex-col items-center justify-center">
            <img
              src="/assets/waiter_3d_hero.png"
              alt="3D Restaurant Waiter Character"
              className="w-full max-w-[240px] sm:max-w-[280px] lg:max-w-[340px] xl:max-w-[380px] h-auto object-contain drop-shadow-[0_20px_35px_rgba(20,25,65,0.30)] transition-transform duration-500 group-hover:scale-[1.02] select-none pointer-events-none"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
                const fallback = e.currentTarget.nextElementSibling;
                if (fallback) fallback.style.display = 'flex';
              }}
            />
            <div className="w-36 sm:w-44 lg:w-52 h-3 bg-indigo-950/25 rounded-full blur-md -mt-1 pointer-events-none select-none" />
            <div
              style={{ display: 'none' }}
              className="w-56 h-56 rounded-full bg-white/20 backdrop-blur-md flex-col items-center justify-center p-6 text-center text-white"
            >
              <ChefHat className="w-16 h-16 stroke-[1.5] mb-2" />
              <span className="font-serif text-lg">FoodGo Waiter</span>
            </div>
          </div>
        </div>

        {/* Bottom subtle footer */}
        <div className="relative z-10 pt-2 flex items-center justify-between text-xs sm:text-sm text-indigo-100/80 font-light tracking-wide">
          <span>Enterprise Partner Network</span>
          <span>Verified Cloud Engine</span>
        </div>
      </aside>

      {/* ===================== RIGHT FULL-BLEED PANEL: EDITORIAL FORM ===================== */}
      <main className="lg:w-[54%] xl:w-[56%] h-full min-h-screen bg-white dark:bg-zinc-950 p-6 sm:p-10 lg:p-12 xl:p-16 flex flex-col justify-center relative lg:rounded-l-[48px] shadow-[-20px_0_50px_rgba(0,0,0,0.06)] overflow-y-auto">
        <ThemeToggle className="absolute top-6 right-6 sm:top-8 sm:right-8" />

        {/* ==================== ONBOARDING SUBMITTED (PENDING ADMIN APPROVAL) ==================== */}
        {onboardSuccess ? (
          <div className="w-full max-w-lg mx-auto space-y-5 animate-in fade-in zoom-in-95 duration-300">
            <div className="text-center space-y-2">
              <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 dark:bg-amber-950/60 dark:text-amber-400 flex items-center justify-center mx-auto shadow-sm">
                <Clock className="w-9 h-9" />
              </div>
              <span className="inline-block px-3.5 py-1 rounded-full text-[11px] font-bold tracking-wider uppercase bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                Application Submitted • Under Admin Review
              </span>
              <h2 className="font-serif text-3xl sm:text-4xl text-zinc-900 dark:text-zinc-100">
                Application Received!
              </h2>
              <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400 max-w-md mx-auto leading-relaxed">
                Thank you, <strong className="text-zinc-800 dark:text-zinc-200">{onboardSuccess.owner_name}</strong>. Your onboarding request for <strong className="text-zinc-800 dark:text-zinc-200">{onboardSuccess.cafe_name}</strong> has been safely recorded in MongoDB Atlas.
              </p>
            </div>

            {/* Prominent Verification Notice Banner */}
            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-900/50 text-amber-900 dark:text-amber-200 text-xs space-y-1.5 shadow-xs">
              <div className="flex items-center gap-2 font-bold text-amber-800 dark:text-amber-300">
                <ShieldCheck className="w-4 h-4 text-amber-600 shrink-0" />
                <span>Admin Approval Required Before Login</span>
              </div>
              <p className="text-[11px] leading-relaxed text-amber-800/90 dark:text-amber-300/80 font-normal">
                Platform Admin aapki request aur verification documents review karenge. Admin dwara approval milte hi aap apne registered email (<span className="font-semibold underline">{onboardSuccess.email}</span>) aur password se dashboard login kar sakenge.
              </p>
            </div>

            {/* Structured Dossier Summary Card */}
            <div className="p-5 rounded-3xl bg-[#fafafa] dark:bg-zinc-900 border border-zinc-200/90 dark:border-zinc-800 space-y-4 shadow-xs text-xs">
              <div className="flex items-center justify-between border-b border-zinc-200/70 dark:border-zinc-800 pb-3">
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block">Establishment</span>
                  <p className="font-extrabold text-base text-zinc-800 dark:text-zinc-100 capitalize">
                    {onboardSuccess.cafe_name}
                  </p>
                  <span className="text-[11px] text-zinc-400 capitalize">
                    Type: {onboardSuccess.business_type || 'Restaurant'}
                  </span>
                </div>
                <span className="px-3 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                  {onboardSuccess.cuisine || 'Multi-Cuisine'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-1">
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">City & Address</span>
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200 truncate">{onboardSuccess.city || 'Bengaluru'}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{onboardSuccess.address || 'Commercial Center'}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Registered Owner</span>
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">{onboardSuccess.owner_name}</p>
                  <p className="text-[11px] text-zinc-500 font-mono truncate">{onboardSuccess.phone || onboardSuccess.email}</p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Platform Status</span>
                  <p className="font-bold text-amber-600 dark:text-amber-400 uppercase tracking-wider text-[11px] flex items-center gap-1.5 mt-0.5">
                    <span className="w-2 h-2 rounded-full bg-amber-500 animate-pulse" />
                    Pending Approval
                  </p>
                </div>
                <div>
                  <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-wider block">Operating Hours</span>
                  <p className="font-semibold text-zinc-800 dark:text-zinc-200">
                    {onboardSuccess.opening_time || '10:00 AM'} - {onboardSuccess.closing_time || '11:00 PM'}
                  </p>
                </div>
              </div>
            </div>

            {/* Back to Sign In Action */}
            <div className="pt-2">
              <button
                type="button"
                onClick={() => {
                  setOnboardSuccess(null);
                  if (onToggleMode) onToggleMode('login');
                  navigate('/restaurant/login');
                }}
                className="w-full py-4 px-6 rounded-2xl bg-[#111827] text-white hover:bg-black font-bold text-sm shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Back to Restaurant Sign In</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full max-w-lg mx-auto">
            {/* Header: Title + Subtitle */}
            <header className="mb-6">
              <h1 className="font-serif text-3xl sm:text-4xl text-zinc-900 dark:text-zinc-50 font-normal tracking-tight leading-tight">
                Welcome to FoodGo.
              </h1>
              <p className="text-zinc-400 text-xs sm:text-sm mt-1.5 font-light">
                {isSignUp ? 'Complete your business profile & onboard in real time.' : 'Sign in to your restaurant dashboard & KDS.'}
              </p>

              {/* Mode Switcher Link */}
              <div className="mt-3.5 text-xs text-zinc-500 dark:text-zinc-400">
                {isSignUp ? (
                  <>
                    Already have an account?{' '}
                    <button
                      type="button"
                      onClick={() => (onToggleMode ? onToggleMode('login') : navigate('/restaurant/login'))}
                      className="text-[#8594ef] font-semibold hover:underline cursor-pointer"
                    >
                      Log in
                    </button>
                  </>
                ) : (
                  <>
                    Don&apos;t have an account?{' '}
                    <button
                      type="button"
                      onClick={() => (onToggleMode ? onToggleMode('register') : navigate('/restaurant/register'))}
                      className="text-[#8594ef] font-semibold hover:underline cursor-pointer"
                    >
                      Sign Up
                    </button>
                  </>
                )}
              </div>
            </header>

            {/* Error Banner */}
            {error && (
              <div className={`mb-4 p-3.5 rounded-2xl border text-xs font-semibold animate-in fade-in flex items-start gap-2.5 ${
                error.toLowerCase().includes('pending') || error.toLowerCase().includes('approval') || error.toLowerCase().includes('verification')
                  ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-200'
                  : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-700 dark:text-rose-300'
              }`}>
                {error.toLowerCase().includes('pending') || error.toLowerCase().includes('approval') ? (
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                )}
                <div className="flex-1 leading-relaxed">
                  <p className="font-bold">{error.toLowerCase().includes('pending') || error.toLowerCase().includes('approval') ? 'Application Under Admin Review' : 'Authentication Notice'}</p>
                  <p className="mt-0.5 font-normal">{error}</p>
                </div>
              </div>
            )}

            {/* ===================== SIGN UP WIZARD ===================== */}
            {isSignUp ? (
              <div className="space-y-4">
                {/* Step Progress Indicators */}
                <div className="flex items-center justify-between pb-2 border-b border-zinc-100 dark:border-zinc-800 text-[11px] font-bold">
                  <button
                    type="button"
                    onClick={() => setSignUpStep(1)}
                    className={`cursor-pointer transition flex items-center gap-1.5 ${
                      signUpStep === 1 ? 'text-[#8594ef]' : 'text-zinc-400'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                      signUpStep === 1 ? 'bg-[#8594ef] text-white' : 'bg-zinc-100 dark:bg-zinc-800'
                    }`}>1</span>
                    <span>Business</span>
                  </button>

                  <div className="h-[1px] flex-1 mx-2 bg-zinc-200 dark:bg-zinc-800" />

                  <button
                    type="button"
                    onClick={() => validateStep(1) && setSignUpStep(2)}
                    className={`cursor-pointer transition flex items-center gap-1.5 ${
                      signUpStep === 2 ? 'text-[#8594ef]' : 'text-zinc-400'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                      signUpStep === 2 ? 'bg-[#8594ef] text-white' : 'bg-zinc-100 dark:bg-zinc-800'
                    }`}>2</span>
                    <span>Location</span>
                  </button>

                  <div className="h-[1px] flex-1 mx-2 bg-zinc-200 dark:bg-zinc-800" />

                  <button
                    type="button"
                    onClick={() => validateStep(1) && validateStep(2) && setSignUpStep(3)}
                    className={`cursor-pointer transition flex items-center gap-1.5 ${
                      signUpStep === 3 ? 'text-[#8594ef]' : 'text-zinc-400'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                      signUpStep === 3 ? 'bg-[#8594ef] text-white' : 'bg-zinc-100 dark:bg-zinc-800'
                    }`}>3</span>
                    <span>Owner</span>
                  </button>

                  <div className="h-[1px] flex-1 mx-2 bg-zinc-200 dark:bg-zinc-800" />

                  <button
                    type="button"
                    onClick={() => validateStep(1) && validateStep(2) && validateStep(3) && setSignUpStep(4)}
                    className={`cursor-pointer transition flex items-center gap-1.5 ${
                      signUpStep === 4 ? 'text-[#8594ef]' : 'text-zinc-400'
                    }`}
                  >
                    <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] ${
                      signUpStep === 4 ? 'bg-[#8594ef] text-white' : 'bg-zinc-100 dark:bg-zinc-800'
                    }`}>4</span>
                    <span>Legal</span>
                  </button>
                </div>

                {/* FORM CONTENT BY STEP */}
                {/* STEP 1: BUSINESS TYPE & DETAILS */}
                {signUpStep === 1 && (
                  <div className="space-y-4 animate-in fade-in duration-200">
                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-2">
                        What type of establishment are you?
                      </label>
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                        {BUSINESS_TYPES.map((bt) => {
                          const Icon = bt.icon;
                          const active = regForm.businessType === bt.id;
                          return (
                            <button
                              key={bt.id}
                              type="button"
                              onClick={() => setRegForm({ ...regForm, businessType: bt.id })}
                              className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                                active
                                  ? 'border-[#8594ef] bg-[#8594ef]/10 dark:bg-[#8594ef]/20 ring-2 ring-[#8594ef]/30 shadow-xs'
                                  : 'border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 hover:border-zinc-300'
                              }`}
                            >
                              <div className="flex items-center justify-between mb-1.5">
                                <Icon className={`w-4 h-4 ${active ? 'text-[#8594ef]' : 'text-zinc-400'}`} />
                                {active && <Check className="w-3.5 h-3.5 text-[#8594ef]" />}
                              </div>
                              <span className={`text-xs font-bold block ${active ? 'text-[#8594ef]' : 'text-zinc-800 dark:text-zinc-200'}`}>
                                {bt.label}
                              </span>
                              <span className="text-[10px] text-zinc-400 line-clamp-1">{bt.desc}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        Establishment Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Royal Spice Bistro & Cafe"
                        value={regForm.cafeName}
                        onChange={(e) => setRegForm({ ...regForm, cafeName: e.target.value })}
                        className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Cuisine Specialty
                        </label>
                        <select
                          value={regForm.cuisine}
                          onChange={(e) => setRegForm({ ...regForm, cuisine: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium cursor-pointer"
                        >
                          {POPULAR_CUISINES.map((c) => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Tagline / Brand Bio
                        </label>
                        <input
                          type="text"
                          placeholder="e.g. Artisan Espresso & Handcrafted Pizzas"
                          value={regForm.tagline}
                          onChange={(e) => setRegForm({ ...regForm, tagline: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                      </div>
                    </div>

                    <div className="pt-2">
                      <button
                        type="button"
                        onClick={handleNextStep}
                        className="w-full py-3.5 px-6 rounded-2xl bg-[#8594ef] hover:bg-[#7382e8] text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Next: Location & Operating Hours</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 2: LOCATION & OPERATING HOURS */}
                {signUpStep === 2 && (
                  <div className="space-y-4 animate-in fade-in duration-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Operating City <span className="text-rose-500">*</span>
                        </label>
                        <select
                          value={regForm.city}
                          onChange={(e) => setRegForm({ ...regForm, city: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium cursor-pointer"
                        >
                          {POPULAR_CITIES.map((city) => (
                            <option key={city} value={city}>{city}</option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Postal Pincode
                        </label>
                        <input
                          type="text"
                          maxLength={6}
                          placeholder="e.g. 560038"
                          value={regForm.pincode}
                          onChange={(e) => setRegForm({ ...regForm, pincode: e.target.value.replace(/\D/g, '') })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        Full Street Address / Locality <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="e.g. Shop 12, 100ft Road, Indiranagar"
                        value={regForm.address}
                        onChange={(e) => setRegForm({ ...regForm, address: e.target.value })}
                        className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Opening Time
                        </label>
                        <input
                          type="text"
                          placeholder="10:00 AM"
                          value={regForm.openingTime}
                          onChange={(e) => setRegForm({ ...regForm, openingTime: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Closing Time
                        </label>
                        <input
                          type="text"
                          placeholder="11:00 PM"
                          value={regForm.closingTime}
                          onChange={(e) => setRegForm({ ...regForm, closingTime: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSignUpStep(1)}
                        className="py-3.5 px-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleNextStep}
                        className="flex-1 py-3.5 px-6 rounded-2xl bg-[#8594ef] hover:bg-[#7382e8] text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Next: Owner Credentials</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 3: OWNER CREDENTIALS */}
                {signUpStep === 3 && (
                  <div className="space-y-4 animate-in fade-in duration-200">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Owner / Manager Name <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Rajesh Verma"
                          value={regForm.ownerName}
                          onChange={(e) => setRegForm({ ...regForm, ownerName: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Contact Mobile Number <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="tel"
                          required
                          maxLength={10}
                          placeholder="10-digit mobile"
                          value={regForm.phone}
                          onChange={(e) => setRegForm({ ...regForm, phone: e.target.value.replace(/\D/g, '') })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium font-mono"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        Official Login Email <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="email"
                        required
                        placeholder="owner@myrestaurant.com"
                        value={regForm.email}
                        onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                        className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="relative">
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Password <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          placeholder="Min 6 characters"
                          value={regForm.password}
                          onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                      </div>

                      <div className="relative">
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          Confirm Password <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type={showPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          placeholder="Re-enter password"
                          value={regForm.confirmPassword}
                          onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword(!showPassword)}
                          className="absolute right-3.5 top-8 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div className="pt-2 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSignUpStep(2)}
                        className="py-3.5 px-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleNextStep}
                        className="flex-1 py-3.5 px-6 rounded-2xl bg-[#8594ef] hover:bg-[#7382e8] text-white font-bold text-xs sm:text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <span>Next: Settlement & Legal Info</span>
                        <ArrowRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {/* STEP 4: COMPLIANCE, PAYOUT & SUBMIT */}
                {signUpStep === 4 && (
                  <form onSubmit={handleRegisterSubmit} className="space-y-4 animate-in fade-in duration-200">
                    <div>
                      <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                        Settlement UPI ID (Direct Customer Payments)
                      </label>
                      <input
                        type="text"
                        placeholder="e.g. myrestaurant@okhdfcbank or 9876543210@upi"
                        value={regForm.upiId}
                        onChange={(e) => setRegForm({ ...regForm, upiId: e.target.value })}
                        className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium font-mono"
                      />
                      <span className="text-[10px] text-zinc-400 mt-1 block">
                        Diner UPI payments deposit directly to your account.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          FSSAI License (Optional)
                        </label>
                        <input
                          type="text"
                          maxLength={14}
                          placeholder="14-digit FSSAI No."
                          value={regForm.fssaiNo}
                          onChange={(e) => setRegForm({ ...regForm, fssaiNo: e.target.value })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium font-mono"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-bold text-zinc-700 dark:text-zinc-300 mb-1">
                          GSTIN Number (Optional)
                        </label>
                        <input
                          type="text"
                          maxLength={15}
                          placeholder="15-char GST Number"
                          value={regForm.gstin}
                          onChange={(e) => setRegForm({ ...regForm, gstin: e.target.value.toUpperCase() })}
                          className="w-full px-4 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium font-mono"
                        />
                      </div>
                    </div>

                    {/* Terms Checkbox */}
                    <div className="pt-1 text-xs text-zinc-500 dark:text-zinc-400">
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          required
                          checked={regForm.agreeTerms}
                          onChange={(e) => setRegForm({ ...regForm, agreeTerms: e.target.checked })}
                          className="mt-0.5 rounded text-[#8594ef] focus:ring-[#8594ef]"
                        />
                        <span>
                          I confirm that the information provided is accurate and agree to FoodGo&apos;s{' '}
                          <span className="text-[#8594ef] font-semibold hover:underline">Terms & Privacy Policy</span>.
                        </span>
                      </label>
                    </div>

                    <div className="pt-2 flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => setSignUpStep(3)}
                        className="py-3.5 px-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-300 font-bold text-xs transition cursor-pointer flex items-center gap-1.5"
                      >
                        <ArrowLeft className="w-3.5 h-3.5" />
                        <span>Back</span>
                      </button>

                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 py-4 px-6 rounded-2xl bg-[#8594ef] hover:bg-[#7382e8] active:scale-[0.99] text-white font-bold text-xs sm:text-sm shadow-lg shadow-indigo-300/30 dark:shadow-none transition-all cursor-pointer flex items-center justify-center gap-2"
                      >
                        {loading ? (
                          <span>Registering on MongoDB Atlas…</span>
                        ) : (
                          <>
                            <span>Complete Onboarding & Launch</span>
                            <ArrowRight className="w-4 h-4" />
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            ) : (
              /* ================= LOGIN / SIGN IN FORM ================= */
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Staff or Owner Email
                  </label>
                  <div className="relative">
                    <input
                      type="email"
                      autoComplete="username"
                      required
                      placeholder="owner@myrestaurant.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="w-full px-4 py-3.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="current-password"
                      required
                      placeholder="Password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full px-4 py-3.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8594ef]/25 focus:border-[#8594ef] transition font-medium"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Primary Button */}
                <div className="pt-2">
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-4 px-6 rounded-2xl bg-[#8594ef] hover:bg-[#7382e8] active:scale-[0.99] text-white font-bold text-sm sm:text-base shadow-lg shadow-indigo-300/30 dark:shadow-none transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <span>Signing in…</span>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>

                {/* 1-Click Quick Demo Pill */}
                <div className="pt-2">
                  <button
                    type="button"
                    onClick={handleQuickDemo}
                    className="w-full py-3 px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-xs sm:text-sm font-semibold text-zinc-700 dark:text-zinc-300 transition flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 text-[#8594ef]" />
                    <span>Quick Demo: The Good Food House (Owner)</span>
                  </button>
                </div>
              </form>
            )}

            {/* Bottom Security Footer */}
            <footer className="mt-8 pt-5 border-t border-zinc-100 dark:border-zinc-800/60 flex items-center justify-between text-xs text-zinc-400 font-light">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                256-bit Encrypted
              </span>
              <span>FoodGo Cloud v2.1</span>
            </footer>
          </div>
        )}
      </main>
    </div>
  );
}

/**
 * LoginView: renders the full-screen 3D Waiter card in 'login' mode.
 */
export function LoginView() {
  const [mode, setMode] = React.useState('login');
  return <RestaurantAuthShell mode={mode} onToggleMode={setMode} />;
}

/**
 * RegisterView: renders the full-screen 3D Waiter card in 'register' mode.
 */
export function RegisterView() {
  const [mode, setMode] = React.useState('register');
  return <RestaurantAuthShell mode={mode} onToggleMode={setMode} />;
}

export { RestaurantRegisterView } from './RestaurantRegisterView';
export default LoginView;
