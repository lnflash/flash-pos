import React from 'react';
import {act, fireEvent, render, waitFor} from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {launchImageLibrary} from 'react-native-image-picker';
import {Storefront} from '../../../src/components/canopy/Storefront';

let mockWallet = 'one';
jest.mock('../../../src/store/hooks', () => ({
  useAppSelector: (fn: Function) => fn({user:{walletId:mockWallet,username:mockWallet}}),
}));
jest.mock('../../../src/store/slices/rewardSlice', () => ({selectEventConfig: () => ({})}));
jest.mock('react-native-image-picker', () => ({launchImageLibrary:jest.fn()}));

test('a banner survives reopening for the same merchant and can be removed; cancel preserves it', async () => {
  await AsyncStorage.clear();
  const choose = launchImageLibrary as jest.Mock;
  choose.mockResolvedValueOnce({assets:[{type:'image/jpeg',base64:'YWJj'}]}).mockResolvedValueOnce({didCancel:true});
  const ui = render(<Storefront edit />);
  const guide = ui.getByRole('button', {name:'Banner size guide'});
  expect(ui.queryByText(/1600 × 200/)).toBeNull();
  fireEvent.press(guide);
  expect(ui.getByText(/1600 × 200/)).toBeTruthy();
  fireEvent.press(guide);
  expect(ui.queryByText(/1600 × 200/)).toBeNull();
  fireEvent.press(ui.getByText('Add storefront banner'));
  await ui.findByText('Remove banner');
  expect(await AsyncStorage.getItem('flash-pos:storefront:v1:one')).toBe('data:image/jpeg;base64,YWJj');
  await act(async () => {fireEvent.press(ui.getByText('Change banner'));});
  expect(ui.getByText('Remove banner')).toBeTruthy();
  mockWallet = 'two';ui.rerender(<Storefront edit />);
  await waitFor(() => expect(ui.queryByText('Remove banner')).toBeNull());
  mockWallet = 'one';ui.rerender(<Storefront edit />);
  fireEvent.press(await ui.findByText('Remove banner'));
  await ui.findByText('Add storefront banner');
  expect(await AsyncStorage.getItem('flash-pos:storefront:v1:one')).toBeNull();
});
