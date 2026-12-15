import type { ApplicationInfo } from 'keycard-sdk/dist/application-info';

import {
  ACTION_LABELS,
  GENUINE_NOT_VERIFIED,
  GENUINE_YES,
  HEADLINE_HAS_KEY,
  HEADLINE_NO_KEY,
  HEADLINE_PIN_BLOCKED,
  HEADLINE_UNINITIALIZED,
  LEE_NOTICE,
  NO_NAME_VALUE,
  ONE_ATTEMPT_CAUTION,
  ROW_LABELS,
} from '@/constants/cardInspection';

import {
  appletVersion,
  cardGeneration,
  formatAppletVersion,
  secureChannelVersion,
  type Generation,
} from './cardGeneration';
import { getCardKey } from './cardIdentity';
import { formatFingerprint } from './keycardName';

/** What the tap's plain reads gave beyond SELECT. */
export interface CardReads {
  /** Null where the card does not give it before the PIN. */
  name: string | null;
  /** Null when the check could not run: that is no verdict on the card. */
  genuine: boolean | null;
}

/** Plain data from one tap, held only by the screen that asked for it. */
export interface CardFacts {
  generation: Generation;
  /** Null for an uninitialized 3.x card, which has none. */
  cardKey: string | null;
  initialized: boolean;
  hasKey: boolean;
  /** The key cannot be rebuilt from a recovery phrase. Only a card that holds a key can say so. */
  lee: boolean;
  /** Major.minor. Null on a card that reports none. */
  applet: string | null;
  /** Null before 4.0, and on a card that is not initialized. */
  pinAttemptsLeft: number | null;
  /** Null on 4.0, which has no pairing, and on a card that is not initialized. */
  freePairingSlots: number | null;
  name: string | null;
  genuine: boolean | null;
}

/** Read after the PIN. */
export interface CardIdentity {
  /** Empty when the card has no name. */
  name: string;
  fingerprint: number;
}

/** Null when the card reports nothing the app can place. */
export function inspectCard(
  appInfo: ApplicationInfo,
  reads: CardReads,
): CardFacts | null {
  const generation = cardGeneration(appInfo);
  if (generation === null) {
    return null;
  }
  const initialized = appInfo.initializedCard;
  const version = appletVersion(appInfo);
  // A blank 3.x card sends no key UID, so hasMasterKey() throws on it.
  const hasKey = initialized && appInfo.hasMasterKey();
  return {
    generation,
    cardKey: getCardKey(appInfo),
    initialized,
    hasKey,
    lee: hasKey && appInfo.isLEEMode(),
    applet: version === null ? null : formatAppletVersion(version),
    pinAttemptsLeft:
      initialized && generation === '4.0' ? appInfo.getPINRetries() : null,
    freePairingSlots:
      initialized &&
      secureChannelVersion(appInfo) === 'v1' &&
      typeof appInfo.freePairingSlots === 'number'
        ? appInfo.freePairingSlots
        : null,
    name: reads.name,
    genuine: reads.genuine,
  };
}

export type InspectionActionId =
  | 'initialize'
  | 'key-pair'
  | 'check-identity'
  | 'unblock-pin'
  | 'factory-reset'
  | 'read-another';

export interface InspectionAction {
  id: InspectionActionId;
  label: string;
  /** Starts a tap itself, so it carries the NFC mark. */
  nfc: boolean;
}

export type InspectionRowId =
  | 'name'
  | 'fingerprint'
  | 'applet'
  | 'pin-attempts'
  | 'pairing-slots'
  | 'genuine';

export interface InspectionRow {
  id: InspectionRowId;
  label: string;
  value: string;
  warning: boolean;
}

export interface InspectionView {
  headline: string;
  /** About the key, whatever the state. */
  notice: string | null;
  caution: string | null;
  rows: InspectionRow[];
  primary: InspectionAction | null;
  quiet: InspectionAction[];
}

function action(
  id: InspectionActionId,
  label: string,
  nfc = false,
): InspectionAction {
  return { id, label, nfc };
}

function row(
  id: InspectionRowId,
  label: string,
  value: string,
  warning = false,
): InspectionRow {
  return { id, label, value, warning };
}

function rowsOf(
  facts: CardFacts,
  identity: CardIdentity | null,
  pinStepStarted: boolean,
): InspectionRow[] {
  const rows: InspectionRow[] = [];
  const name = identity ? identity.name : facts.name;
  if (name !== null) {
    rows.push(row('name', ROW_LABELS.name, name || NO_NAME_VALUE));
  }
  if (identity) {
    rows.push(
      row(
        'fingerprint',
        ROW_LABELS.fingerprint,
        formatFingerprint(identity.fingerprint),
      ),
    );
  }
  if (facts.applet !== null) {
    rows.push(row('applet', ROW_LABELS.applet, facts.applet));
  }
  if (facts.pinAttemptsLeft !== null && !pinStepStarted) {
    rows.push(
      row(
        'pin-attempts',
        ROW_LABELS.pinAttempts,
        String(facts.pinAttemptsLeft),
      ),
    );
  }
  if (facts.freePairingSlots !== null && !pinStepStarted) {
    rows.push(
      row(
        'pairing-slots',
        ROW_LABELS.pairingSlots,
        String(facts.freePairingSlots),
      ),
    );
  }
  if (facts.genuine !== null) {
    rows.push(
      row(
        'genuine',
        ROW_LABELS.genuine,
        facts.genuine ? GENUINE_YES : GENUINE_NOT_VERIFIED,
        !facts.genuine,
      ),
    );
  }
  return rows;
}

/** `identity` is the PIN step's result; once the step has started, the first tap's PIN count and free slots are stale. */
export function describeInspection(
  facts: CardFacts,
  identity: CardIdentity | null,
  pinStepStarted = false,
): InspectionView {
  const factoryReset = action('factory-reset', ACTION_LABELS.factoryReset);
  const readAnother = action('read-another', ACTION_LABELS.readAnother, true);

  let headline = HEADLINE_UNINITIALIZED;
  let primary: InspectionAction | null = action(
    'initialize',
    ACTION_LABELS.initialize,
  );
  let quiet: InspectionAction[] = [];

  if (facts.initialized) {
    quiet = [factoryReset];
    if (facts.pinAttemptsLeft === 0) {
      headline = HEADLINE_PIN_BLOCKED;
      primary = action('unblock-pin', ACTION_LABELS.unblockPin);
    } else if (!facts.hasKey) {
      headline = HEADLINE_NO_KEY;
      primary = action('key-pair', ACTION_LABELS.keyPair);
    } else {
      headline = HEADLINE_HAS_KEY;
      primary = identity
        ? null
        : action('check-identity', ACTION_LABELS.checkIdentity, true);
    }
  }

  return {
    headline,
    notice: facts.lee ? LEE_NOTICE : null,
    caution:
      facts.initialized && facts.pinAttemptsLeft === 1 && !pinStepStarted
        ? ONE_ATTEMPT_CAUTION
        : null,
    rows: rowsOf(facts, identity, pinStepStarted),
    primary,
    quiet: [...quiet, readAnother],
  };
}
