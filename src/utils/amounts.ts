const MAX_INVOICE_CENTS = 99_999_999;

export const PRICE_LOADING_MESSAGE =
  'Bitcoin price is still loading. Please try again in a moment.';

export const LIGHTNING_MINIMUM_MESSAGE = 'Lightning starts at US$0.01.';

export function belowInvoiceMinimum(usd: number): boolean {
  // Allow machine precision at an exact cent after a foreign-currency conversion.
  return Number.isFinite(usd) && usd * 100 < 1 - Number.EPSILON;
}

export const validateInvoiceAmount = (
  satPrice: number,
  sats: number,
): {valid: boolean; cents?: number; error?: string} => {
  if (!Number.isFinite(satPrice) || satPrice <= 0) {
    return {
      valid: false,
      error: PRICE_LOADING_MESSAGE,
    };
  }

  if (!Number.isFinite(sats) || sats <= 0) {
    return {
      valid: false,
      error: 'Please enter a valid amount.',
    };
  }

  const cents = Math.round(sats * satPrice * 100);

  if (!Number.isFinite(cents) || belowInvoiceMinimum(sats * satPrice)) {
    return {
      valid: false,
      error: 'Amount is too small. Please enter at least 1 cent.',
    };
  }

  if (cents > MAX_INVOICE_CENTS) {
    return {
      valid: false,
      error: 'Amount is too large. Please enter a smaller amount.',
    };
  }

  return {valid: true, cents};
};
