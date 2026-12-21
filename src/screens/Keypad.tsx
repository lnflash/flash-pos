import React, {useCallback, useEffect} from 'react';
import styled from 'styled-components/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {useFocusEffect} from '@react-navigation/native';
import {Dimensions, Platform} from 'react-native';
import {MIN_CHAIN_SATS, ONCHAIN_MINIMUM_MESSAGE} from '../constants/invoice';
import {beginOnChainSale, isSignetRegister, onChainSupported} from '../services/onChainCheckout';
import {Storefront} from '../components/canopy/Storefront';
import PaymentMethods from '../components/keypad/PaymentMethods';

// components
import {
  Amount,
  Note,
  NumPad,
  SecondaryButton,
  TextButton,
} from '../components';

// hooks
import {useAppDispatch, useAppSelector} from '../store/hooks';
import {
  useActivityIndicator,
  useKeypadCardReader,
  useSatPrice,
  useRealtimePrice,
} from '../hooks';
import {useNavigation} from '@react-navigation/native';
import {useMutation} from '@apollo/client';

// gql
import {LnUsdInvoiceCreateOnBehalfOfRecipient} from '../graphql/mutations';
import {NO_RETRY_CONTEXT} from '../graphql/retryPolicy';

// store
import {setInvoice} from '../store/slices/invoiceSlice';
import {setIsPrimaryAmountSats, resetAmount, setSatAmount} from '../store/slices/amountSlice';
import {
  selectRewardConfig,
  selectEventConfig,
} from '../store/slices/rewardSlice';

// utils
import {toastShow} from '../utils/toast';
import {belowInvoiceMinimum, LIGHTNING_MINIMUM_MESSAGE, PRICE_LOADING_MESSAGE, validateInvoiceAmount} from '../utils/amounts';
import {isApiUnreachable} from '../utils/apolloErrors';
import {isRewardsEnabled} from '../utils/featureFlags';
import {POS_INVOICE_EXPIRATION_MINUTES} from '../constants/invoice';

// Responsive font size calculation
const {width: screenWidth} = Dimensions.get('window');
const responsiveFontSize = screenWidth < 375 ? 14 : screenWidth > 414 ? 18 : 16;
const amountStyle = {marginHorizontal: 20};
const rewardButtonStyle = {
  flex: 1,
  marginRight: 8,
  marginBottom: 0,
  paddingVertical: 15,
};
// ENG-703: the invoice API could not be reached (offline, or a server error),
// so the sale goes to the Flashcard charge, which needs no API.
const CARD_ONLY_MESSAGE = "Can't reach Flash: card payments only";

type Props = StackNavigationProp<RootStackType, 'Home'>;

const Keypad = () => {
  const navigation = useNavigation<Props>();
  const [working, setWorking] = React.useState(false);
  const {walletId} = useAppSelector(state => state.user);
  const [chainWallet, setChainWallet] = React.useState('');
  const chainAvailable = !!walletId && chainWallet === walletId;
  const methodChosen = React.useRef(false);
  const invoicePending = React.useRef(false);
  const focusVersion = React.useRef(0);
  const openMethods = (message = '') => {
    methodChosen.current = false;
    if (message) toastShow({message});
    setWorking(false);
  };
  const [createInvoice] = useMutation(LnUsdInvoiceCreateOnBehalfOfRecipient);

  const {toggleLoading} = useActivityIndicator();
  const {satsToUsd, refetchPrice} = useSatPrice();
  const {currencyToSats} = useRealtimePrice();
  // Tap a Flashcard (v1 or v2) here to see its balance. Android arms itself
  // while this screen is focused; iOS reads on demand from the control below
  // (a passive request would show the system sheet).
  const enteredAmount = useAppSelector(state => state.amount.displayAmount);
  const hasAmount = Number(enteredAmount) > 0;
  useFocusEffect(useCallback(() => {
    if (!walletId || !hasAmount) return;
    let active = true;
    const read = () => {void onChainSupported(walletId).then(supported => {
      if (active) setChainWallet(supported ? walletId : '');
    }).catch(() => {if (active) setChainWallet('');});};
    read();
    const timer = setInterval(read, 61_000);
    return () => {active = false; clearInterval(timer);};
  }, [walletId, hasAmount]));
  const {readOnce: readCardBalance, reading: readingCard} =
    useKeypadCardReader(!working, !hasAmount);

  const dispatch = useAppDispatch();
  const {satAmount, memo, displayAmount, currency, isPrimaryAmountSats} =
    useAppSelector(state => state.amount);
  const rewardConfig = useAppSelector(selectRewardConfig);
  const eventConfig = useAppSelector(selectEventConfig);
  const rewardsEnabled = isRewardsEnabled() && rewardConfig.isEnabled;

  // Check if event mode is enabled and active
  const isEventActive = eventConfig.eventModeEnabled && eventConfig.eventActive;

  // Ensure currency is always shown as primary amount since toggle is hidden
  useEffect(() => {
    if (isPrimaryAmountSats) {
      dispatch(setIsPrimaryAmountSats(false));
    }
  }, [isPrimaryAmountSats, dispatch]);

  // Reset amount when returning to the keypad screen
  useFocusEffect(
    useCallback(() => {
      methodChosen.current = false; setWorking(false);
      dispatch(resetAmount());
      return () => { focusVersion.current++; };
    }, [dispatch]),
  );

  const isValidAmount =
    displayAmount && displayAmount !== '0' && Number(displayAmount) > 0;

  // External Payment Rewards - "Give Points" functionality
  const onGivePoints = useCallback(() => {
    if (!rewardsEnabled) {
      toastShow({
        message: 'Rewards system is currently disabled.',
        type: 'error',
      });
      return;
    }

    if (!satAmount || !displayAmount || !isValidAmount) {
      toastShow({
        message: 'Please enter a valid amount',
        type: 'error',
      });
      return;
    }

    navigation.navigate('Rewards', {
      purchaseAmount: Number(satAmount),
      purchaseCurrency: currency.id,
      purchaseDisplayAmount: `${currency.symbol}${displayAmount}`,
      isExternalPayment: true,
      paymentMethod: 'external',
    });
  }, [
    satAmount,
    displayAmount,
    currency,
    navigation,
    isValidAmount,
    rewardsEnabled,
  ]);

  const onCreateInvoice = async () => {
    if (invoicePending.current) {return;}
    invoicePending.current = true;
    const version = focusVersion.current;
    try {
      // Validate amount before processing
      const numericAmount = Number(displayAmount || satAmount);

      if (!numericAmount || numericAmount <= 0) {
        toastShow({
          message: 'Please enter a valid amount',

          type: 'error',
        });
        return;
      }

      let usdPerSat = satsToUsd(1);
      if (!(usdPerSat > 0)) {
        // Cold start or a missed poll: one on-demand fetch before bouncing
        // the merchant — the price takes a beat, not a retry cycle.
        usdPerSat = await refetchPrice();
        if (version !== focusVersion.current) {return;}
      }

      const isSatEntry = currency.id === 'SAT';
      if (isSatEntry && !(usdPerSat > 0)) {
        openMethods(CARD_ONLY_MESSAGE);
        return;
      }

      // Fiat typing only updates displayAmount — derive the sats from the
      // display when the store's satAmount is stale/missing (the JMD/GBP
      // entry path).
      const satAmountSafe = isSatEntry ? numericAmount : currencyToSats(numericAmount).convertedCurrencyAmount;
      // No local-currency price yet: the conversion is NaN. Say so, rather
      // than "Please enter a valid amount.", and never store NaN sats.
      if (
        !isSatEntry &&
        !(Number.isFinite(satAmountSafe) && satAmountSafe > 0)
      ) {
        toastShow({message: PRICE_LOADING_MESSAGE, type: 'error'});
        return;
      }
      dispatch(setSatAmount(String(Math.round(satAmountSafe))));

      const invoiceAmount = currency.id === 'USD' && usdPerSat > 0
        ? validateInvoiceAmount(1, numericAmount)
        : validateInvoiceAmount(usdPerSat, satAmountSafe);

      if (!invoiceAmount.valid) {
        toastShow({
          message:
            invoiceAmount.error ||
            'Unable to process this amount. Please try a different value.',
          type: 'error',
        });
        return;
      }

      const usdPerLocalUnit = currencyToSats(1).convertedCurrencyAmount * usdPerSat;
      if (!Number.isFinite(usdPerLocalUnit) || usdPerLocalUnit <= 0) {
        toastShow({
          message:
            'Unable to process this amount. Please try again in a moment.',
          type: 'error',
        });
        return;
      }

      const maxLocalAmount = Math.round(10000 / usdPerLocalUnit);

      if (numericAmount > maxLocalAmount) {
        toastShow({
          message: `Amount too large. Maximum allowed is ${
            currency.symbol
          }${maxLocalAmount.toLocaleString()} (US$10,000 equivalent)`,
          type: 'error',
        });
        return;
      }

      toggleLoading(true);

      const result = await createInvoice({
        variables: {
          input: {
            recipientWalletId: walletId,
            amount: invoiceAmount.cents,
            expiresIn: POS_INVOICE_EXPIRATION_MINUTES,
            memo,
          },
        },
        // Sent once: offline, the retries would only delay the card offer.
        context: NO_RETRY_CONTEXT,
      });

      if (version !== focusVersion.current) {return;}
      if (result.data?.lnUsdInvoiceCreateOnBehalfOfRecipient?.invoice) {
        dispatch(
          setInvoice(result.data.lnUsdInvoiceCreateOnBehalfOfRecipient.invoice),
        );
        navigation.navigate('Invoice');
      } else {
        const errorMessage =
          result.data?.lnUsdInvoiceCreateOnBehalfOfRecipient?.errors?.[0]
            ?.message;
        toastShow({
          message:
            errorMessage ||
            'Unable to create invoice. Please check your amount and try again.',
          type: 'error',
        });
      }
    } catch (err: any) {
      if (version !== focusVersion.current) {return;}
      console.error('Invoice creation error:', err);

      // The API is unreachable, so no invoice can be made. The card charge is
      // sat-native and offline-capable, and satAmount is already in the store.
      if (isApiUnreachable(err)) {
        openMethods(CARD_ONLY_MESSAGE);
        return;
      }

      let errorMessage = 'Unable to create invoice. Please try again.';

      if (err.message?.includes('amount')) {
        errorMessage =
          'The amount entered is invalid or too large. Please try a smaller amount.';
      } else if (err.message?.includes('network')) {
        errorMessage =
          'Network error. Please check your connection and try again.';
      }

      toastShow({
        message: errorMessage,
        type: 'error',
      });
    } finally {
      invoicePending.current = false;
      methodChosen.current = false; setWorking(false);
      toggleLoading(false);
    }
  };

  function chooseMethod(pay: () => boolean | Promise<void>) {
    if (methodChosen.current || invoicePending.current) {return;}
    methodChosen.current = true;
    setWorking(true);
    if (pay() === false) {methodChosen.current = false; setWorking(false);}
  }

  function saleAmountInSats() {
    const amount = Number(displayAmount);
    const converted = currency.id === 'SAT' ? amount : currencyToSats(amount).convertedCurrencyAmount;
    return Math.round(converted);
  }

  function salePayment(method: 'cashu' | 'chain') {
    const sats = saleAmountInSats();
    if (!Number.isSafeInteger(sats) || sats < 1) {
      toastShow({message: Number.isFinite(sats) ? 'Enter an amount worth at least 1 sat.' : PRICE_LOADING_MESSAGE, type: 'error'});
      return false;
    }
    if (method === 'chain' && sats < MIN_CHAIN_SATS) {
      toastShow({message: ONCHAIN_MINIMUM_MESSAGE, type: 'error'});
      return false;
    }
    dispatch(setSatAmount(String(sats)));
    if (method === 'chain') {
      const version = focusVersion.current;
      invoicePending.current = true;
      beginOnChainSale(walletId, sats, memo || '').then(sale => {
        if (version === focusVersion.current) {navigation.navigate('OnChainCheckout', {wallet: walletId, ref: sale.ref});}
      }).catch(() => {if (version === focusVersion.current) {toastShow({message: 'Could not save this sale on this device.', type: 'error'});}})
        .finally(() => {invoicePending.current = false; methodChosen.current = false; setWorking(false);});
    }
    else {navigation.navigate('CashuCardCharge');}
    return true;
  }

  const entered = Number(displayAmount);
  const usdPerSat = satsToUsd(1);
  const amountUsd = currency.id === 'USD' ? entered : usdPerSat > 0
    ? usdPerSat * (currency.id === 'SAT' ? entered : currencyToSats(entered).convertedCurrencyAmount)
    : NaN;

  let lightningHint: string | undefined;
  if (!Number.isFinite(amountUsd)) lightningHint = PRICE_LOADING_MESSAGE;
  else if (belowInvoiceMinimum(amountUsd)) lightningHint = LIGHTNING_MINIMUM_MESSAGE;

  return (
    <Wrapper>
      <BodyWrapper>
        <SignWrapper><Storefront counter /></SignWrapper>
        <Amount
          saleKeypad
          style={amountStyle}
          hideToggle={true}
          hideCurrency={false}
          hideSecondary={true}
        />
        <Note compact />
        <NumPad />
      </BodyWrapper>

      {/* Event Message Display */}
      {isEventActive && eventConfig.eventDisplayMessage && (
        <EventMessageWrapper>
          <EventMessageContainer>
            <EventMessage>{eventConfig.eventDisplayMessage}</EventMessage>
          </EventMessageContainer>
        </EventMessageWrapper>
      )}

      <PaymentMethods lightningHint={lightningHint} hasAmount={!!isValidAmount} busy={working}
        onLightning={() => chooseMethod(onCreateInvoice)} signet={isSignetRegister}
        chainAvailable={chainAvailable} chainBelowMinimum={hasAmount && saleAmountInSats() < MIN_CHAIN_SATS}
        onChain={() => chooseMethod(() => salePayment('chain'))}
        onCard={() => chooseMethod(() => salePayment('cashu'))} />
      <CardBalanceRow><TextButton icon="credit-card" title="Card balance"
        disabled={working || (Platform.OS === 'ios' && readingCard)}
        onPress={() => {
          if (Platform.OS === 'android' && readingCard) toastShow({message:'Hold the card against this phone.'});
          else void readCardBalance();
        }} /></CardBalanceRow>
      {rewardsEnabled && <BtnsWrapper>
        <ButtonRow>
          {rewardsEnabled && (
            <SecondaryButton
              btnText="Give Points"
              onPress={isValidAmount ? onGivePoints : () => {}}
              btnStyle={rewardButtonStyle}
            />
          )}
        </ButtonRow>
      </BtnsWrapper>}
    </Wrapper>
  );
};

export default Keypad;

const Wrapper = styled.View`
  flex: 1;
  background-color: #fbfcf5;
  padding-bottom: 80px;
`;

const SignWrapper = styled.View`
  padding-horizontal: 20px;
`;

const BodyWrapper = styled.View`
  flex: 1;
`;

/** A constant footer keeps every number in the same place throughout entry. */
const CardBalanceRow = styled.View`
  height: 46px;
  align-items: center;
  justify-content: center;
`;

const EventMessageWrapper = styled.View`
  padding: 0 0 8px 0;
  align-items: stretch;
  justify-content: center;
`;

const EventMessageContainer = styled.View`
  background-color: #f8f9fa;
  border-radius: 12px;
  margin: 0 20px 20px 20px;
  padding: 16px 20px;
  border-left-width: 4px;
  border-left-color: #007856;
  shadow-color: #000;
  shadow-offset: 0px 2px;
  shadow-opacity: 0.1;
  shadow-radius: 4px;
  elevation: 3;
  align-items: center;
  justify-content: center;
  min-height: 60px;
`;

const EventMessage = styled.Text`
  font-size: ${responsiveFontSize}px;
  font-family: 'Outfit-SemiBold';
  color: #007856;
  text-align: center;
  line-height: ${responsiveFontSize * 1.5}px;
  letter-spacing: 0.2px;
  max-width: 100%;
  flex-shrink: 1;
`;

const BtnsWrapper = styled.View`
  padding: 8px 20px 0 20px;
`;

const ButtonRow = styled.View`
  flex-direction: row;
  align-items: center;
  justify-content: space-between;
  gap: 0px;
`;
