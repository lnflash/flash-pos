import React, {useEffect} from 'react';
import {ViewStyle, Dimensions, Text, View, useWindowDimensions} from 'react-native';
import {canopy} from '../canopy/Canopy';
import styled from 'styled-components/native';
import Icon from 'react-native-vector-icons/FontAwesome6';
import {useNavigation} from '@react-navigation/native';
import {StackNavigationProp} from '@react-navigation/stack';
import {CurrencyPicker} from '../modals';
import {useRealtimePrice} from '../../hooks';
import {formatSatAmount} from '../../utils/satCurrency';
import {useAppDispatch, useAppSelector} from '../../store/hooks';
import {
  setDisplayAmount,
  setIsPrimaryAmountSats,
  setSatAmount,
} from '../../store/slices/amountSlice';

const {height} = Dimensions.get('screen');

type Props = {
  saleKeypad?: boolean;
  hideCurrency?: boolean;
  hideToggle?: boolean;
  hideSecondary?: boolean;
  hideTransactionHistory?: boolean;
  style?: ViewStyle;
};

type NavigationProp = StackNavigationProp<RootStackType, 'Home'>;

const Amount: React.FC<Props> = ({
  saleKeypad,
  hideCurrency,
  hideToggle,
  hideSecondary,
  hideTransactionHistory,
  style,
}) => {
  const navigation = useNavigation<NavigationProp>();
  const {currencyToSats, satsToCurrency, loading} = useRealtimePrice();
  const dispatch = useAppDispatch();
  const {currency, isPrimaryAmountSats, displayAmount, satAmount} =
    useAppSelector(state => state.amount);

  useEffect(() => {
    if (!loading && isPrimaryAmountSats) {
      const {convertedCurrencyAmount} = satsToCurrency(Number(satAmount));
      let nextDisplayAmount = Number(convertedCurrencyAmount).toFixed(2);
      if (
        convertedCurrencyAmount.toString().includes('NaN') ||
        nextDisplayAmount === '0.00'
      ) {
        nextDisplayAmount = '0';
      }
      dispatch(setDisplayAmount(nextDisplayAmount));
    }
  }, [
    isPrimaryAmountSats,
    satAmount,
    loading,
    currency,
    dispatch,
    satsToCurrency,
  ]);

  useEffect(() => {
    if (!loading && !isPrimaryAmountSats) {
      const {convertedCurrencyAmount} = currencyToSats(Number(displayAmount));
      let nextSatAmount = Math.round(convertedCurrencyAmount).toString();
      if (convertedCurrencyAmount.toString().includes('NaN')) {
        nextSatAmount = '0';
      }
      dispatch(setSatAmount(nextSatAmount));
    }
  }, [
    isPrimaryAmountSats,
    displayAmount,
    loading,
    currency,
    dispatch,
    currencyToSats,
  ]);

  const onToggle = () => {
    dispatch(setIsPrimaryAmountSats(!isPrimaryAmountSats));
  };

  const onTransactionHistory = () => {
    navigation.navigate('TransactionHistory');
  };

  // Calculate dynamic font size based on text length
  const calculateFontSize = (text: string, baseFontSize: number): number => {
    const textLength = text.length;
    let fontSize = baseFontSize;

    // Reduce font size based on text length
    if (textLength > 20) {
      fontSize = Math.max(baseFontSize * 0.5, 20); // Minimum 20px
    } else if (textLength > 15) {
      fontSize = Math.max(baseFontSize * 0.6, 24); // Minimum 24px
    } else if (textLength > 12) {
      fontSize = Math.max(baseFontSize * 0.7, 28); // Minimum 28px
    } else if (textLength > 10) {
      fontSize = Math.max(baseFontSize * 0.8, 32); // Minimum 32px
    } else if (textLength > 8) {
      fontSize = Math.max(baseFontSize * 0.9, 36); // Minimum 36px
    }

    return Math.round(fontSize);
  };

  // Calculate font sizes for current display
  const primaryText = !isPrimaryAmountSats
    ? currency.id === 'SAT'
      ? formatSatAmount(displayAmount)
      : `${currency.symbol} ${displayAmount || 0}`
    : `${satAmount || 0} sats`;

  const secondaryText = !isPrimaryAmountSats
    ? `≈ ${satAmount || 0} sats`
    : `${currency.symbol} ${displayAmount || 0}`;

  const primaryFontSize = calculateFontSize(primaryText, 48);
  const secondaryFontSize = calculateFontSize(secondaryText, 36);

  const {height: windowHeight} = useWindowDimensions();
  if (saleKeypad) {
    return <SaleHeader style={style}>
      <SaleTools><CurrencyPicker /><IconBtn accessibilityRole="button" accessibilityLabel="Transaction history" hitSlop={8} onPress={onTransactionHistory}>
        <Icon name="clock-rotate-left" size={22} color="#315b41" solid />
      </IconBtn></SaleTools>
      <View style={{height:windowHeight < 700 ? 60 : 79,justifyContent:'center',alignItems:'center'}}>
        <Text testID="keypad-sale-amount" accessibilityLabel={'Sale amount, ' + primaryText} numberOfLines={1}
          adjustsFontSizeToFit minimumFontScale={0.38} style={{width:'100%',textAlign:'center',fontFamily:'Outfit-SemiBold',fontVariant:['tabular-nums'],color:canopy.ink,fontSize:windowHeight < 700 ? 44 : 58,includeFontPadding:false}}>{primaryText}</Text>
      </View>
    </SaleHeader>;
  }
  return (
    <Wrapper style={style}>
      {!hideCurrency && (
        <CurrencyPickerWrapper>
          <CurrencyPicker />
        </CurrencyPickerWrapper>
      )}
      {!isPrimaryAmountSats ? (
        <AmountWrapper>
          <Primary
            fontSize={primaryFontSize}
            numberOfLines={1}
            adjustsFontSizeToFit>
            {currency.id === 'SAT'
              ? formatSatAmount(displayAmount)
              : `${currency.symbol} ${displayAmount || 0}`}
          </Primary>
          {!hideSecondary && currency.id !== 'SAT' && (
            <Secondary
              fontSize={secondaryFontSize}
              numberOfLines={1}
              adjustsFontSizeToFit>
              ≈ {satAmount || 0} sats
            </Secondary>
          )}
        </AmountWrapper>
      ) : (
        <AmountWrapper>
          <Primary
            fontSize={primaryFontSize}
            numberOfLines={1}
            adjustsFontSizeToFit>
            {satAmount || 0} sats
          </Primary>
          {!hideSecondary && (
            <Secondary
              fontSize={secondaryFontSize}
              numberOfLines={1}
              adjustsFontSizeToFit>
              {`${currency.symbol} ${displayAmount || 0}`}
            </Secondary>
          )}
        </AmountWrapper>
      )}
      {!hideTransactionHistory && (
        <IconWrapper keypadRowHeight={height / 8.5}>
          {!hideToggle ? (
            <IconBtn hitSlop={10} onPress={onToggle}>
              <Icon name={'rotate'} size={25} solid />
            </IconBtn>
          ) : (
            <IconBtn hitSlop={10} onPress={onTransactionHistory}>
              <Icon name={'clock-rotate-left'} size={25} solid />
            </IconBtn>
          )}
        </IconWrapper>
      )}
    </Wrapper>
  );
};

const SaleHeader = styled.View`
  gap: 0px;
  margin-bottom: 0px;
`;
const SaleTools = styled.View`
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
`;

const Wrapper = styled.View`
  flex-direction: row;
  align-items: center;
  margin-bottom: 20px;
`;

const CurrencyPickerWrapper = styled.View`
  flex: 1;
  flex-wrap: wrap;
`;

const AmountWrapper = styled.View`
  flex: 3;
  align-items: center;
  justify-content: center;
  padding-horizontal: 10px;
`;

const Primary = styled.Text<{fontSize: number}>`
  font-size: ${({fontSize}) => fontSize}px;
  font-family: 'Outfit-Bold';
  color: #000;
  text-align: center;
`;

const Secondary = styled.Text<{fontSize: number}>`
  font-size: ${({fontSize}) => fontSize}px;
  font-family: 'Outfit-Regular';
  color: #000;
  text-align: center;
`;

const IconWrapper = styled.View<{keypadRowHeight: number}>`
  flex: 1;
  align-items: center;
  justify-content: center;
`;

const IconBtn = styled.TouchableOpacity``;

export default Amount;
