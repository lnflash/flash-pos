import {buildSchema, validate} from 'graphql';
import {bech32} from '@scure/base';
import AsyncStorage from '@react-native-async-storage/async-storage';
import client from '../../src/graphql/ApolloClient';
import {beginOnChainSale, bitcoinURI, dismissUnpaidOnChainSale, pollOnChainSales, listOnChainSales, onChainSupported, refreshOnChainSale} from '../../src/services/onChainCheckout';

jest.mock('../../src/graphql/ApolloClient', () => ({__esModule: true, default: {mutate: jest.fn(), query: jest.fn()}}));
jest.mock('../../src/services/secureStorage', () => {
  const values = new Map<string, string>();
  return {getSecureStrict: (key: string) => Promise.resolve(values.get(key) ?? null),
    setSecure: (key: string, value: string) => {values.set(key, value);return Promise.resolve();}};
});

const wallet = 'merchant-usd-wallet';
const mockCreate = client.mutate as jest.Mock;
const mockStatus = client.query as jest.Mock;
const receipt = {id: 'opaque_checkout_241789', recipientWalletId: wallet, sats: 5000, status: 'AWAITING_PAYMENT',
  receivedSats: 0, confirmedSats: 0, network: 'MAINNET', address: bech32.encode('bc', [0, ...bech32.toWords(new Uint8Array(20).fill(7))])};
const reply = (method: string, checkout: object) => ({data: {[method]: {errors: [], checkout}}});
const create = (overrides = {}) => mockCreate.mockResolvedValue(reply('posOnChainCheckoutCreate', {...receipt, ...overrides}));
const status = (overrides = {}) => mockStatus.mockResolvedValue(reply('posOnChainCheckoutStatus', {...receipt, ...overrides}));

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  create();
});
it.each([1203, 4999])('rejects %i sats before saving a sale or requesting an address', async amount => {
  await expect(beginOnChainSale(wallet, amount, '')).rejects.toThrow('5,000 sats');
  expect((await listOnChainSales(wallet, 1)).sales).toEqual([]);
  expect(mockCreate).not.toHaveBeenCalled();
});

it('saves the sale first, retries an ambiguous create with the same id, and only queries after receipt', async () => {
  const sale = await beginOnChainSale(wallet, 5000, 'Lunch');
  expect((await listOnChainSales(wallet, 1)).sales[0]).toEqual(sale);
  expect((await listOnChainSales('other', 1)).sales).toEqual([]);
  mockCreate.mockRejectedValueOnce(Error('lost reply'));
  await expect(refreshOnChainSale(wallet, sale.ref)).rejects.toThrow('lost reply');
  const [a, b] = await Promise.all([refreshOnChainSale(wallet, sale.ref), refreshOnChainSale(wallet, sale.ref)]);
  expect(a).toEqual(b);
  expect(mockCreate).toHaveBeenCalledTimes(2);
  expect(mockCreate.mock.calls[0][0].variables).toEqual(mockCreate.mock.calls[1][0].variables);
  status({receivedSats: 500, status: 'PENDING'});
  expect((await refreshOnChainSale(wallet, sale.ref)).receipt?.status).toBe('PENDING');
  expect(mockCreate).toHaveBeenCalledTimes(2);
});
it('does not count a replaced or partial transaction as paid; accepts only confirmed aggregate', async () => {
  const sale = await beginOnChainSale(wallet, 5000, '');
  await refreshOnChainSale(wallet, sale.ref);
  for (const [receivedSats, confirmedSats, expected] of [
    [5000, 0, 'PENDING'], [0, 0, 'AWAITING_PAYMENT'], [490, 490, 'PENDING'], [5015, 5015, 'CONFIRMED'],
  ] as const) {
    status({receivedSats, confirmedSats, status: expected});
    expect((await refreshOnChainSale(wallet, sale.ref)).receipt?.status).toBe(expected);
  }
});
it('binds the receipt to the merchant, sats, original address and receipt ID', async () => {
  const sale = await beginOnChainSale(wallet, 5000, '');
  await refreshOnChainSale(wallet, sale.ref);
  for (const mismatch of [
    {recipientWalletId: 'other'}, {sats: 300}, {id: 'another_status_token'}, {address: receipt.address + '?amount=1'},
    {network: 'SIGNET', address: bech32.encode('tb', [0, ...bech32.toWords(new Uint8Array(20).fill(7))])}, {network: 'TESTNET'},
    {address: receipt.address.slice(0, -3) + '111'}, {receivedSats: 400, confirmedSats: 501, status: 'CONFIRMED'},
    {receivedSats: 499, confirmedSats: 499, status: 'CONFIRMED'},
  ]) {
    status(mismatch);
    await expect(refreshOnChainSale(wallet, sale.ref)).rejects.toThrow('verify');
  }
  await expect(refreshOnChainSale('other', sale.ref)).rejects.toThrow('not found');
});
it('encodes sats without rounding or scientific notation', () => {
  expect(bitcoinURI(receipt.address, 1)).toBe('bitcoin:' + receipt.address + '?amount=0.00000001');
  expect(bitcoinURI(receipt.address, 100000006)).toBe('bitcoin:' + receipt.address + '?amount=1.00000006');
  expect(() => bitcoinURI(receipt.address, 1.5)).toThrow();
});
it('creates separate records for two customers buying the same amount', async () => {
  const first = await beginOnChainSale(wallet, 5000, '');
  const second = await beginOnChainSale(wallet, 5000, '');
  expect(first.ref).not.toBe(second.ref);
  expect(first.requestId).not.toBe(second.requestId);
  expect((await listOnChainSales(wallet, 1)).more).toBe(true);
  expect((await listOnChainSales(wallet, 25)).sales.map(s => s.ref).sort()).toEqual([first.ref, second.ref].sort());
});

it('rechecks confirmed sales and records each reduction across restarts without creating another address', async () => {
  const sale = await beginOnChainSale(wallet, 5000, 'Sale at original quoted rate');
  await refreshOnChainSale(wallet, sale.ref);
  status({status: 'CONFIRMED', receivedSats: 5000, confirmedSats: 5000});
  await refreshOnChainSale(wallet, sale.ref);
  status({status: 'PENDING', receivedSats: 5000, confirmedSats: 0});
  const reorg = await refreshOnChainSale(wallet, sale.ref);
  expect(reorg.paymentRevision).toBe(1);
  status();
  const gone = await refreshOnChainSale(wallet, sale.ref);
  expect(gone.paymentRevision).toBe(2);
  expect((await listOnChainSales(wallet, 1)).sales[0]).toMatchObject({sats: 5000, paymentRevision: 2, receipt: {status: 'AWAITING_PAYMENT'}});
  expect(mockCreate).toHaveBeenCalledTimes(1);
});

it('never reuses a capability response for another merchant', async () => {
  mockStatus.mockResolvedValueOnce({data: {posOnChainCheckoutSupported: true}});
  await expect(onChainSupported('enabled-wallet')).resolves.toBe(true);
  await expect(onChainSupported('enabled-wallet')).resolves.toBe(true);
  mockStatus.mockResolvedValueOnce({data: {posOnChainCheckoutSupported: false}});
  await expect(onChainSupported('other-wallet')).resolves.toBe(false);
  expect(mockStatus.mock.calls.map(args => args[0].variables.walletId)).toEqual(['enabled-wallet', 'other-wallet']);
});

it('updates a saved sale while the cashier starts another and reopens a one-block sale after a reorg', async () => {
  const {pollOnChainSales, onChainSaleChanged} = require('../../src/services/onChainCheckout');
  const first = await beginOnChainSale(wallet, 5000, 'first');
  await refreshOnChainSale(wallet, first.ref);
  const listen = jest.fn();
  const unsubscribe = onChainSaleChanged(listen);
  const nextSale = await beginOnChainSale(wallet, 5000, 'next');
  create({id: 'separate_checkout_978345'});
  status({receivedSats: 5000, status: 'PENDING'});
  await pollOnChainSales(wallet, '', () => true);
  expect(listen).toHaveBeenCalledWith(expect.objectContaining({ref: first.ref, receipt: expect.objectContaining({status: 'PENDING'})}));
  expect((await listOnChainSales(wallet, 10)).sales.find(s => s.ref === nextSale.ref)?.receipt?.status).toBe('AWAITING_PAYMENT');
  status({receivedSats: 5000, confirmedSats: 5000, status: 'CONFIRMED'});
  await pollOnChainSales(wallet, '', () => true);
  expect((await listOnChainSales(wallet, 10)).sales.find(s => s.ref === first.ref)?.receipt?.status).toBe('CONFIRMED');
  status({receivedSats: 5000, confirmedSats: 0, status: 'PENDING'});
  await pollOnChainSales(wallet, '', () => true);
  expect((await listOnChainSales(wallet, 10)).sales.find(s => s.ref === first.ref)?.paymentRevision).toBe(1);
  unsubscribe();
});

it('sends the WalletId variable required by the hosted checkout availability query', async () => {
  const schema = buildSchema(`
    scalar WalletId
    type Query { posOnChainCheckoutSupported(recipientWalletId: WalletId): Boolean! }
  `);
  const walletId = 'd0ca47bf-a853-4e97-9f71-1c0df664bb10';
  mockStatus.mockResolvedValueOnce({data: {posOnChainCheckoutSupported: true}});
  await expect(onChainSupported(walletId)).resolves.toBe(true);
  const {query, variables} = mockStatus.mock.calls[0][0];
  expect(validate(schema, query)).toEqual([]);
  expect(variables).toEqual({walletId});
});

it('dismisses only an unpaid request, fills history pages, and restores a late partial payment', async () => {
  const first = await beginOnChainSale(wallet, 5000, 'older visible');
  const sale = await beginOnChainSale(wallet, 5000, 'no longer expected');
  await refreshOnChainSale(wallet, sale.ref);
  status();
  await dismissUnpaidOnChainSale(wallet, sale.ref);
  expect((await listOnChainSales(wallet, 1)).sales.map(s => s.ref)).toEqual([first.ref]);
  await refreshOnChainSale(wallet, sale.ref);
  expect((await listOnChainSales(wallet, 1)).more).toBe(false);
  status({receivedSats: 90, status: 'PENDING'});
  await pollOnChainSales(wallet, '', () => true);
  expect((await listOnChainSales(wallet, 2)).sales.find(s => s.ref === sale.ref)?.receipt?.receivedSats).toBe(90);
  await expect(dismissUnpaidOnChainSale(wallet, sale.ref)).rejects.toThrow('stays in history');
  status();
  await expect(dismissUnpaidOnChainSale(wallet, sale.ref)).rejects.toThrow('stays in history');
});

it('keeps a request visible if a payment arrives during dismissal or Flash is unreachable', async () => {
  const sale = await beginOnChainSale(wallet, 5000, '');
  await refreshOnChainSale(wallet, sale.ref);
  mockStatus.mockRejectedValueOnce(Error('offline'));
  await expect(dismissUnpaidOnChainSale(wallet, sale.ref)).rejects.toThrow();
  status({status: 'CONFIRMED', receivedSats: 5000, confirmedSats: 5000});
  const outcomes = await Promise.allSettled([refreshOnChainSale(wallet, sale.ref), dismissUnpaidOnChainSale(wallet, sale.ref)]);
  expect(outcomes.map(o => o.status)).toEqual(['fulfilled','rejected']);
  expect((await listOnChainSales(wallet, 1)).sales[0].receipt?.status).toBe('CONFIRMED');
});
