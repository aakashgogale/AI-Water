import React from 'react';
import { ChefHat, ShieldAlert, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/shared/components/Button';

/**
 * Architectural Boundary Placeholder for Restaurant Module (Kitchen, KDS, Table Mgmt).
 * Defined for clean isolation and future implementation as per system requirements.
 */
export function RestaurantBoundaryPlaceholder() {
  return (
    <div className="min-h-screen bg-zinc-900 text-white flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-zinc-950 border border-zinc-800 rounded-3xl p-8 text-center space-y-4">
        <div className="w-14 h-14 bg-amber-500/10 text-amber-500 rounded-2xl flex items-center justify-center mx-auto">
          <ChefHat className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold">Restaurant Module Boundary</h2>
        <p className="text-xs text-zinc-400 leading-relaxed">
          This module is architecturally isolated for Kitchen Display System (KDS), Table Management, and Staff POS integrations. UI will be implemented in subsequent development phase.
        </p>
        <div className="pt-2">
          <Link to="/user/welcome">
            <Button variant="primary" size="md" leftIcon={ArrowLeft}>
              Return to User Module
            </Button>
          </Link>
        </div>
      </div>
    </div>
  );
}

export default RestaurantBoundaryPlaceholder;

