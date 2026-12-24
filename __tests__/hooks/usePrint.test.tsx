import React from 'react';
import {NativeModules, Platform} from 'react-native';
import {render, fireEvent, waitFor} from '@testing-library/react-native';
import RNPrint from 'react-native-print';
import {Counterfoil} from '../../src/components/canopy/Counterfoil';
import {receiptHTML} from '../../src/utils/counterfoilPrint';
import {receiptLines, transactionReceipt} from '../../src/utils/counterfoil';

const transaction: TransactionData = {
  id:'sale-a', timestamp:'2026-11-24T17:00:00Z', transactionType:'lightning', paymentMethod:'lightning',
  amount:{satAmount:800, displayAmount:'8.00', currency:{id:'USD',symbol:'$',name:'Dollar',flag:'',fractionDigits:2}, isPrimaryAmountSats:false},
  merchant:{username:'Demo café'}, invoice:{paymentHash:'hash',paymentSecret:'hidden',paymentRequest:'internal'},
  memo:'Tea & <milk>',status:'completed',
};

it('renders saved fields, a signed refund, and an escaped printable note', () => {
  const r = transactionReceipt({...transaction, transactionType:'refund',refundOf:'original'});
  const html = receiptHTML(r);
  expect(html).toContain('Refund completed');
  expect(html).toContain('$ -8.00 USD');
  expect(html).toContain('-800 sats');
  expect(html).toContain('Tea &amp; &lt;milk&gt;');
  expect(html).not.toContain('hidden');
  expect(receiptLines(r)).toContainEqual(['Original receipt', expect.any(String)]);
  expect(r.reference).toBe(transactionReceipt(transaction).reference);
});

it('prints from the saved receipt on devices with a system print sheet', async () => {
  const receipt = transactionReceipt(transaction);
  const ui = render(<Counterfoil receipt={receipt}/>);
  expect(ui.getByText('$ 8.00 USD')).toBeTruthy();
  fireEvent.press(ui.getByText('Print receipt'));
  await waitFor(() => expect(RNPrint.print).toHaveBeenCalledWith({html:receiptHTML(receipt), jobName:'Flash POS receipt'}));
});

it('uses the connected Android receipt printer for the same record', async () => {
  const os = Platform.OS;
  const prev = NativeModules.PrinterModule;
  try {
    Platform.OS = 'android';
    const printer = {isReceiptPrinterConnected:jest.fn().mockResolvedValue(true),printMerchantReceipt:jest.fn().mockResolvedValue(true)};
    NativeModules.PrinterModule = printer;
    const ui = render(<Counterfoil receipt={transactionReceipt(transaction)}/>);
    fireEvent.press(ui.getByText('Print receipt'));
    await waitFor(() => expect(printer.printMerchantReceipt).toHaveBeenCalledWith('Demo café','Paid','$ 8.00 USD',expect.stringContaining('Bitcoin amount  800 sats')));
  } finally {Platform.OS = os; NativeModules.PrinterModule = prev;}
});
