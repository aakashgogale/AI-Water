'use client';

import * as React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Coffee,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  ShoppingBag,
  Store,
  UtensilsCrossed,
  Wine,
} from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { CUISINE_GROUPS, OTHER_CUISINE } from '@/shared/constants/cuisines';
import { errorMessage, useAdminAuth, usePanelAuth } from '../api/client';
import { loginRequest, registerOwnerRequest } from '../api/hooks';
import { ACCENT, AuthSplitLayout, BrandMark, enter } from '../components/AuthLayout';
import { Callout, usePanelScope } from '../components/ui';
import { MERCHANT_UPI_SOURCES, looksPersonalUpi } from '@/shared/lib/upi';
import { AdminSignInSteps } from '@/modules/admin/components/AdminSignInSteps';

function useCompleteLogin(isAdmin) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const loginRestaurant = usePanelAuth((s) => s.login);
  const loginAdmin = useAdminAuth((s) => s.login);
  return (session, opts) => {
    if (isAdmin) {
      loginAdmin(session, opts);
    } else {
      qc.removeQueries({ queryKey: ['panel'] });
      loginRestaurant(session, opts);
    }
    navigate(homeFor(isAdmin), { replace: true });
  };
}

const homeFor = (isAdmin) => (isAdmin ? '/admin' : '/restaurant/orders');

const BUSINESS_TYPES = [
  { id: 'restaurant', label: 'Restaurant', icon: UtensilsCrossed, desc: 'Full-service dine-in' },
  { id: 'cafe', label: 'Cafe & Bistro', icon: Coffee, desc: 'Coffee, snacks, drinks' },
  { id: 'qsr', label: 'Fast Food / QSR', icon: ShoppingBag, desc: 'Quick counter service' },
  { id: 'bakery', label: 'Bakery & Sweets', icon: Store, desc: 'Bakes and desserts' },
  { id: 'bar', label: 'Bar & Lounge', icon: Wine, desc: 'Drinks and dining' },
  { id: 'cloud_kitchen', label: 'Cloud Kitchen', icon: Building2, desc: 'Delivery and takeaway' },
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

const STEPS = [
  { id: 1, label: 'Business' },
  { id: 2, label: 'Location' },
  { id: 3, label: 'Owner' },
  { id: 4, label: 'Legal & payout' },
];

const isReviewMessage = (msg) => /pending|approval|verification/i.test(msg);

export function RestaurantAuthShell({ mode = 'login' }) {
  usePanelScope();
  const navigate = useNavigate();

  const isSignUp = mode === 'register';
  // Platform admins sign in from /admin/login into their own session; restaurant and admin logins never mix.
  const isAdmin = mode === 'admin';
  const complete = useCompleteLogin(isAdmin);
  const restaurantAuth = usePanelAuth();
  const adminAuth = useAdminAuth();
  const { session, hydrated, hydrate } = isAdmin ? adminAuth : restaurantAuth;
  const expectedRole = (role) => (isAdmin ? role === 'platform_admin' : role !== 'platform_admin');

  const [loginEmail, setLoginEmail] = React.useState('');
  const [loginPassword, setLoginPassword] = React.useState('');

  const [signUpStep, setSignUpStep] = React.useState(1);
  const [regForm, setRegForm] = React.useState({
    businessType: 'restaurant',
    cafeName: '',
    cuisine: 'Multi-Cuisine',
    cuisineOther: '', // typed when "Other" is picked
    tagline: '',
    city: 'Bengaluru',
    address: '',
    pincode: '',
    openingTime: '10:00 AM',
    closingTime: '11:00 PM',
    ownerName: '',
    phone: '',
    email: '',
    password: '',
    confirmPassword: '',
    upiId: '',
    fssaiNo: '',
    gstin: '',
    agreeTerms: true,
  });
  const set = (patch) => setRegForm((f) => ({ ...f, ...patch }));

  const [showPassword, setShowPassword] = React.useState(false);
  const [remember, setRemember] = React.useState(true);
  const [forgotOpen, setForgotOpen] = React.useState(false);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [onboardSuccess, setOnboardSuccess] = React.useState(null);
  const [adminChallenge, setAdminChallenge] = React.useState(null);

  React.useEffect(() => {
    if (!hydrated) hydrate();
  }, [hydrated, hydrate]);

  React.useEffect(() => {
    if (hydrated && session && !onboardSuccess && !isSignUp && expectedRole(session.role)) {
      navigate(homeFor(isAdmin), { replace: true });
    }
  }, [hydrated, session, navigate, onboardSuccess, isSignUp, isAdmin]);

  // Sign in and sign up are separate URLs, so refresh, back and shared links land on the right screen.
  const switchMode = (next) => {
    setError('');
    navigate(next === 'login' ? '/restaurant/login' : '/restaurant/register');
  };

  const handleLoginSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await loginRequest(loginEmail.trim(), loginPassword);
      if (!expectedRole(res.role)) {
        setError(
          isAdmin
            ? 'This account is not a platform admin.'
            : 'This is a platform admin account. Sign in from the admin console instead.'
        );
        return;
      }
      if (isAdmin && res.next_step) {
        // Password was right; a new password and/or the authenticator code come next.
        setAdminChallenge(res);
        setLoginPassword('');
        return;
      }
      complete(res, { remember });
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
    if (validateStep(signUpStep)) setSignUpStep((s) => Math.min(s + 1, 4));
  };

  const goToStep = (target) => {
    if (target <= signUpStep) {
      setError('');
      setSignUpStep(target);
      return;
    }
    for (let s = 1; s < target; s += 1) {
      if (!validateStep(s)) {
        setSignUpStep(s);
        return;
      }
    }
    setSignUpStep(target);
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
      const cuisine = regForm.cuisine === OTHER_CUISINE ? regForm.cuisineOther.trim() : regForm.cuisine;
      const res = await registerOwnerRequest({
        cafe_name: regForm.cafeName.trim(),
        name: regForm.ownerName.trim(),
        email: regForm.email.trim().toLowerCase(),
        phone: regForm.phone.trim(),
        password: regForm.password,
        business_type: regForm.businessType,
        cuisine: cuisine,
        // Left empty, the tagline stays empty: an invented one ("North Indian & Handcrafted Dining") showed on
        // a chai cafe's welcome page.
        tagline: regForm.tagline.trim() || null,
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

      // No auto-login: the restaurant stays pending until a platform admin approves it.
      setOnboardSuccess({
        ...res,
        cafe_name: res.cafe_name || regForm.cafeName.trim(),
        cafe_slug: res.cafe_slug,
        business_type: res.business_type || regForm.businessType,
        cuisine,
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
      });
    } catch (err) {
      setError(errorMessage(err) || 'Registration failed. Please check your details.');
    } finally {
      setLoading(false);
    }
  };

  // role="alert" so screen readers announce the problem as soon as it appears.
  const errorBanner = error ? (
    <div role="alert">
      {isReviewMessage(error) ? (
        <Callout tone="amber" icon={<Clock />} title="Application under review" className="mb-5 rounded-2xl">
          {error}
        </Callout>
      ) : (
        <Callout
          tone="red"
          icon={<AlertCircle />}
          title={isSignUp ? 'Check your details' : "Couldn't sign you in"}
          className="mb-5 rounded-2xl"
        >
          {error}
        </Callout>
      )}
    </div>
  ) : null;

  const heading = isSignUp ? (
    <>
      Register your <span style={{ color: ACCENT }}>restaurant</span>
    </>
  ) : (
    <>
      Welcome <span style={{ color: ACCENT }}>Back!</span>
    </>
  );
  const subheading = isSignUp
    ? 'Tell us about your business. A HelloTable admin reviews every application before you can sign in.'
    : isAdmin
      ? 'Platform console: approve restaurants, manage plans, payouts and settings.'
      : 'Manage your restaurant with ease: QR Menu, AI Assistant & more.';

  return (
    <AuthSplitLayout wide={isSignUp || Boolean(onboardSuccess)}>
      <div {...enter(0)}>
        <BrandMark />
      </div>

      {onboardSuccess ? (
        <div {...enter(1, 'mt-10')}>
          <PendingApproval
            data={onboardSuccess}
            onBack={() => {
              setOnboardSuccess(null);
              navigate('/restaurant/login');
            }}
          />
        </div>
      ) : (
        <>
          <div {...enter(1, 'mt-10 sm:mt-12')}>
            <h1 className="text-[40px] font-extrabold leading-[1.05] tracking-[-0.03em] text-black sm:text-5xl xl:text-[56px]">{heading}</h1>
            <p className="mt-3 max-w-md text-base leading-relaxed text-zinc-600 sm:text-lg">{subheading}</p>
          </div>

          {isSignUp ? (
            <div {...enter(2, 'mt-8')}>
              <StepIndicator current={signUpStep} onSelect={goToStep} />
              {errorBanner}

              {signUpStep === 1 && (
                <form onSubmit={handleNextStep} className="space-y-5">
                  <fieldset>
                    <legend className="mb-2.5 text-sm font-medium text-black">Type of establishment</legend>
                    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                      {BUSINESS_TYPES.map((bt) => {
                        const Icon = bt.icon;
                        const active = regForm.businessType === bt.id;
                        return (
                          <button
                            key={bt.id}
                            type="button"
                            aria-pressed={active}
                            onClick={() => set({ businessType: bt.id })}
                            className={cn(
                              'relative flex flex-col items-start gap-1 rounded-2xl border bg-white p-3.5 text-left transition-all',
                              active ? 'border-black shadow-[0_8px_20px_-12px_rgba(0,0,0,0.45)]' : 'border-zinc-200 hover:border-zinc-400'
                            )}
                          >
                            {active && (
                              <span className="absolute right-2.5 top-2.5 flex size-5 items-center justify-center rounded-full text-white" style={{ backgroundColor: ACCENT }}>
                                <Check className="size-3" strokeWidth={3} />
                              </span>
                            )}
                            <Icon className={cn('mb-1 size-5', active ? 'text-black' : 'text-zinc-500')} />
                            <span className="text-sm font-semibold text-black">{bt.label}</span>
                            <span className="text-xs text-zinc-500">{bt.desc}</span>
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <AuthField label="Establishment name">
                    <AuthInput required autoFocus placeholder="e.g. Royal Spice Bistro & Cafe" value={regForm.cafeName} onChange={(e) => set({ cafeName: e.target.value })} />
                  </AuthField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <AuthField label="Cuisine">
                      <AuthSelect value={regForm.cuisine} onChange={(e) => set({ cuisine: e.target.value })}>
                        {CUISINE_GROUPS.map((group) => (
                          <optgroup key={group.label} label={group.label}>
                            {group.options.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </optgroup>
                        ))}
                        <option value={OTHER_CUISINE}>Other (type your own)</option>
                      </AuthSelect>
                    </AuthField>
                    <AuthField label="Tagline" optional>
                      <AuthInput placeholder="e.g. Espresso & wood-fired pizza" value={regForm.tagline} onChange={(e) => set({ tagline: e.target.value })} />
                    </AuthField>
                  </div>

                  {/* AuthField takes one control, so the typed cuisine for "Other" is its own field */}
                  {regForm.cuisine === OTHER_CUISINE && (
                    <AuthField label="Your cuisine">
                      <AuthInput
                        required
                        autoFocus
                        maxLength={60}
                        placeholder="e.g. Kashmiri or Naga"
                        value={regForm.cuisineOther}
                        onChange={(e) => set({ cuisineOther: e.target.value })}
                      />
                    </AuthField>
                  )}

                  <StepActions>
                    <ContinueButton>Continue</ContinueButton>
                  </StepActions>
                </form>
              )}

              {signUpStep === 2 && (
                <form onSubmit={handleNextStep} className="space-y-5">
                  <AuthField label="Street address or locality">
                    <AuthInput required autoFocus placeholder="e.g. Shop 12, 100ft Road, Indiranagar" value={regForm.address} onChange={(e) => set({ address: e.target.value })} />
                  </AuthField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <AuthField label="City">
                      <AuthSelect value={regForm.city} onChange={(e) => set({ city: e.target.value })}>
                        {POPULAR_CITIES.map((city) => (
                          <option key={city} value={city}>
                            {city}
                          </option>
                        ))}
                      </AuthSelect>
                    </AuthField>
                    <AuthField label="Pincode" optional>
                      <AuthInput
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="e.g. 560038"
                        className="tabular-nums"
                        value={regForm.pincode}
                        onChange={(e) => set({ pincode: e.target.value.replace(/\D/g, '') })}
                      />
                    </AuthField>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <AuthField label="Opens at">
                      <AuthInput placeholder="10:00 AM" value={regForm.openingTime} onChange={(e) => set({ openingTime: e.target.value })} />
                    </AuthField>
                    <AuthField label="Closes at">
                      <AuthInput placeholder="11:00 PM" value={regForm.closingTime} onChange={(e) => set({ closingTime: e.target.value })} />
                    </AuthField>
                  </div>

                  <StepActions onBack={() => setSignUpStep(1)}>
                    <ContinueButton>Continue</ContinueButton>
                  </StepActions>
                </form>
              )}

              {signUpStep === 3 && (
                <form onSubmit={handleNextStep} className="space-y-5">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <AuthField label="Owner or manager name">
                      <AuthInput required autoFocus autoComplete="name" placeholder="e.g. Rajesh Verma" value={regForm.ownerName} onChange={(e) => set({ ownerName: e.target.value })} />
                    </AuthField>
                    <AuthField label="Mobile number">
                      <AuthInput
                        required
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        autoComplete="tel-national"
                        placeholder="10-digit mobile"
                        className="tabular-nums"
                        value={regForm.phone}
                        onChange={(e) => set({ phone: e.target.value.replace(/\D/g, '') })}
                      />
                    </AuthField>
                  </div>

                  <AuthField label="Login email" hint="You'll sign in with this once your restaurant is approved.">
                    <AuthInput required type="email" autoComplete="email" placeholder="owner@myrestaurant.com" value={regForm.email} onChange={(e) => set({ email: e.target.value })} />
                  </AuthField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <AuthField label="Password">
                      <PasswordInput
                        autoComplete="new-password"
                        placeholder="Min 6 characters"
                        value={regForm.password}
                        onChange={(e) => set({ password: e.target.value })}
                        visible={showPassword}
                        onToggleVisible={() => setShowPassword((v) => !v)}
                      />
                    </AuthField>
                    <AuthField label="Confirm password">
                      <PasswordInput
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        value={regForm.confirmPassword}
                        onChange={(e) => set({ confirmPassword: e.target.value })}
                        visible={showPassword}
                        onToggleVisible={() => setShowPassword((v) => !v)}
                      />
                    </AuthField>
                  </div>

                  <StepActions onBack={() => setSignUpStep(2)}>
                    <ContinueButton>Continue</ContinueButton>
                  </StepActions>
                </form>
              )}

              {signUpStep === 4 && (
                <form onSubmit={handleRegisterSubmit} className="space-y-5">
                  <AuthField
                    label="Merchant UPI ID"
                    hint={
                      looksPersonalUpi(regForm.upiId)
                        ? `This looks like a personal UPI ID: UPI apps refuse payment links to those. Use a merchant UPI ID from ${MERCHANT_UPI_SOURCES}.`
                        : `Only a business (merchant) UPI ID works for guest payment links. Get one free from ${MERCHANT_UPI_SOURCES}.`
                    }
                  >
                    <AuthInput autoFocus placeholder="e.g. Q123456789@ybl" value={regForm.upiId} onChange={(e) => set({ upiId: e.target.value })} />
                  </AuthField>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <AuthField label="FSSAI licence" optional>
                      <AuthInput maxLength={14} placeholder="14-digit number" className="tabular-nums" value={regForm.fssaiNo} onChange={(e) => set({ fssaiNo: e.target.value })} />
                    </AuthField>
                    <AuthField label="GSTIN" optional>
                      <AuthInput maxLength={15} placeholder="15-character GSTIN" value={regForm.gstin} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
                    </AuthField>
                  </div>

                  <label className="flex cursor-pointer items-start gap-3 rounded-2xl border border-zinc-200 bg-white p-4 text-sm leading-relaxed text-zinc-700">
                    <input
                      type="checkbox"
                      required
                      checked={regForm.agreeTerms}
                      onChange={(e) => set({ agreeTerms: e.target.checked })}
                      className="mt-0.5 size-[18px] shrink-0 rounded border-zinc-300 accent-black"
                    />
                    <span>
                      I confirm these details are accurate and agree to HelloTable&apos;s <span className="font-semibold text-black">Terms and Privacy Policy</span>.
                    </span>
                  </label>

                  <StepActions onBack={() => setSignUpStep(3)}>
                    <ContinueButton loading={loading}>{loading ? 'Submitting…' : 'Submit application'}</ContinueButton>
                  </StepActions>
                </form>
              )}
            </div>
          ) : isAdmin && adminChallenge ? (
            <div className="mt-8">
              <AdminSignInSteps
                initial={adminChallenge}
                onDone={(session) => complete(session, { remember })}
                onRestart={(message) => {
                  setAdminChallenge(null);
                  setError(message || '');
                }}
              />
            </div>
          ) : (
            <>
              {isAdmin && (
                <p {...enter(2, 'mt-8 inline-flex w-fit items-center gap-2 rounded-full border border-zinc-200 bg-white px-4 py-2 text-sm font-medium text-black')}>
                  <ShieldCheck className="size-4" style={{ color: ACCENT }} />
                  Admin Login
                </p>
              )}

              <div {...enter(3, isAdmin ? 'mt-6' : 'mt-10')}>
                {errorBanner}
                <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate={false}>
                  <IconField
                    icon={Mail}
                    label={isAdmin ? 'Admin email' : 'Business email'}
                    type="email"
                    autoComplete="username"
                    required
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                  />
                  <IconField
                    icon={Lock}
                    label="Password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    minLength={6}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    trailing={
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-black"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
                      </button>
                    }
                  />

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <label className="flex cursor-pointer select-none items-center gap-2.5 text-sm text-black">
                      <input
                        type="checkbox"
                        checked={remember}
                        onChange={(e) => setRemember(e.target.checked)}
                        className="size-[18px] rounded border-zinc-300 accent-black"
                      />
                      Remember me
                    </label>
                    <button
                      type="button"
                      onClick={() => setForgotOpen((o) => !o)}
                      aria-expanded={forgotOpen}
                      className="text-sm text-zinc-700 underline-offset-4 transition-colors hover:text-black hover:underline"
                    >
                      Forgot Password?
                    </button>
                  </div>

                  {forgotOpen && <ForgotPasswordHelp isAdmin={isAdmin} />}

                  <button
                    type="submit"
                    disabled={loading}
                    className="group mt-2 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-black text-base font-semibold text-white shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)] transition-all hover:bg-zinc-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />
                        Signing in…
                      </>
                    ) : (
                      <>
                        Sign In
                        <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
                      </>
                    )}
                  </button>
                </form>
              </div>
            </>
          )}

          {!isAdmin && (
            <p {...enter(4, 'mt-8 text-center text-[15px] text-zinc-700')}>
              {isSignUp ? 'Already registered?' : "Don't have an account?"}{' '}
              <button
                type="button"
                onClick={() => switchMode(isSignUp ? 'login' : 'register')}
                className="inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
                style={{ color: ACCENT }}
              >
                {isSignUp ? 'Sign In' : 'Sign Up Free'}
                <ArrowRight className="size-4" />
              </button>
            </p>
          )}
        </>
      )}
    </AuthSplitLayout>
  );
}

/** Email / password input with a leading icon and a floating-free label, as on the sign-in reference. */
function IconField({ icon: Icon, label, trailing, id, ...props }) {
  const autoId = React.useId();
  const inputId = id ?? autoId;
  return (
    <div className="relative">
      <label htmlFor={inputId} className="sr-only">
        {label}
      </label>
      <Icon className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-zinc-700" aria-hidden="true" />
      <input
        id={inputId}
        placeholder={label}
        className={cn(
          'h-14 w-full rounded-2xl border border-zinc-200 bg-white pl-14 text-[15px] text-black shadow-[0_1px_2px_rgba(0,0,0,0.03)] outline-none transition-[border-color,box-shadow] placeholder:text-zinc-500 focus:border-black focus:ring-4 focus:ring-black/5',
          trailing ? 'pr-14' : 'pr-5'
        )}
        {...props}
      />
      {trailing && <div className="absolute right-3 top-1/2 -translate-y-1/2">{trailing}</div>}
    </div>
  );
}

/** There is no self-service reset; this says who can reset the password instead of pretending to send a mail. */
function ForgotPasswordHelp({ isAdmin }) {
  return (
    <div className="flex gap-3 rounded-2xl border border-zinc-200 bg-white p-4 text-sm leading-relaxed text-zinc-700 motion-safe:animate-fade-up">
      <KeyRound className="mt-0.5 size-5 shrink-0" style={{ color: ACCENT }} aria-hidden="true" />
      {isAdmin ? (
        <p>
          Ask a super admin to reset your password (or your 2FA, if you lost your phone and recovery codes) from Admins &amp; Roles. If you are the only super admin, your server administrator can help.
        </p>
      ) : (
        <div className="space-y-1.5">
          <p>
            <span className="font-semibold text-black">Staff:</span> ask your restaurant owner. They can set a new password for you
            under <span className="font-medium text-black">Staff</span> in the panel.
          </p>
          <p>
            <span className="font-semibold text-black">Owners:</span> contact the HelloTable team that approved your restaurant to
            reset your login.
          </p>
        </div>
      )}
    </div>
  );
}


function StepIndicator({ current, onSelect }) {
  const step = STEPS.find((x) => x.id === current);
  return (
    <div className="mb-7">
      <p className="text-sm text-zinc-600">
        Step {current} of {STEPS.length} · <span className="font-semibold text-black">{step?.label}</span>
      </p>
      <ol className="mt-3 grid grid-cols-4 gap-2" aria-label="Registration steps">
        {STEPS.map((x) => {
          const done = x.id < current;
          const active = x.id === current;
          return (
            <li key={x.id}>
              <button type="button" onClick={() => onSelect(x.id)} aria-current={active ? 'step' : undefined} className="group block w-full text-left">
                <span
                  className={cn('block h-1.5 rounded-full transition-colors', done || active ? '' : 'bg-zinc-200 group-hover:bg-zinc-300')}
                  style={done || active ? { backgroundColor: done ? ACCENT : '#000' } : undefined}
                />
                <span className={cn('mt-2 hidden items-center gap-1 text-xs sm:flex', active ? 'font-semibold text-black' : done ? 'text-zinc-700' : 'text-zinc-400')}>
                  {done && <Check className="size-3.5" style={{ color: ACCENT }} strokeWidth={3} />}
                  {x.label}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function StepActions({ onBack, children }) {
  return (
    <div className="flex items-center gap-3 pt-2">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="flex h-[52px] items-center gap-2 rounded-full border border-zinc-200 bg-white px-6 text-[15px] font-semibold text-black transition-colors hover:bg-zinc-50"
        >
          <ArrowLeft className="size-4" />
          Back
        </button>
      )}
      {children}
    </div>
  );
}

function ContinueButton({ loading, children }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="group flex h-[52px] flex-1 items-center justify-center gap-2 rounded-full bg-black px-6 text-[15px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)] transition-all hover:bg-zinc-800 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-white/40 border-t-white" aria-hidden="true" />}
      {children}
      {!loading && <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />}
    </button>
  );
}

/** Labelled field in the sign-up style; the label is tied to the control passed as the only child. */
function AuthField({ label, optional, hint, children }) {
  const autoId = React.useId();
  const control = React.Children.only(children);
  const inputId = control.props.id ?? autoId;
  return (
    <div className="min-w-0">
      <label htmlFor={inputId} className="mb-2 flex items-center gap-1.5 text-sm font-medium text-black">
        {label}
        {optional && <span className="font-normal text-zinc-400">Optional</span>}
      </label>
      {React.cloneElement(control, { id: inputId })}
      {hint && <p className="mt-1.5 text-xs text-zinc-500">{hint}</p>}
    </div>
  );
}

const AUTH_CONTROL =
  'h-12 w-full rounded-xl border border-zinc-200 bg-white px-4 text-[15px] text-black shadow-[0_1px_2px_rgba(0,0,0,0.03)] outline-none transition-[border-color,box-shadow] placeholder:text-zinc-400 focus:border-black focus:ring-4 focus:ring-black/5';

function AuthInput({ className, ...props }) {
  return <input className={cn(AUTH_CONTROL, className)} {...props} />;
}

function AuthSelect({ className, children, ...props }) {
  return (
    <div className="relative">
      <select className={cn(AUTH_CONTROL, 'appearance-none pr-10', className)} {...props}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-500" aria-hidden="true" />
    </div>
  );
}

function PasswordInput({ visible, onToggleVisible, id, ...props }) {
  return (
    <div className="relative">
      <input id={id} type={visible ? 'text' : 'password'} minLength={6} required className={cn(AUTH_CONTROL, 'pr-12')} {...props} />
      <button
        type="button"
        onClick={onToggleVisible}
        className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-black"
        aria-label={visible ? 'Hide password' : 'Show password'}
      >
        {visible ? <EyeOff className="size-[18px]" /> : <Eye className="size-[18px]" />}
      </button>
    </div>
  );
}

function PendingApproval({ data, onBack }) {
  const type = BUSINESS_TYPES.find((b) => b.id === data.business_type)?.label ?? 'Restaurant';
  const rows = [
    ['Establishment', `${data.cafe_name} · ${type}`],
    ['Cuisine', data.cuisine || 'Multi-Cuisine'],
    ['Location', [data.address, data.city].filter(Boolean).join(', ') || '—'],
    ['Owner', [data.owner_name, data.phone].filter(Boolean).join(' · ')],
    ['Opening hours', `${data.opening_time || '10:00 AM'} – ${data.closing_time || '11:00 PM'}`],
    ['UPI for payouts', data.upi_id],
  ];

  return (
    <div>
      <span className="flex size-14 items-center justify-center rounded-full bg-emerald-50">
        <CheckCircle2 className="size-8" style={{ color: ACCENT }} />
      </span>
      <h1 className="mt-6 text-[36px] font-extrabold leading-[1.05] tracking-[-0.03em] text-black sm:text-[44px]">
        Application <span style={{ color: ACCENT }}>received!</span>
      </h1>
      <p className="mt-3 text-base leading-relaxed text-zinc-600">
        Thanks, {data.owner_name}. The HelloTable team will review {data.cafe_name}. Once it&apos;s approved, sign in with{' '}
        <span className="font-semibold text-black">{data.email}</span> and the password you chose.
      </p>

      <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-amber-200 bg-amber-50 px-3.5 py-1.5 text-sm font-medium text-amber-800">
        <Clock className="size-4" />
        Pending approval
      </div>

      <dl className="mt-6 divide-y divide-zinc-100 rounded-2xl border border-zinc-200 bg-white">
        {rows.map(([term, value]) => (
          <div key={term} className="grid grid-cols-[120px_minmax(0,1fr)] gap-3 px-4 py-3 text-sm sm:grid-cols-[150px_minmax(0,1fr)]">
            <dt className="text-zinc-500">{term}</dt>
            <dd className="min-w-0 break-words font-medium text-black">{value}</dd>
          </div>
        ))}
      </dl>

      <button
        type="button"
        onClick={onBack}
        className="group mt-6 flex h-[52px] w-full items-center justify-center gap-2 rounded-full bg-black text-base font-semibold text-white shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)] transition-colors hover:bg-zinc-800"
      >
        Back to sign in
        <ArrowRight className="size-[18px] transition-transform group-hover:translate-x-0.5" />
      </button>
    </div>
  );
}

export function LoginView() {
  return <RestaurantAuthShell mode="login" />;
}

export function AdminLoginView() {
  return <RestaurantAuthShell mode="admin" />;
}

export function RegisterView() {
  return <RestaurantAuthShell mode="register" />;
}

export default LoginView;
