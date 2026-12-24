import type {OnChainSale} from '../../src/services/onChainCheckout';
import {historyEntries, matchesFilter} from '../../src/utils/historyFeed';

const flash: TransactionData = {
  id: 'flash-sale',
  timestamp: '2026-01-01T10:00:00Z',
  transactionType: 'lightning',
  status: 'completed',
  invoice: {paymentHash: 'a'.repeat(64), paymentRequest: '', paymentSecret: ''},
  merchant: {username: 'shop'},
  amount: {
    satAmount: 5,
    displayAmount: '5',
    isPrimaryAmountSats: true,
    currency: {
      id: 'SAT',
      symbol: 'sat',
      flag: '',
      name: 'Sats',
      fractionDigits: 0,
    },
  },
};
const time = Date.parse(flash.timestamp);
const chain: OnChainSale = {
  ref: 'sale-ref',
  wallet: 'wallet',
  sats: 550,
  memo: '',
  createdAt: time + 3,
  requestId: 'c'.repeat(64),
  receipt: {
    id: 'checkout',
    recipientWalletId: 'wallet',
    address: 'address',
    sats: 550,
    network: 'SIGNET',
    status: 'PENDING',
    receivedSats: 400,
    confirmedSats: 400,
  },
};

it('interleaves all rails, deduplicates only authoritative identities and retains partial states', () => {
  const sameSizeDifferentInvoice = {
    ...flash,
    id: 'second-sale',
    invoice: {...flash.invoice, paymentHash: 'd'.repeat(64)},
  };
  const rows = historyEntries(
    [flash, {...flash, id: 'imported-duplicate'}, sameSizeDifferentInvoice],
    [chain, chain],
  );
  expect(rows.map(r => r.source)).toEqual(['chain', 'flash', 'flash']);
  expect(rows.map(r => r.status)).toEqual(['Partial payment', 'Paid', 'Paid']);
  expect(rows.filter(r => matchesFilter(r, 'chain'))).toHaveLength(1);
});

it('keeps card, lightning and refund sales distinct', () => {
  const oldCashu = {
    ...flash,
    id: 'old-card',
    transactionType: 'ecash' as const,
  };
  const oldRefund = {
    ...flash,
    id: 'refund',
    transactionType: 'refund' as const,
  };
  const rows = historyEntries([flash, oldRefund, oldCashu], []);
  expect(
    rows.filter(r => matchesFilter(r, 'cashu')).map(r => r.amount),
  ).toEqual(['5 sats']);
  expect(
    rows.filter(r => matchesFilter(r, 'refund')).map(r => r.amount),
  ).toEqual(['-5 sats']);
  expect(rows.filter(r => matchesFilter(r, 'lightning'))).toHaveLength(1);
});

it('never labels zero-confirmation or removed funds as paid', () => {
  const removed: OnChainSale = {
    ...chain,
    paymentRevision: 1,
    receipt: {
      ...chain.receipt!,
      status: 'AWAITING_PAYMENT',
      receivedSats: 0,
      confirmedSats: 0,
    },
  };
  expect(historyEntries([], [removed])[0].status).toBe('Check payment');
  expect(
    historyEntries(
      [],
      [
        {
          ...chain,
          receipt: {...chain.receipt!, receivedSats: 550, confirmedSats: 0},
        },
      ],
    )[0].status,
  ).toBe('0 of 1 confirmations');
});
