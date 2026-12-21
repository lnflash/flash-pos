import {useEffect, useState} from 'react';
import {useIsFocused} from '@react-navigation/native';
import {onChainSaleChanged, listOnChainSales, type OnChainSale} from '../services/onChainCheckout';

const PAGE_SIZE = 30;
// The parent keys this screen by account.
export function useSaleLedgers(wallet: string) {
  const focused = useIsFocused();
  const [revision, setRevision] = useState(0);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [chain, setChain] = useState<{
    sales: OnChainSale[];
    more: boolean;
    failed: boolean;
  }>({sales: [], more: false, failed: false});
  const [readingChain, setReadingChain] = useState(false);

  const [chainRevision, setChainRevision] = useState(0);
  useEffect(() => onChainSaleChanged(sale => {
    if (focused && sale.wallet === wallet) {setChainRevision(n => n + 1);}
  }), [wallet, focused]);

  useEffect(() => {
    if (!focused || !wallet) {
      return;
    }
    let active = true;
    setReadingChain(true);
    listOnChainSales(wallet, limit)
      .then(result => {
        if (active) {
          setChain({...result, failed: false});
        }
      })
      .catch(() => {
        if (active) {
          setChain(previous => ({...previous, failed: true}));
        }
      })
      .finally(() => {
        if (active) {
          setReadingChain(false);
        }
      });
    return () => {
      active = false;
    };
  }, [wallet, focused, revision, limit, chainRevision]);

  return {
    chain,
    reading: readingChain,
    readingChain,
    refresh: () => setRevision(n => n + 1),
    more: () => setLimit(n => n + PAGE_SIZE),
  };
}
