import {sats} from './receiptFormat';
import type {OnChainSale} from '../services/onChainCheckout';
import {formatTransactionAmount} from './transactionHelpers';

export const filterNames = {
  all: 'All',
  lightning: 'Lightning',
  cashu: 'Cashu Card',
  chain: 'On-chain',
  rewards: 'With Rewards',
  external: 'External',
  standalone: 'Rewards',
  refund: 'Refunds',
};
export type HistoryFilter = keyof typeof filterNames;
type Rail = Exclude<HistoryFilter, 'all' | 'rewards'> | 'other';

type HistorySource =
  | {source: 'flash'; value: TransactionData}
  | {source: 'chain'; value: OnChainSale};

export type HistoryEntry = HistorySource & {
  key: string;
  rail: Rail;
  at: number;
  method: string;
  amount: string;
  status: string;
  note?: string;
};

function localRail(
  type: TransactionType | undefined,
  hasInvoice: boolean,
): Rail {
  if (type === 'rewards-only') {
    return 'external';
  }
  if (type === 'ecash') {
    return 'cashu';
  }
  return type || (hasInvoice ? 'lightning' : 'other');
}

export function historyEntries(
  local: TransactionData[],
  chain: OnChainSale[],
) {
  const entries = new Map<string, HistoryEntry>();
  const invoiceHashes = new Set<string>();
  function insert(entry: HistoryEntry) {
    if (!entries.has(entry.key)) {
      entries.set(entry.key, entry);
    }
  }
  for (const value of local) {
    const key = 'flash:' + value.id;
    if (entries.has(key)) {
      continue;
    }
    const rail = localRail(value.transactionType, !!value.invoice?.paymentHash);
    const hash = value.invoice?.paymentHash?.toLowerCase();
    if (rail === 'lightning' && hash && /^[a-f0-9]{64}$/.test(hash)) {
      if (invoiceHashes.has(hash)) {
        continue;
      }
      invoiceHashes.add(hash);
    }
    const method =
      rail === 'standalone'
        ? 'Flash rewards'
        : rail === 'refund'
        ? 'Refund'
        : rail === 'other'
        ? 'Flash'
        : rail === 'external' && value.paymentMethod
        ? value.paymentMethod[0].toUpperCase() + value.paymentMethod.slice(1)
        : filterNames[rail];
    insert({
      source: 'flash',
      value,
      key,
      at: Date.parse(value.timestamp),
      rail,
      method,
      amount: formatTransactionAmount(value),
      status:
        value.status === 'completed'
          ? rail === 'refund'
            ? 'Refund completed'
            : rail === 'standalone'
            ? 'Reward recorded'
            : 'Paid'
          : value.status === 'failed'
          ? 'Failed'
          : 'Pending',
      note: value.memo,
    });
  }
  for (const value of chain) {
    const receipt = value.receipt;
    const status =
      receipt?.status === 'CONFIRMED'
        ? 'Confirmed'
        : receipt && receipt.receivedSats > 0
        ? receipt.receivedSats < value.sats
          ? 'Partial payment'
          : '0 of 1 confirmations'
        : value.paymentRevision
        ? 'Check payment'
        : 'Awaiting payment';
    insert({
      source: 'chain',
      value,
      key: 'chain:' + value.ref,
      at: value.createdAt,
      rail: 'chain',
      method: 'Bitcoin on-chain',
      amount: sats(value.sats),
      status,
      note:
        value.memo ||
        (receipt && receipt.network !== 'MAINNET'
          ? receipt.network
          : undefined),
    });
  }
  return [...entries.values()].sort(
    (a, b) => (b.at || 0) - (a.at || 0) || a.key.localeCompare(b.key),
  );
}

export function matchesFilter(entry: HistoryEntry, filter: HistoryFilter) {
  if (filter === 'all') {
    return true;
  }
  if (filter === 'rewards') {
    return (
      entry.source === 'flash' && (entry.value.reward?.rewardAmount ?? 0) > 0
    );
  }
  return entry.rail === filter;
}
