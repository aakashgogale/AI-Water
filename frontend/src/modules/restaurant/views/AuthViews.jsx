'use client';

import * as React from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import QRCode from 'qrcode';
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
  ShieldCheck,
  Check,
  CheckCircle2,
  ExternalLink,
  Printer,
  Crown,
  QrCode,
} from 'lucide-react';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { errorMessage, usePanelAuth } from '../api/client';
import { loginRequest, registerOwnerRequest } from '../api/hooks';
import { UniversalQrStandeeModal } from '@/shared/components/UniversalQrStandeeModal';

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

/**
 * 3D Waiter Auth & Onboarding Layout Shell
 * Faithfully matches the modern pastel card reference:
 * - Left Panel: Soft pastel lavender/periwinkle (#8b9af3) with editorial serif heading,
 *   subtle subtitle, 3D clay restaurant waiter character, and bottom social links.
 * - Right Panel: Crisp white curved card (rounded-l-[44px]) with editorial serif title,
 *   subtitle, clean 2-column input fields, and matching pastel primary button.
 */
export function RestaurantAuthShell({ mode = 'login', onToggleMode }) {
  const complete = useCompleteLogin();
  const { session, hydrated, hydrate, login } = usePanelAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const isSignUp = mode === 'register';

  // Login state
  const [loginEmail, setLoginEmail] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');

  // Sign up state matching reference fields
  const [regForm, setRegForm] = React.useState({
    cafeName: '',
    ownerName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    tablesCount: 8,
    cuisine: 'Cafe & Beverages',
    receiveNews: true,
    agreeTerms: true,
  });

  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  // Success Step 5 state
  const [onboardSuccess, setOnboardSuccess] = React.useState(null);
  const [step5QrUrl, setStep5QrUrl] = React.useState('');
  const [copiedLink, setCopiedLink] = React.useState(false);
  const [showStandeeModal, setShowStandeeModal] = React.useState(false);

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  React.useEffect(() => {
    if (hydrated && session && !onboardSuccess) {
      navigate('/restaurant/orders', { replace: true });
    }
  }, [hydrated, session, navigate, onboardSuccess]);

  // Generate Table 1 QR on successful onboarding
  const cafeSlug = (onboardSuccess?.cafe_name || regForm.cafeName || 'restaurant')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)+/g, '');
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const liveDinerUrl = `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}`;

  React.useEffect(() => {
    if (!onboardSuccess) return;
    const targetUrl = `${origin}/user/welcome?cafe=${encodeURIComponent(cafeSlug)}&table=1`;
    QRCode.toDataURL(targetUrl, {
      width: 400,
      margin: 1.5,
      color: { dark: '#111827', light: '#FFFFFF' },
      errorCorrectionLevel: 'H',
    })
      .then((url) => setStep5QrUrl(url))
      .catch(() => {
        setStep5QrUrl(
          `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(targetUrl)}`
        );
      });
  }, [onboardSuccess, cafeSlug, origin]);

  const handleCopyDinerLink = async () => {
    try {
      await navigator.clipboard.writeText(liveDinerUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {}
  };

  const handlePrintStandees = () => {
    const win = window.open('', '_blank');
    if (!win) return;
    const tableCount = Math.min(Number(regForm.tablesCount) || 8, 20);
    const cards = Array.from({ length: tableCount }, (_, i) => {
      const tblNum = i + 1;
      const url = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(
        `${origin}/user/welcome?cafe=${cafeSlug}&table=${tblNum}`
      )}`;
      return `
        <div class="card">
          <div class="brand">${regForm.cafeName || 'Restaurant'}</div>
          <div class="tagline">Scan to view Digital Menu & Order</div>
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
          <title>${regForm.cafeName || 'FoodGo'} - Standees</title>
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

  const handleRegisterSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (regForm.password !== regForm.confirmPassword) {
      setError('Passwords do not match. Please re-enter.');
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
        tables_count: Number(regForm.tablesCount) || 8,
        tagline: 'Artisan Bistro & Handcrafted Dining',
        plan: 'free',
      });
      login(res);
      setOnboardSuccess({
        ...res,
        cafe_name: regForm.cafeName.trim(),
        owner_name: regForm.ownerName.trim(),
        tables_count: Number(regForm.tablesCount) || 8,
      });
    } catch (err) {
      setError(errorMessage(err) || 'Registration failed. Please check your details.');
    } finally {
      setLoading(false);
    }
  };

  const handleQuickDemo = () => {
    complete({
      access_token:
        'demo.eyJuYW1lIjoiQWFrYXNoIFNoYXJtYSIsInN1YiI6InN0YWZmXzEiLCJyb2xlIjoib3duZXIiLCJleHAiOjk5OTk5OTk5OTl9.sig',
      cafe_id: 'cafe_demo_01',
      role: 'owner',
      name: 'Aakash Sharma (Owner)',
      cafe_name: 'The Good Food House',
    });
  };

  return (
    <div className="min-h-screen bg-[#eceff8] dark:bg-[#0c0e17] flex items-center justify-center p-3 sm:p-6 lg:p-10 font-sans selection:bg-[#8596f5] selection:text-white">
      {/* Main Elevated Card matching the exact reference UI */}
      <div className="w-full max-w-[1080px] bg-white dark:bg-zinc-900 rounded-[38px] shadow-2xl shadow-indigo-950/10 border border-white/80 dark:border-zinc-800/80 overflow-hidden flex flex-col lg:flex-row relative transition-all">
        {/* ===================== LEFT PANEL: 3D WAITER HERO ===================== */}
        <aside className="lg:w-[48%] bg-gradient-to-b from-[#8f9df7] via-[#8596f5] to-[#7889eb] text-white p-8 sm:p-10 lg:p-12 flex flex-col justify-between relative overflow-hidden select-none min-h-[460px] lg:min-h-[640px]">
          {/* Subtle soft lighting glows */}
          <div className="absolute top-0 right-0 w-80 h-80 bg-white/15 rounded-full blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-0 w-72 h-72 bg-indigo-900/10 rounded-full blur-2xl pointer-events-none" />

          {/* Top Brand Name */}
          <div className="relative z-10 flex items-center justify-between">
            <Link to="/" className="flex items-center gap-2 group">
              <span className="font-serif text-2xl tracking-wide font-normal text-white drop-shadow-xs">
                FoodGo
              </span>
            </Link>
            <span className="text-[11px] font-semibold text-white/90 px-3 py-1 rounded-full bg-white/20 backdrop-blur-md">
              Restaurant OS
            </span>
          </div>

          {/* Hero Headline & Subtitle matching 'Design Academy' style */}
          <div className="relative z-10 my-2 lg:my-0 pt-4">
            <h2 className="font-serif text-3xl sm:text-4xl lg:text-[42px] text-white font-normal leading-[1.15] tracking-tight drop-shadow-xs">
              Smart Dining<br />Academy
            </h2>
            <p className="mt-2.5 text-xs sm:text-[13px] text-indigo-100/90 leading-relaxed max-w-sm font-light">
              AI Table Waiter, Realtime Kitchen KDS chimes, and One-Tap QR Standees built for modern cafes and restaurants.
            </p>
          </div>

          {/* Center 3D Waiter Character Illustration */}
          <div className="relative z-10 my-auto py-2 flex items-center justify-center">
            <div className="relative group">
              <img
                src="/assets/waiter_3d_hero.png"
                alt="3D Restaurant Waiter Character"
                className="w-full max-w-[270px] sm:max-w-[310px] lg:max-w-[340px] h-auto object-contain drop-shadow-[0_20px_35px_rgba(30,41,89,0.35)] transition-transform duration-500 group-hover:scale-[1.03]"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  const fallback = e.currentTarget.nextElementSibling;
                  if (fallback) fallback.style.display = 'flex';
                }}
              />
              {/* Fallback stylized 3D avatar */}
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
          <div className="relative z-10 pt-4 flex items-center justify-between text-[11px] text-indigo-100/80 font-light tracking-wide">
            <span>Instagram/Facebook</span>
            <span>FoodGo Partner Network</span>
          </div>
        </aside>

        {/* ===================== RIGHT PANEL: CRISP CURVED FORM ===================== */}
        <main className="lg:w-[52%] bg-white dark:bg-zinc-900 p-8 sm:p-10 lg:p-12 flex flex-col justify-center relative lg:rounded-l-[44px] shadow-[-14px_0_35px_rgba(0,0,0,0.03)]">
          <ThemeToggle className="absolute top-6 right-6" />

          {/* If Onboarding Succeeded: Show Celebratory Standee Preview */}
          {onboardSuccess ? (
            <div className="w-full max-w-md mx-auto space-y-5 animate-in fade-in duration-300">
              <div className="text-center space-y-1.5">
                <div className="w-12 h-12 rounded-2xl bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto shadow-xs">
                  <CheckCircle2 className="w-7 h-7" />
                </div>
                <h2 className="font-serif text-2xl text-zinc-900 dark:text-zinc-100">
                  Welcome, {onboardSuccess.cafe_name}!
                </h2>
                <p className="text-xs text-zinc-500">
                  Your restaurant is live with {onboardSuccess.tables_count || 8} tables and AI Waiter engine.
                </p>
              </div>

              {/* Standee Preview Box */}
              <div className="p-4 rounded-2xl bg-[#fafafa] dark:bg-zinc-800/50 border border-zinc-200/90 dark:border-zinc-700/80 text-center space-y-3">
                <span className="text-[10px] font-bold text-zinc-400 uppercase tracking-widest block">
                  Table 1 Standee Preview
                </span>
                <div className="w-40 h-40 bg-white p-2.5 rounded-xl border border-zinc-200 mx-auto shadow-2xs flex items-center justify-center">
                  {step5QrUrl ? (
                    <img src={step5QrUrl} alt="Table 1 QR" className="w-full h-full object-contain" />
                  ) : (
                    <span className="text-xs text-zinc-400">Loading QR…</span>
                  )}
                </div>
                <div className="inline-block px-3 py-1 rounded-lg bg-zinc-900 text-white text-[11px] font-black uppercase tracking-wider">
                  TABLE 1 • GROUND FLOOR
                </div>

                <div className="pt-2 flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowStandeeModal(true)}
                    className="py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                    <span>Standee Studio</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePrintStandees}
                    className="py-2 px-3 rounded-xl bg-white dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 text-zinc-800 dark:text-zinc-200 hover:bg-zinc-50 text-xs font-bold shadow-2xs transition cursor-pointer flex items-center gap-1.5"
                  >
                    <Printer className="w-3.5 h-3.5 text-zinc-500" />
                    <span>Print Standees</span>
                  </button>
                </div>
              </div>

              {/* Live Link & Launch Actions */}
              <div className="space-y-3 pt-2">
                <div className="p-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/30 border border-zinc-200/80 dark:border-zinc-700/60 flex items-center justify-between text-xs">
                  <span className="font-mono text-[11px] text-zinc-700 dark:text-zinc-300 truncate max-w-[220px]">
                    {liveDinerUrl}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyDinerLink}
                    className="text-[#7c8df6] font-bold text-[11px] uppercase cursor-pointer"
                  >
                    {copiedLink ? 'Copied!' : 'Copy'}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => navigate('/restaurant/orders', { replace: true })}
                  className="w-full py-3.5 px-6 rounded-2xl bg-[#111827] text-white hover:bg-black font-bold text-sm shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>Launch Live Orders KDS</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="w-full max-w-md mx-auto">
              {/* Header: Serif Welcome Title + Subtitle */}
              <header className="mb-6">
                <h1 className="font-serif text-[28px] sm:text-[34px] text-zinc-900 dark:text-zinc-50 font-normal tracking-tight">
                  Welcome to FoodGo.
                </h1>
                <p className="text-zinc-400 text-xs sm:text-sm mt-1 font-light">
                  {isSignUp ? "Let's help you get started." : 'Sign in to your restaurant dashboard & KDS.'}
                </p>

                {/* Mode Switcher Link */}
                <div className="mt-4 text-xs text-zinc-500 dark:text-zinc-400">
                  {isSignUp ? (
                    <>
                      Already have an account?{' '}
                      <button
                        type="button"
                        onClick={() => (onToggleMode ? onToggleMode('login') : navigate('/restaurant/login'))}
                        className="text-[#7c8df6] font-semibold hover:underline cursor-pointer"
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
                        className="text-[#7c8df6] font-semibold hover:underline cursor-pointer"
                      >
                        Sign Up
                      </button>
                    </>
                  )}
                </div>
              </header>

              {/* Error Message */}
              {error && (
                <div className="mb-5 p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 text-xs font-semibold text-rose-700 dark:text-rose-300 animate-in fade-in">
                  {error}
                </div>
              )}

              {/* Form */}
              {isSignUp ? (
                /* ================= SIGN UP / ONBOARDING FORM ================= */
                <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                  {/* Row 1: Restaurant Name & Owner Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <input
                        type="text"
                        required
                        placeholder="Restaurant Name"
                        value={regForm.cafeName}
                        onChange={(e) => setRegForm({ ...regForm, cafeName: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                    </div>
                    <div>
                      <input
                        type="text"
                        required
                        placeholder="Owner Name"
                        value={regForm.ownerName}
                        onChange={(e) => setRegForm({ ...regForm, ownerName: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                    </div>
                  </div>

                  {/* Row 2: Phone & Email */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <input
                        type="tel"
                        required
                        maxLength={10}
                        placeholder="Phone"
                        value={regForm.phone}
                        onChange={(e) => setRegForm({ ...regForm, phone: e.target.value.replace(/\D/g, '') })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium font-mono"
                      />
                    </div>
                    <div>
                      <input
                        type="email"
                        required
                        placeholder="Email"
                        value={regForm.email}
                        onChange={(e) => setRegForm({ ...regForm, email: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                    </div>
                  </div>

                  {/* Row 3: Password & Confirm Password */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        placeholder="Password"
                        value={regForm.password}
                        onChange={(e) => setRegForm({ ...regForm, password: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                    </div>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        placeholder="Confirm Password"
                        value={regForm.confirmPassword}
                        onChange={(e) => setRegForm({ ...regForm, confirmPassword: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>

                  {/* Row 4: Tables Count & Cuisines */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <select
                        value={regForm.tablesCount}
                        onChange={(e) => setRegForm({ ...regForm, tablesCount: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium cursor-pointer"
                      >
                        <option value={4}>4 Dining Tables</option>
                        <option value={8}>8 Dining Tables (Standard)</option>
                        <option value={12}>12 Dining Tables</option>
                        <option value={20}>20 Dining Tables</option>
                      </select>
                    </div>
                    <div>
                      <select
                        value={regForm.cuisine}
                        onChange={(e) => setRegForm({ ...regForm, cuisine: e.target.value })}
                        className="w-full px-3.5 py-2.5 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium cursor-pointer"
                      >
                        <option value="Cafe & Beverages">Cafe & Beverages</option>
                        <option value="Fast Food & Burgers">Fast Food & Burgers</option>
                        <option value="Fine Dining & Bistro">Fine Dining & Bistro</option>
                        <option value="Bakery & Desserts">Bakery & Desserts</option>
                      </select>
                    </div>
                  </div>

                  {/* Checkboxes matching reference */}
                  <div className="pt-2 space-y-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={regForm.receiveNews}
                        onChange={(e) => setRegForm({ ...regForm, receiveNews: e.target.checked })}
                        className="mt-0.5 rounded text-[#8596f5] focus:ring-[#8596f5]"
                      />
                      <span>I want to receive latest order alerts and live sales analytics from FoodGo.</span>
                    </label>
                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        required
                        checked={regForm.agreeTerms}
                        onChange={(e) => setRegForm({ ...regForm, agreeTerms: e.target.checked })}
                        className="mt-0.5 rounded text-[#8596f5] focus:ring-[#8596f5]"
                      />
                      <span>
                        I agree to the{' '}
                        <span className="text-[#7c8df6] hover:underline">Terms & Privacy Policy</span>.
                      </span>
                    </label>
                  </div>

                  {/* Primary Button */}
                  <div className="pt-3">
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-full py-3.5 px-6 rounded-2xl bg-[#8596f5] hover:bg-[#7486ed] active:scale-[0.99] text-white font-semibold text-sm shadow-md shadow-indigo-300/40 dark:shadow-none transition-all cursor-pointer flex items-center justify-center gap-2"
                    >
                      {loading ? (
                        <span>Provisioning Restaurant…</span>
                      ) : (
                        <>
                          <span>Sign Up</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>
                  </div>
                </form>
              ) : (
                /* ================= LOGIN / SIGN IN FORM ================= */
                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
                      Staff or Owner Email
                    </label>
                    <div className="relative">
                      <input
                        type="email"
                        autoComplete="username"
                        required
                        placeholder="Email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        className="w-full px-3.5 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 mb-1.5">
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
                        className="w-full px-3.5 py-3 text-xs sm:text-sm rounded-xl border border-zinc-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-[#8596f5]/20 focus:border-[#8596f5] transition font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 cursor-pointer"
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
                      className="w-full py-3.5 px-6 rounded-2xl bg-[#8596f5] hover:bg-[#7486ed] active:scale-[0.99] text-white font-semibold text-sm shadow-md shadow-indigo-300/40 dark:shadow-none transition-all cursor-pointer flex items-center justify-center gap-2"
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
                      className="w-full py-2.5 px-4 rounded-xl border border-zinc-200 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/60 text-xs font-semibold text-zinc-700 dark:text-zinc-300 transition flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-[#7c8df6]" />
                      <span>Quick Demo: The Good Food House (Owner)</span>
                    </button>
                  </div>
                </form>
              )}

              {/* Bottom Security Footer */}
              <footer className="mt-8 pt-5 border-t border-zinc-100 dark:border-zinc-800/60 flex items-center justify-between text-[11px] text-zinc-400 font-light">
                <span className="flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-500" />
                  256-bit Encrypted
                </span>
                <span>FoodGo Cloud v2.1</span>
              </footer>
            </div>
          )}
        </main>
      </div>

      {/* Standee Studio Modal */}
      <UniversalQrStandeeModal
        isOpen={showStandeeModal}
        onClose={() => setShowStandeeModal(false)}
        cafe={{
          name: onboardSuccess?.cafe_name || regForm.cafeName || 'Restaurant',
          slug: cafeSlug,
          tagline: 'Scan to view Digital Menu & Order',
          tables_count: Number(regForm.tablesCount) || 8,
        }}
        storefrontConfig={{
          brandName: onboardSuccess?.cafe_name || regForm.cafeName,
          tagline: 'Scan to view Digital Menu & Order',
        }}
      />
    </div>
  );
}

/**
 * LoginView: renders the 3D Waiter card in 'login' mode.
 */
export function LoginView() {
  const [mode, setMode] = React.useState('login');
  return <RestaurantAuthShell mode={mode} onToggleMode={setMode} />;
}

/**
 * RegisterView: renders the 3D Waiter card in 'register' mode.
 */
export function RegisterView() {
  const [mode, setMode] = React.useState('register');
  return <RestaurantAuthShell mode={mode} onToggleMode={setMode} />;
}

export { RestaurantRegisterView } from './RestaurantRegisterView';
export default LoginView;
