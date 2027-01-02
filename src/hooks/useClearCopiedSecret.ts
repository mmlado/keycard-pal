import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { clearCopiedSecretWhenDue } from '@/utils/secretClipboard';

export function useClearCopiedSecret(): void {
  useEffect(() => {
    // iOS clears it by itself and has no focus event.
    if (Platform.OS !== 'android') {
      return;
    }
    // Not 'change': Android hides the clipboard until the window has focus, which can come later.
    const subscription = AppState.addEventListener('focus', () =>
      clearCopiedSecretWhenDue(),
    );
    clearCopiedSecretWhenDue();
    return () => subscription.remove();
  }, []);
}
