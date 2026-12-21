import React from 'react';
import {Platform} from 'react-native';
import {fireEvent, render, waitFor} from '@testing-library/react-native';

import Keypad from '../../src/screens/Keypad';

const mockChainSupport = jest.fn().mockResolvedValue(false);
const mockBeginChain = jest.fn();
jest.mock('../../src/services/onChainCheckout', () => ({
  onChainSupported: (wallet: string) => mockChainSupport(wallet),
  beginOnChainSale: (...args: unknown[]) => mockBeginChain(...args),
}));

const mockReadOnce = jest.fn();
const mockReader = {reading: false};
const mockNavigate = jest.fn();
const mockCreateInvoice = jest.fn();
const mockToastShow = jest.fn();
const mockDispatch = jest.fn();

jest.mock('@apollo/client', () => ({
  gql: (strings: TemplateStringsArray) => strings.join(''),
  useMutation: () => [mockCreateInvoice],
}));

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({navigate: mockNavigate}),
  useFocusEffect: (callback: () => void) => require('react').useEffect(callback, [callback]),
}));

jest.mock('../../src/utils/toast', () => ({
  toastShow: (...args: unknown[]) => mockToastShow(...args),
}));

const USD = {id: 'USD', symbol: '$', fractionDigits: 2};
const defaultAmount = () => ({
  satAmount: '0',
  memo: '',
  displayAmount: '0',
  currency: USD as {id: string; symbol: string; fractionDigits: number},
  isPrimaryAmountSats: false,
});

const mockState = {
  user: {walletId: 'wallet'},
  amount: defaultAmount(),
};

// Prices the screen reads: USD per sat (useSatPrice), and the local-currency
// conversion (useRealtimePrice).
const defaultPrice = () => ({
  usdPerSat: 0.0005,
  refetchedUsdPerSat: 0,
  currencyToSats: (_amount: number): number => 0,
});
const mockPrice = defaultPrice();

jest.mock('../../src/store/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector(mockState),
}));

jest.mock('../../src/store/slices/rewardSlice', () => ({
  selectRewardConfig: () => ({isEnabled: false}),
  selectEventConfig: () => ({eventModeEnabled: false, eventActive: false}),
}));

jest.mock('../../src/utils/featureFlags', () => ({
  isRewardsEnabled: () => false,
}));

jest.mock('../../src/hooks', () => ({
  useActivityIndicator: () => ({toggleLoading: jest.fn()}),
  useSatPrice: () => ({
    satsToUsd: (sats: number) => sats * mockPrice.usdPerSat,
    refetchPrice: () => Promise.resolve(mockPrice.refetchedUsdPerSat),
  }),
  useRealtimePrice: () => ({
    currencyToSats: (amount: number) => ({
      convertedCurrencyAmount: mockPrice.currencyToSats(amount),
    }),
  }),
  useKeypadCardReader: () => ({
    readOnce: mockReadOnce,
    reading: mockReader.reading,
  }),
}));

jest.mock('../../src/components', () => {
  const MockReact = require('react');
  const {Text, TouchableOpacity} = require('react-native');

  return {
    Amount: () => MockReact.createElement(Text, null, 'Amount'),
    Note: () => MockReact.createElement(Text, null, 'Note'),
    NumPad: () => MockReact.createElement(Text, null, 'NumPad'),
    PrimaryButton: ({
      btnText,
      onPress,
    }: {
      btnText: string;
      onPress?: () => void;
    }) =>
      MockReact.createElement(
        TouchableOpacity,
        {onPress},
        MockReact.createElement(Text, null, btnText),
      ),
    SecondaryButton: ({btnText}: {btnText: string}) =>
      MockReact.createElement(Text, null, btnText),
    TextButton: ({
      title,
      disabled,
      onPress,
    }: {
      title: string;
      disabled?: boolean;
      onPress: () => void;
    }) =>
      MockReact.createElement(
        TouchableOpacity,
        {onPress, disabled, accessibilityState: {disabled: !!disabled}},
        MockReact.createElement(Text, null, title),
      ),
  };
});

let platform: {restore: () => void} | undefined;
const setPlatform = (os: 'android' | 'ios') => {
  platform = jest.replaceProperty(Platform, 'OS', os);
};

beforeEach(() => {
  jest.clearAllMocks();
  mockReader.reading = false;
  mockState.amount = defaultAmount();
  Object.assign(mockPrice, defaultPrice());
});

afterEach(() => {
  platform?.restore();
  platform = undefined;
});

describe('Keypad card balance control', () => {
  it('on iOS, offers a "Card balance" control that starts a one-shot read', () => {
    setPlatform('ios');
    const {getByText} = render(<Keypad />);

    fireEvent.press(getByText('Card balance'));

    expect(mockReadOnce).toHaveBeenCalledTimes(1);
  });

  it('on iOS, disables the control while a read is in flight', () => {
    setPlatform('ios');
    mockReader.reading = true;
    const {getByText} = render(<Keypad />);

    // A disabled touchable swallows the press (RNTL honours
    // accessibilityState.disabled), so a second read cannot start.
    fireEvent.press(getByText('Card balance'));

    expect(mockReadOnce).not.toHaveBeenCalled();
  });

  it('keeps Card balance available on Android alongside the passive reader', () => {
    setPlatform('android');
    const {queryByText, getByText} = render(<Keypad />);

    fireEvent.press(getByText('Card balance'));
    expect(mockReadOnce).toHaveBeenCalledTimes(1);
    expect(queryByText('Lightning QR')).toBeNull();
  });
});

describe('Keypad payment method selection', () => {
  const CARD_ONLY = "Can't reach Flash: card payments only";
  const PRICE_LOADING =
    'Bitcoin price is still loading. Please try again in a moment.';
  const OFFLINE = {
    networkError: new TypeError('Network request failed'),
    graphQLErrors: [],
  };

  const enterSats = (sats: string) => {
    mockState.amount = {
      ...defaultAmount(),
      satAmount: sats,
      displayAmount: sats,
      currency: {id: 'SAT', symbol: '', fractionDigits: 0},
    };
    // SAT is its own unit: one "local" unit is one sat.
    mockPrice.currencyToSats = amount => amount;
  };

  const enterFiat = (display: string, currency = USD, usdPerLocalUnit = 1) => {
    // Fiat typing updates displayAmount only; satAmount stays 0.
    mockState.amount = {...defaultAmount(), displayAmount: display, currency};
    mockPrice.currencyToSats = amount =>
      (amount * usdPerLocalUnit) / mockPrice.usdPerSat;
  };

  it('explains the on-chain minimum and leaves the other methods available', async () => {
    enterSats('4999');
    mockChainSupport.mockResolvedValueOnce(true);
    const screen = render(<Keypad />);
    const reason = await screen.findByLabelText('Bitcoin on-chain');
    expect(reason.props.accessibilityHint).toContain('5,000 sats');
    fireEvent.press(reason);
    expect(mockBeginChain).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Lightning QR')).toBeTruthy();
  });

  it('shows on-chain only when Flash supports it and saves a sale before navigation', async () => {
    enterFiat('2.50');
    mockChainSupport.mockResolvedValueOnce(true);
    mockBeginChain.mockResolvedValueOnce({ref: 'sale-reference'});
    const screen = render(<Keypad />);
    const chain = await screen.findByLabelText('Bitcoin on-chain');
    await waitFor(() => expect(chain.props.accessibilityHint).toBe('Choose this payment method'));
    fireEvent.press(chain);
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('OnChainCheckout', {wallet: 'wallet', ref: 'sale-reference'}));
    expect(mockBeginChain).toHaveBeenCalledWith('wallet', 5000, '');
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  const pressNext = () => {
    const screen = render(<Keypad />);
    fireEvent.press(screen.getByLabelText('Lightning QR'));
    return screen;
  };

  const toastMessages = () =>
    mockToastShow.mock.calls.map(([arg]) => (arg as {message: string}).message);

  let consoleError: jest.SpyInstance;
  beforeEach(() => {
    // The screen logs every invoice failure; keep the test output readable.
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => consoleError.mockRestore());

  it.each([OFFLINE, {networkError: {statusCode: 503}}])('reopens payment methods on an unreachable API', async error => {
    enterFiat('0.65');
    mockCreateInvoice.mockRejectedValue(error);
    const screen = pressNext();
    await waitFor(() => expect(mockToastShow).toHaveBeenCalledWith({message:CARD_ONLY}));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.queryByText('Legacy Cashu Card')).toBeNull();
    fireEvent.press(screen.getByLabelText('Cashu Card'));
    expect(mockNavigate).toHaveBeenCalledWith('CashuCardCharge');
    expect(mockDispatch).toHaveBeenCalledWith({type: 'amount/setSatAmount', payload: '1300'});
  });

  it('keeps the cashier on one payment method while a Lightning request is pending', async () => {
    enterFiat('0.65');
    let finish!: () => void;
    mockCreateInvoice.mockImplementation(() => new Promise(resolve => {
      finish = () => resolve({data: {lnUsdInvoiceCreateOnBehalfOfRecipient: {
        invoice: {paymentRequest: 'lnbc1private'}, errors: [],
      }}});
    }));
    const screen = pressNext();
    fireEvent.press(screen.getByLabelText('Cashu Card'));
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockCreateInvoice).toHaveBeenCalledTimes(1);
    finish();
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('Invoice'));
  });

  it('passes a converted price to a card sale without issuing a Lightning invoice', () => {
    enterFiat('0.65');
    const screen = render(<Keypad />);
    fireEvent.press(screen.getByLabelText('Cashu Card'));
    expect(mockNavigate).toHaveBeenCalledWith('CashuCardCharge');
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('a 4xx is a real answer: keeps the invoice error and never offers the card', async () => {
    enterFiat('0.65');
    mockCreateInvoice.mockRejectedValue({networkError: {statusCode: 401}});

    pressNext();

    await waitFor(() => expect(mockToastShow).toHaveBeenCalled());
    expect(mockToastShow).toHaveBeenCalledWith({
      message: 'Unable to create invoice. Please try again.',
      type: 'error',
    });
    expect(mockNavigate).not.toHaveBeenCalledWith('CashuCardCharge');
  });

  it('a GraphQL business error keeps its toast and never offers the card', async () => {
    enterFiat('0.65');
    mockCreateInvoice.mockResolvedValue({
      data: {
        lnUsdInvoiceCreateOnBehalfOfRecipient: {
          invoice: null,
          errors: [{message: 'Recipient wallet not found'}],
        },
      },
    });

    pressNext();

    await waitFor(() => expect(mockToastShow).toHaveBeenCalled());
    expect(toastMessages()).toEqual(['Recipient wallet not found']);
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('too large: refuses before any invoice request and never offers the card', async () => {
    enterFiat('20000');

    pressNext();

    await waitFor(() => expect(mockToastShow).toHaveBeenCalled());
    expect(toastMessages()).toEqual([
      'Amount too large. Maximum allowed is $10,000 (US$10,000 equivalent)',
    ]);
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('online: sends the invoice request once (no retries) and shows the invoice', async () => {
    enterFiat('0.65');
    mockCreateInvoice.mockResolvedValue({
      data: {
        lnUsdInvoiceCreateOnBehalfOfRecipient: {
          invoice: {paymentRequest: 'lnbc1'},
          errors: [],
        },
      },
    });

    pressNext();

    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('Invoice'));
    expect(mockCreateInvoice).toHaveBeenCalledTimes(1);
    expect(mockCreateInvoice).toHaveBeenCalledWith(
      expect.objectContaining({
        variables: {
          input: expect.objectContaining({
            recipientWalletId: 'wallet',
            amount: 65,
          }),
        },
        context: {noRetry: true},
      }),
    );
    expect(mockToastShow).not.toHaveBeenCalled();
  });

  it('keeps cards available while the SAT price is unknown', async () => {
    enterSats('7');
    mockPrice.usdPerSat = 0;
    mockPrice.refetchedUsdPerSat = 0;
    const screen = pressNext();
    expect(screen.getByLabelText('Lightning QR').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Lightning QR').props.accessibilityHint).toBe(PRICE_LOADING);
    fireEvent.press(screen.getByLabelText('Cashu Card'));
    expect(mockNavigate).toHaveBeenCalledWith('CashuCardCharge');
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it.each(['SAT', 'JMD', 'USD'])('disables sub-cent Lightning before touching it in %s', currency => {
    if (currency === 'SAT') enterSats('1');
    else enterFiat('0.009', {id: currency, symbol: '$', fractionDigits: 2});
    const screen = render(<Keypad />);
    const bolt = screen.getByLabelText('Lightning QR');
    expect(bolt.props.accessibilityState.disabled).toBe(true);
    expect(bolt.props.accessibilityHint).toContain('US$0.01');
    fireEvent.press(bolt);
    expect(mockToastShow).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Cashu Card').props.accessibilityState.disabled).toBe(false);
  });

  it('enables Lightning at exactly one cent', async () => {
    enterSats('20');
    mockPrice.usdPerSat = 0.0005;
    const screen = render(<Keypad />);
    expect(screen.getByLabelText('Lightning QR').props.accessibilityState.disabled).toBe(false);
    fireEvent.press(screen.getByLabelText('Lightning QR'));
    await waitFor(() => expect(mockCreateInvoice).toHaveBeenCalledWith(expect.objectContaining({
      variables: {input: expect.objectContaining({amount: 1})},
    })));
  });

  it('USD with no BTC price: the price-loading message, no card, no invoice', async () => {
    enterFiat('0.65');
    mockPrice.usdPerSat = 0;
    mockPrice.refetchedUsdPerSat = 0;
    mockPrice.currencyToSats = amount => amount * 2000;

    pressNext();

    await waitFor(() => expect(mockToastShow).toHaveBeenCalled());
    expect(toastMessages()).toEqual([PRICE_LOADING]);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
  });

  it('JMD with no local price (conversion is NaN): the price-loading message, never NaN sats', async () => {
    enterFiat('100', {id: 'JMD', symbol: 'J$', fractionDigits: 2});
    mockPrice.currencyToSats = () => NaN;

    const screen = pressNext();
    expect(screen.getByLabelText('Lightning QR').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByLabelText('Lightning QR').props.accessibilityHint).toBe(PRICE_LOADING);
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(mockCreateInvoice).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalledWith(
      expect.objectContaining({type: 'amount/setSatAmount'}),
    );
  });
});
