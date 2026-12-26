import {
  hexToBytes,
  numberToHex,
  type AbiParameter,
  type Hex,
  parseAbiParameters,
} from 'viem';

import { REJECTED_ACTION_WARNING } from '@/constants/uniswap';

import { decodeArgs, type Misencoding } from './abiLayout';
import type { RouterRules } from './universalRouter';

/** The fee of a pool whose hook sets the fee. */
export const DYNAMIC_FEE_FLAG = 0x800000;
/** An amount the router reads as its whole credit or debt in the currency. */
export const OPEN_DELTA = 0n;

export type V4Pool = {
  /** In millionths, or DYNAMIC_FEE_FLAG. */
  fee: number;
  tickSpacing: number;
  hooks: string;
  hookData: string;
};

export type V4Swap = {
  kind: 'swap';
  exactOut: boolean;
  /** From the currency sold to the currency bought. */
  path: string[];
  /** The pool between each currency on the path and the next. */
  pools: V4Pool[];
  /** Exact in: the amount sold. Exact out: the amount bought. */
  amount: bigint;
  /** Exact in: the least bought. Exact out: the most sold. */
  limit: bigint;
  /** The least price of each pool, empty when the swap checks none. */
  minHopPrices: bigint[];
};

export type V4ActionDetail =
  | V4Swap
  | { kind: 'settle'; currency: string; amount: bigint; payerIsUser: boolean }
  | { kind: 'settle-all'; currency: string; maxAmount: bigint }
  | { kind: 'take'; currency: string; recipient: string; amount: bigint }
  | { kind: 'take-all'; currency: string; minAmount: bigint }
  | { kind: 'take-portion'; currency: string; recipient: string; bips: bigint };

export type V4Action = {
  index: number;
  action: string;
  name: string;
  detail?: V4ActionDetail;
  rawInput?: string;
  error?: string;
  /** Why the parameters are shown as written: their layout, or a value no encoder writes. */
  misencoded?: Misencoding;
  /** Set when the router rejects the action. */
  warning?: string;
};

export type V4SwapInput =
  | { actions: V4Action[] }
  | { misencoded: Misencoding }
  // decodeArgs reads the input, and the router's own decoder rejects it.
  | { rejected: true };

const ACTIONS_AND_PARAMS = parseAbiParameters('bytes actions, bytes[] params');
const SINGLE_SWAP = parseAbiParameters(
  '((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amount, uint128 limit, bytes hookData)',
);
const SINGLE_SWAP_WITH_HOP_PRICE = parseAbiParameters(
  '((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 amount, uint128 limit, uint256 minHopPrice, bytes hookData)',
);
const PATH_SWAP = parseAbiParameters(
  '(address currency, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint128 amount, uint128 limit)',
);
const PATH_SWAP_WITH_HOP_PRICES = parseAbiParameters(
  '(address currency, (address intermediateCurrency, uint24 fee, int24 tickSpacing, address hooks, bytes hookData)[] path, uint256[] minHopPrices, uint128 amount, uint128 limit)',
);
const CURRENCY_AMOUNT_BOOL = parseAbiParameters('address, uint256, bool');
const CURRENCY_AMOUNT = parseAbiParameters('address, uint256');
const CURRENCY_ADDRESS_AMOUNT = parseAbiParameters('address, address, uint256');

const WORD = 32;

const byteLength = (data: Hex) => (data.length - 2) / 2;
const padded = (length: number) => Math.ceil(length / WORD) * WORD;
const wordAt = (data: Hex, at: number) =>
  BigInt(`0x${data.slice(2 + 2 * at, 2 + 2 * (at + WORD))}`);

// As decodeActionsRouterParams, which wants each value where the one before it ends, padding included.
function routerTakes(input: Hex, actions: Hex, params: readonly Hex[]) {
  const paramsAt = 3 * WORD + padded(byteLength(actions));
  if (
    wordAt(input, 0) !== BigInt(2 * WORD) ||
    wordAt(input, WORD) !== BigInt(paramsAt)
  ) {
    return false;
  }
  let end = params.length * WORD;
  for (let i = 0; i < params.length; i++) {
    if (wordAt(input, paramsAt + WORD * (i + 1)) !== BigInt(end)) return false;
    end += WORD + padded(byteLength(params[i]));
  }
  return byteLength(input) >= paramsAt + WORD + end;
}

// Carries out of an action's decoder why the action shows its parameters as written.
class AsWritten extends Error {
  constructor(
    readonly reason:
      | { misencoded: Misencoding }
      | { warning: string }
      | { error: string },
  ) {
    super('Parameters shown as written');
  }
}

function args<const P extends readonly AbiParameter[]>(params: P, data: Hex) {
  const { values, misencoded } = decodeArgs(params, data);
  if (values) return values;
  throw misencoded ? new AsWritten({ misencoded }) : new Error('Undecoded');
}

function readSingleSwap(params: Hex, hopPrices: boolean) {
  if (!hopPrices) {
    const [swap] = args(SINGLE_SWAP, params);
    return { ...swap, minHopPrice: 0n };
  }
  const [swap] = args(SINGLE_SWAP_WITH_HOP_PRICE, params);
  return swap;
}

function singleSwap(
  params: Hex,
  exactOut: boolean,
  hopPrices: boolean,
): V4Swap {
  const swap = readSingleSwap(params, hopPrices);
  const { currency0, currency1, fee, tickSpacing, hooks } = swap.poolKey;
  return {
    kind: 'swap',
    exactOut,
    path: swap.zeroForOne ? [currency0, currency1] : [currency1, currency0],
    pools: [{ fee, tickSpacing, hooks, hookData: swap.hookData }],
    amount: swap.amount,
    limit: swap.limit,
    // Zero checks no price.
    minHopPrices: swap.minHopPrice ? [swap.minHopPrice] : [],
  };
}

function readPathSwap(params: Hex, hopPrices: boolean) {
  if (!hopPrices) {
    const [swap] = args(PATH_SWAP, params);
    return { ...swap, minHopPrices: [] as readonly bigint[] };
  }
  const [swap] = args(PATH_SWAP_WITH_HOP_PRICES, params);
  return swap;
}

function pathSwap(params: Hex, exactOut: boolean, rules: RouterRules): V4Swap {
  const swap = readPathSwap(params, rules.hopPrices);
  const hopPriceCount = swap.minHopPrices.length;
  if (hopPriceCount && hopPriceCount !== swap.path.length) {
    throw new AsWritten({ warning: REJECTED_ACTION_WARNING });
  }
  if (!swap.path.length) {
    // Exact input buys nothing on an empty path, so a minimum fails.
    const rejected = rules.rejectsEmptyPath || (!exactOut && swap.limit > 0n);
    throw new AsWritten(
      rejected
        ? { warning: REJECTED_ACTION_WARNING }
        : { error: 'The path names no pool' },
    );
  }
  const currencies = swap.path.map(key => key.intermediateCurrency);
  return {
    kind: 'swap',
    exactOut,
    // Exact in: each key names the currency its pool gives. Exact out: the one it takes.
    path: exactOut
      ? [...currencies, swap.currency]
      : [swap.currency, ...currencies],
    pools: swap.path.map(({ fee, tickSpacing, hooks, hookData }) => ({
      fee,
      tickSpacing,
      hooks,
      hookData,
    })),
    amount: swap.amount,
    limit: swap.limit,
    minHopPrices: [...swap.minHopPrices],
  };
}

type ActionSpec = {
  name: string;
  decode: (params: Hex, rules: RouterRules) => V4ActionDetail;
};

const ACTIONS: ReadonlyMap<number, ActionSpec> = new Map<number, ActionSpec>([
  [
    0x06,
    {
      name: 'Swap Exact In Single',
      decode: (params, rules) => singleSwap(params, false, rules.hopPrices),
    },
  ],
  [
    0x07,
    {
      name: 'Swap Exact In',
      decode: (params, rules) => pathSwap(params, false, rules),
    },
  ],
  [
    0x08,
    {
      name: 'Swap Exact Out Single',
      decode: (params, rules) => singleSwap(params, true, rules.hopPrices),
    },
  ],
  [
    0x09,
    {
      name: 'Swap Exact Out',
      decode: (params, rules) => pathSwap(params, true, rules),
    },
  ],
  [
    0x0b,
    {
      name: 'Settle',
      decode: params => {
        const [currency, amount, payerIsUser] = args(
          CURRENCY_AMOUNT_BOOL,
          params,
        );
        return { kind: 'settle', currency, amount, payerIsUser };
      },
    },
  ],
  [
    0x0c,
    {
      name: 'Settle All',
      decode: params => {
        const [currency, maxAmount] = args(CURRENCY_AMOUNT, params);
        return { kind: 'settle-all', currency, maxAmount };
      },
    },
  ],
  [
    0x0e,
    {
      name: 'Take',
      decode: params => {
        const [currency, recipient, amount] = args(
          CURRENCY_ADDRESS_AMOUNT,
          params,
        );
        return { kind: 'take', currency, recipient, amount };
      },
    },
  ],
  [
    0x0f,
    {
      name: 'Take All',
      decode: params => {
        const [currency, minAmount] = args(CURRENCY_AMOUNT, params);
        return { kind: 'take-all', currency, minAmount };
      },
    },
  ],
  [
    0x10,
    {
      name: 'Take Portion',
      decode: params => {
        const [currency, recipient, bips] = args(
          CURRENCY_ADDRESS_AMOUNT,
          params,
        );
        return { kind: 'take-portion', currency, recipient, bips };
      },
    },
  ],
]);

function decodeAction(
  action: number,
  params: Hex,
  index: number,
  rules: RouterRules,
): V4Action {
  const base = { index, action: numberToHex(action, { size: 1 }) };
  const known = ACTIONS.get(action);
  if (!known) {
    return {
      ...base,
      name: `Invalid action ${base.action}`,
      rawInput: params,
      warning: REJECTED_ACTION_WARNING,
    };
  }
  try {
    return {
      ...base,
      name: known.name,
      detail: known.decode(params, rules),
    };
  } catch (failure) {
    return {
      ...base,
      name: known.name,
      rawInput: params,
      ...(failure instanceof AsWritten
        ? failure.reason
        : { error: 'Could not decode action input' }),
    };
  }
}

export function decodeV4Actions(input: Hex, rules: RouterRules): V4SwapInput {
  const { values, misencoded } = decodeArgs(ACTIONS_AND_PARAMS, input);
  if (!values) {
    if (misencoded) return { misencoded };
    throw new Error('Undecoded');
  }
  const [actions, params] = values;
  const bytes = hexToBytes(actions);
  // The router reverts on a count mismatch too.
  if (bytes.length !== params.length || !routerTakes(input, actions, params)) {
    return { rejected: true };
  }
  return {
    actions: Array.from(bytes, (action, index) =>
      decodeAction(action, params[index], index, rules),
    ),
  };
}
