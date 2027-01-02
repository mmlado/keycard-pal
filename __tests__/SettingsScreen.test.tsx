import React from 'react';
import { Linking, Platform } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import SettingsScreen, { dashboardEntry } from '../src/screens/SettingsScreen';
import {
  BUY_KEYCARD_LABEL,
  KEYCARD_PURCHASE_URL,
} from '../src/constants/purchaseLink';

import { BUNDLED_TOKEN_COUNT } from '../src/utils/bundledTokens';
import { setCustomTokens } from '../src/utils/customTokens';

import { testPreferences as mockTestPreferences } from './preferences.testUtils';

// Mocks: most other sections are stubs.

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text };
});

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

// A stub that keeps the two props the screen's tap goes through.
jest.mock('../src/components/settings/KeycardsInUseSettingsSection', () => {
  const { Text } = require('react-native');
  return ({
    onSetFromCard,
    readingCard,
  }: {
    onSetFromCard: () => void;
    readingCard: boolean;
  }) => (
    <Text onPress={onSetFromCard}>
      {readingCard ? 'Reading card' : 'Set from my Keycard'}
    </Text>
  );
});

jest.mock('../src/components/NFCBottomSheet', () => jest.fn(() => null));

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}));

// One stable object, like the real provider, or the screen's effect would re-run every render.
const mockSetPreference = jest.fn();
const mockPreferencesValue = {
  preferences: mockTestPreferences(),
  setPreference: (...args: unknown[]) => mockSetPreference(...args),
};
jest.mock('../src/hooks/usePreferences', () => ({
  usePreferences: () => mockPreferencesValue,
}));

const mockResetLastTapped = jest.fn();
jest.mock('../src/utils/lastTappedGeneration', () => ({
  resetLastTappedGeneration: () => mockResetLastTapped(),
}));

const mockIdentifyStart = jest.fn();
const mockIdentifyCancel = jest.fn();
let mockIdentify: {
  phase: 'idle' | 'nfc' | 'done' | 'error';
  generation: '3.1' | '4.0' | null;
};

jest.mock('../src/hooks/keycard/useIdentifyCard', () => ({
  useIdentifyCard: () => ({
    phase: mockIdentify.phase,
    status: '',
    cardPresence: 'waiting',
    generation: mockIdentify.generation,
    start: mockIdentifyStart,
    retry: mockIdentifyStart,
    cancel: mockIdentifyCancel,
    openNFCSettings: undefined,
  }),
}));

jest.mock('../src/components/settings/DashboardLayoutSettingsSection', () => {
  const { Text } = require('react-native');
  return () => <Text>Layout</Text>;
});

jest.mock(
  '../src/components/settings/eip7730/Eip7730SettingsSection.online',
  () => () => null,
);
jest.mock(
  '../src/components/settings/ens/EnsSettingsSection.online',
  () => () => null,
);
jest.mock(
  '../src/components/settings/tenderly/TenderlySettingsSection.online',
  () => () => null,
);
jest.mock(
  '../src/components/settings/TokenImagesSettingsSection.online',
  () => () => null,
);
jest.mock(
  '../src/components/settings/WalletConnectSettingsSection.online',
  () => () => null,
);

let mockConnected = true;
jest.mock('../src/utils/connectivity.online', () => ({
  getNetworkConnected: () => mockConnected,
  subscribeNetworkConnected: () => () => {},
  isNetworkConnected: () => Promise.resolve(mockConnected),
}));

const mockNavigate = jest.fn();
jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => true,
    navigate: (...args: any[]) => mockNavigate(...args),
  },
}));

const navigation = {
  setOptions: jest.fn(),
  navigate: jest.fn(),
  goBack: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
} as any;

const MockNFCBottomSheet = jest.requireMock('../src/components/NFCBottomSheet');

function lastSheetProps() {
  const calls = MockNFCBottomSheet.mock.calls;
  return calls[calls.length - 1][0];
}

function renderScreen() {
  return render(<SettingsScreen navigation={navigation} route={{} as any} />);
}

async function pressBuy() {
  await act(async () => {
    fireEvent.press(screen.getByText(BUY_KEYCARD_LABEL));
  });
}

describe('SettingsScreen', () => {
  beforeEach(() => {
    mockNavigate.mockClear();
    navigation.setOptions.mockClear();
    navigation.navigate.mockClear();
    navigation.goBack.mockClear();
    mockSetPreference.mockClear();
    mockResetLastTapped.mockClear();
    mockIdentifyStart.mockClear();
    mockIdentifyCancel.mockClear();
    MockNFCBottomSheet.mockClear();
    mockIdentify = { phase: 'idle', generation: null };
    mockConnected = true;
    jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    (Linking.openURL as jest.Mock).mockClear();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('sets the header title', () => {
    renderScreen();
    expect(navigation.setOptions).toHaveBeenCalledWith({ title: 'Settings' });
  });

  // The purchase link always stays first.
  it('keeps the Keycard row above the layout section', () => {
    const { toJSON } = renderScreen();
    const rendered = JSON.stringify(toJSON());
    // Both must be present, or indexOf -1 would pass the ordering check.
    expect(rendered).toContain(BUY_KEYCARD_LABEL);
    expect(rendered).toContain('Layout');
    expect(rendered.indexOf(BUY_KEYCARD_LABEL)).toBeLessThan(
      rendered.indexOf('Layout'),
    );
  });

  it('keeps the Clipboard row right below the PIN pad toggle', () => {
    renderScreen();
    const labels = screen.getAllByText(/./).map(row => row.props.children);
    const pinPad = labels.indexOf('Scramble PIN pad');
    expect(pinPad).toBeGreaterThan(-1);
    expect(labels[pinPad + 1]).toBe('Clipboard');
  });

  it('opens the clipboard settings from their row', () => {
    renderScreen();
    fireEvent.press(screen.getByLabelText('Clipboard, Off'));
    expect(navigation.navigate).toHaveBeenCalledWith('ClipboardSettings');
  });

  it('opens the custom tokens from their row, which counts them', () => {
    setCustomTokens([
      {
        chainId: 1,
        address: '0xd3cda913deb6f4967b2ef3aa68f5a843da74c4ef',
        symbol: 'FOO',
        decimals: 6,
      },
    ]);
    renderScreen();
    expect(screen.getByText('1')).toBeTruthy();
    fireEvent.press(screen.getByText('Custom tokens'));
    expect(navigation.navigate).toHaveBeenCalledWith('CustomTokens');
    setCustomTokens([]);
  });

  it('opens the bundled tokens from their row, which counts them', () => {
    renderScreen();
    expect(
      screen.getByLabelText(`Bundled tokens, ${BUNDLED_TOKEN_COUNT}`),
    ).toBeTruthy();
    fireEvent.press(screen.getByText('Bundled tokens'));
    expect(navigation.navigate).toHaveBeenCalledWith('BundledTokens');
  });

  // For the user who would rather tap a card than read applet versions.
  describe('set from my Keycard', () => {
    it('starts a read of the card from the section', () => {
      renderScreen();
      fireEvent.press(screen.getByText('Set from my Keycard'));
      expect(mockIdentifyStart).toHaveBeenCalledTimes(1);
    });

    it('tells the section while a card is being read', () => {
      mockIdentify = { phase: 'nfc', generation: null };
      renderScreen();
      expect(screen.getByText('Reading card')).toBeTruthy();
    });

    // The shop link is already this screen's first row.
    it('keeps the shop link off its NFC sheet', () => {
      mockIdentify = { phase: 'nfc', generation: null };
      renderScreen();
      expect(lastSheetProps().hideNoCardExit).toBe(true);
    });

    it('gives the NFC sheet the read', () => {
      mockIdentify = { phase: 'nfc', generation: null };
      renderScreen();
      expect(lastSheetProps().nfc.phase).toBe('nfc');
      expect(lastSheetProps().nfc.retry).toBe(mockIdentifyStart);
    });

    it('ticks only the generation of the card that was read', () => {
      mockIdentify = { phase: 'done', generation: '3.1' };
      renderScreen();
      expect(mockSetPreference).toHaveBeenCalledWith('generationsInUse', [
        '3.1',
      ]);
    });

    // A re-render at 'done' must not write again.
    it('does not narrow again on a re-render with nothing new', () => {
      mockIdentify = { phase: 'done', generation: '3.1' };
      const view = renderScreen();
      mockSetPreference.mockClear();
      view.rerender(
        <SettingsScreen navigation={navigation} route={{} as any} />,
      );
      expect(mockSetPreference).not.toHaveBeenCalled();
    });

    // This tap must not come back as a dashboard reminder.
    it('leaves no reminder behind for the dashboard', () => {
      mockIdentify = { phase: 'done', generation: '3.1' };
      renderScreen();
      expect(mockResetLastTapped).toHaveBeenCalledTimes(1);
    });

    it('changes nothing until a card has been read', () => {
      mockIdentify = { phase: 'nfc', generation: null };
      renderScreen();
      expect(mockSetPreference).not.toHaveBeenCalled();
    });

    // A second card of the same generation narrows the selection again.
    it('narrows again when another card of the same generation is read', () => {
      mockIdentify = { phase: 'done', generation: '3.1' };
      const view = renderScreen();
      mockSetPreference.mockClear();

      mockIdentify = { phase: 'nfc', generation: '3.1' };
      view.rerender(
        <SettingsScreen navigation={navigation} route={{} as any} />,
      );
      expect(mockSetPreference).not.toHaveBeenCalled();

      mockIdentify = { phase: 'done', generation: '3.1' };
      view.rerender(
        <SettingsScreen navigation={navigation} route={{} as any} />,
      );
      expect(mockSetPreference).toHaveBeenCalledWith('generationsInUse', [
        '3.1',
      ]);
    });

    // Cancelling or finishing a read keeps the user in Settings.
    it('stays in Settings when the read is cancelled', () => {
      mockIdentify = { phase: 'nfc', generation: null };
      renderScreen();
      lastSheetProps().onCancel();
      expect(mockIdentifyCancel).toHaveBeenCalledTimes(1);
      expect(navigation.goBack).not.toHaveBeenCalled();
    });
  });

  it('renders on Android with the height keyboard behaviour', () => {
    const origOS = Platform.OS;
    Platform.OS = 'android';
    try {
      renderScreen();
      expect(screen.getByText(BUY_KEYCARD_LABEL)).toBeTruthy();
    } finally {
      Platform.OS = origOS;
    }
  });

  it('exposes a dashboard entry that opens Settings', () => {
    const nav = { navigate: jest.fn() } as any;
    dashboardEntry.navigate(nav);
    expect(nav.navigate).toHaveBeenCalledWith('Settings');
    expect(dashboardEntry.label).toBe('Settings');
  });

  describe('the Keycard purchase link', () => {
    it('opens the product site in the browser when there is a network', async () => {
      renderScreen();
      await pressBuy();
      expect(Linking.openURL).toHaveBeenCalledWith(KEYCARD_PURCHASE_URL);
    });

    it('shows it as a QR code without a network (always in the offline build)', async () => {
      mockConnected = false;
      renderScreen();
      await pressBuy();
      expect(mockNavigate).toHaveBeenCalledWith('UrlQR', {
        url: KEYCARD_PURCHASE_URL,
        title: BUY_KEYCARD_LABEL,
      });
      expect(Linking.openURL).not.toHaveBeenCalled();
    });
  });
});
