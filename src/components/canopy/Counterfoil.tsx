import React, {createContext, useContext, useRef, useState} from 'react';
import {Alert, NativeModules, Platform, Pressable, StyleSheet, Text, View} from 'react-native';
import RNPrint from 'react-native-print';
import {canopy, ReceiptLine, ReceiptPaper} from './Canopy';
import {receiptLines, type CounterfoilReceipt} from '../../utils/counterfoil';
import {receiptHTML} from '../../utils/counterfoilPrint';

export const ReceiptMerchant = createContext('');
export const useReceiptMerchant = () => useContext(ReceiptMerchant);

async function printReceipt(r: CounterfoilReceipt) {
  const printer = NativeModules.PrinterModule;
  if (Platform.OS === 'android' && await printer?.isReceiptPrinterConnected?.()) {
    // Transfer the entire job in one native call; another render cannot interleave lines.
    const clean = (s: string) => s.replace(/[\u0000-\u001f\u007f]/g, ' ');
    await printer.printMerchantReceipt(clean(r.merchant || 'Flash POS'), clean(r.status),
      clean(r.amount), receiptLines(r).map(([k,v]) => clean(k) + '  ' + clean(v)).join('\n'));
  } else {
    await RNPrint.print({html: receiptHTML(r), jobName: 'Flash POS receipt'});
  }
}

export function Counterfoil({receipt, children}: {receipt: CounterfoilReceipt; children?: React.ReactNode}) {
  const busy = useRef(false);
  const [printing, setPrinting] = useState(false);
  async function print() {
    if (busy.current) {return;}
    busy.current = true;
    setPrinting(true);
    try {await printReceipt(receipt);}
    catch (err) {
      if (!/cancel/i.test(String(err))) {Alert.alert('Could not print', 'Check the selected printer and try again.');}
    } finally {busy.current = false;setPrinting(false);}
  }
  return <View style={styles.wrap}><ReceiptPaper paid={receipt.paid}>
    {!!receipt.merchant && <Text style={styles.merchant}>{receipt.merchant}</Text>}
    <Text style={styles.status}>{receipt.status}</Text>
    <Text testID="receipt-total" accessibilityRole="header" style={styles.total}>{receipt.amount}</Text>
    {receiptLines(receipt).map(([label,value]) => <ReceiptLine key={label} label={label} value={value} />)}
    {children}
  </ReceiptPaper><Pressable accessibilityRole="button" disabled={printing} onPress={print} style={styles.print}>
    <Text style={styles.printLabel}>{printing ? 'Opening printer…' : 'Print receipt'}</Text>
  </Pressable></View>;
}
const styles = StyleSheet.create({
  wrap: {gap: 12}, merchant: {fontFamily:'Outfit-SemiBold',color:canopy.ink,fontSize:21},
  status: {alignSelf:'flex-start',fontFamily:'Outfit-SemiBold',color:canopy.green,fontSize:15},
  total: {fontFamily:'Outfit-Bold',color:canopy.ink,fontSize:36,fontVariant:['tabular-nums']},
  print: {minHeight:46,alignItems:'center',justifyContent:'center',borderWidth:1,borderColor:canopy.green,borderRadius:16,backgroundColor:canopy.paper},
  printLabel: {fontFamily:'Outfit-SemiBold',fontSize:17,color:canopy.ink},
});
