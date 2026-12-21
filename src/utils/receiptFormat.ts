import {sha256} from '@noble/hashes/sha256';
import {bytesToHex, utf8ToBytes} from '@noble/hashes/utils';

/** Digits grouped by thousands: '1048576' -> '1,048,576'. Anything else is returned as given. */
export function groupDigits(s: string): string {
  return /^[0-9]+$/.test(s) ? s.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : s;
}

/** A whole number of sats: '1 sat', '2 sats', '1,000 sats', '-5 sats'. */
export function sats(n: number): string {
  const sign = n < 0 ? '-' : '';
  return sign + groupDigits(String(Math.abs(n))) + (Math.abs(n) === 1 ? ' sat' : ' sats');
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad2 = (n: number) => (n < 10 ? '0' + n : String(n));

/** Local time as 'D Mon YYYY, HH:MM': '22 Nov 2026, 04:10'. */
export function dateTime(ms: number): string {
  const d = new Date(ms);
  return d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear() + ', ' +
    pad2(d.getHours()) + ':' + pad2(d.getMinutes());
}

/** A short display reference for a receipt id: 'Receipt ABCD-1234-EF56'. */
export function receiptReference(id: string): string {
  const digest = bytesToHex(sha256(utf8ToBytes('receipt/' + id))).toUpperCase();
  return 'Receipt ' + [digest.slice(0, 4), digest.slice(4, 8), digest.slice(8, 12)].join('-');
}
