import {createSlice, PayloadAction, createSelector} from '@reduxjs/toolkit';

import {
  calculateSalesTotal,
  validateTransactionData,
} from '../../utils/transactionHelpers';

type Merchant = TransactionData['merchant'];
type HistoryRoot = {transactionHistory: TransactionHistoryState; user: Merchant};

function ownsReceipt(row: TransactionData, merchant: Merchant): boolean {
  const current = merchant.username?.trim().toLowerCase();
  if (!current || current === 'unknown') {return false;}
  if (row.merchant?.walletId) {return row.merchant.walletId === merchant.walletId;}
  return row.merchant?.username?.trim().toLowerCase() === current;
}

const initialState: TransactionHistoryState = {
  transactions: [],
  lastTransaction: undefined,
  maxTransactions: 50, // Keep last 50 transactions
};

export const transactionHistorySlice = createSlice({
  name: 'transactionHistory',
  initialState,
  reducers: {
    addTransaction: (state, action: PayloadAction<TransactionData>) => {
      let newTransaction = action.payload;

      // Refunds must deduct from sales: normalize the sign at the store
      // boundary so a positive-stored refund can never inflate the sales
      // total (issue #64).
      if (newTransaction.transactionType === 'refund') {
        newTransaction = {
          ...newTransaction,
          amount: {
            ...newTransaction.amount,
            satAmount: -Math.abs(newTransaction.amount.satAmount),
          },
        };
      }

      // Reject payloads that fail validation (e.g. zero-amount refunds,
      // missing merchant) instead of silently recording bad data.
      const validation = validateTransactionData(newTransaction);
      if (!validation.isValid) {
        console.warn(
          '[transactionHistory] Dropped invalid transaction:',
          validation.errors.join('; '),
        );
        return;
      }

      // Add to beginning of array (most recent first)
      state.transactions.unshift(newTransaction);

      // Keep only maxTransactions
      if (state.transactions.length > state.maxTransactions) {
        let ownedCount = 0;
        state.transactions = state.transactions.filter(row =>
          !ownsReceipt(row, newTransaction.merchant) || ++ownedCount <= state.maxTransactions,
        );
      }

      // Update last transaction if it's completed
      if (newTransaction.status === 'completed') {
        state.lastTransaction = newTransaction;
      }
    },

    updateTransactionStatus: (
      state,
      action: PayloadAction<{id: string; status: TransactionData['status']}>,
    ) => {
      const {id, status} = action.payload;
      const transaction = state.transactions.find(t => t.id === id);

      if (transaction) {
        transaction.status = status;

        // Update last transaction if this becomes completed
        if (status === 'completed') {
          state.lastTransaction = transaction;
        }
      }
    },

    clearTransactionHistory: (state, action: PayloadAction<Merchant>) => {
      state.transactions = state.transactions.filter(row => !ownsReceipt(row, action.payload));
      if (state.lastTransaction && ownsReceipt(state.lastTransaction, action.payload)) {
        state.lastTransaction = undefined;
      }
    },

    removeTransaction: (state, action: PayloadAction<string>) => {
      const id = action.payload;
      state.transactions = state.transactions.filter(t => t.id !== id);

      // Update lastTransaction if we removed it
      if (state.lastTransaction?.id === id) {
        state.lastTransaction = state.transactions.find(
          t => t.status === 'completed',
        );
      }
    },
  },
});

export const {
  addTransaction,
  updateTransactionStatus,
  clearTransactionHistory,
  removeTransaction,
} = transactionHistorySlice.actions;

export default transactionHistorySlice.reducer;

// Selectors for External Payment Rewards analytics
export const selectAllTransactions = createSelector(
  [(state: HistoryRoot) => state.transactionHistory.transactions, (state: HistoryRoot) => state.user],
  (transactions, merchant) => transactions.filter(row => ownsReceipt(row, merchant)),
);
export const selectLastTransaction = (state: HistoryRoot) => {
  const last = state.transactionHistory.lastTransaction;
  return last && ownsReceipt(last, state.user) ? last : selectAllTransactions(state).find(row => row.status === 'completed');
};

// Transaction type filtering selectors
export const selectLightningTransactions = createSelector(
  [selectAllTransactions],
  transactions =>
    transactions.filter(
      (t: TransactionData) => t.transactionType === 'lightning',
    ),
);

export const selectExternalPaymentTransactions = createSelector(
  [selectAllTransactions],
  transactions =>
    transactions.filter(
      (t: TransactionData) => t.transactionType === 'rewards-only',
    ),
);

export const selectStandaloneTransactions = createSelector(
  [selectAllTransactions],
  transactions =>
    transactions.filter(
      (t: TransactionData) => t.transactionType === 'standalone',
    ),
);

export const selectTransactionsWithRewards = createSelector(
  [selectAllTransactions],
  transactions =>
    transactions.filter(
      (t: TransactionData) => t.reward && t.reward.rewardAmount > 0,
    ),
);

// Statistics selectors for analytics
export const selectTransactionStatistics = createSelector(
  [selectAllTransactions],
  transactions => {
    const totalTransactions = transactions.length;
    const lightningCount = transactions.filter(
      (t: TransactionData) => t.transactionType === 'lightning',
    ).length;
    const externalCount = transactions.filter(
      (t: TransactionData) => t.transactionType === 'rewards-only',
    ).length;
    const standaloneCount = transactions.filter(
      (t: TransactionData) => t.transactionType === 'standalone',
    ).length;
    const refundCount = transactions.filter(
      (t: TransactionData) => t.transactionType === 'refund',
    ).length;
    const withRewardsCount = transactions.filter(
      (t: TransactionData) => t.reward && t.reward.rewardAmount > 0,
    ).length;
    const totalRewardsDistributed = transactions.reduce(
      (sum: number, t: TransactionData) => sum + (t.reward?.rewardAmount || 0),
      0,
    );
    // Net sales: sale amounts add, refund amounts deduct (issue #64)
    const totalSales = calculateSalesTotal(transactions);

    return {
      totalTransactions,
      lightningCount,
      externalCount,
      standaloneCount,
      refundCount,
      withRewardsCount,
      totalRewardsDistributed,
      totalSales,
      transactionTypes: {
        lightning: lightningCount,
        external: externalCount,
        standalone: standaloneCount,
        refund: refundCount,
      },
    };
  },
);
