import { readFileSync } from 'fs';
import { join } from 'path';
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbiItem,
  parseAbiParameters,
  type AbiFunction,
} from 'viem';

import {
  MISENCODED_CALL_WARNING,
  MISENCODED_INPUT_WARNING,
} from '../src/constants/abiLayout';
import { UNLIMITED_APPROVAL_WARNING } from '../src/constants/approval';
import { MISCASED_ADDRESS_WARNING } from '../src/constants/eip712';
import { DESCRIPTOR_CHECK_FAILED_WARNING } from '../src/constants/eip7730';
import { TOO_MANY_CALLS_WARNING } from '../src/constants/innerCalls';
import {
  DELEGATE_CALL_WARNING,
  UNKNOWN_MULTI_SEND_WARNING,
  ZERO_ADDRESS_CALL_WARNING,
} from '../src/constants/safe';

import * as abiLayout from '../src/utils/abiLayout';
import * as callDescription from '../src/utils/callDescription';
import {
  describeCall,
  MAX_DESCRIBED_CALLS,
  type CallDescription,
  type MatchedDescriptor,
} from '../src/utils/callDescription';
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
import type {
  Eip7730DisplayFormat,
  Eip7730Field,
} from '../src/utils/eip7730/zip';
import { checksumEthAddress } from '../src/utils/ethereumAddress';
import * as txParser from '../src/utils/txParser';
import { decodeCalldata } from '../src/utils/txParser';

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

  it('shows a dash for each field over an empty array', () => {
    expect(show(permitBatch, { spender: RECIPIENT, details: [] })).toEqual([
      `Spender: ${RECIPIENT}`,
      'Amount allowance: —',
      'Approval expires: —',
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

  it('shows a dash for a field that holds no calls, and reads a fixed call', () => {
    expect(calls(callsField, { calls: [] })).toEqual(['Calls: —']);
    const fixed: Eip7730Field = {
      path: '',
      label: 'Action',
      format: 'calldata',
      params: { callee: USDT },
      value: transfer,
    };
    expect(calls(fixed, {})).toContain('  = Send');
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
    ).toEqual(['# Calls', '-', `  Contract: ${SOME_CONTRACT}`, '  Data: —']);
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

  it('keeps each Universal Router command with its arguments in one group', () => {
    expect(
      outline(
        displayDecodedCall(
          {
            kind: 'universal-router-execute',
            deadline: '1800000000',
            error: 'Commands and inputs differ in length',
            commands: [
              {
                index: 0,
                command: '0x0b',
                name: 'Wrap ETH',
                allowRevert: true,
                args: [
                  { name: 'recipient', type: 'address', value: RECIPIENT },
                ],
              },
              {
                index: 1,
                command: '0x21',
                name: 'Unknown',
                allowRevert: false,
                args: [],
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
      `  recipient (address): ${RECIPIENT}`,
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
              commands: [
                {
                  index: 0,
                  command: '0x08',
                  name: 'V2 Swap Exact In',
                  allowRevert: false,
                  args: [],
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
      '  Data: —',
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
    expect(decode.mock.calls).toEqual([[data]]);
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
    expect(decode.mock.calls).toEqual([[data], [safeCall]]);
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
      const decoded = [[inner], [inner], [transfer]];
      expect(decode.mock.calls).toEqual(decoded);
      decode.mockClear();
      readSlices([MULTI_SEND_1_4_1]);
      expect(outlineAt(await describeInnerCalls(nodes), '')).toEqual(expected);
      expect(decode.mock.calls).toEqual(decoded);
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
      jest.spyOn(txParser, 'decodeCalldata').mockImplementation(data =>
        data === dirty
          ? {
              kind: 'contract-call',
              selector: clean.slice(0, 10),
              functionName: 'lock',
              signature: 'lock(uint8,address)',
              args: [{ name: 'level', type: 'uint8', value: '261' }],
            }
          : decode(data),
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
