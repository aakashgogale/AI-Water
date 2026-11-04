import React from 'react';
import { siGooglepay, siMastercard, siPaytm, siPhonepe, siVisa } from 'simple-icons';

const BRANDS = { gpay: siGooglepay, phonepe: siPhonepe, paytm: siPaytm, visa: siVisa, mastercard: siMastercard };

/** A payment brand's own mark in its own colour (from simple-icons), e.g. <BrandLogo brand="phonepe" />. */
export function BrandLogo({ brand, className = 'w-4 h-4' }) {
  const icon = BRANDS[brand];
  if (!icon) return null;
  return (
    <svg viewBox="0 0 24 24" className={className} fill={`#${icon.hex}`} role="img" aria-label={icon.title}>
      <path d={icon.path} />
    </svg>
  );
}

/** The word "UPI" as a small badge (there is no UPI mark in simple-icons, and we don't draw our own). */
export function UpiBadge({ className = '' }) {
  return (
    <span className={`inline-flex items-center justify-center rounded-md bg-white border border-zinc-200 px-1.5 text-[10px] font-black italic tracking-tight text-zinc-800 ${className}`}>
      UPI
    </span>
  );
}

export default BrandLogo;
