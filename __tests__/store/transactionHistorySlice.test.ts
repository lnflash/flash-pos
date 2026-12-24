import {setUserData} from '../../src/store/slices/userSlice';
import {store} from '../../src/store';
import {
  addTransaction,
  updateTransactionStatus,
  clearTransactionHistory,
  removeTransaction,
  selectTransactionStatistics,
  selectAllTransactions,
  selectLastTransaction,
} from '../../src/store/slices/transactionHistorySlice';

describe('transactionHistorySlice', () => {
  beforeEach(() => {
    store.dispatch(setUserData({username: 'testmerchant', walletId: 'wallet-1'}));
    store.dispatch(clearTransactionHistory(store.getState().user));
  });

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

  it('isolates legacy and wallet-tagged receipts, totals, last receipt and clearing across logins', () => {
    const a = {username: 'TESTMERCHANT', walletId: 'wallet-1'};
    const b = {username: 'second', walletId: 'wallet-2'};
    const legacy = {...mockTransaction, id: 'legacy', merchant: {username: ' TestMerchant '}};
    const tagged = {...mockTransaction, id: 'tagged', merchant: b};
    const unassigned = {...mockTransaction, id: 'unassigned', merchant: {username: 'Unknown'}};
    for (const receipt of [legacy, tagged, unassigned]) {store.dispatch(addTransaction(receipt));}
    store.dispatch(setUserData({username: '', walletId: ''}));
    expect(selectAllTransactions(store.getState())).toEqual([]);
    expect(selectLastTransaction(store.getState())).toBeUndefined();
    store.dispatch(setUserData(b));
    expect(selectAllTransactions(store.getState())).toEqual([tagged]);
    expect(selectLastTransaction(store.getState())).toEqual(tagged);
    store.dispatch(setUserData(a));
    expect(selectTransactionStatistics(store.getState()).totalSales).toEqual(1000);
    store.dispatch(clearTransactionHistory(a));
    expect(selectAllTransactions(store.getState())).toEqual([]);
    store.dispatch(setUserData(b));
    expect(selectAllTransactions(store.getState())).toEqual([tagged]);
    store.dispatch(clearTransactionHistory(b));
    expect(store.getState().transactionHistory.transactions).toEqual([unassigned]);
    store.dispatch(removeTransaction(unassigned.id));
  });

  describe('addTransaction', () => {
    it('should add a transaction to the history', () => {
      store.dispatch(addTransaction(mockTransaction));

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(1);
      expect(state.transactionHistory.transactions[0]).toEqual(mockTransaction);
    });

    it('should set lastTransaction when status is completed', () => {
      store.dispatch(addTransaction(mockTransaction));

      const state = store.getState();
      expect(state.transactionHistory.lastTransaction).toEqual(mockTransaction);
    });

    it('should not set lastTransaction when status is not completed', () => {
      const pendingTransaction = {
        ...mockTransaction,
        status: 'pending' as const,
      };
      store.dispatch(addTransaction(pendingTransaction));

      const state = store.getState();
      expect(state.transactionHistory.lastTransaction).toBeUndefined();
    });

    it('should maintain transactions in chronological order (newest first)', () => {
      const transaction1 = {
        ...mockTransaction,
        id: 'tx-1',
        timestamp: '2024-01-01T12:00:00Z',
      };
      const transaction2 = {
        ...mockTransaction,
        id: 'tx-2',
        timestamp: '2024-01-01T13:00:00Z',
      };

      store.dispatch(addTransaction(transaction1));
      store.dispatch(addTransaction(transaction2));

      const state = store.getState();
      expect(state.transactionHistory.transactions[0].id).toBe('tx-2');
      expect(state.transactionHistory.transactions[1].id).toBe('tx-1');
    });

    it('should limit transactions to maxTransactions', () => {
      // Add 52 transactions (exceeding maxTransactions of 50)
      for (let i = 0; i < 52; i++) {
        const transaction = {...mockTransaction, id: `tx-${i}`};
        store.dispatch(addTransaction(transaction));
      }

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(50);
    });

    it('should drop a transaction that fails validation instead of recording it', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const invalidTransaction = {
        ...mockTransaction,
        merchant: {username: ''},
      };

      store.dispatch(addTransaction(invalidTransaction));

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(0);
      expect(state.transactionHistory.lastTransaction).toBeUndefined();
      expect(warnSpy).toHaveBeenCalled();
      warnSpy.mockRestore();
    });

    it('should drop a zero-amount refund', () => {
      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      store.dispatch(
        addTransaction({
          ...mockTransaction,
          id: 'refund-zero',
          transactionType: 'refund',
          amount: {...mockTransaction.amount, satAmount: 0},
          invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
        }),
      );

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(0);
      warnSpy.mockRestore();
    });

    it('should normalize a positive-stored refund to a negative amount (issue #64)', () => {
      store.dispatch(
        addTransaction({
          ...mockTransaction,
          id: 'refund-positive',
          transactionType: 'refund',
          refundOf: mockTransaction.id,
          amount: {...mockTransaction.amount, satAmount: 400},
          invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
        }),
      );

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(1);
      expect(state.transactionHistory.transactions[0].amount.satAmount).toBe(
        -400,
      );
    });

    it('should record the zero-amount rewards-only shape dispatched for NFC card taps', () => {
      // The Rewards screen records standalone NFC taps as rewards-only with
      // satAmount 0 — the validation gate must not drop this real flow.
      store.dispatch(
        addTransaction({
          ...mockTransaction,
          id: 'nfc-tap-1',
          transactionType: 'rewards-only',
          paymentMethod: 'lightning',
          amount: {...mockTransaction.amount, satAmount: 0},
          invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
          reward: {
            rewardAmount: 21,
            rewardRate: 0.02,
            wasMinimumApplied: false,
            wasMaximumApplied: false,
            isStandalone: true,
            timestamp: '2024-01-01T12:00:00Z',
          },
        }),
      );

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(1);
      expect(state.transactionHistory.transactions[0].id).toBe('nfc-tap-1');
    });
  });

  describe('updateTransactionStatus', () => {
    it('should update transaction status', () => {
      const pendingTransaction = {
        ...mockTransaction,
        status: 'pending' as const,
      };
      store.dispatch(addTransaction(pendingTransaction));
      store.dispatch(
        updateTransactionStatus({id: mockTransaction.id, status: 'completed'}),
      );

      const state = store.getState();
      expect(state.transactionHistory.transactions[0].status).toBe('completed');
    });

    it('should update lastTransaction when status becomes completed', () => {
      const pendingTransaction = {
        ...mockTransaction,
        status: 'pending' as const,
      };
      store.dispatch(addTransaction(pendingTransaction));
      store.dispatch(
        updateTransactionStatus({id: mockTransaction.id, status: 'completed'}),
      );

      const state = store.getState();
      expect(state.transactionHistory.lastTransaction?.id).toBe(
        mockTransaction.id,
      );
    });
  });

  describe('removeTransaction', () => {
    it('should remove transaction from history', () => {
      store.dispatch(addTransaction(mockTransaction));
      store.dispatch(removeTransaction(mockTransaction.id));

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(0);
    });

    it('should update lastTransaction if removed transaction was the last', () => {
      const transaction1 = {...mockTransaction, id: 'tx-1'};
      const transaction2 = {...mockTransaction, id: 'tx-2'};

      store.dispatch(addTransaction(transaction1));
      store.dispatch(addTransaction(transaction2));
      store.dispatch(removeTransaction('tx-2')); // Remove the last transaction

      const state = store.getState();
      expect(state.transactionHistory.lastTransaction?.id).toBe('tx-1');
    });
  });

  describe('clearTransactionHistory', () => {
    it('should clear all transactions', () => {
      store.dispatch(addTransaction(mockTransaction));
      store.dispatch(setUserData({username: 'testmerchant', walletId: 'wallet-1'}));
    store.dispatch(clearTransactionHistory(store.getState().user));

      const state = store.getState();
      expect(state.transactionHistory.transactions).toHaveLength(0);
      expect(state.transactionHistory.lastTransaction).toBeUndefined();
    });
  });

  describe('selectTransactionStatistics — sales total (issue #64)', () => {
    const mockRefund: TransactionData = {
      ...mockTransaction,
      id: 'refund-tx-1',
      transactionType: 'refund',
      refundOf: 'test-tx-1',
      amount: {
        ...mockTransaction.amount,
        satAmount: -400,
        displayAmount: '4.00',
      },
      invoice: {paymentHash: '', paymentRequest: '', paymentSecret: ''},
      memo: 'Refund',
    };

    it('sums sale amounts when there are only sales', () => {
      store.dispatch(addTransaction({...mockTransaction, id: 'sale-1'}));
      store.dispatch(addTransaction({...mockTransaction, id: 'sale-2'}));

      const stats = selectTransactionStatistics(store.getState());
      expect(stats.totalSales).toBe(2000);
      expect(stats.refundCount).toBe(0);
    });

    it('deducts a refund from the sales total instead of adding it', () => {
      store.dispatch(addTransaction({...mockTransaction, id: 'sale-1'}));
      store.dispatch(addTransaction(mockRefund));

      const stats = selectTransactionStatistics(store.getState());
      expect(stats.totalSales).toBe(600); // 1000 sale - 400 refund
      expect(stats.refundCount).toBe(1);
    });

    it('returns a negative total when history contains only a refund', () => {
      store.dispatch(addTransaction(mockRefund));

      const stats = selectTransactionStatistics(store.getState());
      expect(stats.totalSales).toBe(-400);
      expect(stats.refundCount).toBe(1);
      expect(stats.totalTransactions).toBe(1);
    });

    it('deducts a refund even if it was stored with a positive amount', () => {
      store.dispatch(addTransaction({...mockTransaction, id: 'sale-1'}));
      store.dispatch(
        addTransaction({
          ...mockRefund,
          amount: {...mockRefund.amount, satAmount: 400},
        }),
      );

      const stats = selectTransactionStatistics(store.getState());
      expect(stats.totalSales).toBe(600);
    });
  });
});
