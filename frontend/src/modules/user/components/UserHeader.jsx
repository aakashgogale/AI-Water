import React from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  User, 
  ChevronLeft, 
  Search, 
  ShoppingBag, 
  Trash2 
} from 'lucide-react';
import { useUserSession } from '../context/UserSessionContext';
import { useUserCart } from '../context/UserCartContext';

export function UserHeader({
  variant = 'welcome', // 'welcome' | 'home' | 'menu' | 'cart'
  title,
  onSearchClick,
  onClearCart,
}) {
  const navigate = useNavigate();
  const { session } = useUserSession();
  const { cartCount } = useUserCart();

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

        <h1 className="text-base font-bold text-zinc-900 tracking-tight">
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

        <h1 className="text-base font-bold text-zinc-900 tracking-tight">
          {title || 'Menu'}
        </h1>

        <button
          type="button"
          onClick={onSearchClick}
          aria-label="Search"
          className="p-2 text-zinc-700 hover:bg-zinc-100 rounded-full transition"
        >
          <Search className="w-5 h-5 stroke-[2]" />
        </button>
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

