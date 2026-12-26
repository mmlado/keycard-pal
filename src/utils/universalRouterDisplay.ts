import { formatUnits } from 'viem';

import { MISENCODED_INPUT_WARNING } from '@/constants/abiLayout';
import {
  ADAPTER_PAY_CAPTION,
  ADAPTER_SWEEP_CAPTION,
  ADAPTER_TAKE_CAPTION,
  ADDRESS_THIS_FROM_1_2_CAPTION,
  CALLER_PAYS_ROUTER_BALANCE_WARNING,
  MSG_SENDER_FROM_1_2_CAPTION,
  REJECTED_AMOUNT_WARNING,
  REJECTED_INPUT_WARNING,
  REJECTED_PORTION_WARNING,
  RESOLVED_AMOUNT,
  RESOLVED_AMOUNT_WARNING,
  SWAP_PROXY_MSG_SENDER_WARNING,
  UNKNOWN_ROUTER_WARNING,
  UNKNOWN_SWAP_PROXY_WARNING,
  UNLISTED_ROUTER_WARNING,
  UNPUBLISHED_ROUTER_WARNING,
} from '@/constants/uniswap';

import {
  addressRow,
  amountRow,
  isZeroAddress,
  nativeValue,
  textRow,
  tokenRow,
} from '@/utils/displayRows';
import type { DisplayNode, DisplayRow } from '@/utils/eip7730/display';
import type {
  DecodedCall,
  RouterCommandDetail,
  RouterSwap,
  UniversalRouterCommand,
  UniversalRouterExecute,
} from '@/utils/txParser';
import {
  ADDRESS_THIS,
  CONTRACT_BALANCE,
  isSwapProxy,
  MSG_SENDER,
  routerRules,
  USE_RESOLVED_AMOUNT,
  type RouterDeployment,
  type RouterRules,
} from '@/utils/universalRouter';
import {
  DYNAMIC_FEE_FLAG,
  OPEN_DELTA,
  type V4ActionDetail,
  type V4Pool,
  type V4Swap,
} from '@/utils/v4Actions';

const ROUTER_BALANCE = "The router's whole balance";
const ROUTER_CREDIT = "The router's whole credit (OPEN_DELTA)";
const ROUTER_DEBT = "The router's whole debt (OPEN_DELTA)";

// Percent decimals of a pool fee in millionths, a portion in bips and one in 1e18ths.
const FEE_PERCENT_DECIMALS = 4;
const BIPS_PERCENT_DECIMALS = 2;
const FULL_PRECISION_PERCENT_DECIMALS = 16;

// 100%: the router rejects a larger portion.
const MAX_BIPS = 10_000n;
const MAX_FULL_PRECISION_PORTION = 10n ** 18n;

// Only V2_3_1 reads the sentinel; on any other router it is an amount as written.
const resolvedRow = (
  label: string,
  amount: bigint,
  rules: RouterRules,
): DisplayRow | null =>
  rules.resolvedAmounts && amount === USE_RESOLVED_AMOUNT
    ? {
        ...textRow(label, RESOLVED_AMOUNT),
        warnings: [RESOLVED_AMOUNT_WARNING],
      }
    : null;

function recipientRow(
  label: string,
  recipient: string,
  viaProxy: boolean,
): DisplayRow {
  const lower = recipient.toLowerCase();
  if (lower === MSG_SENDER) {
    return viaProxy
      ? {
          ...textRow(label, 'SwapProxy (MSG_SENDER)'),
          warnings: [SWAP_PROXY_MSG_SENDER_WARNING],
        }
      : textRow(label, 'The caller (MSG_SENDER)');
  }
  return lower === ADDRESS_THIS
    ? textRow(label, 'The router (ADDRESS_THIS)')
    : addressRow(label, recipient);
}

const percent = (value: bigint, decimals: number) =>
  `${formatUnits(value, decimals)}%`;

const listRow = (label: string, values: string[]): DisplayRow =>
  textRow(values.length > 1 ? `${label}s` : label, values.join(', '));

const hopPriceRows = (prices: bigint[]): DisplayRow[] =>
  prices.length ? [listRow('Minimum hop price', prices.map(String))] : [];

const paidByRow = (byCaller: boolean, viaProxy: boolean): DisplayRow =>
  textRow(
    'Paid by',
    byCaller
      ? `${viaProxy ? 'SwapProxy' : 'The caller'}, through Permit2`
      : 'The router',
  );

const routerBalanceRow = (label: string, callerPays: boolean): DisplayRow =>
  callerPays
    ? {
        ...textRow(label, "Equal to the router's balance"),
        warnings: [CALLER_PAYS_ROUTER_BALANCE_WARNING],
      }
    : textRow(label, ROUTER_BALANCE);

const feeText = (fee: number) => percent(BigInt(fee), FEE_PERCENT_DECIMALS);

type RouterPlace = {
  chainId: number | undefined;
  rules: RouterRules;
  /** Listed, with a published build, so its version is known. */
  versionKnown: boolean;
  viaProxy: boolean;
};

function permit2RecipientRow(
  recipient: string,
  place: RouterPlace,
): DisplayRow {
  if (place.rules.permit2RecipientMapped) {
    return recipientRow('Recipient', recipient, place.viaProxy);
  }
  const row = addressRow('Recipient', recipient);
  if (place.versionKnown) return row;
  const lower = recipient.toLowerCase();
  const caption =
    lower === MSG_SENDER
      ? MSG_SENDER_FROM_1_2_CAPTION
      : lower === ADDRESS_THIS
      ? ADDRESS_THIS_FROM_1_2_CAPTION
      : undefined;
  return caption ? { ...row, caption } : row;
}

function soldAmountRow(swap: RouterSwap, place: RouterPlace): DisplayRow {
  const sold = swap.path[0];
  if (swap.exactOut) {
    return amountRow('Maximum in', swap.limit, sold, place.chainId);
  }
  const resolved = resolvedRow('Amount in', swap.amount, place.rules);
  if (resolved) return resolved;
  if (swap.amount === CONTRACT_BALANCE) {
    // A V2 swap passes the sentinel to Permit2 as written, and Permit2 takes 160 bits at most.
    return swap.pool === 'V2' && swap.payerIsUser
      ? {
          ...amountRow('Amount in', swap.amount, sold, place.chainId),
          warnings: [REJECTED_AMOUNT_WARNING],
        }
      : routerBalanceRow('Amount in', swap.payerIsUser);
  }
  return swap.pool === 'V2' && swap.amount === 0n
    ? textRow('Amount in', 'Already sent to the pool')
    : amountRow('Amount in', swap.amount, sold, place.chainId);
}

function boughtAmountRow(swap: RouterSwap, place: RouterPlace): DisplayRow {
  const bought = swap.path[swap.path.length - 1];
  if (!swap.exactOut) {
    return amountRow('Minimum out', swap.limit, bought, place.chainId);
  }
  return (
    resolvedRow('Amount out', swap.amount, place.rules) ??
    amountRow('Amount out', swap.amount, bought, place.chainId)
  );
}

function swapRows(swap: RouterSwap, place: RouterPlace): DisplayRow[] {
  const { chainId, viaProxy } = place;
  return [
    tokenRow('Token in', swap.path[0], chainId),
    soldAmountRow(swap, place),
    tokenRow('Token out', swap.path[swap.path.length - 1], chainId),
    boughtAmountRow(swap, place),
    ...swap.path.slice(1, -1).map(address => tokenRow('Via', address, chainId)),
    ...(swap.fees.length ? [listRow('Pool fee', swap.fees.map(feeText))] : []),
    recipientRow('Recipient', swap.recipient, viaProxy),
    paidByRow(swap.payerIsUser, viaProxy),
    ...hopPriceRows(swap.minHopPrices),
  ];
}

function adapterTokenRow(
  token: string,
  caption: string,
  place: RouterPlace,
): DisplayRow {
  const row = tokenRow('Token', token, place.chainId, true);
  const mayBeAdapter = row.addToken !== undefined || row.token?.custom;
  if (!place.rules.permissionsAdapters || !mayBeAdapter) return row;
  return {
    ...row,
    caption: row.caption ? `${row.caption}. ${caption}` : caption,
  };
}

function portionRow(
  detail: Extract<
    RouterCommandDetail | V4ActionDetail,
    { kind: 'pay-portion' | 'pay-portion-full-precision' | 'take-portion' }
  >,
  rules: RouterRules,
): DisplayRow {
  const [portion, rejected] =
    detail.kind === 'pay-portion-full-precision'
      ? [
          percent(detail.portion, FULL_PRECISION_PERCENT_DECIMALS),
          detail.portion > MAX_FULL_PRECISION_PORTION,
        ]
      : [
          percent(detail.bips, BIPS_PERCENT_DECIMALS),
          detail.bips > MAX_BIPS ||
            (detail.kind === 'pay-portion' &&
              rules.rejectsZeroBips &&
              detail.bips === 0n),
        ];
  const of = detail.kind === 'take-portion' ? 'credit' : 'balance';
  return {
    ...textRow('Portion', `${portion} of the router's ${of}`),
    warnings: rejected ? [REJECTED_PORTION_WARNING] : [],
  };
}

function deltaAmountRow(
  label: string,
  amount: bigint,
  currency: string,
  openDelta: string,
  place: RouterPlace,
): DisplayRow {
  return (
    resolvedRow(label, amount, place.rules) ??
    (amount === OPEN_DELTA
      ? textRow(label, openDelta)
      : amountRow(label, amount, currency, place.chainId, true))
  );
}

function hookRows(pools: V4Pool[]): DisplayRow[] {
  if (
    pools.every(pool => isZeroAddress(pool.hooks) && pool.hookData === '0x')
  ) {
    return [textRow('Hooks', 'None')];
  }
  return pools.flatMap(({ hooks, hookData }, i) => {
    const label = (name: string) =>
      pools.length > 1 ? `Pool ${i + 1} ${name.toLowerCase()}` : name;
    return [
      isZeroAddress(hooks)
        ? textRow(label('Hooks'), 'None')
        : addressRow(label('Hooks'), hooks),
      ...(hookData === '0x' ? [] : [textRow(label('Hook data'), hookData)]),
    ];
  });
}

function v4SwapRows(swap: V4Swap, place: RouterPlace): DisplayRow[] {
  const { chainId } = place;
  const sold = swap.path[0];
  const bought = swap.path[swap.path.length - 1];
  return [
    tokenRow('Token in', sold, chainId, true),
    swap.exactOut
      ? amountRow('Maximum in', swap.limit, sold, chainId, true)
      : deltaAmountRow('Amount in', swap.amount, sold, ROUTER_CREDIT, place),
    tokenRow('Token out', bought, chainId, true),
    swap.exactOut
      ? deltaAmountRow('Amount out', swap.amount, bought, ROUTER_DEBT, place)
      : amountRow('Minimum out', swap.limit, bought, chainId, true),
    ...swap.path
      .slice(1, -1)
      .map(address => tokenRow('Via', address, chainId, true)),
    listRow(
      'Pool fee',
      swap.pools.map(({ fee }) =>
        fee === DYNAMIC_FEE_FLAG ? 'Dynamic' : feeText(fee),
      ),
    ),
    listRow(
      'Tick spacing',
      swap.pools.map(pool => String(pool.tickSpacing)),
    ),
    ...hookRows(swap.pools),
    ...hopPriceRows(swap.minHopPrices),
  ];
}

function v4ActionRows(
  detail: V4ActionDetail,
  place: RouterPlace,
): DisplayRow[] {
  const { chainId, rules, viaProxy } = place;
  if (detail.kind === 'swap') return v4SwapRows(detail, place);
  // The router pays the native currency from its own ETH, whoever the payer is.
  const native = isZeroAddress(detail.currency);
  switch (detail.kind) {
    case 'settle': {
      const callerPays = detail.payerIsUser && !native;
      return [
        adapterTokenRow(detail.currency, ADAPTER_PAY_CAPTION, place),
        detail.amount === CONTRACT_BALANCE
          ? routerBalanceRow('Amount', callerPays)
          : deltaAmountRow(
              'Amount',
              detail.amount,
              detail.currency,
              ROUTER_DEBT,
              place,
            ),
        paidByRow(callerPays, viaProxy),
      ];
    }
    case 'settle-all':
      return [
        adapterTokenRow(detail.currency, ADAPTER_PAY_CAPTION, place),
        amountRow('Maximum', detail.maxAmount, detail.currency, chainId, true),
        paidByRow(!native, viaProxy),
      ];
    case 'take':
      return [
        adapterTokenRow(detail.currency, ADAPTER_TAKE_CAPTION, place),
        deltaAmountRow(
          'Amount',
          detail.amount,
          detail.currency,
          ROUTER_CREDIT,
          place,
        ),
        recipientRow('Recipient', detail.recipient, viaProxy),
      ];
    case 'take-all':
      return [
        adapterTokenRow(detail.currency, ADAPTER_TAKE_CAPTION, place),
        amountRow('Minimum', detail.minAmount, detail.currency, chainId, true),
        recipientRow('Recipient', MSG_SENDER, viaProxy),
      ];
    case 'take-portion':
      return [
        adapterTokenRow(detail.currency, ADAPTER_TAKE_CAPTION, place),
        portionRow(detail, rules),
        recipientRow('Recipient', detail.recipient, viaProxy),
      ];
  }
}

function commandRows(
  detail: RouterCommandDetail,
  place: RouterPlace,
): DisplayRow[] {
  const { chainId, rules, viaProxy } = place;
  const recipient = (address: string) =>
    recipientRow('Recipient', address, viaProxy);
  switch (detail.kind) {
    case 'swap':
      return swapRows(detail, place);
    case 'permit2-transfer':
      return [
        tokenRow('Token', detail.token, chainId),
        resolvedRow('Amount', detail.amount, rules) ??
          amountRow('Amount', detail.amount, detail.token, chainId),
        permit2RecipientRow(detail.recipient, place),
      ];
    case 'sweep':
      return [
        adapterTokenRow(detail.token, ADAPTER_SWEEP_CAPTION, place),
        amountRow('Minimum', detail.amountMin, detail.token, chainId, true),
        recipient(detail.recipient),
      ];
    case 'transfer':
      return [
        tokenRow('Token', detail.token, chainId, true),
        resolvedRow('Amount', detail.value, rules) ??
          (detail.value === CONTRACT_BALANCE && !isZeroAddress(detail.token)
            ? textRow('Amount', ROUTER_BALANCE)
            : amountRow('Amount', detail.value, detail.token, chainId, true)),
        recipient(detail.recipient),
      ];
    case 'pay-portion':
    case 'pay-portion-full-precision':
      return [
        tokenRow('Token', detail.token, chainId, true),
        portionRow(detail, rules),
        recipient(detail.recipient),
      ];
    case 'wrap-eth':
      return [
        resolvedRow('Amount', detail.amount, rules) ??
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
    case 'unwrap-weth-exact':
      return [
        resolvedRow('Amount', detail.amount, rules) ??
          textRow('Amount', nativeValue(detail.amount, chainId)),
        recipient(detail.recipient),
      ];
    case 'balance-check':
      return [
        rules.balanceOwnerMapped
          ? recipientRow('Owner', detail.owner, viaProxy)
          : addressRow('Owner', detail.owner),
        tokenRow('Token', detail.token, chainId),
        amountRow('Minimum balance', detail.minBalance, detail.token, chainId),
      ];
    case 'v4-swap':
      return detail.actions.length ? [] : [textRow('Actions', 'None')];
  }
}

type Step = Pick<
  UniversalRouterCommand,
  'warning' | 'error' | 'rawInput' | 'misencoded' | 'inputRejected'
>;

const stepGroup = (
  label: string,
  value: string,
  step: Step,
  rows: DisplayRow[],
): DisplayNode => ({
  kind: 'group',
  rows: [
    {
      ...textRow(label, value),
      warnings: step.warning ? [step.warning] : [],
    },
    ...rows,
    ...(step.error ? [textRow('Decode', step.error)] : []),
    ...(step.rawInput
      ? [
          {
            ...textRow('Input', step.rawInput),
            warnings: step.misencoded
              ? [MISENCODED_INPUT_WARNING[step.misencoded]]
              : step.inputRejected
              ? [REJECTED_INPUT_WARNING]
              : [],
          },
        ]
      : []),
  ],
});

function commandNodes(
  command: UniversalRouterCommand,
  place: RouterPlace,
): DisplayNode[] {
  const { detail } = command;
  const group = stepGroup(
    `Command ${command.index + 1}`,
    `${command.name}${command.allowRevert ? ' (allow revert)' : ''}`,
    command,
    detail ? commandRows(detail, place) : [],
  );
  if (detail?.kind !== 'v4-swap' || !detail.actions.length) return [group];
  // A block keeps the actions apart from the commands after them.
  const actions: DisplayNode = {
    kind: 'item',
    nodes: detail.actions.map(action =>
      stepGroup(
        `Action ${action.index + 1}`,
        action.name,
        action,
        action.detail ? v4ActionRows(action.detail, place) : [],
      ),
    ),
  };
  return [group, actions];
}

type RouterStatus = RouterDeployment['status'];

const SECTION_WARNINGS: Readonly<Record<RouterStatus, string | null>> = {
  listed: null,
  'unpublished-build': UNPUBLISHED_ROUTER_WARNING,
  unlisted: UNLISTED_ROUTER_WARNING,
};

const ROUTER_ROW_WARNINGS: Readonly<Record<RouterStatus, string | null>> = {
  listed: null,
  'unpublished-build': UNPUBLISHED_ROUTER_WARNING,
  unlisted: UNKNOWN_ROUTER_WARNING,
};

function routerNodes(
  execute: UniversalRouterExecute,
  chainId: number | undefined,
  viaProxy: boolean,
): DisplayNode[] {
  const { kind, status } = execute.deployment;
  const place = {
    chainId,
    rules: routerRules(kind),
    versionKnown: kind !== null,
    viaProxy,
  };
  // Through SwapProxy, the Router row above already warns.
  const warning = viaProxy ? null : SECTION_WARNINGS[status];
  return [
    { kind: 'section', title: 'Uniswap Universal Router' },
    ...(warning ? [{ kind: 'warning' as const, text: warning }] : []),
    ...(execute.deadline ? [textRow('Deadline', execute.deadline)] : []),
    ...(execute.error
      ? [{ kind: 'warning' as const, text: execute.error }]
      : []),
    ...execute.commands.flatMap(command => commandNodes(command, place)),
  ];
}

export const displayUniversalRouter = (
  execute: UniversalRouterExecute,
  chainId: number | undefined,
): DisplayNode[] => routerNodes(execute, chainId, false);

export function displaySwapProxy(
  call: Extract<DecodedCall, { kind: 'swap-proxy-execute' }>,
  contract: string | undefined,
  chainId: number | undefined,
): DisplayNode[] {
  const routerWarning = ROUTER_ROW_WARNINGS[call.execute.deployment.status];
  return [
    { kind: 'section', title: 'Uniswap SwapProxy' },
    ...(isSwapProxy(chainId, contract)
      ? []
      : [{ kind: 'warning' as const, text: UNKNOWN_SWAP_PROXY_WARNING }]),
    tokenRow('Token', call.token, chainId),
    amountRow('Sent to router', call.amount, call.token, chainId),
    {
      ...addressRow('Router', call.router),
      warnings: routerWarning ? [routerWarning] : [],
    },
    ...routerNodes(call.execute, chainId, true),
  ];
}
