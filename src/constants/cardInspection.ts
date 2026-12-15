export const INSPECT_CARD_TITLE = "What's on this Keycard?";

export const INSPECT_CARD_PROMPT = "Tap your Keycard to see what's on it.";
export const READ_CARD_LABEL = 'Read Keycard';

export const HEADLINE_UNINITIALIZED = 'This Keycard is not initialized.';
export const HEADLINE_NO_KEY = 'This Keycard is set up but holds no key.';
export const HEADLINE_HAS_KEY = 'This Keycard holds a key.';
export const HEADLINE_PIN_BLOCKED = "This Keycard's PIN is blocked.";

export const LEE_NOTICE = 'Its key cannot be rebuilt from a recovery phrase.';
export const ONE_ATTEMPT_CAUTION =
  '1 PIN attempt left. A wrong PIN blocks this Keycard until you unblock it with the PUK.';

export const ROW_LABELS = {
  name: 'Name',
  fingerprint: 'Fingerprint',
  applet: 'Applet',
  pinAttempts: 'PIN attempts left',
  pairingSlots: 'Free pairing slots',
  genuine: 'Genuine',
} as const;

export const NO_NAME_VALUE = 'No name';
export const GENUINE_YES = 'Yes';
export const GENUINE_NOT_VERIFIED = 'Not verified';

export const ACTION_LABELS = {
  initialize: 'Initialize this Keycard',
  keyPair: 'Set up a key pair',
  checkIdentity: 'Check fingerprint and name',
  unblockPin: 'Unblock PIN',
  factoryReset: 'Factory reset',
  readAnother: 'Read another Keycard',
} as const;

export const IDENTITY_READ_MESSAGE = 'Name and fingerprint read';

export const LEE_RESET_DESCRIPTION =
  'No recovery phrase can restore this key. Once it is erased, it is gone for good.';
export const LEE_RESET_CONFIRMATION =
  'I understand that this key cannot be restored from a recovery phrase and would like to factory reset this Keycard.';
