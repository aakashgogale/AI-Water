import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Utensils, User as UserIcon, ChevronDown } from 'lucide-react';
import { UserHeader } from '../components/UserHeader';
import { TableCard } from '../components/TableCard';
import { DietaryPreferences } from '../components/DietaryPreferences';
import { Input } from '@/shared/components/Input';
import { Button } from '@/shared/components/Button';
import { useUserSession } from '../context/UserSessionContext';
import { RESTAURANT_CONFIG } from '@/shared/constants';
import { useStorefrontConfig } from '@/shared/services/storefrontConfig';
import { validators } from '@/shared/utils/validators';
import { IndiaFlagIcon } from '@/shared/assets/icons';

export function WelcomeTablePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { session, updateSession } = useUserSession();
  const { config } = useStorefrontConfig();
  const [name, setName] = useState(session.guestName || '');
  const [phone, setPhone] = useState(session.phone || '');
  const [phoneError, setPhoneError] = useState('');

  // Dynamically parse cafe and table from QR Code scan URL
  useEffect(() => {
    const cafeParam = searchParams.get('cafe');
    const tableParam = searchParams.get('table');
    const updates = {};

    if (tableParam) {
      updates.tableNumber = tableParam;
      updates.isTableVerified = true;
    }

    if (cafeParam) {
      // Format cafe slug e.g. "the-good-food-house" -> "The Good Food House"
      const formatted = cafeParam
        .split(/[-_]/)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(' ');
      updates.cafeId = cafeParam;
      updates.cafeName = formatted;
    }

    if (Object.keys(updates).length > 0) {
      updateSession(updates);
    }
  }, [searchParams]);

  const handleContinue = (e) => {
    e.preventDefault();
    if (phone && !validators.isValidIndianPhone(phone)) {
      setPhoneError('Please enter a valid 10-digit mobile number');
      return;
    }
    updateSession({ guestName: name, phone });
    navigate('/user/home');
  };

  const handleSkip = () => {
    navigate('/user/home');
  };

  const activeCafeName = session.cafeName || config.brandName || RESTAURANT_CONFIG.NAME;
  const activeTagline = session.cafeTagline || config.tagline || RESTAURANT_CONFIG.TAGLINE;

  return (
    <div className="min-h-screen bg-zinc-100 sm:bg-zinc-200/60 flex justify-center items-start sm:p-4 md:p-6 transition-colors">
      {/* Mobile-first card container: Fullscreen on mobile, elevated card on desktop */}
      <div className="w-full max-w-md bg-white min-h-screen sm:min-h-0 sm:rounded-3xl sm:border sm:border-zinc-200/80 sm:shadow-xl flex flex-col justify-between p-5 sm:p-7 pb-8 transition-all">
        <div className="space-y-6">
          {/* Top Status & Action Bar */}
          <UserHeader variant="welcome" />

          {/* Restaurant Branding Header */}
          <div className="flex flex-col items-center text-center space-y-2 pt-1 pb-1">
            <div className="w-16 h-16 rounded-2xl bg-zinc-950 text-white flex items-center justify-center shadow-sm">
              <Utensils className="w-8 h-8 stroke-[2.2]" />
            </div>
            <div>
              <h1 className="text-xl sm:text-2xl font-black text-zinc-900 tracking-tight">
                {activeCafeName}
              </h1>
              <p className="text-xs text-zinc-400 font-medium mt-0.5">
                {activeTagline}
              </p>
            </div>
          </div>

          {/* Table Information Card */}
          <TableCard />

          {/* Guest Onboarding Form */}
          <form onSubmit={handleContinue} className="space-y-4 pt-1">
            {/* Field 1: What should we call you? */}
            <Input
              label="What should we call you?"
              isOptional
              leftIcon={UserIcon}
              placeholder="Your name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              helperText="Used only to greet you on this screen."
            />

            {/* Field 2: Phone number */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-zinc-800 tracking-tight">
                  Phone number
                </label>
                <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Optional
                </span>
              </div>
              <div className="flex gap-2">
                <div className="bg-zinc-50/80 border border-zinc-200/90 rounded-xl px-3 py-2.5 flex items-center gap-1.5 text-xs font-semibold text-zinc-800 shrink-0">
                  <IndiaFlagIcon className="w-4 h-3 rounded-2xs shadow-2xs" />
                  <span>+91</span>
                  <ChevronDown className="w-3 h-3 text-zinc-400" />
                </div>
                <input
                  type="tel"
                  maxLength={10}
                  placeholder="10-digit mobile number"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, ''));
                    if (phoneError) setPhoneError('');
                  }}
                  className="flex-1 bg-zinc-50/80 border border-zinc-200/90 text-zinc-900 text-sm rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-2 focus:ring-zinc-900/10 focus:border-zinc-900 focus:bg-white placeholder:text-zinc-400 font-medium"
                />
              </div>
              {phoneError ? (
                <span className="text-xs text-red-500 font-medium">{phoneError}</span>
              ) : (
                <span className="text-[11px] text-zinc-400">
                  For order tracking & receipt updates.
                </span>
              )}
            </div>

            {/* Field 3: Food Preferences */}
            <DietaryPreferences />
          </form>
        </div>

        {/* Bottom CTA Actions */}
        <div className="pt-8 space-y-3 text-center">
          <Button
            variant="primary"
            size="full"
            onClick={handleContinue}
            className="rounded-full shadow-md text-sm font-bold py-3.5"
          >
            Continue
          </Button>

          <button
            type="button"
            onClick={handleSkip}
            className="text-xs font-semibold text-zinc-500 hover:text-zinc-900 transition cursor-pointer"
          >
            Skip for now
          </button>

          <p className="text-[11px] text-zinc-400 font-normal">
            No account or signup needed
          </p>
        </div>
      </div>
    </div>
  );
}

export default WelcomeTablePage;
