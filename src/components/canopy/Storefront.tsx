import React, {useEffect, useRef, useState} from 'react';
import {Image, Pressable, StyleSheet, Text, View} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {launchImageLibrary} from 'react-native-image-picker';
import {Icon} from '@rneui/themed';
import {useAppSelector} from '../../store/hooks';
import {selectEventConfig} from '../../store/slices/rewardSlice';
import {canopy} from './Canopy';

const changes = new Set<(key: string, uri: string | null) => void>();

export function Storefront({edit = false, compact = false, counter = false}: {edit?: boolean; compact?: boolean; counter?: boolean}) {
  const {walletId, username} = useAppSelector(state => state.user);
  const event = useAppSelector(selectEventConfig);
  const name = event.eventModeEnabled && event.eventActive && event.eventDisplayName
    ? event.eventDisplayName : username;
  return <MerchantSign key={walletId} storageKey={'flash-pos:storefront:v1:' + walletId}
    name={name || 'Flash POS'} username={username} editable={edit && !!walletId} compact={compact} counter={counter} />;
}

function MerchantSign({storageKey, name, username, editable, compact, counter}: {
  storageKey: string; name: string; username: string; editable: boolean; compact: boolean; counter: boolean;
}) {
  const [photo, setPhoto] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [showSize, setShowSize] = useState(false);
  const choosing = useRef(false);
  const alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    let current = true;
    let changed = false;
    const update = (key: string, uri: string | null) => {
      if (key === storageKey) {changed = true; setPhoto(uri);}
    };
    changes.add(update);
    AsyncStorage.getItem(storageKey).then(uri => {
      if (current && !changed) {setPhoto(uri);}
    }).catch(() => {if (current && editable) {setError('Could not open the saved banner.');}});
    return () => {alive.current = false; current = false; changes.delete(update);};
  }, [storageKey, editable]);

  async function updatePhoto(remove: boolean) {
    if (choosing.current) {return;}
    choosing.current = true;
    setBusy(true);
    setError('');
    try {
      let uri: string | null = null;
      if (!remove) {
        const result = await launchImageLibrary({mediaType:'photo', selectionLimit:1,
          maxWidth:1600, maxHeight:800, quality:0.7, assetRepresentationMode:'compatible', includeBase64:true});
        if (result.didCancel || !alive.current) {return;}
        const asset = result.assets?.[0];
        if (result.errorCode || !asset?.base64 || !asset.type || !['image/jpeg','image/png','image/jpg','image/webp'].includes(asset.type)
            || asset.base64.length > 1500000) {
          setError('Choose a smaller JPG or PNG photo for your banner.');
          return;
        }
        uri = 'data:' + asset.type + ';base64,' + asset.base64;
        await AsyncStorage.setItem(storageKey, uri);
      } else {
        await AsyncStorage.removeItem(storageKey);
      }
      changes.forEach(listener => listener(storageKey, uri));
    } catch {
      if (alive.current) {setError('Could not save this banner. Try choosing the photo again.');}
    } finally {
      choosing.current = false;
      if (alive.current) {setBusy(false);}
    }
  }
  const counterSign = <View accessibilityRole="header" accessible accessibilityLabel={'Pay to ' + name} style={[st.sign, st.counter]}>
      {photo ? <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Image source={{uri:photo}} resizeMode="cover" style={st.fillPhoto}/>
      </View> :
        <Image accessible={false} source={require('./palm.png')} resizeMode="contain" style={[st.palm,{opacity:.45}]}/>}
      <View style={[st.counterName, !!photo && st.photoCopy]}>
        <Icon type="ionicon" name="storefront-outline" size={18} color={photo ? '#fff' : canopy.green}/>
        <Text numberOfLines={1} style={[st.compactTitle, !!photo && st.light]}>{name}</Text>
      </View>
    </View>;
  if (counter) {
    return counterSign;
  }
  if (compact) {
    return <View accessible accessibilityLabel={'Pay to ' + name} style={st.compact}>
      {photo ? <Image source={{uri:photo}} style={st.thumbnail} /> : <Icon type="ionicon" name="storefront-outline" size={19} color={canopy.green} />}
      <Text numberOfLines={1} style={st.compactTitle}>{name}</Text>
    </View>;
  }
  const label = name === username || !username ? 'Flash storefront' : 'Pay to @' + username;
  return <View style={st.wrap}>
    {photo ? counterSign : <View accessible accessibilityRole="header" accessibilityLabel={label + ', ' + name} style={st.sign}>
      <Image accessible={false} source={require('./palm.png')} resizeMode="contain" style={st.palm} />
      <View style={st.emblem}><Icon type="ionicon" name="storefront-outline" color={canopy.green} size={24} /></View>
      <View style={st.copy}><Text style={st.label}>{label}</Text>
        <Text style={st.name}>{name}</Text></View>
    </View>}
    {editable && <View style={st.controls}>
      <Pressable accessibilityRole="button" accessibilityLabel={photo ? 'Change banner' : 'Add storefront banner'} accessibilityState={{disabled:busy}} disabled={busy} style={st.button} onPress={() => updatePhoto(false)}>
        <Icon type="ionicon" name="image-outline" size={16} color={canopy.green} /><Text style={st.action}>{photo ? 'Change banner' : 'Add storefront banner'}</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Banner size guide" accessibilityState={{expanded:showSize}}
        onPress={() => setShowSize(value => !value)} style={st.info}>
        <Icon type="ionicon" name="information-circle-outline" size={21} color={canopy.green}/>
      </Pressable>
      {photo && <Pressable accessibilityRole="button" disabled={busy} style={st.button} onPress={() => updatePhoto(true)}><Text style={st.action}>Remove banner</Text></Pressable>}
    </View>}
    {editable && showSize && <Text accessibilityLiveRegion="polite" style={st.tip}>Best fit: 1600 × 200 px. Keep the subject centered.</Text>}
    {!!error && <Text accessibilityRole="alert" style={st.error}>{error}</Text>}
  </View>;
}

const st=StyleSheet.create({
  counter:{height:46,minHeight:46,paddingVertical:0,paddingHorizontal:0,marginVertical:4},
  counterName:{flexDirection:'row',alignItems:'center',gap:8,maxWidth:'92%',marginHorizontal:12,paddingHorizontal:4,borderRadius:8},
  wrap:{marginVertical:6},sign:{minHeight:64, flexDirection:'row',alignItems:'center',gap:12,paddingHorizontal:16,paddingVertical:10,
    backgroundColor:'#ebefdb',borderRadius:15,overflow:'hidden',borderColor:'#cbd5bb',borderWidth:1},
  palm:{position:'absolute',right:-18,bottom:-28,height:120,width:160,opacity:.55},
  fillPhoto:{flex:1,width:'100%'},
  emblem:{width:40,height:40,borderRadius:13,alignItems:'center',justifyContent:'center',backgroundColor:'#f6f7e8',borderWidth:1,borderColor:'#b8c7a6'},
  copy:{flexShrink:1},photoCopy:{backgroundColor:'rgba(8,29,20,0.79)',paddingHorizontal:10,paddingVertical:4,borderRadius:9},label:{fontFamily:'Outfit-SemiBold',fontSize:11,color:'#416044',textTransform:'uppercase',letterSpacing:1.1},
  name:{fontFamily:'Outfit-Bold',fontSize:23,lineHeight:28,color:canopy.ink},light:{color:'#fffff1'},
  controls:{flexDirection:'row',alignItems:'center',flexWrap:'wrap',gap:8},button:{minHeight:44,alignItems:'center',justifyContent:'center',gap:6,flexDirection:'row',paddingHorizontal:8},
  info:{width:44,height:44,alignItems:'center',justifyContent:'center'},
  tip:{alignSelf:'flex-start',borderRadius:8,paddingHorizontal:10,paddingVertical:6,backgroundColor:'#ebefdb',fontFamily:'Outfit-Regular',fontSize:14,color:canopy.ink},
  action:{fontFamily:'Outfit-SemiBold',color:canopy.green,fontSize:15},error:{color:'#8b342d',fontSize:15},
  compact:{flexDirection:'row',gap:7,alignItems:'center',flexShrink:1},thumbnail:{width:27,height:27,borderRadius:8},
  compactTitle:{fontFamily:'Outfit-SemiBold',color:canopy.ink,fontSize:18,flexShrink:1},
});
