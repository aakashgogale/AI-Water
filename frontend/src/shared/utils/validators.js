/**
 * Form field validator helpers.
 */
export const validators = {
  isValidIndianPhone(phone) {
    if (!phone) return true; // Optional by default
    const digitsOnly = String(phone).replace(/\D/g, '');
    return digitsOnly.length === 10 && /^[6-9]\d{9}$/.test(digitsOnly);
  },

  isValidName(name) {
    if (!name) return true; // Optional by default
    return typeof name === 'string' && name.trim().length >= 2;
  },
};

