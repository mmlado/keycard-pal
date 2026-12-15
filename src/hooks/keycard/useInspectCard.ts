import { useCallback } from 'react';
import type { ApplicationInfo } from 'keycard-sdk/dist/application-info';
import { Commandset } from 'keycard-sdk/dist/commandset';

import { secureChannelVersion } from '@/utils/cardGeneration';
import {
  inspectCard,
  type CardFacts,
  type CardReads,
} from '@/utils/cardInspection';
import { checkGenuine } from '@/utils/genuineCheck';
import { isTagLostError } from '@/utils/keycardErrors';
import { parseKeycardName } from '@/utils/keycardName';
import { UNREADABLE_CARD_STATUS } from './useIdentifyCard';
import {
  useNFCOperation,
  type CardPresence,
  type NFCSessionPhase,
  type SelectedCard,
} from './useNFCOperation';

export interface UseInspectCard {
  phase: NFCSessionPhase;
  status: string;
  cardPresence: CardPresence;
  userCancels: number;
  /** Null until a tap has completed. Never kept beyond this hook instance. */
  facts: CardFacts | null;
  start: () => void;
  /** Same as `start`: after an error the reader is off, so a re-tap emits nothing. */
  retry: () => void;
  cancel: () => void;
  reset: () => void;
  openNFCSettings: (() => void) | undefined;
}

// A card that answers neither read is still worth showing: only a lost tag ends the tap.
async function plainRead<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read();
  } catch (e) {
    if (isTagLostError(e)) {
      throw e;
    }
    return null;
  }
}

async function readName(cmdSet: Commandset): Promise<string | null> {
  const resp = await cmdSet.getData(0x00);
  return resp.sw === 0x9000 ? parseKeycardName(resp.data) : null;
}

async function readPlain(
  cmdSet: Commandset,
  appInfo: ApplicationInfo,
  card: SelectedCard,
): Promise<CardReads> {
  // A card with a certificate answers only SELECT outside its secure channel.
  if (secureChannelVersion(appInfo) === 'v2') {
    return { name: null, genuine: !card.untrustedCertificate };
  }
  // A blank card has no name to read.
  const name = appInfo.initializedCard
    ? await plainRead(() => readName(cmdSet))
    : null;
  const genuine = await plainRead(() => checkGenuine(cmdSet));
  return { name, genuine };
}

/** Plain reads only, and no saved approvals: an approved card would read as trusted. */
export function useInspectCard(): UseInspectCard {
  const handleConnected = useCallback(
    async (
      cmdSet: Commandset,
      _setStatus: (status: string) => void,
      card: SelectedCard,
    ): Promise<CardFacts> => {
      // The SDK can throw from select() after filling this in, so read only applicationInfo.
      const appInfo = cmdSet.applicationInfo;
      const facts = appInfo
        ? inspectCard(appInfo, await readPlain(cmdSet, appInfo, card))
        : null;
      if (facts === null) {
        throw new Error(UNREADABLE_CARD_STATUS);
      }
      return facts;
    },
    [],
  );

  const {
    phase,
    status,
    cardPresence,
    userCancels,
    result,
    start,
    cancel,
    reset,
    openNFCSettings,
  } = useNFCOperation<CardFacts>(handleConnected, {
    // Reading changes nothing on the card.
    retryOnTagLoss: true,
    // Apple's sheet lingers over the result, so this must not read as the whole flow done.
    successMessage: 'Keycard read.',
  });

  return {
    phase,
    status,
    cardPresence,
    userCancels,
    facts: result,
    start,
    retry: start,
    cancel,
    reset,
    openNFCSettings,
  };
}
