import React from 'react';
import { StyleSheet } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';

import {
  ALLOW_COPY_HINT,
  ALLOW_COPY_LABEL,
  APP_CLEARS_HINT,
  CLEAR_AFTER_HEADING,
  IOS_CLEARS_HINT,
  UNIVERSAL_CLIPBOARD_HINT,
  UNIVERSAL_CLIPBOARD_LABEL,
} from '../src/constants/clipboard';
import ClipboardSettingsScreen from '../src/screens/ClipboardSettingsScreen';
import type { Preferences } from '../src/storage/preferencesStorage';

import { testPreferences as mockTestPreferences } from './preferences.testUtils';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 34, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text };
});

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

let mockPreferences: Partial<Preferences>;
const mockSetPreference = jest.fn();
jest.mock('../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: mockTestPreferences(mockPreferences),
    setPreference: mockSetPreference,
  }),
}));

function renderScreen(preferences: Partial<Preferences> = {}) {
  mockPreferences = preferences;
  return render(<ClipboardSettingsScreen />);
}

const allowCopying = () =>
  screen.getByRole('switch', { name: ALLOW_COPY_LABEL });

const radios = () =>
  screen
    .getAllByRole('radio')
    .map(({ props }) => [
      props.accessibilityLabel,
      props.accessibilityState.checked,
    ]);

describe('ClipboardSettingsScreen', () => {
  beforeEach(() => mockSetPreference.mockClear());

  it('starts with copying off and nothing else to set', () => {
    renderScreen();
    expect(allowCopying().props.value).toBe(false);
    expect(screen.getByText(ALLOW_COPY_HINT)).toBeTruthy();
    expect(screen.queryByText(CLEAR_AFTER_HEADING)).toBeNull();
    expect(screen.queryAllByRole('radio')).toHaveLength(0);
    expect(screen.queryByText(UNIVERSAL_CLIPBOARD_LABEL)).toBeNull();
  });

  it('allows copying', () => {
    renderScreen();
    fireEvent(allowCopying(), 'valueChange', true);
    expect(mockSetPreference).toHaveBeenCalledWith('secretCopyEnabled', true);
  });

  it('lists the times with two minutes picked', () => {
    renderScreen({ secretCopyEnabled: true });
    expect(screen.getByText(CLEAR_AFTER_HEADING)).toBeTruthy();
    expect(radios()).toEqual([
      ['30 seconds', false],
      ['1 minute', false],
      ['2 minutes', true],
      ['5 minutes', false],
      ['Never', false],
    ]);
  });

  it.each([
    ['30 seconds', '30'],
    ['1 minute', '60'],
    ['5 minutes', '300'],
    ['Never', 'never'],
  ])('picks %s', (label, value) => {
    renderScreen({ secretCopyEnabled: true });
    fireEvent.press(screen.getByLabelText(label));
    expect(mockSetPreference).toHaveBeenCalledWith('secretClearAfter', value);
  });

  it('says that iOS clears it', () => {
    renderScreen({ secretCopyEnabled: true });
    expect(screen.getByText(IOS_CLEARS_HINT)).toBeTruthy();
    expect(screen.queryByText(APP_CLEARS_HINT)).toBeNull();
  });

  it('offers Universal Clipboard, off', () => {
    renderScreen({ secretCopyEnabled: true });
    expect(screen.getByText(UNIVERSAL_CLIPBOARD_HINT)).toBeTruthy();
    const universal = screen.getByRole('switch', {
      name: UNIVERSAL_CLIPBOARD_LABEL,
    });
    expect(universal.props.value).toBe(false);
    fireEvent(universal, 'valueChange', true);
    expect(mockSetPreference).toHaveBeenCalledWith(
      'universalClipboardEnabled',
      true,
    );
  });

  it('ends above the bottom inset', () => {
    renderScreen();
    const { contentContainerStyle } = screen.root.props;
    expect(StyleSheet.flatten(contentContainerStyle).paddingBottom).toBe(50);
  });
});
