import {selectAllTransactions} from '../store/slices/transactionHistorySlice';
import React, {useContext, useEffect, useMemo, useRef} from 'react';
import {Animated, Dimensions, ScrollView, StatusBar, Text} from 'react-native';
import {useReduceMotion} from '../utils/reduceMotion';
import styled from 'styled-components/native';
import {StackScreenProps} from '@react-navigation/stack';
import {SafeAreaFrameContext} from 'react-native-safe-area-context';

// components
import {PrimaryButton, SecondaryButton} from '../components';
import SealCheck from '../components/icons/SealCheck';
import {kf, play} from '../components/cashu/charge/motion';

// hooks
import {useAppDispatch, useAppSelector} from '../store/hooks';
import {Counterfoil} from '../components/canopy/Counterfoil';
import {canopy} from '../components/canopy/Canopy';
import {transactionReceipt} from '../utils/counterfoil';
import {useFlashcard} from '../hooks';

// store
import {resetAmount} from '../store/slices/amountSlice';
import {resetInvoice} from '../store/slices/invoiceSlice';

// utils
import {SUCCESS_BADGE_SIZE, successBadgeCenter} from '../utils/successBadge';
import {hideEdgeTint, holdEdgeTint} from '../utils/edgeTint';
import {logSuccessFirstFrame} from '../utils/chargeHandoff';

type Props = StackScreenProps<RootStackType, 'Success'>;

const printButtonTextStyle = {color: '#002118'};
const printButtonStyle = {backgroundColor: '#fff'};
const doneButtonTextStyle = {color: '#fff'};
const doneButtonStyle = {borderColor: '#fff', marginTop: 10};

/** The card charge's hand-off entrance: the badge is already in place. */
const ENTRANCE_MS = 360;

interface SuccessViewProps {
  title: string;
  amountText: string;
  destination?: 'flash';
  handoff: boolean;
  printed: boolean;
  onPrint: () => void;
  onDone: () => void;
}

/**
 * What Success shows, shared by the live screen and the DEV preview's
 * hand-off proof — so the proof records the shipping pixels.
 */
const SuccessView = ({
  title,
  amountText,
  destination,
  handoff,
  printed,
  onPrint,
  onDone,
}: SuccessViewProps) => {
  // The badge sits on the same point the card charge's finale lands on:
  // both read it from successBadgeCenter on the same stack frame.
  const ctxFrame = useContext(SafeAreaFrameContext);
  const heroTop = useMemo(() => {
    const frame =
      ctxFrame && ctxFrame.height > 0
        ? ctxFrame
        : {
            width: Dimensions.get('window').width,
            height: Dimensions.get('window').height,
          };
    return successBadgeCenter(frame).y - SUCCESS_BADGE_SIZE / 2;
  }, [ctxFrame]);

  // Reduce motion: the hand-off entrance is a fade only (no 8 dp rise).
  const reduceMotion = useReduceMotion();
  const clock = useRef(new Animated.Value(handoff ? 0 : 1)).current;
  const entrance = useMemo(() => {
    const rise = (t0: number) => ({
      opacity: kf(
        clock,
        [
          {t: t0, v: 0},
          {t: t0 + 240, v: 1, ease: 'OUT'},
        ],
        ENTRANCE_MS,
      ),
      transform: [
        {
          translateY: kf(
            clock,
            reduceMotion
              ? [{t: 0, v: 0}]
              : [
                  {t: t0, v: 8},
                  {t: t0 + 240, v: 0, ease: 'OUT'},
                ],
            ENTRANCE_MS,
          ),
        },
      ],
    });
    return {title: rise(0), amount: rise(60), buttons: rise(120)};
  }, [clock, reduceMotion]);

  useEffect(() => {
    if (!handoff) {
      return;
    }
    play(clock, ENTRANCE_MS);
    holdEdgeTint();
    logSuccessFirstFrame();
    // Light icons on the green, for as long as Success is up; leaving
    // restores whatever the stack had before.
    const bar = StatusBar.pushStackEntry({
      barStyle: 'light-content',
      animated: true,
    });
    return () => {
      hideEdgeTint(200);
      StatusBar.popStackEntry(bar);
    };
  }, [handoff, clock]);

  return (
    <Wrapper>
      <Hero style={{top: heroTop}} testID="success-hero">
        <IconWrapper testID="success-badge">
          <SealCheck size={50} />
        </IconWrapper>
        <Animated.View style={entrance.title}>
          <Title>{title}</Title>
        </Animated.View>
        <Animated.View style={entrance.amount}>
          <PrimaryAmount>{amountText}</PrimaryAmount>
          {destination === 'flash' && <Destination>Paid to your Flash account</Destination>}
        </Animated.View>
      </Hero>
      <Spacer />
      <Animated.View style={entrance.buttons}>
        <BtnsWrapper>
          <PrimaryButton
            icon={printed ? 'rotate' : 'print'}
            btnText={printed ? 'Reprint' : 'Print'}
            iconColor="#002118"
            textStyle={printButtonTextStyle}
            btnStyle={printButtonStyle}
            onPress={onPrint}
          />
          <SecondaryButton
            btnText="Done"
            iconColor="#fff"
            textStyle={doneButtonTextStyle}
            btnStyle={doneButtonStyle}
            onPress={onDone}
          />
        </BtnsWrapper>
      </Animated.View>
    </Wrapper>
  );
};

/** The live screen: the recorded transaction, printing, NFC off while up. */
const LiveSuccess: React.FC<Props> = ({navigation, route}) => {
  const {setNfcEnabled} = useFlashcard();
  const dispatch = useAppDispatch();
  const row = useAppSelector(state => selectAllTransactions(state).find(t => t.id === route.params?.transactionId));
  // Disable NFC on mount and re-enable on unmount
  useEffect(() => {
    setNfcEnabled(false);

    return () => {
      setNfcEnabled(true);
    };
  }, [setNfcEnabled]);

  // Note: Transaction creation is now handled in the Invoice screen to include reward information
  // This prevents duplicate transactions and ensures reward data is properly recorded

  const onDone = () => {
    dispatch(resetInvoice());
    dispatch(resetAmount());
    navigation.reset({
      index: 0,
      routes: [{name: 'Home'}],
    });
  };

  return <ScrollView style={{backgroundColor:canopy.page}} contentContainerStyle={{padding:20,gap:18}}>
    {row ? <Counterfoil receipt={transactionReceipt(row)} /> :
      <Text style={{fontFamily:'Outfit-SemiBold',fontSize:22,color:canopy.ink}}>
        {route.params?.title || 'Open history to check the sale record.'}
      </Text>}
    <PrimaryButton btnText="Done" onPress={onDone} />
  </ScrollView>;
};

const noop = () => {};

/**
 * DEV ONLY — the charge preview's hand-off proof lands here: the same view
 * and hand-off, but no NFC toggle, no store reads or writes, no printing.
 */
const PreviewSuccess: React.FC<Props> = ({navigation, route}) => (
  <SuccessView
    title={route.params?.title || 'The invoice has been paid'}
    amountText={route.params?.amountText ?? ''}
    handoff={!!route.params?.handoff}
    printed={false}
    onPrint={noop}
    onDone={() => navigation.goBack()}
  />
);

const Success: React.FC<Props> = props =>
  __DEV__ && props.route.params?.preview ? (
    <PreviewSuccess {...props} />
  ) : (
    <LiveSuccess {...props} />
  );

export default Success;

const Wrapper = styled.View`
  flex: 1;
  background-color: #007856;
  padding-bottom: 20px;
  padding-horizontal: 20px;
`;

const Hero = styled.View`
  position: absolute;
  left: 0;
  right: 0;
  padding-horizontal: 20px;
  align-items: center;
`;

const Spacer = styled.View`
  flex: 1;
`;

const IconWrapper = styled.View`
  width: 80px;
  height: 80px;
  background-color: #fff;
  border-radius: 40px;
  padding: 15px;
`;

const Title = styled.Text`
  font-size: 26px;
  font-family: 'Outfit-Regular';
  text-align: center;
  color: #fff;
  margin-top: 32px;
`;

const PrimaryAmount = styled.Text`
  font-size: 40px;
  font-family: 'Outfit-Regular';
  text-align: center;
  color: #fff;
`;

const BtnsWrapper = styled.View`
  align-items: center;
`;

const Destination = styled.Text`text-align: center; margin-top: 5px; color: #fff; font-family: Outfit-Regular; font-size: 15px;`;
