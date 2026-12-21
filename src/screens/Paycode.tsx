import React, {useState} from 'react';
import {bech32} from 'bech32';
import {ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import {usePrint} from '../hooks';
import {PrimaryButton} from '../components';
import {Storefront} from '../components/canopy/Storefront';
import {canopy} from '../components/canopy/Canopy';
import {useAppSelector} from '../store/hooks';
import Logo from '../assets/icons/logo.png';
import {FLASH_LN_ADDRESS_URL, FLASH_LN_ADDRESS} from '@env';

global.Buffer = require('buffer').Buffer;

type QRNode = {toDataURL(callback: (image: string) => void): void};

const Paycode = () => {
  const {printPaycode} = usePrint();
  const {username} = useAppSelector(state => state.user);
  const {width} = useWindowDimensions();
  const qrSize = Math.min(288, Math.max(108, width - 120));
  const [qrNode, setQRNode] = useState<QRNode | null>(null);
  const lnurl = bech32.encode(
    'lnurl',
    bech32.toWords(
      Buffer.from(
        `${FLASH_LN_ADDRESS_URL}/.well-known/lnurlp/${username}`,
        'utf8',
      ),
    ),
    1500,
  );
  const qrCode = `${FLASH_LN_ADDRESS_URL}/${username}?lightning=${lnurl}`;

  return (
    <ScrollView style={styles.page} contentContainerStyle={styles.scroll}>
      <View style={styles.column}>
        <View style={styles.sign}>
          <Storefront />
          <View style={styles.codePaper}>
            <View style={styles.quietZone}>
              <QRCode
                key={qrCode}
                size={qrSize}
                value={qrCode}
                quietZone={16}
                backgroundColor="white"
                color="#101c15"
                logoBackgroundColor="white"
                logo={Logo}
                logoSize={Math.round(qrSize * 0.16)}
                logoBorderRadius={6}
                getRef={setQRNode}
              />
            </View>
          </View>
          <View style={styles.stub}>
            <Text style={styles.kicker}>Scan to pay with Lightning</Text>
            <Text accessibilityRole="header" style={styles.title}>{`Pay ${username}@${FLASH_LN_ADDRESS}`}</Text>
          </View>
        </View>
        <PrimaryButton icon="print" btnText="Print pay code" disabled={!qrNode}
          onPress={() => qrNode?.toDataURL(image => {if (image) {void printPaycode(image);}})} />
        <Text style={styles.help}>
          Having trouble scanning this QR code with your wallet? Use your phone’s camera to open it and create a fresh Lightning invoice.
        </Text>
        <Text testID="paycode-history-note" style={styles.help}>
          Payments to this QR code are credited to your Flash account and appear in the Flash app. They are not listed in this app's Transaction History.
        </Text>
      </View>
    </ScrollView>
  );
};
const styles = StyleSheet.create({
  page: {flex: 1, backgroundColor: canopy.page},
  scroll: {alignItems: 'center', padding: 18, paddingBottom: 32},
  column: {width: '100%', maxWidth: 460, gap: 16},
  sign: {borderWidth: 1, borderColor: canopy.line, borderRadius: 22, borderBottomLeftRadius: 7, overflow: 'hidden', backgroundColor: canopy.paper},
  kicker: {fontFamily: 'Outfit-SemiBold', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1.2, color: canopy.muted},
  title: {fontFamily: 'Outfit-SemiBold', fontSize: 21, lineHeight: 27, color: canopy.ink},
  codePaper: {alignItems: 'center', paddingVertical: 16, backgroundColor: '#fff'},
  quietZone: {backgroundColor: '#fff', padding: 4},
  stub: {paddingVertical: 14, paddingHorizontal: 18, borderTopWidth: 1, borderColor: canopy.line},
  help: {fontFamily: 'Outfit-Regular', fontSize: 14, lineHeight: 20, color: canopy.muted},
});

export default Paycode;
