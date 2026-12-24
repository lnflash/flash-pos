import {NativeModules, PermissionsAndroid, Platform} from 'react-native';
import {bytesToHex, utf8ToBytes} from '@noble/hashes/utils';
import {sha256} from '@noble/hashes/sha256';
import type {OnChainSale} from './onChainCheckout';

// The activity has no wallet identifier, memo, receipt capability or spending authority.
export async function trackPaymentFlight(sale: OnChainSale) {
  const receipt = sale.receipt;
  if (!receipt || !NativeModules.PaymentFlight) {
    throw new Error('Payment updates are unavailable on this device.');
  }
  const stage = receipt.confirmedSats >= sale.sats ? 1 : receipt.receivedSats >= sale.sats ? 0 : -1;
  const key = bytesToHex(sha256(utf8ToBytes(receipt.address)));
  await NativeModules.PaymentFlight.track(key, sale.sats, stage, 0);
}

export async function stopUnpaidPaymentFlight(sale: OnChainSale) {
  if (sale.receipt?.status !== 'AWAITING_PAYMENT') {return;}
  const key = bytesToHex(sha256(utf8ToBytes(sale.receipt.address)));
  await NativeModules.PaymentFlight?.dismissWaiting?.(key);
}

export async function allowPaymentFlight() {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) {return true;}
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  return await PermissionsAndroid.check(permission) ||
    (await PermissionsAndroid.request(permission)) === PermissionsAndroid.RESULTS.GRANTED;
}
