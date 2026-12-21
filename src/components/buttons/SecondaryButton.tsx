import React from 'react';
import {TextStyle, ViewStyle} from 'react-native';
import styled from 'styled-components/native';
import Icon from 'react-native-vector-icons/FontAwesome6';

type Props = {
  icon?: string;
  btnText: string;
  iconColor?: string;
  textStyle?: TextStyle;
  btnStyle?: ViewStyle;
  testID?: string;
  disabled?: boolean;
  onPress: () => void;
};

const iconStyle = {marginRight: 5};

const SecondaryButton: React.FC<Props> = ({
  icon,
  btnText,
  iconColor,
  textStyle,
  btnStyle,
  testID,
  disabled = false,
  onPress,
}) => {
  return (
    <Wrapper
      testID={testID}
      disabled={disabled}
      accessibilityState={{disabled}}
      style={disabled ? [btnStyle, {opacity: 0.5}] : btnStyle}
      onPress={onPress}
      activeOpacity={0.5}>
      {icon && (
        <Icon
          name={icon}
          size={20}
          solid
          color={iconColor || '#002118'}
          style={iconStyle}
        />
      )}
      <Text style={textStyle}>{btnText}</Text>
    </Wrapper>
  );
};

export default SecondaryButton;

const Wrapper = styled.TouchableOpacity`
  width: 100%;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  border-radius: 100px;
  border: 1px solid #002118;
  padding-vertical: 12px;
  margin-bottom: 10px;
`;

const Text = styled.Text`
  font-size: 18px;
  font-family: 'Outfit-Bold';
  color: #002118;
`;
