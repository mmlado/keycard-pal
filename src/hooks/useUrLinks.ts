import { useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import { StackActions } from '@react-navigation/native';

import { navigationRef } from '@/navigation/navigationRef';
import type { RootStackParamList } from '@/navigation/types';

import { readUrLink } from '@/utils/urLink';

function openUrLink(url?: string | null): void {
  const link = url ? readUrLink(url) : null;
  if (!link || !navigationRef.isReady()) {
    return;
  }

  if (link.kind === 'multi-part') {
    navigationRef.navigate('QRScanner');
    return;
  }

  const params: RootStackParamList['TransactionDetail'] = {
    result: link.result,
  };
  // Pushed: `navigate` would replace a review already open, and its request.
  navigationRef.dispatch(StackActions.push('TransactionDetail', params));
}

/** Returns the opener of the link that started the app, for the container's `onReady`. */
export function useUrLinks(): () => void {
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) =>
      openUrLink(url),
    );
    return () => subscription.remove();
  }, []);

  return useCallback(() => {
    Linking.getInitialURL()
      .then(openUrLink)
      .catch(() => {});
  }, []);
}
