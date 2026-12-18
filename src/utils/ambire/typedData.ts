import {
  domainType,
  encodeEip712Type,
  isJsonObject,
  isMiscasedAddress,
  miscasedFields,
  signedUint,
  toAddress,
  toChainId,
  toHexBytes,
  type Eip712RawTypedData,
} from '@/utils/eip712Reader';

import type { AmbireCall } from './calls';

export type AmbireAddressField = 'account' | `calls.${number}.to`;

export type AmbireTypedDataReview =
  | {
      kind: 'ambire-operation';
      chainId?: number;
      account: string;
      hash: string;
      miscased: AmbireAddressField[];
    }
  | {
      kind: 'ambire-execute';
      chainId?: number;
      account: string;
      nonce: bigint;
      calls: AmbireCall[];
      hash: string;
      miscased: AmbireAddressField[];
    }
  | {
      kind: 'ambire-user-operation';
      chainId?: number;
      account: string;
      nonce: bigint;
      initCode: string;
      accountGasLimits: string;
      preVerificationGas: bigint;
      gasFees: string;
      paymasterAndData: string;
      callData: string;
      calls: AmbireCall[];
      hash: string;
      miscased: AmbireAddressField[];
    };

function toBytes32(value: unknown): string | undefined {
  return typeof value === 'string' && /^0x[0-9a-fA-F]{64}$/.test(value)
    ? value
    : undefined;
}

// The account hashes exactly these types under exactly this domain; with any other the message is not its operation.
const AMBIRE_DOMAIN_TYPE =
  'EIP712Domain(string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)';
const AMBIRE_TRANSACTION_TYPE =
  'Transaction(address to,uint256 value,bytes data)';
const AMBIRE_TYPES = new Map([
  ['AmbireOperation', 'AmbireOperation(address account,bytes32 hash)'],
  [
    'AmbireExecuteAccountOp',
    `AmbireExecuteAccountOp(address account,uint256 chainId,uint256 nonce,Transaction[] calls,bytes32 hash)${AMBIRE_TRANSACTION_TYPE}`,
  ],
  [
    'Ambire4337AccountOp',
    `Ambire4337AccountOp(address account,uint256 chainId,uint256 nonce,bytes initCode,bytes32 accountGasLimits,uint256 preVerificationGas,bytes32 gasFees,bytes paymasterAndData,bytes callData,Transaction[] calls,bytes32 hash)${AMBIRE_TRANSACTION_TYPE}`,
  ],
]);

function isAmbireDomain(typed: Eip712RawTypedData): boolean {
  const { name, version, salt } = typed.domain;
  return (
    domainType(typed) === AMBIRE_DOMAIN_TYPE &&
    name === 'Ambire' &&
    version === '1' &&
    typeof salt === 'string' &&
    /^0x0{64}$/.test(salt)
  );
}

function listedCalls(
  value: unknown,
): { calls: AmbireCall[]; miscased: AmbireAddressField[] } | null {
  if (!Array.isArray(value)) return null;
  const calls: AmbireCall[] = [];
  const miscased: AmbireAddressField[] = [];
  for (const [i, call] of value.entries()) {
    if (!isJsonObject(call)) return null;
    const to = toAddress(call.to);
    const callValue = signedUint(call.value);
    const data = toHexBytes(call.data);
    if (!to || callValue === undefined || data === undefined) return null;
    if (typeof call.to === 'string' && isMiscasedAddress(call.to)) {
      miscased.push(`calls.${i}.to`);
    }
    calls.push({ to, value: callValue, data });
  }
  return { calls, miscased };
}

export function parseAmbireTypedData(
  typed: Eip712RawTypedData,
): AmbireTypedDataReview | null {
  const { primaryType, domain, message, types } = typed;
  const type = AMBIRE_TYPES.get(primaryType);
  if (!type || encodeEip712Type(primaryType, types) !== type) return null;
  if (!isAmbireDomain(typed)) return null;
  const account = toAddress(message.account);
  const hash = toBytes32(message.hash);
  if (!account || !hash) return null;
  const base = {
    chainId: toChainId(signedUint(domain.chainId)),
    account,
    hash,
  };
  const accountMiscased = miscasedFields({ account: message.account });
  if (primaryType === 'AmbireOperation') {
    return { kind: 'ambire-operation', ...base, miscased: accountMiscased };
  }

  const nonce = signedUint(message.nonce);
  const listed = listedCalls(message.calls);
  if (nonce === undefined || !listed) return null;
  const miscased = [...accountMiscased, ...listed.miscased];
  if (primaryType === 'AmbireExecuteAccountOp') {
    return {
      kind: 'ambire-execute',
      ...base,
      nonce,
      calls: listed.calls,
      miscased,
    };
  }

  const initCode = toHexBytes(message.initCode);
  const accountGasLimits = toBytes32(message.accountGasLimits);
  const preVerificationGas = signedUint(message.preVerificationGas);
  const gasFees = toBytes32(message.gasFees);
  const paymasterAndData = toHexBytes(message.paymasterAndData);
  const callData = toHexBytes(message.callData);
  if (
    initCode === undefined ||
    !accountGasLimits ||
    preVerificationGas === undefined ||
    !gasFees ||
    paymasterAndData === undefined ||
    callData === undefined
  ) {
    return null;
  }
  return {
    kind: 'ambire-user-operation',
    ...base,
    nonce,
    initCode,
    accountGasLimits,
    preVerificationGas,
    gasFees,
    paymasterAndData,
    callData,
    calls: listed.calls,
    miscased,
  };
}
