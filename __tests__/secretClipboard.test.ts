import type { SecretClearAfter } from '../src/constants/clipboard';
import {
  clearCopiedSecretWhenDue,
  copySecret,
} from '../src/utils/secretClipboard';

type Clip = { text: string; endsAt?: number; localOnly?: boolean };

/** Android's clipboard: one clip, whose description is hidden while another app has focus. */
const mockClipboard = {
  clip: null as Clip | null,
  focused: true,
  failing: false,
};

const mockGuard = () => {
  if (mockClipboard.failing) {
    throw new Error('the clipboard service failed');
  }
};

const mockClear = jest.fn();

jest.mock('../src/native/NativeSecretClipboard', () => ({
  __esModule: true,
  default: {
    write: async (text: string, endsAt: number, localOnly: boolean) => {
      mockGuard();
      mockClipboard.clip = { text, endsAt, localOnly };
    },
    endsAt: async () => {
      mockGuard();
      return (mockClipboard.focused && mockClipboard.clip?.endsAt) || 0;
    },
    clear: async (endsAt: number) => {
      mockGuard();
      mockClear(endsAt);
      if (mockClipboard.clip?.endsAt === endsAt) {
        mockClipboard.clip = null;
      }
    },
  },
}));

const SECRET = 'ab'.repeat(32);

function copy(clearAfter: SecretClearAfter = '120', text = SECRET) {
  return copySecret(text, { clearAfter, universalClipboard: false });
}

const pass = (seconds: number) => jest.advanceTimersByTimeAsync(seconds * 1000);

const onClipboard = () => mockClipboard.clip?.text ?? null;

beforeEach(() => {
  mockClipboard.clip = null;
  mockClipboard.focused = true;
  mockClipboard.failing = false;
  mockClear.mockClear();
});

describe('copySecret', () => {
  it.each([
    ['30', 30],
    ['60', 60],
    ['120', 120],
    ['300', 300],
  ] as const)(
    'writes the text with its end time, %s',
    async (time, seconds) => {
      await copy(time);
      expect(mockClipboard.clip).toEqual({
        text: SECRET,
        endsAt: Date.now() + seconds * 1000,
        localOnly: true,
      });
    },
  );

  it('writes no end time for Never', async () => {
    await copy('never');
    expect(mockClipboard.clip?.endsAt).toBe(0);
  });

  it('leaves this device only with Universal Clipboard on', async () => {
    await copySecret(SECRET, { clearAfter: '120', universalClipboard: true });
    expect(mockClipboard.clip?.localOnly).toBe(false);
  });

  it('rejects when the clipboard refuses the text', async () => {
    mockClipboard.failing = true;
    await expect(copy()).rejects.toThrow('the clipboard service failed');
  });

  it('rejects without the native module, so nothing reads as copied', async () => {
    jest.resetModules();
    jest.doMock('../src/native/NativeSecretClipboard', () => ({
      __esModule: true,
      default: null,
    }));
    const without = require('../src/utils/secretClipboard');
    await expect(
      without.copySecret(SECRET, {
        clearAfter: '120',
        universalClipboard: false,
      }),
    ).rejects.toThrow('SecretClipboard');
    await expect(without.clearCopiedSecretWhenDue()).resolves.toBeUndefined();
  });
});

describe('clearing a copied secret', () => {
  it.each([
    ['30', 30],
    ['60', 60],
    ['120', 120],
    ['300', 300],
  ] as const)('happens when the time is up, %s', async (time, seconds) => {
    await copy(time);
    await pass(seconds - 1);
    expect(onClipboard()).toBe(SECRET);
    await pass(1);
    expect(onClipboard()).toBeNull();
  });

  it('never happens with Never', async () => {
    await copy('never');
    await pass(24 * 3600);
    await clearCopiedSecretWhenDue();
    expect(onClipboard()).toBe(SECRET);
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('counts from the last copy', async () => {
    await copy('30');
    await pass(20);
    await copy('30', 'second');
    await pass(29);
    expect(onClipboard()).toBe('second');
    await pass(1);
    expect(onClipboard()).toBeNull();
  });

  it('leaves the second copy alone when it is never cleared', async () => {
    await copy('30');
    await copy('never', 'second');
    await pass(3600);
    expect(onClipboard()).toBe('second');
  });

  it('leaves what was copied later in another app', async () => {
    await copy('30');
    mockClipboard.clip = { text: 'a shopping list' };
    await pass(60);
    await clearCopiedSecretWhenDue();
    expect(onClipboard()).toBe('a shopping list');
    expect(mockClear).not.toHaveBeenCalled();
  });

  it('happens on return when the time ended in another app', async () => {
    await copy('30');
    mockClipboard.focused = false;
    await pass(60);
    expect(onClipboard()).toBe(SECRET);

    mockClipboard.focused = true;
    await clearCopiedSecretWhenDue();
    expect(onClipboard()).toBeNull();
  });

  // Closing the notification shade over the NFC sheet gives no focus event.
  it('happens by itself when the copy was hidden as the time ended', async () => {
    await copy('30');
    mockClipboard.focused = false;
    await pass(34);
    expect(onClipboard()).toBe(SECRET);

    mockClipboard.focused = true;
    await pass(1);
    expect(onClipboard()).toBeNull();
  });

  it('is not waited for longer than ten seconds, nor without a copy', async () => {
    await copy('30');
    mockClipboard.focused = false;
    await pass(30 + 8);
    expect(jest.getTimerCount()).toBe(1);
    await pass(2);
    expect(jest.getTimerCount()).toBe(0);

    await clearCopiedSecretWhenDue();
    expect(jest.getTimerCount()).toBe(0);
  });

  // After a restart nothing but the clip itself knows the time.
  it('waits for the rest of the time in a new process', async () => {
    mockClipboard.clip = { text: SECRET, endsAt: Date.now() + 40_000 };
    await clearCopiedSecretWhenDue();
    await pass(39);
    expect(onClipboard()).toBe(SECRET);
    await pass(1);
    expect(onClipboard()).toBeNull();
  });

  it('happens at once when the clock was set back', async () => {
    await copy('120');
    jest.setSystemTime(Date.now() - 3600_000);
    await clearCopiedSecretWhenDue();
    expect(onClipboard()).toBeNull();
  });

  it('names the copy it saw, so it cannot clear a newer one', async () => {
    await copy('30');
    const { endsAt } = mockClipboard.clip!;
    await pass(30);
    expect(mockClear).toHaveBeenCalledTimes(1);
    expect(mockClear).toHaveBeenCalledWith(endsAt);
  });

  it('is tried again at the next focus after a failure', async () => {
    await copy('30');
    mockClipboard.failing = true;
    await pass(30);
    await expect(clearCopiedSecretWhenDue()).resolves.toBeUndefined();
    expect(onClipboard()).toBe(SECRET);

    mockClipboard.failing = false;
    await clearCopiedSecretWhenDue();
    expect(onClipboard()).toBeNull();
  });
});
