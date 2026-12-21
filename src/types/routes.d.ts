type RootStackType = {
  Welcome: undefined;
  Auth: undefined;
  Home: {screen: 'Support'} | undefined;
  Keypad: undefined;
  OnChainCheckout: {wallet: string; ref: string};
  OnChainHistory: undefined;
  Rewards: RewardsScreenParams | undefined;
  Paycode: undefined;
  Profile: undefined;
  Invoice: undefined;
  // handoff: arrived from the card charge's flood (no animation, badge in
  // place). amountText: the DEV preview's hand-off proof only — it records
  // no transaction, so it names the amount itself.
  Success?: {
    title?: string;
    handoff?: boolean;
    amountText?: string;
    transactionId?: string;
    destination?: 'flash';
    /** DEV preview's hand-off proof: no NFC, store or printing on Success. */
    preview?: boolean;
  };
  RewardsSuccess: RewardsSuccessParams;
  FlashcardBalance: undefined;
  TransactionHistory: undefined | {filter: import('../utils/historyFeed').HistoryFilter};
  RewardsSettings: undefined;
  RegisteredRewardCards: undefined;
  EventSettings: undefined;
  SupportChat: undefined;
  // Dev-only route — the screen is registered under `__DEV__` in
  // src/routes/index.tsx, so navigating here in a release build typechecks but
  // fails at runtime with an unhandled NAVIGATE action. Guard every call site
  // with `__DEV__`; the Profile screen's dev row is the intended entry point.
  // preRead carries the card read the payment router already performed in its
  // own NFC session, so the screen skips its first tap.
  CashuCardCharge?: {
    preRead?: {
      plan: {
        slots: number[];
        burnedSat: number;
        changeSat: number;
        /** ENG-701: how the card makes the change, largest first. */
        changePieces?: number[];
      };
      unspent: unknown[];
      /** Protocol 2.0: the planned pieces whole (CardProofSlot[]). */
      pieces?: unknown[];
      cardPubkey: string;
      pinRequired: boolean;
      /** Change from an earlier charge the card is still owed (OwedChangeEntry[]). */
      owedChange: unknown[];
      /** Protocol 2.0: the card has a PIN (the bill may still be under its no-PIN allowance). */
      pinSet?: boolean;
      /** Protocol 2.0: the card's refund key, for a dated piece's secret. */
      refundKey?: string | null;
      /** Protocol 2.0: a planned piece could not be checked offline. */
      requiresOnline?: boolean;
    };
  };
  // A Flashcard v2 tapped on the keypad (hooks/useKeypadCardReader.ts): the
  // read-only summary the card reported in that session. owedChangeSat:
  // change from an earlier charge still waiting for this card (a PIN card —
  // the keypad has no pad, so it is written on the next charge).
  // changeAddedSat: the hook wrote that change in the same session.
  // ENG-853: cardMint/cardUnit are the card's GET_CARD record (absent when
  // that read failed: no top-up then), waitingTopUps the top-ups this phone
  // holds for the card.
  CashuCardBalance: {
    summary: import('../services/cashuCard').CardSummary;
    owedChangeSat?: number;
    changeAddedSat?: number;
    cardMint?: string;
    cardUnit?: number;
    waitingTopUps?: import('../services/cashuTopUp').WaitingTopUp[];
  };
  // ENG-853: top up the card the balance read, at its own mint. `resume`
  // opens a top-up this phone already holds (its quote id).
  CashuCardTopUp: {
    summary: import('../services/cashuCard').CardSummary;
    cardMint: string;
    cardUnit?: number;
    resume?: string;
  };
  CashuCardDebug: undefined;
  CashuCardSpend: undefined;
  // ENG-701: offline card refusals (CHANGE_NEEDS_MINT, ONLINE_ONLY), from
  // the production Settings row.
  RefusalLog: undefined;
  // Dev-only route — registered under `__DEV__` in src/routes/index.tsx and
  // reached only from the `__DEV__` Settings row; guard every call site with
  // `__DEV__`, since a release build has no such screen.
  ChargeAnimationPreview: undefined;
};

// Rewards screen parameters - all optional for backward compatibility
type RewardsScreenParams = {
  purchaseAmount?: number; // Amount in sats for purchase-based rewards
  purchaseCurrency?: string; // Currency symbol (e.g., "USD", "JMD")
  transactionId?: string; // Optional transaction linking
  purchaseDisplayAmount?: string; // Formatted amount for display (e.g., "$10.00")
  // External Payment Rewards support
  isExternalPayment?: boolean; // Whether this is an external payment (cash/card) vs Lightning
  paymentMethod?: PaymentMethod; // How the customer paid (cash, card, check, etc.)
};

// Enhanced RewardsSuccess screen parameters
type RewardsSuccessParams = {
  rewardSatAmount: number; // Required: amount of reward earned
  balance?: string; // Optional: updated total balance
  purchaseAmount?: number; // Optional: original purchase amount in sats
  purchaseCurrency?: string; // Optional: purchase currency
  purchaseDisplayAmount?: string; // Optional: formatted purchase amount
  rewardRate?: number; // Optional: percentage earned (e.g., 0.02 for 2%)
  calculationType?: 'purchase-based' | 'standalone'; // How the reward was calculated
  // External Payment Rewards support
  isExternalPayment?: boolean; // Whether this was an external payment reward
  paymentMethod?: PaymentMethod; // Payment method used
};
