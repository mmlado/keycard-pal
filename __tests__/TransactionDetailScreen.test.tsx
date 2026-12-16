import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';

import TransactionDetailScreen from '../src/screens/TransactionDetailScreen';
import type { EthSignRequest } from '../src/types';
import { inspectBtcPsbt } from '../src/utils/btcPsbt';

import { PAYLOAD_REQUESTS } from './ethPayloads.testUtils';

jest.mock('@react-native-async-storage/async-storage', () => ({
  __esModule: true,
  default: { getItem: jest.fn(), setItem: jest.fn() },
}));

const mockNavigation = {
  goBack: jest.fn(),
  isFocused: jest.fn(() => true),
  reset: jest.fn(),
  setOptions: jest.fn(),
  addListener: jest.fn(() => jest.fn()),
};

jest.mock('@react-navigation/native', () => ({
  ...jest.requireActual('@react-navigation/native'),
  useNavigation: () => mockNavigation,
  useFocusEffect: jest.fn(),
}));

jest.mock('../src/components/NFCBottomSheet', () => {
  const { View } = require('react-native');
  return () => <View testID="nfc-sheet" />;
});
jest.mock('../src/hooks/keycard/useKeycardOperation', () => ({
  useKeycardOp: () => ({
    phase: 'idle',
    status: '',
    cardName: null,
    pinError: null,
    result: null,
    start: jest.fn(),
    cancel: jest.fn(),
    submitPin: jest.fn(),
    reset: jest.fn(),
    retry: jest.fn(),
    proceedWithNonGenuine: jest.fn(),
  }),
}));
jest.mock('../src/hooks/useTenderlyConfig.online', () => ({
  useTenderlyConfig: jest.fn(() => ({ credentials: null })),
}));
jest.mock('../src/utils/tenderly/client.online', () => ({
  simulateTransaction: jest.fn(),
}));

const mockRejectRequest = jest.fn().mockResolvedValue(undefined);

jest.mock('../src/hooks/useWalletConnectSession.online', () => ({
  useWalletConnectSession: () => ({
    phase: 'idle',
    activeSession: null,
    pendingRequest: null,
    pair: jest.fn(),
    approveSession: jest.fn(),
    rejectSession: jest.fn(),
    disconnect: jest.fn(),
    respondSuccess: jest.fn(),
    rejectRequest: mockRejectRequest,
  }),
}));

jest.mock('../src/hooks/ens/useEnsName.online', () => ({
  useEnsName: () => ({
    name: null,
    loading: false,
    error: false,
    retry: jest.fn(),
  }),
}));

// PSBT with one input and one output so inspectBtcPsbt can parse it fully
const VALID_PSBT_HEX = (() => {
  const { Psbt, payments, networks } = require('bitcoinjs-lib');
  const psbt = new Psbt({ network: networks.testnet });
  const fakePubkey = Buffer.alloc(33, 0x02);
  const { output } = payments.p2wpkh({
    pubkey: fakePubkey,
    network: networks.testnet,
  });
  psbt.addInput({
    hash: Buffer.alloc(32, 0xaa),
    index: 0,
    bip32Derivation: [
      {
        masterFingerprint: Buffer.from([0xde, 0xad, 0xbe, 0xef]),
        path: "m/84'/1'/0'/0/0",
        pubkey: fakePubkey,
      },
    ],
  });
  psbt.addOutput({ script: output!, value: 90_000 });
  return psbt.toBuffer().toString('hex');
})();

const BIP322_PSBT_HEX = (() => {
  const {
    Psbt,
    Transaction,
    payments,
    networks,
    script,
    opcodes,
  } = require('bitcoinjs-lib');

  const fakePubkey = Buffer.alloc(33, 0x02);
  const { output } = payments.p2wpkh({
    pubkey: fakePubkey,
    network: networks.testnet,
  });

  const toSpend = new Transaction();
  toSpend.version = 0;
  toSpend.addInput(
    Buffer.alloc(32, 0x00),
    0xffffffff,
    0,
    script.compile([opcodes.OP_0, Buffer.alloc(32, 0x11)]),
  );
  toSpend.addOutput(output!, 0);

  const psbt = new Psbt({ network: networks.testnet });
  psbt.setVersion(0);
  psbt.addInput({
    hash: toSpend.getHash(),
    index: 0,
    sequence: 0,
    witnessUtxo: {
      script: output!,
      value: 0,
    },
    bip32Derivation: [
      {
        masterFingerprint: Buffer.from([0xde, 0xad, 0xbe, 0xef]),
        path: "m/84'/1'/0'/0/0",
        pubkey: fakePubkey,
      },
    ],
  });
  psbt.addOutput({ script: Buffer.from([0x6a]), value: 0 });

  return psbt.toBuffer().toString('hex');
})();

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

// Use react-native's own Text so rendered content is visible in the JSON tree.
jest.mock('react-native-paper', () => {
  const { Text, Pressable, TouchableOpacity, View } = require('react-native');
  return {
    MD3DarkTheme: { colors: {} },
    Text,
    Icon: () => null,
    Button: ({ children, onPress }: any) =>
      require('react').createElement(
        Pressable,
        { onPress },
        require('react').createElement(Text, null, children),
      ),
    SegmentedButtons: ({
      buttons,
      onValueChange,
    }: {
      value: string;
      onValueChange: (v: string) => void;
      buttons: { value: string; label: string }[];
    }) => (
      <View>
        {buttons.map((b: { value: string; label: string }) => (
          <TouchableOpacity
            key={b.value}
            onPress={() => onValueChange(b.value)}
          >
            <Text>{b.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
    ),
  };
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function renderScreen(result: any) {
  const navigation = { navigate: jest.fn() } as any;
  const view = render(
    <TransactionDetailScreen
      route={
        {
          params: { result },
          key: 'TransactionDetail',
          name: 'TransactionDetail',
        } as any
      }
      navigation={navigation}
    />,
  );
  return { ...view, navigation };
}

const wcContext = { id: 1, topic: 'test-topic' };

function renderScreenWithWc(result: any) {
  const navigation = {
    navigate: jest.fn(),
    reset: jest.fn(),
    addListener: jest.fn(() => jest.fn()),
  } as any;
  const view = render(
    <TransactionDetailScreen
      route={
        {
          params: { result, wcContext },
          key: 'TransactionDetail',
          name: 'TransactionDetail',
        } as any
      }
      navigation={navigation}
    />,
  );
  return { ...view, navigation };
}

const fullRequest: EthSignRequest = {
  // RLP([0, 1, 21000, to, 0, 0x, 1, 0, 0]): a legacy transaction for chain 1.
  signData: 'df800182520894aabbccddeeff00112233445566778899aabbccdd8080018080',
  dataType: 1,
  derivationPath: "m/44'/60'/0'/0",
  chainId: 1,
  address: '0xabcdef1234567890abcdef1234567890abcdef12',
  origin: 'MetaMask',
  requestId: '01020304',
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('TransactionDetailScreen – simulation NFC sheet', () => {
  it('mounts the sheet on the screen root, outside the scrolling content', () => {
    renderScreen({ kind: 'eth-sign-request', request: fullRequest });
    const root = screen.toJSON() as any;
    const rootChildren = (root.children as any[]).filter(
      child => typeof child === 'object',
    );
    expect(
      rootChildren.some(child => child.props?.testID === 'nfc-sheet'),
    ).toBe(true);
    // Nothing inside the ScrollView carries it.
    const scroll = rootChildren.find(child => child.type === 'RCTScrollView');
    expect(JSON.stringify(scroll)).not.toContain('nfc-sheet');
  });
});

describe('TransactionDetailScreen – error result', () => {
  it('renders without crashing', async () => {
    expect(
      renderScreen({ kind: 'error', message: 'Parse failed' }),
    ).toBeDefined();
  });

  it('displays the error message', async () => {
    renderScreen({
      kind: 'error',
      message: 'Parse failed',
    });
    expect(screen.getByText('Parse failed')).toBeTruthy();
  });

  it('does not show the Sign transaction button', async () => {
    renderScreen({ kind: 'error', message: 'error' });
    expect(screen.queryByText('Sign transaction')).toBeNull();
  });
});

describe('TransactionDetailScreen – unsupported result', () => {
  it('renders without crashing', async () => {
    expect(
      renderScreen({ kind: 'unsupported', type: 'eth-signature' }),
    ).toBeDefined();
  });

  it('displays the unsupported UR type', async () => {
    renderScreen({
      kind: 'unsupported',
      type: 'eth-signature',
    });
    expect(screen.getByText('eth-signature')).toBeTruthy();
  });

  it('does not show the Sign transaction button', async () => {
    renderScreen({
      kind: 'unsupported',
      type: 'eth-signature',
    });
    expect(screen.queryByText('Sign transaction')).toBeNull();
  });
});

describe('TransactionDetailScreen – eth-sign-request result', () => {
  it('renders without crashing', async () => {
    expect(
      renderScreen({ kind: 'eth-sign-request', request: fullRequest }),
    ).toBeDefined();
  });

  it('shows a malformed transaction with the refusal and no Sign button', async () => {
    renderScreen({
      kind: 'eth-sign-request',
      request: { ...fullRequest, signData: 'e8aabbccdd' },
    });
    expect(screen.getByText('e8aabbccdd')).toBeTruthy();
    expect(
      screen.getByText(
        'This request cannot be signed. The transaction is not valid RLP.',
      ),
    ).toBeTruthy();
    expect(screen.queryByText('Sign transaction')).toBeNull();
  });

  it('displays the derivation path', async () => {
    renderScreen({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    expect(screen.getByText("m/44'/60'/0'/0")).toBeTruthy();
  });

  it('displays optional fields when present', async () => {
    renderScreen({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    expect(
      screen.getByText('0xabCDEF1234567890ABcDEF1234567890aBCDeF12'),
    ).toBeTruthy();
    expect(screen.getByText('MetaMask')).toBeTruthy();
    expect(screen.getByText('01020304')).toBeTruthy();
    expect(screen.getByText('Ethereum Mainnet')).toBeTruthy();
  });

  it('shows the correct data type label for a known type', async () => {
    renderScreen({
      kind: 'eth-sign-request',
      request: fullRequest,
    }); // dataType: 1
    expect(screen.getByText('Legacy Transaction')).toBeTruthy();
  });

  it('names no transaction type for a data type it cannot sign', async () => {
    const request = { ...fullRequest, dataType: 99, signData: 'aabbcc' };
    renderScreen({ kind: 'eth-sign-request', request });
    expect(screen.getByText('Ethereum request')).toBeTruthy();
    expect(screen.queryByText('Legacy Transaction')).toBeNull();
  });

  it.each([
    ['tx-legacy', 'Review transaction', 'Sign transaction'],
    ['tx-eip2930', 'Review transaction', 'Sign transaction'],
    ['tx-eip1559', 'Review transaction', 'Sign transaction'],
    ['personal-message', 'Review message', 'Sign message'],
    ['eip712-json', 'Review message', 'Sign message'],
    ['eip712-prehashed', 'Review message', 'Sign message'],
    ['raw-digest', 'Review message', 'Sign hash'],
  ] as const)('%s: titled %s, with %s', async (kind, title, signLabel) => {
    mockNavigation.setOptions.mockClear();
    renderScreen({
      kind: 'eth-sign-request',
      request: { ...fullRequest, ...PAYLOAD_REQUESTS[kind] },
    });
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ title });
    expect(screen.getByText(signLabel)).toBeTruthy();
  });

  it('titles a request it cannot sign as a request, with no Sign button', async () => {
    mockNavigation.setOptions.mockClear();
    renderScreen({
      kind: 'eth-sign-request',
      request: { ...fullRequest, ...PAYLOAD_REQUESTS.invalid },
    });
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Review request',
    });
    expect(screen.queryByText(/^Sign /)).toBeNull();
  });

  it('shows the Sign transaction button', async () => {
    renderScreen({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    expect(screen.getByText('Sign transaction')).toBeTruthy();
  });

  it('navigates to Keycard with Ethereum signing params', async () => {
    const { navigation } = renderScreen({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    fireEvent.press(screen.getByText('Sign transaction'));
    expect(navigation.navigate).toHaveBeenCalledWith('Keycard', {
      operation: 'sign',
      signMode: 'eth',
      signData: fullRequest.signData,
      derivationPath: fullRequest.derivationPath,
      chainId: fullRequest.chainId,
      requestId: fullRequest.requestId,
      dataType: fullRequest.dataType,
    });
  });

  it('renders correctly with only required fields (no optional fields)', async () => {
    const minimalRequest: EthSignRequest = {
      signData: 'cafebabe',
      dataType: 3,
      derivationPath: 'unknown',
    };
    renderScreen({
      kind: 'eth-sign-request',
      request: minimalRequest,
    });
    expect(screen.getByText('cafebabe')).toBeTruthy();
    expect(screen.getByText('Personal Message')).toBeTruthy();
    expect(screen.queryByText('MetaMask')).toBeNull();
  });

  it('displays decoded EIP-712 domain and message fields when signData is json', async () => {
    const typedDataJson = JSON.stringify({
      types: {
        EIP712Domain: [{ name: 'name', type: 'string' }],
        Mail: [
          { name: 'contents', type: 'string' },
          { name: 'account', type: 'string' },
        ],
      },
      primaryType: 'Mail',
      domain: {
        name: 'Ether Mail',
        version: '1',
        chainId: 1,
      },
      message: {
        contents: 'Hello, Bob!',
        account: '0x1234',
      },
    });
    renderScreen({
      kind: 'eth-sign-request',
      request: {
        signData: Buffer.from(typedDataJson, 'utf8').toString('hex'),
        dataType: 2,
        derivationPath: "m/44'/60'/0'/0",
        origin: 'MetaMask',
      },
    });
    expect(screen.getAllByText('Mail').length).toBeGreaterThan(0);
    expect(screen.getByText('Primary type')).toBeTruthy();
    expect(screen.getByText('EIP-712 Domain')).toBeTruthy();
    expect(screen.getByText('Ether Mail')).toBeTruthy();
    expect(screen.getByText('Message Fields')).toBeTruthy();
    expect(screen.getByText('Hello, Bob!')).toBeTruthy();
    expect(screen.getByText('0x1234')).toBeTruthy();
  });
});

function psbtResult(hex: string) {
  return {
    kind: 'crypto-psbt' as const,
    request: { psbtHex: hex },
    summary: inspectBtcPsbt(hex),
  };
}

describe('TransactionDetailScreen – crypto-psbt result', () => {
  it('renders without crashing', async () => {
    expect(renderScreen(psbtResult(VALID_PSBT_HEX))).toBeDefined();
  });

  it('shows the Sign transaction button under Review transaction', async () => {
    mockNavigation.setOptions.mockClear();
    renderScreen(psbtResult(VALID_PSBT_HEX));
    expect(screen.getByText('Sign transaction')).toBeTruthy();
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Review transaction',
    });
  });

  it('navigates to Keycard with PSBT signing params', async () => {
    const { navigation } = renderScreen(psbtResult(VALID_PSBT_HEX));
    fireEvent.press(screen.getByText('Sign transaction'));
    expect(navigation.navigate).toHaveBeenCalledWith('Keycard', {
      operation: 'sign',
      signMode: 'btc',
      psbtHex: VALID_PSBT_HEX,
    });
  });

  it('shows Bitcoin PSBT label', async () => {
    renderScreen(psbtResult(VALID_PSBT_HEX));
    expect(screen.getByText('Bitcoin PSBT')).toBeTruthy();
  });

  it('shows the fee of a PSBT whose input carries its UTXO', async () => {
    const { Psbt, payments, networks } = require('bitcoinjs-lib');
    const psbt = new Psbt({ network: networks.testnet });
    const { output } = payments.p2wpkh({
      pubkey: Buffer.alloc(33, 0x02),
      network: networks.testnet,
    });
    psbt.addInput({
      hash: Buffer.alloc(32, 0xaa),
      index: 0,
      witnessUtxo: { script: output!, value: 100_000 },
    });
    psbt.addOutput({ script: output!, value: 99_577 });

    renderScreen(psbtResult(psbt.toBuffer().toString('hex')));
    expect(screen.getByText('Fee')).toBeTruthy();
    expect(screen.getByText('423 sats')).toBeTruthy();
  });

  it('says the fee is unknown when an input carries no UTXO', async () => {
    renderScreen(psbtResult(VALID_PSBT_HEX));
    expect(screen.getByText('Fee')).toBeTruthy();
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(
      screen.getByText(/does not say how much input 1 holds/),
    ).toBeTruthy();
  });

  it('names every input whose value is missing', async () => {
    const { Psbt, payments, networks } = require('bitcoinjs-lib');
    const psbt = new Psbt({ network: networks.testnet });
    const pubkey = Buffer.alloc(33, 0x02);
    const { output } = payments.p2wpkh({ pubkey, network: networks.testnet });
    psbt.addInput({
      hash: Buffer.alloc(32, 0xaa),
      index: 0,
      witnessUtxo: { script: output!, value: 100_000 },
      bip32Derivation: [
        {
          masterFingerprint: Buffer.from([0xde, 0xad, 0xbe, 0xef]),
          path: "m/84'/1'/0'/0/0",
          pubkey,
        },
      ],
    });
    psbt.addInput({ hash: Buffer.alloc(32, 0xab), index: 0 });
    psbt.addInput({ hash: Buffer.alloc(32, 0xac), index: 0 });
    psbt.addOutput({ script: output!, value: 90_000 });

    renderScreen(psbtResult(psbt.toBuffer().toString('hex')));
    expect(screen.getByText('Unknown')).toBeTruthy();
    expect(
      screen.getByText(/does not say how much inputs 2 and 3 hold,/),
    ).toBeTruthy();
  });

  it('shows BIP-322 requests as message signing', async () => {
    mockNavigation.setOptions.mockClear();
    renderScreen(psbtResult(BIP322_PSBT_HEX));
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Review message',
    });
    expect(screen.getByText('Bitcoin Message')).toBeTruthy();
    expect(screen.getByText('BIP-322 Message')).toBeTruthy();
    expect(screen.getByText('Sign message')).toBeTruthy();
  });
});

describe('TransactionDetailScreen – btc-sign-request result', () => {
  it('shows message signing details and CTA', async () => {
    mockNavigation.setOptions.mockClear();
    renderScreen({
      kind: 'btc-sign-request',
      request: {
        requestId: '00112233445566778899aabbccddeeff',
        signDataHex: Buffer.from('hello btc', 'utf8').toString('hex'),
        dataType: 1,
        derivationPath: "m/84'/0'/0'/0/3",
        address: 'bc1qexampleaddress',
        origin: 'Sparrow',
      },
    });
    expect(screen.getByText('Bitcoin Message')).toBeTruthy();
    expect(screen.getByText('btc-sign-request')).toBeTruthy();
    expect(screen.getByText('hello btc')).toBeTruthy();
    expect(screen.getByText('Sign message')).toBeTruthy();
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({
      title: 'Review message',
    });
  });

  it('navigates to Keycard with Bitcoin message signing params', async () => {
    const request = {
      requestId: '00112233445566778899aabbccddeeff',
      signDataHex: Buffer.from('hello btc', 'utf8').toString('hex'),
      dataType: 1,
      derivationPath: "m/84'/0'/0'/0/3",
      address: 'bc1qexampleaddress',
      origin: 'Sparrow',
    };
    const { navigation } = renderScreen({
      kind: 'btc-sign-request',
      request,
    });
    fireEvent.press(screen.getByText('Sign message'));
    expect(navigation.navigate).toHaveBeenCalledWith('Keycard', {
      operation: 'sign',
      signMode: 'btc-message',
      requestId: request.requestId,
      signDataHex: request.signDataHex,
      derivationPath: request.derivationPath,
      address: request.address,
      origin: request.origin,
    });
  });
});

describe('TransactionDetailScreen – WalletConnect context', () => {
  beforeEach(() => mockRejectRequest.mockClear());

  it('shows Reject button when wcContext is present', async () => {
    renderScreenWithWc({ kind: 'eth-sign-request', request: fullRequest });
    expect(screen.getByText('Reject')).toBeTruthy();
  });

  it('rejects the request and goes to the Dashboard on Reject', async () => {
    const { navigation } = renderScreenWithWc({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    fireEvent.press(screen.getByText('Reject'));
    await act(async () => {});
    expect(mockRejectRequest).toHaveBeenCalledWith(wcContext);
    expect(navigation.reset).toHaveBeenCalledWith(
      expect.objectContaining({ routes: [{ name: 'Dashboard' }] }),
    );
  });

  it('hands the request on to the Keycard screen', async () => {
    const { navigation } = renderScreenWithWc({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    fireEvent.press(screen.getByText('Sign transaction'));
    expect(navigation.navigate).toHaveBeenCalledWith(
      'Keycard',
      expect.objectContaining({ signMode: 'eth', wcContext }),
    );
  });

  // The provider rejects a request left any other way.
  it('answers nothing itself when the screen is left', async () => {
    mockNavigation.addListener.mockClear();
    const { navigation, unmount } = renderScreenWithWc({
      kind: 'eth-sign-request',
      request: fullRequest,
    });
    const leaving = {
      preventDefault: jest.fn(),
      data: { action: { type: 'GO_BACK' } },
    };
    let fired = 0;
    for (const nav of [navigation, mockNavigation]) {
      for (const [event, listener] of (nav.addListener as jest.Mock).mock
        .calls) {
        if (event === 'beforeRemove') {
          listener(leaving);
          fired++;
        }
      }
    }
    unmount();
    await act(async () => {});

    expect(fired).toBeGreaterThan(0);
    expect(mockRejectRequest).not.toHaveBeenCalled();
  });
});
