import { AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';

import { useClearCopiedSecret } from '../../src/hooks/useClearCopiedSecret';

const mockClear = jest.fn();
jest.mock('../../src/utils/secretClipboard', () => ({
  clearCopiedSecretWhenDue: () => mockClear(),
}));

describe('useClearCopiedSecret', () => {
  const listeners: Record<string, () => void> = {};
  const remove = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((type, fn) => {
      listeners[type] = fn as () => void;
      return { remove } as any;
    });
  });

  // The app may have been closed when the time ended.
  it('checks once when the app starts', () => {
    renderHook(() => useClearCopiedSecret());
    expect(mockClear).toHaveBeenCalledTimes(1);
  });

  it('checks whenever the window gets focus', () => {
    renderHook(() => useClearCopiedSecret());
    listeners.focus();
    listeners.focus();
    expect(mockClear).toHaveBeenCalledTimes(3);
  });

  it('stops with the app', () => {
    renderHook(() => useClearCopiedSecret()).unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});
