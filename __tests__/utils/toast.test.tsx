jest.unmock("react-native-toast-message");

import {render} from '@testing-library/react-native';
import {StyleSheet} from 'react-native';
import {toastConfig} from '../../src/utils/toast';

it.each(['info', 'error', 'success'] as const)('%s banners can wrap the full message', type => {
  const message = 'Hold the card in place until its balance appears on the screen.';
  const tree = render(toastConfig[type]({text1: message}));
  expect(tree.getByText(message).props.numberOfLines).toBe(0);
  const container = tree.getByTestId('toastTouchableContainer');
  expect(StyleSheet.flatten(container.props.style).height).toBe('auto');
});
