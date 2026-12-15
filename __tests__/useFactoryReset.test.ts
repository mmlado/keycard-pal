import { act, renderHook } from '@testing-library/react-native';

import { useFactoryReset } from '../src/hooks/keycard/useFactoryReset';
import { DIFFERENT_CARD_STATUS } from '../src/utils/keycardErrors';

import {
  cancelSheet,
  insertCard,
  loseCard,
  mockStartNFC,
  mockStopNFC,
  resetFakeCard,
  tapCard,
  timeOut,
} from './fakeCard.testUtils';
import {
  blankV3Select,
  filler,
  v3Select,
  v4Select,
} from './selectResponse.testUtils';

// ---------------------------------------------------------------------------
// The fake card
// ---------------------------------------------------------------------------

jest.mock(
  'react-native-keycard',
  () => require('./fakeCard.testUtils').bridgeModule,
);

const mockFactoryReset = jest.fn();
const mockSelect = jest.fn();
const mockCmdSet = {
  select: mockSelect,
  applicationInfo: { initializedCard: true } as {
    initializedCard: boolean;
  } | null,
  factoryReset: mockFactoryReset,
};

jest.mock('keycard-sdk', () => require('./fakeCard.testUtils').sdkModule());

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('useFactoryReset', () => {
  beforeEach(() => {
    resetFakeCard();
    insertCard(mockCmdSet);
    mockSelect.mockResolvedValue({ sw: 0x9000 });
    mockFactoryReset.mockResolvedValue({ checkOK: jest.fn() });
    mockSelect.mockClear();
    mockFactoryReset.mockClear();
    mockCmdSet.applicationInfo = { initializedCard: true };
  });

  describe('initial state', () => {
    it('starts idle with empty status and null result', () => {
      const { result } = renderHook(() => useFactoryReset());
      expect(result.current.phase).toBe('idle');
      expect(result.current.status).toBe('');
      expect(result.current.result).toBeNull();
    });
  });

  describe('start', () => {
    it('transitions to nfc and calls startNFC', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      expect(result.current.phase).toBe('nfc');
      expect(mockStartNFC).toHaveBeenCalledWith('Tap your Keycard');
    });

    it('leaves the status empty while waiting, under the sheet title', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      expect(result.current.status).toBe('');
    });
  });

  // The sheet's "Try again" needs the hook to carry a retry.
  describe('retry', () => {
    it('opens the reader again after an error', async () => {
      mockSelect.mockResolvedValueOnce({ sw: 0x6a82 });
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        await tapCard();
      });
      expect(result.current.phase).toBe('error');
      mockStartNFC.mockClear();

      await act(async () => {
        result.current.retry();
      });
      expect(result.current.phase).toBe('nfc');
      expect(mockStartNFC).toHaveBeenCalledTimes(1);
    });
  });

  describe('cancel', () => {
    it('returns to idle, clears status, and stops NFC', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        result.current.cancel();
      });
      expect(result.current.phase).toBe('idle');
      expect(result.current.status).toBe('');
      expect(mockStopNFC).toHaveBeenCalled();
    });
  });

  describe('reset', () => {
    it('returns to idle, clears result, and stops NFC', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.reset();
      });
      expect(result.current.phase).toBe('idle');
      expect(result.current.status).toBe('');
      expect(result.current.result).toBeNull();
      expect(mockStopNFC).toHaveBeenCalled();
    });
  });

  describe('NFC events', () => {
    it('user-cancelled resets to idle when in nfc phase', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      expect(result.current.phase).toBe('nfc');
      await act(async () => {
        cancelSheet();
      });
      expect(result.current.phase).toBe('idle');
    });

    it('user-cancelled does not change phase when idle', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        cancelSheet();
      });
      expect(result.current.phase).toBe('idle');
    });

    it('timeout updates status message when in nfc phase', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        timeOut();
      });
      expect(result.current.status).toBe('Timed out — tap again');
    });

    it('card disconnected during nfc updates status and stays in nfc', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        loseCard();
      });
      expect(result.current.phase).toBe('nfc');
      expect(result.current.status).toBe(
        'Connection lost — hold your Keycard against the phone again',
      );
    });

    it('card disconnected outside nfc does not update status', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        loseCard();
      });
      expect(result.current.phase).toBe('idle');
      expect(result.current.status).toBe('');
    });
  });

  describe('NFC operation body', () => {
    it('throws when card is not initialized', async () => {
      mockCmdSet.applicationInfo = { initializedCard: false };
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        await tapCard();
      });

      expect(mockFactoryReset).not.toHaveBeenCalled();
      expect(result.current.phase).toBe('error');
      expect(result.current.status).toMatch(/already empty/);
    });

    it('calls factoryReset when card is initialized', async () => {
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        await tapCard();
      });

      expect(mockFactoryReset).toHaveBeenCalled();
      expect(result.current.phase).toBe('done');
    });

    it('reports an error when the card rejects the reset', async () => {
      mockFactoryReset.mockResolvedValue({
        checkOK: () => {
          throw new Error('Unexpected SW: 0x6D00');
        },
      });
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        await tapCard();
      });

      expect(result.current.phase).toBe('error');
      expect(result.current.status).toMatch(/6D00/);
    });
  });

  // The result screen chose one card; a tap that lands on another must reset nothing.
  describe('bound to the inspected card', () => {
    const CARD_KEY = '01'.repeat(16);

    async function tapBound(appInfo: unknown, cardKey = CARD_KEY) {
      mockCmdSet.applicationInfo = appInfo as typeof mockCmdSet.applicationInfo;
      const hook = renderHook(() => useFactoryReset(cardKey));
      await act(async () => {
        hook.result.current.start();
      });
      await act(async () => {
        await tapCard();
      });
      return hook;
    }

    it('resets the card whose key matches', async () => {
      const { result } = await tapBound(
        v3Select(0x0301, { keyUID: filler(32) }),
      );
      expect(mockFactoryReset).toHaveBeenCalledTimes(1);
      expect(result.current.phase).toBe('done');
    });

    it('resets a 4.0 card by its certificate key', async () => {
      const { result } = await tapBound(
        v4Select(0x0400, { keyUID: filler(32) }),
        '01'.repeat(33),
      );
      expect(mockFactoryReset).toHaveBeenCalledTimes(1);
      expect(result.current.phase).toBe('done');
    });

    it('refuses another card before sending it anything', async () => {
      const { result } = await tapBound(
        v3Select(0x0301, { instanceUID: filler(16, 0x02) }),
      );
      expect(mockFactoryReset).not.toHaveBeenCalled();
      expect(result.current.phase).toBe('error');
      expect(result.current.status).toBe(DIFFERENT_CARD_STATUS);
    });

    it('calls a blank card another card, not an empty one', async () => {
      const { result } = await tapBound(blankV3Select());
      expect(mockFactoryReset).not.toHaveBeenCalled();
      expect(result.current.status).toBe(DIFFERENT_CARD_STATUS);
    });

    it('refuses a tap that told it nothing about the card', async () => {
      const { result } = await tapBound(null);
      expect(mockFactoryReset).not.toHaveBeenCalled();
      expect(result.current.status).toBe(DIFFERENT_CARD_STATUS);
    });

    it('leaves a reset from the menu bound to no card', async () => {
      mockCmdSet.applicationInfo = v3Select(0x0301, {
        instanceUID: filler(16, 0x02),
      }) as unknown as typeof mockCmdSet.applicationInfo;
      const { result } = renderHook(() => useFactoryReset());
      await act(async () => {
        result.current.start();
      });
      await act(async () => {
        await tapCard();
      });
      expect(mockFactoryReset).toHaveBeenCalledTimes(1);
    });
  });
});
