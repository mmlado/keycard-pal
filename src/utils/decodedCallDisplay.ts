import { UNLIMITED_APPROVAL_WARNING } from '@/constants/approval';
import {
  DELEGATE_CALL_WARNING,
  SAFE_MULTI_SEND_VERSIONS,
  UNKNOWN_MULTI_SEND_WARNING,
  ZERO_ADDRESS_CALL_WARNING,
} from '@/constants/safe';

import { MAX_CALL_DEPTH } from '@/utils/callDescription';
import { customTokenRemarks } from '@/utils/customTokenChecks';
import {
  addressRow,
  amountText,
  argRow,
  isZeroAddress,
  nativeValue,
  textRow,
  tokenAmountRow,
} from '@/utils/displayRows';
import type {
  CallPlace,
  DisplayNode,
  DisplayRow,
} from '@/utils/eip7730/display';
import { checksumEthAddress } from '@/utils/ethereumAddress';
import { displaySocketGateway } from '@/utils/socketGatewayDisplay';
import { lookupToken, type TokenMetadata } from '@/utils/tokenMetadata';
import {
  decodeCalldata,
  type DecodedCall,
  type MultiSendCall,
  type SafeOperation,
} from '@/utils/txParser';
import {
  displaySwapProxy,
  displayUniversalRouter,
} from '@/utils/universalRouterDisplay';

const UINT256_MAX = 2n ** 256n - 1n;

export function tokenContractRows(
  token: TokenMetadata | null,
  tokenContract: string | undefined,
  chainId: number | undefined,
): DisplayNode[] {
  if (!tokenContract) {
    return token ? [{ kind: 'token', token, warnings: [] }] : [];
  }
  const address = checksumEthAddress(tokenContract);
  const contractRow: DisplayNode = {
    kind: 'address',
    label: 'Token contract',
    value: address,
    ens: true,
    warnings: [],
    ...(!token && { addToken: { chainId, address } }),
  };
  if (!token) return [contractRow];
  const { caption, warnings } = customTokenRemarks(token, chainId, address);
  return [
    { kind: 'token', token, ...(caption && { caption }), warnings },
    contractRow,
  ];
}

// A MultiSend batch's calls carry their own warnings, but only where the review shows it decoded.
export function delegateCallWarnings(
  target: string | undefined,
  depth: number,
  data: string | undefined,
): string[] {
  const batch =
    target &&
    SAFE_MULTI_SEND_VERSIONS.has(target.toLowerCase()) &&
    depth <= MAX_CALL_DEPTH &&
    data !== undefined
      ? decodeCalldata(data)
      : null;
  return batch?.kind === 'multi-send' && !batch.malformed
    ? []
    : [DELEGATE_CALL_WARNING];
}

// The call may end up past the review's limit, so its batch is decoded only once it is described.
function operationRow(
  operation: SafeOperation,
  target: string,
  depth: number,
  data: string,
): DisplayRow {
  return operation === 'call'
    ? textRow('Operation', 'Call')
    : {
        ...textRow('Operation', 'Delegate call'),
        warnings: [DELEGATE_CALL_WARNING],
        delegateCall: { target, depth, data },
      };
}

function multiSendItem(
  sub: MultiSendCall,
  index: number,
  count: number,
  place: CallPlace,
  zeroIsSafe: boolean,
): DisplayNode {
  const isCall = sub.operation === 'call';
  return {
    kind: 'item',
    title: `Call ${index + 1} of ${count}`,
    nodes: [
      operationRow(sub.operation, sub.to, place.depth + 1, sub.data),
      // A delegate call carries no value.
      ...(isCall
        ? [textRow('Value', nativeValue(sub.value, place.chainId))]
        : []),
      ...(zeroIsSafe && isZeroAddress(sub.to)
        ? [{ kind: 'warning' as const, text: ZERO_ADDRESS_CALL_WARNING }]
        : []),
      {
        kind: 'call',
        request: {
          chainId: place.chainId,
          contract: sub.to,
          data: sub.data,
          ...(isCall && { value: sub.value.toString() }),
          depth: place.depth + 1,
        },
      },
    ],
  };
}

function displaySafeExecTransaction(
  call: Extract<DecodedCall, { kind: 'safe-exec-transaction' }>,
  place: CallPlace,
): DisplayNode[] {
  const isCall = call.operation === 'call';
  return [
    { kind: 'section', title: 'Safe Transaction' },
    addressRow('To', call.to),
    operationRow(call.operation, call.to, place.depth + 1, call.data),
    ...(isCall
      ? [textRow('Value', nativeValue(call.value, place.chainId))]
      : []),
    // A block keeps the inner call's own section apart from the rows below.
    {
      kind: 'item',
      nodes: [
        {
          kind: 'call',
          calleeShown: true,
          request: {
            chainId: place.chainId,
            contract: call.to,
            data: call.data,
            // A delegate call carries no value.
            ...(isCall && { value: call.value.toString() }),
            depth: place.depth + 1,
          },
        },
      ],
    },
    textRow('Safe tx gas', call.safeTxGas.toString()),
    textRow('Base gas', call.baseGas.toString()),
    textRow('Gas price', call.gasPrice.toString()),
    addressRow('Gas token', call.gasToken),
    addressRow('Refund receiver', call.refundReceiver),
    textRow('Signatures', `${(call.signatures.length - 2) / 2} bytes`),
  ];
}

function displayMultiSend(
  call: Extract<DecodedCall, { kind: 'multi-send' }>,
  place: CallPlace,
): DisplayNode[] {
  const version = place.contract
    ? SAFE_MULTI_SEND_VERSIONS.get(place.contract.toLowerCase())
    : undefined;
  const nodes: DisplayNode[] = [{ kind: 'section', title: 'Safe MultiSend' }];
  if (!version) {
    nodes.push({ kind: 'warning', text: UNKNOWN_MULTI_SEND_WARNING });
  }
  if (call.malformed) {
    nodes.push(
      { kind: 'warning', text: call.malformed.error },
      textRow('Transactions', call.malformed.rawInput),
    );
    return nodes;
  }
  if (call.calls.length === 0) {
    nodes.push(textRow('Calls', 'None'));
  }
  // Before 1.5.0 the zero address is called as written.
  const zeroIsSafe = !version || version === '1.5.0';
  return [
    ...nodes,
    ...call.calls.map((sub, i) =>
      multiSendItem(sub, i, call.calls.length, place, zeroIsSafe),
    ),
  ];
}

export function displayDecodedCall(
  call: DecodedCall,
  tokenContract: string | undefined,
  chainId: number | undefined,
  depth = 0,
): DisplayNode[] {
  switch (call.kind) {
    case 'erc20-transfer': {
      const token = lookupToken(chainId, tokenContract);
      return [
        { kind: 'section', title: 'ERC-20 Transfer' },
        ...tokenContractRows(token, tokenContract, chainId),
        addressRow('Recipient', call.to),
        tokenAmountRow('Amount', call.amount, token),
      ];
    }
    case 'erc20-transferFrom': {
      const token = lookupToken(chainId, tokenContract);
      return [
        { kind: 'section', title: 'ERC-20 Transfer From' },
        ...tokenContractRows(token, tokenContract, chainId),
        addressRow('From', call.from),
        addressRow('Recipient', call.to),
        tokenAmountRow('Amount', call.amount, token),
      ];
    }
    case 'erc20-approve': {
      const token = lookupToken(chainId, tokenContract);
      const unlimited = call.amount === UINT256_MAX;
      const allowance = unlimited
        ? token
          ? `Unlimited ${token.symbol}`
          : 'Unlimited'
        : amountText(call.amount, token);
      return [
        { kind: 'section', title: 'ERC-20 Approve' },
        ...tokenContractRows(token, tokenContract, chainId),
        addressRow('Spender', call.spender),
        {
          ...textRow('Allowance', allowance),
          warnings: unlimited ? [UNLIMITED_APPROVAL_WARNING] : [],
        },
      ];
    }
    case 'contract-call':
      return [
        { kind: 'section', title: 'Contract Call' },
        textRow('Function', call.signature),
        ...call.args.map(argRow),
        ...(call.highRisk
          ? [
              {
                kind: 'warning' as const,
                text: `High-risk approval: ${
                  call.risk ?? 'review this contract permission carefully'
                }`,
              },
            ]
          : []),
      ];
    case 'universal-router-execute':
      return displayUniversalRouter(call, chainId);
    case 'swap-proxy-execute':
      return displaySwapProxy(call, tokenContract, chainId);
    case 'multi-send':
      return displayMultiSend(call, {
        chainId,
        contract: tokenContract,
        depth,
      });
    case 'safe-exec-transaction':
      return displaySafeExecTransaction(call, {
        chainId,
        contract: tokenContract,
        depth,
      });
    case 'socket-gateway':
      return displaySocketGateway(call, chainId);
    case 'unknown-call':
    case 'misencoded-call':
      return [textRow('Contract call', call.selector)];
  }
}
