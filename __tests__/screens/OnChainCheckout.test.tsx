import React from 'react';
import {Alert, AppState} from 'react-native';
import {act, fireEvent, render} from '@testing-library/react-native';
import {OnChainCheckout} from '../../src/screens/OnChainCheckout';
import {dismissUnpaidOnChainSale, readOnChainSale, refreshOnChainSale} from '../../src/services/onChainCheckout';

jest.mock('@react-navigation/native', () => ({useIsFocused: () => true}));
jest.mock('../../src/store/hooks', () => ({useAppSelector: (select: Function) => select({user: {walletId: 'merchant'}})}));
jest.mock('../../src/services/onChainCheckout', () => ({
  isSignetRegister: true, readOnChainSale: jest.fn(), refreshOnChainSale: jest.fn(),
  canDismissOnChainSale: jest.requireActual('../../src/services/onChainCheckout').canDismissOnChainSale,
  dismissUnpaidOnChainSale: jest.fn(),
  bitcoinURI: (address: string, sats: number) => address + ':' + sats,
}));
jest.mock('react-native-qrcode-svg', () => () => null);
const sale = {wallet: 'merchant', ref: 'ref', sats: 6000, memo: 'coffee', paymentRevision: 0,
  receipt: {status: 'AWAITING_PAYMENT', sats: 6000, address: 'test-address', receivedSats: 0, confirmedSats: 0}};
const props = {navigation: {goBack: jest.fn()}, route: {params: {wallet: 'merchant', ref: 'ref'}}} as unknown as React.ComponentProps<typeof OnChainCheckout>;
const savedState = AppState.currentState;
beforeEach(() => {
  AppState.currentState = 'active';
  jest.clearAllMocks();
  (readOnChainSale as jest.Mock).mockResolvedValue(sale);
});
afterAll(() => {AppState.currentState = savedState;});

it('hides a saved QR and paid status until Flash can verify them', async () => {
  (readOnChainSale as jest.Mock).mockResolvedValue({...sale, receipt: {...sale.receipt, status: 'CONFIRMED', confirmedSats: 6000, receivedSats: 6000}});
  (refreshOnChainSale as jest.Mock).mockRejectedValue(Error('offline'));
  const ui = render(<OnChainCheckout {...props} />);
  expect(await ui.findByText(/Could not check with Flash/)).toBeTruthy();
  expect(ui.queryByText('Payment confirmed')).toBeNull();
  expect(ui.queryByLabelText(/Payment QR/)).toBeNull();
});
it('requires the merchant to inspect a revised payment before showing a second QR', async () => {
  (refreshOnChainSale as jest.Mock).mockResolvedValue({...sale, paymentRevision: 1, receipt: {...sale.receipt,
    receivedSats: 1000, confirmedSats: 1000, status: 'PENDING'}});
  const ui = render(<OnChainCheckout {...props} />);
  const button = await ui.findByText('Show QR for 5,000 sats');
  expect(ui.queryByLabelText(/Payment QR/)).toBeNull();
  fireEvent.press(button);
  expect(ui.getByLabelText('Payment QR for 5,000 sats')).toBeTruthy();
});

it.each([[1203, 0], [6000, 1001]])('withholds a QR when the remaining payment is below 5,000 sats', async (total, received) => {
  (refreshOnChainSale as jest.Mock).mockResolvedValue({...sale, sats: total, receipt: {...sale.receipt,
    sats: total, receivedSats: received, confirmedSats: received}});
  const ui = render(<OnChainCheckout {...props} />);
  expect(await ui.findByText(/Bitcoin on-chain starts at 5,000 sats/)).toBeTruthy();
  expect(ui.queryByLabelText(/Payment QR/)).toBeNull();
  expect(ui.queryByText(/Show QR/)).toBeNull();
});

it('shows the confirmation target as soon as the full payment arrives in the mempool', async () => {
  (refreshOnChainSale as jest.Mock).mockResolvedValue({...sale, receipt: {...sale.receipt,
    status: 'PENDING', receivedSats: 6000}});
  const ui = render(<OnChainCheckout {...props} />);
  expect(await ui.findByText('0 of 1 confirmations')).toBeTruthy();
  expect(ui.queryByLabelText(/Payment QR/)).toBeNull();
  expect(ui.queryByText('Payment confirmed')).toBeNull();
});

it('shows Dismiss on an unpaid request and rechecks only after the cashier confirms', async () => {
  jest.mocked(refreshOnChainSale).mockResolvedValue(sale as never);
  jest.mocked(dismissUnpaidOnChainSale).mockResolvedValue(sale as never);
  const prompt = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  try {
    const ui = render(<OnChainCheckout {...props} />);
    fireEvent.press(await ui.findByText('Dismiss unpaid request'));
    expect(dismissUnpaidOnChainSale).not.toHaveBeenCalled();
    const confirm = prompt.mock.calls[0][2]!.find(button => button.text === 'Dismiss request');
    await act(async () => {await confirm!.onPress!();});
    expect(dismissUnpaidOnChainSale).toHaveBeenCalledWith('merchant', 'ref');
    expect(props.navigation.goBack).toHaveBeenCalledTimes(1);
  } finally {
    prompt.mockRestore();
  }
});
