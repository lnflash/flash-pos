import {useEffect, useRef, useState} from 'react';
import {Alert} from 'react-native';
import {useIsFocused} from '@react-navigation/native';
import {dismissUnpaidOnChainSale} from '../services/onChainCheckout';
import {stopUnpaidPaymentFlight} from '../services/paymentFlight';

type Callbacks = {
  onChecking?(): void;
  onDismissed?(): void;
  onFailure?(): void;
};

export function useDismissUnpaidRequest(wallet: string) {
  const focused = useIsFocused();
  const active = useRef<symbol | null>(null);
  const [checking, setChecking] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    setChecking('');
    setError('');
    return () => {active.current = null;};
  }, [wallet, focused]);

  function confirm(ref: string, callbacks: Callbacks = {}) {
    if (!focused || !wallet || active.current) return;
    const request = Symbol();
    active.current = request;
    const clear = () => {
      if (active.current === request) active.current = null;
    };
    setError('');
    Alert.alert('Dismiss unpaid request?', 'If a payment arrives later, it will appear in history.', [
      {text: 'Keep request', style: 'cancel', onPress: clear},
      {text: 'Dismiss request', onPress: async () => {
        if (active.current !== request) return;
        setChecking(ref);
        callbacks.onChecking?.();
        try {
          const unpaid = await dismissUnpaidOnChainSale(wallet, ref);
          await stopUnpaidPaymentFlight(unpaid).catch(() => {});
          if (active.current === request) callbacks.onDismissed?.();
        } catch {
          if (active.current === request) {
            setError('Could not dismiss this request. Check its latest payment status.');
            callbacks.onFailure?.();
          }
        } finally {
          if (active.current === request) setChecking('');
          clear();
        }
      }},
    ], {cancelable: true, onDismiss: clear});
  }
  return {confirm, checking, error};
}
