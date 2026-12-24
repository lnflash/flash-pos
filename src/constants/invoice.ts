export const POS_INVOICE_EXPIRATION_MINUTES = 1;
export const POS_INVOICE_EXPIRATION_SECONDS =
  POS_INVOICE_EXPIRATION_MINUTES * 60;

export const MIN_CHAIN_SATS = 5_000;
export const ONCHAIN_MINIMUM_MESSAGE = `Bitcoin on-chain starts at ${MIN_CHAIN_SATS.toLocaleString('en-US')} sats.`;
