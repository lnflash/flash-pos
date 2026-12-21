import React from 'react';
import {Image, Pressable, StyleSheet, View} from 'react-native';
import Svg, {Path} from 'react-native-svg';
import {canopy} from '../canopy/Canopy';
import {toastShow} from '../../utils/toast';

type Props = {
  lightningHint?: string; hasAmount: boolean; busy: boolean; chainAvailable: boolean; chainBelowMinimum: boolean; signet?: boolean;
  onLightning(): void; onChain(): void; onCard(): void;
};
export default function PaymentMethods(p: Props) {
  const methods = [
    {id:'lightning', title:'Lightning QR', image:undefined, press:p.onLightning},
    {id:'cashu', title:'Cashu Card', image:require('./assets/cashu-card.png'), press:p.onCard},
    {id:'chain', title:p.signet ? 'Bitcoin signet' : 'Bitcoin on-chain', image:require('./assets/bitcoin.png'), press:p.onChain},
  ];
  return <View style={styles.tray} testID="keypad-payment-methods">{methods.map(method => {
    const reason = !p.hasAmount ? 'Enter an amount first.' : method.id === 'lightning' ? p.lightningHint : method.id !== 'chain' ? '' :
      p.chainBelowMinimum ? 'Bitcoin on-chain starts at 5,000 sats.' : !p.chainAvailable ? 'On-chain is unavailable for this account.' : '';
    return <Pressable key={method.id} testID={'keypad-method-' + method.id}
      accessibilityRole="button" accessibilityLabel={method.title} accessibilityHint={reason || 'Choose this payment method'}
      accessibilityState={{disabled: !!reason || p.busy}}
      disabled={p.busy || (method.id === 'lightning' && !!reason)} onPress={() => {if (reason) toastShow({message:reason}); else method.press();}}
      onLongPress={() => toastShow({message:reason ? method.title + ' · ' + reason : method.title})}
      style={({pressed})=>[styles.method,pressed && styles.pressed]}>
      <View accessible={false} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden style={[styles.glyph,(!!reason || p.busy) && styles.dim]}>
        {method.image ? <Image accessible={false} resizeMode="contain" source={method.image} style={styles.icon}/> :
          <Svg width={32} height={32} viewBox="0 0 24 24"><Path fill="#6943bd" d="M14.7 1.4 3 13.8h7.7L9.3 22.6 21 10.2h-7.7z"/></Svg>}
      </View>
    </Pressable>;
  })}</View>;
}
const styles=StyleSheet.create({
  tray:{height:56,alignSelf:'center',width:'88%',maxWidth:410,flexDirection:'row',alignItems:'center',
    borderRadius:21,backgroundColor:canopy.paper,borderColor:canopy.line,borderWidth:1,paddingHorizontal:4},
  method:{height:48,flex:1,alignItems:'center',justifyContent:'center',borderRadius:16},
  glyph:{width:42,height:38,justifyContent:'center',alignItems:'center'},icon:{width:35,height:31},
  dim:{opacity:.38},pressed:{backgroundColor:'#e9efdf'},
});
