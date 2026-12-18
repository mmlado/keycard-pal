// Apart from eip712.ts, so a review that eip712.ts imports can read typed data without a require cycle.
import { getTypesForEIP712Domain, type TypedDataDomain } from 'viem';

import { checksumEthAddress } from './ethereumAddress';

export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export type JsonObject = { [key: string]: JsonValue };

export type Eip712RawTypedData = {
  domain: Record<string, unknown>;
  /** Only the values the signature covers. */
  message: Record<string, unknown>;
  /** Empty when the request names none, which the classification refuses. */
  primaryType: string;
  types: Record<string, unknown>;
};

export const ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;

export function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export type Eip712Member = { name: string; type: string };

export function structMembers(
  types: Record<string, unknown>,
  name: string,
): Eip712Member[] | null {
  const members = types[name];
  if (!Array.isArray(members)) return null;
  return members.filter(
    (m): m is Eip712Member =>
      isJsonObject(m) &&
      typeof m.name === 'string' &&
      typeof m.type === 'string',
  );
}

// The domain type viem hashes: the declared one, else the one it derives from the domain.
export function domainMembersOf(data: Eip712RawTypedData): Eip712Member[] {
  return (
    structMembers(data.types, 'EIP712Domain') ??
    getTypesForEIP712Domain({ domain: data.domain as TypedDataDomain })
  );
}

export function domainType(typed: Eip712RawTypedData): string {
  return `EIP712Domain(${domainMembersOf(typed)
    .map(m => `${m.type} ${m.name}`)
    .join(',')})`;
}

export function encodeEip712Type(
  primaryType: string,
  types: Record<string, unknown>,
): string | null {
  const referenced = new Set<string>();
  const visit = (name: string) => {
    if (referenced.has(name)) return;
    const members = structMembers(types, name);
    if (!members) return;
    referenced.add(name);
    members.forEach(m => visit(m.type.replace(/\[\d*\]/g, '')));
  };
  visit(primaryType);
  if (!referenced.has(primaryType)) return null;
  referenced.delete(primaryType);
  return [primaryType, ...[...referenced].sort()]
    .map(
      name =>
        `${name}(${structMembers(types, name)!
          .map(m => `${m.type} ${m.name}`)
          .join(',')})`,
    )
    .join('');
}

// All lower or all upper case carries no checksum.
export function isMiscasedAddress(value: string): boolean {
  if (!ADDRESS_RE.test(value)) return false;
  const body = value.slice(2);
  return (
    /[a-f]/.test(body) &&
    /[A-F]/.test(body) &&
    checksumEthAddress(value) !== value
  );
}

/** The fields whose address the request wrote with a wrong checksum. */
export function miscasedFields<K extends string>(
  values: Record<K, unknown>,
): K[] {
  return (Object.keys(values) as K[]).filter(key => {
    const value = values[key];
    return typeof value === 'string' && isMiscasedAddress(value);
  });
}

export function toAddress(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return ADDRESS_RE.test(value) ? checksumEthAddress(value) : undefined;
}

export function toHexBytes(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  return /^0x[0-9a-fA-F]*$/.test(value) ? value : undefined;
}

export function toBigIntValue(value: unknown): bigint | undefined {
  try {
    if (typeof value === 'bigint') return value;
    if (typeof value === 'number' && Number.isSafeInteger(value)) {
      return BigInt(value);
    }
    if (typeof value === 'string' && /^\d+$/.test(value)) {
      return BigInt(value);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

// viem hashes a uint through BigInt, so "0x01", " 1" and true sign as 1.
export function signedUint(value: unknown): bigint | undefined {
  try {
    return BigInt(value as string);
  } catch {
    return undefined;
  }
}

export function toChainId(value: unknown): number | undefined {
  const chainId = toBigIntValue(value);
  if (chainId === undefined) return undefined;
  const numeric = Number(chainId);
  return Number.isSafeInteger(numeric) ? numeric : undefined;
}
