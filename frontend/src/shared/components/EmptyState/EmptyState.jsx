import React from 'react';
import { ShoppingBag } from 'lucide-react';
import { Button } from '../Button';

export function EmptyState({
  icon: Icon = ShoppingBag,
  title = 'Your cart is empty',
  description = 'Explore our menu and add delicious dishes to your order.',
  actionLabel,
  onAction,
}) {
  return (
    <div className="flex flex-col items-center justify-center p-8 text-center bg-zinc-50/50 rounded-2xl border border-dashed border-zinc-200">
      <div className="w-14 h-14 rounded-full bg-zinc-100 flex items-center justify-center text-zinc-400 mb-3">
        <Icon className="w-7 h-7" />
      </div>
      <h3 className="text-sm font-bold text-zinc-900 mb-1">{title}</h3>
      <p className="text-xs text-zinc-500 max-w-xs mb-5">{description}</p>
      {actionLabel && onAction && (
        <Button variant="primary" size="sm" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export default EmptyState;

