import RNPrint from 'react-native-print';
import {useAppSelector} from '../store/hooks';
import {FLASH_LN_ADDRESS} from '@env';
import {escapeReceiptText} from '../utils/counterfoilPrint';

const usePrint = () => {
  const {username} = useAppSelector(state => state.user);
  const printPaycode = async (image?: string) => {
    await RNPrint.print({
      html: `
        <div style="display: flex; flex-direction: column; align-items: center; padding-horizontal: 100">
          <p style="font-size: 22px; text-align: center; color: #000; font-weight: bold; margin: 0; margin-bottom: 10px">
            Pay to 
            <br/>
            ${escapeReceiptText(username)}@${escapeReceiptText(FLASH_LN_ADDRESS)}
          <p style="font-size: 18px; text-align: center; color: #000; margin: 0; margin-bottom: 10px">
            Display this static QR code online or in person to 
            allow anybody to pay ${escapeReceiptText(username.toLowerCase())}.
          </p> 
          <img src="data:image/png;base64, ${image}" style="width: 150px; height: 150px" />
          <p style="font-size: 16px; text-align: center; color: #939998; margin: 0; margin-top: 10px">
            Having trouble scanning this QR code with your wallet? Some wallets do
            not support printed QR codes like this one. Scan with the camera app on
            your phone to be taken to a webpage where you can create a fresh invoice
            for paying from any Lightning wallet.
          </p>
        </div>
      `,
    });
  };

  return {printPaycode};
};

export default usePrint;
