import { RLP } from '@ethereumjs/rlp';
import {
  checksumAddress,
  decodeAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbi,
  parseAbiParameters,
} from 'viem';

import * as abiLayout from '../src/utils/abiLayout';
import {
  classifyEthPayload,
  payloadTransaction,
} from '../src/utils/ethPayload';
import { decodeCalldata, formatTx, type ParsedTx } from '../src/utils/txParser';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// formatTx
// ---------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------
// decodeCalldata
// ---------------------------------------------------------------------------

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

    const result = decodeCalldata(data);
    expect(result).toMatchObject({
      kind: 'universal-router-execute',
      deadline: '1712345678',
      commands: [
        {
          index: 0,
          command: '0x08',
          name: 'V2 Swap Exact In',
          allowRevert: false,
          args: expect.arrayContaining([
            { name: 'recipient', type: 'address', value: RECIPIENT },
            { name: 'amountIn', type: 'uint256', value: '1000000' },
            { name: 'amountOutMin', type: 'uint256', value: '990000' },
            { name: 'payerIsUser', type: 'bool', value: 'true' },
          ]),
        },
        {
          index: 1,
          command: '0x05',
          name: 'Transfer',
          allowRevert: false,
          args: expect.arrayContaining([
            {
              name: 'token',
              type: 'address',
              value: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
            },
            { name: 'recipient', type: 'address', value: RECIPIENT },
            { name: 'value', type: 'uint256', value: '1000000' },
          ]),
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
    const commandOf = (input: string, command?: string) => {
      const decoded = decodeCalldata(execute(input, command));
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
        args: [],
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
          args: [],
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
          args: [],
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
          args: [],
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
      expect(commandOf(input, '0x02').args.map(arg => arg.value)).toEqual([
        SPENDER,
        RECIPIENT,
        '5',
      ]);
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
        args: [],
        rawInput: past,
        misencoded: 'value',
      });
    });

    // Router V2_1 adds a parameter the command table does not name, so the path starts a word late.
    it.each([
      [
        '0x08',
        'V2 Swap Exact In',
        'address[] path',
        [SPENDER, FROM],
        JSON.stringify([SPENDER, FROM]),
      ],
      ['0x00', 'V3 Swap Exact In', 'bytes path', '0xabcdef', '0xabcdef'],
      ['0x01', 'V3 Swap Exact Out', 'bytes path', '0xabcdef', '0xabcdef'],
    ])(
      'decodes a %s input with a sixth parameter as the router reads it',
      (command, name, pathType, path, pathText) => {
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
        const decoded = commandOf(input, command);
        expect(decoded.name).toBe(name);
        expect(decoded.rawInput).toBeUndefined();
        expect(decoded.misencoded).toBeUndefined();
        expect(decoded.args.map(arg => arg.value)).toEqual([
          RECIPIENT,
          '1',
          '2',
          pathText,
          'true',
        ]);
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
          args: [],
          rawInput: swapInput,
          error: 'Could not decode command input',
        });
      } finally {
        layout.mockRestore();
      }
    });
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
          args: [],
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
          args: [],
          rawInput: '0x1234',
          error: 'Unknown command',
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
      deadline: '1712345678',
      commands: [],
      error: 'Command count 2 does not match input count 1',
    });
  });

  it('formatTx carries the calldata of an ERC-20 transfer in a legacy tx', () => {
    // Build a legacy tx with ERC-20 transfer calldata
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
