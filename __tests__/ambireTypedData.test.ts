import { recoverAddress } from 'viem';

import {
  AMBIRE_CALLS_MISMATCH_WARNING,
  AMBIRE_HASH_ONLY_WARNING,
  AMBIRE_SKIPPED_CALL_WARNING,
} from '../src/constants/ambire';
import { MISCASED_ADDRESS_WARNING } from '../src/constants/eip712';

import { displayAmbireTypedData } from '../src/utils/ambire/display';
import type { AmbireTypedDataReview } from '../src/utils/ambire/typedData';
import { parseEip712Summary } from '../src/utils/eip712';
import * as eip7730Lookup from '../src/utils/eip7730/lookup';
import { classifyEthPayload } from '../src/utils/ethPayload';

import { outline } from './displayOutline.testUtils';
import userOperation from './fixtures/ambire/userOperation.json';

const ACCOUNT = '0x1807f587e21c6aA57f377E9955eD6fd2DEf80A9B';
const RECIPIENT = '0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
// Mixed case, not the EIP-55 form of RECIPIENT.
const MISCASED = '0xd3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
const ZERO = '0x0000000000000000000000000000000000000000';
const HASH = `0x${'ab'.repeat(32)}`;
const SALT = `0x${'00'.repeat(32)}`;

const DOMAIN_TYPE = [
  { name: 'name', type: 'string' },
  { name: 'version', type: 'string' },
  { name: 'chainId', type: 'uint256' },
  { name: 'verifyingContract', type: 'address' },
  { name: 'salt', type: 'bytes32' },
];
const TRANSACTION_TYPE = [
  { name: 'to', type: 'address' },
  { name: 'value', type: 'uint256' },
  { name: 'data', type: 'bytes' },
];

type TypedData = {
  types: Record<string, { name: string; type: string }[]>;
  primaryType: string;
  domain: Record<string, unknown>;
  message: Record<string, unknown>;
};

const domain = {
  name: 'Ambire',
  version: '1',
  chainId: 1,
  verifyingContract: ACCOUNT,
  salt: SALT,
};

// As ambire-common's getTypedData builds it.
const operation = (account = ACCOUNT): TypedData => ({
  types: {
    EIP712Domain: DOMAIN_TYPE,
    AmbireOperation: [
      { name: 'account', type: 'address' },
      { name: 'hash', type: 'bytes32' },
    ],
  },
  primaryType: 'AmbireOperation',
  domain,
  message: { account, hash: HASH },
});

const executeOp = (calls: unknown[]): TypedData => ({
  types: {
    EIP712Domain: DOMAIN_TYPE,
    Transaction: TRANSACTION_TYPE,
    AmbireExecuteAccountOp: [
      { name: 'account', type: 'address' },
      { name: 'chainId', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'calls', type: 'Transaction[]' },
      { name: 'hash', type: 'bytes32' },
    ],
  },
  primaryType: 'AmbireExecuteAccountOp',
  domain,
  message: { account: ACCOUNT, chainId: '1', nonce: '7', calls, hash: HASH },
});

const hex = (typedData: unknown) =>
  Buffer.from(JSON.stringify(typedData), 'utf8').toString('hex');

const special = (typedData: unknown) =>
  parseEip712Summary(hex(typedData))?.special;

function display(typedData: unknown): string[] {
  const review = special(typedData) as AmbireTypedDataReview;
  return outline(displayAmbireTypedData(review, 1));
}

const userOp = userOperation.typedData;

// What the app decodes itself, whatever a later registry describes.
beforeEach(() => {
  jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('a real Ambire user operation', () => {
  it('signs the digest the account verified on chain', async () => {
    const payload = classifyEthPayload(hex(userOp), 2);
    if (payload.kind !== 'eip712-json') throw new Error(payload.kind);
    await expect(
      recoverAddress({
        hash: payload.digest as `0x${string}`,
        signature: userOperation.signature as `0x${string}`,
      }),
    ).resolves.toBe(ACCOUNT);
  });

  it('reads every field the signature covers', () => {
    expect(special(userOp)).toEqual({
      kind: 'ambire-user-operation',
      chainId: 1,
      account: ACCOUNT,
      nonce: 1n,
      initCode: '0x',
      accountGasLimits: userOp.message.accountGasLimits,
      preVerificationGas: 73008n,
      gasFees: userOp.message.gasFees,
      paymasterAndData: userOp.message.paymasterAndData,
      callData: userOp.message.callData,
      calls: userOp.message.calls.map(call => ({
        to: call.to,
        value: BigInt(call.value),
        data: call.data,
      })),
      hash: userOp.message.hash,
      miscased: [],
    });
  });

  it('shows what the operation runs, and what it may cost', () => {
    const lines = display(userOp);
    expect(lines.slice(0, 5)).toEqual([
      '# Ambire User Operation',
      `Account: ${ACCOUNT}`,
      'Nonce: 1',
      '-',
      '  # Ambire Account Batch',
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        '  Call 2 of 3',
        '    # Uniswap SwapProxy',
        '      Command 1: V2 Swap Exact In',
        `      Token out: 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2 [WETH]`,
        '      Command 3: Unwrap WETH',
        `      Recipient: ${ACCOUNT}`,
      ]),
    );
    expect(lines.slice(-7)).toEqual([
      'Paymaster: 0xBB928A44c681f57fb5fE7C13e6D1e014d92a1251',
      'Verification gas limit: 51698',
      'Call gas limit: 312993',
      'Pre-verification gas: 73008',
      'Max fee: 0.209981223 Gwei',
      'Priority fee: 0.08625 Gwei',
      `User operation hash: ${userOp.message.hash}`,
    ]);
    expect(lines).not.toContain(`! ${AMBIRE_CALLS_MISMATCH_WARNING}`);
  });

  it('warns when the calls listed are not the calls it runs', () => {
    const fewer = {
      ...userOp,
      message: { ...userOp.message, calls: userOp.message.calls.slice(1) },
    };
    expect(display(fewer)[3]).toBe(`! ${AMBIRE_CALLS_MISMATCH_WARNING}`);
  });

  it('lists no calls for call data the account does not hash calls from', () => {
    const other = (calls: unknown[]) => ({
      ...userOp,
      message: { ...userOp.message, callData: '0x12345678', calls },
    });
    expect(display(other([]))).not.toContain(
      `! ${AMBIRE_CALLS_MISMATCH_WARNING}`,
    );
    expect(display(other(userOp.message.calls))).toContain(
      `! ${AMBIRE_CALLS_MISMATCH_WARNING}`,
    );
  });

  it('names an account factory and a paymaster without data', () => {
    const factory = '0x26cE6745A633030A6faC5e64e41D21fb6246dc2d';
    const lines = display({
      ...userOp,
      message: {
        ...userOp.message,
        initCode: `${factory}1234`,
        paymasterAndData: '0x',
      },
    });
    expect(lines).toContain(`Account factory: ${factory}`);
    expect(lines).toContain('Paymaster: None');
  });
});

describe('an AmbireOperation', () => {
  it('warns that it signs only a hash', () => {
    expect(display(operation())).toEqual([
      '# Ambire Operation',
      `! ${AMBIRE_HASH_ONLY_WARNING}`,
      `Account: ${ACCOUNT}`,
      `Hash: ${HASH}`,
    ]);
  });

  it('warns under an account written with a wrong checksum', () => {
    expect(
      display({
        ...operation(MISCASED),
        domain: { ...domain, verifyingContract: RECIPIENT },
      }),
    ).toEqual(
      expect.arrayContaining([
        `Account: ${RECIPIENT}`,
        `  ! ${MISCASED_ADDRESS_WARNING}`,
      ]),
    );
  });
});

describe('an AmbireExecuteAccountOp', () => {
  it('lists each call it authorizes, with the callee it names', () => {
    expect(
      display(
        executeOp([
          { to: MISCASED, value: '1000000000000000000', data: '0xcafebabe' },
          { to: ZERO, value: '0', data: '0xdeadbeef' },
        ]),
      ),
    ).toEqual([
      '# Ambire Account Operation',
      `Account: ${ACCOUNT}`,
      'Nonce: 7',
      'Call 1 of 2',
      `  To: ${RECIPIENT}`,
      `    ! ${MISCASED_ADDRESS_WARNING}`,
      '  Value: 1 ETH',
      '  Contract call: 0xcafebabe',
      '  Data: 0xcafebabe',
      'Call 2 of 2',
      `  To: ${ZERO}`,
      '  Value: 0',
      `  ! ${AMBIRE_SKIPPED_CALL_WARNING}`,
      '  Contract call: 0xdeadbeef',
      '  Data: 0xdeadbeef',
      `Hash: ${HASH}`,
    ]);
  });

  it('says when it authorizes no calls', () => {
    expect(display(executeOp([]))).toContain('Calls: None');
  });
});

describe('typed data that is not an Ambire account operation', () => {
  it('gets no Ambire review under another domain', () => {
    expect(
      special({ ...operation(), domain: { ...domain, name: 'Ambire2' } }),
    ).toBeUndefined();
    expect(
      special({ ...operation(), domain: { ...domain, salt: HASH } }),
    ).toBeUndefined();
    const unsalted = {
      name: domain.name,
      version: domain.version,
      chainId: domain.chainId,
      verifyingContract: domain.verifyingContract,
    };
    expect(
      special({
        ...operation(),
        types: { ...operation().types, EIP712Domain: DOMAIN_TYPE.slice(0, 4) },
        domain: unsalted,
      }),
    ).toBeUndefined();
  });

  it('gets no Ambire review under other types', () => {
    const op = operation();
    expect(
      special({
        ...op,
        types: {
          ...op.types,
          AmbireOperation: [
            ...op.types.AmbireOperation,
            { name: 'note', type: 'string' },
          ],
        },
        message: { ...op.message, note: 'x' },
      }),
    ).toBeUndefined();
  });

  it('gets no Ambire review when a call is not one', () => {
    const summary = parseEip712Summary(
      hex(executeOp([{ to: RECIPIENT, value: '0', data: 'calldata' }])),
    );
    expect(summary).not.toBeNull();
    expect(summary?.special).toBeUndefined();
  });
});
