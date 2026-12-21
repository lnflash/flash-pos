import React, {useCallback, useEffect, useRef, useState} from 'react';
import {Platform, Share, ScrollView, Text} from 'react-native';
import {canopy} from '../components/canopy/Canopy';
import styled from 'styled-components/native';
import Clipboard from '@react-native-clipboard/clipboard';
import {StackScreenProps} from '@react-navigation/stack';
import {useFocusEffect} from '@react-navigation/native';
import {URL} from 'react-native-url-polyfill';
import axios from 'axios';

// components
import {
  Amount,
  ExpireTime,
  InvoiceQRCode,
  NfcButton,
  PrimaryButton,
  TextButton,
} from '../components';
import {ActivityIndicator} from '../contexts/ActivityIndicator';

// hooks
import {useCardPaymentRouter} from '../hooks/useCardPaymentRouter';
import {useFlashcard} from '../hooks';
import {useCardSessionRelease} from '../hooks/useCardSessionRelease';
import {cancelCardSession} from '../services/cashuCardNfc';
import CardTapSheet from '../components/cashu/CardTapSheet';
import {useAppDispatch, useAppSelector} from '../store/hooks';

// utils
import {toastShow} from '../utils/toast';
import {useLazyQuery, useSubscription} from '@apollo/client';
import {calculateReward} from '../utils/rewardCalculations';
import {sanitizeMerchantRewardId} from '../utils/validation';
import {isRewardsEnabled} from '../utils/featureFlags';

// gql
import {LnInvoicePaymentStatusQuery} from '../graphql/queries';
import {LnInvoicePaymentStatus} from '../graphql/subscriptions';

// store
import {resetInvoice} from '../store/slices/invoiceSlice';
import {addTransaction} from '../store/slices/transactionHistorySlice';
import {
  selectIsRewardEnabled,
  selectRewardConfig,
  selectMerchantRewardId,
} from '../store/slices/rewardSlice';

// env
import {BTC_PAY_SERVER} from '@env';

type Props = StackScreenProps<RootStackType, 'Invoice'>;

const invoiceUnavailableMessage =
  'Please try again. Either the invoice has expired or it has not been paid.';

// After the Flashcard withdraw callback answers OK, the paid state is polled
// from the status query so it shows even when the payment-status websocket
// is down (ENG-627). About once a second, for about 20 s.
const PAID_POLL_INTERVAL_MS = 1000;
const PAID_POLL_MAX_ATTEMPTS = 20;

const Invoice: React.FC<Props> = ({navigation}) => {
  const dispatch = useAppDispatch();
  const {paymentRequest, paymentHash, paymentSecret} = useAppSelector(
    state => state.invoice,
  );
  const {satAmount, displayAmount, currency, isPrimaryAmountSats, memo} =
    useAppSelector(state => state.amount);
  const {username, walletId} = useAppSelector(state => state.user);
  const persistedRewardEnabled = useAppSelector(selectIsRewardEnabled);
  const isRewardEnabled = isRewardsEnabled() && persistedRewardEnabled;
  const rewardConfig = useAppSelector(selectRewardConfig);
  const merchantRewardId = useAppSelector(selectMerchantRewardId);

  const [paymentLoading, setPaymentLoading] = useState(false);
  const [errMessage, setErrMessage] = useState('');
  const completedPaymentHashRef = useRef<string | null>(null);
  // The k1 of the one Flashcard withdraw callback this screen has sent. A
  // BoltCard k1 is single-use: BTCPay charges the card on the first request
  // and answers "Replayed or expired query" to any repeat (ENG-627).
  const consumedK1Ref = useRef<string>();
  // The card BTCPay has just charged, snapshotted at OK so the Flashcard
  // context can be reset at once (a consumed k1 left on the context would be
  // sent again by the next Invoice screen, ENG-627) while the reward still
  // reaches the card whichever path confirms the payment first.
  const paidCardRef = useRef<{lnurl?: string; tagId?: string}>();
  const paidPollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unmountedRef = useRef(false);
  // Set once the status query reports EXPIRED; the paid poll stops there
  // instead of spending its remaining attempts on an invoice that cannot
  // become PAID.
  const invoiceExpiredRef = useRef(false);

  const {k1, callback, lnurl, tag, loading, resetFlashcard, getAllStoredCards} =
    useFlashcard();
  const {routeCardPayment, isScanning} = useCardPaymentRouter();

  // A router session left armed when the merchant leaves this screen swallows
  // every later BoltCard tap app-wide — end it as the stack lets the screen
  // go, before the keypad underneath re-arms (ENG-704).
  useCardSessionRelease({navigation});

  useEffect(() => {
    // Reset on every mount, not only the first: StrictMode and Fast Refresh
    // run this cleanup and then the effect again on the same instance, and
    // a poll started after that must not think the screen is gone.
    unmountedRef.current = false;
    return () => {
      unmountedRef.current = true;
      if (paidPollTimerRef.current) {
        clearTimeout(paidPollTimerRef.current);
        paidPollTimerRef.current = null;
      }
    };
  }, []);

  const {data, error} = useSubscription(LnInvoicePaymentStatus, {
    variables: {
      input: {paymentRequest},
    },
    skip: !paymentRequest,
  });
  const [confirmInvoicePaymentStatus] = useLazyQuery(
    LnInvoicePaymentStatusQuery,
    {
      fetchPolicy: 'network-only',
    },
  );

  const getCardLnurlFromStorage = useCallback(
    async (tagId?: string): Promise<string | null> => {
      try {
        if (!tagId) {
          return null;
        }
        const allCards = await getAllStoredCards();
        const cardInfo = allCards.find(card => card.tagId === tagId);

        if (cardInfo && cardInfo.lnurl) {
          return cardInfo.lnurl;
        } else {
          return null;
        }
      } catch (err) {
        return null;
      }
    },
    [getAllStoredCards],
  );

  const sendRewardsToCard = useCallback(
    async (cardLnurl: string, rewardAmount: number) => {
      if (!isRewardsEnabled()) {
        return false;
      }

      try {
        // Validate merchant reward ID
        if (!merchantRewardId || merchantRewardId.trim() === '') {
          throw new Error(
            'Merchant Reward ID not configured. Please set it in Rewards Settings.',
          );
        }

        const sanitizedMerchantRewardId =
          sanitizeMerchantRewardId(merchantRewardId);

        if (!sanitizedMerchantRewardId) {
          throw new Error(
            'Merchant Reward ID is invalid. Please update it in Rewards Settings.',
          );
        }

        // Use the BTCPay Server API to send rewards to the card
        await axios.post(
          `${BTC_PAY_SERVER}/api/v1/pull-payments/${sanitizedMerchantRewardId}/payouts`,
          {
            amount: rewardAmount,
            destination: cardLnurl,
            payoutMethodId: 'BTC-LN',
          },
        );

        toastShow({
          message: `${rewardAmount} sats sent to your NFC card!`,
          type: 'success',
        });

        return true;
      } catch (err: any) {
        toastShow({
          message:
            'Rewards calculated but could not be sent to card. Please contact support.',
          type: 'error',
        });
        return false;
      }
    },
    [merchantRewardId],
  );

  const handleSuccessfulPayment = useCallback(async () => {
    const paymentIdentifier = paymentHash || paymentRequest;
    if (completedPaymentHashRef.current === paymentIdentifier) {
      return;
    }
    completedPaymentHashRef.current = paymentIdentifier;

    // The card is on the context until the withdraw callback answers OK, and
    // in paidCardRef after that; this sale is the one use of either.
    const paidCard = paidCardRef.current;
    paidCardRef.current = undefined;

    // Calculate reward information if rewards are enabled
    let rewardInfo;
    let rewardSentToCard = false;

    if (isRewardEnabled && satAmount) {
      const calculatedReward = calculateReward(Number(satAmount), rewardConfig);

      // Try to get LNURL from context state, fallback to storage lookup
      // The snapshot is the card BTCPay debited; the live context may already
      // hold a different card tapped while the paid confirmation was pending.
      let cardLnurl = paidCard?.lnurl ?? lnurl;
      if (!cardLnurl) {
        const storageLnurl = await getCardLnurlFromStorage(
          paidCard?.tagId ?? tag?.id,
        );
        if (storageLnurl) {
          cardLnurl = storageLnurl;
        }
      }

      // If we have an NFC card LNURL, send rewards to the card
      if (cardLnurl && calculatedReward.rewardAmount > 0) {
        rewardSentToCard = await sendRewardsToCard(
          cardLnurl,
          calculatedReward.rewardAmount,
        );
      } else {
      }

      rewardInfo = {
        rewardAmount: calculatedReward.rewardAmount,
        rewardRate: rewardConfig.rewardRate,
        wasMinimumApplied: calculatedReward.appliedMinimum || false,
        wasMaximumApplied: calculatedReward.appliedMaximum || false,
        isStandalone: false, // This is a purchase-based reward
        timestamp: new Date().toISOString(),
        sentToCard: rewardSentToCard,
        cardLnurl: cardLnurl || undefined,
      };
    }

    // Create and store transaction data
    const transactionData: TransactionData = {
      id: paymentHash || `tx_${Date.now()}`,
      timestamp: new Date().toISOString(),
      transactionType: 'lightning', // Lightning payment transaction
      paymentMethod: tag ? 'lightning' : 'lightning', // Keep consistent for now
      amount: {
        satAmount: Number(satAmount) || 0,
        displayAmount: displayAmount || '0',
        currency,
        isPrimaryAmountSats: isPrimaryAmountSats || false,
      },
      merchant: {
        walletId, username: username || 'Unknown',
      },
      invoice: {
        paymentHash: paymentHash || '',
        paymentRequest: paymentRequest || '',
        paymentSecret: paymentSecret || '',
      },
      memo,
      status: 'completed',
      reward: rewardInfo,
    };

    dispatch(addTransaction(transactionData));
    dispatch(resetInvoice());

    // Clean up NFC state after payment
    if (tag) {
      resetFlashcard();
    }

    // Navigate to Success screen
    if (satAmount) {
      navigation.replace('Success', {destination: 'flash', transactionId: transactionData.id});
    }
  }, [
    dispatch,
    paymentHash,
    satAmount,
    displayAmount,
    currency,
    isPrimaryAmountSats,
    username, walletId,
    paymentRequest,
    paymentSecret,
    memo,
    isRewardEnabled,
    rewardConfig,
    navigation,
    lnurl,
    sendRewardsToCard,
    tag,
    resetFlashcard,
    getCardLnurlFromStorage,
  ]);

  const confirmInvoiceIsPaid = useCallback(async () => {
    if (!paymentRequest) {
      return false;
    }

    let statusPayload;
    try {
      const result = await confirmInvoicePaymentStatus({
        variables: {
          input: {paymentRequest},
        },
      });
      statusPayload = result.data?.lnInvoicePaymentStatus;
    } catch {
      return false;
    }

    if (statusPayload?.status === 'PAID') {
      return true;
    }

    if (statusPayload?.status === 'EXPIRED') {
      invoiceExpiredRef.current = true;
      setErrMessage(invoiceUnavailableMessage);
    }

    return false;
  }, [confirmInvoicePaymentStatus, paymentRequest]);

  useEffect(() => {
    let isCurrent = true;

    const handlePaymentStatus = async () => {
      if (data) {
        const {status} = data.lnInvoicePaymentStatus;
        if (status === 'PAID') {
          setPaymentLoading(true);
          const confirmedPaid = await confirmInvoiceIsPaid();
          if (!isCurrent) {
            return;
          }
          setPaymentLoading(false);
          if (confirmedPaid) {
            handleSuccessfulPayment();
          }
        } else if (status === 'EXPIRED') {
          setPaymentLoading(false);
          setErrMessage(invoiceUnavailableMessage);
        } else if (status === 'PENDING') {
          setPaymentLoading(false);
          setErrMessage('');
        } else {
          setPaymentLoading(false);
        }
      } else if (error) {
        setPaymentLoading(false);
      }
    };

    handlePaymentStatus();

    return () => {
      isCurrent = false;
    };
  }, [data, error, confirmInvoiceIsPaid, handleSuccessfulPayment]);

  // The poll outlives any one render, so it reads the latest confirm and
  // success handlers through a ref rather than closing over one version.
  const paymentHandlersRef = useRef({
    confirmInvoiceIsPaid,
    handleSuccessfulPayment,
  });
  useEffect(() => {
    paymentHandlersRef.current = {
      confirmInvoiceIsPaid,
      handleSuccessfulPayment,
    };
  }, [confirmInvoiceIsPaid, handleSuccessfulPayment]);

  // Success without the LnInvoicePaymentStatus subscription: once the
  // withdraw callback has accepted the invoice, ask the status query until it
  // says PAID. handleSuccessfulPayment is idempotent, so the subscription
  // path may still land first (or later) without a second transaction.
  const pollUntilPaid = useCallback(() => {
    if (paidPollTimerRef.current) {
      clearTimeout(paidPollTimerRef.current);
      paidPollTimerRef.current = null;
    }

    let attempts = 0;
    const tick = async () => {
      paidPollTimerRef.current = null;
      if (unmountedRef.current || completedPaymentHashRef.current) {
        return;
      }

      attempts += 1;
      const paid = await paymentHandlersRef.current.confirmInvoiceIsPaid();
      if (unmountedRef.current || completedPaymentHashRef.current) {
        return;
      }

      if (paid) {
        setPaymentLoading(false);
        paymentHandlersRef.current.handleSuccessfulPayment();
        return;
      }

      if (invoiceExpiredRef.current) {
        // confirmInvoiceIsPaid has already put the expired message on the
        // QR screen; nothing further can turn this invoice PAID.
        setPaymentLoading(false);
        return;
      }

      if (attempts >= PAID_POLL_MAX_ATTEMPTS) {
        // The card has been debited (BTCPay answered OK), so say so before
        // the QR screen comes back; a silent return reads as "not paid"
        // and invites a second tap. The subscription keeps listening.
        toastShow({
          message: 'Card charged. Waiting for payment confirmation.',
          type: 'info',
        });
        setPaymentLoading(false);
        return;
      }

      paidPollTimerRef.current = setTimeout(tick, PAID_POLL_INTERVAL_MS);
    };

    tick();
  }, []);

  const payUsingFlashcard = useCallback(async () => {
    if (!k1 || !callback) {
      return;
    }
    // One callback per k1, decided before any network: the focus effect
    // below re-runs whenever this function's identity changes, which can
    // happen while the first request is still in flight.
    if (consumedK1Ref.current === k1) {
      return;
    }
    consumedK1Ref.current = k1;

    try {
      setPaymentLoading(true);
      const urlObject = new URL(callback);
      urlObject.searchParams.set('k1', k1);
      urlObject.searchParams.set('pr', paymentRequest);
      const url = urlObject.toString();

      const result = await fetch(url);
      const lnurlResponse = await result.json();
      // LNURL response processed

      if (lnurlResponse.status === 'ERROR') {
        resetFlashcard();
        setPaymentLoading(false);
        toastShow({message: lnurlResponse.reason, type: 'error'});
      } else if (lnurlResponse.status === 'OK') {
        // BTCPay has charged the card and the k1 is spent. Keep what the
        // reward needs, then clear the context right away: consumedK1Ref is
        // per screen instance, so a k1 left here would be replayed by the
        // next Invoice screen if this one never reaches
        // handleSuccessfulPayment (poll gave up, invoice expired, Back).
        paidCardRef.current = {lnurl, tagId: tag?.id};
        resetFlashcard();
        pollUntilPaid();
      }
    } catch (err) {
      resetFlashcard();
      setPaymentLoading(false);
      toastShow({message: 'Payment failed. Please try again.', type: 'error'});
    }
  }, [
    k1,
    callback,
    paymentRequest,
    lnurl,
    tag?.id,
    resetFlashcard,
    pollUntilPaid,
  ]);

  useFocusEffect(
    useCallback(() => {
      if (loading || !k1 || !callback || !paymentRequest) {
        return;
      }
      payUsingFlashcard();
    }, [loading, k1, callback, paymentRequest, payUsingFlashcard]),
  );

  const onCopy = () => {
    if (!errMessage) {
      Clipboard.setString(paymentRequest);
      toastShow({message: 'Copied!'});
    }
  };

  const onShare = async () => {
    if (!errMessage) {
      try {
        await Share.share({message: paymentRequest});
      } catch (err) {}
    }
  };

  if (paymentLoading) {
    return <ActivityIndicator />;
  }

  return (
    <Wrapper>
      <ScrollView contentContainerStyle={{paddingVertical: 10}} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={{color: canopy.ink, fontFamily: 'Outfit-SemiBold', fontSize: 17}}>Lightning</Text>
        {Platform.OS === 'ios' && <NfcButton />}
        <Amount
          hideTransactionHistory={!!paymentRequest}
          hideCurrency
          hideToggle
          hideSecondary
        />
        <ExpireTime setErrMessage={setErrMessage} />
        <InvoiceQRCode errMessage={errMessage} />
        {!errMessage && (
          <RowWrapper>
            <TextButton icon="clone" title="Copy" onPress={onCopy} />
            <TextButton
              icon="arrow-up-from-bracket"
              title="Share"
              onPress={onShare}
            />
          </RowWrapper>
        )}
        <TextButton icon="credit-card" title="Pay by Flashcard" onPress={() => routeCardPayment()} />
      </ScrollView>
      <PrimaryButton btnText="Back" onPress={() => navigation.goBack()} />
      <CardTapSheet
        visible={isScanning}
        amountSat={Number(satAmount) || 0}
        onCancel={() => cancelCardSession()}
      />
    </Wrapper>
  );
};

export default Invoice;

const Wrapper = styled.View`
  flex: 1;
  background-color: ${canopy.page};
  padding-bottom: 20px;
  padding-horizontal: 20px;
`;

const RowWrapper = styled.View`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  margin-top: 10px;
  margin-horizontal: 10px;
`;
