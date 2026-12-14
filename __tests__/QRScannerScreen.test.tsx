import React, { act } from 'react';
import { StyleSheet } from 'react-native';
import { render } from '@testing-library/react-native';

import QRScannerScreen from '../src/screens/QRScannerScreen';

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

const mockInsets = { top: 0, bottom: 0, left: 0, right: 0 };

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => mockInsets,
}));

jest.mock('react-native-paper', () => {
  const { Text } = require('react-native');
  const { createElement } = require('react');
  return {
    MD3DarkTheme: { colors: {} },
    Text,
    Button: ({ children, onPress }: any) =>
      createElement(Text, { onPress }, children),
    ActivityIndicator: () => null,
    Icon: () => null,
  };
});

// Capture the Camera's onReadCode so tests can trigger scan events.
let capturedOnReadCode: ((event: any) => void) | null = null;

jest.mock('../src/components/Camera', () => ({
  Camera: (props: any) => {
    capturedOnReadCode = props.onReadCode;
    return null;
  },
}));

// Control URDecoder behaviour per test.
const mockReceivedPart = jest.fn();
const mockEstimatedPercent = jest.fn();
const mockIsComplete = jest.fn();
const mockIsError = jest.fn();
const mockResultUR = jest.fn();

let mockRealDecoder = false;

jest.mock('@ngraveio/bc-ur', () => {
  const actual = jest.requireActual('@ngraveio/bc-ur');
  return {
    URDecoder: jest.fn().mockImplementation(() =>
      mockRealDecoder
        ? new actual.URDecoder()
        : {
            receivePart: mockReceivedPart,
            estimatedPercentComplete: mockEstimatedPercent,
            isComplete: mockIsComplete,
            isError: mockIsError,
            resultUR: mockResultUR,
          },
    ),
  };
});

// useFocusEffect — call the callback immediately (simulates screen focus).
// useIsFocused — returns true by default so the Camera renders.
jest.mock('@react-navigation/native', () => ({
  useFocusEffect: (cb: () => void) => {
    require('react').useEffect(cb, []);
  },
  useIsFocused: () => true,
}));

const mockHandleUR = jest.fn();
jest.mock('../src/utils/ur', () => ({
  handleUR: (...args: any[]) => mockHandleUR(...args),
  INVALID_UR_MESSAGE: jest.requireActual('../src/utils/ur').INVALID_UR_MESSAGE,
}));

const mockDetectWcUri = jest.fn();
const mockRefreshWcDetection = jest.fn().mockResolvedValue(undefined);
jest.mock('../src/utils/walletConnect/qrDetector.online', () => ({
  refreshWcDetection: () => mockRefreshWcDetection(),
  detectWcUri: (...args: any[]) => mockDetectWcUri(...args),
}));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const navigation = { navigate: jest.fn(), setOptions: jest.fn() } as any;

function scan(value: string) {
  capturedOnReadCode?.({ nativeEvent: { codeStringValue: value } });
}

async function renderScreen() {
  const view = render(
    <QRScannerScreen navigation={navigation} route={{} as any} />,
  );
  await act(async () => {});
  return view;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('QRScannerScreen', () => {
  beforeEach(() => {
    capturedOnReadCode = null;
    mockReceivedPart.mockReset();
    mockReceivedPart.mockReturnValue(true);
    mockEstimatedPercent.mockReturnValue(0);
    mockIsComplete.mockReturnValue(false);
    mockIsError.mockReturnValue(false);
    mockResultUR.mockReturnValue(undefined);
    mockHandleUR.mockReset();
    mockDetectWcUri.mockReset();
    mockDetectWcUri.mockReturnValue(false);
    navigation.navigate.mockClear();
    navigation.setOptions.mockClear();
  });

  describe('camera view', () => {
    it('renders the scanner title', async () => {
      await renderScreen();
      expect(navigation.setOptions).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Scan' }),
      );
    });

    it('registers onReadCode on the Camera when focused', async () => {
      await renderScreen();
      expect(typeof capturedOnReadCode).toBe('function');
    });
  });

  describe('onCodeScanned — filtering', () => {
    it('ignores a falsy code value', async () => {
      await renderScreen();
      await act(async () => {
        scan('');
      });
      expect(mockReceivedPart).not.toHaveBeenCalled();
    });

    it('ignores a non-UR QR code', async () => {
      await renderScreen();
      await act(async () => {
        scan('https://example.com');
      });
      expect(mockReceivedPart).not.toHaveBeenCalled();
    });

    it('accepts a UR code regardless of case', async () => {
      await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/somedata');
      });
      expect(mockReceivedPart).toHaveBeenCalledWith(
        'ur:eth-sign-request/somedata',
      );
    });
  });

  describe('onCodeScanned — progress', () => {
    it('updates progress when a partial UR frame is received', async () => {
      mockEstimatedPercent.mockReturnValue(0.5);
      const renderer = await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/part1');
      });
      // Progress > 0 renders the progress bar (identified by its fill colour)
      expect(JSON.stringify(renderer.toJSON())).toContain('#1C8A80');
    });

    it('feeds every frame of a multi-part UR to the decoder', async () => {
      // Pins the JS half of #307: the screen has to keep feeding the decoder.
      // The latch that broke it lived in the native view, which Jest never
      // compiles, so nothing here fails if it comes back.
      mockEstimatedPercent.mockReturnValueOnce(0.25).mockReturnValueOnce(0.5);
      await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/1-2/part1');
        scan('ur:eth-sign-request/2-2/part2');
      });
      expect(mockReceivedPart).toHaveBeenNthCalledWith(
        1,
        'ur:eth-sign-request/1-2/part1',
      );
      expect(mockReceivedPart).toHaveBeenNthCalledWith(
        2,
        'ur:eth-sign-request/2-2/part2',
      );
    });

    it('advances progress across successive frames', async () => {
      mockEstimatedPercent.mockReturnValueOnce(0.25).mockReturnValueOnce(0.75);
      const renderer = await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/1-2/part1');
      });
      expect(JSON.stringify(renderer.toJSON())).toContain('25%');
      await act(async () => {
        scan('ur:eth-sign-request/2-2/part2');
      });
      expect(JSON.stringify(renderer.toJSON())).toContain('75%');
    });

    it('keeps the progress bar above the bottom inset', async () => {
      mockInsets.bottom = 34;
      mockEstimatedPercent.mockReturnValue(0.5);
      const renderer = await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/part1');
      });
      const style = StyleSheet.flatten(
        renderer.getByTestId('scan-progress').props.style,
      );
      expect(style.bottom).toBe(34 + 27);
      mockInsets.bottom = 0;
    });
  });

  describe('onCodeScanned — complete UR', () => {
    it('navigates to TransactionDetail with parsed result on success', async () => {
      const fakeUR = { type: 'eth-sign-request', cbor: Buffer.alloc(0) };
      const fakeResult = { kind: 'eth-sign-request', request: {} };
      mockIsComplete.mockReturnValue(true);
      mockResultUR.mockReturnValue(fakeUR);
      mockHandleUR.mockReturnValue(fakeResult);

      await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/completedata');
      });

      expect(mockHandleUR).toHaveBeenCalledWith(fakeUR.type, fakeUR.cbor);
      expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', {
        result: fakeResult,
      });
    });

    it('navigates to TransactionDetail with an error result on decode failure', async () => {
      mockIsError.mockReturnValue(true);

      await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/1-2/baddata');
      });

      expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', {
        result: { kind: 'error', message: 'The code is not a valid UR.' },
      });
    });

    it('ignores subsequent scan events after a complete scan', async () => {
      mockIsComplete.mockReturnValue(true);
      mockResultUR.mockReturnValue({
        type: 'eth-sign-request',
        cbor: Buffer.alloc(0),
      });
      mockHandleUR.mockReturnValue({ kind: 'eth-sign-request', request: {} });

      await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/first');
        scan('ur:eth-sign-request/second');
      });

      expect(navigation.navigate).toHaveBeenCalledTimes(1);
    });
  });

  describe('onCodeScanned — a code the decoder refuses', () => {
    const { UR, UREncoder } = jest.requireActual('@ngraveio/bc-ur');
    const { FountainEncoderPart } = jest.requireActual(
      '@ngraveio/bc-ur/dist/fountainEncoder',
    );
    const Bytewords = jest.requireActual(
      '@ngraveio/bc-ur/dist/bytewords',
    ).default;
    const { getCRC } = jest.requireActual('@ngraveio/bc-ur/dist/utils');

    const goodPsbtCode: string = UREncoder.encodeSinglePart(
      new UR(Buffer.from('4401020304', 'hex'), 'crypto-psbt'),
    );

    function partsOf(message: Buffer): string[] {
      const encoder = new UREncoder(new UR(message, 'crypto-psbt'), 10, 0, 10);
      return Array.from({ length: encoder.fragmentsLength }, () =>
        encoder.nextPart(),
      );
    }

    function partOf(
      seqNum: number,
      seqLength: number,
      messageLength: number,
      checksum: number,
      fragment: Buffer,
    ): string {
      const cbor = new FountainEncoderPart(
        seqNum,
        seqLength,
        messageLength,
        checksum,
        fragment,
      ).cbor();
      const body = Bytewords.encode(
        cbor.toString('hex'),
        Bytewords.STYLES.MINIMAL,
      );
      return `ur:crypto-psbt/${seqNum}-${seqLength}/${body}`;
    }

    beforeEach(() => {
      mockRealDecoder = true;
    });

    afterEach(() => {
      mockRealDecoder = false;
    });

    it.each([
      'UR:FOO',
      'UR:ETH-SIGN-REQUEST/ZZZZZZZZ',
      'ur:eth-sign-request/0-3/lpadaxcs',
    ])('does not throw on %s', async code => {
      await renderScreen();
      await act(async () => {
        expect(() => scan(code)).not.toThrow();
      });
      expect(navigation.navigate).not.toHaveBeenCalled();
    });

    it('drops the decoder, so a good code read next decodes', async () => {
      mockHandleUR.mockReturnValue({ kind: 'btc-psbt' });
      await renderScreen();
      await act(async () => {
        scan('UR:ETH-SIGN-REQUEST/ZZZZZZZZ');
        scan(goodPsbtCode);
      });
      expect(mockHandleUR).toHaveBeenCalledWith(
        'crypto-psbt',
        Buffer.from('4401020304', 'hex'),
      );
      expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', {
        result: { kind: 'btc-psbt' },
      });
    });

    it('starts over when a part of another code arrives', async () => {
      const first = partsOf(Buffer.alloc(20, 0xaa));
      const second = Buffer.alloc(30, 0xbb);
      const [b1, b2, b3] = partsOf(second);
      mockHandleUR.mockReturnValue({ kind: 'btc-psbt' });
      await renderScreen();
      await act(async () => {
        [first[0], b1, b2, b3, b1].forEach(scan);
      });
      expect(mockHandleUR).toHaveBeenCalledWith('crypto-psbt', second);
    });

    it('opens the error review for a code whose parts fail their checksum', async () => {
      const message = Buffer.alloc(20, 0xcc);
      const checksum = (getCRC(message) + 1) % 2 ** 32;
      await renderScreen();
      await act(async () => {
        scan(partOf(1, 2, 20, checksum, message.subarray(0, 10)));
        scan(partOf(2, 2, 20, checksum, message.subarray(10)));
      });
      expect(navigation.navigate).toHaveBeenCalledWith('TransactionDetail', {
        result: { kind: 'error', message: 'The code is not a valid UR.' },
      });
    });

    it('clears the progress of the decoder it drops', async () => {
      mockRealDecoder = false;
      mockEstimatedPercent.mockReturnValue(0.5);
      const renderer = await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/1-2/part1');
      });
      expect(renderer.queryByTestId('scan-progress')).not.toBeNull();
      mockReceivedPart.mockImplementationOnce(() => {
        throw new Error('Invalid Bytewords');
      });
      await act(async () => {
        scan('ur:eth-sign-request/2-2/bad');
      });
      expect(renderer.queryByTestId('scan-progress')).toBeNull();
    });

    it('drops the decoder when it refuses a part without throwing', async () => {
      mockRealDecoder = false;
      mockEstimatedPercent.mockReturnValue(0.5);
      const renderer = await renderScreen();
      await act(async () => {
        scan('ur:eth-sign-request/1-2/part1');
      });
      mockReceivedPart.mockReturnValueOnce(false);
      await act(async () => {
        scan('ur:crypto-psbt/1-3/other');
      });
      expect(renderer.queryByTestId('scan-progress')).toBeNull();
    });
  });

  describe('onCodeScanned — WalletConnect URI', () => {
    it('refreshes WalletConnect detection when the screen gains focus', async () => {
      await renderScreen();
      expect(mockRefreshWcDetection).toHaveBeenCalled();
    });

    it('treats a wc: code like any unknown code when detection declines it', async () => {
      mockDetectWcUri.mockReturnValue(false);
      await renderScreen();
      await act(async () => {
        scan('wc:abc123@2?relay-protocol=irn');
      });
      expect(navigation.navigate).not.toHaveBeenCalled();
      expect(mockReceivedPart).not.toHaveBeenCalled();
    });

    it('sets scannedRef and returns early when detectWcUri returns true', async () => {
      mockDetectWcUri.mockReturnValue(true);
      await renderScreen();
      await act(async () => {
        scan('wc:abc123@2?relay-protocol=irn');
        // second scan should be ignored because scannedRef is set
        scan('wc:abc123@2?relay-protocol=irn');
      });
      // detectWcUri called once; second scan blocked by scannedRef guard
      expect(mockDetectWcUri).toHaveBeenCalledTimes(1);
      expect(mockReceivedPart).not.toHaveBeenCalled();
    });
  });

  describe('camera permission — Android denied', () => {
    const { PermissionsAndroid, Platform } = require('react-native');
    let originalOS: string;
    let originalRequest: typeof PermissionsAndroid.request;

    beforeEach(() => {
      originalOS = Platform.OS;
      originalRequest = PermissionsAndroid.request;
      (Platform as any).OS = 'android';
      PermissionsAndroid.request = jest
        .fn()
        .mockResolvedValue(PermissionsAndroid.RESULTS.DENIED);
    });

    afterEach(() => {
      (Platform as any).OS = originalOS;
      PermissionsAndroid.request = originalRequest;
    });

    it('shows the permission denied UI with Open Settings button', async () => {
      const { getByText } = render(
        <QRScannerScreen navigation={navigation} route={{} as any} />,
      );
      await act(async () => {});
      expect(getByText('Camera Permission Required')).toBeTruthy();
      expect(getByText('Open Settings')).toBeTruthy();
    });
  });
});
