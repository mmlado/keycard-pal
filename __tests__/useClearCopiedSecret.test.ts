import { AppState } from 'react-native';
import { renderHook } from '@testing-library/react-native';

import { useClearCopiedSecret } from '../src/hooks/useClearCopiedSecret';

const mockClear = jest.fn();
jest.mock('../src/utils/secretClipboard', () => ({
  clearCopiedSecretWhenDue: () => mockClear(),
}));

// React Native reports an unsupported event when iOS code listens to 'focus'.
it('leaves clearing to iOS', () => {
  const addEventListener = jest.spyOn(AppState, 'addEventListener');
  renderHook(() => useClearCopiedSecret());
  expect(addEventListener).not.toHaveBeenCalled();
  expect(mockClear).not.toHaveBeenCalled();
});
