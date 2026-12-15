import React, { act } from 'react';
import { TextInput } from 'react-native';
import {
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';

import NFCBottomSheet from '../src/components/NFCBottomSheet';
import { deriveMnemonicFingerprint } from '../src/hooks/keycard/useVerifyMnemonic';
import SeedXorScreen from '../src/screens/keypair/SeedXorScreen';
import { encodeStandardSeedQr } from '../src/utils/seedQr';

import { SEED_XOR_VECTORS } from './seedXorVectors.testUtils';

const mockStartLoad = jest.fn();
const mockStartVerify = jest.fn();
const mockCancel = jest.fn();
const mockUseLoadKey = jest.fn();
const mockUseVerifyFingerprint = jest.fn();

jest.mock('@react-navigation/native', () => ({ useFocusEffect: jest.fn() }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const { Pressable, Text } = require('react-native');
  return {
    MD3DarkTheme: { colors: {} },
    Text,
    Button: ({ children, onPress, disabled }: any) => (
      <Pressable onPress={onPress} disabled={disabled}>
        <Text>{children}</Text>
      </Pressable>
    ),
  };
});

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

jest.mock('../src/components/NFCBottomSheet', () => jest.fn(() => null));

jest.mock('../src/components/BottomActionArea', () => {
  const { View } = require('react-native');
  return ({ children }: any) => (
    <View testID="bottom-action-area">{children}</View>
  );
});

jest.mock('../src/components/Camera', () => ({
  Camera: ({ onReadCode }: any) => {
    const { View } = require('react-native');
    return <View testID="camera" onReadCode={onReadCode} />;
  },
}));

jest.mock('../src/hooks/keycard/useLoadKey', () => ({
  useLoadKey: () => mockUseLoadKey(),
  deriveMnemonicKeyPair: (...derivedFrom: any[]) => ({ derivedFrom }),
}));

jest.mock('../src/hooks/keycard/useVerifyFingerprint', () => ({
  useVerifyFingerprint: () => mockUseVerifyFingerprint(),
}));

type Mode = 'import' | 'verify';

let beforeRemove: ((e: { preventDefault: () => void }) => void) | null = null;
const navigation = {
  addListener: jest.fn((_type: string, listener: any) => {
    beforeRemove = listener;
    return jest.fn();
  }),
  goBack: jest.fn(),
  isFocused: jest.fn(() => true),
  navigate: jest.fn(),
  reset: jest.fn(),
  setOptions: jest.fn(),
} as any;

function hookMock(start: jest.Mock, phase = 'idle', result: any = null) {
  return {
    phase,
    result,
    status: '',
    pinError: null,
    start,
    cancel: mockCancel,
    submitPin: jest.fn(),
    userCancels: 0,
  };
}

function setPhase(phase: string, result: any = null) {
  mockUseLoadKey.mockReturnValue({
    ...hookMock(mockStartLoad, phase, result),
    successMessage: 'Key pair has been added to Keycard',
  });
  mockUseVerifyFingerprint.mockReturnValue({
    ...hookMock(mockStartVerify, phase, result),
    successMessage: 'Compared with Keycard',
  });
}

function element(mode: Mode) {
  return (
    <SeedXorScreen
      navigation={navigation}
      route={{ key: 'SeedXor', name: 'SeedXor', params: { mode } } as any}
    />
  );
}

const renderScreen = (mode: Mode = 'import') => render(element(mode));

const wordInput = () => screen.UNSAFE_getAllByType(TextInput)[0];

function press(label: string) {
  fireEvent.press(screen.getByText(label));
}

function addPart(part: string) {
  fireEvent.changeText(wordInput(), part);
  press('Add part');
}

/** Adds the parts as a user does, going on from the summary after the second. */
function addParts(parts: string[]) {
  parts.forEach((part, i) => {
    if (i >= 2) {
      press('Add another part');
    }
    addPart(part);
  });
}

function finishPreparing() {
  act(() => {
    jest.runOnlyPendingTimers();
  });
}

/** True when the screen kept itself open. */
function goBack(): boolean {
  const preventDefault = jest.fn();
  act(() => beforeRemove!({ preventDefault }));
  return preventDefault.mock.calls.length > 0;
}

function scan(phrase: string) {
  act(() => {
    screen.getByTestId('camera').props.onReadCode({
      nativeEvent: { codeStringValue: encodeStandardSeedQr(phrase.split(' ')) },
    });
  });
}

const V12 = SEED_XOR_VECTORS[12];
const V18 = SEED_XOR_VECTORS[18];
const V24 = SEED_XOR_VECTORS[24];

describe('SeedXorScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    setPhase('idle');
  });

  describe('entering parts', () => {
    it('asks for the first part and its length', () => {
      renderScreen();
      expect(screen.getByText(/^Enter part 1\./)).toBeTruthy();
      for (const label of ['12 words', '18 words', '24 words']) {
        expect(screen.getByText(label)).toBeTruthy();
      }
    });

    it('fixes the length after the first part', () => {
      renderScreen();
      addPart(V12.parts[0]);
      expect(screen.getByText(/^Enter part 2\./)).toBeTruthy();
      expect(screen.queryByText('24 words')).toBeNull();
      expect(wordInput().props.value).toBe('');
    });

    it('does not add a part with words missing', () => {
      renderScreen();
      addPart(V12.parts[0].split(' ').slice(0, 11).join(' '));
      expect(screen.getByText(/^Enter part 1\./)).toBeTruthy();
    });

    it('keeps a refused part in the field with the reason', () => {
      renderScreen();
      const wrong = 'abandon '.repeat(12).trim();
      addPart(wrong);
      expect(screen.getByText(/not a valid phrase/)).toBeTruthy();
      expect(wordInput().props.value).toBe(wrong);

      fireEvent.changeText(wordInput(), V12.parts[0]);
      expect(screen.queryByText(/not a valid phrase/)).toBeNull();
    });

    it('refuses a part entered twice', () => {
      renderScreen();
      addParts([V12.parts[0], V12.parts[0]]);
      expect(screen.getByText('You already entered this part.')).toBeTruthy();
    });
  });

  describe('combined phrase', () => {
    it('shows the last word after every part from the second on', () => {
      renderScreen();
      addParts(V12.parts.slice(0, 2));
      expect(
        screen.getByText('Word 12 of the phrase from 2 parts'),
      ).toBeTruthy();
      expect(screen.queryByText('trade')).toBeNull();

      press('Add another part');
      addPart(V12.parts[2]);
      expect(
        screen.getByText('Word 12 of the phrase from 3 parts'),
      ).toBeTruthy();
      expect(screen.getByText('trade')).toBeTruthy();
    });

    it('never shows the rest of the phrase', () => {
      renderScreen();
      const expectHidden = () => {
        for (const word of V12.phrase.split(' ').slice(0, 11)) {
          expect(screen.queryByText(new RegExp(`\\b${word}\\b`))).toBeNull();
        }
      };
      addParts(V12.parts);
      expectHidden();
      press('Continue');
      finishPreparing();
      expectHidden();
    });

    it('combines 18-word parts', () => {
      renderScreen();
      press('18 words');
      addParts(V18.parts);
      expect(
        screen.getByText('Word 18 of the phrase from 3 parts'),
      ).toBeTruthy();
      expect(screen.getByText('sting')).toBeTruthy();
    });
  });

  describe('import', () => {
    it('shows the fingerprint before it asks for the card', () => {
      renderScreen();
      press('24 words');
      addParts(V24.parts);
      press('Continue');
      expect(screen.getByText('Preparing key material...')).toBeTruthy();
      finishPreparing();

      expect(screen.getByText(V24.fingerprint)).toBeTruthy();
      expect(mockStartLoad).not.toHaveBeenCalled();
    });

    it('loads the key the fingerprint belongs to, passphrase included', () => {
      renderScreen();
      addParts(V12.parts);
      fireEvent.changeText(
        screen.getByPlaceholderText('Passphrase (optional)'),
        'mysecret',
      );
      press('Continue');
      finishPreparing();
      // From the same separate implementation as the vectors.
      expect(screen.getByText('dc964266')).toBeTruthy();

      press('Import to Keycard');
      finishPreparing();
      expect(mockStartLoad).toHaveBeenCalledTimes(1);
      expect(mockStartLoad).toHaveBeenCalledWith({
        derivedFrom: [V12.phrase.split(' '), 'mysecret'],
      });
    });

    it('goes to the Dashboard with the toast when the key is on the card', () => {
      const view = renderScreen();
      addParts(V12.parts);
      setPhase('done');
      view.rerender(element('import'));
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [
          {
            name: 'Dashboard',
            params: { toast: 'Key pair has been added to Keycard' },
          },
        ],
      });
    });
  });

  describe('verify', () => {
    it('compares the fingerprint with the card right after the summary', () => {
      renderScreen('verify');
      addParts(V12.parts);
      press('Verify');
      finishPreparing();
      expect(mockStartVerify).toHaveBeenCalledWith(
        deriveMnemonicFingerprint(V12.phrase.split(' ')),
      );
      expect(mockStartLoad).not.toHaveBeenCalled();
    });

    it('takes the passphrase into the comparison', () => {
      renderScreen('verify');
      addParts(V12.parts);
      fireEvent.changeText(
        screen.getByPlaceholderText('Passphrase (optional)'),
        'mysecret',
      );
      press('Verify');
      finishPreparing();
      expect(mockStartVerify).toHaveBeenCalledWith(0xdc964266);
    });

    it.each([
      ['match', 'Seed XOR parts match'],
      ['mismatch', 'Seed XOR parts do not match'],
    ])('holds on a %s until OK', (result, text) => {
      setPhase('done', result);
      renderScreen('verify');
      expect(screen.getByTestId(`verify-${result}`)).toBeTruthy();
      expect(screen.getByText(text)).toBeTruthy();
      expect(navigation.reset).not.toHaveBeenCalled();

      press('OK');
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: 'Dashboard', params: { toast: undefined } }],
      });
    });
  });

  describe('back', () => {
    it('leaves from the first part', () => {
      renderScreen();
      expect(goBack()).toBe(false);
    });

    it('reopens the part before', () => {
      renderScreen();
      addPart(V12.parts[0]);
      expect(goBack()).toBe(true);
      expect(screen.getByText(/^Enter part 1\./)).toBeTruthy();
      expect(wordInput().props.value).toBe(V12.parts[0]);
      expect(screen.getByText('24 words')).toBeTruthy();
      expect(goBack()).toBe(false);
    });

    it('goes from the fingerprint to the summary to the last part', () => {
      renderScreen();
      addParts(V12.parts);
      press('Continue');
      finishPreparing();

      expect(goBack()).toBe(true);
      expect(screen.getByText('trade')).toBeTruthy();

      expect(goBack()).toBe(true);
      expect(screen.getByText(/^Enter part 3\./)).toBeTruthy();
      expect(wordInput().props.value).toBe(V12.parts[2]);
    });

    it('drops an extra part being typed and returns to the summary', () => {
      renderScreen();
      addParts(V12.parts);
      press('Add another part');
      fireEvent.changeText(wordInput(), 'abandon');
      expect(goBack()).toBe(true);
      expect(screen.getByText('trade')).toBeTruthy();

      press('Add another part');
      expect(wordInput().props.value).toBe('');
    });

    it('keeps the passphrase on the way back to the summary', () => {
      renderScreen();
      addParts(V12.parts);
      fireEvent.changeText(
        screen.getByPlaceholderText('Passphrase (optional)'),
        'mysecret',
      );
      press('Continue');
      finishPreparing();
      goBack();
      expect(
        screen.getByPlaceholderText('Passphrase (optional)').props.value,
      ).toBe('mysecret');
    });

    it('keeps the parts the shown fingerprint is being derived from', () => {
      renderScreen();
      addParts(V12.parts);
      press('Continue');
      expect(goBack()).toBe(true);
      finishPreparing();
      expect(screen.getByText('60259e7d')).toBeTruthy();

      press('Import to Keycard');
      finishPreparing();
      expect(mockStartLoad).toHaveBeenCalledWith({
        derivedFrom: [V12.phrase.split(' '), undefined],
      });
    });

    it('keeps the parts a verify is preparing', () => {
      renderScreen('verify');
      addParts(V12.parts);
      press('Verify');
      expect(goBack()).toBe(true);
      finishPreparing();
      expect(mockStartVerify).toHaveBeenCalledWith(0x60259e7d);
      expect(screen.getByText('trade')).toBeTruthy();
    });

    it('lets the reset of a review opened above remove it', () => {
      renderScreen();
      addParts(V12.parts);
      navigation.isFocused.mockReturnValue(false);
      expect(goBack()).toBe(false);
      expect(screen.getByText('trade')).toBeTruthy();
      navigation.isFocused.mockReturnValue(true);
    });

    it('only cancels a tap', () => {
      setPhase('nfc');
      renderScreen();
      expect(goBack()).toBe(true);
      expect(mockCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('SeedQR', () => {
    it('fills the first part and takes its length from the code', () => {
      renderScreen();
      fireEvent.press(screen.getByTestId('scan-seedqr-button'));
      scan(V24.parts[0]);
      expect(screen.queryByTestId('camera')).toBeNull();
      expect(wordInput().props.value).toBe(V24.parts[0]);
      expect(screen.getByText('24/24 words')).toBeTruthy();
    });

    it('refuses a later part of another length and keeps scanning', () => {
      renderScreen();
      addPart(V12.parts[0]);
      fireEvent.press(screen.getByTestId('scan-seedqr-button'));
      scan(V24.parts[0]);
      expect(
        screen.getByText('This SeedQR has 24 words. Scan one with 12.'),
      ).toBeTruthy();
      scan(V12.parts[1]);
      expect(wordInput().props.value).toBe(V12.parts[1]);
    });

    it('is not offered for a later part of 18 words, which has no SeedQR', () => {
      renderScreen();
      press('18 words');
      expect(screen.getByTestId('scan-seedqr-button')).toBeTruthy();
      addPart(V18.parts[0]);
      expect(screen.queryByTestId('scan-seedqr-button')).toBeNull();
    });

    it('closes on back', () => {
      renderScreen();
      fireEvent.press(screen.getByTestId('scan-seedqr-button'));
      expect(goBack()).toBe(true);
      expect(screen.queryByTestId('camera')).toBeNull();
    });
  });

  it('keeps its buttons in the bottom action area and stays on cancel', () => {
    renderScreen();
    expect(
      within(screen.getByTestId('bottom-action-area')).getByText('Add part'),
    ).toBeTruthy();
    const sheet = NFCBottomSheet as unknown as jest.Mock;
    act(() => sheet.mock.calls[0][0].onCancel());
    expect(mockCancel).toHaveBeenCalledTimes(1);
    expect(navigation.goBack).not.toHaveBeenCalled();
  });
});
