import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import CopySecretButton from '../src/components/CopySecretButton';
import type { Preferences } from '../src/storage/preferencesStorage';

import { testPreferences as mockTestPreferences } from './preferences.testUtils';

jest.mock('react-native-paper', () => {
  const { Pressable, Text } = require('react-native');
  return {
    Button: ({ children, onPress }: any) => (
      <Pressable onPress={onPress}>
        <Text>{children}</Text>
      </Pressable>
    ),
  };
});

let mockPreferences: Partial<Preferences>;
jest.mock('../src/hooks/usePreferences', () => ({
  usePreferences: () => ({
    preferences: mockTestPreferences(mockPreferences),
    setPreference: jest.fn(),
  }),
}));

const mockCopySecret = jest.fn();
jest.mock('../src/utils/secretClipboard', () => ({
  copySecret: (...args: unknown[]) => mockCopySecret(...args),
}));

const SECRET = 'ab'.repeat(32);

async function press(label: string) {
  await act(async () => {
    fireEvent.press(screen.getByText(label));
  });
}

const pass = (ms: number) => act(() => jest.advanceTimersByTime(ms));

describe('CopySecretButton', () => {
  let announce: jest.SpyInstance;

  beforeEach(() => {
    mockPreferences = { secretCopyEnabled: true };
    mockCopySecret.mockReset();
    mockCopySecret.mockResolvedValue(undefined);
    announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
    announce.mockClear();
  });

  it('is not there until copying is allowed', () => {
    mockPreferences = {};
    render(<CopySecretButton secret={SECRET} />);
    expect(screen.toJSON()).toBeNull();
  });

  it('copies the secret with the time and the reach chosen in Settings', async () => {
    mockPreferences = {
      secretCopyEnabled: true,
      secretClearAfter: '300',
      universalClipboardEnabled: true,
    };
    render(<CopySecretButton secret={SECRET} />);
    await press('Copy');
    expect(mockCopySecret).toHaveBeenCalledTimes(1);
    expect(mockCopySecret).toHaveBeenCalledWith(SECRET, {
      clearAfter: '300',
      universalClipboard: true,
    });
  });

  it('says Copied for two seconds, to a screen reader too', async () => {
    render(<CopySecretButton secret={SECRET} />);
    await press('Copy');
    expect(announce).toHaveBeenCalledWith('Copied');
    pass(1999);
    expect(screen.getByText('Copied')).toBeTruthy();
    pass(1);
    expect(screen.getByText('Copy')).toBeTruthy();
  });

  it('starts the two seconds again at a second press', async () => {
    render(<CopySecretButton secret={SECRET} />);
    await press('Copy');
    pass(1500);
    await press('Copied');
    pass(1500);
    expect(screen.getByText('Copied')).toBeTruthy();
    pass(500);
    expect(screen.getByText('Copy')).toBeTruthy();
    expect(mockCopySecret).toHaveBeenCalledTimes(2);
  });

  it('does not say Copied when nothing was copied', async () => {
    mockCopySecret.mockRejectedValue(new Error('refused'));
    render(<CopySecretButton secret={SECRET} />);
    await press('Copy');
    expect(screen.getByText('Copy')).toBeTruthy();
    expect(announce).not.toHaveBeenCalled();
  });
});
