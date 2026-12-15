import React from 'react';
import { StyleSheet } from 'react-native';
import {
  act,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react-native';

import NFCBottomSheet from '../src/components/NFCBottomSheet';
import InspectCardScreen from '../src/screens/InspectCardScreen';
import theme from '../src/theme';
import { inspectCard, type CardFacts } from '../src/utils/cardInspection';

import {
  blankV3Select,
  filler,
  v3Select,
  v4Select,
} from './selectResponse.testUtils';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const RN = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text: RN.Text };
});

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => cb(),
}));

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

jest.mock('../src/components/NFCBottomSheet', () => jest.fn(() => null));
const MockNFCBottomSheet = NFCBottomSheet as jest.MockedFunction<
  typeof NFCBottomSheet
>;

jest.mock('../src/components/PrimaryButton', () => {
  const { Pressable, Text } = require('react-native');
  return ({
    label,
    onPress,
    icon: Icon,
    disabled,
    testID,
  }: {
    label: string;
    onPress: () => void;
    icon?: React.ComponentType<object>;
    disabled?: boolean;
    testID?: string;
  }) => (
    <Pressable onPress={onPress} disabled={disabled} testID={testID}>
      {Icon && <Icon />}
      <Text>{label}</Text>
    </Pressable>
  );
});

const mockUseInspectCard = jest.fn();
jest.mock('../src/hooks/keycard/useInspectCard', () => ({
  useInspectCard: () => mockUseInspectCard(),
}));

const mockUseReadCardIdentity = jest.fn();
jest.mock('../src/hooks/keycard/useReadCardIdentity', () => ({
  useReadCardIdentity: (...args: unknown[]) => mockUseReadCardIdentity(...args),
}));

jest.mock('../src/navigation/useBlockNativeBack', () => ({
  useBlockNativeBack: jest.fn(),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const mockStart = jest.fn();
const mockInspectCancel = jest.fn();
const mockStartIdentity = jest.fn();
const mockResetIdentity = jest.fn();
const mockIdentityCancel = jest.fn();

const navigation = {
  goBack: jest.fn(),
  navigate: jest.fn(),
  reset: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
  setOptions: jest.fn(),
} as any;

function inspectTap(phase: string, read: CardFacts | null = null) {
  return {
    phase,
    status: '',
    cardPresence: 'waiting',
    userCancels: 0,
    facts: read,
    start: mockStart,
    retry: mockStart,
    cancel: mockInspectCancel,
    reset: jest.fn(),
    openNFCSettings: undefined,
  };
}

function identityTap(
  phase = 'idle',
  result: { name: string; fingerprint: number } | null = null,
  userCancels = 0,
  pinBlocked = false,
) {
  return {
    phase,
    status: '',
    cardPresence: 'waiting',
    userCancels,
    pinBlocked,
    result,
    start: mockStartIdentity,
    retry: jest.fn(),
    cancel: mockIdentityCancel,
    reset: mockResetIdentity,
    submitPin: jest.fn(),
    openNFCSettings: undefined,
  };
}

function facts(...args: Parameters<typeof inspectCard>): CardFacts {
  const result = inspectCard(...args);
  if (result === null) {
    throw new Error('card not placed');
  }
  return result;
}

const READS = { name: null, genuine: true };

const NOT_INITIALIZED = () => facts(blankV3Select(), READS);
const NO_KEY = () => facts(v3Select(0x0301), { name: '', genuine: true });
const HAS_KEY = () =>
  facts(v3Select(0x0301, { keyUID: filler(32) }), {
    name: 'Savings',
    genuine: true,
  });
const BLOCKED = () =>
  facts(v4Select(0x0400, { status: 0x10, keyUID: filler(32) }), READS);
const ONE_ATTEMPT = () =>
  facts(v4Select(0x0400, { status: 0x11, keyUID: filler(32) }), READS);
const LEE = () =>
  facts(v4Select(0x0400, { status: 0x33, keyUID: filler(32) }), READS);

function renderScreen({
  inspect = inspectTap('idle'),
  identity = identityTap(),
} = {}) {
  mockUseInspectCard.mockReturnValue(inspect);
  mockUseReadCardIdentity.mockReturnValue(identity);
  return render(
    <InspectCardScreen navigation={navigation} route={undefined as any} />,
  );
}

function rerenderWith(
  view: ReturnType<typeof render>,
  state: Parameters<typeof renderScreen>[0],
) {
  mockUseInspectCard.mockReturnValue(state?.inspect ?? inspectTap('idle'));
  mockUseReadCardIdentity.mockReturnValue(state?.identity ?? identityTap());
  view.rerender(
    <InspectCardScreen navigation={navigation} route={undefined as any} />,
  );
}

const lastSheet = () => MockNFCBottomSheet.mock.calls.at(-1)?.[0];
const action = (id: string) => screen.getByTestId(`inspect-action-${id}`);
const hasNfcMark = (id: string) =>
  within(action(id)).queryByTestId('icon-nfcActivate') !== null;

const KEY = '01'.repeat(16);

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('InspectCardScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('the tap', () => {
    it('starts once on open', () => {
      const view = renderScreen();
      expect(mockStart).toHaveBeenCalledTimes(1);
      rerenderWith(view, { inspect: inspectTap('idle') });
      expect(mockStart).toHaveBeenCalledTimes(1);
    });

    it('does not start again when Apple Cancel puts the read back to idle', () => {
      const view = renderScreen({ inspect: inspectTap('nfc') });
      rerenderWith(view, { inspect: inspectTap('idle') });
      expect(mockStart).toHaveBeenCalledTimes(1);
    });

    it('asks for a tap and offers the read again, marked as a tap, once idle', () => {
      renderScreen();
      expect(
        screen.getByText("Tap your Keycard to see what's on it."),
      ).toBeTruthy();
      expect(
        within(screen.getByTestId('inspect-read')).queryByTestId(
          'icon-nfcActivate',
        ),
      ).not.toBeNull();
      mockStart.mockClear();
      fireEvent.press(screen.getByText('Read Keycard'));
      expect(mockStart).toHaveBeenCalledTimes(1);
    });

    it('ignores the read while a tap is under way', () => {
      renderScreen({ inspect: inspectTap('nfc') });
      mockStart.mockClear();
      fireEvent.press(screen.getByText('Read Keycard'));
      expect(mockStart).not.toHaveBeenCalled();
    });

    it('shows no card and no headline before a tap has finished', () => {
      renderScreen({ inspect: inspectTap('nfc') });
      expect(screen.queryByText(/This Keycard/)).toBeNull();
    });
  });

  describe('the sheet', () => {
    it("hands the inspection's tap to the sheet, with no success state for the read", () => {
      renderScreen({ inspect: inspectTap('nfc') });
      expect(lastSheet()?.nfc.phase).toBe('nfc');
      expect(lastSheet()?.showOnDone).toBeUndefined();
    });

    const pressCheck = () =>
      fireEvent.press(screen.getByText('Check fingerprint and name'));

    function startPinStep(
      phase: string,
      identity: ReturnType<typeof identityTap>['result'] = null,
      userCancels = 0,
    ) {
      const view = renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      pressCheck();
      rerenderWith(view, {
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap(phase, identity, userCancels),
      });
      return view;
    }

    it.each(['pin_entry', 'nfc', 'error', 'genuine_warning'])(
      "hands the sheet to the PIN step's tap while it is in '%s'",
      phase => {
        startPinStep(phase);
        expect(lastSheet()?.nfc.phase).toBe(phase);
        expect(lastSheet()?.nfc.retry).not.toBe(mockStart);
      },
    );

    it('keeps the sheet with the inspection until the PIN step is started', () => {
      renderScreen({
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap('idle'),
      });
      expect(lastSheet()?.nfc.retry).toBe(mockStart);
    });

    it('hands the sheet back to the inspection once the PIN step is done', () => {
      startPinStep('done', { name: 'Savings', fingerprint: 1 });
      expect(lastSheet()?.nfc.retry).toBe(mockStart);
    });

    it('leaves the screen when the first tap is cancelled', () => {
      renderScreen({ inspect: inspectTap('nfc') });
      act(() => lastSheet()?.onCancel());
      expect(mockInspectCancel).toHaveBeenCalledTimes(1);
      expect(navigation.goBack).toHaveBeenCalledTimes(1);
    });

    it('stays on the result when a later tap is cancelled', () => {
      renderScreen({ inspect: inspectTap('nfc', HAS_KEY()) });
      act(() => lastSheet()?.onCancel());
      expect(mockInspectCancel).toHaveBeenCalledTimes(1);
      expect(navigation.goBack).not.toHaveBeenCalled();
    });

    it('stays on the result when the PIN step is cancelled', () => {
      startPinStep('pin_entry');
      act(() => lastSheet()?.onCancel());
      expect(mockIdentityCancel).toHaveBeenCalledTimes(1);
      expect(mockInspectCancel).not.toHaveBeenCalled();
      expect(navigation.goBack).not.toHaveBeenCalled();
    });

    // Apple's Cancel idles the step in the same update that counts it.
    it("cancels the PIN step on Apple's Cancel and keeps it for the next try", () => {
      const view = startPinStep('nfc');
      rerenderWith(view, {
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap('idle', null, 1),
      });
      expect(mockIdentityCancel).toHaveBeenCalledTimes(1);
      expect(mockInspectCancel).not.toHaveBeenCalled();
      expect(navigation.goBack).not.toHaveBeenCalled();

      pressCheck();
      rerenderWith(view, {
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap('pin_entry', null, 1),
      });
      expect(lastSheet()?.nfc.phase).toBe('pin_entry');
      expect(mockIdentityCancel).toHaveBeenCalledTimes(1);
    });

    it('titles the screen', () => {
      renderScreen();
      expect(navigation.setOptions).toHaveBeenCalledWith({
        title: "What's on this Keycard?",
      });
    });
  });

  describe('what the card is', () => {
    it('not initialized: Initialize only, and no reset', () => {
      renderScreen({ inspect: inspectTap('done', NOT_INITIALIZED()) });
      expect(screen.getByText('This Keycard is not initialized.')).toBeTruthy();
      expect(screen.getByText('Initialize this Keycard')).toBeTruthy();
      expect(screen.queryByText('Factory reset')).toBeNull();
      expect(screen.getByText('Read another Keycard')).toBeTruthy();
    });

    it('set up with no key: Set up a key pair, then Factory reset', () => {
      renderScreen({ inspect: inspectTap('done', NO_KEY()) });
      expect(
        screen.getByText('This Keycard is set up but holds no key.'),
      ).toBeTruthy();
      expect(screen.getByText('Set up a key pair')).toBeTruthy();
      expect(screen.getByText('Factory reset')).toBeTruthy();
    });

    it('holds a key: Check fingerprint and name, then Factory reset', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      expect(screen.getByText('This Keycard holds a key.')).toBeTruthy();
      expect(screen.getByText('Check fingerprint and name')).toBeTruthy();
      expect(screen.getByText('Factory reset')).toBeTruthy();
    });

    it('PIN blocked: Unblock PIN, never the PIN step', () => {
      renderScreen({ inspect: inspectTap('done', BLOCKED()) });
      expect(screen.getByText("This Keycard's PIN is blocked.")).toBeTruthy();
      expect(screen.getByText('Unblock PIN')).toBeTruthy();
      expect(screen.queryByText('Check fingerprint and name')).toBeNull();
      expect(screen.getByText('Factory reset')).toBeTruthy();
    });

    it('says a LEE key cannot be rebuilt from a recovery phrase', () => {
      renderScreen({ inspect: inspectTap('done', LEE()) });
      expect(
        screen.getByText('Its key cannot be rebuilt from a recovery phrase.'),
      ).toBeTruthy();
    });

    it('says nothing about it on an ordinary card', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      expect(screen.queryByText(/recovery phrase/)).toBeNull();
    });

    it('warns at one PIN attempt left', () => {
      renderScreen({ inspect: inspectTap('done', ONE_ATTEMPT()) });
      expect(screen.getByText(/1 PIN attempt left/)).toBeTruthy();
    });

    it('does not warn at three', () => {
      renderScreen({
        inspect: inspectTap(
          'done',
          facts(v4Select(0x0400, { status: 0x13, keyUID: filler(32) }), READS),
        ),
      });
      expect(screen.queryByText(/wrong PIN blocks/)).toBeNull();
    });
  });

  describe('the rows', () => {
    it('shows what a 3.x card answered, each row only when it can', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      for (const [id, label, value] of [
        ['name', 'Name', 'Savings'],
        ['applet', 'Applet', '3.1'],
        ['pairing-slots', 'Free pairing slots', '5'],
        ['genuine', 'Genuine', 'Yes'],
      ]) {
        const row = within(screen.getByTestId(`inspect-row-${id}`));
        expect(row.getByText(label)).toBeTruthy();
        expect(row.getByText(value)).toBeTruthy();
      }
      expect(screen.queryByTestId('inspect-row-pin-attempts')).toBeNull();
      expect(screen.queryByTestId('inspect-row-fingerprint')).toBeNull();
    });

    it('shows a 4.0 card without a name or pairing slots', () => {
      renderScreen({ inspect: inspectTap('done', BLOCKED()) });
      expect(screen.getByTestId('inspect-row-pin-attempts')).toBeTruthy();
      expect(screen.queryByTestId('inspect-row-name')).toBeNull();
      expect(screen.queryByTestId('inspect-row-pairing-slots')).toBeNull();
    });

    it('marks a card that was not verified in the warning color', () => {
      renderScreen({
        inspect: inspectTap(
          'done',
          facts(v3Select(0x0301), { name: '', genuine: false }),
        ),
      });
      const value = within(screen.getByTestId('inspect-row-genuine')).getByText(
        'Not verified',
      );
      expect(StyleSheet.flatten(value.props.style).color).toBe(
        theme.colors.error,
      );
    });

    it('reads out a row as label and value', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      expect(
        screen.getByTestId('inspect-row-name').props.accessibilityLabel,
      ).toBe('Name: Savings');
    });
  });

  describe('the actions', () => {
    it('opens Initialize', () => {
      renderScreen({ inspect: inspectTap('done', NOT_INITIALIZED()) });
      fireEvent.press(screen.getByText('Initialize this Keycard'));
      expect(navigation.navigate).toHaveBeenCalledWith('InitCard');
    });

    it('opens the key pair menu', () => {
      renderScreen({ inspect: inspectTap('done', NO_KEY()) });
      fireEvent.press(screen.getByText('Set up a key pair'));
      expect(navigation.navigate).toHaveBeenCalledWith('KeyPairMenu');
    });

    it('starts the PIN step', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      fireEvent.press(screen.getByText('Check fingerprint and name'));
      expect(mockStartIdentity).toHaveBeenCalledTimes(1);
      expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('opens Unblock PIN bound to the inspected card', () => {
      renderScreen({ inspect: inspectTap('done', BLOCKED()) });
      fireEvent.press(screen.getByText('Unblock PIN'));
      expect(navigation.navigate).toHaveBeenCalledWith('UnblockPin', {
        cardKey: '01'.repeat(33),
      });
    });

    it('opens Factory reset bound to the inspected card', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      fireEvent.press(screen.getByText('Factory reset'));
      expect(navigation.navigate).toHaveBeenCalledWith('FactoryReset', {
        cardKey: KEY,
        lee: false,
      });
    });

    it('tells the reset when the key cannot be restored from a recovery phrase', () => {
      renderScreen({ inspect: inspectTap('done', LEE()) });
      fireEvent.press(screen.getByText('Factory reset'));
      expect(navigation.navigate).toHaveBeenCalledWith('FactoryReset', {
        cardKey: '01'.repeat(33),
        lee: true,
      });
    });

    it('reads another Keycard after forgetting the name and fingerprint of this one', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      mockStart.mockClear();
      fireEvent.press(screen.getByText('Read another Keycard'));
      expect(mockResetIdentity).toHaveBeenCalledTimes(1);
      expect(mockStart).toHaveBeenCalledTimes(1);
      expect(mockResetIdentity.mock.invocationCallOrder[0]).toBeLessThan(
        mockStart.mock.invocationCallOrder[0],
      );
    });

    it('marks only the actions that start a tap', () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      expect(hasNfcMark('check-identity')).toBe(true);
      expect(hasNfcMark('read-another')).toBe(true);
      expect(hasNfcMark('factory-reset')).toBe(false);
    });

    it.each([
      ['initialize', NOT_INITIALIZED],
      ['key-pair', NO_KEY],
      ['unblock-pin', BLOCKED],
    ] as const)('does not mark %s, which opens a screen first', (id, card) => {
      renderScreen({ inspect: inspectTap('done', card()) });
      expect(hasNfcMark(id)).toBe(false);
    });
  });

  describe('the PIN step', () => {
    // The step moves the card's counter, so the first tap's count would be stale.
    it('drops the PIN attempts row and the caution once the step has started', () => {
      renderScreen({ inspect: inspectTap('done', ONE_ATTEMPT()) });
      expect(screen.getByTestId('inspect-row-pin-attempts')).toBeTruthy();
      expect(screen.getByText(/wrong PIN blocks/)).toBeTruthy();

      fireEvent.press(screen.getByText('Check fingerprint and name'));

      expect(screen.queryByTestId('inspect-row-pin-attempts')).toBeNull();
      expect(screen.queryByText(/wrong PIN blocks/)).toBeNull();
    });

    // A cancelled or failed new read leaves the old facts on screen.
    it('keeps the counters hidden after Read another Keycard until a new read replaces the facts', () => {
      const first = ONE_ATTEMPT();
      const view = renderScreen({ inspect: inspectTap('done', first) });
      fireEvent.press(screen.getByText('Check fingerprint and name'));
      fireEvent.press(screen.getByText('Read another Keycard'));
      expect(screen.queryByTestId('inspect-row-pin-attempts')).toBeNull();
      expect(screen.queryByText(/wrong PIN blocks/)).toBeNull();

      rerenderWith(view, { inspect: inspectTap('done', ONE_ATTEMPT()) });
      expect(screen.getByTestId('inspect-row-pin-attempts')).toBeTruthy();
      expect(screen.getByText(/wrong PIN blocks/)).toBeTruthy();
    });

    it('hides the free pairing slots once the step has started, and shows them again for the next card', () => {
      const first = HAS_KEY();
      const view = renderScreen({ inspect: inspectTap('done', first) });
      expect(screen.getByTestId('inspect-row-pairing-slots')).toBeTruthy();

      fireEvent.press(screen.getByText('Check fingerprint and name'));
      expect(screen.queryByTestId('inspect-row-pairing-slots')).toBeNull();

      rerenderWith(view, { inspect: inspectTap('done', HAS_KEY()) });
      expect(screen.getByTestId('inspect-row-pairing-slots')).toBeTruthy();
    });

    // Cancel clears the runner's flag, so the screen has to keep the outcome.
    it('offers Unblock PIN, bound to the card, after the step blocked it and was cancelled', () => {
      const read = ONE_ATTEMPT();
      const view = renderScreen({ inspect: inspectTap('done', read) });
      fireEvent.press(screen.getByText('Check fingerprint and name'));
      rerenderWith(view, {
        inspect: inspectTap('done', read),
        identity: identityTap('error', null, 0, true),
      });
      rerenderWith(view, {
        inspect: inspectTap('done', read),
        identity: identityTap('idle'),
      });

      expect(screen.getByText("This Keycard's PIN is blocked.")).toBeTruthy();
      expect(screen.queryByText('Check fingerprint and name')).toBeNull();
      fireEvent.press(screen.getByText('Unblock PIN'));
      expect(navigation.navigate).toHaveBeenCalledWith('UnblockPin', {
        cardKey: read.cardKey,
      });
    });

    it("does not read a block from before the step as the step's", () => {
      const read = HAS_KEY();
      renderScreen({
        inspect: inspectTap('done', read),
        identity: identityTap('error', null, 0, true),
      });
      expect(screen.getByText('Check fingerprint and name')).toBeTruthy();
    });

    it("binds the PIN step to the inspected card's key", () => {
      renderScreen({ inspect: inspectTap('done', HAS_KEY()) });
      expect(mockUseReadCardIdentity).toHaveBeenLastCalledWith(KEY);
    });

    it('binds it to no card before a tap has finished', () => {
      renderScreen();
      expect(mockUseReadCardIdentity).toHaveBeenLastCalledWith(null);
    });

    it('adds the name and fingerprint, and drops the filled button', () => {
      renderScreen({
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap('done', {
          name: 'Savings',
          fingerprint: 0xabcdef12,
        }),
      });
      expect(
        within(screen.getByTestId('inspect-row-fingerprint')).getByText(
          'abcdef12',
        ),
      ).toBeTruthy();
      expect(screen.queryByText('Check fingerprint and name')).toBeNull();
      expect(screen.getByText('Factory reset')).toBeTruthy();
      expect(screen.getByText('Read another Keycard')).toBeTruthy();
    });

    it('shows the name of a 4.0 card it read, since the first tap could not', () => {
      renderScreen({
        inspect: inspectTap(
          'done',
          facts(v4Select(0x0400, { status: 0x13, keyUID: filler(32) }), READS),
        ),
        identity: identityTap('done', { name: 'Vault', fingerprint: 1 }),
      });
      expect(
        within(screen.getByTestId('inspect-row-name')).getByText('Vault'),
      ).toBeTruthy();
    });

    it('reads an unnamed card as "No name"', () => {
      renderScreen({
        inspect: inspectTap('done', HAS_KEY()),
        identity: identityTap('done', { name: '', fingerprint: 1 }),
      });
      expect(
        within(screen.getByTestId('inspect-row-name')).getByText('No name'),
      ).toBeTruthy();
    });
  });
});
