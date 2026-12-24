import React, {useCallback, useState} from 'react';
import {Keyboard, Modal, Pressable, StyleSheet, ViewStyle} from 'react-native';
import styled from 'styled-components/native';
import Icon from 'react-native-vector-icons/FontAwesome6';

// store
import {useNoteDictation} from '../../hooks/useNoteDictation';
import {PrimaryButton} from '../buttons';
import {setMemo} from '../../store/slices/amountSlice';

// hooks
import {useAppDispatch, useAppSelector} from '../../store/hooks';

type Props = {
  btnStyle?: ViewStyle;
  compact?: boolean;
};

const Note: React.FC<Props> = ({btnStyle, compact = false}) => {
  const dispatch = useAppDispatch();
  const {memo} = useAppSelector(state => state.amount);

  const [note, setNote] = useState('');
  const [visible, setVisible] = useState(false);

  const append = useCallback((text: string) => {
    setNote(current =>
      current && !/\s$/.test(current) ? current + ' ' + text : current + text,
    );
  }, []);
  const voice = useNoteDictation(append);
  function open() {
    voice.cancel();
    setNote(memo || '');
    setVisible(true);
  }
  function close() {
    voice.cancel();
    setVisible(false);
  }

  const listening = voice.phase === 'listening';
  const micLabel = {
    idle: 'Dictate note',
    preparing: 'Preparing microphone…',
    listening: 'Stop dictation',
    finishing: 'Finishing…',
  }[voice.phase];

  return (
    <Wrapper>
      {compact ? <Pressable accessibilityRole="button" accessibilityLabel={memo ? 'Edit note' : 'Add note'}
        style={{height:44, maxWidth:'85%',flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6}}
        onPress={open}><Icon name="pencil" size={13} solid color="#456251"/>
        <BtnText numberOfLines={1} style={{fontSize:15,color:'#456251',flexShrink:1}}>{memo || 'Add note'}</BtnText>
      </Pressable> : memo ? (
        <NoteWrapper>
          <NoteText numberOfLines={1}>
            Note:{' '}
            <NoteText font="Outfit-Regular" size={13}>
              {memo}
            </NoteText>
          </NoteText>
          <EditBtn
            accessibilityRole="button"
            accessibilityLabel="Edit note"
            onPress={open}>
            <Icon name={'pencil'} size={15} solid />
          </EditBtn>
        </NoteWrapper>
      ) : (
        <Btn style={btnStyle} onPress={open}>
          <BtnText>Add note</BtnText>
          <Icon name={'pencil'} size={15} solid />
        </Btn>
      )}
      <Modal
        animationType="slide"
        transparent={true}
        visible={visible}
        onRequestClose={close}>
        <Backdrop>
          <Pressable
            style={StyleSheet.absoluteFill}
            accessibilityLabel="Close note"
            onPress={close}
          />
          <ModalView>
            <RowWrapper>
              <Close />
              <Title>Note</Title>
              <Close accessibilityLabel="Cancel note" onPress={close}>
                <Icon name={'xmark'} size={30} solid />
              </Close>
            </RowWrapper>
            <Input
              value={note}
              onChangeText={setNote}
              placeholder="Add note"
              multiline
            />
            <MicrophoneRow>
              <MicButton
                accessibilityRole="button"
                accessibilityLabel={micLabel}
                disabled={
                  voice.phase === 'finishing' || voice.phase === 'preparing'
                }
                onPress={() => {
                  Keyboard.dismiss();
                  if (listening) {
                    voice.stop();
                  } else {
                    void voice.start();
                  }
                }}>
                <Icon
                  name={listening ? 'stop' : 'microphone'}
                  color="#005941"
                  size={18}
                  solid
                />
                <MicText>{micLabel}</MicText>
              </MicButton>
              {voice.phase !== 'idle' && (
                <CancelDictation
                  accessibilityRole="button"
                  onPress={voice.cancel}>
                  <MicText>Cancel dictation</MicText>
                </CancelDictation>
              )}
            </MicrophoneRow>
            {!!(voice.message || voice.partial) && (
              <Feedback accessibilityLiveRegion="polite">
                {voice.message || voice.partial}
              </Feedback>
            )}
            <PrimaryButton
              disabled={voice.phase !== 'idle'}
              btnText="Confirm"
              onPress={() => {
                dispatch(setMemo(note));
                setVisible(false);
              }}
            />
          </ModalView>
        </Backdrop>
      </Modal>
    </Wrapper>
  );
};

export default Note;

const Wrapper = styled.View`
  align-items: center;
`;

const Btn = styled.TouchableOpacity`
  flex-direction: row;
  align-items: center;
  background-color: #f0f0f0;
  border: 1px solid #000;
  border-radius: 10px;
  padding-vertical: 5px;
  padding-horizontal: 10px;
`;

const BtnText = styled.Text`
  font-size: 12px;
  font-family: 'Outfit-SemiBold';
  margin-right: 10px;
  margin-top: 3px;
`;

const Backdrop = styled.View`
  flex: 1;
  justify-content: flex-end;
  background-color: rgba(0, 0, 0, 0.5);
`;

const ModalView = styled.View`
  height: 80%;
  flex-shrink: 1;
  background-color: #fff;
  border-top-left-radius: 20px;
  border-top-right-radius: 20px;
  overflow: hidden;
  padding-bottom: 20px;
  padding-horizontal: 10px;
`;

const RowWrapper = styled.View`
  flex-direction: row;
  justify-content: space-between;
  align-items: center;
`;

const Title = styled.Text`
  font-size: 16px;
  font-family: 'Outfit-Bold';
  align-items: center;
`;

const Close = styled.TouchableOpacity`
  padding: 10px;
`;

const Input = styled.TextInput`
  font-size: 14px;
  font-family: 'Outfit-SemiBold';
  flex: 1;
  margin-bottom: 20px;
  border: 1px solid #000;
  border-radius: 10px;
  background-color: #f0f0f0;
  text-align-vertical: top;
  padding-horizontal: 5px;
`;

const NoteWrapper = styled.View`
  flex-direction: row;
  justify-content: center;
  align-items: center;
  margin-horizontal: 30px;
`;

const NoteText = styled.Text<{font?: string; size?: number}>`
  font-size: ${({size}) => size || 14}px;
  font-family: ${({font}) => font || 'Outfit-SemiBold'};
  margin-left: 25px;
`;

const EditBtn = styled.TouchableOpacity`
  padding: 10px;
`;

const MicrophoneRow = styled.View`
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  margin-bottom: 12px;
`;
const MicButton = styled.TouchableOpacity`
  min-height: 44px;
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 8px;
  border-radius: 22px;
  background-color: #e0f3e8;
  padding-horizontal: 16px;
`;
const MicText = styled.Text`
  font-family: 'Outfit-SemiBold';
  font-size: 15px;
  color: #005941;
`;
const CancelDictation = styled.TouchableOpacity`
  padding-horizontal: 12px;
  min-height: 44px;
  justify-content: center;
`;
const Feedback = styled.Text`
  font-size: 14px;
  font-family: 'Outfit-Regular';
  color: #36554a;
  margin-bottom: 10px;
`;
