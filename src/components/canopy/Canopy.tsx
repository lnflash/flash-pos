import React from 'react';
import {Image, StyleSheet, Text, View} from 'react-native';
import Svg, {Circle, Path, Pattern, Rect, Defs} from 'react-native-svg';

import {canopy} from './palette';
export {canopy} from './palette';

const palm = require('./palm.png');
export function CanopyBanner({label, value, detail, testID, hint}: {
  label: string; value: string; detail?: string; testID?: string; hint?: string;
}) {
  return <View accessible accessibilityLabel={label + ' · ' + value + (detail ? '. ' + detail : '')} accessibilityHint={hint} style={styles.banner}>
    <Image accessible={false} source={palm} resizeMode="contain" style={styles.frond} />
    <View pointerEvents="none" style={styles.keyline} />
    <Text style={styles.overline}>{label}</Text>
    <Text testID={testID} accessibilityHint={hint} style={styles.value}>{value}</Text>
    {!!detail && <Text style={styles.sub}>{detail}</Text>}
  </View>;
}

export function ReceiptPaper({children, paid = false, dark = false}: {children: React.ReactNode; paid?: boolean; dark?: boolean}) {
  const paper = dark ? '#173529' : canopy.paper;
  return <View style={styles.ticket}>
    <View style={[styles.paper, {backgroundColor: paper}]}>
      <View style={styles.stub}><Text style={[styles.stubLabel, dark && styles.light]}>Merchant receipt</Text>
        {paid && <Svg accessible={false} width={36} height={36} viewBox="0 0 40 40">
          <Circle cx={20} cy={20} r={18} stroke="#688761" fill="#d4e3aa" />
          <Circle cx={20} cy={20} r={15} stroke="#698662" strokeDasharray="1 2" fill="none" />
          <Path d="m12 20 5 5 11-12" stroke="#265b39" strokeWidth={2.5} fill="none"/>
        </Svg>}
      </View>{children}
    </View>
    <Svg accessible={false} width="100%" height={6}><Defs><Pattern id="tear" width={12} height={6} patternUnits="userSpaceOnUse">
      <Path d="M0 0h12L6 6z" fill={paper}/></Pattern></Defs><Rect width="100%" height={6} fill="url(#tear)"/></Svg>
  </View>;
}

const styles = StyleSheet.create({
  banner: {overflow:'hidden', backgroundColor:'#173c2a', padding:20, gap:6, borderRadius:18, borderBottomLeftRadius:5, borderWidth:1, borderColor:'#556a4c'},
  frond: {position:'absolute', width:'50%', right:-20, height:'160%', bottom:-18, opacity:.82},
  keyline: {...StyleSheet.absoluteFillObject, top:5, right:5, bottom:5, left:5, borderRadius:13, borderBottomLeftRadius:3, borderColor:'#aebf864d', borderWidth:1},
  overline: {fontFamily:'Outfit-SemiBold', fontSize:12, color:canopy.leaf, textTransform:'uppercase', letterSpacing:1},
  value: {fontFamily:'Outfit-SemiBold', fontSize:34, color:'#fffef4', letterSpacing:-1, fontVariant:['tabular-nums'], maxWidth:'88%'},
  sub: {fontFamily:'Outfit-Regular', fontSize:14, color:'#f0f3df'},
  ticket:{alignSelf:'stretch'}, paper:{padding:18,gap:10,borderTopWidth:2,borderColor:'#708767'},
  stub:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',borderBottomWidth:1,borderStyle:'dashed',borderColor:'#a7b29a',paddingBottom:9},
  stubLabel:{fontFamily:'Outfit-SemiBold',fontSize:13,color:canopy.muted,letterSpacing:.9,textTransform:'uppercase'},light:{color:canopy.leaf},
});

export function ReceiptLine({label, value}: {label: string; value: string}) {
  return <View accessible accessibilityLabel={label + ' · ' + value} style={lineStyles.row}>
    <Text style={lineStyles.label}>{label}</Text><Text style={lineStyles.value}>{value}</Text>
  </View>;
}
const lineStyles = StyleSheet.create({
  row: {flexDirection:'row',alignItems:'baseline',justifyContent:'space-between',flexWrap:'wrap',gap:6,paddingVertical:9,borderBottomWidth:StyleSheet.hairlineWidth,borderColor:canopy.line},
  label: {fontFamily:'Outfit-Regular',color:canopy.muted,fontSize:16},
  value: {fontFamily:'Outfit-SemiBold',color:canopy.ink,fontSize:16,fontVariant:['tabular-nums']},
});
