/* eslint-disable no-bitwise */
import { act, renderHook } from '@testing-library/react-native';

import { UNREADABLE_CARD_STATUS } from '../src/hooks/keycard/useIdentifyCard';
import { useInspectCard } from '../src/hooks/keycard/useInspectCard';

import {
  insertCard,
  mockCommandset,
  mockStartNFC,
  mockStopNFC,
  mockStopNFCWithError,
  mockStopNFCWithMessage,
  resetFakeCard,
  tapCard,
} from './fakeCard.testUtils';
import {
  blankV3Select,
  filler,
  v3Select,
  v4Select,
} from './selectResponse.testUtils';

jest.mock(
  'react-native-keycard',
  () => require('./fakeCard.testUtils').bridgeModule,
);
jest.mock('keycard-sdk', () => require('./fakeCard.testUtils').sdkModule());

const mockCheckGenuine = jest.fn();
jest.mock('../src/utils/genuineCheck', () => ({
  checkGenuine: (...args: unknown[]) => mockCheckGenuine(...args),
}));

// Everything that opens a channel, pairs or needs the PIN; an inspection must reach none of it.
const mockSelect = jest.fn();
const mockGetData = jest.fn();
const mockBeyondPlainReads = {
  autoPair: jest.fn(),
  autoOpenSecureChannel: jest.fn(),
  openSecureChannel: jest.fn(),
  verifyPIN: jest.fn(),
  exportKey: jest.fn(),
  getStatus: jest.fn(),
};
const mockCmdSet: { select: jest.Mock; applicationInfo: unknown } & Record<
  string,
  unknown
> = {
  select: mockSelect,
  applicationInfo: null,
  getData: mockGetData,
  ...mockBeyondPlainReads,
};

const TAG_LOST = 'CardIO Error: Error: Tag was lost.';

function name(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  return new Uint8Array([0x20 | bytes.length, ...bytes]);
}

async function tap(appInfo: unknown) {
  mockCmdSet.applicationInfo = appInfo;
  const hook = renderHook(() => useInspectCard());
  await act(async () => {
    hook.result.current.start();
  });
  await act(async () => {
    await tapCard();
  });
  return hook;
}

beforeEach(() => {
  resetFakeCard();
  mockSelect.mockReset().mockResolvedValue({ sw: 0x9000 });
  mockGetData
    .mockReset()
    .mockResolvedValue({ sw: 0x9000, data: name('Savings') });
  mockCheckGenuine.mockReset().mockResolvedValue(true);
  Object.values(mockBeyondPlainReads).forEach(fn => fn.mockReset());
  mockCmdSet.applicationInfo = null;
  insertCard(mockCmdSet);
});

describe('useInspectCard', () => {
  it('starts idle and knows nothing about the card', () => {
    const { result } = renderHook(() => useInspectCard());
    expect(result.current.phase).toBe('idle');
    expect(result.current.facts).toBeNull();
  });

  describe('3.x', () => {
    it('reads the name and the genuine check on a card that holds a key', async () => {
      const { result } = await tap(
        v3Select(0x0301, { keyUID: filler(32), freePairingSlots: 4 }),
      );
      expect(result.current.phase).toBe('done');
      expect(result.current.facts).toMatchObject({
        generation: '3.1',
        initialized: true,
        hasKey: true,
        freePairingSlots: 4,
        name: 'Savings',
        genuine: true,
      });
      expect(mockGetData).toHaveBeenCalledWith(0x00);
      expect(mockCheckGenuine).toHaveBeenCalledTimes(1);
    });

    it('reads an unnamed card as an empty name', async () => {
      mockGetData.mockResolvedValue({ sw: 0x9000, data: new Uint8Array() });
      const { result } = await tap(v3Select(0x0301));
      expect(result.current.facts?.name).toBe('');
    });

    it('reports a card that failed the genuine check', async () => {
      mockCheckGenuine.mockResolvedValue(false);
      const { result } = await tap(v3Select(0x0301));
      expect(result.current.facts?.genuine).toBe(false);
    });

    it('reads a blank card without asking it for a name', async () => {
      const { result } = await tap(blankV3Select());
      expect(result.current.phase).toBe('done');
      expect(result.current.facts).toMatchObject({
        initialized: false,
        hasKey: false,
        name: null,
        cardKey: null,
      });
      expect(mockGetData).not.toHaveBeenCalled();
    });

    it('still shows the card when the name read is refused', async () => {
      mockGetData.mockResolvedValue({ sw: 0x6985, data: new Uint8Array() });
      const { result } = await tap(v3Select(0x0301));
      expect(result.current.phase).toBe('done');
      expect(result.current.facts?.name).toBeNull();
    });

    it('still shows the card when a read throws for a card reason', async () => {
      mockGetData.mockRejectedValue(new Error('SW 0x6D00'));
      mockCheckGenuine.mockRejectedValue(new Error('IDENT failed: 0x6D00'));
      const { result } = await tap(v3Select(0x0301));
      expect(result.current.phase).toBe('done');
      expect(result.current.facts).toMatchObject({
        name: null,
        // No verdict: the check never ran.
        genuine: null,
      });
    });
  });

  describe('4.0', () => {
    it('sends nothing beyond SELECT and reads trust from it', async () => {
      const { result } = await tap(
        v4Select(0x0400, { status: 0x13, keyUID: filler(32) }),
      );
      expect(result.current.facts).toMatchObject({
        generation: '4.0',
        pinAttemptsLeft: 3,
        name: null,
        genuine: true,
      });
      expect(mockSelect).toHaveBeenCalledTimes(1);
      expect(mockGetData).not.toHaveBeenCalled();
      expect(mockCheckGenuine).not.toHaveBeenCalled();
    });

    it('reads a certificate from no trusted CA as not verified, and still shows the card', async () => {
      mockSelect.mockRejectedValue(
        new Error(
          'Card certificate verification failed: unknown CA public key and card not whitelisted',
        ),
      );
      const { result } = await tap(v4Select(0x0400, { status: 0x13 }));
      expect(result.current.phase).toBe('done');
      expect(result.current.facts).toMatchObject({
        genuine: false,
        pinAttemptsLeft: 3,
      });
    });
  });

  it.each([
    ['a 3.x', () => v3Select(0x0302, { keyUID: filler(32) })],
    ['a blank 3.x', () => blankV3Select()],
    ['a 4.0', () => v4Select(0x0400, { keyUID: filler(32) })],
  ])('opens no channel and needs no PIN on %s card', async (_label, build) => {
    await tap(build());
    for (const command of Object.values(mockBeyondPlainReads)) {
      expect(command).not.toHaveBeenCalled();
    }
  });

  it('passes no saved approvals, so an approved card cannot read as trusted', async () => {
    await tap(v4Select(0x0400));
    expect(mockCommandset).toHaveBeenCalledTimes(1);
    expect(mockCommandset.mock.calls[0][2]).toEqual([]);
  });

  it('refuses a card below the floor with the session message', async () => {
    const { result } = await tap(v3Select(0x0300));
    expect(result.current.phase).toBe('error');
    expect(result.current.facts).toBeNull();
    expect(result.current.status).toBe(
      'This Keycard runs applet 3.0. Keycard Pal needs applet 3.1 or newer.',
    );
  });

  it('fails in plain words when the card told it nothing', async () => {
    const { result } = await tap(null);
    expect(result.current.phase).toBe('error');
    expect(result.current.status).toBe(UNREADABLE_CARD_STATUS);
  });

  describe('a card that leaves the field', () => {
    it('waits for a re-tap when SELECT is cut off', async () => {
      mockSelect.mockRejectedValueOnce(new Error(TAG_LOST));
      const { result } = await tap(v3Select(0x0302));
      expect(result.current.phase).toBe('nfc');
      expect(result.current.cardPresence).toBe('lost');
      expect(mockStopNFCWithError).not.toHaveBeenCalled();

      await act(async () => {
        await tapCard();
      });
      expect(result.current.phase).toBe('done');
    });

    it('waits for a re-tap when a plain read is cut off, and does not show a card without it', async () => {
      mockGetData.mockRejectedValueOnce(new Error(TAG_LOST));
      const { result } = await tap(v3Select(0x0302));
      expect(result.current.phase).toBe('nfc');
      expect(result.current.facts).toBeNull();

      await act(async () => {
        await tapCard();
      });
      expect(result.current.phase).toBe('done');
      expect(result.current.facts?.name).toBe('Savings');
    });

    it('does the same when the genuine check is cut off', async () => {
      mockCheckGenuine.mockRejectedValueOnce(new Error(TAG_LOST));
      const { result } = await tap(v3Select(0x0302));
      expect(result.current.phase).toBe('nfc');
      expect(result.current.facts).toBeNull();
    });
  });

  it('words the iOS sheet as a read', async () => {
    await tap(v3Select(0x0302));
    expect(mockStopNFCWithMessage).toHaveBeenCalledWith('Keycard read.');
  });

  it('restarts the reader through retry after an error', async () => {
    const { result } = await tap(null);
    expect(result.current.retry).toBe(result.current.start);

    mockCmdSet.applicationInfo = v3Select(0x0302);
    await act(async () => {
      result.current.retry();
    });
    expect(mockStartNFC).toHaveBeenCalledTimes(2);
    await act(async () => {
      await tapCard();
    });
    expect(result.current.facts?.generation).toBe('3.1');
  });

  it('cancel closes the reader and returns to idle', async () => {
    const { result } = renderHook(() => useInspectCard());
    await act(async () => {
      result.current.start();
    });
    await act(async () => {
      result.current.cancel();
    });
    expect(result.current.phase).toBe('idle');
    expect(mockStopNFC).toHaveBeenCalled();
  });

  it('reset forgets what the last tap found', async () => {
    const { result } = await tap(v3Select(0x0302));
    expect(result.current.facts).not.toBeNull();
    await act(async () => {
      result.current.reset();
    });
    expect(result.current.facts).toBeNull();
    expect(result.current.phase).toBe('idle');
  });
});
