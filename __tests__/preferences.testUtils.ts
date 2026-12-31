import type { Preferences } from '../src/storage/preferencesStorage';

/** Complete, so a mocked usePreferences cannot break when a component reads another preference. */
const DEFAULTS: Preferences = {
  dashboardLayout: 'tiles',
  developerCardOptions: 'unset',
  generationsInUse: ['3.1', '4.0'],
  generationRemindersDismissed: [],
  pinPadScramble: false,
  secretClearAfter: '120',
  secretCopyEnabled: false,
  tokenImagesEnabled: false,
  universalClipboardEnabled: false,
  welcomeSeen: false,
  xpubNoticeDismissed: false,
};

export function testPreferences(
  overrides: Partial<Preferences> = {},
): Preferences {
  return {
    ...DEFAULTS,
    // Fresh arrays, so one test mutating a list cannot leak into the next.
    generationsInUse: [...DEFAULTS.generationsInUse],
    generationRemindersDismissed: [...DEFAULTS.generationRemindersDismissed],
    ...overrides,
  };
}
