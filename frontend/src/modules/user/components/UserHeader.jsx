import React from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  User, 
  ChevronLeft, 
  Search, 
  ShoppingBag, 
  Trash2,
  Users,
} from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';
import { useGroupOrder } from '../context/GroupOrderContext';
import { getTableSession } from '../services/userApiService';

export function UserHeader({
  variant = 'welcome', // 'welcome' | 'home' | 'menu' | 'cart'
  title,
  onSearchClick,
  onClearCart,
}) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount } = useUserCart();
  const { isInGroup, tableGroup, participants, openSheet } = useGroupOrder();
  const canUseGroup = !session?.isPreview && Boolean(getTableSession());

  const brandName = session?.cafeName || '';

  // Screen 1: Welcome Header Top Bar
  if (variant === 'welcome') {
    return (
      <header className="flex items-center justify-between py-3 px-1">
        <span aria-hidden="true" />

        <div className="flex items-center gap-2.5">
          {/* User Profile */}
          <button
            type="button"
            onClick={() => navigate('/user/profile')}
            aria-label="Profile"
            className="p-1.5 text-zinc-700 hover:bg-zinc-100 rounded-full transition"
          >
            <User className="w-4 h-4" />
          </button>
        </div>
      </header>
    );
  }

  // Screen 2: Menu Home Top Bar
  if (variant === 'home') {
    return (
      <header className="flex items-center justify-between py-3 px-1">
        <button
          type="button"
          onClick={() => navigate('/user/welcome')}
          aria-label="Back"
          className="p-2 -ml-2 rounded-full text-zinc-800 hover:bg-zinc-100 transition"
        >
          <ChevronLeft className="w-6 h-6 stroke-[2]" />
        </button>

        <h1 className="text-base font-bold text-zinc-900 tracking-tight truncate mx-2 min-w-0 text-center">
          {brandName}
        </h1>

        <div className="flex items-center gap-2">
          {onSearchClick && (
            <button
              type="button"
              onClick={onSearchClick}
              aria-label="Search Menu"
              className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-full transition"
            >
              <Search className="w-5 h-5 stroke-[2]" />
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('/user/cart')}
            aria-label="Shopping Cart"
            className="relative p-2 text-zinc-800 hover:bg-zinc-100 rounded-full transition"
          >
            <ShoppingBag className="w-5 h-5 stroke-[2]" />
            {cartCount > 0 && (
              <span className="absolute 1 top-1 -right-0.5 bg-zinc-900 text-white text-[10px] font-bold w-4 h-4 rounded-full flex items-center justify-center">
                {cartCount}
              </span>
            )}
          </button>
        </div>
      </header>
    );
  }

  // Screen 3: Menu Categories Top Bar
  if (variant === 'menu') {
    return (
      <header className="flex items-center justify-between py-3 px-1">
        <button
          type="button"
          onClick={() => navigate('/user/home')}
          aria-label="Back to Menu Home"
          className="p-2 -ml-2 rounded-full text-zinc-800 hover:bg-zinc-100 transition"
        >
          <ChevronLeft className="w-6 h-6 stroke-[2]" />
        </button>

        <h1 className="text-base font-bold text-zinc-900 tracking-tight truncate mx-2 min-w-0 text-center">
          {title || 'Menu'}
        </h1>

        <div className="flex items-center gap-1">
          {canUseGroup && (
            <button
              type="button"
              onClick={() => openSheet(isInGroup ? 'manage' : tableGroup ? 'join' : 'start', tableGroup?.code)}
              aria-label={isInGroup ? `Group order, ${participants.length} people` : 'Group order'}
              className={`h-8 rounded-full px-2.5 flex items-center gap-1.5 text-xs font-bold transition cursor-pointer ${
                isInGroup || tableGroup
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200/70'
              }`}
            >
              {(isInGroup || tableGroup) && (
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true" />
              )}
              <Users className="w-3.5 h-3.5 stroke-[2.2]" />
              <span>{isInGroup ? participants.length : tableGroup ? 'Join' : 'Group'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSearchClick}
            aria-label="Search"
            className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-full transition cursor-pointer"
          >
            <Search className="w-5 h-5 stroke-[2]" />
          </button>
        </div>
      </header>
    );
  }

  // Screen 4: Cart Top Bar
  if (variant === 'cart') {
    return (
      <header className="flex items-center justify-between py-3 px-1">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Back"
          className="p-2 -ml-2 rounded-full text-zinc-800 hover:bg-zinc-100 transition"
        >
          <ChevronLeft className="w-6 h-6 stroke-[2]" />
        </button>

        <h1 className="text-base font-bold text-zinc-900 tracking-tight">
          Your Cart
        </h1>

        {onClearCart && (
          <button
            type="button"
            onClick={onClearCart}
            aria-label="Clear Cart"
            className="p-2 text-zinc-500 hover:text-red-600 hover:bg-zinc-100 rounded-full transition"
          >
            <Trash2 className="w-5 h-5 stroke-[1.8]" />
          </button>
        )}
      </header>
    );
  }

  return null;
}

export default UserHeader;

