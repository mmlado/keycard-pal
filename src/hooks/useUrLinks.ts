import { useCallback, useEffect } from 'react';
import { Linking } from 'react-native';
import { CommonActions } from '@react-navigation/native';

import { navigationRef } from '@/navigation/navigationRef';
import type { RootStackParamList } from '@/navigation/types';

import { readUrLink } from '@/utils/urLink';

function openUrLink(url?: string | null): void {
  const link = url ? readUrLink(url) : null;
  if (!link || !navigationRef.isReady()) {
    return;
  }

  const target =
    link.kind === 'multi-part'
      ? { name: 'QRScanner' as const }
      : {
          name: 'TransactionDetail' as const,
          params: {
            result: link.result,
          } satisfies RootStackParamList['TransactionDetail'],
        };
  // Over the stack's first screen, as when a link starts the app: Back never
  // returns to an earlier link's review or the signing opened from it.
  const root = navigationRef.getRootState()?.routes[0];
  const routes =
    root && root.name !== target.name
      ? [{ key: root.key, name: root.name, params: root.params }, target]
      : [target];
  navigationRef.dispatch(
    CommonActions.reset({ index: routes.length - 1, routes }),
  );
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
