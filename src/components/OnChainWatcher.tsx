import {useEffect} from 'react';
import {AppState} from 'react-native';
import {store} from '../store';
import {useAppSelector} from '../store/hooks';
import {pollOnChainSales} from '../services/onChainCheckout';

export default function OnChainWatcher() {
  const wallet = useAppSelector(state => state.user.walletId);
  useEffect(() => {
    if (!wallet) {return;}
    let mounted = true;
    let busy = false;
    let cursor = '';
    const active = () => mounted && AppState.currentState === 'active' && store.getState().user.walletId === wallet;
    async function tick() {
      if (busy || !active()) {return;}
      busy = true;
      try {cursor = await pollOnChainSales(wallet, cursor, active);}
      catch { /* A locked device can defer reading the index until the next poll. */ }
      finally {busy = false;}
    }
    void tick();
    const timer = setInterval(tick, 10_000);
    const sub = AppState.addEventListener('change', state => {if (state === 'active') {void tick();}});
    return () => {mounted = false; clearInterval(timer); sub.remove();};
  }, [wallet]);
  return null;
}
