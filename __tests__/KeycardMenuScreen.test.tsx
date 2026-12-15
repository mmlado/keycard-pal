import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import KeycardMenuScreen, {
  dashboardEntry,
} from '../src/screens/KeycardMenuScreen';

import { testPreferences as mockTestPreferences } from './preferences.testUtils';

const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text };
});

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

// These assertions describe the list layout's rows, so pin the preference.
let mockGenerationsInUse: ('3.1' | '4.0')[] = ['3.1', '4.0'];
let mockDeveloperCardOptions: 'unset' | 'shown' | 'hidden' = 'unset';
let mockInstallLockSupported = true;

jest.mock('../src/utils/installLockSupport', () => ({
  get INSTALL_LOCK_SUPPORTED() {
    return mockInstallLockSupported;
  },
}));

jest.mock('../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: mockTestPreferences({
      dashboardLayout: 'list',
      developerCardOptions: mockDeveloperCardOptions,
      generationsInUse: mockGenerationsInUse,
    }),
    setPreference: jest.fn(),
  }),
}));

const navigation = { navigate: jest.fn() } as any;
const route = { key: 'KeycardMenu', name: 'KeycardMenu' } as any;

function renderScreen() {
  return render(<KeycardMenuScreen navigation={navigation} route={route} />);
}

describe('KeycardMenuScreen', () => {
  beforeEach(() => {
    navigation.navigate.mockClear();
    mockGenerationsInUse = ['3.1', '4.0'];
    mockDeveloperCardOptions = 'unset';
    mockInstallLockSupported = true;
    mockInsets.bottom = 0;
  });

  describe('Developer cards', () => {
    it('is left out until the Settings switch is on', () => {
      renderScreen();
      expect(screen.queryByText('Developer cards')).toBeNull();
    });

    it('is left out when the user turned the switch off', () => {
      mockDeveloperCardOptions = 'hidden';
      renderScreen();
      expect(screen.queryByText('Developer cards')).toBeNull();
    });

    it('is the last entry once the switch is on, and opens its menu', () => {
      mockDeveloperCardOptions = 'shown';
      renderScreen();
      const labels = screen
        .getAllByText(/./)
        .map(node => node.props.children)
        .filter(text => typeof text === 'string');
      expect(labels[labels.length - 1]).toBe('Developer cards');
      fireEvent.press(screen.getByText('Developer cards'));
      expect(navigation.navigate).toHaveBeenCalledWith('DeveloperCardsMenu');
    });

    it('is left out when only 3.x cards are ticked', () => {
      mockDeveloperCardOptions = 'shown';
      mockGenerationsInUse = ['3.1'];
      renderScreen();
      expect(screen.queryByText('Developer cards')).toBeNull();
    });

    it('is left out where the install lock is not supported', () => {
      mockDeveloperCardOptions = 'shown';
      mockInstallLockSupported = false;
      renderScreen();
      expect(screen.queryByText('Developer cards')).toBeNull();
    });
  });

  it('keeps the last entry above the bottom inset', () => {
    mockInsets.bottom = 34;
    const { toJSON } = renderScreen();
    const root = toJSON() as any;
    expect(StyleSheet.flatten(root.props.style).paddingBottom).toBe(34);
  });

  it('renders the requested submenu items', () => {
    renderScreen();
    expect(screen.getByText("What's on this Keycard?")).toBeTruthy();
    expect(screen.getByText('Initialize')).toBeTruthy();
    expect(screen.getByText('Key pair')).toBeTruthy();
    expect(screen.getByText('Derive with BIP85')).toBeTruthy();
    expect(screen.getByText('Set card name')).toBeTruthy();
    expect(screen.getByText('Secrets')).toBeTruthy();
    expect(screen.getByText('Manage pairing slots')).toBeTruthy();
    expect(screen.getByText('Factory reset')).toBeTruthy();
  });

  it('shows a leading icon on every row', () => {
    renderScreen();
    for (const index of [0, 1, 2, 3, 4, 5, 6, 7]) {
      expect(screen.getByTestId(`menu-icon-${index}`)).toBeTruthy();
    }
  });

  it('shows the NFC indicator only for direct NFC actions', () => {
    renderScreen();
    const marked = [0, 1, 2, 3, 4, 5, 6, 7].filter(
      index => screen.queryByTestId(`menu-nfc-indicator-${index}`) !== null,
    );
    // What's on this Keycard?, Initialize and Manage pairing slots.
    expect(marked).toEqual([0, 1, 6]);
  });

  it('puts the inspection first, since it is the step for a card the user is unsure of', () => {
    renderScreen();
    const labels = screen
      .getAllByText(/./)
      .map(node => node.props.children)
      .filter(text => typeof text === 'string');
    expect(labels[0]).toBe("What's on this Keycard?");
  });

  it('renders the NFC indicator with the primary accent color', () => {
    renderScreen();
    expect(screen.getByTestId('menu-nfc-indicator-0').props.color).toBe(
      '#FF6400',
    );
  });

  it('navigates to the expected screens', () => {
    renderScreen();
    for (const [label, destination] of [
      ["What's on this Keycard?", 'InspectCard'],
      ['Initialize', 'InitCard'],
      ['Key pair', 'KeyPairMenu'],
      ['Derive with BIP85', 'Bip85Menu'],
      ['Set card name', 'SetCardName'],
      ['Secrets', 'SecretsMenu'],
      ['Manage pairing slots', 'PairingSlots'],
      ['Factory reset', 'FactoryReset'],
    ] as const) {
      fireEvent.press(screen.getByText(label));
      expect(navigation.navigate).toHaveBeenCalledWith(destination);
    }
  });

  // It reads whatever card is tapped, so it never depends on the Keycards in use.
  describe('inspection entry', () => {
    it.each([[['3.1']], [['4.0']]] as const)(
      'stays when %j is ticked',
      generations => {
        mockGenerationsInUse = [...generations];
        renderScreen();
        expect(screen.getByText("What's on this Keycard?")).toBeTruthy();
      },
    );
  });

  // The entry stays for anyone who ticked a card that has pairing slots.
  describe('pairing slots entry', () => {
    it('is hidden when only 4.x cards are ticked', () => {
      mockGenerationsInUse = ['4.0'];
      renderScreen();
      expect(screen.queryByText('Manage pairing slots')).toBeNull();
      expect(screen.getByText('Factory reset')).toBeTruthy();
    });

    it('stays when 3.x cards are ticked', () => {
      mockGenerationsInUse = ['3.1'];
      renderScreen();
      expect(screen.getByText('Manage pairing slots')).toBeTruthy();
    });
  });

  // The entry stays for anyone who ticked a card that can derive BIP85.
  describe('BIP85 entry', () => {
    it('is hidden when only 3.x cards are ticked', () => {
      mockGenerationsInUse = ['3.1'];
      renderScreen();
      expect(screen.queryByText('Derive with BIP85')).toBeNull();
      expect(screen.getByText('Key pair')).toBeTruthy();
    });

    it('stays when 4.x cards are ticked', () => {
      mockGenerationsInUse = ['4.0'];
      renderScreen();
      expect(screen.getByText('Derive with BIP85')).toBeTruthy();
    });
  });

  describe('dashboardEntry', () => {
    it('has the correct label', () => {
      expect(dashboardEntry.label).toBe('Keycard');
    });

    it('navigates to KeycardMenu when invoked', () => {
      const nav = { navigate: jest.fn() } as any;
      dashboardEntry.navigate(nav);
      expect(nav.navigate).toHaveBeenCalledWith('KeycardMenu');
    });
  });
});
