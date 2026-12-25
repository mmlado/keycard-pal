import { render, screen } from '@testing-library/react-native';
import React from 'react';

import {
  MISENCODED_CALL_WARNING,
  MISENCODED_INPUT_WARNING,
} from '../src/constants/abiLayout';
import { DELEGATE_CALL_WARNING } from '../src/constants/safe';
import { UNLISTED_ROUTER_WARNING } from '../src/constants/uniswap';

import { DisplayNodes } from '../src/components/SignRequestDetail/eth/DataTabPanel/Eip7730Display';

import { displayDecodedCall } from '../src/utils/decodedCallDisplay';
import { checksumEthAddress } from '../src/utils/ethereumAddress';
import type { DecodedCall } from '../src/utils/txParser';

function DecodedCallSection({
  call,
  tokenContract,
  chainId,
  depth,
}: {
  call: DecodedCall;
  tokenContract?: string;
  chainId?: number;
  depth?: number;
}) {
  return (
    <DisplayNodes
      nodes={displayDecodedCall(call, tokenContract, chainId, depth)}
    />
  );
}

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

jest.mock('../src/utils/buildConfig', () => ({
  INTERNET_ENABLED: false,
}));

jest.mock('../src/hooks/useTokenImagesEnabled.online', () => ({
  __esModule: true,
  default: () => false,
}));

jest.mock('../src/data/tokenLogosIndex.online', () => ({
  tokenLogosIndex: { '1:0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48': 'png' },
}));

const ADDR_A = '0xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const ADDR_B = '0xBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const UINT256_MAX = 2n ** 256n - 1n;

// Real addresses from the bundled token list
const USDC_ADDRESS = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const DAI_ADDRESS = '0x6b175474e89094c44da98b954eedeac495271d0f';
const MAINNET = 1;

describe('DecodedCallSection', () => {
  describe('erc20-transfer', () => {
    const call: DecodedCall = {
      kind: 'erc20-transfer',
      to: ADDR_A,
      amount: 1000n,
    };

    it('shows ERC-20 Transfer heading and recipient', () => {
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('ERC-20 Transfer')).toBeTruthy();
      expect(screen.getByText(`Recipient: ${ADDR_A}`)).toBeTruthy();
      expect(screen.getByText('Amount (raw units): 1000')).toBeTruthy();
    });

    it('shows token contract row when provided', () => {
      render(<DecodedCallSection call={call} tokenContract={ADDR_B} />);
      expect(
        screen.getByText(`Token contract: ${checksumEthAddress(ADDR_B)}`),
      ).toBeTruthy();
    });

    it('omits token contract row when not provided', () => {
      render(<DecodedCallSection call={call} />);
      expect(screen.queryByText(/Token contract/)).toBeNull();
    });
  });

  describe('erc20-transferFrom', () => {
    const call: DecodedCall = {
      kind: 'erc20-transferFrom',
      from: ADDR_A,
      to: ADDR_B,
      amount: 500n,
    };

    it('shows ERC-20 Transfer From heading, from, and recipient', () => {
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('ERC-20 Transfer From')).toBeTruthy();
      expect(screen.getByText(`From: ${ADDR_A}`)).toBeTruthy();
      expect(screen.getByText(`Recipient: ${ADDR_B}`)).toBeTruthy();
      expect(screen.getByText('Amount (raw units): 500')).toBeTruthy();
    });

    it('shows token contract row when provided', () => {
      render(<DecodedCallSection call={call} tokenContract={ADDR_A} />);
      expect(
        screen.getByText(`Token contract: ${checksumEthAddress(ADDR_A)}`),
      ).toBeTruthy();
    });
  });

  describe('erc20-approve', () => {
    it('shows limited approval without warning', () => {
      const call: DecodedCall = {
        kind: 'erc20-approve',
        spender: ADDR_A,
        amount: 100n,
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('ERC-20 Approve')).toBeTruthy();
      expect(screen.getByText(`Spender: ${ADDR_A}`)).toBeTruthy();
      expect(screen.getByText('Allowance: 100')).toBeTruthy();
      expect(screen.queryByText(/Unlimited approval/)).toBeNull();
    });

    it('shows "Unlimited" and warning for max uint256', () => {
      const call: DecodedCall = {
        kind: 'erc20-approve',
        spender: ADDR_A,
        amount: UINT256_MAX,
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('Allowance: Unlimited')).toBeTruthy();
      expect(screen.getByText(/Unlimited approval/)).toBeTruthy();
    });

    it('shows token contract row when provided', () => {
      const call: DecodedCall = {
        kind: 'erc20-approve',
        spender: ADDR_A,
        amount: 1n,
      };
      render(<DecodedCallSection call={call} tokenContract={ADDR_B} />);
      expect(
        screen.getByText(`Token contract: ${checksumEthAddress(ADDR_B)}`),
      ).toBeTruthy();
    });
  });

  describe('unknown-call', () => {
    it('shows raw selector', () => {
      const call: DecodedCall = {
        kind: 'unknown-call',
        selector: '0xdeadbeef',
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('Contract call: 0xdeadbeef')).toBeTruthy();
    });
  });

  describe('misencoded-call', () => {
    it('shows raw selector', () => {
      const call: DecodedCall = {
        kind: 'misencoded-call',
        selector: '0xac9650d8',
        misencoded: 'layout',
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('Contract call: 0xac9650d8')).toBeTruthy();
    });
  });

  describe('contract-call', () => {
    it('shows function signature and decoded args', () => {
      const call: DecodedCall = {
        kind: 'contract-call',
        selector: '0xd0e30db0',
        functionName: 'deposit',
        signature: 'deposit()',
        args: [],
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('Contract Call')).toBeTruthy();
      expect(screen.getByText('Function: deposit()')).toBeTruthy();
    });

    it('shows a high-risk warning when present', () => {
      const call: DecodedCall = {
        kind: 'contract-call',
        selector: '0xa22cb465',
        functionName: 'setApprovalForAll',
        signature: 'setApprovalForAll(address,bool)',
        args: [
          { name: 'operator', type: 'address', value: ADDR_A },
          { name: 'approved', type: 'bool', value: 'true' },
        ],
        highRisk: true,
        risk: 'Operator can move all NFTs from this collection',
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText(`operator (address): ${ADDR_A}`)).toBeTruthy();
      expect(screen.getByText('approved (bool): true')).toBeTruthy();
      expect(screen.getByText(/High-risk approval/)).toBeTruthy();
    });

    it('shows fallback warning text for high-risk calls without a risk message', () => {
      const call: DecodedCall = {
        kind: 'contract-call',
        selector: '0xa22cb465',
        functionName: 'setApprovalForAll',
        signature: 'setApprovalForAll(address,bool)',
        args: [],
        highRisk: true,
      };
      render(<DecodedCallSection call={call} />);
      expect(
        screen.getByText(
          /High-risk approval: review this contract permission carefully/,
        ),
      ).toBeTruthy();
    });
  });

  describe('universal-router-execute', () => {
    it('draws the command of a listed router with its amounts and recipient, and no unlisted warning', () => {
      const call: DecodedCall = {
        kind: 'universal-router-execute',
        deployment: { status: 'listed', kind: 'V2_1_2' },
        deadline: '1712345678',
        commands: [
          {
            index: 0,
            command: '0x08',
            name: 'V2 Swap Exact In',
            allowRevert: true,
            detail: {
              kind: 'swap',
              pool: 'V2',
              exactOut: false,
              recipient: ADDR_A,
              amount: 25_000_000n,
              limit: 10n ** 18n,
              path: [USDC_ADDRESS, DAI_ADDRESS],
              fees: [],
              payerIsUser: true,
              minHopPrices: [],
            },
          },
        ],
      };
      render(<DecodedCallSection call={call} chainId={MAINNET} />);

      expect(screen.getByText('Uniswap Universal Router')).toBeTruthy();
      expect(screen.getByText('Deadline: 1712345678')).toBeTruthy();
      expect(
        screen.getByText('Command 1: V2 Swap Exact In (allow revert)'),
      ).toBeTruthy();
      expect(screen.getByText('Amount in: 25 USDC')).toBeTruthy();
      expect(screen.getByText('Minimum out: 1 DAI')).toBeTruthy();
      expect(screen.getByText(`Recipient: ${ADDR_A}`)).toBeTruthy();
      expect(screen.queryByText(UNLISTED_ROUTER_WARNING)).toBeNull();
    });

    it('shows Universal Router decode errors without dropping raw input', () => {
      const call: DecodedCall = {
        kind: 'universal-router-execute',
        deployment: { status: 'unlisted', kind: null },
        commands: [
          {
            index: 0,
            command: '0x08',
            name: 'V2 Swap Exact In',
            allowRevert: false,
            error: 'Could not decode command input',
            rawInput: '0xdeadbeef',
          },
        ],
      };
      render(<DecodedCallSection call={call} />);

      expect(screen.getByText(UNLISTED_ROUTER_WARNING)).toBeTruthy();
      expect(
        screen.getByText('Decode: Could not decode command input'),
      ).toBeTruthy();
      expect(screen.getByText('Input: 0xdeadbeef')).toBeTruthy();
    });

    it.each(['layout', 'value'] as const)(
      'shows an input refused for its %s as written, with the input warning',
      misencoded => {
        const call: DecodedCall = {
          kind: 'universal-router-execute',
          deployment: { status: 'listed', kind: 'V2' },
          commands: [
            {
              index: 0,
              command: '0x08',
              name: 'V2 Swap Exact In',
              allowRevert: false,
              rawInput: '0xdeadbeef',
              misencoded,
            },
          ],
        };
        render(<DecodedCallSection call={call} />);

        expect(screen.getByText('Input: 0xdeadbeef')).toBeTruthy();
        expect(
          screen.getByText(MISENCODED_INPUT_WARNING[misencoded]),
        ).toBeTruthy();
        expect(
          screen.queryByText(MISENCODED_CALL_WARNING[misencoded]),
        ).toBeNull();
        expect(screen.queryByText(/^Decode: /)).toBeNull();
      },
    );

    it('shows top-level router error', () => {
      const call: DecodedCall = {
        kind: 'universal-router-execute',
        deployment: { status: 'listed', kind: 'V2' },
        error: 'Failed to decode commands',
        commands: [],
      };
      render(<DecodedCallSection call={call} />);
      expect(screen.getByText('Failed to decode commands')).toBeTruthy();
    });
  });

  describe('multi-send', () => {
    it('describes each call of the batch below the Safe it runs in', () => {
      const call: DecodedCall = {
        kind: 'multi-send',
        calls: [
          {
            operation: 'delegatecall',
            to: ADDR_A,
            value: 0n,
            data: '0xdeadbeef',
          },
        ],
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract="0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526"
          chainId={MAINNET}
          depth={1}
        />,
      );
      expect(screen.getByText('Safe MultiSend')).toBeTruthy();
      expect(screen.getByText('Call 1 of 1')).toBeTruthy();
      expect(screen.getByText('Operation: Delegate call')).toBeTruthy();
      expect(screen.getByText(DELEGATE_CALL_WARNING)).toBeTruthy();
      expect(
        screen.getByText(`Contract: ${checksumEthAddress(ADDR_A)}`),
      ).toBeTruthy();
      expect(screen.getByText('Data: 0xdeadbeef')).toBeTruthy();
    });
  });

  describe('with token metadata (chainId + known contract)', () => {
    it('shows symbol and formatted amount for a known ERC-20 transfer', () => {
      const call: DecodedCall = {
        kind: 'erc20-transfer',
        to: ADDR_A,
        amount: 1_000_000n, // 1.00 USDC
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={USDC_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByText('USDC')).toBeTruthy();
      expect(screen.getByText('Amount: 1 USDC')).toBeTruthy();
    });

    it('renders bundled token logos when INTERNET is disabled', () => {
      const call: DecodedCall = {
        kind: 'erc20-transfer',
        to: ADDR_A,
        amount: 1_000_000n,
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={USDC_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByTestId('token-logo').props.source).toEqual({
        uri: `asset:/token-logos/${MAINNET}-${USDC_ADDRESS}.png`,
      });
    });

    it('omits remote token logos when INTERNET is disabled', () => {
      const call: DecodedCall = {
        kind: 'erc20-transfer',
        to: ADDR_A,
        amount: 1_000_000_000_000_000_000n,
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={DAI_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.queryByTestId('token-logo')).toBeNull();
    });

    it('shows symbol and formatted amount for a known ERC-20 approve', () => {
      const call: DecodedCall = {
        kind: 'erc20-approve',
        spender: ADDR_A,
        amount: 1_000_000n, // 1.00 USDC
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={USDC_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByText('Allowance: 1 USDC')).toBeTruthy();
    });

    it('shows "Unlimited USDC" for max uint256 approve', () => {
      const call: DecodedCall = {
        kind: 'erc20-approve',
        spender: ADDR_A,
        amount: UINT256_MAX,
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={USDC_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByText('Allowance: Unlimited USDC')).toBeTruthy();
    });

    it('shows symbol and formatted amount for a known ERC-20 transferFrom', () => {
      const call: DecodedCall = {
        kind: 'erc20-transferFrom',
        from: ADDR_A,
        to: ADDR_B,
        amount: 2_000_000n, // 2.00 USDC
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={USDC_ADDRESS}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByText('USDC')).toBeTruthy();
      expect(screen.getByText('Amount: 2 USDC')).toBeTruthy();
    });

    it('falls back to raw units when chainId is missing', () => {
      const call: DecodedCall = {
        kind: 'erc20-transfer',
        to: ADDR_A,
        amount: 1_000_000n,
      };
      render(<DecodedCallSection call={call} tokenContract={USDC_ADDRESS} />);
      expect(screen.getByText('Amount (raw units): 1000000')).toBeTruthy();
    });

    it('falls back to raw units for an unknown contract', () => {
      const call: DecodedCall = {
        kind: 'erc20-transfer',
        to: ADDR_A,
        amount: 999n,
      };
      render(
        <DecodedCallSection
          call={call}
          tokenContract={ADDR_B}
          chainId={MAINNET}
        />,
      );
      expect(screen.getByText('Amount (raw units): 999')).toBeTruthy();
    });
  });
});
