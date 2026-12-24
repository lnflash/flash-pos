import React from 'react';
import Toast, {BaseToast, BaseToastProps} from 'react-native-toast-message';
import {StyleSheet} from 'react-native';

const styles = StyleSheet.create({
  banner: {height: 'auto', minHeight: 60, width: '90%', paddingVertical: 12},
  text: {fontSize: 14},
});

function banner(borderLeftColor: string) {
  return (props: BaseToastProps) => (
    <BaseToast
      {...props}
      style={[styles.banner, {borderLeftColor}]}
      text1NumberOfLines={0}
      text1Style={styles.text}
    />
  );
}

export const toastConfig = {
  success: banner('#69C779'),
  error: banner('#FE6301'),
  info: banner('#87CEFA'),
};

interface ToastProps {
  message: string;
  onHide?: () => void;
  type?: 'error' | 'success' | 'info';
  autoHide?: boolean;
  position?: 'top' | 'bottom';
}

export const toastShow = ({
  message,
  onHide,
  type = 'success',
  autoHide,
  position = 'top',
}: ToastProps): void => {
  Toast.show({
    type,
    text1: message,
    position,
    bottomOffset: 80,
    onHide,
    visibilityTime: 5000,
    autoHide,
  });
};
