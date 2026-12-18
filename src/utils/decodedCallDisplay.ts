import { formatUnits } from 'viem';

import { UNLIMITED_APPROVAL_WARNING } from '@/constants/approval';
import {
  DELEGATE_CALL_WARNING,
  SAFE_MULTI_SEND_VERSIONS,
  UNKNOWN_MULTI_SEND_WARNING,
  ZERO_ADDRESS_CALL_WARNING,
} from '@/constants/safe';
import {
  CALLER_PAYS_ROUTER_BALANCE_WARNING,
  SWAP_PROXY_MSG_SENDER_WARNING,
  UNIVERSAL_ROUTERS,
  UNKNOWN_ROUTER_WARNING,
} from '@/constants/uniswap';

import {
  displayAmbireBatch,
  displayAmbirePrivilege,
} from '@/utils/ambire/display';
import { MAX_CALL_DEPTH } from '@/utils/callDescription';
import { getNativeCurrencySymbol } from '@/utils/chainMetadata';
import { customTokenRemarks } from '@/utils/customTokenChecks';
import type {
  CallPlace,
  DisplayNode,
  DisplayRow,
} from '@/utils/eip7730/display';
import { checksumEthAddress } from '@/utils/ethereumAddress';
import {
  formatTokenAmount,
  lookupToken,
  type TokenMetadata,
} from '@/utils/tokenMetadata';
import {
  decodeCalldata,
  weiToNative,
  type DecodedCall,
  type DecodedCallArg,
  type MultiSendCall,
  type RouterCommandDetail,
  type RouterSwap,
  type SafeOperation,
  type UniversalRouterExecute,
} from '@/utils/txParser';

const UINT256_MAX = 2n ** 256n - 1n;
const ZERO_ADDRESS = /^0x0{40}$/i;
const MSG_SENDER = '0x0000000000000000000000000000000000000001';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const CONTRACT_BALANCE = 2n ** 255n;
const ROUTER_BALANCE = "The router's whole balance";

const textRow = (label: string, value: string): DisplayRow => ({
  kind: 'text',
  label,
  value,
  warnings: [],
});

const addressRow = (label: string, value: string): DisplayRow => ({
  kind: 'address',
  label,
  value,
  ens: true,
  warnings: [],
});

function argRow(arg: DecodedCallArg): DisplayRow {
  const label = `${arg.name} (${arg.type})`;
  return arg.type === 'address'
    ? addressRow(label, arg.value)
    : textRow(label, arg.value);
}

const amountText = (amount: bigint, token: TokenMetadata | null) =>
  token ? formatTokenAmount(amount, token) : amount.toString();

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

// Every Safe batch delegate calls MultiSend, and its calls carry their own warnings,
// but only where the review shows the decoded batch.
export function delegateCallWarnings(
  target: string | undefined,
  depth: number,
  data: string | undefined,
): string[] {
  const batch =
    data !== undefined && depth <= MAX_CALL_DEPTH ? decodeCalldata(data) : null;
  return target &&
    SAFE_MULTI_SEND_VERSIONS.has(target.toLowerCase()) &&
    batch?.kind === 'multi-send' &&
    !batch.malformed
    ? []
    : [DELEGATE_CALL_WARNING];
}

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
        warnings: delegateCallWarnings(target, depth, data),
      };
}

const nativeValue = (wei: bigint, chainId: number | undefined) =>
  weiToNative(
    wei,
    chainId === undefined ? 'ETH' : getNativeCurrencySymbol(chainId),
  );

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
      ...(zeroIsSafe && /^0x0{40}$/.test(sub.to)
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

const nativeSymbol = (chainId: number | undefined) =>
  chainId === undefined ? 'ETH' : getNativeCurrencySymbol(chainId);

// ETH only where the router pays it out as address(0).
function tokenRow(
  label: string,
  address: string,
  chainId: number | undefined,
  ethAllowed = false,
): DisplayRow {
  if (ZERO_ADDRESS.test(address)) {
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

function amountRow(
  label: string,
  amount: bigint,
  tokenAddress: string,
  chainId: number | undefined,
  ethAllowed = false,
): DisplayRow {
  if (ethAllowed && ZERO_ADDRESS.test(tokenAddress)) {
    return textRow(label, nativeValue(amount, chainId));
  }
  const token = ZERO_ADDRESS.test(tokenAddress)
    ? null
    : lookupToken(chainId, tokenAddress);
  return token
    ? textRow(label, formatTokenAmount(amount, token))
    : textRow(`${label} (raw units)`, amount.toString());
}

function recipientRow(recipient: string, viaProxy: boolean): DisplayRow {
  const lower = recipient.toLowerCase();
  if (lower === MSG_SENDER) {
    return viaProxy
      ? {
          ...textRow('Recipient', 'SwapProxy (MSG_SENDER)'),
          warnings: [SWAP_PROXY_MSG_SENDER_WARNING],
        }
      : textRow('Recipient', 'The caller (MSG_SENDER)');
  }
  return lower === ADDRESS_THIS
    ? textRow('Recipient', 'The router (ADDRESS_THIS)')
    : addressRow('Recipient', recipient);
}

const percent = (value: bigint, decimals: number) =>
  `${formatUnits(value, decimals)}%`;

function swapRows(
  swap: RouterSwap,
  chainId: number | undefined,
  viaProxy: boolean,
): DisplayRow[] {
  const sold = swap.path[0];
  const bought = swap.path[swap.path.length - 1];
  const soldAmount = swap.exactOut
    ? amountRow('Maximum in', swap.limit, sold, chainId)
    : swap.amount === CONTRACT_BALANCE
    ? swap.payerIsUser && swap.pool === 'V3'
      ? {
          ...textRow('Amount in', "Equal to the router's balance"),
          warnings: [CALLER_PAYS_ROUTER_BALANCE_WARNING],
        }
      : textRow('Amount in', ROUTER_BALANCE)
    : swap.pool === 'V2' && swap.amount === 0n
    ? textRow('Amount in', 'Already sent to the pool')
    : amountRow('Amount in', swap.amount, sold, chainId);
  const boughtAmount = swap.exactOut
    ? amountRow('Amount out', swap.amount, bought, chainId)
    : amountRow('Minimum out', swap.limit, bought, chainId);
  return [
    tokenRow('Token in', sold, chainId),
    soldAmount,
    tokenRow('Token out', bought, chainId),
    boughtAmount,
    ...swap.path.slice(1, -1).map(address => tokenRow('Via', address, chainId)),
    ...(swap.fees.length
      ? [
          textRow(
            swap.fees.length > 1 ? 'Pool fees' : 'Pool fee',
            swap.fees.map(fee => percent(BigInt(fee), 4)).join(', '),
          ),
        ]
      : []),
    recipientRow(swap.recipient, viaProxy),
    textRow(
      'Paid by',
      swap.payerIsUser
        ? `${viaProxy ? 'SwapProxy' : 'The caller'}, through Permit2`
        : 'The router',
    ),
    ...(swap.minHopPrices.length
      ? [textRow('Minimum hop prices', swap.minHopPrices.join(', '))]
      : []),
  ];
}

function commandRows(
  detail: RouterCommandDetail,
  chainId: number | undefined,
  viaProxy: boolean,
): DisplayRow[] {
  const recipient = (address: string) => recipientRow(address, viaProxy);
  switch (detail.kind) {
    case 'swap':
      return swapRows(detail, chainId, viaProxy);
    case 'permit2-transfer':
      return [
        tokenRow('Token', detail.token, chainId),
        amountRow('Amount', detail.amount, detail.token, chainId),
        recipient(detail.recipient),
      ];
    case 'sweep':
      return [
        tokenRow('Token', detail.token, chainId, true),
        amountRow('Minimum', detail.amountMin, detail.token, chainId, true),
        recipient(detail.recipient),
      ];
    case 'transfer':
      return [
        tokenRow('Token', detail.token, chainId, true),
        detail.value === CONTRACT_BALANCE && !ZERO_ADDRESS.test(detail.token)
          ? textRow('Amount', ROUTER_BALANCE)
          : amountRow('Amount', detail.value, detail.token, chainId, true),
        recipient(detail.recipient),
      ];
    case 'pay-portion':
    case 'pay-portion-full-precision':
      return [
        tokenRow('Token', detail.token, chainId, true),
        textRow(
          'Portion',
          `${
            detail.kind === 'pay-portion'
              ? percent(detail.bips, 2)
              : percent(detail.portion, 16)
          } of the router's balance`,
        ),
        recipient(detail.recipient),
      ];
    case 'wrap-eth':
      return [
        textRow(
          'Amount',
          detail.amount === CONTRACT_BALANCE
            ? ROUTER_BALANCE
            : nativeValue(detail.amount, chainId),
        ),
        recipient(detail.recipient),
      ];
    case 'unwrap-weth':
      return [
        textRow('Minimum', nativeValue(detail.amountMin, chainId)),
        recipient(detail.recipient),
      ];
    case 'balance-check':
      return [
        addressRow('Owner', detail.owner),
        tokenRow('Token', detail.token, chainId),
        amountRow('Minimum balance', detail.minBalance, detail.token, chainId),
      ];
  }
}

function routerNodes(
  execute: UniversalRouterExecute,
  chainId: number | undefined,
  viaProxy: boolean,
): DisplayNode[] {
  return [
    { kind: 'section', title: 'Uniswap Universal Router' },
    ...(execute.deadline ? [textRow('Deadline', execute.deadline)] : []),
    ...(execute.error
      ? [{ kind: 'warning' as const, text: execute.error }]
      : []),
    ...execute.commands.map(
      (command): DisplayNode => ({
        kind: 'group',
        rows: [
          textRow(
            `Command ${command.index + 1}`,
            `${command.name}${command.allowRevert ? ' (allow revert)' : ''}`,
          ),
          ...(command.detail
            ? commandRows(command.detail, chainId, viaProxy)
            : []),
          ...(command.error ? [textRow('Decode', command.error)] : []),
          ...(command.rawInput ? [textRow('Input', command.rawInput)] : []),
        ],
      }),
    ),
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
        textRow(
          token ? 'Amount' : 'Amount (raw units)',
          amountText(call.amount, token),
        ),
      ];
    }
    case 'erc20-transferFrom': {
      const token = lookupToken(chainId, tokenContract);
      return [
        { kind: 'section', title: 'ERC-20 Transfer From' },
        ...tokenContractRows(token, tokenContract, chainId),
        addressRow('From', call.from),
        addressRow('Recipient', call.to),
        textRow(
          token ? 'Amount' : 'Amount (raw units)',
          amountText(call.amount, token),
        ),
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
      return routerNodes(call, chainId, false);
    case 'swap-proxy-execute': {
      const knownRouter =
        chainId !== undefined &&
        UNIVERSAL_ROUTERS.get(chainId)?.has(call.router.toLowerCase());
      return [
        { kind: 'section', title: 'Uniswap SwapProxy' },
        tokenRow('Token', call.token, chainId),
        amountRow('Sent to router', call.amount, call.token, chainId),
        {
          ...addressRow('Router', call.router),
          warnings: knownRouter ? [] : [UNKNOWN_ROUTER_WARNING],
        },
        ...routerNodes(call.execute, chainId, true),
      ];
    }
    case 'ambire-batch':
      return displayAmbireBatch(call, {
        chainId,
        contract: tokenContract,
        depth,
      });
    case 'ambire-set-privilege':
      return displayAmbirePrivilege(call);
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
    case 'unknown-call':
      return [textRow('Contract call', call.selector)];
  }
}
