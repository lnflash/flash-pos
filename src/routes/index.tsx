import React from 'react';
import {NavigationContainer} from '@react-navigation/native';
import {createStackNavigator} from '@react-navigation/stack';

// screens
import {HomeTabs} from './HomeTabs';
import {
  Auth,
  FlashcardBalance,
  Invoice,
  Paycode,
  Rewards,
  RewardsSettings,
  RewardsSuccess,
  Success,
  TransactionHistory,
  RegisteredRewardCards,
  EventSettings,
  CashuCardBalance,
  CashuCardCharge,
  CashuCardDebug,
  CashuCardSpend,
  CashuCardTopUp,
  ChargeAnimationPreview,
  RefusalLog,
} from '../screens';

// hooks
import {useAppSelector} from '../store/hooks';

// store
import {Storefront} from '../components/canopy/Storefront';
import {OnChainCheckout, OnChainHistory} from '../screens/OnChainCheckout';
import {isRewardsEnabled} from '../utils/featureFlags';

// navigation
import {navigationRef} from '../navigation/navigationRef';

const Stack = createStackNavigator<RootStackType>();

const storefrontTitle = () => <Storefront compact />;

const Root = () => {
  const {username} = useAppSelector(state => state.user);
  const rewardsFeatureEnabled = isRewardsEnabled();

  const initialRouteName = username ? 'Home' : 'Auth';

  return (
    <Stack.Navigator
      initialRouteName={initialRouteName}
      detachInactiveScreens={false}
      screenOptions={{
        headerShadowVisible: false,
        headerTitle: storefrontTitle,
        headerTitleStyle: {fontFamily: 'Outfit-Bold'},
        headerTitleAlign: 'center',
        headerBackTitle: 'Back',
        headerBackTitleStyle: {fontFamily: 'Outfit-Regular', color: '#000'},
        headerTintColor: '#000',
      }}>
      <Stack.Screen
        name="Auth"
        component={Auth}
        options={{headerShown: false}}
      />
      <Stack.Screen
        name="Home"
        component={HomeTabs}
        options={{headerShown: false}}
      />
      <Stack.Screen name="Invoice" component={Invoice} />
      <Stack.Screen name="OnChainCheckout" component={OnChainCheckout} options={{headerTitle: 'Bitcoin on-chain'}} />
      <Stack.Screen name="OnChainHistory" component={OnChainHistory} options={{headerTitle: 'On-chain sales'}} />
      {rewardsFeatureEnabled && (
        <Stack.Screen
          name="Rewards"
          component={Rewards}
          options={{headerShown: false}}
        />
      )}
      {/* The card charge hands over on a frame identical to this screen's
          first one, so that swap must not animate. */}
      <Stack.Screen
        name="Success"
        component={Success}
        options={({route}) => ({
          headerShown: false,
          animation: route.params?.handoff ? 'none' : 'default',
        })}
      />
      {rewardsFeatureEnabled && (
        <Stack.Screen
          name="RewardsSuccess"
          component={RewardsSuccess}
          options={{headerShown: false}}
        />
      )}
      <Stack.Screen
        name="FlashcardBalance"
        component={FlashcardBalance}
        options={{
          headerShown: true,
          headerTitle: 'Flashcard Balance',
          animation: 'fade_from_bottom',
        }}
      />
      {/* A Flashcard v2 tapped on the keypad: the balance the card itself
          reports (ENG-628). The v1 BoltCard tap lands on FlashcardBalance. */}
      <Stack.Screen
        name="CashuCardBalance"
        component={CashuCardBalance}
        options={{
          headerShown: true,
          headerTitle: 'Card Balance',
          animation: 'fade_from_bottom',
        }}
      />
      {/* ENG-853: top up the card the balance read, at its own mint. */}
      <Stack.Screen
        name="CashuCardTopUp"
        component={CashuCardTopUp}
        options={{
          headerShown: true,
          headerTitle: 'Top up',
          animation: 'fade_from_bottom',
        }}
      />
      {/* ENG-701: offline card refusals, for the operator. Production, like
          the Settings row that reaches it. */}
      <Stack.Screen
        name="RefusalLog"
        component={RefusalLog}
        options={{
          headerShown: true,
          headerTitle: 'Card refusals',
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name="TransactionHistory"
        component={TransactionHistory}
        options={{
          headerShown: false,
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name="RewardsSettings"
        component={RewardsSettings}
        options={{
          headerShown: false,
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name="Paycode"
        component={Paycode}
        options={{
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name="RegisteredRewardCards"
        component={RegisteredRewardCards}
        options={{
          headerShown: false,
          animation: 'slide_from_right',
        }}
      />
      <Stack.Screen
        name="EventSettings"
        component={EventSettings}
        options={{
          headerShown: false,
          animation: 'slide_from_right',
        }}
      />
      {/* Cashu card bring-up harness. Dev builds only — it is a hardware
          debugging tool, not merchant-facing. */}
      {__DEV__ && (
        <Stack.Screen
          name="CashuCardDebug"
          component={CashuCardDebug}
          options={{
            headerTitle: 'eCash card',
            animation: 'slide_from_right',
          }}
        />
      )}
      {/* Production: the merchant's tap-to-charge flow off the invoice
          screen. Amount comes from the keypad via redux. */}
      <Stack.Screen
        name="CashuCardCharge"
        component={CashuCardCharge}
        options={{
          // The screen draws its own header so the finale's green can flood
          // over it.
          headerShown: false,
          animation: 'slide_from_right',
        }}
      />
      {/* DEV ONLY: replays the charge choreography without a card. Same
          __DEV__ pairing as the Settings row that reaches it. */}
      {__DEV__ && (
        <Stack.Screen
          name="ChargeAnimationPreview"
          component={ChargeAnimationPreview}
          options={{
            headerShown: false,
            animation: 'slide_from_right',
          }}
        />
      )}
      {/* Cashu card spend harness. Moves money and belongs in dev builds
          only — same __DEV__ pairing as the row that reaches it. */}
      {__DEV__ && (
        <Stack.Screen
          name="CashuCardSpend"
          component={CashuCardSpend}
          options={{
            headerTitle: 'eCash card spend',
            animation: 'slide_from_right',
          }}
        />
      )}
    </Stack.Navigator>
  );
};

const Layout = () => {
  return (
    <NavigationContainer ref={navigationRef}>
      <Root />
    </NavigationContainer>
  );
};

export default Layout;
export {navigationRef};
