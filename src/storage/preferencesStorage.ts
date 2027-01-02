import AsyncStorage from '@react-native-async-storage/async-storage';

import { CLEAR_AFTER_CHOICES, SecretClearAfter } from '@/constants/clipboard';

import {
  ALL_GENERATIONS,
  Generation,
  parseGenerations,
  parseGenerationsInUse,
  serializeGenerations,
} from '@/utils/cardGeneration';

/** How the dashboard renders its destinations. */
export type DashboardLayout = 'tiles' | 'list';

/** 'unset' until the user moves the switch, so approving an unverified card may still turn it on. */
export type DeveloperCardOptions = 'unset' | 'shown' | 'hidden';

/** Every stored UI preference. Read once at startup by `PreferencesProvider` (ADR-0011). */
export type Preferences = {
  dashboardLayout: DashboardLayout;
  developerCardOptions: DeveloperCardOptions;
  /** The cards the user holds, all by default. Hides entries and taps; never refuses a card. */
  generationsInUse: Generation[];
  /** Generations whose dashboard reminder the user closed for good. */
  generationRemindersDismissed: Generation[];
  pinPadScramble: boolean;
  secretClearAfter: SecretClearAfter;
  secretCopyEnabled: boolean;
  tokenImagesEnabled: boolean;
  /** iOS only: a copied secret may reach the user's other Apple devices. */
  universalClipboardEnabled: boolean;
  welcomeSeen: boolean;
  xpubNoticeDismissed: boolean;
};

export const DEFAULT_PREFERENCES: Preferences = {
  dashboardLayout: 'tiles',
  developerCardOptions: 'unset',
  generationsInUse: [...ALL_GENERATIONS],
  generationRemindersDismissed: [],
  pinPadScramble: false,
  secretClearAfter: '120',
  secretCopyEnabled: false,
  tokenImagesEnabled: false,
  universalClipboardEnabled: false,
  welcomeSeen: false,
  xpubNoticeDismissed: false,
};

/** Opt-in features end in `_enabled`, so unset reads as off (ADR-0003). Booleans are '1' / '0'. */
const KEYS: Record<keyof Preferences, string> = {
  dashboardLayout: 'preference_dashboard_layout',
  developerCardOptions: 'preference_developer_card_options',
  generationsInUse: 'preference_generations_in_use',
  generationRemindersDismissed: 'preference_generation_reminders_dismissed',
  pinPadScramble: 'preference_pinpad_scramble',
  secretClearAfter: 'preference_secret_clear_after',
  secretCopyEnabled: 'preference_secret_copy_enabled',
  tokenImagesEnabled: 'preference_token_images_enabled',
  universalClipboardEnabled: 'preference_universal_clipboard_enabled',
  welcomeSeen: 'preference_welcome_seen',
  xpubNoticeDismissed: 'preference_xpub_notice_dismissed',
};

/** One round trip. Never rejects: a failed read yields the defaults. */
export async function loadPreferences(): Promise<Preferences> {
  try {
    const stored = await AsyncStorage.getMany(Object.values(KEYS));
    const flag = (key: keyof Preferences) => stored[KEYS[key]] === '1';
    return {
      // Anything but an explicit 'list' means tiles.
      dashboardLayout:
        stored[KEYS.dashboardLayout] === 'list' ? 'list' : 'tiles',
      developerCardOptions: decodeDeveloperCardOptions(
        stored[KEYS.developerCardOptions],
      ),
      generationsInUse: parseGenerationsInUse(stored[KEYS.generationsInUse]),
      generationRemindersDismissed: parseGenerations(
        stored[KEYS.generationRemindersDismissed],
      ),
      pinPadScramble: flag('pinPadScramble'),
      secretClearAfter: decodeSecretClearAfter(stored[KEYS.secretClearAfter]),
      secretCopyEnabled: flag('secretCopyEnabled'),
      tokenImagesEnabled: flag('tokenImagesEnabled'),
      universalClipboardEnabled: flag('universalClipboardEnabled'),
      welcomeSeen: flag('welcomeSeen'),
      xpubNoticeDismissed: flag('xpubNoticeDismissed'),
    };
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

function decodeDeveloperCardOptions(
  value: string | null | undefined,
): DeveloperCardOptions {
  return value === 'shown' || value === 'hidden' ? value : 'unset';
}

function decodeSecretClearAfter(
  value: string | null | undefined,
): SecretClearAfter {
  return (
    CLEAR_AFTER_CHOICES.find(choice => choice.value === value)?.value ??
    DEFAULT_PREFERENCES.secretClearAfter
  );
}

function encode(value: Preferences[keyof Preferences]): string {
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (typeof value === 'string') {
    return value;
  }
  return serializeGenerations(value);
}

/** Rejects when storage does; the provider then rolls the value back. */
export async function savePreference<K extends keyof Preferences>(
  key: K,
  value: Preferences[K],
): Promise<void> {
  await AsyncStorage.setItem(KEYS[key], encode(value));
}
