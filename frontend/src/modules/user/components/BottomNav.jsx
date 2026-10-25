import React from 'react';
import { NavLink } from 'react-router-dom';
import { Home, UtensilsCrossed, Receipt, User } from 'lucide-react';
import { cn } from '@/shared/utils/helpers';

export function BottomNav() {
  const tabs = [
    { label: 'Home', path: '/user/home', icon: Home },
    { label: 'Menu', path: '/user/menu', icon: UtensilsCrossed },
    { label: 'Orders', path: '/user/orders', icon: Receipt },
    { label: 'Profile', path: '/user/profile', icon: User },
  ];

  return (
    <nav className="fixed bottom-0 left-0 right-0 sm:left-1/2 sm:-translate-x-1/2 sm:max-w-md w-full z-50 bg-white/95 backdrop-blur-md border-t border-zinc-200/90 px-3 py-2 sm:rounded-b-3xl shadow-[0_-4px_20px_rgba(0,0,0,0.08)]">
      <div className="grid grid-cols-4 max-w-md mx-auto">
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
