import React, { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { Home, UtensilsCrossed, Receipt, User, Sparkles } from 'lucide-react';
import { cn } from '@/shared/utils/helpers';
import { userApiService } from '../services/userApiService';

export function BottomNav() {
  const [aiEnabled, setAiEnabled] = useState(true);

  useEffect(() => {
    let active = true;
    userApiService.getPlatformStatus().then((s) => active && setAiEnabled(s.ai_waiter_enabled !== false));
    return () => {
      active = false;
    };
  }, []);

  const tabs = [
    { label: 'Home', path: '/user/home', icon: Home },
    { label: 'Menu', path: '/user/menu', icon: UtensilsCrossed },
    ...(aiEnabled ? [{ label: 'AI Waiter', path: '/user/ai-waiter', icon: Sparkles }] : []),
    { label: 'Orders', path: '/user/orders', icon: Receipt },
    { label: 'Profile', path: '/user/profile', icon: User },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md w-full z-50 bg-white/95 backdrop-blur-md border-t border-zinc-200/90 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
      <div className={cn('grid max-w-md mx-auto', tabs.length === 5 ? 'grid-cols-5' : 'grid-cols-4')}>
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <NavLink
              key={tab.path}
              to={tab.path}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center py-1 gap-1 transition-all select-none',
                  isActive
                    ? 'text-zinc-950 font-bold'
                    : 'text-zinc-400 font-medium hover:text-zinc-600'
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className={cn(
                      'w-5 h-5 transition-transform duration-150',
                      isActive ? 'stroke-[2.5] scale-105' : 'stroke-[1.8]'
                    )}
                  />
                  <span className="text-[10px] tracking-tight">{tab.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </div>
    </nav>
  );
}

export default BottomNav;
