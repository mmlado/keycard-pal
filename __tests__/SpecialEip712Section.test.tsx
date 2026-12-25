import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { encodeFunctionData, encodePacked, parseAbi } from 'viem';

import SpecialEip712Section from '../src/components/SignRequestDetail/eth/DataTabPanel/SpecialEip712Section';
import { MISENCODED_CALL_WARNING } from '../src/constants/abiLayout';
import { CUSTOM_TOKEN_CAPTION } from '../src/constants/customTokens';
import { MISCASED_ADDRESS_WARNING } from '../src/constants/eip712';
import {
  DELEGATE_CALL_WARNING,
  UNKNOWN_MULTI_SEND_WARNING,
} from '../src/constants/safe';
import { UNLISTED_ROUTER_WARNING } from '../src/constants/uniswap';
import type { Eip712SpecialReview } from '../src/utils/eip712';

jest.mock('react-native-paper', () => {
  const { Text, View } = require('react-native');
  return {
    Text: ({ children, ...props }: any) => <Text {...props}>{children}</Text>,
    Icon: () => <View />,
  };
});

jest.mock('../src/theme', () => ({
  __esModule: true,
  default: { colors: { onSurfaceVariant: '#aaa', negative: '#f00' } },
}));

jest.mock('../src/components/InfoRow', () => {
  const { Text } = require('react-native');
  return ({ label, value }: { label: string; value: string }) => (
    <Text>{`${label}: ${value}`}</Text>
  );
});

jest.mock('../src/components/ens/AddressInfoRow.online', () => {
  const { Text } = require('react-native');
  return ({ label, value }: { label: string; value: string }) => (
    <Text>{`${label}: ${value}`}</Text>
  );
});

const mockLookupToken = jest.fn((..._args: unknown[]): unknown => null);

jest.mock('../src/utils/tokenMetadata', () => ({
  lookupToken: (...args: unknown[]) => mockLookupToken(...args),
  formatTokenAmount: (amount: bigint, token: { symbol: string }) =>
    `${amount} ${token.symbol}`,
  bundledSymbolOnChain: () => false,
}));

jest.mock('../src/assets/icons', () => require('../__mocks__/iconsMock'));

const mockNavigate = jest.fn();

jest.mock('../src/navigation/navigationRef', () => ({
  navigationRef: {
    isReady: () => true,
    navigate: (...args: unknown[]) => mockNavigate(...args),
  },
}));

beforeEach(() => {
  mockLookupToken.mockReset().mockReturnValue(null);
  mockNavigate.mockReset();
});

const SPENDER = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const TOKEN = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const SAFE = '0xCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC';
const GAS_TOKEN = '0xDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
const REFUND = '0xEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEEE';
const AAVE_WETH_GATEWAY = '0xD01607c3C5eCABa394D8be377a08590149325722';
const MULTI_SEND_1_4_1 = '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526';
const AAVE_V2_POOL = '0x7d2768dE32b0b80b7a3454c06BdAc94A69DDc7A9';
const TRANSFER = encodeFunctionData({
  abi: parseAbi(['function transfer(address to, uint256 amount)']),
  args: ['0xd8da6bf26964af9d7eed9e03e53415d37aa96045', 100n],
});

describe('SpecialEip712Section — permit', () => {
  const permit: Eip712SpecialReview = {
    kind: 'permit',
    tokenContract: TOKEN,
    spender: SPENDER,
    amount: 1000n,
    unlimited: false,
    miscased: [],
  };

  it('offers to add a permit token nothing knows, on the chain of the message', () => {
    render(<SpecialEip712Section special={permit} fallbackChainId={1} />);
    fireEvent.press(screen.getByText('Add token'));
    expect(mockNavigate).toHaveBeenCalledWith('CustomToken', {
      mode: 'add',
      chainId: 1,
      address: TOKEN,
    });
  });

  it('captions the allowance of a custom token and offers nothing', () => {
    mockLookupToken.mockReturnValue({
      symbol: 'FOO',
      decimals: 0,
      custom: true,
    });
    render(<SpecialEip712Section special={permit} fallbackChainId={1} />);
    expect(screen.getByText('Allowance: 1000 FOO')).toBeTruthy();
    expect(screen.getByText(CUSTOM_TOKEN_CAPTION)).toBeTruthy();
    expect(screen.queryByText('Add token')).toBeNull();
  });

  it('shows spender, allowance, and deadline', () => {
    const special: Eip712SpecialReview = {
      kind: 'permit',
      spender: SPENDER,
      amount: 1000n,
      deadline: '2024-12-31',
      unlimited: false,
      miscased: [],
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText('EIP-712 Permit')).toBeTruthy();
    expect(screen.getByText(`Spender: ${SPENDER}`)).toBeTruthy();
    expect(screen.getByText('Allowance: 1000')).toBeTruthy();
    expect(screen.getByText('Deadline: 2024-12-31')).toBeTruthy();
    expect(screen.queryByText(/Unlimited permit/)).toBeNull();
  });

  it('shows token contract when provided', () => {
    const special: Eip712SpecialReview = {
      kind: 'permit',
      tokenContract: TOKEN,
      spender: SPENDER,
      amount: 500n,
      unlimited: false,
      miscased: [],
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText(`Token contract: ${TOKEN}`)).toBeTruthy();
  });

  it('shows unlimited warning for max allowance', () => {
    const special: Eip712SpecialReview = {
      kind: 'permit',
      spender: SPENDER,
      amount: 2n ** 256n - 1n,
      unlimited: true,
      miscased: [],
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText('Allowance: Unlimited')).toBeTruthy();
    expect(screen.getByText(/Unlimited permit/)).toBeTruthy();
  });
});

describe('SpecialEip712Section — permit-single', () => {
  it('shows expiration when present', () => {
    const special: Eip712SpecialReview = {
      kind: 'permit-single',
      tokenContract: TOKEN,
      spender: SPENDER,
      amount: 1000n,
      expiration: '2025-06-01',
      unlimited: false,
      miscased: [],
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText('Expiration: 2025-06-01')).toBeTruthy();
  });

  it('omits expiration when not present', () => {
    const special: Eip712SpecialReview = {
      kind: 'permit-single',
      tokenContract: TOKEN,
      spender: SPENDER,
      amount: 1000n,
      unlimited: false,
      miscased: [],
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.queryByText(/Expiration/)).toBeNull();
  });
});

describe('SpecialEip712Section — safe-tx', () => {
  const base = {
    kind: 'safe-tx' as const,
    to: SPENDER,
    value: '0',
    operation: 'Call',
    safeOperation: 'call' as const,
    safeTxHash: true,
    safeTxGas: '0',
    baseGas: '0',
    gasPrice: '0',
    gasToken: GAS_TOKEN,
    refundReceiver: REFUND,
    nonce: '1',
    miscased: [],
  };

  it('shows safe transaction fields', () => {
    render(<SpecialEip712Section special={base} fallbackChainId={1} />);
    expect(screen.getByText('Safe Transaction')).toBeTruthy();
    expect(screen.getByText(`To: ${SPENDER}`)).toBeTruthy();
    expect(screen.getByText('Nonce: 1')).toBeTruthy();
    expect(screen.getByText(`Gas token: ${GAS_TOKEN}`)).toBeTruthy();
  });

  it('shows safe address when provided', () => {
    const special: Eip712SpecialReview = { ...base, safeAddress: SAFE };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText(`Safe: ${SAFE}`)).toBeTruthy();
  });

  it('describes the call through the clear-signing registry, with its value', () => {
    const special: Eip712SpecialReview = {
      ...base,
      to: AAVE_WETH_GATEWAY,
      value: '500000000000000000',
      data: encodeFunctionData({
        abi: parseAbi([
          'function depositETH(address lendingPool, address onBehalfOf, uint16 referralCode)',
        ]),
        args: [AAVE_V2_POOL, SPENDER.toLowerCase() as `0x${string}`, 0],
      }),
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText('Supply')).toBeTruthy();
    // formatTokenAmount is mocked above to print the raw amount.
    expect(
      screen.getByText('Amount to supply: 500000000000000000 ETH'),
    ).toBeTruthy();
  });

  it('gives a delegate call, or an operation Safe does not name, no value', () => {
    const deposit = {
      ...base,
      to: AAVE_WETH_GATEWAY,
      value: '500000000000000000',
      data: encodeFunctionData({
        abi: parseAbi([
          'function depositETH(address lendingPool, address onBehalfOf, uint16 referralCode)',
        ]),
        args: [AAVE_V2_POOL, SPENDER.toLowerCase() as `0x${string}`, 0],
      }),
    };
    for (const safeOperation of ['delegatecall', undefined] as const) {
      const { unmount } = render(
        <SpecialEip712Section
          special={{ ...deposit, safeOperation }}
          fallbackChainId={1}
        />,
      );
      expect(screen.getByText('Supply')).toBeTruthy();
      expect(
        screen.queryByText('Amount to supply: 500000000000000000 ETH'),
      ).toBeNull();
      unmount();
    }
  });

  it('describes the MultiSend batch it calls, not the Safe', () => {
    const transactions = encodePacked(
      ['uint8', 'address', 'uint256', 'uint256', 'bytes'],
      [0, '0xd8da6bf26964af9d7eed9e03e53415d37aa96045', 1n, 0n, '0x'],
    );
    render(
      <SpecialEip712Section
        special={{
          ...base,
          safeAddress: SAFE,
          to: MULTI_SEND_1_4_1,
          operation: 'Delegate call',
          safeOperation: 'delegatecall',
          data: encodeFunctionData({
            abi: parseAbi(['function multiSend(bytes transactions)']),
            args: [transactions],
          }),
        }}
        fallbackChainId={1}
      />,
    );
    expect(screen.getByText('Safe MultiSend')).toBeTruthy();
    expect(screen.getByText('Call 1 of 1')).toBeTruthy();
    expect(screen.queryByText(UNKNOWN_MULTI_SEND_WARNING)).toBeNull();
    expect(screen.queryByText(DELEGATE_CALL_WARNING)).toBeNull();
  });

  it("decodes a call no entry describes as the app's own section", () => {
    render(
      <SpecialEip712Section
        special={{ ...base, data: TRANSFER }}
        fallbackChainId={1}
      />,
    );
    expect(screen.getByText('ERC-20 Transfer')).toBeTruthy();
    expect(screen.getByText('Amount (raw units): 100')).toBeTruthy();
  });

  it('decodes a Universal Router execute without a deadline as the router section', () => {
    const data = encodeFunctionData({
      abi: parseAbi(['function execute(bytes commands, bytes[] inputs)']),
      args: ['0x', []],
    });
    render(
      <SpecialEip712Section
        special={{
          ...base,
          to: '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85',
          data,
        }}
        fallbackChainId={1}
      />,
    );
    expect(screen.getByText('Uniswap Universal Router')).toBeTruthy();
    expect(screen.queryByText(UNLISTED_ROUTER_WARNING)).toBeNull();
    expect(screen.queryByText(/^Deadline: /)).toBeNull();
    expect(screen.queryByText(/^Data: /)).toBeNull();
  });

  it('shows the data as written when nothing decodes it, without naming the callee again', () => {
    const special: Eip712SpecialReview = {
      ...base,
      data: '0xdeadbeef',
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(screen.getByText('Data: 0xdeadbeef')).toBeTruthy();
    expect(screen.queryByText(/^Contract: /)).toBeNull();
  });

  it('shows the data as written, with the warning, when it is not laid out the way an encoder writes it', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    const inHead = `0x8d80ff0a${word(0)}${word(0)}`;
    for (const special of [
      { ...base, data: inHead },
      {
        ...base,
        to: MULTI_SEND_1_4_1,
        operation: 'Delegate call',
        safeOperation: 'delegatecall' as const,
        data: inHead,
      },
    ]) {
      const { unmount } = render(
        <SpecialEip712Section special={special} fallbackChainId={1} />,
      );
      expect(screen.getByText(MISENCODED_CALL_WARNING.layout)).toBeTruthy();
      expect(screen.queryByText(MISENCODED_CALL_WARNING.value)).toBeNull();
      expect(screen.getByText(`Data: ${inHead}`)).toBeTruthy();
      expect(screen.queryByText('Safe MultiSend')).toBeNull();
      expect(screen.queryAllByText(DELEGATE_CALL_WARNING)).toHaveLength(
        special.safeOperation === 'delegatecall' ? 1 : 0,
      );
      unmount();
    }
  });

  it('shows the data as written, with the value warning, when it holds a value no encoder writes', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    const approval = `0xa22cb465${'0'.repeat(24)}${'ab'.repeat(20)}${word(2)}`;
    render(
      <SpecialEip712Section
        special={{ ...base, data: approval }}
        fallbackChainId={1}
      />,
    );
    expect(screen.getByText(MISENCODED_CALL_WARNING.value)).toBeTruthy();
    expect(screen.queryByText(MISENCODED_CALL_WARNING.layout)).toBeNull();
    expect(screen.getByText(`Data: ${approval}`)).toBeTruthy();
    expect(screen.queryByText('Approved: true')).toBeNull();
  });

  it('shows a transfer whose recipient sits in the first 20 bytes of its word as written, with the value warning', () => {
    // Made up; its 20 bytes sit at the front of the word, not the end.
    const leftAligned = `0xa9059cbb${'12'.repeat(20)}${'00'.repeat(12)}${(5)
      .toString(16)
      .padStart(64, '0')}`;
    render(
      <SpecialEip712Section
        special={{ ...base, data: leftAligned }}
        fallbackChainId={1}
      />,
    );
    expect(screen.getByText(MISENCODED_CALL_WARNING.value)).toBeTruthy();
    expect(screen.getByText(`Data: ${leftAligned}`)).toBeTruthy();
    expect(screen.queryByText(/^Amount: /)).toBeNull();
    expect(screen.getAllByText(/^To: /)).toHaveLength(1);
  });

  it('warns on a delegate call, to a known MultiSend too when it shows no batch', () => {
    const delegate: Eip712SpecialReview = {
      ...base,
      operation: 'Delegate call',
      safeOperation: 'delegatecall',
    };
    for (const special of [
      delegate,
      { ...delegate, to: MULTI_SEND_1_4_1 },
      { ...delegate, to: MULTI_SEND_1_4_1, data: '0xdeadbeef' },
    ]) {
      const { unmount } = render(
        <SpecialEip712Section special={special} fallbackChainId={1} />,
      );
      expect(screen.getByText(DELEGATE_CALL_WARNING)).toBeTruthy();
      unmount();
    }
  });

  it('uses special.chainId when fallbackChainId is undefined', () => {
    const special: Eip712SpecialReview = {
      ...base,
      chainId: 137,
      data: TRANSFER,
    };
    render(
      <SpecialEip712Section special={special} fallbackChainId={undefined} />,
    );
    expect(mockLookupToken).toHaveBeenCalledWith(137, SPENDER);
  });

  it('prefers special.chainId over fallbackChainId when both present', () => {
    const special: Eip712SpecialReview = {
      ...base,
      chainId: 137,
      data: TRANSFER,
    };
    render(<SpecialEip712Section special={special} fallbackChainId={1} />);
    expect(mockLookupToken).toHaveBeenCalledWith(137, SPENDER);
    expect(mockLookupToken).not.toHaveBeenCalledWith(1, SPENDER);
  });
});

describe('SpecialEip712Section: mis-cased addresses', () => {
  const texts = () =>
    screen
      .getAllByText(/./)
      .map(node => node.props.children)
      .filter((child): child is string => typeof child === 'string');

  it('warns under each Permit row the review names', () => {
    render(
      <SpecialEip712Section
        special={{
          kind: 'permit-single',
          tokenContract: TOKEN,
          spender: SPENDER,
          amount: 1n,
          unlimited: false,
          miscased: ['spender'],
        }}
        fallbackChainId={1}
      />,
    );
    const shown = texts();
    expect(shown.filter(t => t === MISCASED_ADDRESS_WARNING)).toHaveLength(1);
    expect(shown[shown.indexOf(`Spender: ${SPENDER}`) + 1]).toBe(
      MISCASED_ADDRESS_WARNING,
    );
  });

  it('warns under each SafeTx row the review names', () => {
    render(
      <SpecialEip712Section
        special={{
          kind: 'safe-tx',
          safeAddress: SAFE,
          to: SPENDER,
          value: '0',
          operation: 'Call',
          safeOperation: 'call',
          safeTxHash: true,
          safeTxGas: '0',
          baseGas: '0',
          gasPrice: '0',
          gasToken: GAS_TOKEN,
          refundReceiver: REFUND,
          nonce: '1',
          miscased: ['safeAddress', 'to', 'gasToken', 'refundReceiver'],
        }}
        fallbackChainId={1}
      />,
    );
    const shown = texts();
    for (const row of [
      `Safe: ${SAFE}`,
      `To: ${SPENDER}`,
      `Gas token: ${GAS_TOKEN}`,
      `Refund receiver: ${REFUND}`,
    ]) {
      expect(shown[shown.indexOf(row) + 1]).toBe(MISCASED_ADDRESS_WARNING);
    }
  });

  it('shows no warning when the review names none', () => {
    render(
      <SpecialEip712Section
        special={{
          kind: 'permit',
          spender: SPENDER,
          amount: 1n,
          unlimited: false,
          miscased: [],
        }}
        fallbackChainId={1}
      />,
    );
    expect(screen.queryByText(MISCASED_ADDRESS_WARNING)).toBeNull();
  });
});
