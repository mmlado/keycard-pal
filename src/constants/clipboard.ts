/** How long a copied secret stays on the clipboard, in seconds. */
export type SecretClearAfter = '30' | '60' | '120' | '300' | 'never';

export const CLEAR_AFTER_CHOICES: readonly {
  value: SecretClearAfter;
  label: string;
}[] = [
  { value: '30', label: '30 seconds' },
  { value: '60', label: '1 minute' },
  { value: '120', label: '2 minutes' },
  { value: '300', label: '5 minutes' },
  { value: 'never', label: 'Never' },
];

export const CLIPBOARD_SETTINGS_TITLE = 'Clipboard';

export const ALLOW_COPY_LABEL = 'Allow copying secrets';
export const ALLOW_COPY_HINT =
  'Shows a Copy button for hex entropy and passwords derived with BIP85. ' +
  'Other apps can read what you copy.';

export const CLEAR_AFTER_HEADING = 'Clear a copied secret after';
/** For a system on which only the app itself clears its copy. */
export const APP_CLEARS_HINT =
  'Keycard Pal can clear the clipboard only while it is open. If you are in ' +
  'another app when the time is up, it clears when you come back. A keyboard ' +
  'with a clipboard history can keep its own copy.';
export const IOS_CLEARS_HINT =
  'iOS clears it when the time is up, even if Keycard Pal is closed.';

export const UNIVERSAL_CLIPBOARD_LABEL = 'Universal Clipboard';
export const UNIVERSAL_CLIPBOARD_HINT =
  'Lets you paste a copied secret on your other Apple devices. Apps there ' +
  'can read it too, and it is not cleared there.';
