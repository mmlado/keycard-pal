import React from 'react';
import { render, screen } from '@testing-library/react-native';

import {
  APP_CLEARS_HINT,
  IOS_CLEARS_HINT,
  UNIVERSAL_CLIPBOARD_LABEL,
} from '../../src/constants/clipboard';
import ClipboardSettingsScreen from '../../src/screens/ClipboardSettingsScreen';

import { testPreferences as mockTestPreferences } from '../preferences.testUtils';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text };
});

jest.mock('../../src/assets/icons', () => require('../../__mocks__/iconsMock'));

jest.mock('../../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: mockTestPreferences({ secretCopyEnabled: true }),
    setPreference: jest.fn(),
  }),
}));

describe('ClipboardSettingsScreen on Android', () => {
  it('says that the app clears the copy only while it is open', () => {
    render(<ClipboardSettingsScreen />);
    expect(screen.getAllByRole('radio')).toHaveLength(5);
    expect(screen.getByText(APP_CLEARS_HINT)).toBeTruthy();
    expect(screen.queryByText(IOS_CLEARS_HINT)).toBeNull();
  });

  it('has no Universal Clipboard', () => {
    render(<ClipboardSettingsScreen />);
    expect(screen.queryByText(UNIVERSAL_CLIPBOARD_LABEL)).toBeNull();
  });
});
