import { RLP } from '@ethereumjs/rlp';
import {
  encodeAbiParameters,
  encodeFunctionData,
  encodePacked,
  parseAbi,
  parseAbiParameters,
} from 'viem';

import {
  classifyEthPayload,
  payloadTransaction,
} from '../src/utils/ethPayload';
import { decodeCalldata, formatTx, type ParsedTx } from '../src/utils/txParser';

import ambireTxs from './fixtures/ambire/transactions.json';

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

  it('returns unknown-call when a known selector has invalid encoded args', () => {
    const result = decodeCalldata('0xa22cb465');
    expect(result).toEqual({ kind: 'unknown-call', selector: '0xa22cb465' });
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

  it('keeps malformed Universal Router command inputs visible', () => {
    const data = encodeFunctionData({
      abi: parseAbi([
        'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
      ]),
      functionName: 'execute',
      args: ['0x08', ['0xdeadbeef'], 1712345678n],
    });

    expect(decodeCalldata(data)).toMatchObject({
      kind: 'universal-router-execute',
      commands: [
        {
          name: 'V2 Swap Exact In',
          error: 'Could not decode command input',
          rawInput: '0xdeadbeef',
        },
      ],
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

  it('names only the selector when the argument is not bytes', () => {
    expect(decodeCalldata(`0x8d80ff0a${'ff'.repeat(32)}`)).toEqual({
      kind: 'unknown-call',
      selector: '0x8d80ff0a',
    });
  });
});

describe('decodeCalldata on a Safe execTransaction', () => {
  const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
  const RECIPIENT = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045';
  const ZERO = '0x0000000000000000000000000000000000000000';
  const SIGNATURES = `0x${'11'.repeat(65)}` as const;
  const exec = (operation: number) =>
    encodeFunctionData({
      abi: parseAbi([
        'function execTransaction(address to, uint256 value, bytes data, uint8 operation, uint256 safeTxGas, uint256 baseGas, uint256 gasPrice, address gasToken, address refundReceiver, bytes signatures)',
      ]),
      args: [
        USDC,
        5n,
        '0xdeadbeef',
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
});

const AMBIRE_ACCOUNT_ABI = parseAbi([
  'function execute((address to, uint256 value, bytes data)[] calls, bytes signature)',
  'function executeBySender((address to, uint256 value, bytes data)[] calls)',
  'function executeBySelf((address to, uint256 value, bytes data)[] calls)',
  'function executeBySelfSingle((address to, uint256 value, bytes data) call)',
  'function setAddrPrivilege(address addr, bytes32 priv)',
]);
const ROUTER_ABI = parseAbi([
  'function execute(bytes commands, bytes[] inputs, uint256 deadline)',
]);
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const SWAP_PROXY = '0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9';
const ROUTER = '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85';
const FEE_COLLECTOR = '0x942f9CE5D9a33a82F88D233AEb3292E680230348';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const NO_ADDRESS = '0x0000000000000000000000000000000000000000';

function routerCall(commands: string, inputs: `0x${string}`[]): string {
  return encodeFunctionData({
    abi: ROUTER_ABI,
    args: [commands as `0x${string}`, inputs, 1800000000n],
  });
}

describe('decodeCalldata on Ambire account calls', () => {
  const SOMEONE = '0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045' as const;

  it('lists the calls of a real executeBySender swap', () => {
    const decoded = decodeCalldata(ambireTxs.executeBySenderSwap.input);
    expect(decoded).toMatchObject({
      kind: 'ambire-batch',
      entry: 'executeBySender',
      calls: [
        { to: USDC, value: 0n, data: expect.stringMatching(/^0x095ea7b3/) },
        {
          to: SWAP_PROXY,
          value: 0n,
          data: expect.stringMatching(/^0x2894adf9/),
        },
      ],
    });
    expect(decoded).not.toHaveProperty('signature');
  });

  it('keeps the signature of a real execute', () => {
    expect(decodeCalldata(ambireTxs.executeTransfers.input)).toMatchObject({
      kind: 'ambire-batch',
      entry: 'execute',
      calls: [
        { to: '0xa21Af1050F7B26e0cfF45ee51548254C41ED6b5c', value: 0n },
        { to: '0x88800092fF476844f74dC2FC427974BBee2794Ae', value: 0n },
      ],
      signature: expect.stringMatching(/^0x[0-9a-f]{132}$/),
    });
  });

  it('keeps the account code and salt of a real deployAndExecute', () => {
    const decoded = decodeCalldata(ambireTxs.deployAndExecute.input);
    expect(decoded).toMatchObject({
      kind: 'ambire-batch',
      entry: 'deployAndExecute',
      deploy: { code: expect.stringMatching(/^0x7f/), salt: 0n },
      signature: expect.stringMatching(/^0x[0-9a-f]{132}$/),
    });
    expect(decoded?.kind === 'ambire-batch' && decoded.calls).toHaveLength(3);
  });

  it('decodes executeBySelf and executeBySelfSingle', () => {
    const call = { to: SOMEONE, value: 5n, data: '0x' as const };
    expect(
      decodeCalldata(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'executeBySelf',
          args: [[call]],
        }),
      ),
    ).toEqual({ kind: 'ambire-batch', entry: 'executeBySelf', calls: [call] });
    expect(
      decodeCalldata(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'executeBySelfSingle',
          args: [call],
        }),
      ),
    ).toEqual({
      kind: 'ambire-batch',
      entry: 'executeBySelfSingle',
      calls: [call],
    });
  });

  it('decodes setAddrPrivilege', () => {
    const privilege = `0x${'00'.repeat(31)}01` as const;
    expect(
      decodeCalldata(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'setAddrPrivilege',
          args: [SOMEONE, privilege],
        }),
      ),
    ).toEqual({ kind: 'ambire-set-privilege', address: SOMEONE, privilege });
  });

  it('names the selector of an account call that does not decode', () => {
    expect(decodeCalldata('0xabc5345edeadbeef')).toEqual({
      kind: 'unknown-call',
      selector: '0xabc5345e',
    });
  });
});

describe('decodeCalldata on a Uniswap SwapProxy route', () => {
  it('decodes the route of a real Ambire swap', () => {
    const batch = decodeCalldata(ambireTxs.executeBySenderSwap.input);
    const route = batch?.kind === 'ambire-batch' ? batch.calls[1].data : '';
    const account = '0x2Bb4AE547bF2892Ec719e02E5dab4f523F17F972';

    expect(decodeCalldata(route)).toEqual({
      kind: 'swap-proxy-execute',
      router: ROUTER,
      token: USDC,
      amount: 25_000_000n,
      execute: {
        deadline: '1797271051',
        commands: [
          {
            index: 0,
            command: '0x00',
            name: 'V3 Swap Exact In',
            allowRevert: false,
            detail: {
              kind: 'swap',
              pool: 'V3',
              exactOut: false,
              recipient: ADDRESS_THIS,
              amount: 25_000_000n,
              limit: 0n,
              path: [USDC, WETH],
              fees: [100],
              payerIsUser: false,
              minHopPrices: [],
            },
          },
          {
            index: 1,
            command: '0x07',
            name: 'Pay Portion Full Precision',
            allowRevert: false,
            detail: {
              kind: 'pay-portion-full-precision',
              token: WETH,
              recipient: FEE_COLLECTOR,
              portion: 5n * 10n ** 15n,
            },
          },
          {
            index: 2,
            command: '0x0c',
            name: 'Unwrap WETH',
            allowRevert: false,
            detail: {
              kind: 'unwrap-weth',
              recipient: account,
              amountMin: 17171399122616693n,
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
              recipient: account,
              amountMin: 0n,
            },
          },
        ],
      },
    });
  });

  it('keeps a V4 swap it cannot read as written, and the commands after it', () => {
    expect(decodeCalldata(ambireTxs.swapProxyV4.input)).toMatchObject({
      kind: 'swap-proxy-execute',
      execute: {
        commands: [
          {
            command: '0x10',
            name: 'V4 Swap',
            error: 'Unsupported command input',
            rawInput: expect.stringMatching(/^0x/),
          },
          { command: '0x07', detail: { kind: 'pay-portion-full-precision' } },
          { command: '0x04', detail: { kind: 'sweep', amountMin: 19533691n } },
          { command: '0x04', detail: { kind: 'sweep', token: NO_ADDRESS } },
        ],
      },
    });
  });

  it('names the selector of a route that does not decode', () => {
    expect(decodeCalldata('0x2894adf9deadbeef')).toEqual({
      kind: 'unknown-call',
      selector: '0x2894adf9',
    });
  });
});

describe('Universal Router 2.1 commands', () => {
  const v3Exact = (exactOut: boolean, path: `0x${string}`) =>
    encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amount, uint256 limit, bytes path, bool payerIsUser',
      ),
      [FEE_COLLECTOR, 1000n, 900n, path, true],
    );

  it('reads a V3 exact output path from the token sold', () => {
    const path = encodePacked(
      ['address', 'uint24', 'address', 'uint24', 'address'],
      [USDC, 3000, USDT, 500, WETH],
    );
    expect(
      decodeCalldata(routerCall('0x01', [v3Exact(true, path)])),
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
      decodeCalldata(routerCall('0x00', [v3Exact(false, path)])),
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

  it('refuses a transfer or sweep amount the router would read as a uint160', () => {
    const payment = (amount: bigint) =>
      encodeAbiParameters(
        parseAbiParameters('address token, address recipient, uint256 amount'),
        [USDC, FEE_COLLECTOR, amount],
      );
    const transfer = payment(2n ** 160n + 5n);
    const sweep = payment(2n ** 160n);
    expect(
      decodeCalldata(
        routerCall('0x020402', [transfer, sweep, payment(2n ** 160n - 1n)]),
      ),
    ).toMatchObject({
      commands: [
        {
          name: 'Permit2 Transfer From',
          error: 'Could not decode command input',
          rawInput: transfer,
        },
        {
          name: 'Sweep',
          error: 'Could not decode command input',
          rawInput: sweep,
        },
        { detail: { kind: 'permit2-transfer', amount: 2n ** 160n - 1n } },
      ],
    });
  });

  it('reads the minimum hop prices a 2.1 router takes after a swap', () => {
    const input = encodeAbiParameters(
      parseAbiParameters(
        'address recipient, uint256 amountIn, uint256 amountOutMin, address[] path, bool payerIsUser, uint256[] minHopPriceX36',
      ),
      [FEE_COLLECTOR, 1000n, 900n, [USDC, WETH], false, [7n, 8n]],
    );
    expect(decodeCalldata(routerCall('0x08', [input]))).toMatchObject({
      commands: [{ detail: { pool: 'V2', minHopPrices: [7n, 8n] } }],
    });
  });

  it('masks the command byte with 0x7f and names no byte from 0x40', () => {
    expect(
      decodeCalldata(routerCall('0x87a140', ['0x', '0x', '0x'])),
    ).toMatchObject({
      commands: [
        {
          command: '0x07',
          name: 'Pay Portion Full Precision',
          allowRevert: true,
        },
        {
          command: '0x21',
          name: 'Execute Sub Plan',
          allowRevert: true,
          error: 'Unsupported command input',
        },
        {
          command: '0x40',
          name: 'Unknown command 0x40',
          allowRevert: false,
          error: 'Unknown command',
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
      decodeCalldata(routerCall('0x070e', [portion, check])),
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
