import React from 'react';
import {act, render, fireEvent, waitFor} from '@testing-library/react-native';
import {
  DeviceEventEmitter,
  NativeModules,
  PermissionsAndroid,
  Platform,
} from 'react-native';
import Note from '../../src/components/modals/Note';

const mockDispatch = jest.fn();
let mockMemo = '';
jest.mock('../../src/store/hooks', () => ({
  useAppDispatch: () => mockDispatch,
  useAppSelector: (select: (state: {amount: {memo: string}}) => unknown) =>
    select({amount: {memo: mockMemo}}),
}));

const native = {
  capability: jest.fn(),
  requestPermission: jest.fn(),
  addListener: jest.fn(),
  removeListeners: jest.fn(),
  start: jest.fn(),
  stop: jest.fn(),
  abort: jest.fn(),
};

function emit(id: string, type: string, text?: string) {
  act(() => {
    DeviceEventEmitter.emit('NoteDictationEvent', {sessionId: id, type, text});
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  NativeModules.NoteDictation = native;
  mockMemo = '';
  native.capability.mockResolvedValue(true);
  native.requestPermission.mockResolvedValue('granted');
  jest.spyOn(PermissionsAndroid, 'request').mockResolvedValue('granted');
});
afterEach(() => {
  delete NativeModules.NoteDictation;
  jest.restoreAllMocks();
});

test('dictation appends once and only Confirm saves the edited note, including spoken prices', async () => {
  const ui = render(<Note />);
  fireEvent.press(ui.getByText('Add note'));
  const input = ui.getByPlaceholderText('Add note');
  fireEvent.changeText(input, 'Deposit:');
  fireEvent.press(ui.getByLabelText('Dictate note'));
  await waitFor(() => expect(native.start).toHaveBeenCalledTimes(1));
  const id = native.start.mock.calls[0][0];
  emit(id, 'started');
  emit(id, 'interim', 'five');
  expect(input.props.value).toBe('Deposit:');
  fireEvent.press(ui.getByLabelText('Stop dictation'));
  expect(native.stop).toHaveBeenCalledWith(id);
  emit(id, 'final', 'five hundred dollars');
  emit(id, 'final', 'five hundred dollars');
  expect(input.props.value).toBe('Deposit: five hundred dollars');
  expect(mockDispatch).not.toHaveBeenCalled();
  fireEvent.changeText(input, 'Deposit for brake pads');
  fireEvent.press(ui.getByText('Confirm'));
  expect(mockDispatch.mock.calls).toEqual([
    [{type: 'amount/setMemo', payload: 'Deposit for brake pads'}],
  ]);
});

test('cancel discards speech even if a result arrives late, and close discards unsaved edits', async () => {
  mockMemo = 'Already saved';
  const ui = render(<Note />);
  fireEvent.press(ui.getByLabelText('Edit note'));
  fireEvent.changeText(ui.getByPlaceholderText('Add note'), 'Typed');
  fireEvent.press(ui.getByLabelText('Dictate note'));
  await waitFor(() => expect(native.start).toHaveBeenCalledTimes(1));
  const id = native.start.mock.calls[0][0];
  emit(id, 'started');
  fireEvent.press(ui.getByText('Cancel dictation'));
  expect(native.abort).toHaveBeenCalledWith(id);
  emit(id, 'final', 'late');
  expect(ui.getByPlaceholderText('Add note').props.value).toBe('Typed');
  fireEvent.press(ui.getByLabelText('Cancel note'));
  fireEvent.press(ui.getByLabelText('Edit note'));
  expect(ui.getByPlaceholderText('Add note').props.value).toBe('Already saved');
  expect(mockDispatch).not.toHaveBeenCalled();
});

test('permission denial allows typing and recording never starts', async () => {
  if (Platform.OS === 'android') {
    (PermissionsAndroid.request as jest.Mock).mockResolvedValue('denied');
  } else {
    native.requestPermission.mockResolvedValue('blocked');
  }
  const ui = render(<Note />);
  fireEvent.press(ui.getByText('Add note'));
  fireEvent.press(ui.getByLabelText('Dictate note'));
  await ui.findByText(/allow microphone/i);
  expect(native.start).not.toHaveBeenCalled();
  fireEvent.changeText(ui.getByPlaceholderText('Add note'), 'Manual note');
  fireEvent.press(ui.getByText('Confirm'));
  expect(mockDispatch.mock.calls).toEqual([
    [{type: 'amount/setMemo', payload: 'Manual note'}],
  ]);
});

test('no on-device recognition leaves the note usable without requesting the microphone', async () => {
  native.capability.mockResolvedValue(false);
  const ui = render(<Note />);
  fireEvent.press(ui.getByText('Add note'));
  fireEvent.press(ui.getByLabelText('Dictate note'));
  await ui.findByText(/dictation is unavailable/);
  expect(native.start).not.toHaveBeenCalled();
  expect(native.requestPermission).not.toHaveBeenCalled();
  expect(PermissionsAndroid.request).not.toHaveBeenCalled();
});

test('closing while the permission prompt is pending never starts the microphone', async () => {
  let grant!: (value: string) => void;
  const pending = new Promise<string>(resolve => {
    grant = resolve;
  });
  const permissionRequest =
    Platform.OS === 'android'
      ? (PermissionsAndroid.request as jest.Mock)
      : native.requestPermission;
  permissionRequest.mockReturnValue(pending);
  const ui = render(<Note />);
  fireEvent.press(ui.getByText('Add note'));
  fireEvent.press(ui.getByLabelText('Dictate note'));
  await waitFor(() => expect(permissionRequest).toHaveBeenCalled());
  fireEvent.press(ui.getByLabelText('Cancel note'));
  await act(async () => {
    grant('granted');
    await pending;
  });
  expect(native.start).not.toHaveBeenCalled();
  expect(mockDispatch).not.toHaveBeenCalled();
});
