import { zeroAddress } from 'viem';

import { getNativeCurrencySymbol } from '@/utils/chainMetadata';
import { customTokenRemarks } from '@/utils/customTokenChecks';
import type { DisplayRow } from '@/utils/eip7730/display';
import { checksumEthAddress } from '@/utils/ethereumAddress';
import {
  formatTokenAmount,
  lookupToken,
  type TokenMetadata,
} from '@/utils/tokenMetadata';
import { weiToNative, type DecodedCallArg } from '@/utils/txParser';

export const isZeroAddress = (address: string) => address === zeroAddress;

export const textRow = (label: string, value: string): DisplayRow => ({
  kind: 'text',
  label,
  value,
  warnings: [],
});

export const addressRow = (label: string, value: string): DisplayRow => ({
  kind: 'address',
  label,
  value,
  ens: true,
  warnings: [],
});

export const dataText = (data: string) => (data.length > 2 ? data : 'None');

export function argRow(arg: DecodedCallArg): DisplayRow {
  const label = `${arg.name} (${arg.type})`;
  return arg.type === 'address'
    ? addressRow(label, arg.value)
    : textRow(label, arg.value);
}

export const amountText = (amount: bigint, token: TokenMetadata | null) =>
  token ? formatTokenAmount(amount, token) : amount.toString();

export const tokenAmountRow = (
  label: string,
  amount: bigint,
  token: TokenMetadata | null,
): DisplayRow =>
  textRow(token ? label : `${label} (raw units)`, amountText(amount, token));

const nativeSymbol = (chainId: number | undefined) =>
  chainId === undefined ? 'ETH' : getNativeCurrencySymbol(chainId);

export const nativeValue = (wei: bigint, chainId: number | undefined) =>
  weiToNative(wei, nativeSymbol(chainId));

// ETH only where the contract pays it out as address(0).
export function tokenRow(
  label: string,
  address: string,
  chainId: number | undefined,
  ethAllowed = false,
): DisplayRow {
  if (isZeroAddress(address)) {
    return ethAllowed
      ? textRow(label, nativeSymbol(chainId))
      : addressRow(label, address);
  }
  const checksummed = checksumEthAddress(address);
  const token = lookupToken(chainId, checksummed);
  if (!token) {
    return {
      ...addressRow(label, checksummed),
      addToken: { chainId, address: checksummed },
    };
  }
  const { caption, warnings } = customTokenRemarks(token, chainId, checksummed);
  return {
    ...addressRow(label, checksummed),
    token,
    ...(caption && { caption }),
    warnings,
  };
}

export function amountRow(
  label: string,
  amount: bigint,
  tokenAddress: string,
  chainId: number | undefined,
  ethAllowed = false,
): DisplayRow {
  if (ethAllowed && isZeroAddress(tokenAddress)) {
    return textRow(label, nativeValue(amount, chainId));
  }
  const token = isZeroAddress(tokenAddress)
    ? null
    : lookupToken(chainId, tokenAddress);
  return tokenAmountRow(label, amount, token);
}
