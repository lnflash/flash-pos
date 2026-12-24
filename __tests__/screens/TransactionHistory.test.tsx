import React from 'react';
import {Alert, FlatList} from 'react-native';
import {act, render, fireEvent, waitFor} from '@testing-library/react-native';
import {Provider} from 'react-redux';
import {NavigationContainer} from '@react-navigation/native';
import {configureStore} from '@reduxjs/toolkit';
import moment from 'moment';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import * as saleLedgers from '../../src/hooks/useSaleLedgers';
import * as chain from '../../src/services/onChainCheckout';
import TransactionHistory from '../../src/screens/TransactionHistory';
import transactionHistorySlice from '../../src/store/slices/transactionHistorySlice';
import userSlice from '../../src/store/slices/userSlice';
import amountSlice from '../../src/store/slices/amountSlice';
import invoiceSlice from '../../src/store/slices/invoiceSlice';

const TransactionHistoryScreen = TransactionHistory as React.ComponentType;

const mockPrintReceipt = jest.fn();
jest.mock('react-native-print', () => ({
  __esModule: true,
  default: {print: (...args: unknown[]) => mockPrintReceipt(...args)},
}));

const createTestStore = (initialState = {}) => {
  return configureStore({
    reducer: {
      transactionHistory: transactionHistorySlice,
      user: userSlice,
      amount: amountSlice,
      invoice: invoiceSlice,
    },
    preloadedState: {user: {...userSlice(undefined, {type: 'init'}), username: 'testmerchant'}, ...initialState},
  });
};

const renderWithProviders = (
  component: React.ReactElement,
  initialState = {},
) => {
  const store = createTestStore(initialState);
  return render(
    <Provider store={store}>
      <NavigationContainer>{component}</NavigationContainer>
    </Provider>,
  );
};

const mockTransaction: TransactionData = {
  id: 'test-tx-1',
  timestamp: '2024-01-01T12:00:00Z',
  transactionType: 'lightning',
  amount: {
    satAmount: 1000,
    displayAmount: '10.00',
    currency: {
      id: 'USD',
      flag: '🇺🇸',
      name: 'US Dollar',
      symbol: '$',
      fractionDigits: 2,
    },
    isPrimaryAmountSats: false,
  },
  merchant: {
    username: 'testmerchant',
  },
  invoice: {
    paymentHash: 'test-hash-123',
    paymentRequest: 'lnbc1000n1p...',
    paymentSecret: 'secret-123',
  },
  memo: 'Test payment',
  status: 'completed',
};

describe('TransactionHistory Screen', () => {
  beforeEach(() => {
    mockPrintReceipt.mockClear();
  });

  it('should render empty state when no transactions', () => {
    const {getByText} = renderWithProviders(<TransactionHistoryScreen />);

    expect(getByText('No transactions found')).toBeTruthy();
    expect(getByText('Completed transactions will appear here')).toBeTruthy();
  });

  describe('PayCode history note (issue #45)', () => {
    const NOTE =
      'PayCode and other direct payments to your Flash account show in the Flash app, not here.';

    it('shows the note in the empty state alongside the existing subtext', () => {
      const {getByTestId, getByText} = renderWithProviders(
        <TransactionHistoryScreen />,
      );

      expect(getByTestId('history-paycode-note')).toBeTruthy();
      expect(getByText(NOTE)).toBeTruthy();
      // The pre-existing empty-state copy stays untouched beside the note
      expect(getByText('Completed transactions will appear here')).toBeTruthy();
    });

    it('shows the note exactly once with a non-empty list', () => {
      const initialState = {
        transactionHistory: {
          transactions: [mockTransaction],
          lastTransaction: mockTransaction,
          maxTransactions: 50,
        },
      };

      const {getAllByTestId, getByText} = renderWithProviders(
        <TransactionHistoryScreen />,
        initialState,
      );

      expect(getAllByTestId('history-paycode-note')).toHaveLength(1);
      expect(getByText(NOTE)).toBeTruthy();
      // The sale row still renders below it
      expect(getByText('$ 10.00')).toBeTruthy();
    });

    it('keeps the note in the scrollable footer so sales remain visible first', () => {
      const initialState = {
        transactionHistory: {
          transactions: [mockTransaction],
          lastTransaction: mockTransaction,
          maxTransactions: 50,
        },
      };

      const {UNSAFE_getByType} = renderWithProviders(
        <TransactionHistoryScreen />,
        initialState,
      );

      // The note must live inside the FlatList (ListHeaderComponent), not as
      // fixed chrome stacked under the filter bar that never scrolls away.
      const list = UNSAFE_getByType(FlatList);
      expect(list.props.ListFooterComponent).toBeTruthy();
      expect(list.props.ListHeaderComponent).toBeUndefined();
    });

    it('withholds the list header while the list is empty so the note shows once', () => {
      const {UNSAFE_getByType, getAllByTestId} = renderWithProviders(
        <TransactionHistoryScreen />,
      );

      const list = UNSAFE_getByType(FlatList);
      expect(list.props.ListHeaderComponent).toBeUndefined();
      // Only the empty-state copy of the note renders
      expect(getAllByTestId('history-paycode-note')).toHaveLength(1);
    });

    it('resets to the All filter on Clear History so the note is not stranded behind a filter', () => {
      const mockRefund: TransactionData = {
        ...mockTransaction,
        id: 'refund-tx-1',
        transactionType: 'refund',
        refundOf: mockTransaction.id,
        amount: {
          ...mockTransaction.amount,
          satAmount: -400,
          displayAmount: '4.00',
        },
        invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
        memo: 'Refund',
      };
      const initialState = {
        transactionHistory: {
          transactions: [mockRefund, mockTransaction],
          lastTransaction: mockRefund,
          maxTransactions: 50,
        },
      };

      const {getByText, getByTestId, queryByText, queryByTestId} =
        renderWithProviders(<TransactionHistoryScreen />, initialState);

      fireEvent.press(getByText(/Refunds \(1\)/));
      expect(queryByTestId('history-paycode-note')).toBeNull();

      fireEvent.press(getByText('Clear History'));

      // Filter chips are gone (no transactions), so the screen must not be
      // stuck on the refund empty state with no way back to All.
      expect(queryByText('No refund transactions found')).toBeNull();
      expect(getByText('No transactions found')).toBeTruthy();
      expect(getByTestId('history-paycode-note')).toBeTruthy();
    });

    it('hides the note once a filter other than All is active', () => {
      const mockRefund: TransactionData = {
        ...mockTransaction,
        id: 'refund-tx-1',
        transactionType: 'refund',
        refundOf: mockTransaction.id,
        amount: {
          ...mockTransaction.amount,
          satAmount: -400,
          displayAmount: '4.00',
        },
        invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
        memo: 'Refund',
      };
      const initialState = {
        transactionHistory: {
          transactions: [mockRefund, mockTransaction],
          lastTransaction: mockRefund,
          maxTransactions: 50,
        },
      };

      const {getByText, queryByTestId} = renderWithProviders(
        <TransactionHistoryScreen />,
        initialState,
      );

      expect(queryByTestId('history-paycode-note')).toBeTruthy();

      fireEvent.press(getByText(/Refunds \(1\)/));
      expect(queryByTestId('history-paycode-note')).toBeNull();

      fireEvent.press(getByText(/All \(2\)/));
      expect(queryByTestId('history-paycode-note')).toBeTruthy();
    });
  });

  it('should render transaction list when transactions exist', () => {
    const initialState = {
      transactionHistory: {
        transactions: [mockTransaction],
        lastTransaction: mockTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText, getAllByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(getByText('Transaction History')).toBeTruthy();
    expect(getByText(/1 transaction •/)).toBeTruthy();
    expect(getByText(/1000 sats in sales/)).toBeTruthy();
    expect(getByText('$ 10.00')).toBeTruthy();
    expect(getByText('testmerchant')).toBeTruthy();
    expect(getAllByText(/Lightning/).length).toBeGreaterThan(0);
  });

  it('should deduct refunds from the sales total in the header (issue #64)', () => {
    const mockRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-1',
      transactionType: 'refund',
      refundOf: mockTransaction.id,
      amount: {
        ...mockTransaction.amount,
        satAmount: -400,
        displayAmount: '4.00',
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };
    const initialState = {
      transactionHistory: {
        transactions: [mockRefund, mockTransaction],
        lastTransaction: mockRefund,
        maxTransactions: 50,
      },
    };

    const {getByText, getAllByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    // 1000 sale - 400 refund = 600, NOT 1400
    expect(getByText(/600 sats in sales/)).toBeTruthy();
    expect(getAllByText(/Refund/).length).toBeGreaterThan(0);
  });

  it('should render a fiat-primary refund with a minus sign, not like a sale', () => {
    const mockRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-1',
      transactionType: 'refund',
      refundOf: mockTransaction.id,
      amount: {
        ...mockTransaction.amount,
        satAmount: -400,
        displayAmount: '4.00',
        isPrimaryAmountSats: false,
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };
    const initialState = {
      transactionHistory: {
        transactions: [mockRefund, mockTransaction],
        lastTransaction: mockRefund,
        maxTransactions: 50,
      },
    };

    const {getByText, queryByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(getByText('-$ 4.00')).toBeTruthy();
    expect(queryByText('$ 4.00')).toBeNull();
    // The sale keeps its unsigned rendering
    expect(getByText('$ 10.00')).toBeTruthy();
  });

  it('should offer a Refunds filter chip that shows only refund rows', () => {
    const mockRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-1',
      transactionType: 'refund',
      refundOf: mockTransaction.id,
      amount: {
        ...mockTransaction.amount,
        satAmount: -400,
        displayAmount: '4.00',
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };
    const initialState = {
      transactionHistory: {
        transactions: [mockRefund, mockTransaction],
        lastTransaction: mockRefund,
        maxTransactions: 50,
      },
    };

    const {getByText, queryByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    const refundChip = getByText(/Refunds \(1\)/);
    expect(refundChip).toBeTruthy();

    fireEvent.press(refundChip);

    // Refund row stays, sale row is filtered out
    expect(getByText('-$ 4.00')).toBeTruthy();
    expect(queryByText('$ 10.00')).toBeNull();
  });

  it('should not count a zero-amount reward in the With Rewards chip', () => {
    const zeroRewardTransaction: TransactionData = {
      ...mockTransaction,
      reward: {
        rewardAmount: 0,
        rewardRate: 0.02,
        wasMinimumApplied: false,
        wasMaximumApplied: false,
        isStandalone: false,
        timestamp: '2024-01-01T12:00:00Z',
      },
    };
    const initialState = {
      transactionHistory: {
        transactions: [zeroRewardTransaction],
        lastTransaction: zeroRewardTransaction,
        maxTransactions: 50,
      },
    };

    const {queryByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    // Statistics come from selectTransactionStatistics, which only counts
    // rewards with rewardAmount > 0 — the chip must agree with it.
    expect(queryByText(/With Rewards/)).toBeNull();
  });

  it('should display transaction with sats as primary amount', () => {
    const satsTransaction = {
      ...mockTransaction,
      amount: {
        ...mockTransaction.amount,
        isPrimaryAmountSats: true,
      },
    };

    const initialState = {
      transactionHistory: {
        transactions: [satsTransaction],
        lastTransaction: satsTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(getByText('1000 sats')).toBeTruthy();
  });

  it('should display memo when present', () => {
    const initialState = {
      transactionHistory: {
        transactions: [mockTransaction],
        lastTransaction: mockTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(getByText('Test payment')).toBeTruthy();
  });

  it('prints a sale from its Counterfoil receipt', async () => {
    const initialState = {
      transactionHistory: {
        transactions: [mockTransaction],
        lastTransaction: mockTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    fireEvent.press(getByText('$ 10.00'));
    fireEvent.press(getByText('Print receipt'));
    await waitFor(() => expect(mockPrintReceipt).toHaveBeenCalledTimes(1));
    const html = mockPrintReceipt.mock.calls[0][0].html;
    expect(html).toContain('$ 10.00 USD');
    expect(html).toContain('1,000 sats');
    expect(html).not.toContain(mockTransaction.invoice.paymentSecret);
  });

  it('should reprint a refund with signed amounts, never like a sale receipt', async () => {
    const mockRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-1',
      transactionType: 'refund',
      refundOf: mockTransaction.id,
      amount: {
        ...mockTransaction.amount,
        satAmount: -800,
        displayAmount: '8.00',
        isPrimaryAmountSats: false,
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };
    const initialState = {
      transactionHistory: {
        transactions: [mockRefund],
        lastTransaction: mockRefund,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    fireEvent.press(getByText('-$ 8.00'));
    fireEvent.press(getByText('Print receipt'));
    await waitFor(() => expect(mockPrintReceipt).toHaveBeenCalledTimes(1));
    const html = mockPrintReceipt.mock.calls[0][0].html;
    expect(html).toContain('Refund completed');
    expect(html).toContain('-8.00 USD');
    expect(html).toContain('-800 sats');
  });

  it('should reprint a positive-stored refund with signed amounts (issue #64)', async () => {
    // Legacy rows persisted before refund-sign normalization can still carry
    // a positive amount — the receipt must sign them anyway
    const legacyRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-legacy',
      transactionType: 'refund',
      refundOf: mockTransaction.id,
      amount: {
        ...mockTransaction.amount,
        satAmount: 800,
        displayAmount: '8.00',
        isPrimaryAmountSats: false,
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };
    const initialState = {
      transactionHistory: {
        transactions: [legacyRefund],
        lastTransaction: legacyRefund,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    fireEvent.press(getByText('-$ 8.00'));
    fireEvent.press(getByText('Print receipt'));
    await waitFor(() => expect(mockPrintReceipt).toHaveBeenCalledTimes(1));
    const html = mockPrintReceipt.mock.calls[0][0].html;
    expect(html).toContain('Refund completed');
    expect(html).toContain('-8.00 USD');
    expect(html).toContain('-800 sats');
  });

  it('should show clear history button when transactions exist', () => {
    const initialState = {
      transactionHistory: {
        transactions: [mockTransaction],
        lastTransaction: mockTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(getByText('Clear History')).toBeTruthy();
  });

  it('should not show clear history button when no transactions', () => {
    const {queryByText} = renderWithProviders(<TransactionHistoryScreen />);

    expect(queryByText('Clear History')).toBeNull();
  });

  it('should display formatted timestamp', () => {
    const initialState = {
      transactionHistory: {
        transactions: [mockTransaction],
        lastTransaction: mockTransaction,
        maxTransactions: 50,
      },
    };

    const {getByText} = renderWithProviders(
      <TransactionHistoryScreen />,
      initialState,
    );

    expect(
      getByText(moment(mockTransaction.timestamp).format('MMM DD, HH:mm')),
    ).toBeTruthy();
  });
});

it('offers swipe dismissal only on a never-funded request and rechecks after confirmation', async () => {
  const wallet = 'testing-wallet';
  const unpaid: chain.OnChainSale = {wallet, sats: 6500, memo: '', ref: 'unpaid-test', createdAt: 100, requestId: 'test',
    receipt: {id: 'test-receipt', address: 'test-address', sats: 6500, status: 'AWAITING_PAYMENT',
      recipientWalletId: wallet, network: 'MAINNET', receivedSats: 0, confirmedSats: 0}};
  const sales: chain.OnChainSale[] = [unpaid, {...unpaid, ref: 'revised-test', paymentRevision: 1},
    {...unpaid, ref: 'paid-test', receipt: {...unpaid.receipt!, receivedSats: 6500, confirmedSats: 6500, status: 'CONFIRMED'}},
    {...unpaid, ref: 'partial-test', receipt: {...unpaid.receipt!, receivedSats: 1, status: 'PENDING'}}];
  const ledger = jest.spyOn(saleLedgers, 'useSaleLedgers').mockReturnValue({
    chain: {sales, more: false, failed: false},
    reading: false, readingChain: false, more: jest.fn(), refresh: jest.fn(),
  });
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  const dismiss = jest.spyOn(chain, 'dismissUnpaidOnChainSale').mockResolvedValue(unpaid);
  try {
    const view = renderWithProviders(<TransactionHistoryScreen />, {
      user: {...userSlice(undefined, {type: 'init'}), username: 'tester', walletId: wallet},
    });
    const swipes = view.UNSAFE_getAllByType(Swipeable);
    expect(swipes).toHaveLength(1);
    const gesture = {close: jest.fn()};
    act(() => swipes[0].props.onSwipeableOpen('right', gesture));
    expect(gesture.close).toHaveBeenCalled();
    expect(alert).toHaveBeenCalledTimes(1);
    expect(dismiss).not.toHaveBeenCalled();
    act(() => alert.mock.calls[0][2]![0].onPress!());
    expect(dismiss).not.toHaveBeenCalled();
    act(() => swipes[0].props.onSwipeableOpen('right', gesture));
    await act(async () => {await alert.mock.calls[1][2]![1].onPress!();});
    expect(dismiss).toHaveBeenCalledTimes(1);
    expect(dismiss).toHaveBeenCalledWith(wallet, unpaid.ref);
  } finally {
    ledger.mockRestore(); alert.mockRestore(); dismiss.mockRestore();
  }
});
