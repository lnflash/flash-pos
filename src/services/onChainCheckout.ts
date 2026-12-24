import {MIN_CHAIN_SATS, ONCHAIN_MINIMUM_MESSAGE} from '../constants/invoice';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {gql} from '@apollo/client';
import {FLASH_GRAPHQL_URI} from '@env';
import {type DocumentNode} from 'graphql';
import {sha256} from '@noble/hashes/sha256';
import {bech32, bech32m, createBase58check} from '@scure/base';
import {bytesToHex, randomBytes} from '@noble/hashes/utils';
import client from '../graphql/ApolloClient';
import {NO_RETRY_CONTEXT} from '../graphql/retryPolicy';
import {getSecureStrict, setSecure} from './secureStorage';

// These calls expose the status of just one checkout. Flash wallet authentication
// and transaction history are never granted to the register.
const CAPABILITY = gql`query PosOnChainCheckoutSupported($walletId: WalletId) {
  posOnChainCheckoutSupported(recipientWalletId: $walletId)
}`;
const CREATE = gql`mutation PosOnChainCheckoutCreate($input: PosOnChainCheckoutCreateInput!) {
  posOnChainCheckoutCreate(input: $input) {
    errors { message }
    checkout { id recipientWalletId address network sats status receivedSats confirmedSats }
  }
}`;
const STATUS = gql`query PosOnChainCheckoutStatus($id: String!) {
  posOnChainCheckoutStatus(id: $id) {
    errors { message }
    checkout { id recipientWalletId address network sats status receivedSats confirmedSats }
  }
}`;

export type OnChainReceipt = {
  id: string; recipientWalletId: string; address: string; sats: number;
  network: 'MAINNET' | 'SIGNET' | 'TESTNET' | 'REGTEST';
  receivedSats: number; confirmedSats: number;
  status: 'AWAITING_PAYMENT' | 'PENDING' | 'CONFIRMED';
};
export type OnChainSale = {
  ref: string; wallet: string; sats: number; memo: string; createdAt: number;
  requestId: string; receipt?: OnChainReceipt;
  // Increment when Bitcoin drops an observed or confirmed amount. Do not
  // automatically invite another transfer after an RBF or reorganization.
  paymentRevision?: number;
};


// Mainnet register. Signet checkouts exist only in the private handset preview.
export const isSignetRegister = false;
async function operation(query: DocumentNode, variables?: Record<string, unknown>) {
  if (query === CREATE) {
    return (await client.mutate({mutation: query, variables, fetchPolicy: 'no-cache', context: NO_RETRY_CONTEXT})).data;
  }
  return (await client.query({query, variables, fetchPolicy: 'no-cache', context: NO_RETRY_CONTEXT})).data;
}

const context = bytesToHex(sha256(FLASH_GRAPHQL_URI));
const prefix = (wallet: string) => 'flash.pos.onchain.v1.' + context + '.' + encodeURIComponent(wallet) + '.';
const safeAmount = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) >= 0 && (value as number) <= 21000000 * 1e8;
const freshId = () => bytesToHex(randomBytes(32));
const reference = /^[0-9]{13}-[0-9a-f]{64}$/;
const key = (wallet: string, ref: string) => {
  if (!wallet || !reference.test(ref)) {throw new Error('Unknown on-chain sale.');}
  return prefix(wallet) + ref;
};
let capability: Promise<boolean> | undefined;
let checkedAt = 0;
let checkedWallet = '';
export function onChainSupported(wallet: string) {
  if (!wallet) {return Promise.resolve(false);}
  if (!capability || checkedWallet !== wallet || Date.now() - checkedAt >= 60000) {
    checkedAt = Date.now();
    checkedWallet = wallet;
    capability = operation(CAPABILITY, {walletId: wallet})
      .then(data => data?.posOnChainCheckoutSupported === true).catch(() => false);
  }
  return capability;
}

export async function beginOnChainSale(wallet: string, sats: number, memo: string): Promise<OnChainSale> {
  if (!wallet || !safeAmount(sats) || sats < MIN_CHAIN_SATS) {throw new Error(ONCHAIN_MINIMUM_MESSAGE);}
  const createdAt = Date.now();
  const ref = String(createdAt) + '-' + freshId();
  const sale = {wallet, sats, memo, ref, createdAt, requestId: freshId()};
  const storageKey = key(wallet, ref);
  await setSecure(storageKey, JSON.stringify(sale));
  // The index contains only a local reference. Once it is discoverable after
  // restart it is safe to request an address from Flash.
  await AsyncStorage.setItem(storageKey, '1');
  return sale;
}

export async function readOnChainSale(wallet: string, ref: string): Promise<OnChainSale> {
  const encoded = await getSecureStrict(key(wallet, ref));
  if (!encoded) {throw new Error('Sale not found on this device.');}
  const sale: OnChainSale = JSON.parse(encoded);
  if (sale.ref !== ref || sale.wallet !== wallet || !safeAmount(sale.sats) || !sale.sats ||
      !/^[0-9a-f]{64}$/.test(sale.requestId) || typeof sale.memo !== 'string' ||
      Number(ref.split('-')[0]) !== sale.createdAt) {throw new Error('Could not read this sale.');}
  if (sale.receipt) {verifyReceipt(sale, sale.receipt);}
  return sale;
}

export async function listOnChainSales(wallet: string, pageSize: number) {
  if (!wallet) {return {sales: [], more: false};}
  const scope = prefix(wallet);
  const refs = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(scope)).sort().reverse();
  if (!refs.length) {return {sales: [], more: false};}
  const entries = await AsyncStorage.multiGet(refs);
  const visible = entries.filter(([, marker]) => marker !== DISMISSED);
  const sales = await Promise.all(visible.slice(0, pageSize).map(([k]) => readOnChainSale(wallet, k.slice(scope.length))));
  return {sales, more: visible.length > pageSize};
}

const base58check = createBase58check(sha256);
function validAddress(address: string, network: OnChainReceipt['network']) {
  if (typeof address !== 'string' || !['MAINNET', 'SIGNET', 'TESTNET', 'REGTEST'].includes(network)) {return false;}
  const mainnet = network === 'MAINNET';
  // Flash TEST and production both receive real bitcoin; a local backend
  // must not hand out mainnet addresses.
  const host = new URL(FLASH_GRAPHQL_URI).hostname;
  const hosted = host === 'api.flashapp.me' || host === 'api.test.flashapp.me';
  if (mainnet !== hosted) {return false;}
  try {
    if (/^(bc1|tb1|bcrt1)/i.test(address)) {
      const decoded = bech32.decodeUnsafe(address) ?? bech32m.decodeUnsafe(address);
      if (!decoded || decoded.prefix !== (mainnet ? 'bc' : network === 'REGTEST' ? 'bcrt' : 'tb')) {return false;}
      const [version, ...words] = decoded.words;
      const codec = version === 0 ? bech32 : bech32m;
      const program = codec.fromWords(words);
      return version >= 0 && version <= 16 && program.length >= 2 && program.length <= 40 &&
        (version !== 0 || program.length === 20 || program.length === 32) &&
        codec.encode(decoded.prefix, decoded.words) === address.toLowerCase();
    }
    if (address.length < 26 || address.length > 35) {return false;}
    const payload = base58check.decode(address);
    return payload.length === 21 && (mainnet ? [0, 5] : [111, 196]).includes(payload[0]);
  } catch {return false;}
}

export function verifyReceipt(sale: OnChainSale, receipt: OnChainReceipt) {
  const invalid = () => new Error('Flash could not verify the details of this sale.');
  if (!receipt || receipt.recipientWalletId !== sale.wallet || receipt.sats !== sale.sats ||
      typeof receipt.id !== 'string' || !/^[A-Za-z0-9_-]{16,256}$/.test(receipt.id) ||
      !validAddress(receipt.address, receipt.network) ||
      !safeAmount(receipt.receivedSats) || !safeAmount(receipt.confirmedSats) ||
      receipt.confirmedSats > receipt.receivedSats) {throw invalid();}
  const expected = receipt.confirmedSats >= sale.sats ? 'CONFIRMED' : receipt.receivedSats ? 'PENDING' : 'AWAITING_PAYMENT';
  if (receipt.status !== expected || (sale.receipt && (
    sale.receipt.id !== receipt.id || sale.receipt.address !== receipt.address || sale.receipt.network !== receipt.network))) {throw invalid();}
}

const DISMISSED = 'dismissed';
export function canDismissOnChainSale(sale: OnChainSale) {
  return sale.receipt?.status === 'AWAITING_PAYMENT' && sale.receipt.receivedSats === 0 &&
    !sale.paymentRevision;
}

const listeners = new Set<(sale: OnChainSale) => void>();
export function onChainSaleChanged(listener: (sale: OnChainSale) => void) {
  listeners.add(listener);
  return () => {listeners.delete(listener);};
}

// Legacy index entries hold "1". New entries keep the same key so history,
// interrupted checkouts and previous installs all use the same sale identity.
export async function pollOnChainSales(wallet: string, after: string, active: () => boolean) {
  const scope = prefix(wallet);
  const keys = (await AsyncStorage.getAllKeys()).filter(k => k.startsWith(scope)).sort();
  if (!keys.length || !active()) {return '';}
  const entries = await AsyncStorage.multiGet(keys);
  const now = Date.now();
  const pending: string[] = [];
  const recentConfirmed: string[] = [];
  for (const [k, marker] of entries) {
    const ref = k.slice(scope.length);
    if (!marker?.startsWith('until:')) {pending.push(ref);}
    else if (Number(marker.slice(6)) > now) {recentConfirmed.push(ref);}
  }
  // Keep the newest open sale responsive even in a register with a long
  // backlog. Rotate older pending sales and recheck one recent confirmation.
  const next = pending.findIndex(ref => ref > after);
  const start = next < 0 ? 0 : next;
  const rotating = pending.slice(start, start + 3);
  const batch = new Set(rotating);
  if (pending.length) {batch.add(pending[pending.length - 1]);}
  if (recentConfirmed.length) {
    batch.add(recentConfirmed[Math.floor(now / 10_000) % recentConfirmed.length]);
  }
  for (const ref of batch) {
    if (!active()) {break;}
    try {await refreshOnChainSale(wallet, ref);}
    catch { /* A disconnected or unreadable sale stays eligible for the next pass. */ }
  }
  return rotating[rotating.length - 1] ?? '';
}

const requests = new Map<string, Promise<OnChainSale>>();
export function refreshOnChainSale(wallet: string, ref: string) {
  return updateOnChainSale(wallet, ref, false);
}

export function dismissUnpaidOnChainSale(wallet: string, ref: string) {
  return updateOnChainSale(wallet, ref, true);
}

async function updateOnChainSale(wallet: string, ref: string, dismiss: boolean): Promise<OnChainSale> {
  const storageKey = key(wallet, ref);
  // A dismissal checks Flash again and writes its marker in the same queue as polling.
  while (requests.has(storageKey)) {
    const active = requests.get(storageKey)!;
    if (!dismiss) {return active;}
    await active.catch(() => undefined);
  }
  const request = (async () => {
    const sale = await readOnChainSale(wallet, ref);
    const payload = sale.receipt
      ? (await operation(STATUS, {id: sale.receipt.id}))?.posOnChainCheckoutStatus
      : (await operation(CREATE, {input: {recipientWalletId: wallet, sats: sale.sats, requestId: sale.requestId}}))?.posOnChainCheckoutCreate;
    if (payload?.errors?.length || !payload?.checkout) {throw new Error('Flash could not retrieve this checkout.');}
    const receipt = payload.checkout as OnChainReceipt;
    verifyReceipt(sale, receipt);
    const previous = sale.receipt;
    const decreased = previous && (receipt.receivedSats < previous.receivedSats ||
      receipt.confirmedSats < previous.confirmedSats);
    const updated = {...sale, receipt, paymentRevision: (sale.paymentRevision ?? 0) + (decreased ? 1 : 0)};
    const changed = !previous || previous.receivedSats !== receipt.receivedSats ||
      previous.confirmedSats !== receipt.confirmedSats || previous.status !== receipt.status;
    if (changed) {await setSecure(storageKey, JSON.stringify(updated));}
    // Continue observing newly confirmed payments for a day so a reorg can
    // return them to pending. Reopening a receipt always fetches live status.
    const marker = await AsyncStorage.getItem(storageKey);
    const unpaid = canDismissOnChainSale(updated);
    let nextMarker = '1';
    if (receipt.status === 'CONFIRMED') {
      nextMarker = marker?.startsWith('until:') ? marker : 'until:' + (Date.now() + 86_400_000);
    } else if (unpaid && (dismiss || marker === DISMISSED)) {
      nextMarker = DISMISSED;
    }
    if (marker !== nextMarker) {await AsyncStorage.setItem(storageKey, nextMarker);}
    if (changed || marker !== nextMarker) {listeners.forEach(listener => listener(updated));}
    if (dismiss && !unpaid) {throw new Error('A payment was detected. This sale stays in history.');}
    return updated;
  })();
  requests.set(storageKey, request);
  try {return await request;} finally {requests.delete(storageKey);}
}

export function bitcoinURI(address: string, sats: number) {
  if (!safeAmount(sats) || !sats) {throw new Error('Invalid payment amount.');}
  const btc = Math.floor(sats / 100000000);
  const fractional = (sats % 100000000).toString().padStart(8, '0');
  return 'bitcoin:' + address + '?amount=' + btc + '.' + fractional;
}
