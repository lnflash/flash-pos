import {dateTime, receiptReference, sats} from './receiptFormat';
import type {OnChainSale} from '../services/onChainCheckout';
import {getReceiptAmounts} from './transactionHelpers';

export interface CounterfoilReceipt {
  merchant: string;
  method: string;
  status: string;
  paid: boolean;
  amount: string;
  at?: number;
  reference?: string;
  note?: string;
  details: [string, string][];
}

function reference(id: string) {
  return receiptReference(id).replace(/^Receipt /, '');
}

export function receiptLines(r: CounterfoilReceipt): [string, string][] {
  const rows: [string, string][] = [['Payment method', r.method]];
  if (r.at !== undefined && Number.isFinite(r.at)) {rows.push(['Date and time', dateTime(r.at)]);}
  rows.push(...r.details);
  if (r.note) {rows.push(['Note', r.note]);}
  if (r.reference) {rows.push(['Receipt no.', r.reference]);}
  return rows;
}

export function transactionReceipt(t: TransactionData): CounterfoilReceipt {
  const {satAmount, displayAmount} = getReceiptAmounts(t);
  const {currency, isPrimaryAmountSats} = t.amount;
  const primarySats = currency.id === 'SAT' || isPrimaryAmountSats;
  const fiat = currency.symbol + ' ' + displayAmount + ' ' + currency.id;
  const details: [string, string][] = [];
  if (!primarySats) {details.push(['Bitcoin amount', sats(satAmount)]);}
  if (primarySats && currency.id !== 'SAT') {details.push(['Sale currency', fiat]);}
  if (t.reward?.rewardAmount) {
    details.push(['Rewards', sats(t.reward.rewardAmount)]);
    if (t.reward.rewardRate > 0) {details.push(['Reward rate', Number((100 * t.reward.rewardRate).toFixed(3)) + '%']);}
    if (t.reward.wasMinimumApplied) {details.push(['Reward adjustment', 'Minimum applied']);}
    else if (t.reward.wasMaximumApplied) {details.push(['Reward adjustment', 'Maximum applied']);}
    if (t.reward.sentToCard) {details.push(['Reward delivery', 'Sent to card']);}
  }
  const refund = t.transactionType === 'refund';
  if (refund && t.refundOf) {details.push(['Original receipt', reference(t.refundOf)]);}
  const method = t.transactionType === 'ecash' ? 'Cashu Card'
    : t.transactionType === 'standalone' ? 'Flash rewards'
    : t.paymentMethod === 'lightning' || t.transactionType === 'lightning' ? 'Lightning'
    : t.paymentMethod ? t.paymentMethod[0].toUpperCase() + t.paymentMethod.slice(1) : 'Other';
  const complete = t.status === 'completed';
  const status = complete ? (refund ? 'Refund completed' : t.transactionType === 'standalone' ? 'Rewards recorded' : 'Paid')
    : (t.status === 'failed' ? 'Failed' : 'Pending');
  return {merchant: t.merchant.username, method, status, paid: complete && !refund && t.transactionType !== 'standalone',
    amount: primarySats ? sats(satAmount) : fiat, at: Date.parse(t.timestamp), reference: reference(t.id), note: t.memo, details};
}

export function onChainReceipt(s: OnChainSale, merchant: string): CounterfoilReceipt {
  const r = s.receipt;
  const paid = r?.status === 'CONFIRMED';
  const details: [string,string][] = [];
  if (r && r.network !== 'MAINNET') {details.push(['Network', r.network.toLowerCase()]);}
  if (r?.receivedSats) {details.push(['Detected', sats(r.receivedSats)], ['Confirmed on-chain', sats(r.confirmedSats)]);}
  if (paid && r.confirmedSats > s.sats) {details.push(['Overpayment', sats(r.confirmedSats - s.sats)]);}
  return {merchant, method: 'Bitcoin on-chain', status: paid ? 'Payment confirmed' : r?.receivedSats ? 'Pending' : 'Awaiting payment',
    paid, amount: sats(s.sats), at: s.createdAt, reference: reference(s.ref), note: s.memo, details};
}
