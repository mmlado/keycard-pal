import { getContractAddress, isAddress, toHex, type Hex } from 'viem';

import {
  AMBIRE_CALLS_MISMATCH_WARNING,
  AMBIRE_FALLBACK_HANDLER_WARNING,
  AMBIRE_HASH_ONLY_WARNING,
  AMBIRE_PRIVILEGE_WARNING,
  AMBIRE_SKIPPED_CALL_WARNING,
  AMBIRE_ZERO_ADDRESS_CALL_WARNING,
} from '@/constants/ambire';
import { MISCASED_ADDRESS_WARNING } from '@/constants/eip712';

import { getNativeCurrencySymbol } from '@/utils/chainMetadata';
import type {
  CallPlace,
  DisplayNode,
  DisplayRow,
} from '@/utils/eip7730/display';
import { checksumEthAddress } from '@/utils/ethereumAddress';
import { weiToGwei, weiToNative } from '@/utils/txParser';

import {
  ambireUserOperationCalls,
  type AmbireCall,
  type AmbireDecodedCall,
} from './calls';
import type { AmbireTypedDataReview } from './typedData';

const ZERO_ADDRESS = /^0x0{40}$/i;
const ZERO_WORD = /^0x0{64}$/i;
const FALLBACK_HANDLER_SLOT = /^0x0{36}6969$/i;
const UINT128 = 2n ** 128n;
const ADDRESS_HEX_LENGTH = 42;

const textRow = (label: string, value: string): DisplayRow => ({
  kind: 'text',
  label,
  value,
  warnings: [],
});

const addressRow = (
  label: string,
  value: string,
  warnings: string[] = [],
): DisplayRow => ({ kind: 'address', label, value, ens: true, warnings });

const nativeValue = (wei: bigint, chainId: number | undefined) =>
  weiToNative(
    wei,
    chainId === undefined ? 'ETH' : getNativeCurrencySymbol(chainId),
  );

function callItems(
  calls: AmbireCall[],
  place: CallPlace,
  zeroAddressWarning: string | undefined,
  // Typed data names each callee in a To row, which carries its checksum warning.
  toWarnings?: (index: number) => string[],
): DisplayNode[] {
  return calls.map(
    (sub, i): DisplayNode => ({
      kind: 'item',
      title: `Call ${i + 1} of ${calls.length}`,
      nodes: [
        ...(toWarnings ? [addressRow('To', sub.to, toWarnings(i))] : []),
        textRow('Value', nativeValue(sub.value, place.chainId)),
        ...(zeroAddressWarning && ZERO_ADDRESS.test(sub.to)
          ? [{ kind: 'warning' as const, text: zeroAddressWarning }]
          : []),
        {
          kind: 'call',
          ...(toWarnings && { calleeShown: true }),
          request: {
            chainId: place.chainId,
            contract: sub.to,
            data: sub.data,
            value: sub.value.toString(),
            depth: place.depth + 1,
          },
        },
      ],
    }),
  );
}

export function displayAmbireBatch(
  call: Extract<AmbireDecodedCall, { kind: 'ambire-batch' }>,
  place: CallPlace,
): DisplayNode[] {
  const { deploy, signature } = call;
  const account =
    deploy && place.contract && isAddress(place.contract, { strict: false })
      ? getContractAddress({
          opcode: 'CREATE2',
          from: checksumEthAddress(place.contract) as Hex,
          salt: toHex(deploy.salt, { size: 32 }),
          bytecode: deploy.code as Hex,
        })
      : undefined;
  return [
    {
      kind: 'section',
      title: deploy ? 'Ambire Account Deployment' : 'Ambire Account Batch',
    },
    ...(account ? [addressRow('Account', account)] : []),
    ...(call.calls.length === 0 ? [textRow('Calls', 'None')] : []),
    ...callItems(
      call.calls,
      place,
      call.entry === 'executeBySelfSingle'
        ? undefined
        : AMBIRE_ZERO_ADDRESS_CALL_WARNING,
    ),
    ...(signature
      ? [textRow('Signature', `${(signature.length - 2) / 2} bytes`)]
      : []),
  ];
}

export function displayAmbirePrivilege(
  call: Extract<AmbireDecodedCall, { kind: 'ambire-set-privilege' }>,
): DisplayNode[] {
  if (FALLBACK_HANDLER_SLOT.test(call.address)) {
    // A v2 account reads the handler from the word's low 20 bytes.
    const handler = `0x${call.privilege.slice(-40)}`;
    return [
      { kind: 'section', title: 'Ambire Account Fallback Handler' },
      ZERO_ADDRESS.test(handler)
        ? textRow('Fallback handler', 'None')
        : addressRow('Fallback handler', checksumEthAddress(handler), [
            AMBIRE_FALLBACK_HANDLER_WARNING,
          ]),
    ];
  }
  const revoked = ZERO_WORD.test(call.privilege);
  return [
    { kind: 'section', title: 'Ambire Account Privilege' },
    addressRow('Address', call.address),
    {
      ...textRow('Privilege', revoked ? 'None' : call.privilege),
      warnings: revoked ? [] : [AMBIRE_PRIVILEGE_WARNING],
    },
  ];
}

// ERC-4337 packs two 128-bit values into each of these words, the first in the high half.
function unpack(word: string): [bigint, bigint] {
  const value = BigInt(word);
  return [value / UINT128, value % UINT128];
}

const sameCalls = (a: AmbireCall[], b: AmbireCall[]) =>
  a.length === b.length &&
  a.every(
    (call, i) =>
      call.to.toLowerCase() === b[i].to.toLowerCase() &&
      call.value === b[i].value &&
      call.data.toLowerCase() === b[i].data.toLowerCase(),
  );

// Both fields start with the address of the contract they name.
function leadingAddressRows(
  hex: string,
  label: string,
  rawLabel: string,
): DisplayRow[] {
  if (hex.length <= 2) return [];
  return hex.length >= ADDRESS_HEX_LENGTH
    ? [addressRow(label, checksumEthAddress(hex.slice(0, ADDRESS_HEX_LENGTH)))]
    : [textRow(rawLabel, hex)];
}

function userOperationNodes(
  review: Extract<AmbireTypedDataReview, { kind: 'ambire-user-operation' }>,
  chainId: number | undefined,
): DisplayNode[] {
  const [verificationGasLimit, callGasLimit] = unpack(review.accountGasLimits);
  const [priorityFee, maxFee] = unpack(review.gasFees);
  const hashed = ambireUserOperationCalls(review.callData);
  return [
    ...(hashed && sameCalls(hashed, review.calls)
      ? []
      : [{ kind: 'warning' as const, text: AMBIRE_CALLS_MISMATCH_WARNING }]),
    // A block keeps the call's own section apart from the rows below.
    {
      kind: 'item',
      nodes: [
        {
          kind: 'call',
          calleeShown: true,
          request: {
            chainId,
            contract: review.account,
            data: review.callData,
            depth: 1,
          },
        },
      ],
    },
    ...leadingAddressRows(review.initCode, 'Account factory', 'Init code'),
    ...(review.paymasterAndData.length > 2
      ? leadingAddressRows(
          review.paymasterAndData,
          'Paymaster',
          'Paymaster and data',
        )
      : [textRow('Paymaster', 'None')]),
    textRow('Verification gas limit', verificationGasLimit.toString()),
    textRow('Call gas limit', callGasLimit.toString()),
    textRow('Pre-verification gas', review.preVerificationGas.toString()),
    textRow('Max fee', weiToGwei(maxFee)),
    textRow('Priority fee', weiToGwei(priorityFee)),
    textRow('User operation hash', review.hash),
  ];
}

/** An Ambire account's own EIP-712 message: what it runs, or that it hides it behind a hash. */
export function displayAmbireTypedData(
  review: AmbireTypedDataReview,
  chainId: number | undefined,
): DisplayNode[] {
  const miscased = (field: string) =>
    review.miscased.some(m => m === field) ? [MISCASED_ADDRESS_WARNING] : [];
  const account = addressRow('Account', review.account, miscased('account'));
  switch (review.kind) {
    case 'ambire-operation':
      return [
        { kind: 'section', title: 'Ambire Operation' },
        { kind: 'warning', text: AMBIRE_HASH_ONLY_WARNING },
        account,
        textRow('Hash', review.hash),
      ];
    case 'ambire-execute':
      return [
        { kind: 'section', title: 'Ambire Account Operation' },
        account,
        textRow('Nonce', review.nonce.toString()),
        ...(review.calls.length === 0 ? [textRow('Calls', 'None')] : []),
        ...callItems(
          review.calls,
          { chainId, contract: review.account, depth: 0 },
          AMBIRE_SKIPPED_CALL_WARNING,
          i => miscased(`calls.${i}.to`),
        ),
        textRow('Hash', review.hash),
      ];
    case 'ambire-user-operation':
      return [
        { kind: 'section', title: 'Ambire User Operation' },
        account,
        textRow('Nonce', review.nonce.toString()),
        ...userOperationNodes(review, chainId),
      ];
  }
}
