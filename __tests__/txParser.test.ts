import { RLP } from '@ethereumjs/rlp';
import {
  checksumAddress,
  decodeAbiParameters,
  decodeFunctionData,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  getAddress,
  parseAbi,
  parseAbiParameters,
} from 'viem';

import {
  IDLE_COMMAND_WARNING,
  REJECTED_ACTION_WARNING,
  REJECTED_COMMAND_WARNING,
  UNKNOWN_COMMAND_WARNING,
} from '../src/constants/uniswap';

import * as abiLayout from '../src/utils/abiLayout';
import {
  classifyEthPayload,
  payloadTransaction,
} from '../src/utils/ethPayload';
import { decodeCalldata, formatTx, type ParsedTx } from '../src/utils/txParser';
import type {
  RouterDeployment,
  UniversalRouterKind,
} from '../src/utils/universalRouter';

import socketCalls from './fixtures/socket/calls.json';
import uniswapTxs from './fixtures/uniswap/transactions.json';

function hexToBytes(hex: string): Buffer {
  return Buffer.from(hex.replace(/^0x/, ''), 'hex');
}

function bigIntToMinBytes(n: bigint): Uint8Array {
  if (n === 0n) return new Uint8Array(0);
  const hex = n.toString(16).padStart(2, '0');
  const padded = hex.length % 2 === 0 ? hex : '0' + hex;
  return Buffer.from(padded, 'hex');
}

/** Build an EIP-155 legacy unsigned tx: RLP([nonce, gasPrice, gasLimit, to, value, data, chainId, 0, 0]) */
function buildLegacyTxHex({
  nonce = 1n,
  gasPrice = 20_000_000_000n, // 20 Gwei
  gasLimit = 21000n,
  to = '0xd3cda913deb6f4967b2ef3aa68f5a843da74c4ef',
  value = 1_000_000_000_000_000_000n, // 1 ETH
  data = new Uint8Array(0),
  chainId = 1n,
} = {}): string {
  const encoded = RLP.encode([
    bigIntToMinBytes(nonce),
    bigIntToMinBytes(gasPrice),
    bigIntToMinBytes(gasLimit),
    hexToBytes(to),
    bigIntToMinBytes(value),
    data,
    bigIntToMinBytes(chainId),
    new Uint8Array(0),
    new Uint8Array(0),
  ]);
  return Buffer.from(encoded).toString('hex');
}

/** Build an EIP-2930 tx: 0x01 || RLP([chainId, nonce, gasPrice, gasLimit, to, value, data, accessList]) */
function buildEIP2930TxHex({
  chainId = 1n,
  nonce = 2n,
  gasPrice = 15_000_000_000n, // 15 Gwei
  gasLimit = 30000n,
  to = '0xd3cda913deb6f4967b2ef3aa68f5a843da74c4ef',
  value = 500_000_000_000_000_000n, // 0.5 ETH
  data = new Uint8Array(0),
  accessList = [],
} = {}): string {
  const rlp = RLP.encode([
    bigIntToMinBytes(chainId),
    bigIntToMinBytes(nonce),
    bigIntToMinBytes(gasPrice),
    bigIntToMinBytes(gasLimit),
    hexToBytes(to),
    bigIntToMinBytes(value),
    data,
    accessList,
  ]);
  const bytes = new Uint8Array(1 + rlp.length);
  bytes[0] = 0x01;
  bytes.set(rlp, 1);
  return Buffer.from(bytes).toString('hex');
}

function buildEIP1559TxHex({
  chainId = 1n,
  nonce = 0n,
  maxPriorityFeePerGas = 1_000_000_000n,
  maxFeePerGas = 20_000_000_000n,
  gasLimit = 21000n,
  to = '0x0000000000000000000000000000000000000001',
  value = 1n,
  data = new Uint8Array(0),
  accessList = [],
} = {}): string {
  const rlp = RLP.encode([
    bigIntToMinBytes(chainId),
    bigIntToMinBytes(nonce),
    bigIntToMinBytes(maxPriorityFeePerGas),
    bigIntToMinBytes(maxFeePerGas),
    bigIntToMinBytes(gasLimit),
    hexToBytes(to),
    bigIntToMinBytes(value),
    data,
    accessList,
  ]);
  const bytes = new Uint8Array(1 + rlp.length);
  bytes[0] = 0x02;
  bytes.set(rlp, 1);
  return Buffer.from(bytes).toString('hex');
}

/** The review's text for a request the classification accepts as a transaction. */
function reviewedTx(
  hex: string,
  dataType: number,
  symbol?: string,
): ParsedTx | undefined {
  const tx = payloadTransaction(classifyEthPayload(hex, dataType));
  return tx && formatTx(tx, symbol);
}

describe('formatTx', () => {
  describe('legacy (dataType=1, no type prefix)', () => {
    it('parses to address', () => {
      const hex = buildLegacyTxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.to).toBe('0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef');
    });

    it('parses value as ETH string', () => {
      const hex = buildLegacyTxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.value).toBe('1 ETH');
    });

    it('parses valueWei as decimal string', () => {
      const hex = buildLegacyTxHex({ value: 1_000_000_000_000_000_000n });
      const tx = reviewedTx(hex, 1);
      expect(tx?.valueWei).toBe('1000000000000000000');
    });

    it('parses valueWei as "0" for zero value', () => {
      const hex = buildLegacyTxHex({ value: 0n });
      const tx = reviewedTx(hex, 1);
      expect(tx?.valueWei).toBe('0');
    });

    it('parses fees as legacy kind', () => {
      const hex = buildLegacyTxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.fees.kind).toBe('legacy');
      if (tx?.fees.kind === 'legacy') {
        expect(tx.fees.gasPrice).toMatch(/Gwei/);
        expect(tx.fees.gasLimit).toBe('21000');
      }
    });

    it('handles contract creation and zero gas price', () => {
      const hex = buildLegacyTxHex({
        gasPrice: 0n,
        to: '0x',
      });
      const tx = reviewedTx(hex, 1);
      expect(tx?.to).toBeUndefined();
      expect(tx?.fees.kind).toBe('legacy');
      if (tx?.fees.kind === 'legacy') {
        expect(tx.fees.gasPrice).toBe('0');
      }
    });
  });

  describe('EIP-2930 (dataType=1, 0x01 prefix)', () => {
    it('parses to address', () => {
      const hex = buildEIP2930TxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.to).toBe('0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef');
    });

    it('parses value as ETH string', () => {
      const hex = buildEIP2930TxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.value).toMatch(/ETH/);
    });

    it('parses valueWei as decimal string', () => {
      const hex = buildEIP2930TxHex({ value: 500_000_000_000_000_000n });
      const tx = reviewedTx(hex, 1);
      expect(tx?.valueWei).toBe('500000000000000000');
    });

    it('parses fees as legacy kind (gasPrice)', () => {
      const hex = buildEIP2930TxHex();
      const tx = reviewedTx(hex, 1);
      expect(tx?.fees.kind).toBe('legacy');
      if (tx?.fees.kind === 'legacy') {
        expect(tx.fees.gasPrice).toMatch(/Gwei/);
        expect(tx.fees.gasLimit).toBe('30000');
      }
    });
  });

  describe('EIP-2930 encoded as ERC-4527 typed transaction (dataType=4, 0x01 prefix)', () => {
    it('parses to address', () => {
      const hex = buildEIP2930TxHex();
      const tx = reviewedTx(hex, 4);
      expect(tx?.to).toBe('0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef');
    });

    it('parses fees as legacy kind (gasPrice)', () => {
      const hex = buildEIP2930TxHex();
      const tx = reviewedTx(hex, 4);
      expect(tx?.fees.kind).toBe('legacy');
      if (tx?.fees.kind === 'legacy') {
        expect(tx.fees.gasPrice).toMatch(/Gwei/);
        expect(tx.fees.gasLimit).toBe('30000');
      }
    });
  });

  describe('EIP-1559 (dataType=4, 0x02 prefix)', () => {
    it('parses a valid type-2 transaction with an empty access list', () => {
      const tx = reviewedTx(buildEIP1559TxHex(), 4);
      expect(tx?.to).toBe('0x0000000000000000000000000000000000000001');
      expect(tx?.value).toBe('1 wei');
      expect(tx?.valueWei).toBe('1');
      expect(tx?.data).toBeUndefined();
      expect(tx?.fees.kind).toBe('eip1559');
      if (tx?.fees.kind === 'eip1559') {
        expect(tx.fees.gasLimit).toBe('21000');
      }
    });
  });

  describe('nativeCurrencySymbol param', () => {
    it('uses custom symbol in value for legacy tx', () => {
      const hex = buildLegacyTxHex({ value: 1_000_000_000_000_000_000n });
      const tx = reviewedTx(hex, 1, 'BNB');
      expect(tx?.value).toBe('1 BNB');
    });

    it('uses custom symbol in value for EIP-1559 tx', () => {
      const hex = buildEIP1559TxHex({ value: 1_000_000_000_000_000_000n });
      const tx = reviewedTx(hex, 4, 'POL');
      expect(tx?.value).toBe('1 POL');
    });

    it('uses custom symbol in value for EIP-2930 tx', () => {
      const hex = buildEIP2930TxHex({ value: 1_000_000_000_000_000_000n });
      const tx = reviewedTx(hex, 1, 'AVAX');
      expect(tx?.value).toBe('1 AVAX');
    });

    it('uses custom symbol in value for dataType=4 EIP-2930 tx', () => {
      const hex = buildEIP2930TxHex({ value: 1_000_000_000_000_000_000n });
      const tx = reviewedTx(hex, 4, 'AVAX');
      expect(tx?.value).toBe('1 AVAX');
    });
  });
});

describe('decodeCalldata', () => {
  const RECIPIENT = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
  const SPENDER = '0x1111111111111111111111111111111111111111';
  const FROM = '0x2222222222222222222222222222222222222222';

  const TRANSFER_HEX =
    '0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000f4240';
  const APPROVE_UNLIMITED_HEX =
    '0x095ea7b30000000000000000000000001111111111111111111111111111111111111111ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
  const TRANSFER_FROM_HEX =
    '0x23b872dd0000000000000000000000002222222222222222222222222222222222222222000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000001f4';
  const SET_APPROVAL_FOR_ALL_HEX =
    '0xa22cb46500000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000000000000001';

  it('decodes ERC-20 transfer', () => {
    const result = decodeCalldata(TRANSFER_HEX);
    expect(result).toEqual({
      kind: 'erc20-transfer',
      to: RECIPIENT,
      amount: 1000000n,
    });
  });

  it('decodes ERC-20 transferFrom', () => {
    const result = decodeCalldata(TRANSFER_FROM_HEX);
    expect(result).toEqual({
      kind: 'erc20-transferFrom',
      from: FROM,
      to: RECIPIENT,
      amount: 500n,
    });
  });

  it('decodes ERC-20 approve with unlimited allowance', () => {
    const result = decodeCalldata(APPROVE_UNLIMITED_HEX);
    expect(result).toEqual({
      kind: 'erc20-approve',
      spender: SPENDER,
      amount: 2n ** 256n - 1n,
    });
  });

  it('returns unknown-call with raw selector for unrecognised calldata', () => {
    const result = decodeCalldata('0xdeadbeef' + '00'.repeat(32));
    expect(result).toEqual({ kind: 'unknown-call', selector: '0xdeadbeef' });
  });

  it('decodes generic selector-map calls', () => {
    const result = decodeCalldata('0xd0e30db0');
    expect(result).toEqual({
      kind: 'contract-call',
      selector: '0xd0e30db0',
      functionName: 'deposit',
      signature: 'deposit()',
      args: [],
    });
  });

  it('decodes a call with no arguments whatever bytes follow its selector', () => {
    for (const data of ['0xd0e30db0ab', `0xd0e30db0${'ab'.repeat(31)}`]) {
      expect(decodeCalldata(data)).toMatchObject({
        kind: 'contract-call',
        signature: 'deposit()',
        args: [],
      });
    }
  });

  it('decodes NFT setApprovalForAll and flags approving calls as high-risk', () => {
    const result = decodeCalldata(SET_APPROVAL_FOR_ALL_HEX);
    expect(result).toEqual({
      kind: 'contract-call',
      selector: '0xa22cb465',
      functionName: 'setApprovalForAll',
      signature: 'setApprovalForAll(address,bool)',
      args: [
        { name: 'operator', type: 'address', value: SPENDER },
        { name: 'approved', type: 'bool', value: 'true' },
      ],
      highRisk: true,
      risk: 'Operator can move all NFTs from this collection',
    });
  });

  it('does not flag NFT setApprovalForAll revocations as high-risk', () => {
    const revokeHex =
      '0xa22cb46500000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000000000000000';
    const result = decodeCalldata(revokeHex);
    expect(result).toMatchObject({
      kind: 'contract-call',
      functionName: 'setApprovalForAll',
      args: [
        { name: 'operator', type: 'address', value: SPENDER },
        { name: 'approved', type: 'bool', value: 'false' },
      ],
    });
    expect(result).not.toMatchObject({ highRisk: true });
  });

  it('shows NFT setApprovalForAll with an approval other than 0 and 1 as written', () => {
    expect(decodeCalldata(`${SET_APPROVAL_FOR_ALL_HEX.slice(0, -1)}2`)).toEqual(
      {
        kind: 'misencoded-call',
        selector: '0xa22cb465',
        misencoded: 'value',
      },
    );
  });

  it('formats array arguments in generic selector-map calls', () => {
    const data = encodeFunctionData({
      abi: parseAbi([
        'function calculateMerkleRoot(bytes32[] proof,uint256 leafIndex,bytes32 leaf)',
      ]),
      functionName: 'calculateMerkleRoot',
      args: [
        [
          '0x1111111111111111111111111111111111111111111111111111111111111111',
          '0x2222222222222222222222222222222222222222222222222222222222222222',
        ],
        3n,
        '0x3333333333333333333333333333333333333333333333333333333333333333',
      ],
    });
    const result = decodeCalldata(data);
    expect(result).toMatchObject({
      kind: 'contract-call',
      selector: '0x007436d3',
      functionName: 'calculateMerkleRoot',
    });
    if (result?.kind === 'contract-call') {
      expect(result.args).toEqual([
        {
          name: 'proof',
          type: 'bytes32[]',
          value:
            '["0x1111111111111111111111111111111111111111111111111111111111111111","0x2222222222222222222222222222222222222222222222222222222222222222"]',
        },
        { name: 'path', type: 'uint256', value: '3' },
        {
          name: 'item',
          type: 'bytes32',
          value:
            '0x3333333333333333333333333333333333333333333333333333333333333333',
        },
      ]);
    }
  });

  it('shows a known selector whose arguments the data cuts short as written', () => {
    expect(decodeCalldata('0xa22cb465')).toEqual({
      kind: 'misencoded-call',
      selector: '0xa22cb465',
      misencoded: 'layout',
    });
    expect(decodeCalldata(TRANSFER_HEX.slice(0, -2))).toEqual({
      kind: 'misencoded-call',
      selector: '0xa9059cbb',
      misencoded: 'layout',
    });
  });

  it('still decodes a call with bytes after its arguments', () => {
    expect(decodeCalldata(`${TRANSFER_HEX}deadbeef`)).toEqual({
      kind: 'erc20-transfer',
      to: RECIPIENT,
      amount: 1000000n,
    });
    const multicall = encodeFunctionData({
      abi: parseAbi(['function multicall(bytes[] data)']),
      args: [[TRANSFER_HEX]],
    });
    expect(decodeCalldata(`${multicall}00`)).toMatchObject({
      kind: 'contract-call',
      signature: 'multicall(bytes[])',
      args: [{ name: 'data', value: JSON.stringify([TRANSFER_HEX]) }],
    });
  });

  it('returns null for empty calldata', () => {
    expect(decodeCalldata('0x')).toBeNull();
    expect(decodeCalldata('')).toBeNull();
  });

  it('decodes Uniswap Universal Router execute commands individually', () => {
    const swapInput = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
      ),
      [
        RECIPIENT,
        1000000n,
        990000n,
        [
          '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          '0x6b175474e89094c44da98b954eedeac495271d0f',
        ],
        true,
      ],
    );
    const transferInput = encodeAbiParameters(
      parseAbiParameters('address token, address recipient, uint256 value'),
      ['0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48', RECIPIENT, 1000000n],
    );
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x0805', [swapInput, transferInput], 1712345678n],
    });

    expect(decodeCalldata(data)).toEqual({
      kind: 'universal-router-execute',
      deployment: { status: 'unlisted', kind: null },
      deadline: '1712345678',
      commands: [
        {
          index: 0,
          command: '0x08',
          name: 'V2 Swap Exact In',
          allowRevert: false,
          detail: {
            kind: 'swap',
            pool: 'V2',
            exactOut: false,
            recipient: RECIPIENT,
            amount: 1000000n,
            limit: 990000n,
            path: [
              '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
              '0x6B175474E89094C44Da98b954EedeAC495271d0F',
            ],
            fees: [],
            payerIsUser: true,
            minHopPrices: [],
          },
        },
        {
          index: 1,
          command: '0x05',
          name: 'Transfer',
          allowRevert: false,
          detail: {
            kind: 'transfer',
            token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
            recipient: RECIPIENT,
            value: 1000000n,
          },
        },
      ],
    });
  });

  describe('a Universal Router command input it cannot decode', () => {
    const execute = (input: string, command = '0x08') =>
      encodeFunctionData({
        abi: parseAbi([
          'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
        ]),
        functionName: 'execute',
        args: [command as `0x${string}`, [input as `0x${string}`], 1712345678n],
      });
    const swapInput = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
      ),
      [RECIPIENT, 1n, 2n, [SPENDER, FROM], true],
    );
    const words = swapInput.slice(2).match(/.{64}/g)!;
    const V3_PATH = encodePacked(
      ['address', 'uint24', 'address'],
      [SPENDER, 3000, FROM],
    );
    const commandOf = (
      input: string,
      command?: string,
      target?: { chainId: number; contract: string },
    ) => {
      const decoded = decodeCalldata(execute(input, command), target);
      if (decoded?.kind !== 'universal-router-execute') {
        throw new Error('not a router call');
      }
      return decoded.commands[0];
    };

    it('keeps an input the data cuts short visible, as written', () => {
      expect(commandOf('0xdeadbeef')).toEqual({
        index: 0,
        command: '0x08',
        name: 'V2 Swap Exact In',
        allowRevert: false,
        rawInput: '0xdeadbeef',
        misencoded: 'layout',
      });
    });

    it('keeps an input whose path starts inside its head visible, as written', () => {
      const inHead = `0x${[
        ...words.slice(0, 3),
        (2 * 32).toString(16).padStart(64, '0'),
        ...words.slice(4),
      ].join('')}`;
      expect(commandOf(inHead)).toEqual(
        expect.objectContaining({
          rawInput: inHead,
          misencoded: 'layout',
        }),
      );
      expect(commandOf(inHead).error).toBeUndefined();
    });

    it('keeps an input whose payerIsUser is neither 0 nor 1 visible, as written', () => {
      const notBool = `0x${[
        ...words.slice(0, 4),
        '2'.padStart(64, '0'),
        ...words.slice(5),
      ].join('')}`;
      expect(commandOf(notBool)).toEqual(
        expect.objectContaining({
          rawInput: notBool,
          misencoded: 'value',
        }),
      );
      expect(commandOf(notBool).error).toBeUndefined();
    });

    it('keeps an input whose recipient or path address has a top byte set visible, as written', () => {
      const topByte = (address: string) => `01${'00'.repeat(11)}${address}`;
      for (const at of [0, 7]) {
        const dirty = `0x${words
          .map((w, i) => (i === at ? topByte(w.slice(24)) : w))
          .join('')}`;
        expect(
          decodeAbiParameters(
            parseAbiParameters(
              'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
            ),
            dirty as `0x${string}`,
          ),
        ).toEqual([RECIPIENT, 1n, 2n, [SPENDER, FROM], true]);
        expect(commandOf(dirty)).toEqual({
          index: 0,
          command: '0x08',
          name: 'V2 Swap Exact In',
          allowRevert: false,
          rawInput: dirty,
          misencoded: 'value',
        });
      }
    });

    it('keeps a Permit2 transfer whose uint160 amount runs past 160 bits visible, as written', () => {
      const types = parseAbiParameters(
        'address token, address recipient, uint160 amount',
      );
      const input = encodeAbiParameters(types, [SPENDER, RECIPIENT, 5n]);
      expect(commandOf(input, '0x02').detail).toEqual({
        kind: 'permit2-transfer',
        token: SPENDER,
        recipient: RECIPIENT,
        amount: 5n,
      });
      const past = `${input.slice(0, 2 + 2 * 64)}${(2n ** 160n + 5n)
        .toString(16)
        .padStart(64, '0')}`;
      expect(decodeAbiParameters(types, past as `0x${string}`)[2]).toBe(
        2n ** 160n + 5n,
      );
      expect(commandOf(past, '0x02')).toEqual({
        index: 0,
        command: '0x02',
        name: 'Permit2 Transfer From',
        allowRevert: false,
        rawInput: past,
        misencoded: 'value',
      });
    });

    // A router before 2.1 reads five parameters, so a sixth leaves the path where it was.
    it.each([
      ['0x08', 'V2', false, 'address[] path', [SPENDER, FROM], [SPENDER, FROM]],
      ['0x00', 'V3', false, 'bytes path', V3_PATH, [SPENDER, FROM]],
      ['0x01', 'V3', true, 'bytes path', V3_PATH, [FROM, SPENDER]],
    ] as const)(
      'decodes a %s input with a sixth parameter as the router reads it',
      (command, pool, exactOut, pathType, path, tokens) => {
        const input = encodeAbiParameters(
          parseAbiParameters(
            `address, uint256, uint256, ${pathType}, bool, uint256[]`,
          ),
          [RECIPIENT, 1n, 2n, path, true, [3n, 4n]] as never,
        );
        const five = parseAbiParameters(
          `address, uint256, uint256, ${pathType}, bool`,
        );
        expect(decodeAbiParameters(five, input)).toEqual([
          RECIPIENT,
          1n,
          2n,
          path,
          true,
        ]);
        const decoded = commandOf(input, command, ROUTERS.V2);
        expect(decoded.rawInput).toBeUndefined();
        expect(decoded.misencoded).toBeUndefined();
        expect(decoded.detail).toEqual({
          kind: 'swap',
          pool,
          exactOut,
          recipient: RECIPIENT,
          amount: 1n,
          limit: 2n,
          path: tokens,
          fees: pool === 'V3' ? [3000] : [],
          payerIsUser: true,
          minHopPrices: [],
        });
      },
    );

    it('says it could not decode an input decodeArgs leaves undecoded without a warning', () => {
      const actual = abiLayout.decodeArgs;
      const layout = jest
        .spyOn(abiLayout, 'decodeArgs')
        .mockImplementation((params, data) =>
          data === swapInput
            ? { values: null, misencoded: false }
            : actual(params, data),
        );
      try {
        expect(commandOf(swapInput)).toEqual({
          index: 0,
          command: '0x08',
          name: 'V2 Swap Exact In',
          allowRevert: false,
          rawInput: swapInput,
          error: 'Could not decode command input',
        });
      } finally {
        layout.mockRestore();
      }
    });

    // A router of each mask, with and without hop prices.
    it.each([
      ['V1', false],
      ['V1_2_V2Support', false],
      ['V2', false],
      ['V2_1_2', true],
      ['V2_3_1', true],
    ] as const)(
      'keeps a swap input the %s router refuses as written, under its reason',
      (kind, hopPrices) => {
        const target = ROUTERS[kind];
        const clean = hopPrices
          ? encodeAbiParameters(
              parseAbiParameters(
                'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser, uint256[] minHopPriceX36',
              ),
              [RECIPIENT, 1n, 2n, [SPENDER, FROM], true, [7n]],
            )
          : swapInput;
        expect(commandOf(clean, '0x08', target).detail).toMatchObject({
          pool: 'V2',
          payerIsUser: true,
          minHopPrices: hopPrices ? [7n] : [],
        });
        const head = clean.slice(2).match(/.{64}/g)!;
        const notBool = `0x${[
          ...head.slice(0, 4),
          '2'.padStart(64, '0'),
          ...head.slice(5),
        ].join('')}`;
        const cut = clean.slice(0, -64);
        for (const [input, misencoded] of [
          [notBool, 'value'],
          [cut, 'layout'],
        ] as const) {
          expect(commandOf(input, '0x88', target)).toEqual({
            index: 0,
            command: '0x08',
            name: 'V2 Swap Exact In',
            allowRevert: true,
            rawInput: input,
            misencoded,
          });
        }
      },
    );

    it.each(['V1', 'V2', 'V2_1_2'] as const)(
      'keeps a wrap input the %s router refuses as written, under its reason',
      kind => {
        const dirty = `0x${'ff'.repeat(12)}${RECIPIENT.slice(
          2,
        ).toLowerCase()}${'00'.repeat(31)}01`;
        expect(commandOf(dirty, '0x0b', ROUTERS[kind])).toEqual({
          index: 0,
          command: '0x0b',
          name: 'Wrap ETH',
          allowRevert: false,
          rawInput: dirty,
          misencoded: 'value',
        });
      },
    );
  });

  it('keeps unsupported Universal Router commands visible', () => {
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x0a', ['0x1234'], 1712345678n],
    });

    expect(decodeCalldata(data)).toMatchObject({
      kind: 'universal-router-execute',
      commands: [
        {
          command: '0x0a',
          name: 'Permit2 Permit',
          rawInput: '0x1234',
          error: 'Unsupported command input',
        },
      ],
    });
  });

  it('keeps unknown Universal Router commands visible', () => {
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x1f', ['0x1234'], 1712345678n],
    });

    expect(decodeCalldata(data)).toMatchObject({
      kind: 'universal-router-execute',
      commands: [
        {
          command: '0x1f',
          name: 'Unknown command 0x1f',
          rawInput: '0x1234',
          warning: UNKNOWN_COMMAND_WARNING,
        },
      ],
    });
  });

  it('shows Universal Router allow-revert flags', () => {
    const input = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser',
      ),
      [
        RECIPIENT,
        1000000n,
        990000n,
        [
          '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          '0x6b175474e89094c44da98b954eedeac495271d0f',
        ],
        true,
      ],
    );
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x88', [input], 1712345678n],
    });

    expect(decodeCalldata(data)).toMatchObject({
      kind: 'universal-router-execute',
      commands: [{ command: '0x08', allowRevert: true }],
    });
  });

  it('returns a Universal Router count mismatch error', () => {
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x0805', ['0x1234'], 1712345678n],
    });

    expect(decodeCalldata(data)).toEqual({
      kind: 'universal-router-execute',
      deployment: { status: 'unlisted', kind: null },
      deadline: '1712345678',
      commands: [],
      error: 'Command count 2 does not match input count 1',
    });
  });

  it('formatTx carries the calldata of an ERC-20 transfer in a legacy tx', () => {
    const toContract = Buffer.from(
      'a0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      'hex',
    );
    const calldata = Buffer.from(TRANSFER_HEX.replace('0x', ''), 'hex');
    const encoded = RLP.encode([
      Buffer.from([0x01]), // nonce
      Buffer.from([0x09, 0xc4]), // gasPrice
      Buffer.from([0x52, 0x08]), // gasLimit
      toContract,
      Buffer.alloc(0), // value = 0
      calldata,
      Buffer.from([0x01]), // chainId
      Buffer.alloc(0),
      Buffer.alloc(0),
    ]);
    const tx = reviewedTx(Buffer.from(encoded).toString('hex'), 1);
    expect(tx?.data).toBe(TRANSFER_HEX.toLowerCase());
    expect(decodeCalldata(tx!.data!)).toEqual({
      kind: 'erc20-transfer',
      to: RECIPIENT,
      amount: 1000000n,
    });
  });
});

describe('decodeCalldata on data that is not whole bytes', () => {
  it('decodes nothing rather than shifting every argument', () => {
    const transfer =
      '0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000f4240';
    expect(decodeCalldata(transfer)).not.toBeNull();
    expect(decodeCalldata(transfer.slice(0, -1))).toBeNull();
  });
});

describe('decodeCalldata on a Socket Gateway call', () => {
  const GATEWAY = '0x3a23f943181408eac424116af7b7790c94cb97a5';
  const decode = (label: keyof typeof socketCalls, input?: string) => {
    const call = socketCalls[label];
    return decodeCalldata(input ?? call.input, {
      chainId: call.chainId,
      contract: GATEWAY,
    });
  };

  it('decodes the controller call, its fee and the route it runs', () => {
    expect(decode('eth-issue-example')).toEqual({
      kind: 'socket-gateway',
      signature: 'executeController((uint32,bytes))',
      args: [],
      controllers: [
        {
          id: 2,
          implementation: 'FeesTakerController',
          disabled: false,
          empty: false,
          data: expect.stringMatching(/^0x7cd5c291/),
          call: {
            signature:
              'takeFeesAndBridge((address,address,uint256,uint32,bytes))',
            args: [],
          },
          misencoded: false,
          fee: {
            recipient: '0xDA1c734b7843f18E9B1A25Bb997A45975315C001',
            token: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
            amount: 150_000_000n,
          },
          routes: [
            {
              id: 429,
              implementation: 'AcrossImplV3',
              disabled: false,
              empty: false,
              data: expect.stringMatching(/^0x792ebcb9/),
              call: {
                signature:
                  'bridgeERC20To(uint256,(address[],address[],uint256[],uint32[],uint256,bytes32))',
                args: [
                  { name: 'amount', type: 'uint256', value: '59850000000' },
                  {
                    name: 'acrossBridgeData.senderReceiverAddresses[0]',
                    type: 'address',
                    value: '0xda822774150c59441D1959A6695adbF872F02542',
                  },
                  {
                    name: 'acrossBridgeData.senderReceiverAddresses[1]',
                    type: 'address',
                    value: '0xda822774150c59441D1959A6695adbF872F02542',
                  },
                  {
                    name: 'acrossBridgeData.inputOutputTokens[0]',
                    type: 'address',
                    value: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
                  },
                  {
                    name: 'acrossBridgeData.inputOutputTokens[1]',
                    type: 'address',
                    value: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
                  },
                  {
                    name: 'acrossBridgeData.outputAmountToChainIdArray',
                    type: 'uint256[]',
                    value: '["59845803208","8453"]',
                  },
                  {
                    name: 'acrossBridgeData.quoteAndDeadlineTimeStamps',
                    type: 'uint32[]',
                    value: '[1738879811,1738901321]',
                  },
                  {
                    name: 'acrossBridgeData.bridgeFee',
                    type: 'uint256',
                    value: '4196792',
                  },
                  {
                    name: 'acrossBridgeData.metadata',
                    type: 'bytes32',
                    value: `0x${'0'.repeat(60)}0a04`,
                  },
                ],
              },
              misencoded: false,
              afterSwap: false,
              lacksBridgeAfterSwap: false,
            },
          ],
          unpaired: false,
        },
      ],
      routes: [],
      unpaired: false,
    });
  });

  it('follows a swap into the bridge route it pays, with the fee in the native coin', () => {
    const call = decode('eth-controller-swap-and-bridge');
    if (call?.kind !== 'socket-gateway') throw new Error(call?.kind);
    const [controller] = call.controllers;
    expect(controller.call?.signature).toBe(
      'takeFeeAndSwapAndBridge((address,address,uint256,uint32,bytes,uint32,bytes))',
    );
    expect(controller.fee).toEqual({
      recipient: '0x5AaFc1f252d544f744d17a4E734afd6efC47edE4',
      token: null,
      amount: 8_344_600_000_000n,
    });
    expect(
      controller.routes.map(route => [
        route.id,
        route.implementation,
        route.call?.signature,
        route.afterSwap,
      ]),
    ).toEqual([
      [
        434,
        'ZeroxV2SwapImpl',
        'performActionWithIn(address,address,uint256,bytes32,bytes)',
        false,
      ],
      [446, 'AcrossImplV3', 'bridgeAfterSwap(uint256,bytes)', true],
    ]);
  });

  it('reads the first four bytes as a route ID when they name no gateway function', () => {
    const call = decode('eth-fallback-446-bridgeNativeTo');
    expect(call).toMatchObject({
      kind: 'socket-gateway',
      signature: null,
      controllers: [],
      routes: [
        {
          id: 446,
          implementation: 'AcrossImplV3',
          call: {
            signature:
              'bridgeNativeTo(uint256,(address[],address,uint256,uint32[],uint256,uint8,uint8,bytes32,bytes))',
          },
        },
      ],
    });
    const hardcoded = decode('pol-fallback-24-hardcoded');
    expect(hardcoded).toMatchObject({
      routes: [
        {
          id: 24,
          implementation: 'OneInchImpl',
          call: {
            signature:
              'performAction(address,address,uint256,address,bytes32,bytes)',
          },
        },
      ],
    });
  });

  it('decodes executeRoute, and shows a route the table does not name as written', () => {
    expect(decode('arb-executeRoute-0')).toEqual({
      kind: 'socket-gateway',
      signature: 'executeRoute(uint32,bytes)',
      args: [],
      controllers: [],
      routes: [
        {
          id: 0,
          implementation: null,
          disabled: false,
          empty: false,
          data: '0x',
          call: null,
          misencoded: false,
          afterSwap: false,
          lacksBridgeAfterSwap: false,
        },
      ],
      unpaired: false,
    });
    const call = decode('eth-executeRoutes-2023');
    expect(call).toMatchObject({
      signature: 'executeRoutes(uint32[],bytes[])',
      routes: [
        { id: 9, implementation: null, empty: true, call: null },
        { id: 17, implementation: null, empty: true, call: null },
      ],
      unpaired: false,
    });
  });

  it('shows a call whose arguments end early as written, for their layout', () => {
    const cut = socketCalls['eth-issue-example'].input.slice(0, 200);
    expect(decode('eth-issue-example', cut)).toEqual({
      kind: 'misencoded-call',
      selector: '0x37c6145a',
      misencoded: 'layout',
    });
  });

  it('reads the gateway only at its address and on a chain the table covers', () => {
    const { input } = socketCalls['eth-issue-example'];
    expect(
      decodeCalldata(input, {
        chainId: 1,
        contract: '0x3a23F943181408EAC424116Af7b7790c94Cb97a5',
      }),
    ).toMatchObject({ kind: 'socket-gateway' });
    expect(
      decodeCalldata(input, { chainId: 1, contract: `0x${'1'.repeat(40)}` }),
    ).toEqual({ kind: 'unknown-call', selector: '0x37c6145a' });
    expect(decodeCalldata(input, { chainId: 324, contract: GATEWAY })).toEqual({
      kind: 'unknown-call',
      selector: '0x37c6145a',
    });
    expect(decodeCalldata(input)).toEqual({
      kind: 'unknown-call',
      selector: '0x37c6145a',
    });
  });
});

describe('decodeCalldata on a Safe MultiSend batch', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const SOME_CONTRACT = '0x000000000000000000000000000000000000c0DE';
  const RECIPIENT = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
  const TRANSFER =
    '0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000f4240';

  const packed = (operation: number, to: string, value: bigint, data: string) =>
    encodePacked(
      ['uint8', 'address', 'uint256', 'uint256', 'bytes'],
      [
        operation,
        to as `0x${string}`,
        value,
        BigInt((data.length - 2) / 2),
        data as `0x${string}`,
      ],
    ).slice(2);
  const multiSend = (transactions: string) =>
    encodeFunctionData({
      abi: parseAbi(['function multiSend(bytes transactions)']),
      args: [`0x${transactions}`],
    });

  it('splits the batch into its calls', () => {
    const data = multiSend(
      packed(0, USDC, 0n, TRANSFER) +
        packed(1, SOME_CONTRACT, 0n, '0xdeadbeef') +
        packed(0, RECIPIENT.toLowerCase(), 10n ** 18n, '0x'),
    );
    expect(decodeCalldata(data)).toEqual({
      kind: 'multi-send',
      calls: [
        { operation: 'call', to: USDC, value: 0n, data: TRANSFER },
        {
          operation: 'delegatecall',
          to: SOME_CONTRACT,
          value: 0n,
          data: '0xdeadbeef',
        },
        { operation: 'call', to: RECIPIENT, value: 10n ** 18n, data: '0x' },
      ],
    });
  });

  it('splits the batch where subarray returns a plain Uint8Array, as on Hermes', () => {
    const subarray = jest
      .spyOn(Buffer.prototype, 'subarray')
      .mockImplementation(function (this: Buffer, ...args: unknown[]) {
        const [start, end] = args as [number?, number?];
        return new Uint8Array(
          this.buffer,
          this.byteOffset,
          this.length,
        ).subarray(start, end) as Buffer;
      });
    try {
      expect(decodeCalldata(multiSend(packed(0, USDC, 7n, TRANSFER)))).toEqual({
        kind: 'multi-send',
        calls: [{ operation: 'call', to: USDC, value: 7n, data: TRANSFER }],
      });
    } finally {
      subarray.mockRestore();
    }
  });

  it('decodes an empty batch to no calls', () => {
    expect(decodeCalldata(multiSend(''))).toEqual({
      kind: 'multi-send',
      calls: [],
    });
  });

  it('keeps a batch that does not split into whole calls as written', () => {
    const first = packed(0, USDC, 0n, TRANSFER);
    expect(decodeCalldata(multiSend(`${first}00`))).toEqual({
      kind: 'multi-send',
      calls: [],
      malformed: {
        error: 'The batch ends inside call 2',
        rawInput: `0x${first}00`,
      },
    });
    expect(decodeCalldata(multiSend(first.slice(0, -2)))).toMatchObject({
      calls: [],
      malformed: { error: 'The batch ends inside call 1' },
    });
  });

  it('refuses an operation other than call and delegate call', () => {
    expect(
      decodeCalldata(multiSend(packed(2, USDC, 0n, TRANSFER))),
    ).toMatchObject({
      calls: [],
      malformed: { error: 'Call 1 has an unknown operation (2)' },
    });
  });

  it('shows a batch whose bytes are not laid out as an encoder writes them as written', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    for (const data of [
      `0x8d80ff0a${'ff'.repeat(32)}`,
      `0x8d80ff0a${word(0)}${word(0)}`,
    ]) {
      expect(decodeCalldata(data)).toEqual({
        kind: 'misencoded-call',
        selector: '0x8d80ff0a',
        misencoded: 'layout',
      });
    }
  });

  it('shows a batch decodeArgs leaves undecoded without a warning as an unknown call', () => {
    const layout = jest
      .spyOn(abiLayout, 'decodeArgs')
      .mockReturnValueOnce({ values: null, misencoded: false });
    try {
      expect(decodeCalldata(multiSend(packed(0, USDC, 0n, TRANSFER)))).toEqual({
        kind: 'unknown-call',
        selector: '0x8d80ff0a',
      });
    } finally {
      layout.mockRestore();
    }
  });

  it('splits a batch that starts a word after the head', () => {
    const word = (n: number) => n.toString(16).padStart(64, '0');
    const data = multiSend(packed(0, USDC, 0n, TRANSFER));
    const late = `0x8d80ff0a${word(64)}${word(0)}${data.slice(74)}`;
    expect(decodeCalldata(late)).toEqual(decodeCalldata(data));
    expect(decodeCalldata(late)).toMatchObject({
      kind: 'multi-send',
      calls: [{ to: USDC, data: TRANSFER }],
    });
  });
});

describe('decodeCalldata on a Safe execTransaction', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const RECIPIENT = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
  const ZERO = '0x0000000000000000000000000000000000000000';
  const SIGNATURES = `0x${'11'.repeat(65)}` as const;
  const exec = (operation: number, data: `0x${string}` = '0xdeadbeef') =>
    encodeFunctionData({
      abi: parseAbi([
        'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)',
      ]),
      args: [
        USDC,
        5n,
        data,
        operation,
        1n,
        2n,
        3n,
        ZERO,
        RECIPIENT,
        SIGNATURES,
      ],
    });

  it('decodes the transaction a Safe executes', () => {
    expect(decodeCalldata(exec(0))).toEqual({
      kind: 'safe-exec-transaction',
      to: USDC,
      value: 5n,
      data: '0xdeadbeef',
      operation: 'call',
      safeTxGas: 1n,
      baseGas: 2n,
      gasPrice: 3n,
      gasToken: ZERO,
      refundReceiver: RECIPIENT,
      signatures: SIGNATURES,
    });
    expect(decodeCalldata(exec(1))).toMatchObject({
      kind: 'safe-exec-transaction',
      operation: 'delegatecall',
    });
  });

  it('lists an operation other than call and delegate call as written', () => {
    expect(decodeCalldata(exec(2))).toMatchObject({
      kind: 'contract-call',
      functionName: 'execTransaction',
    });
  });

  it('shows a Safe transaction whose data and signatures share bytes as written', () => {
    const data = exec(0);
    const words = data.slice(10).match(/.{64}/g)!;
    const shared = `${data.slice(0, 10)}${[
      ...words.slice(0, 9),
      words[2],
      ...words.slice(10),
    ].join('')}`;
    expect(decodeCalldata(shared)).toEqual({
      kind: 'misencoded-call',
      selector: '0x6a761202',
      misencoded: 'layout',
    });
  });

  it('decodes a Safe transaction with a zero word between its empty data and its signatures', () => {
    const data = exec(0, '0x');
    const words = data.slice(10).match(/.{64}/g)!;
    const gapped = `${data.slice(0, 10)}${[
      ...words.slice(0, 9),
      (12 * 32).toString(16).padStart(64, '0'),
      words[10],
      '0'.repeat(64),
      ...words.slice(11),
    ].join('')}`;
    expect(decodeCalldata(gapped)).toEqual(decodeCalldata(data));
    expect(decodeCalldata(gapped)).toMatchObject({
      kind: 'safe-exec-transaction',
      data: '0x',
      signatures: SIGNATURES,
    });
  });

  it('shows a Safe transaction whose operation no encoder writes as written', () => {
    const data = exec(0);
    const words = data.slice(10).match(/.{64}/g)!;
    const operation = `${data.slice(0, 10)}${[
      ...words.slice(0, 3),
      (2n ** 64n + 1n).toString(16).padStart(64, '0'),
      ...words.slice(4),
    ].join('')}`;
    expect(decodeCalldata(operation)).toEqual({
      kind: 'misencoded-call',
      selector: '0x6a761202',
      misencoded: 'value',
    });
  });

  it('shows a Safe transaction whose operation or callee has a word coder v2 refuses as written', () => {
    const data = exec(0);
    const words = data.slice(10).match(/.{64}/g)!;
    for (const [at, dirty] of [
      [3, (0x100).toString(16).padStart(64, '0')],
      [0, `ff${words[0].slice(2)}`],
    ] as const) {
      const dirtied = `${data.slice(0, 10)}${words
        .map((w, i) => (i === at ? dirty : w))
        .join('')}`;
      expect(decodeCalldata(dirtied)).toEqual({
        kind: 'misencoded-call',
        selector: '0x6a761202',
        misencoded: 'value',
      });
    }
  });
});

describe('decodeCalldata on a word Solidity ABI coder v2 refuses', () => {
  const word = (n: number | bigint) => n.toString(16).padStart(64, '0');
  // Made up; its 20 bytes sit at the front of the word, not the end.
  const LEFT = '1234567890abcdef1234567890abcdef12345678';

  it('shows a transfer whose recipient sits in the first 20 bytes of its word as written, never as a transfer', () => {
    const data = `0xa9059cbb${LEFT}${'00'.repeat(12)}${word(1_000_000)}`;
    expect(
      decodeAbiParameters(
        parseAbiParameters('address, uint256'),
        `0x${data.slice(10)}`,
      ),
    ).toEqual([
      checksumAddress(`0x${LEFT.slice(24)}${'00'.repeat(12)}`),
      1000000n,
    ]);
    expect(decodeCalldata(data)).toEqual({
      kind: 'misencoded-call',
      selector: '0xa9059cbb',
      misencoded: 'value',
    });
    expect(
      decodeCalldata(`0xa9059cbb${'00'.repeat(12)}${LEFT}${word(1_000_000)}`),
    ).toEqual({
      kind: 'erc20-transfer',
      to: checksumAddress(`0x${LEFT}`),
      amount: 1000000n,
    });
  });

  it('shows an approve or a transferFrom with an address word coder v2 refuses as written', () => {
    const SPENDER = '1111111111111111111111111111111111111111';
    expect(
      decodeCalldata(`0x095ea7b3${'00'.repeat(11)}01${SPENDER}${word(5)}`),
    ).toEqual({
      kind: 'misencoded-call',
      selector: '0x095ea7b3',
      misencoded: 'value',
    });
    expect(
      decodeCalldata(
        `0x23b872dd${'00'.repeat(12)}${SPENDER}${'ff'.repeat(
          12,
        )}${SPENDER}${word(5)}`,
      ),
    ).toEqual({
      kind: 'misencoded-call',
      selector: '0x23b872dd',
      misencoded: 'value',
    });
  });
});

// No selector in selectors.json has the entries a case needs, so the case hands them over.
function withSelectors(
  entries: unknown[],
  run: (decode: typeof decodeCalldata) => void,
) {
  jest.isolateModules(() => {
    jest.doMock('../src/data/selectors.json', () => ({
      selectors: { '0x12345678': entries },
    }));
    run(require('../src/utils/txParser').decodeCalldata);
  });
  jest.dontMock('../src/data/selectors.json');
}
const entry = (name: string, types: string[]) => ({
  name,
  signature: `${name}(${types.join(',')})`,
  args: types.map((type, i) => ({ name: `a${i}`, type })),
});

describe('decodeCalldata on a call whose array offsets share one element', () => {
  const word = (n: number) => n.toString(16).padStart(64, '0');
  const TRANSFER =
    '0xa9059cbb000000000000000000000000d8da6bf26964af9d7eed9e03e53415d37aa9604500000000000000000000000000000000000000000000000000000000000f4240';
  const shared = (count: number, inner: string) => {
    const body = inner
      .slice(2)
      .padEnd(Math.ceil((inner.length - 2) / 64) * 64, '0');
    return `0xac9650d8${word(32)}${word(count)}${word(32 * count).repeat(
      count,
    )}${word((inner.length - 2) / 2)}${body}`;
  };

  it('shows the call as written', () => {
    expect(decodeCalldata(shared(3, TRANSFER))).toEqual({
      kind: 'misencoded-call',
      selector: '0xac9650d8',
      misencoded: 'layout',
    });
  });

  it('decodes a call whose second element starts a word late, as the contract reads it', () => {
    const APPROVE =
      '0x095ea7b30000000000000000000000001111111111111111111111111111111111111111ffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffff';
    const value = (call: string) =>
      `${word((call.length - 2) / 2)}${call
        .slice(2)
        .padEnd(Math.ceil((call.length - 2) / 64) * 64, '0')}`;
    // The first element takes a length word and three content words.
    const late = `0xac9650d8${word(32)}${word(2)}${word(64)}${word(
      64 + 4 * 32 + 32,
    )}${value(TRANSFER)}${word(0)}${value(APPROVE)}`;
    expect(decodeCalldata(late)).toMatchObject({
      kind: 'contract-call',
      signature: 'multicall(bytes[])',
      args: [{ name: 'data', value: JSON.stringify([TRANSFER, APPROVE]) }],
    });
  });

  it('stops at the first entry that refuses the layout, though a later one would read it', () => {
    const data = `0x12345678${word(32)}${word(2)}${word(64)}${word(64)}`;
    withSelectors(
      [entry('f', ['bytes[]']), entry('g', Array(4).fill('uint256'))],
      decode =>
        expect(decode(data)).toEqual({
          kind: 'misencoded-call',
          selector: '0x12345678',
          misencoded: 'layout',
        }),
    );
  });

  it('stops at the first entry that refuses a value, though a later one would read it', () => {
    withSelectors([entry('f', ['bool']), entry('g', ['uint256'])], decode =>
      expect(decode(`0x12345678${word(2)}`)).toEqual({
        kind: 'misencoded-call',
        selector: '0x12345678',
        misencoded: 'value',
      }),
    );
    for (const narrow of ['uint8', 'int8', 'address', 'bytes4']) {
      withSelectors([entry('f', [narrow]), entry('g', ['uint256'])], decode =>
        expect(decode(`0x12345678${'ff'.repeat(31)}01`)).toEqual({
          kind: 'misencoded-call',
          selector: '0x12345678',
          misencoded: 'value',
        }),
      );
    }
  });
});

describe('decodeCalldata on the entries for one selector', () => {
  const word = (n: number) => n.toString(16).padStart(64, '0');

  it('passes the bytes to the next entry when one holds a type it does not know', () => {
    withSelectors([entry('f', ['function']), entry('g', ['uint256'])], decode =>
      expect(decode(`0x12345678${word(1)}`)).toMatchObject({
        kind: 'contract-call',
        functionName: 'g',
        args: [{ name: 'a0', type: 'uint256', value: '1' }],
      }),
    );
  });

  it('names an argument the ABI leaves unnamed by its position', () => {
    withSelectors(
      [{ name: 'f', signature: 'f(uint256)', args: [{ type: 'uint256' }] }],
      decode =>
        expect(decode(`0x12345678${word(1)}`)).toMatchObject({
          kind: 'contract-call',
          functionName: 'f',
          args: [{ name: 'arg0', type: 'uint256', value: '1' }],
        }),
    );
  });
});

const ROUTER_ABI = parseAbi([
  'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
]);
const SWAP_PROXY_ABI = parseAbi([
  'function execute(address router, address token, uint256 amount, bytes commands, bytes[] inputs, uint256 deadline)',
]);
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const FEE_COLLECTOR = '0x942f9CE5D9a33a82F88D233AEb3292E680230348';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const NO_ADDRESS = '0x0000000000000000000000000000000000000000';
const CONTRACT_BALANCE = 2n ** 255n;
const UNLISTED_ROUTER: RouterDeployment = { status: 'unlisted', kind: null };
const UNPUBLISHED_BUILD: RouterDeployment = {
  status: 'unpublished-build',
  kind: null,
};
const listedRouter = (kind: UniversalRouterKind): RouterDeployment => ({
  status: 'listed',
  kind,
});

// One deployment of each kind, on a chain whose deploy file lists it.
const ROUTERS = {
  V1: { chainId: 1, contract: '0xEf1c6E67703c7BD7107eed8303Fbe6EC2554BF6B' },
  V1_2_V2Support: {
    chainId: 1,
    contract: '0x3fC91A3afd70395Cd496C647d5a6CC9D4B2b7FAD',
  },
  V1_2_NoV2Support: {
    chainId: 42161,
    contract: '0xeC8B0F7Ffe3ae75d7FfAb09429e3675bb63503e4',
  },
  V2: { chainId: 1, contract: '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af' },
  V2_NoV2V3Support: {
    chainId: 1868,
    contract: '0x4cded7edf52c8aa5259a54ec6a3ce7c6d2a455df',
  },
  V2_1_1: {
    chainId: 1,
    contract: '0x4C82D1fBFe28C977cBB58D8C7FF8FCF9F70a2cCA',
  },
  V2_1_2: {
    chainId: 1,
    contract: '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85',
  },
  V2_2_0: {
    chainId: 999,
    contract: '0xE783DE89a7F0408687f051e3E6D0BEb62719EbAd',
  },
  V2_3_1: {
    chainId: 1,
    contract: '0x0000000000f3C8B616435Bd4CF6fd1486AFD02C8',
  },
} as const;
// No Uniswap deploy file lists this address on Ethereum.
const UNLISTED = { chainId: 1, contract: FEE_COLLECTOR };
// Tempo's deploy file lists it as 2.1.1, but no source is published for the build there.
const TEMPO_BUILD = {
  chainId: 4217,
  contract: '0xFdf682F51FE81Aa4898F0AE2163d8A55c127fbC7',
};

function routerCall(commands: string, inputs: `0x${string}`[]): string {
  return encodeFunctionData({
    abi: ROUTER_ABI,
    args: [commands as `0x${string}`, inputs, 1800000000n],
  });
}

const PROBE = '0x070e0f10111415161e202122404187';
const names = (target: { chainId: number; contract: string }) => {
  const decoded = decodeCalldata(
    routerCall(PROBE, Array((PROBE.length - 2) / 2).fill('0x')),
    target,
  );
  return decoded?.kind === 'universal-router-execute'
    ? decoded.commands.map(command => command.name)
    : [];
};

describe('decodeCalldata names Universal Router commands by the deployment', () => {
  const V2_NAMES = [
    'Invalid command 0x07',
    'Balance Check ERC-20',
    'Invalid command 0x0f',
    'V4 Swap',
    'V3 Position Manager Permit',
    'V4 Position Manager Call',
    'Invalid command 0x15',
    'Invalid command 0x16',
    'Invalid command 0x1e',
    'Invalid command 0x20',
    'Execute Sub Plan',
    'Invalid command 0x22',
    'V3 Swap Exact In',
    'V3 Swap Exact Out',
    'Invalid command 0x07',
  ];
  const V2_1_NAMES = [
    'Pay Portion Full Precision',
    'Balance Check ERC-20',
    'Invalid command 0x0f',
    'V4 Swap',
    'V3 Position Manager Permit',
    'V4 Position Manager Call',
    'Invalid command 0x15',
    'Invalid command 0x16',
    'Invalid command 0x1e',
    'Invalid command 0x20',
    'Execute Sub Plan',
    'Invalid command 0x22',
    'Across V4 Deposit V3',
    'Invalid command 0x41',
    'Pay Portion Full Precision',
  ];
  const V1_2_NAMES = [
    'Invalid command 0x07',
    'Balance Check ERC-20',
    'Invalid command 0x0f',
    'Seaport 1.5',
    'LooksRare V2',
    'Empty command 0x14',
    'Owner Check ERC-721',
    'Owner Check ERC-1155',
    'Element Market',
    'Seaport 1.4',
    'Execute Sub Plan',
    'Approve ERC-20',
    'V3 Swap Exact In',
    'V3 Swap Exact Out',
    'Invalid command 0x07',
  ];

  it.each([
    [
      'V1',
      [
        'Invalid command 0x07',
        'Invalid command 0x0e',
        'Invalid command 0x0f',
        'Seaport',
        'LooksRare ERC-721',
        'LooksRare ERC-1155',
        'Owner Check ERC-721',
        'Owner Check ERC-1155',
        'Invalid command 0x1e',
        // Past the mask: 0x20 to 0x22 and 0x40 to 0x41 run as 0x00 to 0x02.
        'V3 Swap Exact In',
        'V3 Swap Exact Out',
        'Permit2 Transfer From',
        'V3 Swap Exact In',
        'V3 Swap Exact Out',
        'Invalid command 0x07',
      ],
    ],
    ['V1_2_V2Support', V1_2_NAMES],
    ['V1_2_NoV2Support', V1_2_NAMES],
    ['V2', V2_NAMES],
    ['V2_NoV2V3Support', V2_NAMES],
    ['V2_1_1', V2_1_NAMES],
    ['V2_1_2', V2_1_NAMES],
    ['V2_2_0', V2_1_NAMES],
    [
      'V2_3_1',
      [
        'Pay Portion Full Precision',
        'Balance Check ERC-20',
        'Unwrap WETH Exact',
        'V4 Swap',
        'V3 Position Manager Permit',
        'V4 Position Manager Call',
        'Resolve',
        'V4 Protocol Fee Update',
        'Invalid command 0x1e',
        'Invalid command 0x20',
        'Execute Sub Plan',
        'Invalid command 0x22',
        'Across V4 Deposit V3',
        'Invalid command 0x41',
        'Pay Portion Full Precision',
      ],
    ],
  ] as const)('%s', (kind, expected) => {
    expect(names(ROUTERS[kind])).toEqual(expected);
  });

  it('names only the commands every deployment shares at an unlisted address', () => {
    expect(names(UNLISTED)).toEqual(
      [
        '0x07',
        '0x0e',
        '0x0f',
        '0x10',
        '0x11',
        '0x14',
        '0x15',
        '0x16',
        '0x1e',
        '0x20',
        '0x21',
        '0x22',
        '0x40',
        '0x41',
        '0x07',
      ].map(byte => `Unknown command ${byte}`),
    );
    const shared = decodeCalldata(
      routerCall('0x000b8c', ['0x', '0x', '0x']),
      UNLISTED,
    );
    expect(shared).toMatchObject({
      deployment: UNLISTED_ROUTER,
      commands: [
        { command: '0x00', name: 'V3 Swap Exact In' },
        { command: '0x0b', name: 'Wrap ETH' },
        { command: '0x0c', name: 'Unwrap WETH', allowRevert: true },
      ],
    });
  });

  it('reports the byte the router runs, and why it names no command', () => {
    const decoded = (target: { chainId: number; contract: string }) =>
      decodeCalldata(routerCall('0x9f14a1', ['0x01', '0x02', '0x03']), target);
    const v1 = decoded(ROUTERS.V1);
    expect(v1).not.toHaveProperty('commands.0.error');
    expect(v1).toMatchObject({
      deployment: listedRouter('V1'),
      commands: [
        {
          command: '0x1f',
          name: 'Invalid command 0x1f',
          allowRevert: true,
          rawInput: '0x01',
          warning: REJECTED_COMMAND_WARNING,
        },
        { command: '0x14', name: 'LooksRare ERC-1155' },
        {
          command: '0x01',
          name: 'V3 Swap Exact Out',
          allowRevert: true,
          rawInput: '0x03',
          misencoded: 'layout',
        },
      ],
    });
    expect(decoded(ROUTERS.V1_2_V2Support)).toMatchObject({
      deployment: listedRouter('V1_2_V2Support'),
      commands: [
        { command: '0x1f', warning: REJECTED_COMMAND_WARNING },
        {
          command: '0x14',
          name: 'Empty command 0x14',
          rawInput: '0x02',
          warning: IDLE_COMMAND_WARNING,
        },
        { command: '0x21', name: 'Execute Sub Plan', allowRevert: true },
      ],
    });
    expect(decoded(UNLISTED)).toMatchObject({
      deployment: UNLISTED_ROUTER,
      commands: [
        { command: '0x1f', warning: UNKNOWN_COMMAND_WARNING },
        { command: '0x14', warning: UNKNOWN_COMMAND_WARNING },
        { command: '0x21', warning: UNKNOWN_COMMAND_WARNING, rawInput: '0x03' },
      ],
    });
  });

  it('names only shared commands at the build Uniswap lists at the 2.1.1 address on Tempo, and says why', () => {
    const onBase = { ...TEMPO_BUILD, chainId: 8453 };
    expect(names(TEMPO_BUILD)).toEqual(names(UNLISTED));
    expect(names(onBase)).toEqual(V2_1_NAMES);
    const plan = routerCall('0x0b', ['0x']);
    expect(decodeCalldata(plan, TEMPO_BUILD)).toMatchObject({
      deployment: UNPUBLISHED_BUILD,
    });
    expect(decodeCalldata(plan, onBase)).toMatchObject({
      deployment: listedRouter('V2_1_1'),
    });
  });

  it('reads one address by the chain it is on', () => {
    // A 1.2 router on World Chain, Uniswap's V2 router on Ethereum.
    const address = '0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D';
    expect(names({ chainId: 480, contract: address })).toEqual(V1_2_NAMES);
    expect(names({ chainId: 1, contract: address })[3]).toBe(
      'Unknown command 0x10',
    );
    expect(
      names({ chainId: 1, contract: ROUTERS.V2_1_2.contract.toLowerCase() }),
    ).toEqual(V2_1_NAMES);
  });

  it('reads an exact amount of WETH to unwrap on 2.3.1 only', () => {
    const input = encodeAbiParameters(
      parseAbiParameters('address recipient, uint256 amount'),
      [FEE_COLLECTOR, 5n],
    );
    expect(
      decodeCalldata(routerCall('0x0f', [input]), ROUTERS.V2_3_1),
    ).toMatchObject({
      commands: [
        {
          name: 'Unwrap WETH Exact',
          detail: {
            kind: 'unwrap-weth-exact',
            recipient: FEE_COLLECTOR,
            amount: 5n,
          },
        },
      ],
    });
    expect(
      decodeCalldata(routerCall('0x0f', [input]), ROUTERS.V2_1_2),
    ).toMatchObject({
      commands: [
        { name: 'Invalid command 0x0f', warning: REJECTED_COMMAND_WARNING },
      ],
    });
  });
});

describe('decodeCalldata reads swap inputs by the deployment', () => {
  const v3Input = (hops: readonly bigint[] | null) => {
    const path = encodePacked(
      ['address', 'uint24', 'address'],
      [USDC, 500, WETH],
    );
    return hops
      ? encodeAbiParameters(
          parseAbiParameters(
            'address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser, uint256[] minHopPriceX36',
          ),
          [FEE_COLLECTOR, 1000n, 900n, path, false, hops],
        )
      : encodeAbiParameters(
          parseAbiParameters(
            'address recipient, uint256 amountIn, uint256 amountOutMin, bytes path, bool payerIsUser',
          ),
          [FEE_COLLECTOR, 1000n, 900n, path, false],
        );
  };
  const swapOf = (
    input: `0x${string}`,
    target: { chainId: number; contract: string },
  ) => {
    const decoded = decodeCalldata(routerCall('0x00', [input]), target);
    return decoded?.kind === 'universal-router-execute'
      ? decoded.commands[0]
      : undefined;
  };

  it('reads the minimum hop prices only where the router reads them', () => {
    for (const kind of ['V2_1_1', 'V2_1_2', 'V2_2_0', 'V2_3_1'] as const) {
      expect(swapOf(v3Input([7n]), ROUTERS[kind])?.detail).toMatchObject({
        path: [USDC, WETH],
        fees: [500],
        minHopPrices: [7n],
      });
    }
    for (const target of [ROUTERS.V1, ROUTERS.V1_2_V2Support, ROUTERS.V2]) {
      expect(swapOf(v3Input([7n]), target)?.detail).toMatchObject({
        path: [USDC, WETH],
        minHopPrices: [],
      });
    }
    for (const target of [UNLISTED, TEMPO_BUILD]) {
      expect(swapOf(v3Input([7n]), target)?.detail).toMatchObject({
        amount: 1000n,
        minHopPrices: [],
      });
    }
  });

  it('keeps a five-parameter swap a 2.1 router cannot read as written', () => {
    const input = v3Input(null);
    // Its sixth head word is the path's length, which points back into the head.
    expect(swapOf(input, ROUTERS.V2_1_2)).toEqual({
      index: 0,
      command: '0x00',
      name: 'V3 Swap Exact In',
      allowRevert: false,
      rawInput: input,
      misencoded: 'layout',
    });
    expect(swapOf(input, ROUTERS.V2)?.detail).toMatchObject({
      amount: 1000n,
      limit: 900n,
      minHopPrices: [],
    });
  });

  it('reads the hop prices of a V2 swap', () => {
    const input = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser, uint256[] minHopPriceX36',
      ),
      [FEE_COLLECTOR, 1000n, 900n, [USDC, WETH], false, [7n]],
    );
    expect(
      decodeCalldata(routerCall('0x08', [input]), ROUTERS.V2_1_2),
    ).toMatchObject({
      commands: [{ detail: { pool: 'V2', minHopPrices: [7n] } }],
    });
  });
});

describe('decodeCalldata on a Universal Router execute without a deadline', () => {
  const NO_DEADLINE_ABI = parseAbi([
    'function execute(bytes commands, bytes[] inputs)',
  ]);
  const withoutDeadline = (commands: string, inputs: `0x${string}`[]) =>
    encodeFunctionData({
      abi: NO_DEADLINE_ABI,
      args: [commands as `0x${string}`, inputs],
    });
  const wrap = encodeAbiParameters(
    parseAbiParameters('address recipient, uint256 amount'),
    [ADDRESS_THIS, 1n],
  );

  it('reads every router as the form with a deadline does, with no deadline', () => {
    const inputs = Array((PROBE.length - 2) / 2).fill('0x');
    for (const target of [...Object.values(ROUTERS), UNLISTED, TEMPO_BUILD]) {
      const { deadline, ...rest } = decodeCalldata(
        routerCall(PROBE, inputs),
        target,
      ) as { deadline?: string };
      expect(deadline).toBe('1800000000');
      expect(
        decodeCalldata(withoutDeadline(PROBE, inputs), target),
      ).toStrictEqual(rest);
    }
  });

  it('names the commands by the table of a listed router', () => {
    const decoded = decodeCalldata(
      withoutDeadline('0x070b', ['0x', wrap]),
      ROUTERS.V2_1_2,
    );
    expect(decoded).toMatchObject({
      kind: 'universal-router-execute',
      deployment: listedRouter('V2_1_2'),
      commands: [
        { command: '0x07', name: 'Pay Portion Full Precision' },
        {
          command: '0x0b',
          name: 'Wrap ETH',
          detail: { kind: 'wrap-eth', recipient: ADDRESS_THIS, amount: 1n },
        },
      ],
    });
    expect(decoded).not.toHaveProperty('deadline');
  });

  it('names only the commands every version shares at an unlisted address', () => {
    expect(
      decodeCalldata(withoutDeadline('0x070b', ['0x', wrap]), UNLISTED),
    ).toMatchObject({
      kind: 'universal-router-execute',
      deployment: UNLISTED_ROUTER,
      commands: [
        {
          command: '0x07',
          name: 'Unknown command 0x07',
          warning: UNKNOWN_COMMAND_WARNING,
        },
        { command: '0x0b', name: 'Wrap ETH', detail: { amount: 1n } },
      ],
    });
  });

  it('returns the count mismatch error with no deadline', () => {
    expect(decodeCalldata(withoutDeadline('0x0805', ['0x1234']))).toStrictEqual(
      {
        kind: 'universal-router-execute',
        deployment: UNLISTED_ROUTER,
        commands: [],
        error: 'Command count 2 does not match input count 1',
      },
    );
  });

  it('shows a call whose bytes are not laid out as an encoder writes them as written', () => {
    const data = withoutDeadline('0x0b', [wrap]);
    for (const cut of ['0x24856bc3deadbeef', data.slice(0, -64)]) {
      expect(decodeCalldata(cut, ROUTERS.V2_1_2)).toEqual({
        kind: 'misencoded-call',
        selector: '0x24856bc3',
        misencoded: 'layout',
      });
    }
  });

  it('decodes the call a Safe MultiSend batch makes to a router', () => {
    const data = withoutDeadline('0x0b', [wrap]);
    const batch = encodeFunctionData({
      abi: parseAbi(['function multiSend(bytes transactions)']),
      args: [
        encodePacked(
          ['uint8', 'address', 'uint256', 'uint256', 'bytes'],
          [0, ROUTERS.V2_1_2.contract, 1n, BigInt((data.length - 2) / 2), data],
        ),
      ],
    });
    const decoded = decodeCalldata(batch);
    const [item] = decoded?.kind === 'multi-send' ? decoded.calls : [];
    expect(item).toEqual({
      operation: 'call',
      to: ROUTERS.V2_1_2.contract,
      value: 1n,
      data,
    });
    expect(
      decodeCalldata(item.data, { chainId: 1, contract: item.to }),
    ).toMatchObject({
      kind: 'universal-router-execute',
      deployment: listedRouter('V2_1_2'),
      commands: [{ name: 'Wrap ETH', detail: { amount: 1n } }],
    });
  });
});

describe('Universal Router command inputs', () => {
  const v3Exact = (path: `0x${string}`) =>
    encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amount, uint256 limit, bytes path, bool payerIsUser, uint256[] minHopPriceX36',
      ),
      [FEE_COLLECTOR, 1000n, 900n, path, true, []],
    );

  it('reads a V3 exact output path from the token sold', () => {
    const path = encodePacked(
      ['address', 'uint24', 'address', 'uint24', 'address'],
      [USDC, 3000, USDT, 500, WETH],
    );
    expect(
      decodeCalldata(routerCall('0x01', [v3Exact(path)]), ROUTERS.V2_1_2),
    ).toMatchObject({
      commands: [
        {
          name: 'V3 Swap Exact Out',
          detail: {
            exactOut: true,
            path: [WETH, USDT, USDC],
            fees: [500, 3000],
          },
        },
      ],
    });
  });

  it('keeps a V3 path that is not whole hops as written', () => {
    const path = encodePacked(['address', 'uint8'], [USDC, 1]);
    expect(
      decodeCalldata(routerCall('0x00', [v3Exact(path)]), ROUTERS.V2_1_2),
    ).toMatchObject({
      commands: [
        {
          name: 'V3 Swap Exact In',
          error: 'Could not decode command input',
          rawInput: expect.stringMatching(/^0x/),
        },
      ],
    });
  });

  it('keeps a V2 path of fewer than two tokens as written', () => {
    for (const path of [[], [USDC]] as const) {
      const input = encodeAbiParameters(
        parseAbiParameters(
          'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser, uint256[] minHopPriceX36',
        ),
        [FEE_COLLECTOR, 1000n, 900n, path, true, []],
      );
      expect(
        decodeCalldata(routerCall('0x08', [input]), ROUTERS.V2_1_2),
      ).toMatchObject({
        commands: [
          {
            name: 'V2 Swap Exact In',
            error: 'Could not decode command input',
            rawInput: input,
          },
        ],
      });
    }
  });

  const payment = (amount: bigint) =>
    encodeAbiParameters(
      parseAbiParameters('address token, address recipient, uint256 amount'),
      [USDC, FEE_COLLECTOR, amount],
    );
  const past160 = payment(2n ** 160n);

  it.each([
    ['V1', ROUTERS.V1],
    ['V2_3_1', ROUTERS.V2_3_1],
  ] as const)(
    'reads a sweep minimum past 160 bits for the %s router, which reads a uint256, but no Permit2 amount',
    (_, target) => {
      expect(
        decodeCalldata(routerCall('0x0402', [past160, past160]), target),
      ).toMatchObject({
        commands: [
          { name: 'Sweep', detail: { kind: 'sweep', amountMin: 2n ** 160n } },
          {
            name: 'Permit2 Transfer From',
            rawInput: past160,
            misencoded: 'value',
          },
        ],
      });
    },
  );

  // 1.2 to 2.2 read a uint160, and an unlisted router may be one of them.
  it.each([
    ['V1_2_V2Support', ROUTERS.V1_2_V2Support],
    ['V2', ROUTERS.V2],
    ['V2_1_2', ROUTERS.V2_1_2],
    ['V2_2_0', ROUTERS.V2_2_0],
    ['unlisted', UNLISTED],
  ] as const)(
    'refuses a sweep minimum past 160 bits for the %s router',
    (_, target) => {
      expect(
        decodeCalldata(
          routerCall('0x0404', [payment(2n ** 160n - 1n), past160]),
          target,
        ),
      ).toMatchObject({
        commands: [
          {
            name: 'Sweep',
            detail: { kind: 'sweep', amountMin: 2n ** 160n - 1n },
          },
          { name: 'Sweep', rawInput: past160, misencoded: 'value' },
        ],
      });
    },
  );

  it('reads a portion in basis points, a V2 exact output swap and an unwrap', () => {
    const portion = encodeAbiParameters(
      parseAbiParameters('address token, address recipient, uint256 bips'),
      [USDC, FEE_COLLECTOR, 25n],
    );
    const v2Out = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountOut, uint256 amountInMax, address[] path, bool payerIsUser',
      ),
      [FEE_COLLECTOR, 5n, 7n, [USDC, WETH], true],
    );
    const unwrap = encodeAbiParameters(
      parseAbiParameters('address recipient, uint256 amountMin'),
      [FEE_COLLECTOR, 9n],
    );
    expect(
      decodeCalldata(
        routerCall('0x06090c', [portion, v2Out, unwrap]),
        ROUTERS.V2,
      ),
    ).toMatchObject({
      commands: [
        {
          name: 'Pay Portion',
          detail: {
            kind: 'pay-portion',
            token: USDC,
            recipient: FEE_COLLECTOR,
            bips: 25n,
          },
        },
        {
          name: 'V2 Swap Exact Out',
          detail: {
            kind: 'swap',
            pool: 'V2',
            exactOut: true,
            amount: 5n,
            limit: 7n,
            path: [USDC, WETH],
            payerIsUser: true,
            minHopPrices: [],
          },
        },
        {
          name: 'Unwrap WETH',
          detail: {
            kind: 'unwrap-weth',
            recipient: FEE_COLLECTOR,
            amountMin: 9n,
          },
        },
      ],
    });
  });

  it('reads a portion in full precision and a balance check', () => {
    const portion = encodeAbiParameters(
      parseAbiParameters('address token, address recipient, uint256 portion'),
      [USDC, FEE_COLLECTOR, 25n * 10n ** 14n],
    );
    const check = encodeAbiParameters(
      parseAbiParameters('address owner, address token, uint256 minBalance'),
      [FEE_COLLECTOR, USDC, 5n],
    );
    expect(
      decodeCalldata(routerCall('0x070e', [portion, check]), ROUTERS.V2_1_2),
    ).toMatchObject({
      commands: [
        {
          detail: {
            kind: 'pay-portion-full-precision',
            token: USDC,
            recipient: FEE_COLLECTOR,
            portion: 25n * 10n ** 14n,
          },
        },
        {
          name: 'Balance Check ERC-20',
          detail: {
            kind: 'balance-check',
            owner: FEE_COLLECTOR,
            token: USDC,
            minBalance: 5n,
          },
        },
      ],
    });
  });
});

describe('decodeCalldata on a Uniswap SwapProxy route', () => {
  const SWAP_PROXY = { chainId: 1, contract: uniswapTxs.swapProxyV4Route.to };

  it('reads a real route by the router it names, its V4 swap included', () => {
    const tx = uniswapTxs.swapProxyV4Route;
    const recipient = getAddress(tx.from);
    const sold = getAddress('0xa1313eb9f3a445606d9583bcac3ebeb56a858279');
    expect(decodeCalldata(tx.input, SWAP_PROXY)).toEqual({
      kind: 'swap-proxy-execute',
      router: ROUTERS.V2_1_2.contract,
      token: sold,
      amount: 15636564402236462651n,
      execute: {
        deployment: listedRouter('V2_1_2'),
        deadline: '1797173008',
        commands: [
          {
            index: 0,
            command: '0x10',
            name: 'V4 Swap',
            allowRevert: false,
            detail: {
              kind: 'v4-swap',
              actions: [
                {
                  index: 0,
                  action: '0x07',
                  name: 'Swap Exact In',
                  detail: {
                    kind: 'swap',
                    exactOut: false,
                    path: [sold, USDC],
                    pools: [
                      {
                        fee: 10000,
                        tickSpacing: 100,
                        hooks: NO_ADDRESS,
                        hookData: '0x',
                      },
                    ],
                    amount: 15636564402236462651n,
                    limit: 0n,
                    minHopPrices: [],
                  },
                },
                {
                  index: 1,
                  action: '0x0b',
                  name: 'Settle',
                  detail: {
                    kind: 'settle',
                    currency: sold,
                    amount: 0n,
                    payerIsUser: false,
                  },
                },
                {
                  index: 2,
                  action: '0x0e',
                  name: 'Take',
                  detail: {
                    kind: 'take',
                    currency: USDC,
                    recipient: ADDRESS_THIS,
                    amount: 0n,
                  },
                },
              ],
            },
          },
          {
            index: 1,
            command: '0x07',
            name: 'Pay Portion Full Precision',
            allowRevert: false,
            detail: {
              kind: 'pay-portion-full-precision',
              token: USDC,
              recipient: FEE_COLLECTOR,
              portion: 5n * 10n ** 15n,
            },
          },
          {
            index: 2,
            command: '0x04',
            name: 'Sweep',
            allowRevert: false,
            detail: {
              kind: 'sweep',
              token: USDC,
              recipient,
              amountMin: 19533691n,
            },
          },
          {
            index: 3,
            command: '0x04',
            name: 'Sweep',
            allowRevert: false,
            detail: {
              kind: 'sweep',
              token: NO_ADDRESS,
              recipient,
              amountMin: 0n,
            },
          },
        ],
      },
    });
  });

  it('reads the hop prices of a real route to a 2.1 router', () => {
    const tx = uniswapTxs.swapProxyV3Route;
    expect(decodeCalldata(tx.input, SWAP_PROXY)).toMatchObject({
      kind: 'swap-proxy-execute',
      execute: {
        deployment: listedRouter('V2_1_2'),
        commands: [
          {
            name: 'V3 Swap Exact In',
            detail: {
              recipient: ADDRESS_THIS,
              amount: CONTRACT_BALANCE,
              limit: 0n,
              path: [
                getAddress('0x0b57b7333c43fe900d17a81bddc67c88c825afd6'),
                USDC,
                getAddress('0xa038a26bf960451b8ce75ec4c92013c6307f8e4e'),
              ],
              fees: [3000, 3000],
              payerIsUser: false,
              minHopPrices: [],
            },
          },
          { name: 'Pay Portion Full Precision' },
          { name: 'Sweep', detail: { amountMin: 23217498935454400927n } },
          { name: 'Sweep' },
        ],
      },
    });
  });

  it('reads five swap parameters for a real route to an older router', () => {
    const tx = uniswapTxs.swapProxyToRouterV2;
    expect(decodeCalldata(tx.input, SWAP_PROXY)).toMatchObject({
      kind: 'swap-proxy-execute',
      router: ROUTERS.V2.contract,
      execute: {
        deployment: listedRouter('V2'),
        commands: [
          {
            name: 'V3 Swap Exact In',
            detail: {
              recipient: getAddress(tx.from),
              amount: 154998889n,
              limit: 154694677n,
              path: [
                '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf',
                '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599',
              ],
              fees: [100],
              payerIsUser: false,
            },
          },
        ],
      },
    });
  });

  it('names only shared commands for a router no deploy file lists on the chain', () => {
    const route = (chainId: number, router: string) =>
      decodeCalldata(
        encodeFunctionData({
          abi: SWAP_PROXY_ABI,
          args: [
            router as `0x${string}`,
            USDC,
            1n,
            '0x0710',
            ['0x', '0x'],
            1800000000n,
          ],
        }),
        { chainId, contract: SWAP_PROXY.contract },
      );
    expect(route(1, ROUTERS.V2_1_2.contract)).toMatchObject({
      execute: {
        deployment: listedRouter('V2_1_2'),
        commands: [{ name: 'Pay Portion Full Precision' }, { name: 'V4 Swap' }],
      },
    });
    // Gnosis, where Uniswap lists no Universal Router.
    for (const target of [
      route(100, ROUTERS.V2_1_2.contract),
      route(1, FEE_COLLECTOR),
    ]) {
      expect(target).toMatchObject({
        execute: {
          deployment: UNLISTED_ROUTER,
          commands: [
            { name: 'Unknown command 0x07', warning: UNKNOWN_COMMAND_WARNING },
            { name: 'Unknown command 0x10', warning: UNKNOWN_COMMAND_WARNING },
          ],
        },
      });
    }
  });

  it('names only shared commands for the build Uniswap lists at the 2.1.1 address on Tempo, and says why', () => {
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [
        TEMPO_BUILD.contract as `0x${string}`,
        USDC,
        1n,
        '0x0710',
        ['0x', '0x'],
        1800000000n,
      ],
    });
    const through = (chainId: number) =>
      decodeCalldata(route, { chainId, contract: SWAP_PROXY.contract });
    expect(through(4217)).toMatchObject({
      kind: 'swap-proxy-execute',
      router: TEMPO_BUILD.contract,
      execute: {
        deployment: UNPUBLISHED_BUILD,
        commands: [
          { name: 'Unknown command 0x07', warning: UNKNOWN_COMMAND_WARNING },
          { name: 'Unknown command 0x10', warning: UNKNOWN_COMMAND_WARNING },
        ],
      },
    });
    expect(through(8453)).toMatchObject({
      execute: {
        deployment: listedRouter('V2_1_1'),
        commands: [{ name: 'Pay Portion Full Precision' }, { name: 'V4 Swap' }],
      },
    });
  });

  describe('a route an encoder would not write', () => {
    const word = (n: bigint) => n.toString(16).padStart(64, '0');
    const route = encodeFunctionData({
      abi: SWAP_PROXY_ABI,
      args: [
        ROUTERS.V2_1_2.contract,
        USDC,
        1n,
        '0x0b',
        [
          encodeAbiParameters(parseAbiParameters('address, uint256'), [
            ADDRESS_THIS,
            1n,
          ]),
        ],
        1800000000n,
      ],
    });
    const words = route.slice(10).match(/.{64}/g)!;
    const withWord = (at: number, value: string) =>
      `${route.slice(0, 10)}${words
        .map((w, i) => (i === at ? value : w))
        .join('')}`;

    it('decodes the route as an encoder writes it', () => {
      expect(decodeCalldata(route, SWAP_PROXY)).toMatchObject({
        kind: 'swap-proxy-execute',
        execute: {
          deployment: listedRouter('V2_1_2'),
          commands: [{ name: 'Wrap ETH', detail: { amount: 1n } }],
        },
      });
    });

    it('shows a route the data cuts short as written, for its layout', () => {
      for (const data of ['0x2894adf9deadbeef', route.slice(0, -64)]) {
        expect(decodeCalldata(data, SWAP_PROXY)).toEqual({
          kind: 'misencoded-call',
          selector: '0x2894adf9',
          misencoded: 'layout',
        });
      }
    });

    it('shows a route whose commands start inside its head as written, for its layout', () => {
      expect(decodeCalldata(withWord(3, word(32n)), SWAP_PROXY)).toEqual({
        kind: 'misencoded-call',
        selector: '0x2894adf9',
        misencoded: 'layout',
      });
    });

    it('shows a route whose router has a top byte set as written, for its value', () => {
      const dirty = withWord(0, `01${words[0].slice(2)}`);
      expect(
        decodeAbiParameters(
          SWAP_PROXY_ABI[0].inputs,
          `0x${dirty.slice(10)}` as `0x${string}`,
        )[0],
      ).toBe(ROUTERS.V2_1_2.contract);
      expect(decodeCalldata(dirty, SWAP_PROXY)).toEqual({
        kind: 'misencoded-call',
        selector: '0x2894adf9',
        misencoded: 'value',
      });
    });

    it('shows a route decodeArgs leaves undecoded without a warning as an unknown call', () => {
      const layout = jest
        .spyOn(abiLayout, 'decodeArgs')
        .mockReturnValueOnce({ values: null, misencoded: false });
      try {
        expect(decodeCalldata(route, SWAP_PROXY)).toEqual({
          kind: 'unknown-call',
          selector: '0x2894adf9',
        });
      } finally {
        layout.mockRestore();
      }
    });

    it("keeps a command input the route's router refuses as written, under its reason", () => {
      const notBool = encodeAbiParameters(
        parseAbiParameters('address, uint256, uint256, address[], uint256'),
        [ADDRESS_THIS, 1n, 2n, [USDC, WETH], 2n],
      );
      const data = encodeFunctionData({
        abi: SWAP_PROXY_ABI,
        args: [ROUTERS.V2.contract, USDC, 1n, '0x08', [notBool], 1800000000n],
      });
      const decoded = decodeCalldata(data, SWAP_PROXY);
      expect(decoded).toMatchObject({
        execute: { deployment: listedRouter('V2') },
      });
      expect(
        decoded?.kind === 'swap-proxy-execute' && decoded.execute.commands,
      ).toEqual([
        {
          index: 0,
          command: '0x08',
          name: 'V2 Swap Exact In',
          allowRevert: false,
          rawInput: notBool,
          misencoded: 'value',
        },
      ]);
    });
  });
});

describe('decodeCalldata on a Universal Router V4 swap', () => {
  const WBTC = '0x2260FAC5E5542a773Aa44fBCfeDf7C193bc2C599';
  const POOL_KEY = {
    currency0: USDC,
    currency1: WETH,
    fee: 500,
    tickSpacing: 10,
    hooks: NO_ADDRESS,
  } as const;
  const SINGLE = parseAbiParameters(
    '((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, bytes hookData)',
  );
  const SINGLE_WITH_HOP_PRICE = parseAbiParameters(
    '((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amountIn, uint128 amountOutMinimum, uint256 minHopPriceX36, bytes hookData)',
  );
  const PATH = parseAbiParameters(
    '(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint128 amountIn, uint128 amountOutMinimum)',
  );
  const PATH_WITH_HOP_PRICES = parseAbiParameters(
    '(address currencyIn, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] minHopPriceX36, uint128 amountIn, uint128 amountOutMinimum)',
  );
  const LAYOUT_A = ['V2', 'V2_NoV2V3Support'] as const;
  const LAYOUT_B = ['V2_1_1', 'V2_1_2', 'V2_2_0', 'V2_3_1'] as const;

  // Layout B, from 2.1 on, adds a least hop price; null leaves it out.
  const single = (zeroForOne: boolean, minHopPriceX36: bigint | null = 0n) => {
    const swap = {
      poolKey: POOL_KEY,
      zeroForOne,
      amountIn: 1000n,
      amountOutMinimum: 900n,
      hookData: '0x',
    } as const;
    return minHopPriceX36 === null
      ? encodeAbiParameters(SINGLE, [swap])
      : encodeAbiParameters(SINGLE_WITH_HOP_PRICE, [
          { ...swap, minHopPriceX36 },
        ]);
  };

  const path = (
    currencies: `0x${string}`[],
    minHopPriceX36: bigint[] | null = [],
    amountOutMinimum = 900n,
  ) => {
    const swap = {
      currencyIn: USDC,
      path: currencies.map(
        intermediateCurrency =>
          ({
            intermediateCurrency,
            fee: 3000,
            tickSpacing: 60,
            hooks: NO_ADDRESS,
            hookData: '0x',
          } as const),
      ),
      amountIn: 1000n,
      amountOutMinimum,
    } as const;
    return minHopPriceX36 === null
      ? encodeAbiParameters(PATH, [swap])
      : encodeAbiParameters(PATH_WITH_HOP_PRICES, [
          { ...swap, minHopPriceX36 },
        ]);
  };

  const settle = (currency: string, amount: bigint, payerIsUser: boolean) =>
    encodeAbiParameters(parseAbiParameters('address, uint256, bool'), [
      currency as `0x${string}`,
      amount,
      payerIsUser,
    ]);
  const take = (currency: string, recipient: string, amount: bigint) =>
    encodeAbiParameters(parseAbiParameters('address, address, uint256'), [
      currency as `0x${string}`,
      recipient as `0x${string}`,
      amount,
    ]);
  const currencyAmount = (currency: string, amount: bigint) =>
    encodeAbiParameters(parseAbiParameters('address, uint256'), [
      currency as `0x${string}`,
      amount,
    ]);

  const v4Input = (actions: string, params: `0x${string}`[]) =>
    encodeAbiParameters(parseAbiParameters('bytes actions, bytes[] params'), [
      actions as `0x${string}`,
      params,
    ]);
  const v4Command = (
    input: `0x${string}`,
    target: { chainId: number; contract: string } = ROUTERS.V2_1_2,
  ) => {
    const decoded = decodeCalldata(routerCall('0x10', [input]), target);
    return decoded?.kind === 'universal-router-execute'
      ? decoded.commands[0]
      : undefined;
  };
  const actionsOf = (
    actions: string,
    params: `0x${string}`[],
    target?: { chainId: number; contract: string },
  ) => {
    const detail = v4Command(v4Input(actions, params), target)?.detail;
    return detail?.kind === 'v4-swap' ? detail.actions : undefined;
  };
  const routerInputs = (tx: { input: string }) =>
    decodeFunctionData({ abi: ROUTER_ABI, data: tx.input as `0x${string}` })
      .args[1];
  const hexWord = (value: bigint | number | string) =>
    BigInt(value).toString(16).padStart(64, '0');
  const word = (hex: string, at: number) =>
    hex.slice(2 + at * 64, 66 + at * 64);
  const withWord = (hex: `0x${string}`, at: number, value: string) =>
    `0x${hex.slice(2, 2 + at * 64)}${value}${hex.slice(66 + at * 64)}` as const;

  it('reads a real V4 swap on a 2.0 router, past a word the router ignores', () => {
    const tx = uniswapTxs.routerV2V4Hooks;
    const bought = '0x14D6C649292c5c9790c5196D1a9EA039307947a1';
    const [, params] = decodeAbiParameters(
      parseAbiParameters('bytes, bytes[]'),
      routerInputs(tx)[0],
    );
    // Settle All carries a third word.
    expect(params[1].length).toBe(2 + 3 * 64);
    expect(
      decodeCalldata(tx.input, { chainId: 1, contract: tx.to }),
    ).toMatchObject({
      deployment: listedRouter('V2'),
      commands: [
        {
          name: 'V4 Swap',
          detail: {
            kind: 'v4-swap',
            actions: [
              {
                name: 'Swap Exact In Single',
                detail: {
                  kind: 'swap',
                  exactOut: false,
                  path: [USDT, bought],
                  pools: [
                    {
                      fee: 3000,
                      tickSpacing: 60,
                      hooks: '0x0025040F0C0c0ebA9daA45DB1aD3d7748eEb0FC0',
                      hookData: '0x',
                    },
                  ],
                  amount: 113268079n,
                  limit: 4297061273094454771712n,
                  minHopPrices: [],
                },
              },
              {
                name: 'Settle All',
                detail: {
                  kind: 'settle-all',
                  currency: USDT,
                  maxAmount: 113268079n,
                },
              },
              {
                name: 'Take All',
                detail: { kind: 'take-all', currency: bought, minAmount: 0n },
              },
            ],
          },
        },
        { name: 'Sweep' },
      ],
    });
  });

  it('reads a real exact output path from the currency sold', () => {
    const tx = uniswapTxs.routerV2V4ExactOut;
    const cpool = '0x66761Fa41377003622aEE3c7675Fc7b5c1C2FaC5';
    expect(
      decodeCalldata(tx.input, { chainId: 1, contract: tx.to }),
    ).toMatchObject({
      commands: [
        {
          detail: {
            actions: [
              {
                name: 'Swap Exact Out',
                detail: {
                  exactOut: true,
                  path: [cpool, USDT],
                  pools: [{ fee: 29999, tickSpacing: 300 }],
                  amount: 50000000n,
                  limit: 3077760383528196374528n,
                },
              },
              {
                name: 'Settle All',
                detail: { currency: cpool, maxAmount: 3077760383528196374528n },
              },
              {
                name: 'Take All',
                detail: { currency: USDT, minAmount: 50000000n },
              },
            ],
          },
        },
        { name: 'Sweep' },
      ],
    });
  });

  it('reads each pool of a real path, its hooks and hook data included', () => {
    const tx = uniswapTxs.routerV2V4TwoHops;
    expect(
      decodeCalldata(tx.input, { chainId: 1, contract: tx.to }),
    ).toMatchObject({
      commands: [
        {
          detail: {
            actions: [
              {
                name: 'Swap Exact In',
                detail: {
                  path: [
                    '0xb10cc888cB2CcE7036F4c7ECAd8a57Da16161338',
                    '0x888888888887715FB9D9F84175Af9e6cCE46807e',
                    '0x40AAf75454036Bed56F3266cCf18f6b7befd6Aca',
                  ],
                  pools: [
                    {
                      fee: 3000,
                      tickSpacing: 60,
                      hooks: '0x9911257313b106976beAcB8589E10771C3F38fc0',
                      hookData: expect.stringMatching(
                        /^0xff995efe[0-9a-f]{186}$/,
                      ),
                    },
                    {
                      fee: 3000,
                      tickSpacing: 60,
                      hooks: '0xbbe88ee6F91CCA8bC9e8608ae06Bba8c21610fc0',
                      hookData: expect.stringMatching(
                        /^0x77d14227[0-9a-f]{186}$/,
                      ),
                    },
                  ],
                  amount: 3437824902187n,
                },
              },
              { name: 'Settle All' },
              {
                name: 'Take',
                detail: {
                  currency: '0x40AAf75454036Bed56F3266cCf18f6b7befd6Aca',
                  recipient: getAddress(tx.from),
                  amount: 0n,
                },
              },
            ],
          },
        },
      ],
    });
  });

  it('reads a real V4 swap on a 2.1 router, which carries hop prices', () => {
    const tx = uniswapTxs.routerV2_1V4Settle;
    const detail = v4Command(routerInputs(tx)[0])?.detail;
    expect(detail).toEqual({
      kind: 'v4-swap',
      actions: [
        {
          index: 0,
          action: '0x0b',
          name: 'Settle',
          detail: {
            kind: 'settle',
            currency: WBTC,
            amount: 9999n,
            payerIsUser: true,
          },
        },
        {
          index: 1,
          action: '0x06',
          name: 'Swap Exact In Single',
          detail: {
            kind: 'swap',
            exactOut: false,
            path: [WBTC, USDC],
            pools: [
              { fee: 500, tickSpacing: 10, hooks: NO_ADDRESS, hookData: '0x' },
            ],
            amount: 9999n,
            limit: 4550878n,
            minHopPrices: [],
          },
        },
        {
          index: 2,
          action: '0x0e',
          name: 'Take',
          detail: {
            kind: 'take',
            currency: USDC,
            recipient: getAddress(tx.from),
            amount: 0n,
          },
        },
      ],
    });
  });

  it('reads a swap only by the layout of its router', () => {
    const pairs = [
      [uniswapTxs.routerV2V4Hooks, ROUTERS.V2, ROUTERS.V2_1_2],
      [uniswapTxs.routerV2_1V4Settle, ROUTERS.V2_1_2, ROUTERS.V2],
    ] as const;
    for (const [tx, own, other] of pairs) {
      const input = routerInputs(tx)[0];
      const read = (target: { chainId: number; contract: string }) => {
        const detail = v4Command(input, target)?.detail;
        return detail?.kind === 'v4-swap' ? detail.actions : [];
      };
      expect(read(own).every(action => action.detail)).toBe(true);
      const swaps = read(other).filter(action =>
        action.name.startsWith('Swap'),
      );
      expect(swaps).toHaveLength(1);
      expect(swaps[0]).toMatchObject({
        misencoded: 'layout',
        rawInput: expect.stringMatching(/^0x/),
      });
      expect(swaps[0].detail).toBeUndefined();
      expect(swaps[0].error).toBeUndefined();
    }
    for (const kind of LAYOUT_A) {
      expect(
        actionsOf('0x06', [single(true, null)], ROUTERS[kind]),
      ).toMatchObject([{ detail: { path: [USDC, WETH] } }]);
      expect(
        actionsOf('0x06', [single(true, 7n)], ROUTERS[kind]),
      ).toMatchObject([{ misencoded: 'layout' }]);
    }
    for (const kind of LAYOUT_B) {
      expect(
        actionsOf('0x06', [single(true, 7n)], ROUTERS[kind]),
      ).toMatchObject([{ detail: { path: [USDC, WETH], minHopPrices: [7n] } }]);
      expect(
        actionsOf('0x06', [single(true, null)], ROUTERS[kind]),
      ).toMatchObject([{ misencoded: 'layout' }]);
    }
  });

  it('names an action byte the router rejects by its byte, never as another action', () => {
    const accepted: Record<number, string> = {
      0x06: 'Swap Exact In Single',
      0x07: 'Swap Exact In',
      0x08: 'Swap Exact Out Single',
      0x09: 'Swap Exact Out',
      0x0b: 'Settle',
      0x0c: 'Settle All',
      0x0e: 'Take',
      0x0f: 'Take All',
      0x10: 'Take Portion',
    };
    const params = settle(USDC, 5n, true);
    for (let byte = 0; byte < 256; byte++) {
      const hex = `0x${byte.toString(16).padStart(2, '0')}`;
      const [action] = actionsOf(hex, [params]) ?? [];
      if (accepted[byte]) {
        expect(action.name).toBe(accepted[byte]);
      } else {
        expect(action).toEqual({
          index: 0,
          action: hex,
          name: `Invalid action ${hex}`,
          rawInput: params,
          warning: REJECTED_ACTION_WARNING,
        });
      }
    }
    // The router reads the whole byte: 0x86 is not Swap Exact In Single.
    expect(actionsOf('0x86', [single(true)])?.[0].name).toBe(
      'Invalid action 0x86',
    );
  });

  it('shows parameters decodeArgs refuses as written, under their action and its reason', () => {
    const swap = single(true);
    const hookDataInSwap = withWord(swap, 10, hexWord(0x20));
    const twoHops = path([WETH, USDT], [5n, 6n]);
    const cases: [string, string, `0x${string}`, abiLayout.Misencoding][] = [
      ['0x0b', 'Settle', `0x${settle(USDC, 5n, true).slice(2, 130)}`, 'layout'],
      [
        '0x0b',
        'Settle',
        withWord(settle(USDC, 5n, true), 2, hexWord(2)),
        'value',
      ],
      [
        '0x0e',
        'Take',
        withWord(
          take(USDC, FEE_COLLECTOR, 5n),
          1,
          `ff${word(take(USDC, FEE_COLLECTOR, 5n), 1).slice(2)}`,
        ),
        'value',
      ],
      [
        '0x06',
        'Swap Exact In Single',
        withWord(swap, 7, hexWord(2n ** 128n)),
        'value',
      ],
      [
        '0x06',
        'Swap Exact In Single',
        withWord(swap, 4, hexWord(0xfffff6)),
        'value',
      ],
      ['0x06', 'Swap Exact In Single', hookDataInSwap, 'layout'],
      [
        '0x07',
        'Swap Exact In',
        `0x${twoHops.slice(2, twoHops.length - 64)}`,
        'layout',
      ],
    ];
    for (const [byte, name, params, misencoded] of cases) {
      expect(actionsOf(byte, [params])).toEqual([
        { index: 0, action: byte, name, rawInput: params, misencoded },
      ]);
    }
  });

  it('decodes the other actions when the parameters of one are refused', () => {
    const dirty = withWord(settle(USDC, 5n, true), 2, hexWord(2));
    expect(
      actionsOf('0x0b0e0f', [
        dirty,
        take(USDC, FEE_COLLECTOR, 5n),
        currencyAmount(WETH, 1n),
      ]),
    ).toEqual([
      {
        index: 0,
        action: '0x0b',
        name: 'Settle',
        rawInput: dirty,
        misencoded: 'value',
      },
      {
        index: 1,
        action: '0x0e',
        name: 'Take',
        detail: {
          kind: 'take',
          currency: USDC,
          recipient: FEE_COLLECTOR,
          amount: 5n,
        },
      },
      {
        index: 2,
        action: '0x0f',
        name: 'Take All',
        detail: { kind: 'take-all', currency: WETH, minAmount: 1n },
      },
    ]);
  });

  it('says it could not decode parameters decodeArgs leaves undecoded without a warning', () => {
    const params = settle(USDC, 5n, true);
    const actual = abiLayout.decodeArgs;
    const layout = jest
      .spyOn(abiLayout, 'decodeArgs')
      .mockImplementation((types, data) =>
        data === params
          ? { values: null, misencoded: false }
          : actual(types, data),
      );
    try {
      expect(actionsOf('0x0b', [params])).toEqual([
        {
          index: 0,
          action: '0x0b',
          name: 'Settle',
          rawInput: params,
          error: 'Could not decode action input',
        },
      ]);
    } finally {
      layout.mockRestore();
    }
  });

  it('reads parameters that start after a gap, as the router does', () => {
    const late = `0x${hexWord(0x40)}${hexWord(0)}${single(true).slice(
      66,
    )}` as const;
    expect(actionsOf('0x06', [late])).toMatchObject([
      { detail: { path: [USDC, WETH], amount: 1000n, limit: 900n } },
    ]);
  });

  // An empty path to each router before 2.3.1, with the swap's limit as given.
  const emptyPathsBefore231 = (limit: bigint) => [
    ...(['V2_1_1', 'V2_1_2', 'V2_2_0'] as const).map(
      kind => [kind, path([], [], limit)] as const,
    ),
    ...LAYOUT_A.map(kind => [kind, path([], null, limit)] as const),
  ];

  it('warns at a path the router rejects and shows it as written', () => {
    const rejected = (action: string, name: string, params: `0x${string}`) => [
      {
        index: 0,
        action,
        name,
        rawInput: params,
        warning: REJECTED_ACTION_WARNING,
      },
    ];
    // Not one least price per pool, the empty path included.
    for (const params of [path([WETH, USDT], [5n]), path([], [5n])]) {
      for (const kind of LAYOUT_B) {
        expect(actionsOf('0x07', [params], ROUTERS[kind])).toEqual(
          rejected('0x07', 'Swap Exact In', params),
        );
        expect(actionsOf('0x09', [params], ROUTERS[kind])).toEqual(
          rejected('0x09', 'Swap Exact Out', params),
        );
      }
    }
    for (const params of [path([]), path([], [], 0n)]) {
      expect(actionsOf('0x07', [params], ROUTERS.V2_3_1)).toEqual(
        rejected('0x07', 'Swap Exact In', params),
      );
      expect(actionsOf('0x09', [params], ROUTERS.V2_3_1)).toEqual(
        rejected('0x09', 'Swap Exact Out', params),
      );
    }
    // Exact input buys nothing on an empty path, so a minimum fails.
    for (const [kind, params] of emptyPathsBefore231(1n)) {
      expect(actionsOf('0x07', [params], ROUTERS[kind])).toEqual(
        rejected('0x07', 'Swap Exact In', params),
      );
    }
  });

  it('says an empty path names no pool on a router that runs it', () => {
    const runs = [
      ...emptyPathsBefore231(0n).map(
        ([kind, params]) => [kind, '0x07', 'Swap Exact In', params] as const,
      ),
      ...emptyPathsBefore231(900n).map(
        ([kind, params]) => [kind, '0x09', 'Swap Exact Out', params] as const,
      ),
    ];
    for (const [kind, action, name, params] of runs) {
      expect(actionsOf(action, [params], ROUTERS[kind])).toEqual([
        {
          index: 0,
          action,
          name,
          rawInput: params,
          error: 'The path names no pool',
        },
      ]);
    }
  });

  describe('an input the router reads at exact offsets only', () => {
    const params = settle(USDC, 5n, true);
    const words = [
      hexWord(0x40),
      hexWord(0x80),
      hexWord(1),
      `0b${'0'.repeat(62)}`,
      hexWord(1),
      hexWord(0x20),
      hexWord(0x60),
      ...(params.slice(2).match(/.{64}/g) ?? []),
    ];
    const join = (list: string[]) => `0x${list.join('')}` as const;

    it('reads the words an encoder writes, and bytes after them, as the router does', () => {
      expect(join(words)).toBe(v4Input('0x0b', [params]));
      for (const input of [join(words), join([...words, hexWord(7)])]) {
        expect(v4Command(input)?.detail).toMatchObject({
          actions: [{ name: 'Settle' }],
        });
      }
    });

    it('warns that the router rejects an input decodeArgs reads', () => {
      const gapAfterOffsets = join([
        hexWord(0x60),
        hexWord(0xa0),
        hexWord(0),
        ...words.slice(2),
      ]);
      const gapBeforeParams = join([
        words[0],
        hexWord(0xa0),
        ...words.slice(2, 4),
        hexWord(0),
        ...words.slice(4),
      ]);
      // No element follows the gap, so only the params offset can reject it.
      const gapBeforeNoParams = join([
        hexWord(0x40),
        hexWord(0x80),
        hexWord(0),
        hexWord(0),
        hexWord(0),
      ]);
      const gapBeforeAction = join([
        ...words.slice(0, 5),
        hexWord(0x40),
        hexWord(0),
        ...words.slice(6),
      ]);
      const unpadded = v4Input('0x0b', [`${params}ab`]).slice(
        0,
        -62,
      ) as `0x${string}`;
      for (const rejected of [
        gapAfterOffsets,
        gapBeforeParams,
        gapBeforeNoParams,
        gapBeforeAction,
        unpadded,
        v4Input('0x0b0e', [params]),
        v4Input('0x0b', []),
      ]) {
        expect(v4Command(rejected)).toEqual({
          index: 0,
          command: '0x10',
          name: 'V4 Swap',
          allowRevert: false,
          rawInput: rejected,
          inputRejected: true,
        });
      }
    });

    it('shows an input decodeArgs refuses as written, under its reason', () => {
      const dirtyActionsLength = join([
        ...words.slice(0, 2),
        `ff${words[2].slice(2)}`,
        ...words.slice(3),
      ]);
      const dirtyParamsLength = join([
        ...words.slice(0, 6),
        `ff${words[6].slice(2)}`,
        ...words.slice(7),
      ]);
      const sharedOffsets = join([
        ...words.slice(0, 2),
        hexWord(2),
        `0b0b${'0'.repeat(60)}`,
        hexWord(2),
        hexWord(0x40),
        hexWord(0x40),
        ...words.slice(6),
      ]);
      for (const refused of [
        '0x',
        dirtyActionsLength,
        dirtyParamsLength,
        sharedOffsets,
      ] as const) {
        expect(v4Command(refused)).toEqual({
          index: 0,
          command: '0x10',
          name: 'V4 Swap',
          allowRevert: false,
          rawInput: refused,
          misencoded: 'layout',
        });
      }
    });

    it('says it could not decode an input decodeArgs leaves undecoded without a warning', () => {
      const input = v4Input('0x0b', [params]);
      const actual = abiLayout.decodeArgs;
      const layout = jest
        .spyOn(abiLayout, 'decodeArgs')
        .mockImplementation((types, data) =>
          data === input
            ? { values: null, misencoded: false }
            : actual(types, data),
        );
      try {
        expect(v4Command(input)).toEqual({
          index: 0,
          command: '0x10',
          name: 'V4 Swap',
          allowRevert: false,
          rawInput: input,
          error: 'Could not decode command input',
        });
      } finally {
        layout.mockRestore();
      }
    });
  });

  it('reads a V4 swap with no actions', () => {
    expect(v4Command(v4Input('0x', []))?.detail).toEqual({
      kind: 'v4-swap',
      actions: [],
    });
  });

  it('reads 0x10 as a V4 swap only where the router runs one', () => {
    const input = v4Input('0x0b', [settle(USDC, 5n, true)]);
    for (const target of [UNLISTED, TEMPO_BUILD]) {
      expect(v4Command(input, target)).toEqual({
        index: 0,
        command: '0x10',
        name: 'Unknown command 0x10',
        allowRevert: false,
        rawInput: input,
        warning: UNKNOWN_COMMAND_WARNING,
      });
    }
    expect(v4Command(input, ROUTERS.V1_2_V2Support)).toEqual({
      index: 0,
      command: '0x10',
      name: 'Seaport 1.5',
      allowRevert: false,
      rawInput: input,
      error: 'Unsupported command input',
    });
  });

  it('reads the currency sold first, whatever the direction', () => {
    const [inOne, inZero, outOne, outZero] =
      actionsOf('0x06060808', [
        single(true),
        single(false),
        single(true),
        single(false),
      ]) ?? [];
    expect(inOne.detail).toMatchObject({ exactOut: false, path: [USDC, WETH] });
    expect(inZero.detail).toMatchObject({
      exactOut: false,
      path: [WETH, USDC],
    });
    expect(outOne.detail).toMatchObject({
      exactOut: true,
      path: [USDC, WETH],
      amount: 1000n,
      limit: 900n,
    });
    expect(outZero.detail).toMatchObject({
      exactOut: true,
      path: [WETH, USDC],
    });
    const [exactIn, exactOut] =
      actionsOf('0x0709', [path([WETH, USDT], [5n, 6n]), path([WETH, USDT])]) ??
      [];
    expect(exactIn.detail).toMatchObject({
      exactOut: false,
      path: [USDC, WETH, USDT],
      pools: [{ fee: 3000 }, { fee: 3000 }],
      minHopPrices: [5n, 6n],
    });
    expect(exactOut.detail).toMatchObject({
      exactOut: true,
      path: [WETH, USDT, USDC],
      minHopPrices: [],
    });
  });

  it('reads a single swap hop price only when it is set', () => {
    expect(
      actionsOf('0x0606', [single(true, 0n), single(true, 7n)]),
    ).toMatchObject([
      { detail: { minHopPrices: [] } },
      { detail: { minHopPrices: [7n] } },
    ]);
  });

  it('reads settle, take and their variants', () => {
    expect(
      actionsOf('0x0b0c0e0f10', [
        settle(NO_ADDRESS, CONTRACT_BALANCE, true),
        currencyAmount(USDC, 5n),
        take(USDC, FEE_COLLECTOR, 0n),
        currencyAmount(WETH, 1n),
        take(WETH, ADDRESS_THIS, 25n),
      ])?.map(action => action.detail),
    ).toEqual([
      {
        kind: 'settle',
        currency: NO_ADDRESS,
        amount: CONTRACT_BALANCE,
        payerIsUser: true,
      },
      { kind: 'settle-all', currency: USDC, maxAmount: 5n },
      { kind: 'take', currency: USDC, recipient: FEE_COLLECTOR, amount: 0n },
      { kind: 'take-all', currency: WETH, minAmount: 1n },
      {
        kind: 'take-portion',
        currency: WETH,
        recipient: ADDRESS_THIS,
        bips: 25n,
      },
    ]);
  });

  describe('offsets that share one value', () => {
    // Building a value for each offset took seconds for these.
    const LIMIT_MS = 1000;

    // The clock stands still in this suite.
    beforeAll(() => jest.useRealTimers());
    afterAll(() => jest.useFakeTimers());

    function within<T>(read: () => T): T {
      const start = Date.now();
      const answer = read();
      expect(Date.now() - start).toBeLessThan(LIMIT_MS);
      return answer;
    }

    // Every offset points at the first element.
    const shared = (count: number, element: string) =>
      `${hexWord(count)}${hexWord(count * 32).repeat(count)}${element}`;

    it('shows the parameters of every action as written, at once', () => {
      const count = 2048;
      const param = `${settle(USDC, 5n, true).slice(2)}${'ab'.repeat(16_000)}`;
      const element = `${hexWord(param.length / 2)}${param}`;
      const head = [0x40, 0x60 + count, count].map(hexWord).join('');
      const actions = '0b'.repeat(count);
      const input = `0x${head}${actions}${shared(count, element)}` as const;
      expect(within(() => v4Command(input))).toEqual({
        index: 0,
        command: '0x10',
        name: 'V4 Swap',
        allowRevert: false,
        rawInput: input,
        misencoded: 'layout',
      });
    });

    it('shows a path whose pools share one key as written, at once', () => {
      const count = 500;
      const key = `${[WETH, 3000, 60, NO_ADDRESS, 0xa0, 65_536]
        .map(hexWord)
        .join('')}${'cd'.repeat(65_536)}`;
      const keys = shared(count, key);
      const head = 5 * 32;
      const params = `0x${[0x20, USDC, head, head + keys.length / 2, 1000, 900]
        .map(hexWord)
        .join('')}${keys}${hexWord(0)}` as const;
      expect(within(() => actionsOf('0x07', [params]))).toEqual([
        {
          index: 0,
          action: '0x07',
          name: 'Swap Exact In',
          rawInput: params,
          misencoded: 'layout',
        },
      ]);
    });
  });
});
