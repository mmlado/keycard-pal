import {
  DEFAULT_PREFERENCES,
  loadPreferences,
  savePreference,
} from '../src/storage/preferencesStorage';

import { testPreferences } from './preferences.testUtils';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockGetMany = jest.fn();
const mockSetItem = jest.fn();

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: {
    getMany: (...args: any[]) => mockGetMany(...args),
    setItem: (...args: any[]) => mockSetItem(...args),
  },
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const KEYS = {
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

function stored(values: Record<string, string | null>) {
  const all: Record<string, string | null> = {};
  for (const key of Object.values(KEYS)) {
    all[key] = null;
  }
  mockGetMany.mockResolvedValue({ ...all, ...values });
}

beforeEach(() => {
  mockGetMany.mockReset();
  mockSetItem.mockReset();
  mockSetItem.mockResolvedValue(undefined);
  stored({});
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('loadPreferences', () => {
  // One read for every preference.
  it('reads every key in one round trip', async () => {
    await loadPreferences();
    expect(mockGetMany).toHaveBeenCalledTimes(1);
    const [keys] = mockGetMany.mock.calls[0];
    expect([...keys].sort()).toEqual(Object.values(KEYS).sort());
  });

  it('returns the defaults when nothing is stored', async () => {
    expect(await loadPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('decodes every stored value', async () => {
    stored({
      [KEYS.dashboardLayout]: 'list',
      [KEYS.developerCardOptions]: 'hidden',
      [KEYS.generationsInUse]: '4.0',
      [KEYS.generationRemindersDismissed]: '3.1',
      [KEYS.pinPadScramble]: '1',
      [KEYS.secretClearAfter]: '30',
      [KEYS.secretCopyEnabled]: '1',
      [KEYS.tokenImagesEnabled]: '1',
      [KEYS.universalClipboardEnabled]: '1',
      [KEYS.welcomeSeen]: '1',
      [KEYS.xpubNoticeDismissed]: '1',
    });
    expect(await loadPreferences()).toEqual({
      dashboardLayout: 'list',
      developerCardOptions: 'hidden',
      generationsInUse: ['4.0'],
      generationRemindersDismissed: ['3.1'],
      pinPadScramble: true,
      secretClearAfter: '30',
      secretCopyEnabled: true,
      tokenImagesEnabled: true,
      universalClipboardEnabled: true,
      welcomeSeen: true,
      xpubNoticeDismissed: true,
    });
  });

  it('reads a stored "0" as off', async () => {
    stored({ [KEYS.pinPadScramble]: '0', [KEYS.welcomeSeen]: '0' });
    const preferences = await loadPreferences();
    expect(preferences.pinPadScramble).toBe(false);
    expect(preferences.welcomeSeen).toBe(false);
  });

  // Anything unrecognised falls back rather than rendering an empty screen.
  it('reads anything but "list" as tiles', async () => {
    stored({ [KEYS.dashboardLayout]: 'grid' });
    expect((await loadPreferences()).dashboardLayout).toBe('tiles');
  });

  it.each([
    ['shown', 'shown'],
    ['hidden', 'hidden'],
    ['1', 'unset'],
    ['', 'unset'],
  ])('reads the developer card options %p as %p', async (value, expected) => {
    stored({ [KEYS.developerCardOptions]: value });
    expect((await loadPreferences()).developerCardOptions).toBe(expected);
  });

  it.each(['30', '60', '120', '300', 'never'])(
    'reads the time a copied secret stays, %p',
    async value => {
      stored({ [KEYS.secretClearAfter]: value });
      expect((await loadPreferences()).secretClearAfter).toBe(value);
    },
  );

  // Never "Never": a value nobody chose must not keep a secret on the clipboard.
  it.each(['0', '3600', '', 'Never'])(
    'reads the unknown time %p as two minutes',
    async value => {
      stored({ [KEYS.secretClearAfter]: value });
      expect((await loadPreferences()).secretClearAfter).toBe('120');
    },
  );

  // An unrecognised selection leaves nothing out.
  it.each(['5.0', '3.0', 'any', 'undefined', ''])(
    'reads an unrecognised selection %p as every generation',
    async value => {
      stored({ [KEYS.generationsInUse]: value });
      expect((await loadPreferences()).generationsInUse).toEqual([
        '3.1',
        '4.0',
      ]);
    },
  );

  // A saved selection is kept, so a generation added later arrives unticked.
  it('keeps a saved selection narrower than the table', async () => {
    stored({ [KEYS.generationsInUse]: '3.1' });
    expect((await loadPreferences()).generationsInUse).toEqual(['3.1']);
  });

  it('reads no dismissed reminders when nothing usable is stored', async () => {
    stored({ [KEYS.generationRemindersDismissed]: 'garbage' });
    expect((await loadPreferences()).generationRemindersDismissed).toEqual([]);
  });

  it('hands out its own copy of the default selection', async () => {
    const first = await loadPreferences();
    first.generationsInUse.pop();
    expect((await loadPreferences()).generationsInUse).toEqual(['3.1', '4.0']);
  });

  // Startup waits on this read, so a failure must resolve.
  it('returns the defaults when storage throws', async () => {
    mockGetMany.mockRejectedValue(new Error('storage failure'));
    const preferences = await loadPreferences();
    expect(preferences).toEqual(DEFAULT_PREFERENCES);
    expect(preferences).not.toBe(DEFAULT_PREFERENCES);
  });
});

// Screen tests build on this helper; it must equal the real defaults.
describe('testPreferences', () => {
  it('matches the real defaults', () => {
    expect(testPreferences()).toEqual(DEFAULT_PREFERENCES);
  });

  it('lays overrides over the defaults', () => {
    expect(testPreferences({ dashboardLayout: 'list' })).toEqual({
      ...DEFAULT_PREFERENCES,
      dashboardLayout: 'list',
    });
  });

  it('hands out fresh lists each time', () => {
    testPreferences().generationsInUse.pop();
    expect(testPreferences().generationsInUse).toEqual(['3.1', '4.0']);
  });
});

describe('savePreference', () => {
  it.each([
    ['pinPadScramble', KEYS.pinPadScramble],
    ['secretCopyEnabled', KEYS.secretCopyEnabled],
    ['tokenImagesEnabled', KEYS.tokenImagesEnabled],
    ['universalClipboardEnabled', KEYS.universalClipboardEnabled],
    ['welcomeSeen', KEYS.welcomeSeen],
    ['xpubNoticeDismissed', KEYS.xpubNoticeDismissed],
  ] as const)('stores %s as "1" / "0"', async (name, key) => {
    await savePreference(name, true);
    expect(mockSetItem).toHaveBeenCalledWith(key, '1');

    await savePreference(name, false);
    expect(mockSetItem).toHaveBeenCalledWith(key, '0');
  });

  it('stores the layout verbatim', async () => {
    await savePreference('dashboardLayout', 'list');
    expect(mockSetItem).toHaveBeenCalledWith(KEYS.dashboardLayout, 'list');

    await savePreference('dashboardLayout', 'tiles');
    expect(mockSetItem).toHaveBeenCalledWith(KEYS.dashboardLayout, 'tiles');
  });

  it('stores the developer card options verbatim', async () => {
    await savePreference('developerCardOptions', 'hidden');
    expect(mockSetItem).toHaveBeenCalledWith(
      KEYS.developerCardOptions,
      'hidden',
    );
  });

  it('stores the time a copied secret stays verbatim', async () => {
    await savePreference('secretClearAfter', 'never');
    expect(mockSetItem).toHaveBeenCalledWith(KEYS.secretClearAfter, 'never');
  });

  it('stores a list of generations comma-separated', async () => {
    await savePreference('generationsInUse', ['3.1', '4.0']);
    expect(mockSetItem).toHaveBeenCalledWith(KEYS.generationsInUse, '3.1,4.0');

    await savePreference('generationRemindersDismissed', ['4.0']);
    expect(mockSetItem).toHaveBeenCalledWith(
      KEYS.generationRemindersDismissed,
      '4.0',
    );
  });

  // The failure has to reach the provider.
  it('rejects when storage does', async () => {
    mockSetItem.mockRejectedValue(new Error('storage full'));
    await expect(savePreference('pinPadScramble', true)).rejects.toThrow(
      'storage full',
    );
  });
});
