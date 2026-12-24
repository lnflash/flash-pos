import React, {useEffect, useState} from 'react';
import {ActivityIndicator, AppState, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import type {StackScreenProps} from '@react-navigation/stack';
import {MIN_CHAIN_SATS, ONCHAIN_MINIMUM_MESSAGE} from '../constants/invoice';
import {allowPaymentFlight, trackPaymentFlight} from '../services/paymentFlight';
import {useDismissUnpaidRequest} from '../hooks/useDismissUnpaidRequest';
import QRCode from 'react-native-qrcode-svg';
import {Counterfoil} from '../components/canopy/Counterfoil';
import {onChainReceipt} from '../utils/counterfoil';
import {useAppSelector} from '../store/hooks';
import {CanopyBanner, canopy, ReceiptPaper, ReceiptLine} from '../components/canopy/Canopy';
import {PrimaryButton, SecondaryButton} from '../components/buttons';
import {
  bitcoinURI, canDismissOnChainSale, isSignetRegister, listOnChainSales, readOnChainSale, refreshOnChainSale, type OnChainSale,
} from '../services/onChainCheckout';

function statusLabel(sale: OnChainSale) {
  const receipt = sale.receipt;
  if (!receipt) {return 'Preparing payment';}
  if (receipt.status === 'CONFIRMED') {return 'Payment confirmed';}
  if (receipt.status === 'AWAITING_PAYMENT') {return 'Awaiting payment';}
  return receipt.receivedSats < sale.sats ? 'Partial payment' : '0 of 1 confirmations';
}
const sats = (amount: number) => amount.toLocaleString() + ' sats';

type CheckoutProps = StackScreenProps<RootStackType, 'OnChainCheckout'>;
export function OnChainCheckout({route, navigation}: CheckoutProps) {
  const account = useAppSelector(s => s.user.walletId);
  if (account !== route.params.wallet) {return <Text style={styles.notice}>Switch to the original merchant to open this checkout.</Text>;}
  return <Checkout key={account + route.params.ref} wallet={account} saleRef={route.params.ref}
    done={() => navigation.goBack()} />;
}

function Checkout({wallet, saleRef, done}: {wallet: string; saleRef: string; done(): void}) {
  const focused = useIsFocused();
  const merchant = useAppSelector(s => s.user.username);
  const [appState, setAppState] = useState(AppState.currentState);
  const [sale, setSale] = useState<OnChainSale>();
  const [error, setError] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackingMessage, setTrackingMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const dismissal = useDismissUnpaidRequest(wallet);
  const dismissing = dismissal.checking === saleRef;
  function confirmDismiss() {
    dismissal.confirm(saleRef, {
      onChecking: () => {setTracking(false); setTrackingMessage('');},
      onDismissed: done,
      onFailure: () => setAttempt(n => n + 1),
    });
  }
  const [fresh, setFresh] = useState(false);
  const [reviewedRevision, setReviewedRevision] = useState(0);
  const {width, height} = useWindowDimensions();
  useEffect(() => {
    const subscription = AppState.addEventListener('change', setAppState);
    return () => subscription.remove();
  }, []);
  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout>;
    setFresh(false);
    if (!focused || appState !== 'active') {return;}
    async function refresh() {
      let nextCheck = 10000;
      try {
        const updated = await refreshOnChainSale(wallet, saleRef);
        if (!active) {return;}
        setSale(updated);
        setFresh(true);
        setError('');
        if (updated.receipt?.status === 'CONFIRMED') {nextCheck = 30000;}
      } catch {
        if (!active) {return;}
        setFresh(false);
        setError('Could not check with Flash. This sale is saved. Reconnect to check its payment status.');
      }
      if (active) {timeout = setTimeout(refresh, nextCheck);}
    }
    readOnChainSale(wallet, saleRef).then(saved => {
      if (active) {setSale(saved);void refresh();}
    }).catch(() => {if (active) {setError('Could not open this saved checkout.');}});
    return () => {active = false;clearTimeout(timeout);};
  }, [wallet, saleRef, focused, appState, attempt]);
  useEffect(() => {
    if (tracking && fresh && focused && sale) {
      void trackPaymentFlight(sale).catch(() => setTrackingMessage('Could not update the lock screen.'));
    }
  }, [tracking, fresh, focused, sale]);
  async function startTracking() {
    if (!sale) {return;}
    try {
      if (!(await allowPaymentFlight())) {
        setTrackingMessage('Allow notifications in Settings to follow this payment.');
        return;
      }
      await trackPaymentFlight(sale);
      setTracking(true);
      setTrackingMessage('Following this payment on your lock screen.');
    } catch {
      setTrackingMessage('Lock screen updates are unavailable on this device.');
    }
  }
  const receipt = sale?.receipt;
  const paid = fresh && receipt?.status === 'CONFIRMED';
  const confirmedPartial = receipt && receipt.confirmedSats === receipt.receivedSats && receipt.receivedSats < receipt.sats;
  const amountDue = confirmedPartial ? receipt.sats - receipt.receivedSats : 0;
  const revision = sale?.paymentRevision ?? 0;
  const belowMinimum = amountDue > 0 && amountDue < MIN_CHAIN_SATS;
  const canShowQR = amountDue >= MIN_CHAIN_SATS && reviewedRevision >= revision;
  return <View style={styles.page}><ScrollView contentContainerStyle={styles.content}>
    {!!sale && !paid && <CanopyBanner label={isSignetRegister ? 'Bitcoin signet · test wallet' : 'Bitcoin on-chain'} value={sats(sale.sats)} detail={sale.memo || undefined} />}
    {!!error && <Text accessibilityRole="alert" style={styles.notice}>{error}</Text>}
    {paid && sale ? <Counterfoil receipt={onChainReceipt(sale, merchant)} /> : sale && receipt && fresh ?
      <ReceiptPaper paid={paid}>
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={styles.title}>{statusLabel(sale)}</Text>
        {revision > reviewedRevision && !paid && <Text accessibilityRole="alert" style={styles.detail}>
          The network revised a previous payment. Check the customer’s wallet before requesting any remaining amount.
        </Text>}
        {belowMinimum && <Text accessibilityRole="alert" style={styles.detail}>{ONCHAIN_MINIMUM_MESSAGE} {receipt.receivedSats > 0 ? 'The remaining amount is below the minimum for a payment QR.' : 'Choose another payment method for this sale.'}</Text>}
        {amountDue >= MIN_CHAIN_SATS && !canShowQR && <SecondaryButton btnText={'Show QR for ' + sats(amountDue)}
          onPress={() => setReviewedRevision(revision)} />}
        {canShowQR && <View style={styles.code} accessible accessibilityLabel={'Payment QR for ' + sats(amountDue)}>
          <QRCode value={bitcoinURI(receipt.address, amountDue)} size={Math.max(135, Math.min(300, width - 100, height * 0.36))} quietZone={14} />
        </View>}
        {canShowQR && <Text selectable style={styles.address}>{receipt.address}</Text>}
        {receipt.receivedSats > 0 && <ReceiptLine label="Detected" value={sats(receipt.receivedSats)} />}
        {receipt.receivedSats > 0 && <ReceiptLine label="Confirmed on-chain" value={sats(receipt.confirmedSats)} />}
        {amountDue > 0 && receipt.receivedSats > 0 && <ReceiptLine label="Still due" value={sats(amountDue)} />}
        {!paid && <Text style={styles.detail}>History tracks this sale through confirmation.</Text>}
        {receipt.status === 'CONFIRMED' && receipt.confirmedSats > sale.sats && <ReceiptLine label="Overpayment" value={sats(receipt.confirmedSats - sale.sats)} />}
      </ReceiptPaper> : !error && <ActivityIndicator accessibilityLabel="Checking payment with Flash" />}
    </ScrollView><View style={styles.footer}>
    {fresh && sale && receipt && !tracking && !paid && <SecondaryButton btnText="Follow on lock screen" onPress={() => {void startTracking();}} />}
    {!!dismissal.error && <Text accessibilityRole="alert" style={styles.detail}>{dismissal.error}</Text>}
    {!!trackingMessage && <Text accessibilityLiveRegion="polite" style={styles.detail}>{trackingMessage}</Text>}
    {fresh && sale && canDismissOnChainSale(sale) && <Pressable accessibilityRole="button"
      disabled={dismissing} onPress={confirmDismiss} style={styles.dismiss}><Text style={styles.detail}>
      {dismissing ? 'Checking payment…' : 'Dismiss unpaid request'}</Text></Pressable>}
    {!!error && <SecondaryButton btnText="Check again" onPress={() => setAttempt(n => n + 1)} />}
    <PrimaryButton btnText={paid ? 'Done' : 'Next sale'} onPress={done} />
  </View></View>;
}

type HistoryProps = StackScreenProps<RootStackType, 'OnChainHistory'>;
export function OnChainHistory({navigation}: HistoryProps) {
  const wallet = useAppSelector(s => s.user.walletId);
  const focused = useIsFocused();
  const [count, setCount] = useState(25);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{wallet: string; sales: OnChainSale[]; more: boolean}>();
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    if (focused) {
      setError(false);
      listOnChainSales(wallet, count).then(page => {if (active) {setResult({wallet, ...page});}})
        .catch(() => {if (active) {setError(true);}});
    }
    return () => {active = false;};
  }, [wallet, focused, count, retry]);
  return <ScrollView style={styles.page} contentContainerStyle={styles.content}>
    <Text style={styles.detail}>Open a sale to check its latest status with Flash.</Text>
    {error && <SecondaryButton btnText="Could not load sales · Retry" onPress={() => setRetry(n => n + 1)} />}
    {result?.wallet === wallet && <>
      {!result.sales.length && <Text style={styles.detail}>No on-chain sales on this device yet.</Text>}
      {result.sales.map(s => <Pressable accessibilityRole="button" key={s.ref} style={styles.row}
        onPress={() => navigation.navigate('OnChainCheckout', {wallet, ref: s.ref})}>
        <Text style={styles.title}>{sats(s.sats)}</Text>
        <Text style={styles.detail}>Last seen · {statusLabel(s)}{ '\n' }{new Date(s.createdAt).toLocaleString()}</Text>
        {!!s.memo && <Text numberOfLines={1} style={styles.detail}>{s.memo}</Text>}
      </Pressable>)}
      {result.more && <SecondaryButton btnText="Show earlier sales" onPress={() => setCount(n => n + 25)} />}
    </>}
  </ScrollView>;
}

const styles = StyleSheet.create({
  page: {flex: 1, backgroundColor: canopy.page},
  content: {padding: 18, paddingBottom: 36, gap: 16},
  dismiss: {minHeight: 44, justifyContent: 'center', alignItems: 'center'},
  footer: {paddingHorizontal: 18, paddingVertical: 8, gap: 5},
  row: {padding: 14, backgroundColor: canopy.paper, borderColor: canopy.line, borderWidth: 1, borderRadius: 12, gap: 4},
  title: {fontFamily: 'Outfit-SemiBold', fontSize: 21, color: canopy.ink},
  detail: {fontFamily: 'Outfit-Regular', fontSize: 16, color: canopy.muted},
  notice: {fontFamily: 'Outfit-Regular', fontSize: 16, padding: 12, color: '#834516'},
  code: {alignSelf: 'center', backgroundColor: '#fff'},
  address: {fontFamily: 'Outfit-Regular', color: canopy.ink, textAlign: 'center'},
});
