/* eslint-disable no-bitwise */
import { renderHook } from '@testing-library/react-native';

import { useReadCardIdentity } from '../src/hooks/keycard/useReadCardIdentity';

type OperationFn = (cmdSet: any) => Promise<any>;

let capturedOperation: OperationFn | null = null;
let capturedOptions: object | null = null;

jest.mock('../src/hooks/keycard/useKeycardOperation', () => ({
  useKeycardOp: (fn: OperationFn, opts: object) => {
    capturedOperation = fn;
    capturedOptions = opts;
    return {
      phase: 'idle',
      status: '',
      result: null,
      start: jest.fn(),
      cancel: jest.fn(),
      reset: jest.fn(),
    };
  },
}));

const mockFromTLV = jest.fn();
jest.mock('keycard-sdk', () => ({
  __esModule: true,
  default: {
    BIP32KeyPair: { fromTLV: (...args: unknown[]) => mockFromTLV(...args) },
  },
}));

const mockPubKeyFingerprint = jest.fn();
jest.mock('../src/utils/cryptoAccount', () => ({
  pubKeyFingerprint: (...args: unknown[]) => mockPubKeyFingerprint(...args),
}));

const PUBLIC_KEY = new Uint8Array([0x02, 0x03]);

function nameBytes(text: string): Uint8Array {
  const bytes = new TextEncoder().encode(text);
  return new Uint8Array([0x20 | bytes.length, ...bytes]);
}

function card({
  name = nameBytes('Savings'),
  nameChecksOut = true,
  exportChecksOut = true,
}: {
  name?: Uint8Array;
  nameChecksOut?: boolean;
  exportChecksOut?: boolean;
} = {}) {
  const failure = (message: string) =>
    jest.fn(() => {
      throw new Error(message);
    });
  return {
    getData: jest.fn().mockResolvedValue({
      data: name,
      checkOK: nameChecksOut ? jest.fn() : failure('name refused'),
    }),
    exportKey: jest.fn().mockResolvedValue({
      data: new Uint8Array([0x01]),
      checkOK: exportChecksOut ? jest.fn() : failure('export refused'),
    }),
  };
}

describe('useReadCardIdentity', () => {
  beforeEach(() => {
    mockFromTLV.mockReset().mockReturnValue({ publicKey: PUBLIC_KEY });
    mockPubKeyFingerprint.mockReset().mockReturnValue(0x1a2b3c4d);
    capturedOperation = null;
    capturedOptions = null;
  });

  it('needs the PIN, binds to the inspected card and words the iOS sheet as a read', () => {
    renderHook(() => useReadCardIdentity('abcd'));
    expect(capturedOptions).toEqual({
      requiresPin: true,
      requiresCardKey: 'abcd',
      retryOnTagLoss: true,
      successMessage: 'Name and fingerprint read',
    });
  });

  it('binds to no card when the inspection had no card key', () => {
    renderHook(() => useReadCardIdentity(null));
    expect(capturedOptions).toMatchObject({ requiresCardKey: undefined });
  });

  it('reads the name and the master fingerprint', async () => {
    const cmdSet = card();
    renderHook(() => useReadCardIdentity('abcd'));

    const identity = await capturedOperation!(cmdSet);

    expect(cmdSet.getData).toHaveBeenCalledWith(0x00);
    expect(cmdSet.exportKey).toHaveBeenCalledWith(0, true, 'm', false);
    expect(mockFromTLV).toHaveBeenCalledWith(new Uint8Array([0x01]));
    expect(mockPubKeyFingerprint).toHaveBeenCalledWith(PUBLIC_KEY);
    expect(identity).toEqual({ name: 'Savings', fingerprint: 0x1a2b3c4d });
  });

  it('reads an unnamed card as an empty name', async () => {
    const cmdSet = card({ name: new Uint8Array([0x20]) });
    renderHook(() => useReadCardIdentity('abcd'));

    const identity = await capturedOperation!(cmdSet);

    expect(identity).toEqual({ name: '', fingerprint: 0x1a2b3c4d });
  });

  it('fails, without a fingerprint, when the card refuses the name', async () => {
    const cmdSet = card({ nameChecksOut: false });
    renderHook(() => useReadCardIdentity('abcd'));

    await expect(capturedOperation!(cmdSet)).rejects.toThrow('name refused');
    expect(cmdSet.exportKey).not.toHaveBeenCalled();
  });

  it('fails when the card refuses the export', async () => {
    const cmdSet = card({ exportChecksOut: false });
    renderHook(() => useReadCardIdentity('abcd'));

    await expect(capturedOperation!(cmdSet)).rejects.toThrow('export refused');
    expect(mockPubKeyFingerprint).not.toHaveBeenCalled();
  });
});
