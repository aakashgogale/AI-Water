import React from 'react';
import { ShieldCheck, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/shared/components/Button';

/**
 * Architectural Boundary Placeholder for Admin Module (Menu CRUD, Pricing, Analytics).
 * Defined for clean isolation and future implementation as per system requirements.
 */
export function AdminBoundaryPlaceholder() {
  return (
    <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-slate-900 border border-slate-800 rounded-3xl p-8 text-center space-y-4 shadow-2xl">
        <div className="w-14 h-14 bg-indigo-500/10 text-indigo-400 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldCheck className="w-7 h-7" />
        </div>
        <h2 className="text-xl font-bold">Admin Module Boundary</h2>
        <p className="text-xs text-slate-400 leading-relaxed">
          This module is architecturally isolated for Menu Management, Category configuration, Financial reporting, and Analytics. UI will be implemented in subsequent development phase.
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

export default AdminBoundaryPlaceholder;

