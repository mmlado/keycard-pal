import { useCallback } from 'react';
import { Commandset } from 'keycard-sdk/dist/commandset';

import { getCardKey } from '@/utils/cardIdentity';
import { DIFFERENT_CARD_STATUS } from '@/utils/keycardErrors';
import { useNFCOperation, UseNFCOperation } from './useNFCOperation';

export type UseFactoryResetOperation = UseNFCOperation<string>;

/** `expectedCardKey`: the card the user chose to reset; another one is refused before anything is sent. */
export function useFactoryReset(
  expectedCardKey?: string,
): UseFactoryResetOperation {
  return useNFCOperation(
    useCallback(
      async (cmdSet: Commandset) => {
        const appInfo = cmdSet.applicationInfo;
        if (
          expectedCardKey &&
          (!appInfo || getCardKey(appInfo) !== expectedCardKey)
        ) {
          throw new Error(DIFFERENT_CARD_STATUS);
        }
        if (!appInfo?.initializedCard) {
          throw new Error('This card is already empty.');
        }
        (await cmdSet.factoryReset()).checkOK();
        return '';
      },
      [expectedCardKey],
    ),
    { successMessage: 'Factory reset done' },
  );
}
