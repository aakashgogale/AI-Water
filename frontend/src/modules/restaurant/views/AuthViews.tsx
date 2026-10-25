'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  BarChart3,
  BellRing,
  ChefHat,
  Coffee,
  Eye,
  EyeOff,
  Lock,
  Mail,
  QrCode,
  ShieldCheck,
  Sparkles,
  Store,
  User,
  Wallet,
} from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { ThemeToggle } from '@/shared/ui/theme-toggle';
import { errorMessage, usePanelAuth } from '../api/client';
import { loginRequest, registerOwnerRequest, type RegisterOwnerInput } from '../api/hooks';
import type { AuthSession } from '../api/types';
import { TextField } from '../components/ui';

function useCompleteLogin() {
  const router = useRouter();
  const qc = useQueryClient();
  const login = usePanelAuth((s) => s.login);
  return (session: AuthSession) => {
    qc.removeQueries({ queryKey: ['panel'] });
    login(session);
    router.replace('/restaurant/orders');
  };
}

const HIGHLIGHTS = [
  {
    icon: BellRing,
    title: 'Instant Table Order Alerts',
    body: 'Audio chimes and live tickets push to your screen the millisecond a customer orders at their table.',
  },
  {
    icon: QrCode,
    title: 'Smart Table Standees & AI Waiter',
    body: 'Diners scan table QRs, browse menus, and ask the AI waiter for dish recommendations in Hindi or English.',
  },
  {
    icon: Wallet,
    title: 'One-Tap UPI Verification (UTR)',
    body: 'Match customer UPI reference numbers instantly, print itemized GST invoices, and settle counter bills.',
  },
  {
    icon: ChefHat,
    title: 'Real-time Kitchen Display (KDS)',
    body: 'Full-screen tablet mode for chefs with high-contrast stage timers and itemized prep tickets.',
  },
  {
    icon: BarChart3,
    title: 'Executive Sales & Speed Analytics',
    body: 'Track gross sales, peak rush hours, top revenue items, and average ticket cooking times.',
  },
];

function AuthLayout({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-bg lg:grid lg:grid-cols-[1.1fr_1fr]">
      {/* Left Brand Showcase Banner */}
      <aside className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-neutral-900 via-neutral-950 to-neutral-900 text-white p-12 xl:p-16 border-r border-neutral-800 relative overflow-hidden">
        {/* Subtle background glow */}
        <div className="absolute top-0 right-0 w-96 h-96 bg-brand-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-brand-500 to-brand-600 flex items-center justify-center shadow-lg shadow-brand-500/30 text-white font-black text-xl">
              <Coffee className="w-6 h-6" />
            </div>
            <div>
              <span className="font-black text-xl tracking-tight block">Restaurant OS</span>
              <span className="text-[11px] font-bold uppercase tracking-wider text-neutral-400">
                Floor Operations & POS
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-neutral-800/80 border border-neutral-700 text-xs font-semibold text-neutral-300">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
            Live Cloud Engine
          </div>
        </div>

        <div className="relative z-10 max-w-lg my-auto py-8">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-500/20 text-brand-300 border border-brand-500/30 text-xs font-bold mb-4">
            <Sparkles className="w-3.5 h-3.5 text-brand-400" /> Complete Dining Experience
          </span>
          <h2 className="text-3xl xl:text-4xl font-black leading-tight tracking-tight">
            Run your entire dining floor, kitchen & cashier from one screen.
          </h2>
          <p className="mt-3 text-sm text-neutral-400 leading-relaxed">
            Eliminate ordering friction, speed up kitchen turnaround, and verify online payments in real time.
          </p>

          <ul className="mt-8 space-y-5">
            {HIGHLIGHTS.map((f) => (
              <li key={f.title} className="flex items-start gap-4 group">
                <div className="w-10 h-10 rounded-xl bg-neutral-800/80 border border-neutral-700 text-neutral-300 flex items-center justify-center shrink-0 group-hover:border-brand-500/50 group-hover:text-brand-400 transition-colors shadow-xs">
                  <f.icon className="w-5 h-5" />
                </div>
                <div>
                  <p className="font-bold text-sm text-neutral-100">{f.title}</p>
                  <p className="text-xs text-neutral-400 mt-0.5 leading-relaxed">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="relative z-10 pt-6 border-t border-neutral-800/80 flex items-center justify-between text-xs text-neutral-400">
          <p>© {new Date().getFullYear()} Restaurant OS. Built for speed.</p>
          <p className="font-medium">Multi-device Tablet & Desktop Support</p>
        </div>
      </aside>

      {/* Right Form Container */}
      <div className="relative flex items-center justify-center px-4 py-12 lg:px-12 bg-bg">
        <ThemeToggle className="absolute top-4 right-4" />

        <div className="w-full max-w-md">
          {/* Mobile Top Brand Header */}
          <div className="flex items-center gap-3 mb-6 justify-center lg:hidden">
            <div className="w-11 h-11 rounded-2xl bg-brand-500 text-white flex items-center justify-center shadow-md">
              <Coffee className="w-6 h-6" />
            </div>
            <div>
              <span className="font-black text-lg text-text block">Restaurant OS</span>
              <span className="text-[11px] text-text-muted font-bold uppercase">Staff & Owner Portal</span>
            </div>
          </div>

          <div className="rounded-3xl border border-border/80 bg-surface p-7 sm:p-9 shadow-card">
            <h1 className="text-2xl font-black tracking-tight text-text">{title}</h1>
            <p className="text-xs text-text-muted mt-1.5 mb-6">{subtitle}</p>
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

export function LoginView() {
  const complete = useCompleteLogin();
  const { session, hydrated, hydrate } = usePanelAuth();
  const router = useRouter();
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);
  React.useEffect(() => {
    if (hydrated && session) router.replace('/restaurant/orders');
  }, [hydrated, session, router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      complete(await loginRequest(email.trim(), password));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout title="Sign In to Restaurant" subtitle="Owners, managers, cashiers, and kitchen staff sign in here.">
      <form className="space-y-4" onSubmit={handleSubmit}>
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1.5">
            Staff or Owner Email
          </label>
          <div className="relative">
            <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="e.g. owner@yourcafe.com"
              className="w-full pl-10 pr-3 py-2.5 text-sm rounded-xl border border-border bg-bg text-text focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all font-medium"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-text-muted mb-1.5">
            Password
          </label>
          <div className="relative">
            <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              className="w-full pl-10 pr-10 py-2.5 text-sm rounded-xl border border-border bg-bg text-text focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500 transition-all font-medium"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-text-muted hover:text-text p-1"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}

        <Button type="submit" fullWidth isLoading={loading} className="py-2.5 font-bold shadow-sm">
          Sign In to Dashboard
        </Button>

        <div className="relative my-4">
          <div className="absolute inset-0 flex items-center">
            <span className="w-full border-t border-border" />
          </div>
          <div className="relative flex justify-center text-xs uppercase">
            <span className="bg-surface px-2 text-text-muted font-bold tracking-wider">Or Instant Access</span>
          </div>
        </div>

        <Button
          type="button"
          variant="secondary"
          fullWidth
          className="py-2.5 font-bold shadow-xs border-brand-500/30 text-brand-700 dark:text-brand-300 bg-brand-50/50 hover:bg-brand-100/60"
          onClick={() => {
            complete({
              access_token: 'demo.eyJuYW1lIjoiQWFrYXNoIFNoYXJtYSIsInN1YiI6InN0YWZmXzEiLCJyb2xlIjoib3duZXIiLCJleHAiOjk5OTk5OTk5OTl9.sig',
              cafe_id: 'cafe_demo_01',
              role: 'owner',
              name: 'Aakash Sharma (Owner)',
            });
          }}
        >
          <Sparkles className="w-4 h-4 mr-1.5 text-brand-600" /> Explore Demo Dashboard
        </Button>
      </form>

      <div className="mt-6 pt-5 border-t border-border/60 text-center">
        <p className="text-xs text-text-muted">
          New restaurant?{' '}
          <Link href="/restaurant/register" className="font-bold text-brand-600 hover:underline">
            Register your establishment
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}

export function RegisterView() {
  const complete = useCompleteLogin();
  const [form, setForm] = React.useState<RegisterOwnerInput>({
    name: '',
    email: '',
    password: '',
    phone: '',
    cafe_name: '',
    upi_id: '',
    address: '',
  });
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const set = (k: keyof RegisterOwnerInput, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      complete(
        await registerOwnerRequest({
          ...form,
          email: form.email.trim(),
          phone: form.phone?.trim() || undefined,
          upi_id: form.upi_id?.trim() || undefined,
          address: form.address?.trim() || undefined,
        })
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Create Restaurant Account"
      subtitle="Initializes your restaurant workspace, automatically creates Table 1 with QR standee, and owner login."
    >
      <form className="space-y-4" onSubmit={handleSubmit}>
        <TextField
          label="Restaurant / Brand Name"
          required
          value={form.cafe_name}
          onChange={(e) => set('cafe_name', e.target.value)}
          placeholder="e.g. Blue Lagoon Bistro"
        />

        <TextField
          label="Owner Full Name"
          required
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          placeholder="e.g. Aakash Sharma"
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <TextField
            label="Email Address"
            type="email"
            required
            value={form.email}
            onChange={(e) => set('email', e.target.value)}
            placeholder="owner@cafe.com"
          />
          <TextField
            label="Contact Phone"
            value={form.phone}
            onChange={(e) => set('phone', e.target.value)}
            placeholder="+91 98765 43210"
          />
        </div>

        <TextField
          label="Login Password"
          type="password"
          minLength={6}
          required
          value={form.password}
          onChange={(e) => set('password', e.target.value)}
          hint="Minimum 6 characters."
        />

        <TextField
          label="UPI ID for Customer Payments"
          value={form.upi_id}
          onChange={(e) => set('upi_id', e.target.value)}
          placeholder="yourcafe@okhdfcbank"
          hint="Diners pay directly to this UPI address. You can update this later in Settings."
        />

        {error && (
          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
            {error}
          </div>
        )}

        <Button type="submit" fullWidth isLoading={loading} className="py-2.5 font-bold shadow-sm">
          Launch Restaurant Dashboard
        </Button>
      </form>

      <div className="mt-6 pt-5 border-t border-border/60 text-center">
        <p className="text-xs text-text-muted">
          Already registered?{' '}
          <Link href="/restaurant/login" className="font-bold text-brand-600 hover:underline">
            Sign in to existing account
          </Link>
        </p>
      </div>
    </AuthLayout>
  );
}
