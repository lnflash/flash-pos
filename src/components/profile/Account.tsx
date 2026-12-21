import React from 'react';
import {Icon} from '@rneui/themed';
import {Pressable} from 'react-native';
import {Storefront} from '../canopy/Storefront';
import Clipboard from '@react-native-clipboard/clipboard';
import {StackNavigationProp} from '@react-navigation/stack';
import {Column, Container, Key, Label, Value, Wrapper} from './styled';

// hooks
import {useAppSelector} from '../../store/hooks';
import {useNavigation} from '@react-navigation/native';

// env
import {FLASH_LN_ADDRESS} from '@env';

type NavigationProps = StackNavigationProp<RootStackType, 'Home'>;

const Account = () => {
  const navigation = useNavigation<NavigationProps>();

  const {username} = useAppSelector(state => state.user);

  const lnAddress = `${username}@${FLASH_LN_ADDRESS}`;

  const onViewPaycode = () => {
    navigation.navigate('Paycode');
  };

  return (
    <Wrapper>
      <Label accessibilityRole="header">Settings</Label>
      <Storefront edit />
      <Pressable accessibilityRole="button" accessibilityLabel={'Copy Lightning address ' + lnAddress}
        onPress={() => Clipboard.setString(lnAddress)}>
        <Value>Your Lightning address · {lnAddress}</Value>
      </Pressable>
      {/* PayCode Navigation */}
      <Container activeOpacity={0.5} onPress={onViewPaycode}>
        <Icon name={'qr-code-outline'} type="ionicon" />
        <Column>
          <Key>PayCode</Key>
          <Value>Merchant QR code</Value>
        </Column>
        <Icon name={'chevron-forward-outline'} type="ionicon" />
      </Container>
    </Wrapper>
  );
};

export default Account;
