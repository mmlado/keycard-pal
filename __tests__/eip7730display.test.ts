import { readFileSync } from 'fs';
import { join } from 'path';
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbi,
  parseAbiItem,
  parseAbiParameters,
  toFunctionSelector,
  type AbiFunction,
} from 'viem';

import {
  MISENCODED_CALL_WARNING,
  MISENCODED_INPUT_WARNING,
} from '../src/constants/abiLayout';
import { UNLIMITED_APPROVAL_WARNING } from '../src/constants/approval';
import { CUSTOM_TOKEN_CAPTION } from '../src/constants/customTokens';
import { MISCASED_ADDRESS_WARNING } from '../src/constants/eip712';
import {
  DESCRIPTOR_CHECK_FAILED_WARNING,
  UNSUPPORTED_DESCRIPTOR_WARNING,
  UNSUPPORTED_FIELD_WARNING,
} from '../src/constants/eip7730';
import { TOO_MANY_CALLS_WARNING } from '../src/constants/innerCalls';
import {
  DELEGATE_CALL_WARNING,
  UNKNOWN_MULTI_SEND_WARNING,
  ZERO_ADDRESS_CALL_WARNING,
} from '../src/constants/safe';
import {
  DISABLED_SOCKET_WARNING,
  FAILING_FUNCTION_WARNING,
  NESTED_ROUTES_WARNING,
  NO_BRIDGE_AFTER_SWAP_WARNING,
  NO_SOCKET_CONTRACT_WARNING,
  NO_SWAP_OUTPUT_WARNING,
  ROUTE_ID_FUNCTION,
  SWAP_OFFSET_WARNING,
  SWAP_OUTPUT_AMOUNT,
  UNPAIRED_ROUTES_WARNING,
} from '../src/constants/socket';
import {
  ADAPTER_PAY_CAPTION,
  ADAPTER_SWEEP_CAPTION,
  ADAPTER_TAKE_CAPTION,
  ADDRESS_THIS_FROM_1_2_CAPTION,
  CALLER_PAYS_ROUTER_BALANCE_WARNING,
  MSG_SENDER_FROM_1_2_CAPTION,
  REJECTED_ACTION_WARNING,
  REJECTED_AMOUNT_WARNING,
  REJECTED_COMMAND_WARNING,
  REJECTED_INPUT_WARNING,
  REJECTED_PORTION_WARNING,
  RESOLVED_AMOUNT,
  RESOLVED_AMOUNT_WARNING,
  SWAP_PROXY_MSG_SENDER_WARNING,
  UNKNOWN_ROUTER_WARNING,
  UNKNOWN_SWAP_PROXY_WARNING,
  UNLISTED_ROUTER_WARNING,
  UNPUBLISHED_ROUTER_WARNING,
} from '../src/constants/uniswap';

import * as abiLayout from '../src/utils/abiLayout';
import * as callDescription from '../src/utils/callDescription';
import {
  describeCall,
  MAX_DESCRIBED_CALLS,
  type CallDescription,
  type MatchedDescriptor,
} from '../src/utils/callDescription';
import { setCustomTokens } from '../src/utils/customTokens';
import { displayDecodedCall } from '../src/utils/decodedCallDisplay';
import {
  describeInnerCalls,
  displayCallSection,
  displayDescriptor,
  displayMessage,
  ENCRYPTED_VALUE_LABEL,
  MESSAGE_SECTION,
  SIGNER_CAPTION,
  type CallDescriptions,
  type DisplayNode,
} from '../src/utils/eip7730/display';
import {
  NOT_SIGNER_WARNING,
  SENDER_TEXT,
  UNKNOWN_TOKEN_WARNING,
} from '../src/utils/eip7730/format';
import * as eip7730Lookup from '../src/utils/eip7730/lookup';
import {
  buildArgsEachResolver,
  buildArgsPathResolver,
  buildEip712Resolvers,
} from '../src/utils/eip7730/paths';
import { NOT_REVIEWED_TEXT } from '../src/utils/eip7730/source';
import {
  buildIndexFromDescriptors,
  indexedFormat,
  type Eip7730DisplayFormat,
  type Eip7730Field,
} from '../src/utils/eip7730/zip';
import { checksumEthAddress } from '../src/utils/ethereumAddress';
import { classifyEthPayload, signingDigest } from '../src/utils/ethPayload';
import { describeMessage } from '../src/utils/messageDescription';
import * as txParser from '../src/utils/txParser';
import {
  decodeCalldata,
  type RouterCommandDetail,
  type RouterSwap,
  type UniversalRouterExecute,
} from '../src/utils/txParser';
import {
  USE_RESOLVED_AMOUNT,
  type RouterDeployment,
  type UniversalRouterKind,
} from '../src/utils/universalRouter';
import type { V4ActionDetail, V4Pool, V4Swap } from '../src/utils/v4Actions';

import socketCalls from './fixtures/socket/calls.json';
import uniswapTxs from './fixtures/uniswap/transactions.json';

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const RECIPIENT = '0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
// Mixed case, not the EIP-55 form of RECIPIENT.
const MISCASED = '0xd3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
const UNKNOWN = '0x000000000000000000000000000000000000dEaD';
const OTHER_TOKEN = '0x00000000000000000000000000000000000Beef0';
const SOME_CONTRACT = '0x000000000000000000000000000000000000c0DE';
const AAVE_WETH_GATEWAY = '0xD01607c3C5eCABa394D8be377a08590149325722';
const AAVE_V2_POOL = '0x7d2768dE32b0b80b7a3454c06BdAc94A69DDc7A9';
const ZERO = '0x0000000000000000000000000000000000000000';
const MAX_160 = '0xffffffffffffffffffffffffffffffffffffffff';
const CYFRIN = '0x3846c3A30E62075Fa916216b35EF04B8F53931f6';
const HANDLE = `0x${'ab'.repeat(32)}`;

function encode(signature: string, args: unknown[]): string {
  return encodeFunctionData({
    abi: [parseAbiItem(`function ${signature}`) as AbiFunction],
    args,
  });
}

const transfer = encode('transfer(address to, uint256 amount)', [
  RECIPIENT,
  1_500_000n,
]);

function now(description: CallDescription | Promise<CallDescription>) {
  if (description instanceof Promise) throw new Error('waited for a slice');
  return description;
}

// The review's own walk describes every inner call; the bundled index never waits.
function shown(nodes: DisplayNode[]): DisplayNode[] {
  const described = describeInnerCalls(nodes);
  if (described instanceof Promise) throw new Error('waited for a slice');
  return described;
}

// One line per drawn row, so an expectation reads like the review.
function outline(nodes: DisplayNode[]): string[] {
  return outlineAt(shown(nodes), '');
}

function outlineAt(nodes: DisplayNode[], indent: string): string[] {
  return nodes.flatMap((node): string[] => {
    switch (node.kind) {
      case 'text':
      case 'address': {
        const marks = [
          node.token && `[${node.token.symbol}]`,
          node.kind === 'address' && !node.ens && '(no ENS)',
        ].filter(Boolean);
        return [
          [`${indent}${node.label}: ${node.value}`, ...marks].join(' '),
          ...(node.caption ? [`${indent}  (${node.caption})`] : []),
          ...node.warnings.map(w => `${indent}  ! ${w}`),
        ];
      }
      case 'warning':
        return [`${indent}! ${node.text}`];
      case 'section':
        return [`${indent}# ${node.title}`];
      case 'item':
        return [
          `${indent}${node.title ?? '-'}`,
          ...outlineAt(node.nodes, `${indent}  `),
        ];
      case 'call':
        throw new Error('an inner call left undescribed');
      case 'token':
        return [`${indent}token ${node.token.symbol}`];
      case 'entry':
        return [
          `${indent}= ${node.display.heading}`,
          ...outlineAt(node.display.nodes, indent),
        ];
      case 'group':
        return [`${indent}group`, ...outlineAt(node.rows, `${indent}  `)];
    }
  });
}

const MULTI_SEND_1_4_1 = '0x38869bf66a61cF6bDB996A6aE40D5853Fd43B526';
const SAFE = checksumEthAddress('0x5afe5afe5afe5afe5afe5afe5afe5afe5afe5afe');

type Sub = [operation: number, to: string, value: bigint, data: string];

const batch = (calls: Sub[]) =>
  encode('multiSend(bytes transactions)', [
    `0x${calls
      .map(([operation, to, value, data]) =>
        encodePacked(
          ['uint8', 'address', 'uint256', 'uint256', 'bytes'],
          [
            operation,
            to as `0x${string}`,
            value,
            BigInt((data.length - 2) / 2),
            data as `0x${string}`,
          ],
        ).slice(2),
      )
      .join('')}`,
  ]);

const exec = (to: string, value: bigint, data: string, operation: number) =>
  encode(
    'execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)',
    [
      to,
      value,
      data,
      operation,
      0n,
      0n,
      0n,
      ZERO,
      ZERO,
      `0x${'11'.repeat(65)}`,
    ],
  );

function callSection(contract: string, data: string): DisplayNode[] {
  const place = { chainId: 1, contract, depth: 0 };
  return displayCallSection(now(describeCall({ ...place, data })), place);
}

function descriptorFor(
  format: Eip7730DisplayFormat,
  args: Record<string, unknown>,
  container: { from?: string; to?: string; value?: string } = {},
): MatchedDescriptor {
  const withChain = { to: RECIPIENT, chainId: 1, ...container };
  return {
    format,
    resolvePath: buildArgsPathResolver(args, withChain),
    resolveEach: buildArgsEachResolver(args, withChain),
    miscasedAt: () => false,
  };
}

function show(
  fields: Eip7730Field[],
  args: Record<string, unknown>,
  from?: string,
): string[] {
  const display = displayDescriptor(descriptorFor({ fields }, args, { from }), {
    chainId: 1,
    contract: undefined,
    depth: 0,
  });
  return outline(display.nodes);
}

function kindsOf(
  fields: Eip7730Field[],
  args: Record<string, unknown>,
  from?: string,
): string[] {
  return displayDescriptor(descriptorFor({ fields }, args, { from }), {
    chainId: 1,
    contract: undefined,
    depth: 0,
  }).nodes.map(node => node.kind);
}

const permitBatch: Eip7730Field[] = [
  { path: 'spender', label: 'Spender', format: 'raw' },
  {
    path: 'details.[].amount',
    label: 'Amount allowance',
    format: 'tokenAmount',
    params: {
      tokenPath: 'details.[].token',
      threshold: MAX_160,
      message: 'Unlimited',
    },
  },
  { path: 'details.[].expiration', label: 'Approval expires', format: 'raw' },
];

describe('displayDescriptor: arrays', () => {
  it('shows every element in its own block, each amount with its own token', () => {
    expect(
      show(permitBatch, {
        spender: RECIPIENT,
        details: [
          { token: USDC, amount: 1_000_000n, expiration: 1n },
          { token: WETH, amount: BigInt(MAX_160), expiration: 2n },
        ],
      }),
    ).toEqual([
      `Spender: ${RECIPIENT}`,
      'Item 1 of 2',
      '  Amount allowance: 1 USDC',
      '  Approval expires: 1',
      'Item 2 of 2',
      '  Amount allowance: Unlimited WETH',
      `    ! ${UNLIMITED_APPROVAL_WARNING}`,
      '  Approval expires: 2',
    ]);
  });

  it('shows a single element as plain rows', () => {
    expect(
      show(permitBatch, {
        spender: RECIPIENT,
        details: [{ token: USDC, amount: 1_000_000n, expiration: 1n }],
      }),
    ).toEqual([
      `Spender: ${RECIPIENT}`,
      'Amount allowance: 1 USDC',
      'Approval expires: 1',
    ]);
  });

  it('shows no rows over an empty array, and a dash where the path reaches no array', () => {
    expect(show(permitBatch, { spender: RECIPIENT, details: [] })).toEqual([
      `Spender: ${RECIPIENT}`,
    ]);
    expect(show(permitBatch, { spender: RECIPIENT })).toEqual([
      `Spender: ${RECIPIENT}`,
      'Amount allowance: —',
      'Approval expires: —',
    ]);
  });

  it('shows no rows for a slice that selects no element', () => {
    const legs: Eip7730Field[] = [
      { path: 'legs.[2:]', label: 'Leg', format: 'raw' },
    ];
    expect(show(legs, { legs: ['x'] })).toEqual([]);
    expect(show(legs, { legs: [] })).toEqual([]);
    expect(show(legs, { legs: {} })).toEqual(['Leg: —']);
    expect(show(legs, {})).toEqual(['Leg: —']);
  });

  it('reads a string that reads as an empty array as text', () => {
    expect(
      show([{ path: 'note.[0:1]', label: 'First', format: 'raw' }], {
        note: '[]',
      }),
    ).toEqual(['First: [']);
  });

  it('leaves out a group label with nothing under it', () => {
    const group = { id: 1, label: 'Account action' };
    const fields: Eip7730Field[] = [
      { path: 'calls.[].to', label: 'To', format: 'raw', group },
      {
        path: 'fee',
        label: 'Fee',
        format: 'raw',
        visible: { ifNotIn: ['0'] },
        group,
      },
    ];
    expect(show(fields, { calls: [], fee: 0n })).toEqual([]);
    expect(show(fields, { calls: [], fee: 5n })).toEqual([
      '# Account action',
      'Fee: 5',
    ]);
  });

  it('nests blocks for an array inside an array', () => {
    expect(
      show([{ path: 'swaps.[].route.[].pool', label: 'Pool', format: 'raw' }], {
        swaps: [
          { route: [{ pool: 'a' }, { pool: 'b' }] },
          { route: [{ pool: 'c' }] },
        ],
      }),
    ).toEqual([
      'Item 1 of 2',
      '  Item 1 of 2',
      '    Pool: a',
      '  Item 2 of 2',
      '    Pool: b',
      'Item 2 of 2',
      '  Pool: c',
    ]);
  });

  it('applies a visibility rule to each element', () => {
    expect(
      show(
        [
          {
            path: 'orders.[].expiry',
            label: 'Expires',
            format: 'raw',
            visible: { ifNotIn: ['0'] },
          },
        ],
        { orders: [{ expiry: 0n }, { expiry: 7n }] },
      ),
    ).toEqual(['Item 1 of 2', 'Item 2 of 2', '  Expires: 7']);
  });

  it('shows the last element of an array, an address read out of its word', () => {
    const packed = 0x80n * 2n ** 248n + BigInt(RECIPIENT);
    expect(
      show(
        [{ path: 'pools.[-1]', label: 'Last pool', format: 'addressName' }],
        {
          pools: [1n, packed],
        },
      ),
    ).toEqual([`Last pool: ${RECIPIENT}`]);
  });

  it('reads a slice of bytes as one value', () => {
    expect(
      show(
        [
          {
            path: 'creds.[12:32]',
            label: 'Withdrawal address',
            format: 'addressName',
          },
          { path: 'creds.[:1]', label: 'Type', format: 'raw' },
        ],
        {
          creds: `0x01${'00'.repeat(11)}${RECIPIENT.slice(2).toLowerCase()}`,
        },
      ),
    ).toEqual([`Withdrawal address: ${RECIPIENT}`, 'Type: 0x01']);
  });
});

describe('displayDescriptor: addresses', () => {
  const tokenType: Eip7730Field = {
    path: 'asset',
    label: 'Maker asset',
    format: 'addressName',
    params: { types: ['token'] },
  };

  it('names a known token beside its address', () => {
    const [row] = displayDescriptor(
      descriptorFor({ fields: [tokenType] }, { asset: USDC }),
      { chainId: 1, contract: undefined, depth: 0 },
    ).nodes;
    expect(row).toMatchObject({
      kind: 'address',
      label: 'Maker asset',
      value: USDC,
      ens: true,
      token: { symbol: 'USDC' },
      warnings: [],
    });
  });

  it('warns about an address that is no known token', () => {
    expect(show([tokenType], { asset: UNKNOWN })).toEqual([
      `Maker asset: ${UNKNOWN}`,
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
    ]);
  });

  it('warns when a wallet-only address is not the signer', () => {
    const from: Eip7730Field = {
      path: 'from',
      label: 'From',
      format: 'addressName',
      params: { types: ['wallet'] },
    };
    expect(show([from], { from: UNKNOWN }, RECIPIENT)).toEqual([
      `From: ${UNKNOWN}`,
      `  ! ${NOT_SIGNER_WARNING}`,
    ]);
  });

  it('keeps ENS off where the sources leave it out', () => {
    expect(
      show(
        [
          {
            path: 'spender',
            label: 'Spender',
            format: 'addressName',
            params: { sources: ['local'] },
          },
        ],
        { spender: USDT },
      ),
    ).toEqual([`Spender: ${USDT} (no ENS)`]);
  });

  it('shows the signer for a sender address', () => {
    const beneficiary: Eip7730Field = {
      path: 'beneficiary',
      label: 'Beneficiary',
      format: 'addressName',
      params: { senderAddress: ZERO },
    };
    expect(show([beneficiary], { beneficiary: ZERO }, RECIPIENT)).toEqual([
      `Beneficiary: ${RECIPIENT}`,
      `  (${SIGNER_CAPTION})`,
    ]);
    expect(kindsOf([beneficiary], { beneficiary: ZERO }, RECIPIENT)).toEqual([
      'address',
    ]);
  });

  it('says Sender when the request does not name its signer', () => {
    const [row] = displayDescriptor(
      descriptorFor(
        {
          fields: [
            {
              path: 'beneficiary',
              label: 'Beneficiary',
              format: 'addressName',
              params: { senderAddress: [ZERO] },
            },
          ],
        },
        { beneficiary: ZERO },
      ),
      { chainId: 1, contract: undefined, depth: 0 },
    ).nodes;
    expect(row).toEqual({
      kind: 'text',
      label: 'Beneficiary',
      value: SENDER_TEXT,
      warnings: [],
    });
  });

  it('names a token beside its address, or warns about one nothing knows', () => {
    const tokenField: Eip7730Field = {
      path: 'token',
      label: 'Token',
      format: 'tokenTicker',
    };
    expect(show([tokenField], { token: USDC })).toEqual([
      `Token: ${USDC} [USDC]`,
    ]);
    expect(kindsOf([tokenField], { token: USDC })).toEqual(['address']);
    expect(show([tokenField], { token: UNKNOWN })).toEqual([
      `Token: ${UNKNOWN}`,
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
    ]);
  });

  it('shows an interoperable address as its name, as text with no ENS lookup', () => {
    const value = `0x00010000010114${RECIPIENT.slice(2).toLowerCase()}`;
    const [row] = displayDescriptor(
      descriptorFor(
        {
          fields: [
            { path: 'to', label: 'To', format: 'interoperableAddressName' },
          ],
        },
        { to: value },
      ),
      { chainId: 1, contract: undefined, depth: 0 },
    ).nodes;
    expect(row).toMatchObject({ kind: 'text', label: 'To' });
    expect(row.kind === 'text' && row.value).toMatch(
      new RegExp(`^${RECIPIENT}@eip155:1#[0-9A-F]{8}$`),
    );
  });

  it('names a chain from its ID', () => {
    expect(
      show([{ path: 'dst', label: 'Destination', format: 'chainId' }], {
        dst: 1n,
      }),
    ).toEqual(['Destination: Ethereum Mainnet']);
  });
});

describe('displayDescriptor: encrypted fields', () => {
  it('shows the placeholder and the ciphertext handle, never an amount', () => {
    expect(
      show(
        [
          {
            path: 'amount',
            label: 'Amount',
            format: 'tokenAmount',
            params: { token: USDC },
            encryption: {
              scheme: 'fhevm',
              fallbackLabel: '[Encrypted Amount]',
            },
          },
        ],
        { amount: HANDLE },
      ),
    ).toEqual([
      'Amount: [Encrypted Amount]',
      `${ENCRYPTED_VALUE_LABEL}: ${HANDLE}`,
    ]);
  });

  it('treats an encrypted address as a handle, not an address', () => {
    const nodes = displayDescriptor(
      descriptorFor(
        {
          fields: [
            { path: 'to', label: 'To', format: 'addressName', encryption: {} },
          ],
        },
        { to: HANDLE },
      ),
      { chainId: 1, contract: undefined, depth: 0 },
    ).nodes;
    expect(nodes.map(node => node.kind)).toEqual(['text', 'text']);
    expect(outline(nodes)[0]).toBe('To: [Encrypted]');
  });
});

describe('displayDescriptor: groups and separators', () => {
  const calls = [
    { to: USDT, value: 1n },
    { to: USDC, value: 2n },
  ];

  it("shows a group's label once, before its fields", () => {
    const group = { id: 0, label: 'Account action' };
    expect(
      show(
        [
          { path: 'calls.[].to', label: 'To', format: 'raw', group },
          { path: 'calls.[].value', label: 'Value', format: 'raw', group },
        ],
        { calls },
      ),
    ).toEqual([
      '# Account action',
      'Item 1 of 2',
      `  To: ${USDT}`,
      '  Value: 1',
      'Item 2 of 2',
      `  To: ${USDC}`,
      '  Value: 2',
    ]);
  });

  it('bundles different arrays by position in a bundled group', () => {
    const group = { id: 0, iteration: 'bundled' as const };
    expect(
      show(
        [
          { path: 'tokens.[]', label: 'Token', format: 'raw', group },
          { path: 'amounts.[]', label: 'Amount', format: 'raw', group },
        ],
        { tokens: ['a', 'b'], amounts: [1n, 2n] },
      ),
    ).toEqual([
      'Item 1 of 2',
      '  Token: a',
      '  Amount: 1',
      'Item 2 of 2',
      '  Token: b',
      '  Amount: 2',
    ]);
  });

  it('lists each array on its own in a sequential group', () => {
    const group = { id: 0, iteration: 'sequential' as const };
    expect(
      show(
        [
          { path: 'calls.[].to', label: 'To', format: 'raw', group },
          { path: 'calls.[].value', label: 'Value', format: 'raw', group },
        ],
        { calls },
      ),
    ).toEqual([
      'Item 1 of 2',
      `  To: ${USDT}`,
      'Item 2 of 2',
      `  To: ${USDC}`,
      'Item 1 of 2',
      '  Value: 1',
      'Item 2 of 2',
      '  Value: 2',
    ]);
  });

  const legs = (separator: string): Eip7730Field[] => [
    { path: 'legs.[]', label: 'Leg', format: 'raw', separator },
  ];

  it('titles each element with the separator, its index filled in', () => {
    expect(show(legs('Swap {index}:'), { legs: ['x', 'y'] })).toEqual([
      'Swap 0:',
      '  Leg: x',
      'Swap 1:',
      '  Leg: y',
    ]);
  });

  it('titles a single element too', () => {
    expect(show(legs('Swap {index}'), { legs: ['x'] })).toEqual([
      'Swap 0',
      '  Leg: x',
    ]);
  });

  it('falls back to the plain title for a separator naming anything else', () => {
    expect(show(legs('Swap {legs}'), { legs: ['x', 'y'] })[0]).toBe(
      'Item 1 of 2',
    );
  });
});

describe('displayDescriptor: values', () => {
  const TOKEN = '0x000000000000000000000000000000000000feed';
  const amountOf = (amount: bigint) => ({ to: RECIPIENT, amount });

  function rowsFor(
    format: Eip7730DisplayFormat,
    args: Record<string, unknown>,
    contract?: string,
    container?: { value?: string },
  ): string[] {
    return outline(
      displayDescriptor(
        descriptorFor(format, args, { to: contract, ...container }),
        { chainId: 1, contract, depth: 0 },
      ).nodes,
    );
  }

  it("formats an amount with the token the entry's own metadata names", () => {
    expect(
      rowsFor(
        {
          fields: [
            {
              path: 'amount',
              label: 'Amount',
              format: 'tokenAmount',
              params: { tokenPath: '@.to' },
            },
          ],
          metadata: { tokens: { '*': { decimals: 6, ticker: 'USDC' } } },
        },
        amountOf(1_500_000n),
        TOKEN,
      ),
    ).toEqual(['Amount: 1.5 USDC']);
  });

  it('warns when the token is unknown, both warnings for an unlimited amount', () => {
    const field: Eip7730Field = {
      path: 'amount',
      label: 'Amount',
      format: 'tokenAmount',
      params: { threshold: '1000' },
    };
    expect(rowsFor({ fields: [field] }, amountOf(5n), TOKEN)).toEqual([
      'Amount: 5',
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
    ]);
    expect(
      rowsFor({ fields: [field] }, amountOf(2n ** 256n - 1n), TOKEN),
    ).toEqual([
      'Amount: Unlimited',
      `  ! ${UNLIMITED_APPROVAL_WARNING}`,
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
    ]);
  });

  it('names an unknown token contract the descriptor points at, unless the review already shows it', () => {
    const format: Eip7730DisplayFormat = {
      fields: [
        {
          path: 'amount',
          label: 'Amount',
          format: 'tokenAmount',
          params: { token: UNKNOWN },
        },
      ],
    };
    const descriptor = descriptorFor(format, amountOf(7n));
    const at = (shownContract?: string) =>
      outline(
        displayDescriptor(descriptor, {
          chainId: 1,
          contract: undefined,
          depth: 0,
          shownContract,
        }).nodes,
      );
    expect(at()).toEqual([
      'Amount: 7',
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
      `Token contract: ${UNKNOWN}`,
    ]);
    expect(at(UNKNOWN)).toEqual(['Amount: 7', `  ! ${UNKNOWN_TOKEN_WARNING}`]);
  });

  it('formats the transaction value from the container', () => {
    expect(
      rowsFor(
        { fields: [{ path: '@.value', label: 'Value', format: 'amount' }] },
        {},
        undefined,
        { value: '2000000000000000' },
      ),
    ).toEqual(['Value: 0.002 ETH']);
  });

  it('shows a fixed value without reading the call, and a dash for a path that resolves to nothing', () => {
    expect(
      rowsFor(
        {
          fields: [
            {
              path: '',
              label: 'Share ticker',
              format: 'raw',
              value: 'kmmUSDC',
            },
            { path: 'missingField', label: 'Missing', format: 'raw' },
          ],
        },
        {},
      ),
    ).toEqual(['Share ticker: kmmUSDC', 'Missing: —']);
  });

  it('leaves out the fields its visibility rules hide', () => {
    const format: Eip7730DisplayFormat = {
      fields: [
        {
          path: 'amount',
          label: 'Amount',
          format: 'raw',
          visible: { ifNotIn: ['0'] },
        },
        {
          path: 'to',
          label: 'To',
          format: 'raw',
          visible: { mustMatch: [RECIPIENT] },
        },
      ],
    };
    expect(rowsFor(format, amountOf(0n))).toEqual([]);
    expect(rowsFor(format, amountOf(5n))).toEqual(['Amount: 5']);
  });
});

describe('displayDescriptor: heading and lines', () => {
  const at = (format: Eip7730DisplayFormat, args: object, depth = 0) =>
    displayDescriptor(descriptorFor(format, { ...args }), {
      chainId: 1,
      contract: undefined,
      depth,
    });

  it('heads the entry with its sentence, or its intent when the sentence does not fill', () => {
    const format: Eip7730DisplayFormat = {
      intent: 'Send',
      interpolatedIntent: 'Send {amount} to {to}',
      fields: [
        { path: 'to', label: 'To', format: 'addressName' },
        { path: 'amount', label: 'Amount', format: 'raw' },
      ],
    };
    expect(at(format, { to: RECIPIENT, amount: 7n })).toMatchObject({
      heading: `Send 7 to ${RECIPIENT}`,
      interpolated: true,
    });
    expect(at(format, { amount: 7n })).toMatchObject({
      heading: 'Send',
      interpolated: false,
    });
  });

  it('says where the entry came from at the top level only, and who reviewed it at every level', () => {
    const reviewed: Eip7730DisplayFormat = {
      intent: 'Send',
      fields: [],
      reviewedBy: [CYFRIN],
    };
    expect(at(reviewed, {})).toMatchObject({
      source: true,
      review: 'Reviewed by Cyfrin',
    });
    expect(at({ intent: 'Send', fields: [] }, {}, 1)).toMatchObject({
      source: false,
      review: NOT_REVIEWED_TEXT,
    });
  });
});

describe('displayDescriptor: elements the app does not support', () => {
  const place = { chainId: 1, contract: undefined, depth: 0 };

  afterEach(() => jest.restoreAllMocks());

  it('warns on a field shown as written', () => {
    expect(
      show(
        [
          { path: 'a', label: 'A', format: 'raw', unsupported: true },
          { path: 'b', label: 'B', format: 'raw' },
        ],
        { a: 5n, b: 6n },
      ),
    ).toEqual(['A: 5', `  ! ${UNSUPPORTED_FIELD_WARNING}`, 'B: 6']);
  });

  it('hides an encrypted field shown as written behind its label', () => {
    expect(
      show(
        [
          {
            path: 'a',
            label: 'Amount',
            format: 'raw',
            encryption: { fallbackLabel: 'Hidden' },
            unsupported: true,
          },
        ],
        { a: 5n },
      ),
    ).toEqual([
      'Amount: Hidden',
      `  ! ${UNSUPPORTED_FIELD_WARNING}`,
      'Encrypted value: 5',
    ]);
  });

  it("warns of an unlimited approval through the app's ERC-20 section when the entry writes a token amount", () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Approve',
      signature: 'approve(address spender, uint256 amount)',
      fields: [
        {
          path: 'amount',
          label: 'Amount',
          format: 'raw',
          unsupported: true,
          writtenFormat: 'tokenAmount',
        },
      ],
    });
    const approve = encode('approve(address spender, uint256 amount)', [
      RECIPIENT,
      2n ** 256n - 1n,
    ]);
    expect(outline(callSection(USDT, approve))).toEqual([
      '# ERC-20 Approve',
      'token USDT',
      `Token contract: ${USDT}`,
      `Spender: ${RECIPIENT}`,
      'Allowance: Unlimited USDT',
      `  ! ${UNLIMITED_APPROVAL_WARNING}`,
    ]);
  });

  it("draws ERC-7730 2.2.0's Safe MultiSend entry with both warnings", () => {
    const index = buildIndexFromDescriptors([
      JSON.parse(
        readFileSync(
          join(
            __dirname,
            'fixtures/eip7730/v2.2.0/example-safe-multisend.json',
          ),
          'utf8',
        ),
      ),
    ]);
    const format = indexedFormat(
      index,
      'contracts',
      1,
      '0x40a2accbd92bca938b02010e17a5b8929b49130d',
      '0x8d80ff0a',
    ) as Eip7730DisplayFormat;
    const display = displayDescriptor(
      descriptorFor(format, { transactions: '0x00' }),
      place,
    );
    expect(display.heading).toBe('Execute batch');
    expect(outline(display.nodes)).toEqual([
      `! ${UNSUPPORTED_DESCRIPTOR_WARNING}`,
      'Batched calls: 0x00',
      `  ! ${UNSUPPORTED_FIELD_WARNING}`,
    ]);
  });

  it('warns above the fields of an entry that needs what no field shows', () => {
    const format: Eip7730DisplayFormat = {
      intent: 'Swap',
      fields: [{ path: 'a', label: 'A', format: 'raw' }],
      unsupported: true,
    };
    const display = displayDescriptor(descriptorFor(format, { a: 5n }), place);
    expect(display.heading).toBe('Swap');
    expect(outline(display.nodes)).toEqual([
      `! ${UNSUPPORTED_DESCRIPTOR_WARNING}`,
      'A: 5',
    ]);
    expect(
      outline(
        displayDescriptor(descriptorFor({ ...format, fields: [] }, {}), place)
          .nodes,
      ),
    ).toEqual([`! ${UNSUPPORTED_DESCRIPTOR_WARNING}`]);
  });

  it("warns inside an inner call's entry", () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Send',
      signature: 'transfer(address to, uint256 amount)',
      fields: [{ path: 'amount', label: 'Amount', format: 'raw' }],
      unsupported: true,
    });
    const nodes = displayDescriptor(
      descriptorFor(
        {
          fields: [
            {
              path: 'data',
              label: 'Call',
              format: 'calldata',
              params: { callee: SOME_CONTRACT },
            },
          ],
        },
        { data: transfer },
      ),
      place,
    ).nodes;
    expect(outline(nodes)).toEqual([
      '# Call',
      '-',
      `  Contract: ${checksumEthAddress(SOME_CONTRACT)}`,
      '  = Send',
      `  ! ${UNSUPPORTED_DESCRIPTOR_WARNING}`,
      '  Amount: 1500000',
    ]);
  });
});

describe('displayDescriptor: inner calls', () => {
  const callsField: Eip7730Field = {
    path: 'calls.[].data',
    label: 'Calls',
    format: 'calldata',
    params: { calleePath: 'calls.[].to', amountPath: 'calls.[].value' },
  };
  const unlimitedApprove = encode('approve(address spender, uint256 amount)', [
    RECIPIENT,
    2n ** 256n - 1n,
  ]);
  const unknownCall =
    '0xdeadbeef0000000000000000000000000000000000000000000000000000000000000001';

  function calls(
    field: Eip7730Field,
    args: Record<string, unknown>,
    depth = 0,
  ): string[] {
    return outline(
      displayDescriptor(
        descriptorFor({ fields: [field] }, args, { to: SOME_CONTRACT }),
        { chainId: 1, contract: SOME_CONTRACT, depth },
      ).nodes,
    );
  }

  it('shows every call, each with its entry, the app decoding or the raw call', () => {
    expect(
      calls(callsField, {
        calls: [
          { to: USDT, data: transfer, value: 0n },
          { to: OTHER_TOKEN, data: unlimitedApprove, value: 0n },
          { to: SOME_CONTRACT, data: unknownCall, value: 0n },
        ],
      }),
    ).toEqual([
      '# Calls',
      'Call 1 of 3',
      '  token USDT',
      `  Token contract: ${USDT}`,
      '  = Send',
      '  Amount: 1.5 USDT',
      `  To: ${RECIPIENT}`,
      'Call 2 of 3',
      '  # ERC-20 Approve',
      `  Token contract: ${checksumEthAddress(OTHER_TOKEN)}`,
      `  Spender: ${RECIPIENT}`,
      '  Allowance: Unlimited',
      `    ! ${UNLIMITED_APPROVAL_WARNING}`,
      'Call 3 of 3',
      `  Contract: ${SOME_CONTRACT}`,
      '  Contract call: 0xdeadbeef',
      `  Data: ${unknownCall}`,
    ]);
  });

  it('gives one callee to every call', () => {
    const field: Eip7730Field = {
      path: 'data.[]',
      label: 'Calls',
      format: 'calldata',
      params: { callee: USDT },
    };
    expect(
      calls(field, { data: [transfer, transfer] }).filter(l =>
        l.includes('= Send'),
      ),
    ).toHaveLength(2);
  });

  it("passes the call's amount to the inner entry as its @.value", () => {
    const deposit = encode(
      'depositETH(address lendingPool, address onBehalfOf, uint16 referralCode)',
      [AAVE_V2_POOL, RECIPIENT, 0],
    );
    const lines = calls(callsField, {
      calls: [{ to: AAVE_WETH_GATEWAY, data: deposit, value: 5n * 10n ** 17n }],
    });
    expect(lines).toContain('  Amount to supply: 0.5 ETH');
    expect(lines[1]).toBe('-');
    expect(
      calls(callsField, {
        calls: [
          {
            to: AAVE_WETH_GATEWAY,
            data: deposit,
            value: ['1000000000000000000000'],
          },
        ],
      }),
    ).toContain('  Amount to supply: 1000 ETH');
  });

  it('passes an amount as the number the signature covers', () => {
    const valueOf = (value: unknown) => {
      const [call] = displayDescriptor(
        descriptorFor(
          { fields: [callsField] },
          { calls: [{ to: USDT, data: transfer, value }] },
        ),
        { chainId: 1, contract: SOME_CONTRACT, depth: 0 },
      ).nodes.flatMap(node => (node.kind === 'item' ? node.nodes : []));
      return call.kind === 'call' ? call.request.value : null;
    };
    for (const zero of [
      '',
      ' 0',
      '-0',
      '0x0',
      false,
      0,
      [],
      [''],
      [null],
      [[]],
    ]) {
      expect(valueOf(zero)).toBe('0');
    }
    for (const one of [
      ' 1',
      '+1',
      '0b1',
      '0X1',
      '\n1\t',
      true,
      1,
      [1],
      ['1'],
      [' 1'],
      ['0x1'],
      [[1]],
    ]) {
      expect(valueOf(one)).toBe('1');
    }
    expect(valueOf('0x0de0b6b3a7640000')).toBe('1000000000000000000');
    for (const unread of [
      'abc',
      '0x',
      '1_0',
      '1.5',
      'true ',
      null,
      [true],
      [1, 2],
    ]) {
      expect(valueOf(unread)).toBeUndefined();
    }
  });

  it('pairs each call with its own callee, chain, amount, spender and selector', () => {
    const field: Eip7730Field = {
      path: 'calls.[].data',
      label: 'Calls',
      format: 'calldata',
      params: {
        calleePath: 'calls.[].to',
        amountPath: 'calls.[].value',
        spenderPath: 'calls.[].from',
        chainIdPath: 'calls.[].chain',
        selector: transfer.slice(0, 10),
      },
    };
    const args = `0x${transfer.slice(10)}`;
    const display = displayDescriptor(
      descriptorFor(
        { fields: [field] },
        {
          calls: [
            { to: USDT, data: args, value: 1n, from: RECIPIENT, chain: 10n },
            { to: USDC, data: transfer, value: 2n, from: UNKNOWN, chain: 1n },
          ],
        },
      ),
      { chainId: 1, contract: SOME_CONTRACT, depth: 1 },
    );
    const requests = display.nodes.flatMap(node =>
      node.kind === 'item' ? node.nodes : [],
    );
    expect(requests).toEqual([
      {
        kind: 'call',
        request: {
          chainId: 10,
          contract: USDT,
          data: transfer,
          from: RECIPIENT,
          value: '1',
          depth: 2,
        },
      },
      {
        kind: 'call',
        request: {
          chainId: 1,
          contract: USDC,
          data: transfer,
          from: UNKNOWN,
          value: '2',
          depth: 2,
        },
      },
    ]);
  });

  it('shows only the callee and the raw call past three levels', () => {
    expect(
      calls(
        callsField,
        { calls: [{ to: USDT, data: transfer, value: 0n }] },
        3,
      ),
    ).toEqual([
      '# Calls',
      '-',
      `  Contract: ${USDT}`,
      `  Contract call: ${transfer.slice(0, 10)}`,
      `  Data: ${transfer}`,
    ]);
  });

  it('shows nothing for an empty array of calls, a dash where the path reaches none, and reads a fixed call', () => {
    expect(calls(callsField, { calls: [] })).toEqual([]);
    expect(calls(callsField, {})).toEqual(['Calls: —']);
    expect(
      calls({ ...callsField, path: 'data', params: { callee: USDT } }, {}),
    ).toEqual(['Calls: —']);
    const fixed: Eip7730Field = {
      path: '',
      label: 'Action',
      format: 'calldata',
      params: { callee: USDT },
      value: transfer,
    };
    expect(calls(fixed, {})).toContain('  = Send');
  });

  it('shows a dash where the calls lack the member the path names, and nothing where every list it goes through is empty', () => {
    expect(calls(callsField, { calls: [{ to: USDT, value: 0n }] })).toEqual([
      'Calls: —',
    ]);
    const nested: Eip7730Field = {
      path: 'batches.[].calls.[].data',
      label: 'Calls',
      format: 'calldata',
      params: { callee: USDT },
    };
    expect(calls(nested, { batches: [] })).toEqual([]);
    expect(calls(nested, { batches: [{ calls: [] }, { calls: [] }] })).toEqual(
      [],
    );
    expect(calls(nested, { batches: [{ calls: [] }, {}] })).toEqual([
      'Calls: —',
    ]);
  });

  it("drops an inner call's entry when its mustMatch check fails, and says so", () => {
    const spy = jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Send',
      signature: 'transfer(address to, uint256 amount)',
      fields: [
        {
          path: 'to',
          label: 'To',
          format: 'raw',
          visible: { mustMatch: [USDT] },
        },
      ],
    });
    try {
      expect(
        calls(callsField, { calls: [{ to: USDT, data: transfer, value: 0n }] }),
      ).toEqual([
        '# Calls',
        '-',
        `  ! ${DESCRIPTOR_CHECK_FAILED_WARNING}`,
        '  # ERC-20 Transfer',
        '  token USDT',
        `  Token contract: ${USDT}`,
        `  Recipient: ${RECIPIENT}`,
        '  Amount: 1.5 USDT',
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('says so above the raw call when nothing else knows it', () => {
    const spy = jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Poke',
      signature: 'poke(uint256 n)',
      fields: [
        { path: 'n', label: 'N', format: 'raw', visible: { mustMatch: ['2'] } },
      ],
    });
    try {
      const poke = encode('poke(uint256 n)', [1n]);
      expect(
        calls(callsField, {
          calls: [{ to: SOME_CONTRACT, data: poke, value: 0n }],
        }),
      ).toEqual([
        '# Calls',
        '-',
        `  ! ${DESCRIPTOR_CHECK_FAILED_WARNING}`,
        `  Contract: ${SOME_CONTRACT}`,
        `  Contract call: ${poke.slice(0, 10)}`,
        `  Data: ${poke}`,
      ]);
    } finally {
      spy.mockRestore();
    }
  });

  it('puts a selector given apart back in front of its arguments, and leaves data that has it alone', () => {
    const apart: Eip7730Field = {
      path: 'call',
      label: 'Call',
      format: 'calldata',
      params: { callee: USDT, selector: transfer.slice(0, 10) },
    };
    expect(calls(apart, { call: `0x${transfer.slice(10)}` })).toContain(
      '  Amount: 1.5 USDT',
    );
    const together: Eip7730Field = {
      path: 'call',
      label: 'Call',
      format: 'calldata',
      params: { callee: USDT, selectorPath: 'sel' },
    };
    expect(
      calls(together, { call: transfer, sel: transfer.slice(0, 10) }),
    ).toContain('  Amount: 1.5 USDT');
  });

  it('shows data that is not whole bytes as written, never decoded', () => {
    const odd = transfer.slice(0, -1);
    expect(
      calls(callsField, { calls: [{ to: USDT, data: odd, value: 0n }] }),
    ).toEqual(['# Calls', '-', `  Contract: ${USDT}`, `  Data: ${odd}`]);
  });

  it('shows a call with no data by its contract alone', () => {
    expect(
      calls(callsField, {
        calls: [{ to: SOME_CONTRACT, data: '0x', value: 5n }],
      }),
    ).toEqual(['# Calls', '-', `  Contract: ${SOME_CONTRACT}`, '  Data: None']);
  });

  it('keeps an array of inner calls alone as its list of calls, and puts each with the fields over its array', () => {
    const data: Eip7730Field = {
      path: 'calls.[].data',
      label: 'Call',
      format: 'calldata',
      params: { calleePath: 'calls.[].to', amountPath: 'calls.[].value' },
    };
    const twoCalls = {
      calls: [
        { to: USDT, value: 0n, data: transfer },
        { to: USDT, value: 5n, data: transfer },
      ],
    };
    const alone = calls(data, twoCalls);
    expect(alone.slice(0, 2)).toEqual(['# Call', 'Call 1 of 2']);
    expect(alone.some(line => line.includes('Item'))).toBe(false);

    const together = outline(
      displayDescriptor(
        descriptorFor(
          {
            fields: [
              { path: 'calls.[].value', label: 'Value', format: 'raw' },
              data,
            ],
          },
          twoCalls,
        ),
        { chainId: 1, contract: SOME_CONTRACT, depth: 0 },
      ).nodes,
    );
    expect(together.slice(0, 4)).toEqual([
      'Item 1 of 2',
      '  Value: 0',
      '  # Call',
      '  -',
    ]);
    expect(together.filter(line => line.endsWith('= Send'))).toHaveLength(2);
    expect(together.some(line => line.includes('Call 1 of'))).toBe(false);
  });
});

describe('displayCallSection', () => {
  const section = (contract: string, data: string) =>
    outline(callSection(contract, data));
  // An entry that reads its token from the contract it is called on.
  const amountAtTo = (signature: string) => ({
    intent: 'Approve',
    signature,
    fields: [
      {
        path: 'amount',
        label: 'Amount',
        format: 'tokenAmount' as const,
        params: { tokenPath: '@.to' },
      },
    ],
  });

  afterEach(() => jest.restoreAllMocks());

  it("puts a token call's own rows above the registry's entry", () => {
    expect(section(USDT.toLowerCase(), transfer)).toEqual([
      'token USDT',
      `Token contract: ${USDT}`,
      '= Send',
      'Amount: 1.5 USDT',
      `To: ${RECIPIENT}`,
    ]);
  });

  it('names an unknown token contract once on a token call', () => {
    jest
      .spyOn(eip7730Lookup, 'lookupCalldata')
      .mockReturnValue(amountAtTo('approve(address spender, uint256 amount)'));
    const lines = section(
      UNKNOWN,
      encode('approve(address spender, uint256 amount)', [RECIPIENT, 7n]),
    );
    expect(lines).toEqual([
      `Token contract: ${UNKNOWN}`,
      '= Approve',
      'Amount: 7',
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
    ]);
  });

  it('puts no token rows above an NFT entry on a token selector', () => {
    const nft = '0x0a5c44da5f71b884c16a195cec304f47ac0233cf';
    expect(
      section(
        nft,
        encode('transferFrom(address from, address to, uint256 tokenId)', [
          UNKNOWN,
          RECIPIENT,
          7n,
        ]),
      ),
    ).toEqual([
      `= Transfer token 7 from ${UNKNOWN} to ${RECIPIENT}`,
      `From: ${UNKNOWN}`,
      `To: ${RECIPIENT}`,
      'Artwork: 7',
    ]);
  });

  it("keeps the entry's own token contract row on any other call", () => {
    const signature = 'keycardPalPull(uint256 amount)';
    jest
      .spyOn(eip7730Lookup, 'lookupCalldata')
      .mockReturnValue(amountAtTo(signature));
    expect(section(UNKNOWN, encode(signature, [7n]))).toEqual([
      '= Approve',
      'Amount: 7',
      `  ! ${UNKNOWN_TOKEN_WARNING}`,
      `Token contract: ${UNKNOWN}`,
    ]);
  });

  it("shows the app's own section when no entry describes the call, and nothing for a call shown as written", () => {
    expect(
      section(
        UNKNOWN,
        encode('transfer(address to, uint256 amount)', [RECIPIENT, 7n]),
      ),
    ).toEqual([
      '# ERC-20 Transfer',
      `Token contract: ${UNKNOWN}`,
      `Recipient: ${RECIPIENT}`,
      'Amount (raw units): 7',
    ]);
    expect(section(UNKNOWN, '0xdeadbeef')).toEqual([]);
  });
});

describe('displayDecodedCall', () => {
  it('lists a transferFrom with both addresses, in raw units for a token nothing knows', () => {
    expect(
      outline(
        displayDecodedCall(
          {
            kind: 'erc20-transferFrom',
            from: UNKNOWN,
            to: RECIPIENT,
            amount: 5n,
          },
          UNKNOWN,
          1,
        ),
      ),
    ).toEqual([
      '# ERC-20 Transfer From',
      `Token contract: ${UNKNOWN}`,
      `From: ${UNKNOWN}`,
      `Recipient: ${RECIPIENT}`,
      'Amount (raw units): 5',
    ]);
  });

  it('names a known token in an approval, unlimited or not', () => {
    const approve = (amount: bigint) =>
      outline(
        displayDecodedCall(
          { kind: 'erc20-approve', spender: RECIPIENT, amount },
          USDT,
          1,
        ),
      );
    expect(approve(2n ** 256n - 1n)).toEqual([
      '# ERC-20 Approve',
      'token USDT',
      `Token contract: ${USDT}`,
      `Spender: ${RECIPIENT}`,
      'Allowance: Unlimited USDT',
      `  ! ${UNLIMITED_APPROVAL_WARNING}`,
    ]);
    expect(approve(1_500_000n).slice(-1)).toEqual(['Allowance: 1.5 USDT']);
  });

  it('lists a contract call with its arguments, an address as an address row, and warns about a high-risk one', () => {
    const nodes = displayDecodedCall(
      {
        kind: 'contract-call',
        selector: '0xa22cb465',
        functionName: 'setApprovalForAll',
        signature: 'setApprovalForAll(address,bool)',
        args: [
          { name: 'operator', type: 'address', value: RECIPIENT },
          { name: 'approved', type: 'bool', value: 'true' },
        ],
        highRisk: true,
      },
      UNKNOWN,
      1,
    );
    expect(outline(nodes)).toEqual([
      '# Contract Call',
      'Function: setApprovalForAll(address,bool)',
      `operator (address): ${RECIPIENT}`,
      'approved (bool): true',
      '! High-risk approval: review this contract permission carefully',
    ]);
    expect(nodes.map(node => node.kind)).toEqual([
      'section',
      'text',
      'address',
      'text',
      'warning',
    ]);
  });

  it('keeps each Universal Router command with its rows in one group', () => {
    expect(
      outline(
        displayDecodedCall(
          {
            kind: 'universal-router-execute',
            deployment: { status: 'listed', kind: 'V2_1_2' },
            deadline: '1800000000',
            error: 'Commands and inputs differ in length',
            commands: [
              {
                index: 0,
                command: '0x0b',
                name: 'Wrap ETH',
                allowRevert: true,
                detail: {
                  kind: 'wrap-eth',
                  recipient: RECIPIENT,
                  amount: 10n ** 18n,
                },
              },
              {
                index: 1,
                command: '0x21',
                name: 'Unknown',
                allowRevert: false,
                error: 'Unsupported command',
                rawInput: '0xdead',
              },
            ],
          },
          undefined,
          1,
        ),
      ),
    ).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
      '! Commands and inputs differ in length',
      'group',
      '  Command 1: Wrap ETH (allow revert)',
      '  Amount: 1 ETH',
      `  Recipient: ${RECIPIENT}`,
      'group',
      '  Command 2: Unknown',
      '  Decode: Unsupported command',
      '  Input: 0xdead',
    ]);
  });

  it.each(['layout', 'value'] as const)(
    'warns under a Universal Router input shown as written for its %s',
    misencoded => {
      expect(
        outline(
          displayDecodedCall(
            {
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
            },
            undefined,
            1,
          ),
        ),
      ).toEqual([
        '# Uniswap Universal Router',
        'group',
        '  Command 1: V2 Swap Exact In',
        '  Input: 0xdeadbeef',
        `    ! ${MISENCODED_INPUT_WARNING[misencoded]}`,
      ]);
    },
  );

  it('names a selector nothing decodes', () => {
    expect(
      outline(
        displayDecodedCall(
          { kind: 'unknown-call', selector: '0xdeadbeef' },
          undefined,
          1,
        ),
      ),
    ).toEqual(['Contract call: 0xdeadbeef']);
  });
});

describe('a Safe MultiSend batch', () => {
  const MULTI_SEND_1_3_0 = '0xA238CBeb142c10Ef7Ad8442C6D1f9E89e07e7761';
  const MULTI_SEND_1_5_0 = '0x218543288004CD07832472D464648173c77D7eB7';
  const review = (contract: string, data: string) =>
    outline(callSection(contract, data));

  it('describes every call on its own, a delegate call with a warning', () => {
    const data = batch([
      [
        0,
        UNKNOWN,
        0n,
        encode('transfer(address to, uint256 amount)', [RECIPIENT, 7n]),
      ],
      [1, SOME_CONTRACT, 0n, '0xdeadbeef'],
      [0, RECIPIENT, 10n ** 18n, '0x'],
    ]);
    expect(review(MULTI_SEND_1_4_1, data)).toEqual([
      '# Safe MultiSend',
      'Call 1 of 3',
      '  Operation: Call',
      '  Value: 0',
      '  # ERC-20 Transfer',
      `  Token contract: ${UNKNOWN}`,
      `  Recipient: ${RECIPIENT}`,
      '  Amount (raw units): 7',
      'Call 2 of 3',
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
      `  Contract: ${SOME_CONTRACT}`,
      '  Contract call: 0xdeadbeef',
      '  Data: 0xdeadbeef',
      'Call 3 of 3',
      '  Operation: Call',
      '  Value: 1 ETH',
      `  Contract: ${RECIPIENT}`,
      '  Data: None',
    ]);
  });

  it('warns on a contract that is not a known MultiSend', () => {
    expect(review(SOME_CONTRACT, batch([]))).toEqual([
      '# Safe MultiSend',
      `! ${UNKNOWN_MULTI_SEND_WARNING}`,
      'Calls: None',
    ]);
  });

  it('warns on a call to the zero address where MultiSend may redirect it', () => {
    const data = batch([[0, ZERO, 0n, '0x']]);
    const zeroWarning = `  ! ${ZERO_ADDRESS_CALL_WARNING}`;
    expect(review(MULTI_SEND_1_5_0, data)).toContain(zeroWarning);
    expect(review(SOME_CONTRACT, data)).toContain(zeroWarning);
    expect(review(MULTI_SEND_1_3_0, data)).not.toContain(zeroWarning);
  });

  it('shows a batch that does not split into whole calls as written', () => {
    const data = encode('multiSend(bytes transactions)', ['0x00']);
    expect(review(MULTI_SEND_1_4_1, data)).toEqual([
      '# Safe MultiSend',
      '! The batch ends inside call 1',
      'Transactions: 0x00',
    ]);
  });

  it('falls back to ETH and the unknown-contract warning when the place names no chain or contract', () => {
    const lines = outline(
      displayDecodedCall(
        {
          kind: 'multi-send',
          calls: [
            { operation: 'call', to: RECIPIENT, value: 10n ** 18n, data: '0x' },
          ],
        },
        undefined,
        undefined,
      ),
    );
    expect(lines).toContain(`! ${UNKNOWN_MULTI_SEND_WARNING}`);
    expect(lines).toContain('  Value: 1 ETH');
  });

  it('stops decoding nested batches at the call depth limit', () => {
    let data = batch([[0, RECIPIENT, 1n, '0x']]);
    for (let i = 0; i < 4; i++) {
      data = batch([[0, MULTI_SEND_1_4_1, 0n, data]]);
    }
    const lines = review(MULTI_SEND_1_4_1, data);
    expect(
      lines.filter(line => line.endsWith('# Safe MultiSend')),
    ).toHaveLength(4);
    expect(
      lines.filter(line => line.endsWith('Contract call: 0x8d80ff0a')),
    ).toHaveLength(1);
  });

  it('warns on no delegate call into a known MultiSend whose batch it decodes', () => {
    const lines = review(
      MULTI_SEND_1_4_1,
      batch([[1, MULTI_SEND_1_4_1, 0n, batch([[0, RECIPIENT, 1n, '0x']])]]),
    );
    expect(lines).toContain('  Operation: Delegate call');
    expect(lines.filter(line => line.includes(DELEGATE_CALL_WARNING))).toEqual(
      [],
    );
    expect(lines).toContain('  # Safe MultiSend');
  });

  it('warns on a delegate call into a known MultiSend that carries no batch it decodes', () => {
    const intoMultiSend = (data: string) =>
      review(MULTI_SEND_1_4_1, batch([[1, MULTI_SEND_1_4_1, 0n, data]]));
    const malformed = encode('multiSend(bytes transactions)', ['0x00']);
    for (const data of ['0xdeadbeef', malformed]) {
      expect(intoMultiSend(data)).toContain(`    ! ${DELEGATE_CALL_WARNING}`);
    }
  });

  it('warns on the delegate call into a MultiSend whose batch is past the depth limit', () => {
    let data = batch([[1, SOME_CONTRACT, 0n, '0xdeadbeef']]);
    for (let i = 0; i < 4; i++) {
      data = batch([[1, MULTI_SEND_1_4_1, 0n, data]]);
    }
    const lines = review(MULTI_SEND_1_4_1, data);
    const warned = lines.findIndex(line =>
      line.includes(DELEGATE_CALL_WARNING),
    );
    expect(
      lines.filter(line => line.includes(DELEGATE_CALL_WARNING)),
    ).toHaveLength(1);
    expect(
      lines
        .slice(warned)
        .some(line => line.endsWith('Contract call: 0x8d80ff0a')),
    ).toBe(true);
  });
});

describe('a Safe execTransaction', () => {
  const review = (data: string) => outline(callSection(SAFE, data));

  it('names the operation, describes the call the Safe makes, then the refund fields', () => {
    const data = exec(
      UNKNOWN,
      0n,
      encode('transfer(address to, uint256 amount)', [RECIPIENT, 7n]),
      0,
    );
    expect(review(data)).toEqual([
      '# Safe Transaction',
      `To: ${UNKNOWN}`,
      'Operation: Call',
      'Value: 0',
      '-',
      '  # ERC-20 Transfer',
      `  Token contract: ${UNKNOWN}`,
      `  Recipient: ${RECIPIENT}`,
      '  Amount (raw units): 7',
      'Safe tx gas: 0',
      'Base gas: 0',
      'Gas price: 0',
      `Gas token: ${ZERO}`,
      `Refund receiver: ${ZERO}`,
      'Signatures: 65 bytes',
    ]);
  });

  it('warns on a delegate call, except to a known MultiSend', () => {
    expect(
      review(exec(SOME_CONTRACT, 0n, '0xdeadbeef', 1)).slice(0, 7),
    ).toEqual([
      '# Safe Transaction',
      `To: ${SOME_CONTRACT}`,
      'Operation: Delegate call',
      `  ! ${DELEGATE_CALL_WARNING}`,
      '-',
      '  Contract call: 0xdeadbeef',
      '  Data: 0xdeadbeef',
    ]);
    const lines = review(
      exec(
        MULTI_SEND_1_4_1,
        0n,
        encode('multiSend(bytes transactions)', ['0x']),
        1,
      ),
    );
    expect(lines.slice(0, 7)).toEqual([
      '# Safe Transaction',
      `To: ${MULTI_SEND_1_4_1}`,
      'Operation: Delegate call',
      '-',
      '  # Safe MultiSend',
      '  Calls: None',
      'Safe tx gas: 0',
    ]);
  });

  it('hands the inner call a value only for a call, and never a sender', () => {
    const requestOf = (operation: number) => {
      const call = decodeCalldata(exec(RECIPIENT, 5n, '0x', operation));
      const nodes = displayDecodedCall(call!, SAFE, 1);
      const inner = nodes
        .flatMap(node => (node.kind === 'item' ? node.nodes : [node]))
        .find(node => node.kind === 'call');
      return inner?.kind === 'call' ? inner.request : undefined;
    };
    expect(requestOf(0)).toEqual({
      chainId: 1,
      contract: RECIPIENT,
      data: '0x',
      value: '5',
      depth: 1,
    });
    expect(requestOf(1)).toEqual({
      chainId: 1,
      contract: RECIPIENT,
      data: '0x',
      depth: 1,
    });
  });
});

describe('a Socket Gateway call', () => {
  const GATEWAY = '0x3a23f943181408eac424116af7b7790c94cb97a5';
  const FEE_TAKER = '0xDA1c734b7843f18E9B1A25Bb997A45975315C001';
  const ACROSS = `0x${socketCalls[
    'eth-fallback-446-bridgeNativeTo'
  ].input.slice(10)}`;
  const nodesOf = (data: string, value?: string, chainId = 1) => {
    const place = { chainId, contract: GATEWAY, depth: 0 };
    return displayCallSection(
      now(describeCall({ ...place, data, value })),
      place,
    );
  };
  const review = (data: string, value?: string, chainId?: number) =>
    outline(nodesOf(data, value, chainId));
  const feeCall = (token: string, amount: bigint) =>
    encode('executeController((uint32 controllerId, bytes data) request)', [
      {
        controllerId: 2,
        data: encode(
          'takeFeesAndBridge((address, address, uint256, uint32, bytes) request)',
          [[FEE_TAKER, token, amount, 446, ACROSS]],
        ),
      },
    ]);
  const routes = (ids: number[], items: string[]) =>
    encode('executeRoutes(uint32[] routeIds, bytes[] dataItems)', [ids, items]);

  afterEach(() => setCustomTokens([]));

  it('shows the controller, its fee in the fee token and the route it runs', () => {
    expect(review(socketCalls['eth-issue-example'].input)).toEqual([
      '# Socket Gateway',
      'Function: executeController((uint32,bytes))',
      'Controller 2',
      '  Implementation: FeesTakerController',
      '  Function: takeFeesAndBridge((address,address,uint256,uint32,bytes))',
      `  Fee recipient: ${FEE_TAKER}`,
      `  Fee token: ${USDC} [USDC]`,
      '  Fee: 150 USDC',
      '  Route 429',
      '    Implementation: AcrossImplV3',
      '    Function: bridgeERC20To(uint256,(address[],address[],uint256[],uint32[],uint256,bytes32))',
      '    amount (uint256): 59850000000',
      '    acrossBridgeData.senderReceiverAddresses[0] (address): 0xda822774150c59441D1959A6695adbF872F02542',
      '    acrossBridgeData.senderReceiverAddresses[1] (address): 0xda822774150c59441D1959A6695adbF872F02542',
      '    acrossBridgeData.inputOutputTokens[0] (address): 0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
      '    acrossBridgeData.inputOutputTokens[1] (address): 0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
      '    acrossBridgeData.outputAmountToChainIdArray (uint256[]): ["59845803208","8453"]',
      '    acrossBridgeData.quoteAndDeadlineTimeStamps (uint32[]): [1738879811,1738901321]',
      '    acrossBridgeData.bridgeFee (uint256): 4196792',
      `    acrossBridgeData.metadata (bytes32): 0x${'0'.repeat(60)}0a04`,
    ]);
  });

  it('shows a fee in the native coin, and the bridge the swap pays', () => {
    const lines = review(socketCalls['eth-controller-swap-and-bridge'].input);
    expect(lines.slice(0, 9)).toEqual([
      '# Socket Gateway',
      'Function: executeController((uint32,bytes))',
      'Controller 2',
      '  Implementation: FeesTakerController',
      '  Function: takeFeeAndSwapAndBridge((address,address,uint256,uint32,bytes,uint32,bytes))',
      '  Fee recipient: 0x5AaFc1f252d544f744d17a4E734afd6efC47edE4',
      '  Fee: 0.0000083446 ETH',
      '  Route 434',
      '    Implementation: ZeroxV2SwapImpl',
    ]);
    const bridge = lines.indexOf('  Route 446');
    expect(lines.slice(bridge, bridge + 4)).toEqual([
      '  Route 446',
      '    Implementation: AcrossImplV3',
      '    Function: bridgeAfterSwap(uint256,bytes)',
      `    amount (uint256): ${SWAP_OUTPUT_AMOUNT}`,
    ]);
  });

  it('names the route a route ID runs', () => {
    const lines = review(socketCalls['eth-fallback-446-bridgeNativeTo'].input);
    expect(lines.slice(0, 5)).toEqual([
      '# Socket Gateway',
      `Function: ${ROUTE_ID_FUNCTION}`,
      'Route 446',
      '  Implementation: AcrossImplV3',
      '  Function: bridgeNativeTo(uint256,(address[],address,uint256,uint32[],uint256,uint8,uint8,bytes32,bytes))',
    ]);
  });

  it('shows the bytes sent after the selector of a function without parameters', () => {
    const viaRoute = (data: string) =>
      review(
        encode('executeRoute(uint32 routeId, bytes routeData)', [385, data]),
        undefined,
        10,
      );
    const packed = `0x52106ce9${'ab'.repeat(20)}${'00'.repeat(31)}01`;
    const route = [
      '# Socket Gateway',
      'Function: executeRoute(uint32,bytes)',
      'Route 385',
      '  Implementation: HopImplL2V2',
      '  Function: bridgeERC20ToOptimised()',
    ];
    expect(viaRoute(packed)).toEqual([...route, `  Data: ${packed}`]);
    expect(viaRoute('0x52106ce9')).toEqual(route);
  });

  it('warns on a disabled route sent any data, and on an ID that runs no contract', () => {
    expect(
      review(
        routes([386, 386, 9, 4294967295], ['0x12345678', '0x12', '0x', '0x']),
      ),
    ).toEqual([
      '# Socket Gateway',
      'Function: executeRoutes(uint32[],bytes[])',
      'Route 386',
      '  Implementation: Disabled',
      `    ! ${DISABLED_SOCKET_WARNING}`,
      '  Data: 0x12345678',
      'Route 386',
      '  Implementation: Disabled',
      `    ! ${DISABLED_SOCKET_WARNING}`,
      '  Data: 0x12',
      'Route 9',
      '  Implementation: None',
      `    ! ${NO_SOCKET_CONTRACT_WARNING}`,
      '  Data: None',
      'Route 4294967295',
      '  Implementation: Unknown',
      '  Data: None',
    ]);
    expect(review('0x00000182')).toEqual([
      '# Socket Gateway',
      `Function: ${ROUTE_ID_FUNCTION}`,
      'Route 386',
      '  Implementation: Disabled',
      `    ! ${NO_SOCKET_CONTRACT_WARNING}`,
      '  Data: None',
    ]);
  });

  it('warns on a bridge step whose route has no bridgeAfterSwap', () => {
    const call = encode(
      'executeController((uint32 controllerId, bytes data) request)',
      [
        {
          controllerId: 0,
          data: encode(
            'refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
            [[420, '0x', 434, '0x', 434, '0xabcd']],
          ),
        },
      ],
    );
    const lines = review(call);
    expect(lines.slice(lines.lastIndexOf('  Route 434'))).toEqual([
      '  Route 434',
      '    Implementation: ZeroxV2SwapImpl',
      `      ! ${NO_BRIDGE_AFTER_SWAP_WARNING}`,
      '    Function: bridgeAfterSwap(uint256,bytes)',
      `    amount (uint256): ${SWAP_OUTPUT_AMOUNT}`,
      '    bridgeData (bytes): 0xabcd',
    ]);
  });

  it('says which steps at an ID that runs nothing fail the whole call', () => {
    const plan = (
      steps: [number, string, number, string, number, string],
      value?: string,
    ) =>
      review(
        encode('executeController((uint32 controllerId, bytes data) request)', [
          {
            controllerId: 0,
            data: encode(
              'refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
              [steps],
            ),
          },
        ]),
        value,
      ).slice(5);
    expect(plan([9, '0x', 10, '0x', 386, '0x'])).toEqual([
      '  Route 9',
      '    Implementation: None',
      `      ! ${NO_SOCKET_CONTRACT_WARNING}`,
      '    Data: None',
      '  Route 10',
      '    Implementation: None',
      `      ! ${NO_SWAP_OUTPUT_WARNING}`,
      '    Data: None',
      '  Route 386',
      '    Implementation: Disabled',
      `      ! ${DISABLED_SOCKET_WARNING}`,
      '    Function: bridgeAfterSwap(uint256,bytes)',
      `    amount (uint256): ${SWAP_OUTPUT_AMOUNT}`,
      '    bridgeData (bytes): 0x',
    ]);
    expect(plan([420, '0x', 386, '0x', 11, '0x'])).toEqual([
      '  Route 420',
      '    Implementation: RefuelBridgeImpl',
      '    Data: None',
      '  Route 386',
      '    Implementation: Disabled',
      `      ! ${NO_SWAP_OUTPUT_WARNING}`,
      '    Data: None',
      '  Route 11',
      '    Implementation: None',
      `      ! ${NO_SOCKET_CONTRACT_WARNING}`,
      '    Function: bridgeAfterSwap(uint256,bytes)',
      `    amount (uint256): ${SWAP_OUTPUT_AMOUNT}`,
      '    bridgeData (bytes): 0x',
    ]);
    const getter = toFunctionSelector('socketGateway()');
    for (const value of ['0', '1', undefined]) {
      expect(
        plan([420, '0x', 386, getter, 446, '0xabcd'], value).slice(3, 6),
      ).toEqual([
        '  Route 386',
        '    Implementation: Disabled',
        `      ! ${
          value === '0' ? NO_SWAP_OUTPUT_WARNING : DISABLED_SOCKET_WARNING
        }`,
      ]);
    }
  });

  it('says when a swap step hands the bridge no swap output', () => {
    const swapStep = (id: number, data: string) =>
      review(
        encode('executeController((uint32 controllerId, bytes data) request)', [
          {
            controllerId: 0,
            data: encode(
              'refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
              [[420, '0x', id, data, 446, '0xabcd']],
            ),
          },
        ]),
      ).slice(8, 11);
    const metadata = `0x${'00'.repeat(32)}`;
    const performAction = encode(
      'performAction(address fromToken, address toToken, uint256 amount, address receiverAddress, bytes32 metadata, bytes swapExtraData)',
      [USDC, RECIPIENT, 1n, RECIPIENT, metadata, '0x'],
    );
    for (const data of [performAction, '0x12345678', '0x']) {
      expect(swapStep(434, data)).toEqual([
        '  Route 434',
        '    Implementation: ZeroxV2SwapImpl',
        `      ! ${NO_SWAP_OUTPUT_WARNING}`,
      ]);
    }
    const gnosisSwap = (
      controllerId: number,
      data: string = performAction,
      value = '0',
    ) =>
      review(
        encode('executeController((uint32 controllerId, bytes data) request)', [
          {
            controllerId,
            data: encode(
              'refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
              [[3, '0x', 388, data, 390, '0xabcd']],
            ),
          },
        ]),
        value,
        100,
      ).slice(8, 11);
    expect(gnosisSwap(0)).toEqual([
      '  Route 388',
      '    Implementation: SocketSwapImpl',
      '    Function: performAction(address,address,uint256,address,bytes32,bytes)',
    ]);
    expect(gnosisSwap(1)).toEqual([
      '  Route 388',
      '    Implementation: SocketSwapImpl',
      `      ! ${NO_SWAP_OUTPUT_WARNING}`,
    ]);
    expect(gnosisSwap(0, '0x12345678')).toEqual([
      '  Route 388',
      '    Implementation: SocketSwapImpl',
      '    Data: 0x12345678',
    ]);
    expect(gnosisSwap(0, '0x12345678', '1')).toEqual([
      '  Route 388',
      '    Implementation: SocketSwapImpl',
      `      ! ${NO_SWAP_OUTPUT_WARNING}`,
    ]);
    expect(
      swapStep(
        434,
        encode(
          'performActionWithIn(address fromToken, address toToken, uint256 amount, bytes32 metadata, bytes swapExtraData)',
          [USDC, RECIPIENT, 1n, metadata, '0x'],
        ),
      ),
    ).toEqual([
      '  Route 434',
      '    Implementation: ZeroxV2SwapImpl',
      '    Function: performActionWithIn(address,address,uint256,bytes32,bytes)',
    ]);
    const lineaSwap = (data: string, swapRoute = 387) =>
      review(
        `0x00000183${encode(
          'takeFeeAndSwapAndBridge((address, address, uint256, uint32, bytes, uint32, bytes) request)',
          [[FEE_TAKER, USDC, 1n, swapRoute, data, 402, '0xabcd']],
        ).slice(2)}`,
        undefined,
        59144,
      ).slice(8, 11);
    expect(
      lineaSwap(
        encode(
          'takeFeesAndSwap((address, address, uint256, uint32, bytes) request)',
          [[FEE_TAKER, USDC, 1n, 394, '0x']],
        ),
      ),
    ).toEqual([
      '  Route 387',
      '    Implementation: FeesTakerController',
      `      ! ${SWAP_OFFSET_WARNING}`,
    ]);
    expect(
      lineaSwap(
        encode(
          'takeFeesAndMultiBridge((address, address, uint256, uint32[], bytes[]) request)',
          [[FEE_TAKER, USDC, 1n, [402], ['0xabcd']]],
        ),
      ),
    ).toEqual([
      '  Route 387',
      '    Implementation: FeesTakerController',
      `      ! ${NO_SWAP_OUTPUT_WARNING}`,
    ]);
    for (const data of [performAction, '0x12345678']) {
      expect(lineaSwap(data, 394)).toEqual([
        '  Route 394',
        '    Implementation: ZeroxV2SwapImpl',
        `      ! ${NO_SWAP_OUTPUT_WARNING}`,
      ]);
    }
  });

  it("shows the disabled contract's own getter without the failure warning only when no coin is sent", () => {
    const getter = toFunctionSelector('socketGateway()');
    const call = routes([386, 446], [getter, '0x']);
    expect(review(call, '0')).toEqual([
      '# Socket Gateway',
      'Function: executeRoutes(uint32[],bytes[])',
      'Route 386',
      '  Implementation: Disabled',
      '  Function: socketGateway()',
      'Route 446',
      '  Implementation: AcrossImplV3',
      '  Data: None',
    ]);
    for (const value of ['1', undefined]) {
      expect(review(call, value).slice(2, 6)).toEqual([
        'Route 386',
        '  Implementation: Disabled',
        `    ! ${DISABLED_SOCKET_WARNING}`,
        `  Data: ${getter}`,
      ]);
    }
  });

  it('reads the coin a message sends as the number the signature covers', () => {
    const typed = (value: unknown) => ({
      types: {
        EIP712Domain: [
          { name: 'name', type: 'string' },
          { name: 'version', type: 'string' },
          { name: 'chainId', type: 'uint256' },
          { name: 'verifyingContract', type: 'address' },
        ],
        Intent: [
          { name: 'multichain', type: 'bool' },
          { name: 'eoa', type: 'address' },
          { name: 'calls', type: 'Call[]' },
          { name: 'nonce', type: 'uint256' },
          { name: 'payer', type: 'address' },
          { name: 'paymentToken', type: 'address' },
          { name: 'paymentMaxAmount', type: 'uint256' },
          { name: 'combinedGas', type: 'uint256' },
          { name: 'encodedPreCalls', type: 'bytes[]' },
          { name: 'encodedFundTransfers', type: 'bytes[]' },
          { name: 'settler', type: 'address' },
          { name: 'expiry', type: 'uint256' },
        ],
        Call: [
          { name: 'to', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'data', type: 'bytes' },
        ],
      },
      primaryType: 'Intent',
      domain: {
        name: 'Orchestrator',
        version: '0.5.5',
        chainId: 8453,
        verifyingContract: '0x36a7cd5b1f475122a2b52580fc8e170a2cd312ef',
      },
      message: {
        multichain: false,
        eoa: RECIPIENT,
        calls: [
          {
            to: GATEWAY,
            value,
            data: encode('executeRoute(uint32 routeId, bytes routeData)', [
              387,
              toFunctionSelector('socketGateway()'),
            ]),
          },
        ],
        nonce: '0',
        payer: ZERO,
        paymentToken: ZERO,
        paymentMaxAmount: '0',
        combinedGas: '0',
        encodedPreCalls: [],
        encodedFundTransfers: [],
        settler: ZERO,
        expiry: '0',
      },
    });
    const digestOf = (value: unknown) => {
      const payload = classifyEthPayload(
        Buffer.from(JSON.stringify(typed(value))).toString('hex'),
        2,
      );
      expect(payload.kind).toBe('eip712-json');
      return Buffer.from(signingDigest(payload)).toString('hex');
    };
    const routeOf = (value: unknown) => {
      const described = describeMessage(typed(value), RECIPIENT);
      if (described instanceof Promise) throw new Error('waited for a slice');
      const lines = outline(
        displayMessage(described.descriptor!, described).nodes,
      );
      const at = lines.indexOf('  Route 387');
      return lines.slice(at, at + 3);
    };
    for (const value of ['', ' 0', false, []]) {
      expect(digestOf(value)).toBe(digestOf('0'));
      expect(routeOf(value)).toEqual([
        '  Route 387',
        '    Implementation: Disabled',
        '    Function: socketGateway()',
      ]);
    }
    for (const value of [' 1', '+1', true, [1]]) {
      expect(digestOf(value)).toBe(digestOf('1'));
      expect(routeOf(value)).toEqual([
        '  Route 387',
        '    Implementation: Disabled',
        `      ! ${DISABLED_SOCKET_WARNING}`,
      ]);
    }
  });

  it("reads a descriptor call's coin on Gnosis as the number the signature covers", () => {
    const callsField: Eip7730Field = {
      path: 'calls.[].data',
      label: 'Calls',
      format: 'calldata',
      params: { calleePath: 'calls.[].to', amountPath: 'calls.[].value' },
    };
    const data = encode(
      'executeController((uint32 controllerId, bytes data) request)',
      [
        {
          controllerId: 0,
          data: encode(
            'refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
            [[3, '0x', 388, '0x12345678', 390, '0xabcd']],
          ),
        },
      ],
    );
    const swapStep = (value: unknown) => {
      const lines = outline(
        displayDescriptor(
          descriptorFor(
            { fields: [callsField] },
            { calls: [{ to: GATEWAY, data, value }] },
          ),
          { chainId: 100, contract: SOME_CONTRACT, depth: 0 },
        ).nodes,
      );
      const at = lines.findIndex(line => line.trim() === 'Route 388');
      return lines.slice(at, at + 3).map(line => line.trim());
    };
    for (const value of ['', ' 0', false, []]) {
      expect(swapStep(value)).toEqual([
        'Route 388',
        'Implementation: SocketSwapImpl',
        'Data: 0x12345678',
      ]);
    }
    for (const value of [' 1', '+1', '0b1', true, [1], ['0x1']]) {
      expect(swapStep(value)).toEqual([
        'Route 388',
        'Implementation: SocketSwapImpl',
        `! ${NO_SWAP_OUTPUT_WARNING}`,
      ]);
    }
  });

  it('shows a controller the gateway runs as a route with its fee and routes', () => {
    const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
    const place = { chainId: 59144, contract: GATEWAY, depth: 0 };
    const data = `0x00000183${encode(
      'takeFeesAndBridge((address, address, uint256, uint32, bytes) request)',
      [[FEE_TAKER, NATIVE, 5n, 402, ACROSS]],
    ).slice(2)}`;
    expect(
      outline(
        displayCallSection(now(describeCall({ ...place, data })), place),
      ).slice(0, 9),
    ).toEqual([
      '# Socket Gateway',
      `Function: ${ROUTE_ID_FUNCTION}`,
      'Route 387',
      '  Implementation: FeesTakerController',
      '  Function: takeFeesAndBridge((address,address,uint256,uint32,bytes))',
      `  Fee recipient: ${FEE_TAKER}`,
      '  Fee: 5 wei',
      '  Route 402',
      '    Implementation: AcrossImplV3',
    ]);
  });

  it('warns at a controller nested too deep to follow', () => {
    const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
    const wrap = (data: string, fee: bigint) =>
      encode(
        'takeFeesAndBridge((address, address, uint256, uint32, bytes) request)',
        [[FEE_TAKER, NATIVE, fee, 387, data]],
      );
    const innermost = encode(
      'takeFeesAndBridge((address, address, uint256, uint32, bytes) request)',
      [[FEE_TAKER, NATIVE, 9n, 0, '0x']],
    );
    const lines = review(
      `0x00000183${wrap(wrap(wrap(innermost, 7n), 6n), 5n).slice(2)}`,
      undefined,
      59144,
    );
    const last = lines.lastIndexOf('      Route 387');
    expect(lines.slice(last, last + 4)).toEqual([
      '      Route 387',
      '        Implementation: FeesTakerController',
      `          ! ${NESTED_ROUTES_WARNING}`,
      '        Function: takeFeesAndBridge((address,address,uint256,uint32,bytes))',
    ]);
    expect(
      lines.filter(line => line.includes(NESTED_ROUTES_WARNING)),
    ).toHaveLength(1);
  });

  it('warns when route IDs and data items do not pair up', () => {
    expect(review(routes([446, 434], ['0x']))).toEqual([
      '# Socket Gateway',
      'Function: executeRoutes(uint32[],bytes[])',
      `! ${UNPAIRED_ROUTES_WARNING}`,
      'Route 446',
      '  Implementation: AcrossImplV3',
      '  Data: None',
    ]);
    const multiBridge = encode(
      'executeController((uint32 controllerId, bytes data) request)',
      [
        {
          controllerId: 1,
          data: encode(
            'takeFeesAndMultiBridge((address, address, uint256, uint32[], bytes[]) request)',
            [[FEE_TAKER, USDC, 1n, [446, 434], []]],
          ),
        },
      ],
    );
    expect(review(multiBridge)).toEqual([
      '# Socket Gateway',
      'Function: executeController((uint32,bytes))',
      'Controller 1',
      '  Implementation: FeesTakerController',
      '  Function: takeFeesAndMultiBridge((address,address,uint256,uint32[],bytes[]))',
      `  Fee recipient: ${FEE_TAKER}`,
      `  Fee token: ${USDC} [USDC]`,
      '  Fee: 0.000001 USDC',
      `  ! ${UNPAIRED_ROUTES_WARNING}`,
    ]);
  });

  it('offers to add a fee token no source knows, and marks a custom one', () => {
    const feeToken = nodesOf(feeCall(UNKNOWN, 5n))
      .flatMap(node => (node.kind === 'item' ? node.nodes : [node]))
      .find(node => node.kind === 'address' && node.label === 'Fee token');
    expect(feeToken).toMatchObject({
      value: UNKNOWN,
      addToken: { chainId: 1, address: UNKNOWN },
    });
    expect(review(feeCall(UNKNOWN, 5n)).slice(6, 8)).toEqual([
      `  Fee token: ${UNKNOWN}`,
      '  Fee (raw units): 5',
    ]);
    setCustomTokens([
      {
        chainId: 1,
        address: UNKNOWN.toLowerCase(),
        symbol: 'OTH',
        decimals: 2,
      },
    ]);
    expect(review(feeCall(UNKNOWN, 5n)).slice(6, 9)).toEqual([
      `  Fee token: ${UNKNOWN} [OTH]`,
      `    (${CUSTOM_TOKEN_CAPTION})`,
      '  Fee: 0.05 OTH',
    ]);
  });

  it('warns that swapAndMultiBridge never completes', () => {
    const call = encode(
      'swapAndMultiBridge((uint32 swapRouteId, bytes swapImplData, uint32[] bridgeRouteIds, bytes[] bridgeImplDataItems, uint256[] bridgeRatios, bytes[] eventDataItems) request)',
      [[434, '0x', [446], ['0xabcd'], [10n ** 20n], ['0x']]],
    );
    expect(review(call).slice(0, 3)).toEqual([
      '# Socket Gateway',
      'Function: swapAndMultiBridge((uint32,bytes,uint32[],bytes[],uint256[],bytes[]))',
      `  ! ${FAILING_FUNCTION_WARNING}`,
    ]);
  });

  it('shows what does not decode as written', () => {
    const { input } = socketCalls['eth-issue-example'];
    expect(
      now(
        describeCall({
          chainId: 1,
          contract: GATEWAY,
          depth: 0,
          data: input.slice(0, 200),
        }),
      ),
    ).toMatchObject({ view: 'raw', misencoded: 'layout' });
    const swap = encode(
      'performActionWithIn(address fromToken, address toToken, uint256 amount, bytes32 metadata, bytes swapExtraData)',
      [
        '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
        '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
        1n,
        `0x${'00'.repeat(32)}`,
        '0x',
      ],
    );
    const dirty = `${swap.slice(0, 10)}01${swap.slice(12)}`;
    expect(
      review(
        encode('executeRoute(uint32 routeId, bytes routeData)', [434, dirty]),
      ),
    ).toEqual([
      '# Socket Gateway',
      'Function: executeRoute(uint32,bytes)',
      'Route 434',
      '  Implementation: ZeroxV2SwapImpl',
      `  Data: ${dirty}`,
      `    ! ${MISENCODED_CALL_WARNING.value}`,
    ]);
    const unknownController = encode(
      'executeController((uint32 controllerId, bytes data) request)',
      [{ controllerId: 7, data: '0x1234' }],
    );
    expect(review(unknownController)).toEqual([
      '# Socket Gateway',
      'Function: executeController((uint32,bytes))',
      'Controller 7',
      '  Implementation: Unknown',
      '  Data: 0x1234',
    ]);
  });
});

describe('displayMessage', () => {
  const ORDER_TYPES = {
    Order: [
      { name: 'maker', type: 'address' },
      { name: 'takers', type: 'address[]' },
      { name: 'note', type: 'string' },
      { name: 'amount', type: 'uint256' },
    ],
  };
  const message = {
    maker: MISCASED,
    takers: [RECIPIENT, MISCASED],
    note: MISCASED,
    amount: '7',
  };
  const descriptor = (fields: Eip7730Field[]): MatchedDescriptor => ({
    format: { intent: 'Fill', fields },
    ...buildEip712Resolvers({
      primaryType: 'Order',
      types: ORDER_TYPES,
      message,
    }),
  });
  const domain = { chainId: 1, verifyingContract: UNKNOWN };

  it('warns under a field holding an address the request wrote with a wrong checksum', () => {
    const display = displayMessage(
      descriptor([
        { path: 'maker', label: 'Maker', format: 'addressName' },
        { path: 'takers.[]', label: 'Taker', format: 'raw' },
        { path: 'note', label: 'Note', format: 'raw' },
        { path: 'maker', value: MISCASED, label: 'Fixed', format: 'raw' },
      ]),
      domain,
    );
    // The maker and the second taker; never the string or the descriptor's constant.
    expect(outline(display.nodes)).toEqual([
      `# ${MESSAGE_SECTION}`,
      `Maker: ${RECIPIENT}`,
      `  ! ${MISCASED_ADDRESS_WARNING}`,
      'Item 1 of 2',
      `  Taker: ${RECIPIENT}`,
      'Item 2 of 2',
      `  Taker: ${RECIPIENT}`,
      `    ! ${MISCASED_ADDRESS_WARNING}`,
      `Note: ${MISCASED}`,
      `Fixed: ${MISCASED}`,
    ]);
  });

  it('heads the fields with Message only when one shows', () => {
    const hidden: Eip7730Field = {
      path: 'amount',
      label: 'Amount',
      format: 'raw',
      visible: { ifNotIn: ['7'] },
    };
    expect(displayMessage(descriptor([hidden]), domain).nodes).toEqual([]);
  });

  it('heads no Message section over an empty array', () => {
    const empty: MatchedDescriptor = {
      format: {
        intent: 'Fill',
        fields: [{ path: 'takers.[]', label: 'Taker', format: 'raw' }],
      },
      ...buildEip712Resolvers({
        primaryType: 'Order',
        types: ORDER_TYPES,
        message: { ...message, takers: [] },
      }),
    };
    expect(displayMessage(empty, domain).nodes).toEqual([]);
  });

  it('warns above the Message section for an entry the app cannot fully show', () => {
    const marked = (fields: Eip7730Field[]): MatchedDescriptor => ({
      ...descriptor(fields),
      format: { intent: 'Fill', fields, unsupported: true },
    });
    expect(
      outline(
        displayMessage(
          marked([{ path: 'amount', label: 'Amount', format: 'raw' }]),
          domain,
        ).nodes,
      ),
    ).toEqual([
      `! ${UNSUPPORTED_DESCRIPTOR_WARNING}`,
      `# ${MESSAGE_SECTION}`,
      'Amount: 7',
    ]);
    expect(outline(displayMessage(marked([]), domain).nodes)).toEqual([
      `! ${UNSUPPORTED_DESCRIPTOR_WARNING}`,
    ]);
  });

  it('does not repeat the verifying contract as an unknown token contract', () => {
    const amount: Eip7730Field = {
      path: 'amount',
      label: 'Amount',
      format: 'tokenAmount',
      params: { token: UNKNOWN },
    };
    expect(outline(displayMessage(descriptor([amount]), domain).nodes)).toEqual(
      [`# ${MESSAGE_SECTION}`, 'Amount: 7', `  ! ${UNKNOWN_TOKEN_WARNING}`],
    );
  });
});

describe('describeInnerCalls', () => {
  // Uniswap V3 positions: its bundled entry describes every element of multicall(bytes[]).
  const POSITIONS = '0xC36442b4a4522E871399CD717aBDD847Ab11FE88';
  const multicall = (calls: string[]) =>
    encode('multicall(bytes[] data)', [calls]);
  // Each level holds `count` copies of the one below; at depth 4 a call is past MAX_CALL_DEPTH.
  const levels = (count: number, depth = 4) => {
    const all = [multicall([])];
    for (let level = 0; level < depth; level++) {
      all.push(multicall(Array(count).fill(all[level])));
    }
    return all;
  };
  // A call left as written, by depth or by the limit, draws only its selector.
  const callsDrawn = (lines: string[]) =>
    lines.filter(
      line => /^\s+= /.test(line) || line.endsWith('Contract call: 0xac9650d8'),
    ).length;
  const plainCalls = (count: number) =>
    Array.from({ length: count }, (): Sub => [0, RECIPIENT, 1n, '0x']);
  const LIMIT_WARNING = `! ${TOO_MANY_CALLS_WARNING}`;

  afterEach(() => jest.restoreAllMocks());

  it('counts the calls of every level together, describes the first ones up to the limit and shows the rest as written', () => {
    const [, call, , data] = levels(8, 3);
    const nodes = callSection(POSITIONS, data);
    const asWritten = jest.spyOn(callDescription, 'callAsWritten');
    const shownLines = outline(nodes);
    expect(callsDrawn(shownLines)).toBe(7 * (1 + 8 + 64) + 1 + 8);
    expect(callsDrawn(shownLines) - asWritten.mock.calls.length).toBe(
      MAX_DESCRIBED_CALLS,
    );
    expect(shownLines[0]).toBe(LIMIT_WARNING);
    expect(
      shownLines.filter(line => line.includes(TOO_MANY_CALLS_WARNING)),
    ).toHaveLength(1);
    expect(shownLines.slice(-4)).toEqual([
      '  Call 8 of 8',
      `    Contract: ${POSITIONS}`,
      '    Contract call: 0xac9650d8',
      `    Data: ${call}`,
    ]);
  });

  it('counts the calls past three levels toward the limit too', () => {
    const deepest = multicall(
      Array(MAX_DESCRIBED_CALLS + 1).fill(multicall([])),
    );
    const data = multicall([multicall([multicall([deepest])])]);
    const nodes = callSection(POSITIONS, data);
    const asWritten = jest.spyOn(callDescription, 'callAsWritten');
    const shownLines = outline(nodes);
    expect(callsDrawn(shownLines)).toBe(3 + MAX_DESCRIBED_CALLS + 1);
    expect(callsDrawn(shownLines) - asWritten.mock.calls.length).toBe(
      MAX_DESCRIBED_CALLS,
    );
    expect(shownLines[0]).toBe(LIMIT_WARNING);
    expect(
      shownLines.filter(line => line.includes(TOO_MANY_CALLS_WARNING)),
    ).toHaveLength(1);
  });

  it('describes every call of a request under the limit, with no warning', () => {
    const nodes = callSection(POSITIONS, levels(4)[4]);
    const asWritten = jest.spyOn(callDescription, 'callAsWritten');
    const shownLines = outline(nodes);
    expect(callsDrawn(shownLines)).toBe(4 + 4 ** 2 + 4 ** 3 + 4 ** 4);
    expect(asWritten).not.toHaveBeenCalled();
    expect(shownLines.some(line => line.includes(TOO_MANY_CALLS_WARNING))).toBe(
      false,
    );
  });

  it('describes a call the request repeats once', () => {
    const nodes = callSection(POSITIONS, levels(4)[4]);
    const described = jest.spyOn(callDescription, 'describeCall');
    outline(nodes);
    // Each level repeats one call.
    expect(described).toHaveBeenCalledTimes(4);
  });

  it('describes no call again for a walk given the descriptions of an earlier one', () => {
    const descriptions: CallDescriptions = new Map();
    const first = describeInnerCalls(
      callSection(POSITIONS, levels(4)[4]),
      descriptions,
    );
    const again = callSection(POSITIONS, levels(4)[4]);
    const described = jest.spyOn(callDescription, 'describeCall');
    expect(describeInnerCalls(again, descriptions)).toEqual(first);
    expect(described).not.toHaveBeenCalled();
  });

  it('describes every call of the largest real batch found, a Yearn Safe transaction of 302', () => {
    const { to, input } = JSON.parse(
      readFileSync(
        join(__dirname, 'fixtures', 'safe', 'yearn-302-calls.json'),
        'utf8',
      ),
    );
    const layout = jest.spyOn(abiLayout, 'decodeArgs');
    const nodes = callSection(to, input);
    const asWritten = jest.spyOn(callDescription, 'callAsWritten');
    const shownLines = outline(nodes);
    expect(asWritten).not.toHaveBeenCalled();
    expect(
      shownLines.some(
        line =>
          line.includes(TOO_MANY_CALLS_WARNING) ||
          line.includes(MISENCODED_CALL_WARNING.layout) ||
          line.includes(MISENCODED_CALL_WARNING.value),
      ),
    ).toBe(false);
    expect(shownLines).toContain('  Call 302 of 302');
    expect(layout).toHaveBeenCalled();
    expect(layout.mock.results.filter(({ value }) => value.misencoded)).toEqual(
      [],
    );
  });

  it('describes every call of a batch at the limit, with no warning', () => {
    const count = MAX_DESCRIBED_CALLS;
    const nodes = callSection(
      MULTI_SEND_1_4_1,
      batch(Array.from({ length: count }, (): Sub => [0, USDT, 0n, transfer])),
    );
    const asWritten = jest.spyOn(callDescription, 'callAsWritten');
    const shownLines = outline(nodes);
    expect(asWritten).not.toHaveBeenCalled();
    expect(shownLines.some(line => line.includes(TOO_MANY_CALLS_WARNING))).toBe(
      false,
    );
    const last = shownLines.indexOf(`Call ${count} of ${count}`);
    expect(shownLines.slice(last + 3)).toEqual([
      '  token USDT',
      `  Token contract: ${USDT}`,
      '  = Send',
      '  Amount: 1.5 USDT',
      `  To: ${RECIPIENT}`,
    ]);
  });

  it('shows a call of a batch past the limit as written, after the ones it describes', () => {
    const count = MAX_DESCRIBED_CALLS + 1;
    const shownLines = outline(
      callSection(
        MULTI_SEND_1_4_1,
        batch(
          Array.from({ length: count }, (): Sub => [0, USDT, 0n, transfer]),
        ),
      ),
    );
    expect(shownLines[0]).toBe(LIMIT_WARNING);
    const last = shownLines.indexOf(`Call ${count} of ${count}`);
    expect(shownLines.slice(last - 3)).toEqual([
      '  = Send',
      '  Amount: 1.5 USDT',
      `  To: ${RECIPIENT}`,
      `Call ${count} of ${count}`,
      '  Operation: Call',
      '  Value: 0',
      `  Contract: ${USDT}`,
      '  Contract call: 0xa9059cbb',
      `  Data: ${transfer}`,
    ]);
  });

  it('decodes no batch of a delegate call past the limit, and keeps the warning on its Operation row', () => {
    const inner = batch(plainCalls(1));
    const count = MAX_DESCRIBED_CALLS + 2;
    const data = batch([
      ...plainCalls(MAX_DESCRIBED_CALLS),
      [1, MULTI_SEND_1_4_1, 0n, inner],
      [1, SOME_CONTRACT, 0n, '0xdeadbeef'],
    ]);
    // Started before the rows are built, so building them counts too.
    const decode = jest.spyOn(txParser, 'decodeCalldata');
    const shownLines = outline(callSection(MULTI_SEND_1_4_1, data));
    expect(decode.mock.calls.map(([called]) => called)).toEqual([data]);
    expect(
      shownLines.slice(shownLines.indexOf(`Call ${count - 1} of ${count}`)),
    ).toEqual([
      `Call ${count - 1} of ${count}`,
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
      `  Contract: ${MULTI_SEND_1_4_1}`,
      '  Contract call: 0x8d80ff0a',
      `  Data: ${inner}`,
      `Call ${count} of ${count}`,
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
      `  Contract: ${SOME_CONTRACT}`,
      '  Contract call: 0xdeadbeef',
      '  Data: 0xdeadbeef',
    ]);
  });

  it("decodes no batch of a Safe's delegate call past the limit, and keeps the warning on its Operation row", () => {
    const inner = batch(plainCalls(1));
    const safeCall = exec(MULTI_SEND_1_4_1, 0n, inner, 1);
    const data = batch([
      ...plainCalls(MAX_DESCRIBED_CALLS - 1),
      [0, SAFE, 0n, safeCall],
    ]);
    const decode = jest.spyOn(txParser, 'decodeCalldata');
    const shownLines = outline(callSection(MULTI_SEND_1_4_1, data));
    expect(decode.mock.calls.map(([called]) => called)).toEqual([
      data,
      safeCall,
    ]);
    const safe = shownLines.indexOf('  # Safe Transaction');
    expect(shownLines.slice(safe, safe + 8)).toEqual([
      '  # Safe Transaction',
      `  To: ${MULTI_SEND_1_4_1}`,
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
      '  -',
      '    Contract call: 0x8d80ff0a',
      `    Data: ${inner}`,
      '  Safe tx gas: 0',
    ]);
  });

  it('lifts the warning off a delegate call it describes into a known MultiSend whose batch it decodes, and off no other', () => {
    const inner = batch(plainCalls(1));
    const safeCall = (to: string, data: string) => exec(to, 0n, data, 1);
    expect(
      outline(
        callSection(
          MULTI_SEND_1_4_1,
          batch([
            [1, MULTI_SEND_1_4_1, 0n, inner],
            [1, SOME_CONTRACT, 0n, '0xdeadbeef'],
            [0, SAFE, 0n, safeCall(MULTI_SEND_1_4_1, inner)],
            [0, SAFE, 0n, safeCall(SOME_CONTRACT, '0xdeadbeef')],
          ]),
        ),
      ).filter(line => /Operation: Delegate call|!/.test(line)),
    ).toEqual([
      '  Operation: Delegate call',
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
      '  Operation: Delegate call',
      '  Operation: Delegate call',
      `    ! ${DELEGATE_CALL_WARNING}`,
    ]);
  });

  it("builds a delegate call's Operation row with its warning, and shows nothing of what lifts it", () => {
    const nodes = callSection(
      MULTI_SEND_1_4_1,
      batch([[1, MULTI_SEND_1_4_1, 0n, batch(plainCalls(1))]]),
    );
    const operation = (list: DisplayNode[]) =>
      list.flatMap(node => (node.kind === 'item' ? node.nodes : []))[0];
    expect(operation(nodes)).toMatchObject({
      label: 'Operation',
      warnings: [DELEGATE_CALL_WARNING],
    });
    expect(operation(shown(nodes))).toStrictEqual({
      kind: 'text',
      label: 'Operation',
      value: 'Delegate call',
      warnings: [],
    });
  });

  it('keeps the warning of an Operation row whose next call is not its own', () => {
    const inner = batch(plainCalls(1));
    const row: DisplayNode = {
      kind: 'text',
      label: 'Operation',
      value: 'Delegate call',
      warnings: [DELEGATE_CALL_WARNING],
      delegateCall: { target: MULTI_SEND_1_4_1, depth: 1, data: inner },
    };
    const callTo = (contract: string): DisplayNode => ({
      kind: 'call',
      request: { chainId: 1, contract, data: inner, depth: 1 },
    });
    expect(outline([row, callTo(SOME_CONTRACT)]).slice(0, 2)).toEqual([
      'Operation: Delegate call',
      `  ! ${DELEGATE_CALL_WARNING}`,
    ]);
    expect(outline([row, callTo(MULTI_SEND_1_4_1)]).slice(0, 2)).toEqual([
      'Operation: Delegate call',
      `Contract: ${MULTI_SEND_1_4_1}`,
    ]);
  });

  it('puts the warning above an entry it walks', () => {
    const calls = Array.from(
      { length: MAX_DESCRIBED_CALLS + 1 },
      (): DisplayNode => ({
        kind: 'call',
        request: { chainId: 1, contract: USDT, data: transfer, depth: 1 },
      }),
    );
    const lines = outline([
      {
        kind: 'entry',
        display: {
          heading: 'Batch',
          interpolated: false,
          source: true,
          review: NOT_REVIEWED_TEXT,
          nodes: calls,
        },
      },
    ]);
    expect(lines.slice(0, 2)).toEqual([LIMIT_WARNING, '= Batch']);
  });

  it('passes on an error from describing a call', () => {
    const nodes = callSection(POSITIONS, levels(1)[4]);
    jest.spyOn(callDescription, 'describeCall').mockImplementation(() => {
      throw new Error('broken');
    });
    expect(() => describeInnerCalls(nodes)).toThrow('broken');
  });

  describe('with saved slices still to read', () => {
    const bundled = eip7730Lookup.lookupCalldata;
    // Alternating slices make a walk wait on two reads; one call past the limit makes it cut.
    const calls = Array.from(
      { length: MAX_DESCRIBED_CALLS + 1 },
      (_, i): Sub => [0, i % 2 ? USDC : USDT, 0n, transfer],
    );
    const reads: string[] = [];
    const readSlices = (cached: string[]) => {
      const read = new Set(cached.map(address => address.toLowerCase()));
      reads.length = 0;
      jest
        .spyOn(eip7730Lookup, 'lookupCalldata')
        .mockImplementation((chainId, contract, selector) => {
          const format = bundled(chainId, contract, selector);
          const slice = contract.toLowerCase();
          if (read.has(slice)) return format;
          reads.push(`start ${slice}`);
          return Promise.resolve().then(() => {
            read.add(slice);
            reads.push(`end ${slice}`);
            return format;
          });
        });
    };

    it('describes the same calls whichever slices are read already', async () => {
      const nodes = callSection(MULTI_SEND_1_4_1, batch(calls));
      const expected = outline(nodes);
      expect(expected[0]).toBe(LIMIT_WARNING);
      for (const cached of [[USDT], [USDC], []]) {
        readSlices(cached);
        const pending = describeInnerCalls(nodes);
        expect(pending).toBeInstanceOf(Promise);
        expect(outlineAt(await pending, '')).toEqual(expected);
        jest.restoreAllMocks();
      }
    });

    it('describes each call once, however many slices it waits for', async () => {
      const distinct = calls.map(
        ([operation, to, value], i): Sub => [
          operation,
          to,
          value,
          encode('transfer(address to, uint256 amount)', [
            RECIPIENT,
            BigInt(i + 1),
          ]),
        ],
      );
      const nodes = callSection(MULTI_SEND_1_4_1, batch(distinct));
      readSlices([]);
      const described = jest.spyOn(callDescription, 'describeCall');
      await describeInnerCalls(nodes);
      expect(described).toHaveBeenCalledTimes(MAX_DESCRIBED_CALLS);
    });

    it('describes no call past the limit while it waits for a slice', async () => {
      // The first call's own calls fill the limit, so none of its siblings may be described.
      const children = Array.from({ length: MAX_DESCRIBED_CALLS - 1 }, (_, i) =>
        encode('transfer(address to, uint256 amount)', [
          RECIPIENT,
          BigInt(i + 1),
        ]),
      );
      const nodes = callSection(
        MULTI_SEND_1_4_1,
        batch([
          [0, POSITIONS, 0n, encode('multicall(bytes[] data)', [children])],
          ...Array.from(
            { length: MAX_DESCRIBED_CALLS - 1 },
            (_, i): Sub => [0, RECIPIENT, BigInt(i + 1), '0x'],
          ),
        ]),
      );
      const expected = outline(nodes);
      expect(expected[0]).toBe(LIMIT_WARNING);
      // Only the first call's slice is looked up, and it is not read yet.
      readSlices([]);
      const described = jest.spyOn(callDescription, 'describeCall');
      expect(outlineAt(await describeInnerCalls(nodes), '')).toEqual(expected);
      expect(described).toHaveBeenCalledTimes(MAX_DESCRIBED_CALLS);
    });

    it('decodes as much while it waits for a slice as with the slice read', async () => {
      const inner = batch(plainCalls(1));
      const nodes = callSection(
        MULTI_SEND_1_4_1,
        batch([
          [1, MULTI_SEND_1_4_1, 0n, inner],
          [0, USDT, 0n, transfer],
        ]),
      );
      const decode = jest.spyOn(txParser, 'decodeCalldata');
      const expected = outline(nodes);
      // The delegate call's batch once for the call and once for its Operation row.
      const decoded = [inner, inner, transfer];
      expect(decode.mock.calls.map(([called]) => called)).toEqual(decoded);
      decode.mockClear();
      readSlices([MULTI_SEND_1_4_1]);
      expect(outlineAt(await describeInnerCalls(nodes), '')).toEqual(expected);
      expect(decode.mock.calls.map(([called]) => called)).toEqual(decoded);
    });

    it('reads every slice a walk reaches at once', async () => {
      const nodes = callSection(
        MULTI_SEND_1_4_1,
        batch([
          [0, USDT, 0n, transfer],
          [0, USDC, 0n, transfer],
        ]),
      );
      readSlices([]);
      await describeInnerCalls(nodes);
      const [usdt, usdc] = [USDT.toLowerCase(), USDC.toLowerCase()];
      expect(reads).toEqual([
        `start ${usdt}`,
        `start ${usdc}`,
        `end ${usdt}`,
        `end ${usdc}`,
      ]);
    });

    it('reads no slice of a call past the limit', async () => {
      const nodes = callSection(
        MULTI_SEND_1_4_1,
        batch([
          ...plainCalls(MAX_DESCRIBED_CALLS - 1),
          [0, USDT, 0n, transfer],
          [0, USDC, 0n, transfer],
        ]),
      );
      readSlices([]);
      await describeInnerCalls(nodes);
      const usdt = USDT.toLowerCase();
      expect(reads).toEqual([`start ${usdt}`, `end ${usdt}`]);
    });
  });

  describe('with array offsets that share one element', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    // Every offset points at one element, so a decoder that follows each one decodes it again.
    const aliased = (count: number, inner: string, selector = '0xac9650d8') => {
      const body = inner.slice(2);
      const padded = body.padEnd(Math.ceil(body.length / 64) * 64, '0');
      return `${selector}${word(0x20)}${word(count)}${word(32 * count).repeat(
        count,
      )}${word(body.length / 2)}${padded}`;
    };
    const MISENCODED = `! ${MISENCODED_CALL_WARNING.layout}`;
    const approve = encode('approve(address spender, uint256 amount)', [
      '0x000000000000000000000000000000000000beef',
      2n ** 256n - 1n,
    ]);

    it('shows the call as written, with the warning, and describes none of its calls', () => {
      const data = aliased(3, transfer);
      const nodes = callSection(
        MULTI_SEND_1_4_1,
        batch([[0, POSITIONS, 0n, data]]),
      );
      const described = jest.spyOn(callDescription, 'describeCall');
      expect(outline(nodes)).toEqual([
        '# Safe MultiSend',
        'Call 1 of 1',
        '  Operation: Call',
        '  Value: 0',
        `  ${MISENCODED}`,
        `  Contract: ${POSITIONS}`,
        '  Contract call: 0xac9650d8',
        `  Data: ${data}`,
      ]);
      expect(described).toHaveBeenCalledTimes(1);
    });

    it('describes the call after a nested prefix of shared offsets, an unlimited USDT approve', () => {
      let prefix = multicall([]);
      for (let level = 0; level < 4; level++) prefix = aliased(8, prefix);
      const shownLines = outline(
        callSection(
          MULTI_SEND_1_4_1,
          batch([
            [0, POSITIONS, 0n, prefix],
            [0, USDT, 0n, approve],
          ]),
        ),
      );
      expect(shownLines.slice(0, 8)).toEqual([
        '# Safe MultiSend',
        'Call 1 of 2',
        '  Operation: Call',
        '  Value: 0',
        `  ${MISENCODED}`,
        `  Contract: ${POSITIONS}`,
        '  Contract call: 0xac9650d8',
        `  Data: ${prefix}`,
      ]);
      expect(shownLines.slice(8)).toContain(
        `    ! ${UNLIMITED_APPROVAL_WARNING}`,
      );
      expect(shownLines.slice(8)).not.toContain('  Contract call: 0x095ea7b3');
      expect(
        shownLines.some(line => line.includes(TOO_MANY_CALLS_WARNING)),
      ).toBe(false);
      expect(
        shownLines.filter(line =>
          line.includes(MISENCODED_CALL_WARNING.layout),
        ),
      ).toHaveLength(1);
    });

    it('keeps the warning of a delegate call into a known MultiSend whose batch is not laid out as an encoder writes it', () => {
      const inHead = `0x8d80ff0a${word(0)}${word(0)}`;
      expect(
        outline(
          callSection(
            MULTI_SEND_1_4_1,
            batch([[1, MULTI_SEND_1_4_1, 0n, inHead]]),
          ),
        ),
      ).toEqual([
        '# Safe MultiSend',
        'Call 1 of 1',
        '  Operation: Delegate call',
        `    ! ${DELEGATE_CALL_WARNING}`,
        `  ${MISENCODED}`,
        `  Contract: ${MULTI_SEND_1_4_1}`,
        '  Contract call: 0x8d80ff0a',
        `  Data: ${inHead}`,
      ]);
    });

    it("warns in the block of a Safe's call, which names its callee once", () => {
      const data = aliased(2, transfer);
      const shownLines = outline(
        callSection(SAFE, exec(POSITIONS, 0n, data, 0)),
      );
      const block = shownLines.indexOf('-');
      expect(shownLines.slice(block, block + 4)).toEqual([
        '-',
        `  ${MISENCODED}`,
        '  Contract call: 0xac9650d8',
        `  Data: ${data}`,
      ]);
    });

    describe('timed', () => {
      // About 60 KB: a call of 375 transfers, each of its offsets as an encoder writes it.
      const element = multicall(Array(375).fill(transfer));
      // Its bundled entry describes buy(bytes[]), which selectors.json does not know.
      const NFT_LOANS = '0xf46a58cada29ff34cf62f72357d2b37815506feb';

      beforeAll(() => jest.useRealTimers());
      afterAll(() => jest.useFakeTimers());

      it.each([
        ['its entry and selectors.json', POSITIONS, '0xac9650d8'],
        ['selectors.json alone', UNKNOWN, '0xac9650d8'],
        ['its entry alone', NFT_LOANS, '0x903da4ed'],
      ])(
        'shows 1,000 offsets at one 60 KB element as written within a second, read by %s',
        (_, contract, selector) => {
          expect((element.length - 2) / 2).toBeGreaterThan(60_000);
          const data = aliased(1000, element, selector);
          const started = Date.now();
          const place = { chainId: 1, contract, depth: 0 };
          const description = now(describeCall({ ...place, data }));
          const own = outline(displayCallSection(description, place));
          const inner = outline(
            callSection(MULTI_SEND_1_4_1, batch([[0, contract, 0n, data]])),
          );
          expect(Date.now() - started).toBeLessThan(1000);
          expect(description).toMatchObject({
            view: 'raw',
            misencoded: 'layout',
          });
          expect(own).toEqual([]);
          expect(inner.slice(4, 8)).toEqual([
            `  ${MISENCODED}`,
            `  Contract: ${checksumEthAddress(contract)}`,
            `  Contract call: ${selector}`,
            `  Data: ${data}`,
          ]);
        },
      );
    });
  });

  describe('with values that start after a gap', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    const bytesValue = (data: string) =>
      `${word((data.length - 2) / 2)}${data
        .slice(2)
        .padEnd(Math.ceil((data.length - 2) / 64) * 64, '0')}`;

    it('describes every element of a multicall whose second element starts a word late', () => {
      const first = encode('burn(uint256 tokenId)', [7n]);
      const second = encode('burn(uint256 tokenId)', [8n]);
      // The first element takes a length word and two content words.
      const late = `0xac9650d8${word(32)}${word(2)}${word(64)}${word(
        64 + 3 * 32 + 32,
      )}${bytesValue(first)}${word(0)}${bytesValue(second)}`;
      const shownLines = outline(callSection(POSITIONS, late));
      expect(shownLines).toEqual(
        outline(callSection(POSITIONS, multicall([first, second]))),
      );
      expect(shownLines).toContain('Call 2 of 2');
      expect(
        shownLines.some(line => line.includes(MISENCODED_CALL_WARNING.layout)),
      ).toBe(false);
    });

    it('shows the Safe Transaction section of a Safe transaction with a zero word before its signatures', () => {
      const plain = exec(USDT, 0n, '0x', 0);
      const words = plain.slice(10).match(/.{64}/g)!;
      const gapped = `${plain.slice(0, 10)}${[
        ...words.slice(0, 9),
        word(12 * 32),
        words[10],
        word(0),
        ...words.slice(11),
      ].join('')}`;
      const shownLines = outline(callSection(SAFE, gapped));
      expect(shownLines).toEqual(outline(callSection(SAFE, plain)));
      expect(shownLines.slice(0, 4)).toEqual([
        '# Safe Transaction',
        `To: ${USDT}`,
        'Operation: Call',
        'Value: 0',
      ]);
      expect(shownLines).toContain('Signatures: 65 bytes');
    });
  });

  describe('with a value no encoder writes', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    const BAYC = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D';
    const VALUE = `! ${MISENCODED_CALL_WARNING.value}`;
    const approval = (approved: number) =>
      `${encode('setApprovalForAll(address operator, bool approved)', [
        RECIPIENT,
        true,
      ]).slice(0, -1)}${approved}`;

    it('shows a call of a MultiSend as written, with the warning in its block', () => {
      const data = approval(2);
      expect(
        outline(callSection(MULTI_SEND_1_4_1, batch([[0, BAYC, 0n, data]]))),
      ).toEqual([
        '# Safe MultiSend',
        'Call 1 of 1',
        '  Operation: Call',
        '  Value: 0',
        `  ${VALUE}`,
        `  Contract: ${BAYC}`,
        '  Contract call: 0xa22cb465',
        `  Data: ${data}`,
      ]);
      expect(callSection(BAYC, data)).toEqual([]);
    });

    it("warns in the block of a Safe's call and of a multicall element", () => {
      const data = approval(2);
      const safe = outline(callSection(SAFE, exec(BAYC, 0n, data, 0)));
      const block = safe.indexOf('-');
      expect(safe.slice(block, block + 4)).toEqual([
        '-',
        `  ${VALUE}`,
        '  Contract call: 0xa22cb465',
        `  Data: ${data}`,
      ]);
      const actions = outline(callSection(POSITIONS, multicall([data])));
      expect(actions.slice(actions.indexOf('# Action'))).toEqual([
        '# Action',
        '-',
        `  ${VALUE}`,
        `  Contract: ${POSITIONS}`,
        '  Contract call: 0xa22cb465',
        `  Data: ${data}`,
      ]);
    });

    it('shows a Universal Router input as written, with the warning on its Input row', () => {
      const ROUTER = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af';
      const input = encodeAbiParameters(
        parseAbiParameters(
          'address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser',
        ),
        [RECIPIENT, 1n, 2n, '0xabcdef', true],
      );
      const notBool = `${input.slice(0, 2 + 64 * 4)}${word(2)}${input.slice(
        2 + 64 * 5,
      )}`;
      const data = encode(
        'execute(bytes commands, bytes[] inputs, uint256 deadline)',
        ['0x00', [notBool], 1800000000n],
      );
      expect(outline(callSection(ROUTER, data))).toEqual([
        '# Uniswap Universal Router',
        'Deadline: 1800000000',
        'group',
        '  Command 1: V3 Swap Exact In',
        `  Input: ${notBool}`,
        `    ! ${MISENCODED_INPUT_WARNING.value}`,
      ]);
    });

    it("shows a call its entry decodes as written, with the warning in its block, never the app's own view", () => {
      const lookup = eip7730Lookup.lookupCalldata;
      jest
        .spyOn(eip7730Lookup, 'lookupCalldata')
        .mockImplementation((chainId, address, selector) =>
          address.toLowerCase() === SOME_CONTRACT.toLowerCase()
            ? {
                intent: 'Approve all',
                signature: 'setApprovalForAll(address operator, bool approved)',
                fields: [
                  { path: 'approved', label: 'Approved', format: 'raw' },
                ],
              }
            : lookup(chainId, address, selector),
        );
      const data = approval(2);
      expect(
        outline(
          callSection(MULTI_SEND_1_4_1, batch([[0, SOME_CONTRACT, 0n, data]])),
        ).slice(4),
      ).toEqual([
        `  ${VALUE}`,
        `  Contract: ${SOME_CONTRACT}`,
        '  Contract call: 0xa22cb465',
        `  Data: ${data}`,
      ]);
      expect(
        outline(
          callSection(
            MULTI_SEND_1_4_1,
            batch([[0, SOME_CONTRACT, 0n, approval(1)]]),
          ),
        ).slice(4),
      ).toEqual([
        `  Contract: ${SOME_CONTRACT}`,
        '  = Approve all',
        '  Approved: true',
      ]);
    });
  });

  describe('with a word Solidity ABI coder v2 refuses', () => {
    const word = (n: bigint) => n.toString(16).padStart(64, '0');
    const VALUE = `! ${MISENCODED_CALL_WARNING.value}`;
    // Made up; its 20 bytes sit at the front of the word, not the end.
    const leftAligned = `0xa9059cbb${'12'.repeat(20)}${'00'.repeat(
      12,
    )}${transfer.slice(-64)}`;

    it('shows a transfer whose recipient sits in the first 20 bytes of its word as written, never as a transfer', () => {
      expect(callSection(USDT, leftAligned)).toEqual([]);
      expect(
        outline(
          callSection(MULTI_SEND_1_4_1, batch([[0, USDT, 0n, leftAligned]])),
        ),
      ).toEqual([
        '# Safe MultiSend',
        'Call 1 of 1',
        '  Operation: Call',
        '  Value: 0',
        `  ${VALUE}`,
        `  Contract: ${USDT}`,
        '  Contract call: 0xa9059cbb',
        `  Data: ${leftAligned}`,
      ]);
    });

    it('warns in the block of a multicall element and of a Safe call', () => {
      const actions = outline(callSection(POSITIONS, multicall([leftAligned])));
      expect(actions.slice(actions.indexOf('# Action'))).toEqual([
        '# Action',
        '-',
        `  ${VALUE}`,
        `  Contract: ${POSITIONS}`,
        '  Contract call: 0xa9059cbb',
        `  Data: ${leftAligned}`,
      ]);
      const safe = outline(callSection(SAFE, exec(USDT, 0n, leftAligned, 0)));
      const block = safe.indexOf('-');
      expect(safe.slice(block, block + 4)).toEqual([
        '-',
        `  ${VALUE}`,
        '  Contract call: 0xa9059cbb',
        `  Data: ${leftAligned}`,
      ]);
    });

    it('shows a Universal Router input with an amount past 160 bits or a recipient with a top byte set as written, with the warning on its Input row', () => {
      const ROUTER = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af';
      const permit = encodeAbiParameters(
        parseAbiParameters('address token, address recipient, uint160 amount'),
        [USDT, RECIPIENT, 5n],
      );
      const past = `${permit.slice(0, 2 + 2 * 64)}${word(2n ** 160n + 5n)}`;
      const swap = encodeAbiParameters(
        parseAbiParameters(
          'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
        ),
        [RECIPIENT, 1n, 2n, [USDT, WETH], true],
      );
      const topByte = `0x01${swap.slice(4)}`;
      const data = encode(
        'execute(bytes commands, bytes[] inputs, uint256 deadline)',
        ['0x0208', [past, topByte], 1800000000n],
      );
      expect(outline(callSection(ROUTER, data))).toEqual([
        '# Uniswap Universal Router',
        'Deadline: 1800000000',
        'group',
        '  Command 1: Permit2 Transfer From',
        `  Input: ${past}`,
        `    ! ${MISENCODED_INPUT_WARNING.value}`,
        'group',
        '  Command 2: V2 Swap Exact In',
        `  Input: ${topByte}`,
        `    ! ${MISENCODED_INPUT_WARNING.value}`,
      ]);
    });

    it("shows a call its entry decodes with a narrow integer past its size as written, with the warning in its block, never the app's own view", () => {
      const lookup = eip7730Lookup.lookupCalldata;
      const signature = 'lock(uint8 level, address owner)';
      jest
        .spyOn(eip7730Lookup, 'lookupCalldata')
        .mockImplementation((chainId, address, selector) =>
          address.toLowerCase() === SOME_CONTRACT.toLowerCase()
            ? {
                intent: 'Lock',
                signature,
                fields: [{ path: 'level', label: 'Level', format: 'raw' }],
              }
            : lookup(chainId, address, selector),
        );
      const clean = encode(signature, [5, RECIPIENT]);
      const dirty = `${clean.slice(0, 10)}${word(0x105n)}${clean.slice(74)}`;
      // As a decoder that reads the whole word would.
      const decode = txParser.decodeCalldata;
      jest
        .spyOn(txParser, 'decodeCalldata')
        .mockImplementation((data, target) =>
          data === dirty
            ? {
                kind: 'contract-call',
                selector: clean.slice(0, 10),
                functionName: 'lock',
                signature: 'lock(uint8,address)',
                args: [{ name: 'level', type: 'uint8', value: '261' }],
              }
            : decode(data, target),
        );
      expect(
        outline(
          callSection(MULTI_SEND_1_4_1, batch([[0, SOME_CONTRACT, 0n, dirty]])),
        ).slice(4),
      ).toEqual([
        `  ${VALUE}`,
        `  Contract: ${SOME_CONTRACT}`,
        `  Contract call: ${clean.slice(0, 10)}`,
        `  Data: ${dirty}`,
      ]);
      expect(
        outline(
          callSection(MULTI_SEND_1_4_1, batch([[0, SOME_CONTRACT, 0n, clean]])),
        ).slice(4),
      ).toEqual([`  Contract: ${SOME_CONTRACT}`, '  = Lock', '  Level: 5']);
    });
  });
});

describe('the Uniswap Universal Router', () => {
  const ROUTER = '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85';
  const SWAP_PROXY = '0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9';
  const FEE_COLLECTOR = '0x942f9CE5D9a33a82F88D233AEb3292E680230348';
  const MSG_SENDER = '0x0000000000000000000000000000000000000001';
  const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
  const CONTRACT_BALANCE = 2n ** 255n;
  const UNKNOWN_TOKEN = checksumEthAddress(OTHER_TOKEN);
  const SWAP_PROXY_ABI = parseAbi([
    'function execute(address router, address token, uint256 amount, bytes commands, bytes[] inputs, uint256 deadline)',
  ]);

  // What the app decodes itself, whatever a later registry describes.
  beforeEach(() => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function transaction(tx: { to: string; input: string }, chainId = 1) {
    const request = { chainId, contract: tx.to, data: tx.input, depth: 0 };
    return outline(displayCallSection(now(describeCall(request)), request));
  }

  const swap = (overrides: Partial<RouterSwap> = {}): RouterSwap => ({
    kind: 'swap',
    pool: 'V3',
    exactOut: false,
    recipient: FEE_COLLECTOR,
    amount: 25_000_000n,
    limit: 10n ** 16n,
    path: [USDC, WETH],
    fees: [500],
    payerIsUser: false,
    minHopPrices: [],
    ...overrides,
  });

  type Router = UniversalRouterKind | RouterDeployment | null;
  const deploymentOf = (router: Router): RouterDeployment =>
    router === null
      ? { status: 'unlisted', kind: null }
      : typeof router === 'string'
      ? { status: 'listed', kind: router }
      : router;

  const execute = (
    details: RouterCommandDetail[],
    router: Router,
  ): UniversalRouterExecute => ({
    deployment: deploymentOf(router),
    deadline: '1800000000',
    commands: details.map((detail, index) => ({
      index,
      command: '0x00',
      name: 'Command',
      allowRevert: false,
      detail,
    })),
  });

  const routerNodes = (
    details: RouterCommandDetail[],
    deployment: Router = 'V2_1_2',
  ) =>
    displayDecodedCall(
      { kind: 'universal-router-execute', ...execute(details, deployment) },
      ROUTER,
      1,
    );

  const router = (details: RouterCommandDetail[], deployment?: Router) =>
    outline(routerNodes(details, deployment));

  const throughProxy = (
    details: RouterCommandDetail[],
    deployment: Router = 'V2_1_2',
    routerAddress = ROUTER,
  ) =>
    outline(
      displayDecodedCall(
        {
          kind: 'swap-proxy-execute',
          router: routerAddress,
          token: USDC,
          amount: 25_000_000n,
          execute: execute(details, deployment),
        },
        SWAP_PROXY,
        1,
      ),
    );

  it('shows a real 1.0 swap of the ETH it wraps', () => {
    expect(transaction(uniswapTxs.routerV1)).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1796636195',
      'group',
      '  Command 1: Wrap ETH',
      '  Amount: 0.003 ETH',
      '  Recipient: The router (ADDRESS_THIS)',
      'group',
      '  Command 2: V3 Swap Exact In',
      `  Token in: ${WETH} [WETH]`,
      '  Amount in: 0.003 WETH',
      '  Token out: 0x2b591e99afE9f32eAA6214f7B7629768c40Eeb39',
      '  Minimum out (raw units): 1153914210805',
      '  Pool fee: 0.3%',
      '  Recipient: The caller (MSG_SENDER)',
      '  Paid by: The router',
    ]);
  });

  it('shows a real 1.2 swap the caller pays through Permit2', () => {
    expect(transaction(uniswapTxs.routerV1_2)).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1797503236',
      'group',
      '  Command 1: Permit2 Transfer From',
      `  Token: ${USDT} [USDT]`,
      '  Amount: 0.003625 USDT',
      '  Recipient: 0x8e46dEC7359a1E865fd731A5F5Fb86F61C3605AB',
      'group',
      '  Command 2: V3 Swap Exact In',
      `  Token in: ${USDT} [USDT]`,
      '  Amount in: 1.446375 USDT',
      `  Token out: ${USDC} [USDC]`,
      '  Minimum out: 1.430217 USDC',
      '  Pool fee: 0.01%',
      '  Recipient: 0x91f54e2A19D093513873fC51B5530C03dc34CDA4',
      '  Paid by: The caller, through Permit2',
    ]);
  });

  it('shows a real SwapProxy route through a 2.1 router', () => {
    const sold = '0x0B57B7333c43fE900D17A81BDDc67c88c825Afd6';
    const bought = '0xA038A26Bf960451b8cE75Ec4c92013C6307f8e4E';
    const sender = '0xB5f880F0995F229B23F78F34FD30785ce2A80CA1';
    expect(transaction(uniswapTxs.swapProxyV3Route)).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${sold}`,
      'Sent to router (raw units): 20070000000000000000',
      `Router: ${ROUTER}`,
      '# Uniswap Universal Router',
      'Deadline: 1797624727',
      'group',
      '  Command 1: V3 Swap Exact In',
      `  Token in: ${sold}`,
      "  Amount in: The router's whole balance",
      `  Token out: ${bought}`,
      '  Minimum out (raw units): 0',
      `  Via: ${USDC} [USDC]`,
      '  Pool fees: 0.3%, 0.3%',
      '  Recipient: The router (ADDRESS_THIS)',
      '  Paid by: The router',
      'group',
      '  Command 2: Pay Portion Full Precision',
      `  Token: ${bought}`,
      "  Portion: 0.01% of the router's balance",
      '  Recipient: 0x8b3f33609aaA5D4fE6F4DCF26FA8e2F929AEE50a',
      'group',
      '  Command 3: Sweep',
      `  Token: ${bought}`,
      '  Minimum (raw units): 23217498935454400927',
      `  Recipient: ${sender}`,
      'group',
      '  Command 4: Sweep',
      `  Token: ${sold}`,
      '  Minimum (raw units): 0',
      `  Recipient: ${sender}`,
    ]);
  });

  it('shows a real SwapProxy route through a 2.0 router', () => {
    const cbBtc = '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf';
    expect(transaction(uniswapTxs.swapProxyToRouterV2)).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${cbBtc} [cbBTC]`,
      'Sent to router: 1.54998889 cbBTC',
      'Router: 0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af',
      '# Uniswap Universal Router',
      'Deadline: 1797612696',
      'group',
      '  Command 1: V3 Swap Exact In',
      `  Token in: ${cbBtc} [cbBTC]`,
      '  Amount in: 1.54998889 cbBTC',
      '  Token out: 0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599 [WBTC]',
      '  Minimum out: 1.54694677 WBTC',
      '  Pool fee: 0.01%',
      '  Recipient: 0x2adb32572A3c84eAb38c41C9b9f5f6f983E6DCfA',
      '  Paid by: The router',
    ]);
  });

  it('shows each action of the V4 swap in a real route, and sweeps its ETH', () => {
    const tx = uniswapTxs.swapProxyV4Route;
    const sold = '0xA1313eb9f3A445606D9583bcAc3ebeB56a858279';
    const sender = '0x154A6F7A598Bec59F566c0584FBC945010DF2ad0';
    expect(transaction(tx)).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${sold}`,
      'Sent to router (raw units): 15636564402236462651',
      `Router: ${ROUTER}`,
      '# Uniswap Universal Router',
      'Deadline: 1797173008',
      'group',
      '  Command 1: V4 Swap',
      '-',
      '  group',
      '    Action 1: Swap Exact In',
      `    Token in: ${sold}`,
      '    Amount in (raw units): 15636564402236462651',
      `    Token out: ${USDC} [USDC]`,
      '    Minimum out: 0 USDC',
      '    Pool fee: 1%',
      '    Tick spacing: 100',
      '    Hooks: None',
      '  group',
      '    Action 2: Settle',
      `    Token: ${sold}`,
      "    Amount: The router's whole debt (OPEN_DELTA)",
      '    Paid by: The router',
      '  group',
      '    Action 3: Take',
      `    Token: ${USDC} [USDC]`,
      "    Amount: The router's whole credit (OPEN_DELTA)",
      '    Recipient: The router (ADDRESS_THIS)',
      'group',
      '  Command 2: Pay Portion Full Precision',
      `  Token: ${USDC} [USDC]`,
      "  Portion: 0.5% of the router's balance",
      `  Recipient: ${FEE_COLLECTOR}`,
      'group',
      '  Command 3: Sweep',
      `  Token: ${USDC} [USDC]`,
      '  Minimum: 19.533691 USDC',
      `  Recipient: ${sender}`,
      'group',
      '  Command 4: Sweep',
      '  Token: ETH',
      '  Minimum: 0',
      `  Recipient: ${sender}`,
    ]);
  });

  it('shows a real V4 swap the caller pays, through a pool with hooks', () => {
    const bought = '0x14D6C649292c5c9790c5196D1a9EA039307947a1';
    expect(transaction(uniswapTxs.routerV2V4Hooks)).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1797626106',
      'group',
      '  Command 1: V4 Swap',
      '-',
      '  group',
      '    Action 1: Swap Exact In Single',
      `    Token in: ${USDT} [USDT]`,
      '    Amount in: 113.268079 USDT',
      `    Token out: ${bought}`,
      '    Minimum out (raw units): 4297061273094454771712',
      '    Pool fee: 0.3%',
      '    Tick spacing: 60',
      '    Hooks: 0x0025040F0C0c0ebA9daA45DB1aD3d7748eEb0FC0',
      '  group',
      '    Action 2: Settle All',
      `    Token: ${USDT} [USDT]`,
      '    Maximum: 113.268079 USDT',
      '    Paid by: The caller, through Permit2',
      '  group',
      '    Action 3: Take All',
      `    Token: ${bought}`,
      '    Minimum (raw units): 0',
      '    Recipient: The caller (MSG_SENDER)',
      'group',
      '  Command 2: Sweep',
      `  Token: ${USDT} [USDT]`,
      '  Minimum: 0 USDT',
      '  Recipient: 0x97b435cF9B33EfDB688c527B8ea0D809824B8a4B',
    ]);
  });

  it('shows each pool of a real V4 path, with its hooks and hook data', () => {
    const lines = transaction(uniswapTxs.routerV2V4TwoHops);
    const sold = '0xb10cc888cB2CcE7036F4c7ECAd8a57Da16161338';
    const bought = '0x40AAf75454036Bed56F3266cCf18f6b7befd6Aca';
    expect(lines.slice(lines.indexOf('-'))).toEqual([
      '-',
      '  group',
      '    Action 1: Swap Exact In',
      `    Token in: ${sold}`,
      '    Amount in (raw units): 3437824902187',
      `    Token out: ${bought}`,
      '    Minimum out (raw units): 50750167636045440635264',
      '    Via: 0x888888888887715FB9D9F84175Af9e6cCE46807e',
      '    Pool fees: 0.3%, 0.3%',
      '    Tick spacings: 60, 60',
      '    Pool 1 hooks: 0x9911257313b106976beAcB8589E10771C3F38fc0',
      expect.stringMatching(/^ {4}Pool 1 hook data: 0xff995efe[0-9a-f]{186}$/),
      '    Pool 2 hooks: 0xbbe88ee6F91CCA8bC9e8608ae06Bba8c21610fc0',
      expect.stringMatching(/^ {4}Pool 2 hook data: 0x77d14227[0-9a-f]{186}$/),
      '  group',
      '    Action 2: Settle All',
      `    Token: ${sold}`,
      '    Maximum (raw units): 3437824902187',
      '    Paid by: The caller, through Permit2',
      '  group',
      '    Action 3: Take',
      `    Token: ${bought}`,
      "    Amount: The router's whole credit (OPEN_DELTA)",
      '    Recipient: 0xfA6000390d9e70f0617e0f5A504D1885cdEfbCD5',
    ]);
  });

  it('shows a real V4 swap the router pays in ETH', () => {
    const lines = transaction(uniswapTxs.routerV2_1V4Native);
    const settle = lines.indexOf('    Action 1: Settle');
    expect(lines.slice(settle, settle + 7)).toEqual([
      '    Action 1: Settle',
      '    Token: ETH',
      '    Amount: 0.043260146333511413 ETH',
      '    Paid by: The router',
      '  group',
      '    Action 2: Swap Exact In Single',
      '    Token in: ETH',
    ]);
    const take = lines.indexOf('    Action 5: Take');
    expect(lines.slice(take, take + 4)).toEqual([
      '    Action 5: Take',
      `    Token: ${USDT} [USDT]`,
      "    Amount: The router's whole credit (OPEN_DELTA)",
      '    Recipient: The router (ADDRESS_THIS)',
    ]);
  });

  it('pays ETH out as address(0)', () => {
    expect(
      router([
        {
          kind: 'transfer',
          token: ZERO,
          recipient: FEE_COLLECTOR,
          value: 500n,
        },
        {
          kind: 'sweep',
          token: ZERO,
          recipient: FEE_COLLECTOR,
          amountMin: 10n ** 16n,
        },
      ]).slice(2),
    ).toEqual([
      'group',
      '  Command 1: Command',
      '  Token: ETH',
      '  Amount: 500 wei',
      `  Recipient: ${FEE_COLLECTOR}`,
      'group',
      '  Command 2: Command',
      '  Token: ETH',
      '  Minimum: 0.01 ETH',
      `  Recipient: ${FEE_COLLECTOR}`,
    ]);
  });

  it('shows address(0) as an address where the router pays out no ETH', () => {
    expect(
      router([
        {
          kind: 'permit2-transfer',
          token: ZERO,
          recipient: FEE_COLLECTOR,
          amount: 7n,
        },
        swap({ path: [ZERO, WETH], amount: 5n }),
      ]).slice(2),
    ).toEqual([
      'group',
      '  Command 1: Command',
      `  Token: ${ZERO}`,
      '  Amount (raw units): 7',
      `  Recipient: ${FEE_COLLECTOR}`,
      'group',
      '  Command 2: Command',
      `  Token in: ${ZERO}`,
      '  Amount in (raw units): 5',
      `  Token out: ${WETH} [WETH]`,
      '  Minimum out: 0.01 WETH',
      '  Pool fee: 0.05%',
      `  Recipient: ${FEE_COLLECTOR}`,
      '  Paid by: The router',
    ]);
  });

  // The router reads the sentinel as its balance for a token only, and sends ETH as written.
  it("names the router's whole balance in a transfer of a token, not of ETH", () => {
    const transferOf = (token: string): RouterCommandDetail => ({
      kind: 'transfer',
      token,
      recipient: FEE_COLLECTOR,
      value: CONTRACT_BALANCE,
    });
    expect(
      router([transferOf(USDC), transferOf(ZERO)]).filter(line =>
        line.startsWith('  Amount'),
      ),
    ).toEqual([
      "  Amount: The router's whole balance",
      '  Amount: 57896044618658097711785492504343953926634992332820282019728.792003956564819968 ETH',
    ]);
  });

  it('warns on the command when the router runs none for its byte', () => {
    const v2 = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af';
    const input = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      args: ['0x22', ['0x1234'], 1800000000n],
    });
    expect(transaction({ to: v2, input })).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
      'group',
      '  Command 1: Invalid command 0x22',
      `    ! ${REJECTED_COMMAND_WARNING}`,
      '  Input: 0x1234',
    ]);
  });

  it('warns when the router is not a deployment Uniswap lists on the chain', () => {
    expect(router([], null)).toEqual([
      '# Uniswap Universal Router',
      `! ${UNLISTED_ROUTER_WARNING}`,
      'Deadline: 1800000000',
    ]);
    expect(throughProxy([])).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${USDC} [USDC]`,
      'Sent to router: 25 USDC',
      `Router: ${ROUTER}`,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ]);
    const unknown = [
      '# Uniswap SwapProxy',
      `Token: ${USDC} [USDC]`,
      'Sent to router: 25 USDC',
      `Router: ${ROUTER}`,
      `  ! ${UNKNOWN_ROUTER_WARNING}`,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ];
    expect(throughProxy([], null)).toEqual(unknown);
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [ROUTER, USDC, 25_000_000n, '0x', [], 1800000000n],
    });
    // Gnosis, where Uniswap lists no Universal Router and no SwapProxy.
    expect(transaction({ to: SWAP_PROXY, input: route }, 100)).toEqual([
      '# Uniswap SwapProxy',
      `! ${UNKNOWN_SWAP_PROXY_WARNING}`,
      `Token: ${USDC}`,
      'Sent to router (raw units): 25000000',
      ...unknown.slice(3),
    ]);
  });

  it('says the build Uniswap lists at the 2.1.1 address on Tempo has no published source', () => {
    const tempoBuild = '0xFdf682F51FE81Aa4898F0AE2163d8A55c127fbC7';
    const input = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      args: ['0x', [], 1800000000n],
    });
    expect(transaction({ to: tempoBuild, input }, 4217)).toEqual([
      '# Uniswap Universal Router',
      `! ${UNPUBLISHED_ROUTER_WARNING}`,
      'Deadline: 1800000000',
    ]);
    expect(transaction({ to: tempoBuild, input }, 8453)).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ]);
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [tempoBuild, USDC, 25_000_000n, '0x', [], 1800000000n],
    });
    const proxyRows = [
      '# Uniswap SwapProxy',
      `Token: ${USDC}`,
      'Sent to router (raw units): 25000000',
      `Router: ${tempoBuild}`,
    ];
    expect(transaction({ to: SWAP_PROXY, input: route }, 4217)).toEqual([
      ...proxyRows,
      `  ! ${UNPUBLISHED_ROUTER_WARNING}`,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ]);
    expect(transaction({ to: SWAP_PROXY, input: route }, 8453)).toEqual([
      ...proxyRows,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ]);
  });

  describe('an execute without a deadline', () => {
    const wrap = encodeAbiParameters(
      parseAbiParameters('address recipient, uint256 amount'),
      [ADDRESS_THIS, 10n ** 18n],
    );
    const data = encodeFunctionData({
      abi: parseAbi(['function execute(bytes commands, bytes[] inputs)']),
      args: ['0x0b', [wrap]],
    });
    const section = [
      '# Uniswap Universal Router',
      'group',
      '  Command 1: Wrap ETH',
      '  Amount: 1 ETH',
      '  Recipient: The router (ADDRESS_THIS)',
    ];
    const nested = section.map(line => `  ${line}`);

    it('shows the router section with no Deadline row', () => {
      expect(transaction({ to: ROUTER, input: data })).toEqual(section);
      expect(transaction({ to: SOME_CONTRACT, input: data })).toEqual([
        section[0],
        `! ${UNLISTED_ROUTER_WARNING}`,
        ...section.slice(1),
      ]);
    });

    it('shows it for the call of a MultiSend batch and of a Safe transaction', () => {
      expect(
        outline(callSection(MULTI_SEND_1_4_1, batch([[0, ROUTER, 0n, data]]))),
      ).toEqual([
        '# Safe MultiSend',
        'Call 1 of 1',
        '  Operation: Call',
        '  Value: 0',
        `  Contract: ${ROUTER}`,
        ...nested,
      ]);
      expect(
        outline(callSection(SAFE, exec(ROUTER, 0n, data, 0))).slice(0, 10),
      ).toEqual([
        '# Safe Transaction',
        `To: ${ROUTER}`,
        'Operation: Call',
        'Value: 0',
        '-',
        ...nested,
      ]);
    });

    it('shows it for a calldata field', () => {
      const field: Eip7730Field = {
        path: 'calls.[].data',
        label: 'Calls',
        format: 'calldata',
        params: { calleePath: 'calls.[].to' },
      };
      expect(
        outline(
          displayDescriptor(
            descriptorFor(
              { fields: [field] },
              { calls: [{ to: ROUTER, data }] },
              { to: SOME_CONTRACT },
            ),
            { chainId: 1, contract: SOME_CONTRACT, depth: 0 },
          ).nodes,
        ),
      ).toEqual(['# Calls', '-', `  Contract: ${ROUTER}`, ...nested]);
    });

    it('leaves it to a registry entry that describes it', () => {
      jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
        intent: 'Run commands',
        signature: 'execute(bytes commands, bytes[] inputs)',
        fields: [{ path: 'commands', label: 'Commands', format: 'raw' }],
      });
      const lines = transaction({ to: ROUTER, input: data });
      expect(lines).toContain('= Run commands');
      expect(lines).toContain('Commands: 0x0b');
      expect(lines).not.toContain(section[0]);
    });
  });

  it('warns when the contract called is not a known SwapProxy', () => {
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [ROUTER, USDC, 25_000_000n, '0x', [], 1800000000n],
    });
    const known = [
      '# Uniswap SwapProxy',
      `Token: ${USDC} [USDC]`,
      'Sent to router: 25 USDC',
      `Router: ${ROUTER}`,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
    ];
    expect(
      transaction({
        to: '0x0000000085E102724E78ecd2F45dc9cA239AFfaD',
        input: route,
      }),
    ).toEqual(known);
    expect(transaction({ to: SOME_CONTRACT, input: route })).toEqual([
      known[0],
      `! ${UNKNOWN_SWAP_PROXY_WARNING}`,
      ...known.slice(1),
    ]);
  });

  it('shows a SwapProxy route an encoder would not write as written, with the warning in its block', () => {
    const cut = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [ROUTER, USDC, 25_000_000n, '0x', [], 1800000000n],
    }).slice(0, -64);
    expect(
      outline(callSection(MULTI_SEND_1_4_1, batch([[0, SWAP_PROXY, 0n, cut]]))),
    ).toEqual([
      '# Safe MultiSend',
      'Call 1 of 1',
      '  Operation: Call',
      '  Value: 0',
      `  ! ${MISENCODED_CALL_WARNING.layout}`,
      `  Contract: ${SWAP_PROXY}`,
      '  Contract call: 0x2894adf9',
      `  Data: ${cut}`,
    ]);
    // The panel draws the warning of the call it signs; its section shows nothing.
    const request = { chainId: 1, contract: SWAP_PROXY, data: cut, depth: 0 };
    expect(now(describeCall(request))).toMatchObject({
      view: 'raw',
      misencoded: 'layout',
    });
    expect(transaction({ to: SWAP_PROXY, input: cut })).toEqual([]);
  });

  it('warns on the Input row of a SwapProxy command its router refuses', () => {
    const input = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser, uint256[] minHopPriceX36',
      ),
      [FEE_COLLECTOR, 1n, 2n, [USDC, WETH], false, []],
    );
    const notBool = `${input.slice(0, 2 + 64 * 4)}${'0'.repeat(
      63,
    )}2${input.slice(2 + 64 * 5)}` as `0x${string}`;
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [ROUTER, USDC, 25_000_000n, '0x08', [notBool], 1800000000n],
    });
    expect(transaction({ to: SWAP_PROXY, input: route })).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${USDC} [USDC]`,
      'Sent to router: 25 USDC',
      `Router: ${ROUTER}`,
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
      'group',
      '  Command 1: V2 Swap Exact In',
      `  Input: ${notBool}`,
      `    ! ${MISENCODED_INPUT_WARNING.value}`,
    ]);
  });

  it('reads address(1) in a Permit2 transfer as the caller from 1.2 on', () => {
    const pull: RouterCommandDetail = {
      kind: 'permit2-transfer',
      token: USDC,
      recipient: MSG_SENDER,
      amount: 1_000_000n,
    };
    for (const kind of ['V1_2_V2Support', 'V2', 'V2_1_2', 'V2_3_1'] as const) {
      expect(router([pull], kind)).toContain(
        '  Recipient: The caller (MSG_SENDER)',
      );
    }
    // The first router sends to address(1) as written.
    const v1 = router([pull], 'V1');
    expect(v1.slice(-1)).toEqual([`  Recipient: ${MSG_SENDER}`]);
    // Only the router's version tells, so an unknown one gets both readings.
    const unpublished: RouterDeployment = {
      status: 'unpublished-build',
      kind: null,
    };
    for (const unknown of [null, unpublished]) {
      expect(router([pull], unknown).slice(-2)).toEqual([
        `  Recipient: ${MSG_SENDER}`,
        `    (${MSG_SENDER_FROM_1_2_CAPTION})`,
      ]);
      expect(
        router([{ ...pull, recipient: ADDRESS_THIS }], unknown).slice(-2),
      ).toEqual([
        `  Recipient: ${ADDRESS_THIS}`,
        `    (${ADDRESS_THIS_FROM_1_2_CAPTION})`,
      ]);
    }
    expect(
      router([{ ...pull, recipient: FEE_COLLECTOR }], null).slice(-1),
    ).toEqual([`  Recipient: ${FEE_COLLECTOR}`]);
  });

  it('reads address(1) as the owner of a balance check on 2.3.1 only', () => {
    const check: RouterCommandDetail = {
      kind: 'balance-check',
      owner: MSG_SENDER,
      token: USDC,
      minBalance: 1_000_000n,
    };
    expect(router([check], 'V2_3_1').slice(3)).toEqual([
      '  Command 1: Command',
      '  Owner: The caller (MSG_SENDER)',
      `  Token: ${USDC} [USDC]`,
      '  Minimum balance: 1 USDC',
    ]);
    expect(router([check], 'V2_1_2')).toContain(`  Owner: ${MSG_SENDER}`);
  });

  it('shows the amounts a Resolve command sets on 2.3.1 only', () => {
    const details: RouterCommandDetail[] = [
      swap({ amount: USE_RESOLVED_AMOUNT }),
      swap({ exactOut: true, amount: USE_RESOLVED_AMOUNT }),
      {
        kind: 'permit2-transfer',
        token: USDC,
        recipient: ADDRESS_THIS,
        amount: USE_RESOLVED_AMOUNT,
      },
      {
        kind: 'transfer',
        token: USDC,
        recipient: FEE_COLLECTOR,
        value: USE_RESOLVED_AMOUNT,
      },
      {
        kind: 'wrap-eth',
        recipient: ADDRESS_THIS,
        amount: USE_RESOLVED_AMOUNT,
      },
      {
        kind: 'unwrap-weth-exact',
        recipient: FEE_COLLECTOR,
        amount: USE_RESOLVED_AMOUNT,
      },
      {
        kind: 'sweep',
        token: USDC,
        recipient: FEE_COLLECTOR,
        amountMin: USE_RESOLVED_AMOUNT,
      },
    ];
    const resolved = router(details, 'V2_3_1');
    expect(
      resolved.filter(line => line.endsWith(`: ${RESOLVED_AMOUNT}`)),
    ).toEqual([
      `  Amount in: ${RESOLVED_AMOUNT}`,
      `  Amount out: ${RESOLVED_AMOUNT}`,
      `  Amount: ${RESOLVED_AMOUNT}`,
      `  Amount: ${RESOLVED_AMOUNT}`,
      `  Amount: ${RESOLVED_AMOUNT}`,
      `  Amount: ${RESOLVED_AMOUNT}`,
    ]);
    expect(
      resolved.filter(line => line === `    ! ${RESOLVED_AMOUNT_WARNING}`),
    ).toHaveLength(6);
    // A sweep's minimum is read as written.
    expect(resolved).toContain(
      '  Minimum: 340282366920938463463374607431768.211455 USDC',
    );

    const written = router(details, 'V2_1_2');
    expect(written.some(line => line.includes(RESOLVED_AMOUNT))).toBe(false);
    expect(written).toContain(
      '  Amount in: 340282366920938463463374607431768.211455 USDC',
    );
  });

  it('names the caller and SwapProxy for MSG_SENDER, and warns through SwapProxy', () => {
    const detail = swap({ recipient: MSG_SENDER, payerIsUser: true });
    const direct = router([detail]);
    expect(direct).toContain('  Recipient: The caller (MSG_SENDER)');
    expect(direct).toContain('  Paid by: The caller, through Permit2');
    expect(direct).not.toContain(`    ! ${SWAP_PROXY_MSG_SENDER_WARNING}`);

    const proxied = throughProxy([detail]);
    const recipient = proxied.indexOf('  Recipient: SwapProxy (MSG_SENDER)');
    expect(proxied.slice(recipient, recipient + 3)).toEqual([
      '  Recipient: SwapProxy (MSG_SENDER)',
      `    ! ${SWAP_PROXY_MSG_SENDER_WARNING}`,
      '  Paid by: SwapProxy, through Permit2',
    ]);
  });

  it('shows the most sold and the amount bought of an exact output swap', () => {
    expect(
      router([swap({ exactOut: true, amount: 10n ** 18n, limit: 4_000_000n })]),
    ).toEqual(
      expect.arrayContaining(['  Maximum in: 4 USDC', '  Amount out: 1 WETH']),
    );
  });

  it("names the router's whole balance and a V2 input already in the pool", () => {
    expect(router([swap({ amount: CONTRACT_BALANCE })])).toContain(
      "  Amount in: The router's whole balance",
    );
    expect(
      router([swap({ pool: 'V2', amount: CONTRACT_BALANCE, fees: [] })]),
    ).toContain("  Amount in: The router's whole balance");
    expect(router([swap({ pool: 'V2', amount: 0n, fees: [] })])).toContain(
      '  Amount in: Already sent to the pool',
    );
  });

  it("warns that a V2 swap the caller pays cannot take the router's balance", () => {
    const lines = router([
      swap({
        pool: 'V2',
        amount: CONTRACT_BALANCE,
        payerIsUser: true,
        fees: [],
      }),
    ]);
    const amount = lines.findIndex(line => line.startsWith('  Amount in:'));
    expect(lines.slice(amount, amount + 2)).toEqual([
      '  Amount in: 57896044618658097711785492504343953926634992332820282019728792003956564.819968 USDC',
      `    ! ${REJECTED_AMOUNT_WARNING}`,
    ]);
  });

  it("makes the caller pay a V3 swap up to the router's balance", () => {
    const lines = router([
      swap({ amount: CONTRACT_BALANCE, payerIsUser: true }),
    ]);
    const amount = lines.indexOf("  Amount in: Equal to the router's balance");
    expect(lines.slice(amount, amount + 2)).toEqual([
      "  Amount in: Equal to the router's balance",
      `    ! ${CALLER_PAYS_ROUTER_BALANCE_WARNING}`,
    ]);
  });

  it('lists the tokens a route passes through, its fees and hop prices', () => {
    expect(
      router([
        swap({
          path: [WETH, USDT, USDC],
          fees: [500, 3000],
          minHopPrices: [7n, 8n],
        }),
      ]),
    ).toEqual(
      expect.arrayContaining([
        `  Via: ${USDT} [USDT]`,
        '  Pool fees: 0.05%, 0.3%',
        '  Minimum hop prices: 7, 8',
      ]),
    );
  });

  it('shows a V3 fee as a percentage, even the one V4 reserves for a dynamic fee', () => {
    expect(router([swap({ fees: [0x800000] })])).toContain(
      '  Pool fee: 838.8608%',
    );
  });

  it('names a single hop price in the singular', () => {
    expect(router([swap({ minHopPrices: [7n] })])).toContain(
      '  Minimum hop price: 7',
    );
  });

  it('shows the least ETH an unwrap pays out', () => {
    expect(
      router([
        { kind: 'unwrap-weth', recipient: MSG_SENDER, amountMin: 10n ** 16n },
      ]).slice(3),
    ).toEqual([
      '  Command 1: Command',
      '  Minimum: 0.01 ETH',
      '  Recipient: The caller (MSG_SENDER)',
    ]);
  });

  it('shows a portion in basis points, wrapping, and a balance check', () => {
    expect(
      router([
        {
          kind: 'pay-portion',
          token: ZERO,
          recipient: FEE_COLLECTOR,
          bips: 25n,
        },
        { kind: 'wrap-eth', recipient: ADDRESS_THIS, amount: CONTRACT_BALANCE },
        {
          kind: 'balance-check',
          owner: RECIPIENT,
          token: USDC,
          minBalance: 1_000_000n,
        },
      ]).slice(2),
    ).toEqual([
      'group',
      '  Command 1: Command',
      '  Token: ETH',
      "  Portion: 0.25% of the router's balance",
      `  Recipient: ${FEE_COLLECTOR}`,
      'group',
      '  Command 2: Command',
      "  Amount: The router's whole balance",
      '  Recipient: The router (ADDRESS_THIS)',
      'group',
      '  Command 3: Command',
      `  Owner: ${RECIPIENT}`,
      `  Token: ${USDC} [USDC]`,
      '  Minimum balance: 1 USDC',
    ]);
  });

  it('warns on a portion over 100%, which the router rejects', () => {
    const portions = router([
      {
        kind: 'pay-portion',
        token: USDC,
        recipient: FEE_COLLECTOR,
        bips: 10_000n,
      },
      {
        kind: 'pay-portion',
        token: USDC,
        recipient: FEE_COLLECTOR,
        bips: 10_001n,
      },
      {
        kind: 'pay-portion-full-precision',
        token: USDC,
        recipient: FEE_COLLECTOR,
        portion: 10n ** 18n,
      },
      {
        kind: 'pay-portion-full-precision',
        token: USDC,
        recipient: FEE_COLLECTOR,
        portion: 10n ** 18n + 1n,
      },
    ]).filter(line => line.includes('Portion') || line.includes('!'));
    expect(portions).toEqual([
      "  Portion: 100% of the router's balance",
      "  Portion: 100.01% of the router's balance",
      `    ! ${REJECTED_PORTION_WARNING}`,
      "  Portion: 100% of the router's balance",
      "  Portion: 100.0000000000000001% of the router's balance",
      `    ! ${REJECTED_PORTION_WARNING}`,
    ]);
  });

  it('warns on a portion of 0 bips only where the router rejects it', () => {
    const portion = (deployment: Router) =>
      router(
        [
          {
            kind: 'pay-portion',
            token: USDC,
            recipient: FEE_COLLECTOR,
            bips: 0n,
          },
        ],
        deployment,
      ).filter(line => line.includes('Portion') || line.startsWith('    !'));
    const zeroPortion = "  Portion: 0% of the router's balance";
    const rejected = [zeroPortion, `    ! ${REJECTED_PORTION_WARNING}`];
    expect(portion('V1')).toEqual(rejected);
    expect(portion('V1_2_V2Support')).toEqual(rejected);
    expect(portion('V1_2_NoV2Support')).toEqual(rejected);
    expect(portion('V2')).toEqual([zeroPortion]);
    expect(portion('V2_1_2')).toEqual([zeroPortion]);
    expect(portion('V2_3_1')).toEqual([zeroPortion]);
    expect(portion(null)).toEqual([zeroPortion]);
    expect(portion({ status: 'unpublished-build', kind: null })).toEqual([
      zeroPortion,
    ]);
  });

  it('says a sweep of an unknown token on 2.2.0 and 2.3.1 may send the token it wraps', () => {
    const sweep = (token: string): RouterCommandDetail => ({
      kind: 'sweep',
      token,
      recipient: FEE_COLLECTOR,
      amountMin: 0n,
    });
    const tokenRows = (kind: UniversalRouterKind) =>
      router([sweep(UNKNOWN_TOKEN), sweep(USDC), sweep(ZERO)], kind).filter(
        line => line.startsWith('  Token') || line.startsWith('    ('),
      );
    const captioned = [
      `  Token: ${UNKNOWN_TOKEN}`,
      `    (${ADAPTER_SWEEP_CAPTION})`,
      `  Token: ${USDC} [USDC]`,
      '  Token: ETH',
    ];
    expect(tokenRows('V2_2_0')).toEqual(captioned);
    expect(tokenRows('V2_3_1')).toEqual(captioned);
    expect(tokenRows('V2_1_2')).toEqual([captioned[0], ...captioned.slice(2)]);
  });

  describe('V4 swap actions', () => {
    const HOOKS = '0x0000000000000000000000000000000000000Ac0';
    const pool = (overrides: Partial<V4Pool> = {}): V4Pool => ({
      fee: 500,
      tickSpacing: 10,
      hooks: ZERO,
      hookData: '0x',
      ...overrides,
    });
    const v4Swap = (overrides: Partial<V4Swap> = {}): V4Swap => ({
      kind: 'swap',
      exactOut: false,
      path: [USDC, WETH],
      pools: [pool()],
      amount: 25_000_000n,
      limit: 10n ** 16n,
      minHopPrices: [],
      ...overrides,
    });
    const v4 = (details: V4ActionDetail[]): RouterCommandDetail => ({
      kind: 'v4-swap',
      actions: details.map((detail, index) => ({
        index,
        action: '0x00',
        name: 'Action',
        detail,
      })),
    });
    // The rows under the command, from the block of its actions on.
    const actions = (details: V4ActionDetail[], deployment?: Router) => {
      const lines = router([v4(details)], deployment);
      return lines.slice(lines.indexOf('-'));
    };

    it('shows a swap, its pool and the least it takes', () => {
      expect(actions([v4Swap()])).toEqual([
        '-',
        '  group',
        '    Action 1: Action',
        `    Token in: ${USDC} [USDC]`,
        '    Amount in: 25 USDC',
        `    Token out: ${WETH} [WETH]`,
        '    Minimum out: 0.01 WETH',
        '    Pool fee: 0.05%',
        '    Tick spacing: 10',
        '    Hooks: None',
      ]);
      expect(actions([v4Swap({ exactOut: true, limit: 4_000_000n })])).toEqual(
        expect.arrayContaining([
          '    Maximum in: 4 USDC',
          '    Amount out: 0.000000000025 WETH',
        ]),
      );
    });

    it('shows a dynamic fee, hooks per pool only where a pool has them, hook data and hop prices', () => {
      expect(
        actions([
          v4Swap({
            pools: [pool({ fee: 0x800000, hookData: '0xbeef' })],
            minHopPrices: [7n],
          }),
        ]).slice(7),
      ).toEqual([
        '    Pool fee: Dynamic',
        '    Tick spacing: 10',
        '    Hooks: None',
        '    Hook data: 0xbeef',
        '    Minimum hop price: 7',
      ]);
      expect(
        actions([
          v4Swap({
            path: [USDC, WETH, ZERO],
            pools: [pool(), pool({ fee: 3000, tickSpacing: 60, hooks: HOOKS })],
            minHopPrices: [5n, 6n],
          }),
        ]).slice(4),
      ).toEqual([
        '    Amount in: 25 USDC',
        '    Token out: ETH',
        '    Minimum out: 0.01 ETH',
        `    Via: ${WETH} [WETH]`,
        '    Pool fees: 0.05%, 0.3%',
        '    Tick spacings: 10, 60',
        '    Pool 1 hooks: None',
        `    Pool 2 hooks: ${HOOKS}`,
        '    Minimum hop prices: 5, 6',
      ]);
      expect(
        actions([
          v4Swap({
            path: [USDC, WETH, ZERO],
            pools: [pool(), pool({ fee: 3000, tickSpacing: 60 })],
          }),
        ]).slice(8),
      ).toEqual([
        '    Pool fees: 0.05%, 0.3%',
        '    Tick spacings: 10, 60',
        '    Hooks: None',
      ]);
    });

    it("names OPEN_DELTA and the router's balance where an amount takes them", () => {
      expect(
        actions([
          v4Swap({ amount: 0n }),
          v4Swap({ exactOut: true, amount: 0n }),
          { kind: 'settle', currency: USDC, amount: 0n, payerIsUser: true },
          {
            kind: 'settle',
            currency: USDC,
            amount: CONTRACT_BALANCE,
            payerIsUser: false,
          },
          {
            kind: 'settle',
            currency: USDC,
            amount: CONTRACT_BALANCE,
            payerIsUser: true,
          },
          {
            kind: 'settle',
            currency: ZERO,
            amount: CONTRACT_BALANCE,
            payerIsUser: true,
          },
          {
            kind: 'take',
            currency: USDC,
            recipient: FEE_COLLECTOR,
            amount: 0n,
          },
          {
            kind: 'take',
            currency: USDC,
            recipient: FEE_COLLECTOR,
            amount: CONTRACT_BALANCE,
          },
        ]).filter(line => /(Amount|Paid by|!)/.test(line)),
      ).toEqual([
        "    Amount in: The router's whole credit (OPEN_DELTA)",
        "    Amount out: The router's whole debt (OPEN_DELTA)",
        "    Amount: The router's whole debt (OPEN_DELTA)",
        '    Paid by: The caller, through Permit2',
        "    Amount: The router's whole balance",
        '    Paid by: The router',
        "    Amount: Equal to the router's balance",
        `      ! ${CALLER_PAYS_ROUTER_BALANCE_WARNING}`,
        '    Paid by: The caller, through Permit2',
        "    Amount: The router's whole balance",
        '    Paid by: The router',
        "    Amount: The router's whole credit (OPEN_DELTA)",
        // TAKE reads no CONTRACT_BALANCE.
        '    Amount: 57896044618658097711785492504343953926634992332820282019728792003956564.819968 USDC',
      ]);
    });

    it('names the caller and SwapProxy as payer and recipient, the router as payer of ETH, and warns through SwapProxy', () => {
      const details: V4ActionDetail[] = [
        { kind: 'settle-all', currency: USDC, maxAmount: 5_000_000n },
        { kind: 'take', currency: WETH, recipient: MSG_SENDER, amount: 5n },
        { kind: 'take-all', currency: WETH, minAmount: 10n ** 16n },
        { kind: 'settle-all', currency: ZERO, maxAmount: 10n ** 18n },
      ];
      const rows = (lines: string[]) =>
        lines.filter(line =>
          /(Maximum|Minimum|Paid by|Recipient|!)/.test(line),
        );
      expect(rows(actions(details))).toEqual([
        '    Maximum: 5 USDC',
        '    Paid by: The caller, through Permit2',
        '    Recipient: The caller (MSG_SENDER)',
        '    Minimum: 0.01 WETH',
        '    Recipient: The caller (MSG_SENDER)',
        '    Maximum: 1 ETH',
        '    Paid by: The router',
      ]);
      const proxied = throughProxy([v4(details)]);
      expect(rows(proxied.slice(proxied.indexOf('-')))).toEqual([
        '    Maximum: 5 USDC',
        '    Paid by: SwapProxy, through Permit2',
        '    Recipient: SwapProxy (MSG_SENDER)',
        `      ! ${SWAP_PROXY_MSG_SENDER_WARNING}`,
        '    Minimum: 0.01 WETH',
        '    Recipient: SwapProxy (MSG_SENDER)',
        `      ! ${SWAP_PROXY_MSG_SENDER_WARNING}`,
        '    Maximum: 1 ETH',
        '    Paid by: The router',
      ]);
    });

    it("takes a portion of the router's credit, and warns over 100%", () => {
      expect(
        actions([
          {
            kind: 'take-portion',
            currency: ZERO,
            recipient: FEE_COLLECTOR,
            bips: 25n,
          },
          {
            kind: 'take-portion',
            currency: USDC,
            recipient: ADDRESS_THIS,
            bips: 10_001n,
          },
        ]),
      ).toEqual([
        '-',
        '  group',
        '    Action 1: Action',
        '    Token: ETH',
        "    Portion: 0.25% of the router's credit",
        `    Recipient: ${FEE_COLLECTOR}`,
        '  group',
        '    Action 2: Action',
        `    Token: ${USDC} [USDC]`,
        "    Portion: 100.01% of the router's credit",
        `      ! ${REJECTED_PORTION_WARNING}`,
        '    Recipient: The router (ADDRESS_THIS)',
      ]);
    });

    it('shows the amounts a Resolve command sets on 2.3.1 only', () => {
      const details: V4ActionDetail[] = [
        v4Swap({ amount: USE_RESOLVED_AMOUNT }),
        v4Swap({ exactOut: true, amount: USE_RESOLVED_AMOUNT }),
        {
          kind: 'settle',
          currency: USDC,
          amount: USE_RESOLVED_AMOUNT,
          payerIsUser: false,
        },
        {
          kind: 'take',
          currency: USDC,
          recipient: FEE_COLLECTOR,
          amount: USE_RESOLVED_AMOUNT,
        },
        {
          kind: 'settle-all',
          currency: USDC,
          maxAmount: USE_RESOLVED_AMOUNT,
        },
      ];
      const resolved = actions(details, 'V2_3_1');
      expect(
        resolved.filter(line => line.endsWith(`: ${RESOLVED_AMOUNT}`)),
      ).toEqual([
        `    Amount in: ${RESOLVED_AMOUNT}`,
        `    Amount out: ${RESOLVED_AMOUNT}`,
        `    Amount: ${RESOLVED_AMOUNT}`,
        `    Amount: ${RESOLVED_AMOUNT}`,
      ]);
      expect(
        resolved.filter(line => line === `      ! ${RESOLVED_AMOUNT_WARNING}`),
      ).toHaveLength(4);
      // Settle All reads its most as written.
      expect(resolved).toContain(
        '    Maximum: 340282366920938463463374607431768.211455 USDC',
      );
      const written = actions(details, 'V2_1_2');
      expect(written.some(line => line.includes(RESOLVED_AMOUNT))).toBe(false);
    });

    it('says a payment or a take of an unknown token on 2.2.0 and 2.3.1 may be in the token it wraps', () => {
      const tokenRows = (kind: UniversalRouterKind) =>
        actions(
          [
            {
              kind: 'settle',
              currency: UNKNOWN_TOKEN,
              amount: 5n,
              payerIsUser: true,
            },
            { kind: 'settle-all', currency: UNKNOWN_TOKEN, maxAmount: 5n },
            { kind: 'settle', currency: USDC, amount: 5n, payerIsUser: true },
            { kind: 'settle', currency: ZERO, amount: 5n, payerIsUser: true },
            {
              kind: 'take',
              currency: UNKNOWN_TOKEN,
              recipient: FEE_COLLECTOR,
              amount: 5n,
            },
            { kind: 'take-all', currency: UNKNOWN_TOKEN, minAmount: 5n },
            {
              kind: 'take-portion',
              currency: UNKNOWN_TOKEN,
              recipient: FEE_COLLECTOR,
              bips: 25n,
            },
            {
              kind: 'take',
              currency: USDC,
              recipient: FEE_COLLECTOR,
              amount: 5n,
            },
          ],
          kind,
        ).filter(
          line => line.startsWith('    Token') || line.startsWith('      ('),
        );
      const captioned = [
        `    Token: ${UNKNOWN_TOKEN}`,
        `      (${ADAPTER_PAY_CAPTION})`,
        `    Token: ${UNKNOWN_TOKEN}`,
        `      (${ADAPTER_PAY_CAPTION})`,
        `    Token: ${USDC} [USDC]`,
        '    Token: ETH',
        `    Token: ${UNKNOWN_TOKEN}`,
        `      (${ADAPTER_TAKE_CAPTION})`,
        `    Token: ${UNKNOWN_TOKEN}`,
        `      (${ADAPTER_TAKE_CAPTION})`,
        `    Token: ${UNKNOWN_TOKEN}`,
        `      (${ADAPTER_TAKE_CAPTION})`,
        `    Token: ${USDC} [USDC]`,
      ];
      expect(tokenRows('V2_2_0')).toEqual(captioned);
      expect(tokenRows('V2_3_1')).toEqual(captioned);
      expect(tokenRows('V2_1_2')).toEqual(
        captioned.filter(line => !line.startsWith('      (')),
      );
    });

    const v4SwapCall = (input: `0x${string}`) =>
      encodeFunctionData({
        abi: parseAbi([
          'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
        ]),
        args: ['0x10', [input], 1800000000n],
      });
    const v4Input = (bytes: `0x${string}`, params: `0x${string}`[]) =>
      encodeAbiParameters(parseAbiParameters('bytes actions, bytes[] params'), [
        bytes,
        params,
      ]);
    const settleParams = encodeAbiParameters(
      parseAbiParameters('address, uint256, bool'),
      [USDC, 5n, true],
    );

    it('shows an action the router rejects, or one it cannot read, as written', () => {
      const short = `0x${settleParams.slice(2, 130)}` as const;
      const dirty = `0x${settleParams.slice(2, 130)}${'2'.padStart(
        64,
        '0',
      )}` as const;
      const pathSwap = (minHopPrices: bigint[]) =>
        encodeAbiParameters(
          parseAbiParameters(
            '(address, (address, uint24, int24, address, bytes)[], uint256[], uint128, uint128)',
          ),
          [[USDC, [], minHopPrices, 5n, 0n]],
        );
      const emptyPath = pathSwap([]);
      const hopPriceMismatch = pathSwap([7n]);
      const lines = transaction({
        to: ROUTER,
        input: v4SwapCall(
          v4Input('0x0d0b0b0709', [
            settleParams,
            short,
            dirty,
            emptyPath,
            hopPriceMismatch,
          ]),
        ),
      });
      expect(lines.slice(lines.indexOf('-'))).toEqual([
        '-',
        '  group',
        '    Action 1: Invalid action 0x0d',
        `      ! ${REJECTED_ACTION_WARNING}`,
        `    Input: ${settleParams}`,
        '  group',
        '    Action 2: Settle',
        `    Input: ${short}`,
        `      ! ${MISENCODED_INPUT_WARNING.layout}`,
        '  group',
        '    Action 3: Settle',
        `    Input: ${dirty}`,
        `      ! ${MISENCODED_INPUT_WARNING.value}`,
        '  group',
        '    Action 4: Swap Exact In',
        '    Decode: The path names no pool',
        `    Input: ${emptyPath}`,
        '  group',
        '    Action 5: Swap Exact Out',
        `      ! ${REJECTED_ACTION_WARNING}`,
        `    Input: ${hopPriceMismatch}`,
      ]);
    });

    it('shows a V4 swap input the router rejects, or one decodeArgs refuses, as written', () => {
      const input = v4Input('0x0b', [settleParams]);
      const command = (swapInput: `0x${string}`) => {
        const lines = transaction({ to: ROUTER, input: v4SwapCall(swapInput) });
        return lines.slice(lines.indexOf('  Command 1: V4 Swap'));
      };
      expect(command(v4Input('0x0b0e', [settleParams]))).toEqual([
        '  Command 1: V4 Swap',
        `  Input: ${v4Input('0x0b0e', [settleParams])}`,
        `    ! ${REJECTED_INPUT_WARNING}`,
      ]);
      // decodeArgs reads past a gap, the router does not.
      const late = `0x${'60'.padStart(64, '0')}${'a0'.padStart(
        64,
        '0',
      )}${'0'.repeat(64)}${input.slice(130)}` as const;
      expect(command(late)).toEqual([
        '  Command 1: V4 Swap',
        `  Input: ${late}`,
        `    ! ${REJECTED_INPUT_WARNING}`,
      ]);
      const dirtyLength = `0x${input.slice(2, 130)}${'ff'.repeat(
        4,
      )}${input.slice(138)}` as const;
      expect(command(dirtyLength)).toEqual([
        '  Command 1: V4 Swap',
        `  Input: ${dirtyLength}`,
        `    ! ${MISENCODED_INPUT_WARNING.layout}`,
      ]);
    });

    it('says a V4 swap with no actions has none', () => {
      expect(router([v4([])]).slice(2)).toEqual([
        'group',
        '  Command 1: Command',
        '  Actions: None',
      ]);
    });
  });
});
