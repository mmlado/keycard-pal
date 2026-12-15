import Keycard from 'keycard-sdk';
import { Commandset } from 'keycard-sdk/dist/commandset';

import { IDENTITY_READ_MESSAGE } from '@/constants/cardInspection';

import type { CardIdentity } from '@/utils/cardInspection';
import { pubKeyFingerprint } from '@/utils/cryptoAccount';
import { parseKeycardName } from '@/utils/keycardName';
import { useKeycardOp, type KeycardOp } from './useKeycardOperation';

// Both always, so a named card shows its fingerprint too.
async function readIdentity(cmdSet: Commandset): Promise<CardIdentity> {
  const nameResp = await cmdSet.getData(0x00);
  nameResp.checkOK('Reading the card name failed');
  const masterResp = await cmdSet.exportKey(0, true, 'm', false);
  masterResp.checkOK('Reading the fingerprint failed');
  return {
    name: parseKeycardName(nameResp.data),
    fingerprint: pubKeyFingerprint(
      Keycard.BIP32KeyPair.fromTLV(masterResp.data).publicKey,
    ),
  };
}

/** The PIN step of a card inspection: the name and the master fingerprint of the card it read. */
export function useReadCardIdentity(
  cardKey: string | null,
): KeycardOp<CardIdentity> {
  return useKeycardOp<CardIdentity>(readIdentity, {
    requiresPin: true,
    // Another card gets no PIN attempt.
    requiresCardKey: cardKey ?? undefined,
    // Read-only once the PIN is verified; the runner never replays an unconfirmed PIN.
    retryOnTagLoss: true,
    successMessage: IDENTITY_READ_MESSAGE,
  });
}
