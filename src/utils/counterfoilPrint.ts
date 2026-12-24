import {receiptLines, type CounterfoilReceipt} from './counterfoil';

export function escapeReceiptText(text: string) {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function receiptHTML(receipt: CounterfoilReceipt) {
  const escape = escapeReceiptText;
  const rows = receiptLines(receipt).map(([key, value]) =>
    '<div class="line"><dt>' + escape(key) + '</dt><dd>' + escape(value) + '</dd></div>').join('');
  return '<!doctype html><html><head><meta charset="utf-8"><title>Flash POS receipt</title><style>' +
    '@page{margin:8mm}*{box-sizing:border-box}body{margin:0;color:#172a20;background:white;font:14px Arial,sans-serif}' +
    'article{max-width:108mm;margin:auto;padding:5mm 2mm;border-top:3px solid #172a20;overflow-wrap:anywhere}' +
    'header{display:flex;justify-content:space-between;gap:8px;align-items:center}.brand,footer{font-size:10px;font-weight:700;letter-spacing:1.4px}' +
    '.stamp{border:2px double currentColor;border-radius:20px;padding:3px 9px;font-weight:bold}h1{font-size:19px;margin:7mm 0 2mm}.total{font-size:30px;font-weight:700;margin:0 0 5mm}' +
    'dl{margin:0;border-block:1px dashed #607365;padding:3mm 0}.line{display:flex;justify-content:space-between;gap:8px;padding:2mm 0;break-inside:avoid}' +
    'dt{flex:0 0 42%}dd{margin:0;text-align:right;font-weight:600;white-space:pre-wrap;min-width:0}footer{text-align:center;padding:4mm 0}' +
    '@media(max-width:90mm){body{font-size:12px}article{padding:3mm 0}h1{font-size:17px}.total{font-size:25px}}' +
    '</style></head><body><article><header><span class="brand">FLASH POS</span><span class="stamp">' +
    escape(receipt.status) + '</span></header><h1>' + escape(receipt.merchant || 'Merchant receipt') +
    '</h1><p class="total">' + escape(receipt.amount) + '</p><dl>' + rows +
    '</dl><footer>MERCHANT RECEIPT</footer></article></body></html>';
}
