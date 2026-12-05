import { Linking } from 'react-native';
import { CommonActions } from '@react-navigation/native';
import { act, renderHook } from '@testing-library/react-native';

import { useUrLinks } from '../src/hooks/useUrLinks';
import type { ScanResult } from '../src/types';

const mockIsReady = jest.fn();
const mockGetRootState = jest.fn();
const mockDispatch = jest.fn();
const mockReadUrLink = jest.fn();

jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => mockIsReady(),
    getRootState: () => mockGetRootState(),
    dispatch: (...args: unknown[]) => mockDispatch(...args),
  },
}));

jest.mock('../src/utils/urLink', () => ({
  readUrLink: (url: string) => mockReadUrLink(url),
}));

const RESULT: ScanResult = { kind: 'unsupported', type: 'bytes' };
const DASHBOARD = { key: 'dashboard-1', name: 'Dashboard' };
const REVIEW_ROUTE = { name: 'TransactionDetail', params: { result: RESULT } };
const REVIEW = CommonActions.reset({
  index: 1,
  routes: [DASHBOARD, REVIEW_ROUTE],
});

const stackOf = (...routes: { key: string; name: string }[]) =>
  mockGetRootState.mockReturnValue({ index: routes.length - 1, routes });

let urlListener: ((event: { url: string }) => void) | undefined;
const remove = jest.fn();
let getInitialURL: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockIsReady.mockReturnValue(true);
  stackOf(DASHBOARD);
  mockReadUrLink.mockReturnValue({ kind: 'request', result: RESULT });
  urlListener = undefined;
  jest
    .spyOn(Linking, 'addEventListener')
    .mockImplementation((_type, listener) => {
      urlListener = listener;
      return { remove } as unknown as ReturnType<
        typeof Linking.addEventListener
      >;
    });
  getInitialURL = jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

const flush = () => act(async () => {});

describe('useUrLinks', () => {
  it('reads the link that started the app only when asked', async () => {
    getInitialURL.mockResolvedValue('ur:eth-sign-request/abc');
    const { result } = renderHook(() => useUrLinks());
    await flush();
    expect(getInitialURL).not.toHaveBeenCalled();

    result.current();
    await flush();

    expect(mockReadUrLink).toHaveBeenCalledWith('ur:eth-sign-request/abc');
    expect(mockDispatch).toHaveBeenCalledWith(REVIEW);
  });

  it('opens nothing when the app was started without a link', async () => {
    const { result } = renderHook(() => useUrLinks());
    result.current();
    await flush();

    expect(mockReadUrLink).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('survives a start link that cannot be read', async () => {
    getInitialURL.mockRejectedValue(new Error('no activity'));
    const { result } = renderHook(() => useUrLinks());
    result.current();
    await flush();

    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('opens the review of a link that arrives while the app runs', () => {
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'UR:ETH-SIGN-REQUEST/ABC' });

    expect(mockReadUrLink).toHaveBeenCalledWith('UR:ETH-SIGN-REQUEST/ABC');
    expect(mockDispatch).toHaveBeenCalledWith(REVIEW);
  });

  it("drops an earlier link's review and the signing opened from it", () => {
    stackOf(
      DASHBOARD,
      { key: 'review-1', name: 'TransactionDetail' },
      { key: 'keycard-1', name: 'Keycard' },
    );
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'ur:eth-sign-request/def' });

    expect(mockDispatch).toHaveBeenCalledWith(REVIEW);
  });

  it('keeps the first screen when it is not the Dashboard', () => {
    const welcome = { key: 'welcome-1', name: 'Welcome' };
    stackOf(welcome);
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'ur:eth-sign-request/abc' });

    expect(mockDispatch).toHaveBeenCalledWith(
      CommonActions.reset({ index: 1, routes: [welcome, REVIEW_ROUTE] }),
    );
  });

  it('opens the scanner for one part of several', () => {
    mockReadUrLink.mockReturnValue({ kind: 'multi-part' });
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'ur:eth-sign-request/1-3/abc' });

    expect(mockDispatch).toHaveBeenCalledWith(
      CommonActions.reset({
        index: 1,
        routes: [DASHBOARD, { name: 'QRScanner' }],
      }),
    );
  });

  it('opens one scanner when the stack starts on the scanner', () => {
    mockReadUrLink.mockReturnValue({ kind: 'multi-part' });
    stackOf(
      { key: 'scanner-1', name: 'QRScanner' },
      { key: 'result-1', name: 'QRResult' },
    );
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'ur:eth-sign-request/1-3/abc' });

    expect(mockDispatch).toHaveBeenCalledWith(
      CommonActions.reset({ index: 0, routes: [{ name: 'QRScanner' }] }),
    );
  });

  it('ignores a link that is not a UR', () => {
    mockReadUrLink.mockReturnValue(null);
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'https://keycard.tech' });

    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('opens nothing before the navigator is ready', () => {
    mockIsReady.mockReturnValue(false);
    renderHook(() => useUrLinks());
    urlListener?.({ url: 'ur:eth-sign-request/abc' });

    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('stops listening when it unmounts', () => {
    const { unmount } = renderHook(() => useUrLinks());
    expect(remove).not.toHaveBeenCalled();
    unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
