import {renderHook} from '@testing-library/react-native';

const mockUseQuery = jest.fn((..._args: unknown[]) => ({loading: false}));
const mockUseSubscription = jest.fn((..._args: unknown[]) => ({
  loading: false,
}));
jest.mock('@apollo/client', () => ({
  ...jest.requireActual('@apollo/client'),
  useQuery: (...args: unknown[]) => mockUseQuery(...args),
  useSubscription: (...args: unknown[]) => mockUseSubscription(...args),
}));

let mockCurrencyId = 'USD';
jest.mock('../../src/store/hooks', () => ({
  useAppSelector: (selector: (state: unknown) => unknown) =>
    selector({amount: {currency: {id: mockCurrencyId, fractionDigits: 2}}}),
}));

jest.mock('../../src/hooks/useDisplayCurrency', () => ({
  useDisplayCurrency: () => ({formatCurrency: () => ''}),
}));

import useRealtimePrice from '../../src/hooks/useRealTimePrice';
import {SAT_CURRENCY} from '../../src/utils/satCurrency';

const lastOptions = (mock: jest.Mock) =>
  mock.mock.calls[mock.mock.calls.length - 1][1] as {skip?: boolean};

describe('useRealtimePrice', () => {
  beforeEach(() => {
    mockUseQuery.mockClear();
    mockUseSubscription.mockClear();
  });

  // The backend has no 'SAT' price: asking for one returns an error and logs
  // one on the API for every keypad mount.
  it('asks the API for no price at all when the display currency is sats', () => {
    mockCurrencyId = SAT_CURRENCY.id;

    renderHook(() => useRealtimePrice());

    expect(lastOptions(mockUseQuery).skip).toBe(true);
    expect(lastOptions(mockUseSubscription).skip).toBe(true);
  });

  it('still fetches and subscribes for a fiat display currency', () => {
    mockCurrencyId = 'USD';

    renderHook(() => useRealtimePrice());

    expect(lastOptions(mockUseQuery).skip).toBe(false);
    expect(lastOptions(mockUseSubscription).skip).toBe(false);
  });
});
