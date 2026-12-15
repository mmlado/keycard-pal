import React, { act } from 'react';
import { render } from '@testing-library/react-native';

import NFCBottomSheet from '../src/components/NFCBottomSheet';
import KeycardScreen from '../src/screens/KeycardScreen';

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  return { MD3DarkTheme: { colors: {} }, Text };
});

jest.mock('@react-navigation/native', () => ({
  useFocusEffect: jest.fn(),
}));

jest.mock('../src/components/NFCBottomSheet', () => jest.fn(() => null));
const MockNFCBottomSheet = NFCBottomSheet as jest.MockedFunction<
  typeof NFCBottomSheet
>;

jest.mock('../src/utils/ethSignature', () => ({
  buildEthSignatureUR: jest.fn(),
  buildEthSignatureURFromResult: jest.fn(),
  buildRawEthHexSignature: jest.fn(),
}));

jest.mock('../src/utils/cryptoAccount', () => ({
  buildCryptoAccountUR: jest.fn(),
  pubKeyFingerprint: jest.fn(),
}));

jest.mock('../src/utils/cryptoHdKey', () => ({
  buildCryptoHdKeyUR: jest.fn(),
}));

jest.mock('../src/utils/cryptoMultiAccounts', () => ({
  buildCryptoMultiAccountsUR: jest.fn(() => 'ur:crypto-multi-accounts/mock'),
}));

jest.mock('../src/utils/btcPsbt', () => ({
  BtcSigningSession: jest.fn().mockImplementation(() => ({
    signWithKeycard: jest.fn().mockResolvedValue({ psbtHex: 'deadbeef' }),
  })),
  buildCryptoPsbtUR: jest.fn(() => 'ur:crypto-psbt/mock'),
  inspectBtcPsbt: jest.fn(),
}));

jest.mock('../src/utils/btcMessage', () => ({
  buildBtcSignatureUR: jest.fn(() => 'ur:btc-signature/mock'),
  hashBitcoinMessage: jest.fn(() => new Uint8Array(32)),
  inspectBtcSignRequest: jest.fn(() => ({
    message: 'hello btc',
    isUtf8: true,
  })),
  parseBtcSignRequest: jest.fn(),
  parseKeycardBtcMessageSignature: jest.fn(() => ({
    signature: Buffer.alloc(65, 0x11),
    publicKey: Buffer.alloc(33, 0x02),
  })),
}));

jest.mock('../src/utils/keycardExport', () => {
  const actual = jest.requireActual('../src/utils/keycardExport');
  return {
    ...actual,
    exportKeysForTarget: jest.fn(),
  };
});

const mockSubmitPin = jest.fn();
const mockCancel = jest.fn();
const mockExecute = jest.fn();
const mockUseKeycardOperation = jest.fn();

jest.mock('../src/hooks/keycard/useKeycardOperation', () => ({
  useKeycardOperation: () => mockUseKeycardOperation(),
}));

const mockRespondSuccess = jest.fn().mockResolvedValue(undefined);
const mockRejectRequest = jest.fn().mockResolvedValue(undefined);

jest.mock('../src/hooks/useWalletConnectSession.online', () => ({
  useWalletConnectSession: () => ({
    respondSuccess: mockRespondSuccess,
    rejectRequest: mockRejectRequest,
  }),
}));

const navigation = {
  goBack: jest.fn(),
  isFocused: jest.fn(() => true),
  // The session is torn down on beforeRemove.
  addListener: jest.fn(() => jest.fn()),
  reset: jest.fn(),
  setOptions: jest.fn(),
} as any;

const signRoute = {
  params: {
    operation: 'sign',
    signMode: 'eth',
    // 32-byte digest → classifies as raw-digest (dataType=2)
    signData: 'ab'.repeat(32),
    derivationPath: "m/44'/60'/0'/0",
    dataType: 2,
    chainId: 1,
    requestId: undefined,
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

const btcSignRoute = {
  params: {
    operation: 'sign',
    signMode: 'btc',
    psbtHex: 'deadbeef',
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

const btcMessageSignRoute = {
  params: {
    operation: 'sign',
    signMode: 'btc-message',
    requestId: '00112233445566778899aabbccddeeff',
    signDataHex: Buffer.from('hello btc', 'utf8').toString('hex'),
    derivationPath: "m/84'/0'/0'/0/3",
    address: 'bc1qexampleaddress',
    origin: 'Sparrow',
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

const btcExportRoute = {
  params: {
    operation: 'export_key',
    target: 'bitcoin',
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

const ethExportRoute = {
  params: {
    operation: 'export_key',
    target: 'ethereum',
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

const bitgetExportRoute = {
  params: {
    operation: 'export_key',
    target: 'bitget',
  },
  key: 'Keycard',
  name: 'Keycard',
} as any;

function hookMock(phase: string) {
  return {
    phase,
    status: '',
    result: null,
    execute: mockExecute,
    submitPin: mockSubmitPin,
    cancel: mockCancel,
    reset: jest.fn(),
  };
}

async function renderScreen(phase: string, route = signRoute) {
  mockUseKeycardOperation.mockReturnValue(hookMock(phase));
  const view = render(<KeycardScreen route={route} navigation={navigation} />);
  await act(async () => {});
  return view;
}

async function renderWithMockedHook(route = signRoute) {
  const view = render(<KeycardScreen route={route} navigation={navigation} />);
  await act(async () => {});
  return view;
}

function lastOnCancel() {
  const calls = MockNFCBottomSheet.mock.calls;
  return calls[calls.length - 1][0].onCancel as () => Promise<void>;
}

describe('KeycardScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('phase-based rendering', () => {
    it('sets header title to "Enter Keycard PIN"', async () => {
      await renderScreen('pin_entry');
      expect(navigation.setOptions).toHaveBeenCalledWith({
        title: 'Enter Keycard PIN',
      });
    });

    it('drops the PIN title outside PIN entry', async () => {
      await renderScreen('error');
      expect(navigation.setOptions).toHaveBeenLastCalledWith({ title: '' });
    });

    it('nfc.phase is pin_entry when phase is pin_entry', async () => {
      await renderScreen('pin_entry');
      const calls = MockNFCBottomSheet.mock.calls;
      const props = calls[calls.length - 1][0];
      expect(props.nfc.phase).toBe('pin_entry');
    });

    it('nfc.phase is nfc when phase is nfc', async () => {
      await renderScreen('nfc');
      const calls = MockNFCBottomSheet.mock.calls;
      const props = calls[calls.length - 1][0];
      expect(props.nfc.phase).toBe('nfc');
    });

    it('nfc.phase is idle when phase is idle', async () => {
      await renderScreen('idle');
      const calls = MockNFCBottomSheet.mock.calls;
      const props = calls[calls.length - 1][0];
      expect(props.nfc.phase).toBe('idle');
    });
  });

  describe('on mount', () => {
    it('calls execute for a sign operation', async () => {
      await renderScreen('pin_entry');
      expect(mockExecute).toHaveBeenCalledTimes(1);
    });

    it("hands execute the flow's success message", async () => {
      await renderScreen('pin_entry');
      expect(mockExecute.mock.calls[0][1]).toEqual(
        expect.objectContaining({ successMessage: 'Signed' }),
      );
    });
  });

  describe('NFCBottomSheet variant prop', () => {
    function lastProps() {
      const calls = MockNFCBottomSheet.mock.calls;
      return calls[calls.length - 1][0];
    }

    it('nfc.phase is nfc when phase is nfc', async () => {
      await renderScreen('nfc');
      expect(lastProps().nfc.phase).toBe('nfc');
    });

    it('nfc.phase is error when phase is error', async () => {
      await renderScreen('error');
      expect(lastProps().nfc.phase).toBe('error');
    });

    it('nfc.phase is done and showOnDone is true when phase is done', async () => {
      await renderScreen('done');
      expect(lastProps().nfc.phase).toBe('done');
      expect(lastProps().showOnDone).toBe(true);
    });

    it('nfc.phase is pin_entry when phase is pin_entry', async () => {
      await renderScreen('pin_entry');
      expect(lastProps().nfc.phase).toBe('pin_entry');
    });
  });

  describe('navigation delay after done', () => {
    it('does not navigate immediately when phase becomes done', async () => {
      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: new Uint8Array([1, 2, 3]),
      });
      await renderWithMockedHook(signRoute);
      expect(navigation.reset).not.toHaveBeenCalled();
    });

    it('navigates after the 800ms timer fires', async () => {
      const { buildEthSignatureURFromResult } =
        require('../src/utils/ethSignature') as {
          buildEthSignatureURFromResult: jest.Mock;
        };
      buildEthSignatureURFromResult.mockReturnValue('UR:ETH-SIGN/...');

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: new Uint8Array([1, 2, 3]),
      });
      await renderWithMockedHook(signRoute);
      expect(navigation.reset).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(800);
      });
      expect(navigation.reset).toHaveBeenCalledTimes(1);
    });

    it('uses crypto-account URs for bitcoin wallet export', async () => {
      const { buildCryptoAccountUR } =
        require('../src/utils/cryptoAccount') as {
          buildCryptoAccountUR: jest.Mock;
        };
      buildCryptoAccountUR.mockReturnValue('UR:CRYPTO-ACCOUNT/...');

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: { masterFingerprint: 1, keys: [] },
      });
      await renderWithMockedHook(btcExportRoute);
      await act(async () => {
        jest.advanceTimersByTime(800);
      });

      expect(buildCryptoAccountUR).toHaveBeenCalledWith({
        masterFingerprint: 1,
        descriptors: [],
      });
      expect(navigation.reset).toHaveBeenCalledTimes(1);
    });

    it('uses crypto-hdkey URs for ethereum wallet export with fingerprinted export result', async () => {
      const { buildCryptoHdKeyUR } = require('../src/utils/cryptoHdKey') as {
        buildCryptoHdKeyUR: jest.Mock;
      };
      buildCryptoHdKeyUR.mockReturnValue('UR:CRYPTO-HDKEY/...');

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: {
          masterFingerprint: 0xdeadbeef,
          keys: [
            {
              entry: {
                derivationPath: "m/44'/60'/0'",
                parentPath: "m/44'/60'",
              },
              exportRespData: new Uint8Array([1, 2, 3]),
              parentFingerprint: 0xaabbccdd,
            },
          ],
        },
      });
      await renderWithMockedHook(ethExportRoute);
      await act(async () => {
        jest.advanceTimersByTime(800);
      });

      expect(buildCryptoHdKeyUR).toHaveBeenCalledWith(
        new Uint8Array([1, 2, 3]),
        "m/44'/60'/0'",
        0xdeadbeef,
        0xaabbccdd,
        'account.standard',
      );
      expect(navigation.reset).toHaveBeenCalledTimes(1);
    });
  });

  describe('PIN pad input', () => {
    function lastProps() {
      const calls = MockNFCBottomSheet.mock.calls;
      return calls[calls.length - 1][0];
    }

    it('nfc.submitPin is the submitPin function when phase is pin_entry', async () => {
      await renderScreen('pin_entry');
      expect(lastProps().nfc.submitPin).toBe(mockSubmitPin);
    });

    it('nfc.submitPin is available when phase is pin_entry', async () => {
      await renderScreen('pin_entry');
      expect(typeof lastProps().nfc.submitPin).toBe('function');
    });
  });

  describe('Bitget export navigation', () => {
    it('navigates to QRResult after Bitget export completes', async () => {
      const { buildCryptoMultiAccountsUR } =
        require('../src/utils/cryptoMultiAccounts') as {
          buildCryptoMultiAccountsUR: jest.Mock;
        };
      buildCryptoMultiAccountsUR.mockReturnValue(
        'ur:crypto-multi-accounts/mock',
      );

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: { masterFingerprint: 1, keys: [] },
      });
      await renderWithMockedHook(bitgetExportRoute);
      expect(navigation.reset).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(800);
      });
      expect(navigation.reset).toHaveBeenCalledTimes(1);
      const resetCall = navigation.reset.mock.calls[0][0];
      expect(resetCall.routes[2].name).toBe('QRResult');
      expect(resetCall.routes[2].params.urString).toBe(
        'ur:crypto-multi-accounts/mock',
      );
    });
  });

  describe('BTC sign navigation', () => {
    it('calls execute for a btc sign operation', async () => {
      await renderScreen('pin_entry', btcSignRoute);
      expect(mockExecute).toHaveBeenCalledTimes(1);
    });

    it('navigates to QRResult after btc sign completes', async () => {
      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: { psbtHex: '70736274ff01000a0200000000000000000000' },
      });
      await renderWithMockedHook(btcSignRoute);
      expect(navigation.reset).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(800);
      });
      expect(navigation.reset).toHaveBeenCalledTimes(1);
      const resetCall = navigation.reset.mock.calls[0][0];
      expect(resetCall.routes[1].name).toBe('QRResult');
      expect(resetCall.routes[1].params.urString).toMatch(/^ur:crypto-psbt\//i);
    });
  });

  describe('BTC message sign navigation', () => {
    it('signs the legacy Bitcoin message hash with the requested path', async () => {
      const { hashBitcoinMessage } = require('../src/utils/btcMessage') as {
        hashBitcoinMessage: jest.Mock;
      };
      const hash = new Uint8Array(32).fill(0xab);
      hashBitcoinMessage.mockReturnValue(hash);
      const checkOK = jest.fn();
      const signWithPath = jest.fn().mockResolvedValue({
        checkOK,
        data: new Uint8Array([1, 2, 3]),
      });

      await renderScreen('pin_entry', btcMessageSignRoute);

      expect(mockExecute).toHaveBeenCalledTimes(1);
      const signOperation = mockExecute.mock.calls[0][0];
      const result = await signOperation(
        { signWithPath },
        { setStatus: jest.fn() },
      );

      expect(hashBitcoinMessage).toHaveBeenCalledWith(
        btcMessageSignRoute.params.signDataHex,
      );
      expect(signWithPath).toHaveBeenCalledWith(
        hash,
        btcMessageSignRoute.params.derivationPath,
        false,
      );
      expect(checkOK).toHaveBeenCalledTimes(1);
      expect(result).toEqual(new Uint8Array([1, 2, 3]));
    });

    it('navigates to QRResult after btc message sign completes', async () => {
      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: new Uint8Array([1, 2, 3]),
      });
      await renderWithMockedHook(btcMessageSignRoute);
      await act(async () => {
        jest.advanceTimersByTime(800);
      });
      expect(navigation.reset).toHaveBeenCalledTimes(1);
      const resetCall = navigation.reset.mock.calls[0][0];
      expect(resetCall.routes[1].name).toBe('QRResult');
      expect(resetCall.routes[1].params.urString).toBe('ur:btc-signature/mock');
    });
  });

  describe('handleCancel', () => {
    // Back can leave mid-session: the reader is torn down without handleCancel's reset.
    it('cancels the session when the screen is removed', async () => {
      await renderScreen('nfc');
      const beforeRemove = navigation.addListener.mock.calls.find(
        (c: unknown[]) => c[0] === 'beforeRemove',
      );
      expect(beforeRemove).toBeTruthy();
      (beforeRemove?.[1] as () => void)();
      expect(mockCancel).toHaveBeenCalledTimes(1);
      expect(navigation.reset).not.toHaveBeenCalled();
    });

    it('calls cancel and resets to Dashboard', async () => {
      await renderScreen('nfc');
      await act(async () => {
        await lastOnCancel()();
      });
      expect(mockCancel).toHaveBeenCalledTimes(1);
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: 'Dashboard' }],
      });
    });

    // The provider rejects the request once its screens are gone.
    it('resets to Dashboard and leaves the WalletConnect reject to the provider', async () => {
      const wcSignRoute = {
        params: {
          operation: 'sign',
          signMode: 'eth',
          signData:
            'df800182520894aabbccddeeff00112233445566778899aabbccdd8080018080',
          derivationPath: "m/44'/60'/0'/0",
          dataType: 1,
          chainId: 1,
          wcContext: { id: 99, topic: 'test-topic' },
        },
        key: 'Keycard',
        name: 'Keycard',
      } as any;

      await renderScreen('nfc', wcSignRoute);
      await act(async () => {
        await lastOnCancel()();
      });
      expect(mockRejectRequest).not.toHaveBeenCalled();
      expect(mockRespondSuccess).not.toHaveBeenCalled();
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: 'Dashboard' }],
      });
    });

    it("leaves when Apple's sheet is cancelled during a WalletConnect request", async () => {
      const wcSignRoute = {
        ...signRoute,
        params: { ...signRoute.params, wcContext: { id: 7, topic: 't' } },
      };
      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('nfc'),
        userCancels: 0,
      });
      const view = render(
        <KeycardScreen route={wcSignRoute} navigation={navigation} />,
      );
      await act(async () => {});

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('idle'),
        userCancels: 1,
      });
      view.rerender(
        <KeycardScreen route={wcSignRoute} navigation={navigation} />,
      );
      await act(async () => {});

      expect(mockCancel).toHaveBeenCalledTimes(1);
      expect(mockRejectRequest).not.toHaveBeenCalled();
      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: 'Dashboard' }],
      });
    });
  });

  describe('eth sign execute callback', () => {
    it('calls signWithPath with the signing digest and derivation path', async () => {
      const checkOK = jest.fn();
      const signWithPath = jest.fn().mockResolvedValue({
        checkOK,
        data: new Uint8Array([0xde, 0xad]),
      });

      await renderScreen('pin_entry', signRoute);

      const signOp = mockExecute.mock.calls[0][0];
      const result = await signOp({ signWithPath }, { setStatus: jest.fn() });

      // A raw 32-byte digest is signed as it is.
      expect(signWithPath).toHaveBeenCalledWith(
        new Uint8Array(Buffer.from(signRoute.params.signData, 'hex')),
        signRoute.params.derivationPath,
        false,
      );
      expect(checkOK).toHaveBeenCalledTimes(1);
      expect(result).toEqual(new Uint8Array([0xde, 0xad]));
    });
  });

  describe('btc PSBT execute callback', () => {
    it('calls signWithKeycard and returns the signed psbtHex', async () => {
      const { BtcSigningSession } = require('../src/utils/btcPsbt') as {
        BtcSigningSession: jest.Mock;
      };
      const signWithKeycard = jest
        .fn()
        .mockResolvedValue({ psbtHex: 'signedpsbt' });
      BtcSigningSession.mockImplementation(() => ({ signWithKeycard }));

      await renderScreen('pin_entry', btcSignRoute);

      const signOp = mockExecute.mock.calls[0][0];
      const setStatus = jest.fn();
      const result = await signOp({ signWithPath: jest.fn() }, { setStatus });

      expect(signWithKeycard).toHaveBeenCalledWith(
        { signWithPath: expect.any(Function) },
        setStatus,
      );
      expect(result).toEqual({ psbtHex: 'signedpsbt' });
    });
  });

  describe('export execute callback', () => {
    it("calls exportKeysForTarget with the target's plan and setStatus", async () => {
      const { exportKeysForTarget } = require('../src/utils/keycardExport') as {
        exportKeysForTarget: jest.Mock;
      };
      exportKeysForTarget.mockResolvedValue({ masterFingerprint: 1, keys: [] });
      const { getExportTarget } = jest.requireActual(
        '../src/utils/exportTargets',
      );

      await renderScreen('pin_entry', ethExportRoute);

      const exportOp = mockExecute.mock.calls[0][0];
      const cmdSet = {};
      const setStatus = jest.fn();
      await exportOp(cmdSet, { setStatus });

      expect(exportKeysForTarget).toHaveBeenCalledWith(
        cmdSet,
        getExportTarget('ethereum').keys,
        setStatus,
        // The flow's resume cache (reconnect resume, see keycardExport.ts).
        expect.objectContaining({ keyUid: null }),
      );
    });
  });

  describe('WalletConnect eth sign done', () => {
    const wcSignRoute = {
      params: {
        operation: 'sign',
        signMode: 'eth',
        signData:
          'df800182520894aabbccddeeff00112233445566778899aabbccdd8080018080',
        derivationPath: "m/44'/60'/0'/0",
        dataType: 1,
        chainId: 1,
        wcContext: { id: 42, topic: 'wc-topic' },
      },
      key: 'Keycard',
      name: 'Keycard',
    } as any;

    beforeEach(() => {
      const { buildRawEthHexSignature } =
        require('../src/utils/ethSignature') as {
          buildRawEthHexSignature: jest.Mock;
        };
      buildRawEthHexSignature.mockReturnValue('0xdeadbeef');
      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: new Uint8Array(65).fill(0xab),
      });
    });

    it('sends the signature at once and resets to Dashboard after the success sheet', async () => {
      await renderWithMockedHook(wcSignRoute);

      expect(mockRespondSuccess).toHaveBeenCalledWith(
        { id: 42, topic: 'wc-topic' },
        '0xdeadbeef',
      );
      expect(navigation.reset).not.toHaveBeenCalled();

      await act(async () => {
        jest.advanceTimersByTime(800);
      });
      await act(async () => {});

      expect(navigation.reset).toHaveBeenCalledWith({
        index: 0,
        routes: [{ name: 'Dashboard' }],
      });
    });

    // Android's back closes the success sheet through its cancel.
    it('keeps the signature when back closes the success sheet', async () => {
      const view = await renderWithMockedHook(wcSignRoute);
      await act(async () => {
        await lastOnCancel()();
      });
      view.unmount();
      await act(async () => {
        jest.advanceTimersByTime(800);
      });

      expect(mockRespondSuccess).toHaveBeenCalledTimes(1);
      expect(mockRejectRequest).not.toHaveBeenCalled();
      expect(navigation.reset).toHaveBeenCalledTimes(1);
    });
  });

  describe('UR build error handling', () => {
    it('shows a visible error state when UR building throws', async () => {
      const { buildEthSignatureURFromResult } =
        require('../src/utils/ethSignature') as {
          buildEthSignatureURFromResult: jest.Mock;
        };
      buildEthSignatureURFromResult.mockImplementation(() => {
        throw new Error('encode failed');
      });

      mockUseKeycardOperation.mockReturnValue({
        ...hookMock('done'),
        result: new Uint8Array(65).fill(0x01),
      });
      const view = await renderWithMockedHook(signRoute);
      await act(async () => {
        jest.advanceTimersByTime(800);
      });

      expect(navigation.reset).not.toHaveBeenCalled();
      expect(
        view.getByText(/Failed to build the result: encode failed/),
      ).toBeTruthy();
    });
  });

  describe('prepare failure', () => {
    it('shows the error state and never starts NFC when the PSBT cannot be prepared', async () => {
      const { BtcSigningSession } = require('../src/utils/btcPsbt') as {
        BtcSigningSession: jest.Mock;
      };
      BtcSigningSession.mockImplementationOnce(() => {
        throw new Error('Invalid PSBT payload');
      });

      mockUseKeycardOperation.mockReturnValue(hookMock('idle'));
      const view = render(
        <KeycardScreen route={btcSignRoute} navigation={navigation} />,
      );
      await act(async () => {});

      expect(mockExecute).not.toHaveBeenCalled();
      expect(view.getByText('Unable to prepare')).toBeTruthy();
      expect(view.getByText('Invalid PSBT payload')).toBeTruthy();
    });

    it('falls back to a generic message when the prepare error has none', async () => {
      const { BtcSigningSession } = require('../src/utils/btcPsbt') as {
        BtcSigningSession: jest.Mock;
      };
      BtcSigningSession.mockImplementationOnce(() => {
        throw Object.assign(new Error(), { message: undefined });
      });

      mockUseKeycardOperation.mockReturnValue(hookMock('idle'));
      const view = render(
        <KeycardScreen route={btcSignRoute} navigation={navigation} />,
      );
      await act(async () => {});

      expect(view.getByText('Failed to prepare the operation.')).toBeTruthy();
    });

    it('Go back returns to the previous screen', async () => {
      const { BtcSigningSession } = require('../src/utils/btcPsbt') as {
        BtcSigningSession: jest.Mock;
      };
      BtcSigningSession.mockImplementationOnce(() => {
        throw new Error('Invalid PSBT payload');
      });

      mockUseKeycardOperation.mockReturnValue(hookMock('idle'));
      const view = render(
        <KeycardScreen route={btcSignRoute} navigation={navigation} />,
      );
      await act(async () => {});

      const { fireEvent } = require('@testing-library/react-native');
      fireEvent.press(view.getByText('Go back'));
      expect(navigation.goBack).toHaveBeenCalled();
    });
  });
});
