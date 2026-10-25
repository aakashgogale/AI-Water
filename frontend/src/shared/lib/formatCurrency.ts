/**
 * Formats an integer amount in Indian Paise into a currency string (₹)
 * using en-IN locale with lakh / crore grouping (e.g. 25000 paise -> ₹250 or ₹250.00).
 * Never computes mathematical taxes, discounts, or subtotals.
 */
export function formatCurrency(paise: number | undefined | null): string {
  if (paise === undefined || paise === null || isNaN(paise)) {
    return '₹0';
  }

  const rupees = paise / 100;
  
  // If it's a whole number, format without decimals, otherwise show 2 decimals
  const hasDecimals = paise % 100 !== 0;

  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: hasDecimals ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Formats a string representation of rupees received directly from SSE events (e.g. "250", "250.00")
 * without mathematical re-calculation.
 */
export function formatRupeesString(rupeesStr: string | number | undefined | null): string {
  if (!rupeesStr) return '₹0';
  const str = String(rupeesStr).trim();
  if (str.startsWith('₹')) return str;
  return `₹${str}`;
}
