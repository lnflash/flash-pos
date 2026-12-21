import React, {useMemo, useState} from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {useNavigation} from '@react-navigation/native';
import type {StackNavigationProp} from '@react-navigation/stack';
import moment from 'moment';
import Swipeable from 'react-native-gesture-handler/Swipeable';
import {canDismissOnChainSale} from '../services/onChainCheckout';
import {useDismissUnpaidRequest} from '../hooks/useDismissUnpaidRequest';
import {canopy, CanopyBanner} from '../components/canopy/Canopy';
import {Counterfoil} from '../components/canopy/Counterfoil';
import {useSaleLedgers} from '../hooks/useSaleLedgers';
import {useAppDispatch, useAppSelector} from '../store/hooks';
import {
  clearTransactionHistory,
  selectAllTransactions,
} from '../store/slices/transactionHistorySlice';
import {transactionReceipt} from '../utils/counterfoil';
import {
  historyEntries,
  matchesFilter,
  filterNames,
  type HistoryEntry,
  type HistoryFilter,
} from '../utils/historyFeed';
import {calculateSalesTotal} from '../utils/transactionHelpers';

const historyNote =
  'PayCode and other direct payments to your Flash account show in the Flash app, not here.';
const filters = Object.keys(filterNames) as HistoryFilter[];
const pillColors = {
  lightning: ['#fff0bf', '#694602'],
  cashu: ['#ede2f5', '#563565'],
  chain: ['#ffe7d1', '#6c3608'],
  refund: ['#f8e2df', '#702f28'],
  external: ['#e6eaf1', '#34445e'],
  standalone: ['#e4e9cf', '#3c4923'],
  other: ['#e9ede6', '#3c4a40'],
} as const;

function Action({
  label,
  onPress,
  destructive,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={s.action}>
      <Text style={[s.actionLabel, destructive && s.destructive]}>{label}</Text>
    </Pressable>
  );
}

function FeedRow({row, open, dismiss}: {row: HistoryEntry; open: () => void; dismiss?: () => void}) {
  const when = row.at ? moment(row.at).format('MMM DD, HH:mm') : '';
  const content = (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={dismiss ? 'Opens the request. Swipe left to dismiss.' : 'Opens the receipt'}
      accessibilityActions={dismiss ? [{name: 'dismiss', label: 'Dismiss unpaid request'}] : undefined}
      onAccessibilityAction={event => {if (event.nativeEvent.actionName === 'dismiss') dismiss?.();}}
      accessibilityLabel={[row.method, row.amount, row.status, when, row.note]
        .filter(Boolean)
        .join(', ')}
      onPress={open}
      style={({pressed}) => [s.row, pressed && s.pressed]}>
      <View style={s.rowContent}>
        <View style={s.first}>
          <Text style={s.amount}>{row.amount}</Text>
          <View style={[s.pill, {backgroundColor: pillColors[row.rail][0]}]}>
            <Text style={[s.pillText, {color: pillColors[row.rail][1]}]}>
              {row.method}
            </Text>
          </View>
        </View>
        <View style={s.line}>
          <Text style={s.status}>{row.status}</Text>
          {!!when && <Text style={s.time}>{when}</Text>}
        </View>
        {!!row.note && (
          <Text numberOfLines={1} style={s.note}>
            {row.note}
          </Text>
        )}
        {row.source === 'flash' && !!row.value.reward?.rewardAmount && (
          <Text style={s.note}>
            +{row.value.reward.rewardAmount} sats in rewards
          </Text>
        )}
      </View>
    </Pressable>
  );
  if (!dismiss) return <View style={s.rowSpacing}>{content}</View>;
  return (
    <Swipeable
      containerStyle={s.swipeRow}
      rightThreshold={64}
      activeOffsetX={-18}
      failOffsetY={[-12, 12]}
      overshootRight={false}
      renderRightActions={() => (
        <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={s.dismissAction}>
          <Text style={s.dismissLabel}>Dismiss</Text>
        </View>
      )}
      onSwipeableOpen={(side, swipeable) => {
        swipeable.close();
        if (side === 'right') dismiss();
      }}>
      {content}
    </Swipeable>
  );
}

export default function TransactionHistory({route}: {route?: {params?: {filter: HistoryFilter}}} = {}) {
  const merchant = useAppSelector(state => state.user);
  return (
    <History key={JSON.stringify([merchant.walletId, merchant.username, route?.params?.filter])} initialFilter={route?.params?.filter} />
  );
}

function History({initialFilter = 'all'}: {initialFilter?: HistoryFilter}) {
  const nav = useNavigation<StackNavigationProp<RootStackType>>();
  const dispatch = useAppDispatch();
  const merchant = useAppSelector(state => state.user);
  const local = useAppSelector(selectAllTransactions);
  const ledgers = useSaleLedgers(merchant.walletId);
  const dismissal = useDismissUnpaidRequest(merchant.walletId);
  const [filter, setFilter] = useState<HistoryFilter>(initialFilter);
  const [selectedKey, select] = useState('');
  const entries = useMemo(
    () =>
      historyEntries(local, ledgers.chain.sales),
    [local, ledgers.chain.sales],
  );
  const counts = useMemo(
    () =>
      Object.fromEntries(
        filters.map(key => [
          key,
          entries.filter(row => matchesFilter(row, key)).length,
        ]),
      ),
    [entries],
  );
  const active = counts[filter] || filter === initialFilter ? filter : 'all';
  const visible = useMemo(
    () => entries.filter(row => matchesFilter(row, active)),
    [entries, active],
  );
  const selected = entries.find(row => row.key === selectedKey);
  const receipt =
    selected?.source === 'flash'
      ? transactionReceipt(selected.value)
      : undefined;

  function open(row: HistoryEntry) {
    if (row.source === 'chain') {
      nav.navigate('OnChainCheckout', {
        wallet: merchant.walletId,
        ref: row.value.ref,
      });
    } else {
      select(row.key);
    }
  }
  function clear() {
    dispatch(clearTransactionHistory(merchant));
    select('');
    setFilter('all');
  }
  const count = entries.length;
  const flashRows = entries.flatMap(row =>
    row.source === 'flash' ? [row.value] : [],
  );
  const totalKnown =
    flashRows.length === count &&
    count > 0 &&
    flashRows.every(
      row =>
        row.status === 'completed' &&
        ['lightning', 'ecash', 'refund'].includes(row.transactionType),
    );
  const rewards = flashRows.reduce(
    (sum, row) => sum + (row.reward?.rewardAmount || 0),
    0,
  );
  const summary =
    (ledgers.chain.more ? 'Latest ' : '') +
    count +
    (count === 1 ? ' transaction' : ' transactions') +
    (totalKnown
      ? ' • ' + calculateSalesTotal(flashRows) + ' sats in sales'
      : '') +
    (rewards ? ' • ' + rewards + ' points rewarded' : '');
  const readError = [
    ledgers.chain.failed && 'on-chain sales',
  ]
    .filter(Boolean)
    .join(', ');
  const refresh = () => {
    ledgers.refresh();
  };
  return (
    <SafeAreaView style={s.page}>
      <View style={s.body}>
        <CanopyBanner
          label={merchant.username || 'Flash POS'}
          value="Transaction History"
          detail={summary}
        />
        {!!count && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={s.chips}
            style={s.chipStrip}>
            {filters
              .filter(key => key === 'all' || key === active || counts[key] > 0)
              .map(key => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityState={{selected: key === active}}
                  onPress={() => setFilter(key)}
                  style={s.chipTarget}>
                  <View style={[s.chip, key === active && s.active]}>
                    <Text style={[s.chipText, key === active && s.activeText]}>
                      {filterNames[key]} ({counts[key]})
                    </Text>
                  </View>
                </Pressable>
              ))}
          </ScrollView>
        )}
        {!!readError && (
          <Pressable
            accessibilityRole="button"
            onPress={refresh}
            style={s.notice}>
            <Text style={s.status}>
              Couldn’t refresh {readError}. Tap to retry.
            </Text>
          </Pressable>
        )}
        {!!dismissal.error && <Text accessibilityRole="alert" style={s.notice}>{dismissal.error}</Text>}
        <FlatList
          data={visible}
          keyExtractor={row => row.key}
          renderItem={({item}) => (
            <FeedRow row={item} open={() => open(item)}
              dismiss={item.source === 'chain' && canDismissOnChainSale(item.value) && !dismissal.checking
                ? () => dismissal.confirm(item.value.ref) : undefined} />
          )}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={s.list}
          refreshControl={
            <RefreshControl
              refreshing={ledgers.reading}
              onRefresh={refresh}
            />
          }
          ListEmptyComponent={
            <View style={s.empty}>
              <Text style={s.method}>
                {readError ? 'No history loaded' : 'No transactions found'}
              </Text>
              <Text style={s.note}>
                Completed transactions will appear here
              </Text>
              <Text testID="history-paycode-note" style={s.hint}>
                {historyNote}
              </Text>
            </View>
          }
          ListFooterComponent={
            <View style={s.footer}>
              {!!count && active === 'all' && (
                <Text testID="history-paycode-note" style={s.hint}>
                  {historyNote}
                </Text>
              )}
              {ledgers.chain.more &&
                (active === 'all' || active === 'chain') && (
                  <Action
                    label="Load older on-chain sales"
                    onPress={ledgers.more}
                  />
                )}
              {!!flashRows.length && (
                <Action
                  destructive
                  label={
                    flashRows.length < count
                      ? 'Clear Flash history'
                      : 'Clear History'
                  }
                  onPress={clear}
                />
              )}
            </View>
          }
        />
        <Action label="Back" onPress={() => nav.goBack()} />
        {!!receipt && (
          <Modal
            visible
            animationType="slide"
            presentationStyle="pageSheet"
            onRequestClose={() => select('')}>
            <SafeAreaView style={s.page}>
              <ScrollView contentContainerStyle={s.receipt}>
                <Action label="Close receipt" onPress={() => select('')} />
                <Counterfoil receipt={receipt} />
              </ScrollView>
            </SafeAreaView>
          </Modal>
        )}
      </View>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  page: {flex: 1, backgroundColor: canopy.page},
  body: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  list: {flexGrow: 1, paddingBottom: 8},
  chips: {gap: 5, alignItems: 'center', paddingVertical: 2},
  chipStrip: {flexGrow: 0, flexShrink: 0},
  chipTarget: {minHeight: 44, justifyContent: 'center'},
  chip: {
    minHeight: 29,
    paddingVertical: 3,
    paddingHorizontal: 10,
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 22,
    borderColor: canopy.line,
  },
  active: {backgroundColor: canopy.green, borderColor: canopy.green},
  activeText: {color: canopy.paper},
  chipText: {fontFamily: 'Outfit-SemiBold', fontSize: 13, color: canopy.ink},
  hint: {
    fontFamily: 'Outfit-Regular',
    fontSize: 13,
    color: canopy.muted,
    marginVertical: 10,
  },
  rowSpacing: {marginBottom: 8},
  swipeRow: {marginBottom: 8, borderRadius: 12, overflow: 'hidden'},
  dismissAction: {width: 96, alignItems: 'center', justifyContent: 'center', backgroundColor: '#873e32'},
  dismissLabel: {color: '#fff', fontFamily: 'Outfit-SemiBold', fontSize: 15},
  row: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: canopy.line,
    borderRadius: 12,
    backgroundColor: canopy.paper,
    overflow: 'hidden',
  },
  pressed: {backgroundColor: '#eef2e4'},
  pill: {
    borderRadius: 20,
    paddingVertical: 3,
    paddingHorizontal: 9,
    maxWidth: '100%',
    alignSelf: 'flex-start',
  },
  pillText: {fontFamily: 'Outfit-SemiBold', fontSize: 12},
  rowContent: {paddingVertical: 12, paddingHorizontal: 14, gap: 4, flex: 1},
  first: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
    flexWrap: 'wrap',
  },
  method: {fontFamily: 'Outfit-SemiBold', fontSize: 17, color: canopy.ink},
  amount: {
    fontFamily: 'Outfit-Bold',
    fontSize: 21,
    color: canopy.ink,
    fontVariant: ['tabular-nums'],
  },
  line: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: 8,
    flexWrap: 'wrap',
  },
  status: {fontFamily: 'Outfit-Medium', fontSize: 14, color: canopy.muted},
  time: {
    fontFamily: 'Outfit-Regular',
    fontSize: 13,
    color: canopy.muted,
    fontVariant: ['tabular-nums'],
  },
  note: {fontFamily: 'Outfit-Regular', fontSize: 15, color: canopy.muted},
  notice: {
    padding: 10,
    backgroundColor: '#f5ecd6',
    borderRadius: 8,
    marginVertical: 4,
  },
  empty: {padding: 18, gap: 5},
  footer: {flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10},
  action: {
    minHeight: 44,
    paddingHorizontal: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  actionLabel: {
    fontFamily: 'Outfit-SemiBold',
    fontSize: 15,
    color: canopy.green,
  },
  destructive: {color: '#843f35'},
  receipt: {
    width: '100%',
    maxWidth: 620,
    alignSelf: 'center',
    padding: 18,
    gap: 12,
  },
});
