import {
  parseAbiParameters,
  toFunctionSelector,
  type AbiParameter,
  type Hex,
} from 'viem';

import { SWAP_OUTPUT_AMOUNT } from '@/constants/socket';
import socketData from '@/data/socketGateway.json';

import { decodeArgs, type Misencoding } from './abiLayout';
import { formatDecodedValue } from './abiValue';
import type { CallTarget, DecodedCall, DecodedCallArg } from './txParser';

type SocketImplementation = {
  name: string;
  functions: string[];
  /** How many words a controller build decodes from a swap step's return. */
  swapReturnWords?: 1 | 2;
};

type SwapReturnWords = SocketImplementation['swapReturnWords'];

/** The generator names every parameter, so viem reads a struct as an object. */
type SocketParam = { name: string; type: string; components?: SocketParam[] };

type SocketChain = {
  controllers: Record<string, string>;
  routes: Record<string, string>;
  /** IDs whose address holds no code, as ranges like `0-384,390`. */
  emptyControllers: string;
  emptyRoutes: string;
};

type SocketTable = {
  gateway: string;
  gatewayFunctions: string[];
  chains: Record<string, SocketChain>;
  implementations: Record<string, SocketImplementation>;
  /** `returns` lists the return types as a signature writes them. */
  functions: Record<
    string,
    { signature: string; args: SocketParam[]; returns: string }
  >;
};

export type SocketFunctionCall = {
  signature: string;
  args: DecodedCallArg[];
  /** No parameters, yet bytes follow the selector: Hop's and Celer's optimised functions read them. */
  packed?: true;
};

type SocketTarget = {
  /** A route or controller ID. */
  id: number;
  /** Its contract's name; null when the app's table does not name the ID. */
  implementation: string | null;
  disabled: boolean;
  /** No contract runs for the ID, so the call does nothing. */
  empty: boolean;
};

/** A function the table names, or its data as written and why. */
type SocketFunction = {
  call: SocketFunctionCall | null;
  misencoded: Misencoding | false;
};

export type SocketFee = {
  recipient: string;
  /** null for the chain's own coin. */
  token: string | null;
  amount: bigint;
};

/** What a controller's function takes and runs. */
export type SocketPlan = {
  fee?: SocketFee;
  /** The routes the controller runs, in order. */
  routes: SocketRouteCall[];
  /** A route ID has no data item, which reverts the call. */
  unpaired: boolean;
};

/**
 * What a controller bridges after a swap step: the swap's output (`amount`), the 32 that opens a
 * `bytes` return (`offset`), nothing it can read, which reverts the call (`none`), or `unknown`.
 */
export type SwapOutput = 'amount' | 'offset' | 'none' | 'unknown';

export type SocketRouteCall = SocketTarget &
  SocketFunction & {
    /** What the route is given; after a swap, the bridge data the controller wraps. */
    data: string;
    /** The controller calls bridgeAfterSwap with the amount the swap returned. */
    afterSwap: boolean;
    /** The named implementation has no bridgeAfterSwap to call. */
    lacksBridgeAfterSwap: boolean;
    /** The controller reads what this step returns as the amount to bridge. */
    swapOutput?: SwapOutput;
    /** A controller the gateway runs as a route. */
    plan?: SocketPlan;
    /** A controller whose routes are nested too deep to describe. */
    nestedTooDeep?: true;
  };

export type SocketControllerCall = SocketTarget &
  SocketFunction &
  SocketPlan & {
    data: string;
  };

export type SocketGatewayCall = {
  kind: 'socket-gateway';
  /** null when the first four bytes are a route ID. */
  signature: string | null;
  args: DecodedCallArg[];
  controllers: SocketControllerCall[];
  routes: SocketRouteCall[];
  /** The route IDs and data items differ in number, which reverts the call. */
  unpaired: boolean;
  /** No call of this function completes. */
  alwaysFails?: true;
};

type UndecodedCall = Extract<
  DecodedCall,
  { kind: 'misencoded-call' } | { kind: 'unknown-call' }
>;

const table = socketData as SocketTable;

const DISABLED = 'disabled';
const NATIVE_TOKEN = '0xeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';

const EXECUTE_ROUTE = toFunctionSelector('executeRoute(uint32,bytes)');
const EXECUTE_ROUTES = toFunctionSelector('executeRoutes(uint32[],bytes[])');
const EXECUTE_CONTROLLER = toFunctionSelector(
  'executeController((uint32,bytes))',
);
const EXECUTE_CONTROLLERS = toFunctionSelector(
  'executeControllers((uint32,bytes)[])',
);
const SWAP_AND_MULTI_BRIDGE = toFunctionSelector(
  'swapAndMultiBridge((uint32,bytes,uint32[],bytes[],uint256[],bytes[]))',
);
const BRIDGE_AFTER_SWAP = 'bridgeAfterSwap(uint256,bytes)';
const BRIDGE_AFTER_SWAP_SELECTOR = toFunctionSelector(BRIDGE_AFTER_SWAP);
// The disabled contract's getter returns, but only to a call that sends no coin.
const DISABLED_GETTER = 'socketGateway()';
const DISABLED_GETTER_SELECTOR = toFunctionSelector(DISABLED_GETTER);

// Each level decodes the bytes of the one above again.
const MAX_PLAN_DEPTH = 3;

const ROUTE_ARGS = parseAbiParameters('uint32, bytes');
const ROUTES_ARGS = parseAbiParameters('uint32[], bytes[]');
const CONTROLLER_ARGS = parseAbiParameters('(uint32, bytes)');
const CONTROLLERS_ARGS = parseAbiParameters('(uint32, bytes)[]');

/** A route the controller runs; `data` is missing when the request gives the route none. */
type Step = {
  id: number;
  data: Hex | undefined;
  afterSwap?: boolean;
  feedsBridge?: true;
};

type PairedStep = Step & { data: Hex };

type Plan = {
  params: readonly AbiParameter[];
  fee: boolean;
  steps: (fields: readonly unknown[]) => Step[];
};

/** What a swap step hands back: no data or a revert (`nothing`), or what its return types hold. */
type StepReturn =
  | 'nothing'
  | 'amount'
  | 'amountAndToken'
  | 'bytes'
  | 'word'
  | 'unknown';

const STEP_RETURNS: ReadonlyMap<string, StepReturn> = new Map([
  ['', 'nothing'],
  ['uint256', 'amount'],
  ['uint256,address', 'amountAndToken'],
  ['bytes', 'bytes'],
]);

type Walk = {
  chain: SocketChain;
  /** The call sends no coin, which the disabled contract's getter requires. */
  sendsNothing: boolean;
  /** The call sends coin, which view functions refuse. Neither holds while the value is not known. */
  sendsCoin: boolean;
};

const step = (id: unknown, data: unknown): Step => ({
  id: id as number,
  data: data as Hex | undefined,
});

const swapStep = (id: unknown, data: unknown): Step => ({
  ...step(id, data),
  feedsBridge: true,
});

const bridgeStep = (id: unknown, bridgeData: unknown): Step => ({
  ...step(id, bridgeData),
  afterSwap: true,
});

// Read by position, so a build that renames a field reads the same.
function controllerPlan(
  name: string,
  components: string,
  { fee = true }: Partial<Pick<Plan, 'fee'>>,
  steps: Plan['steps'],
): [string, Plan] {
  return [
    toFunctionSelector(`${name}((${components}))`),
    { params: parseAbiParameters(`(${components})`), fee, steps },
  ];
}

const FEE = 'address,address,uint256';

const CONTROLLER_PLANS: ReadonlyMap<string, Plan> = new Map([
  controllerPlan('takeFeesAndBridge', `${FEE},uint32,bytes`, {}, f => [
    step(f[3], f[4]),
  ]),
  controllerPlan('takeFeesAndSwap', `${FEE},uint32,bytes`, {}, f => [
    step(f[3], f[4]),
  ]),
  // The controller reads an item per ID and leaves any extra unread.
  controllerPlan('takeFeesAndMultiBridge', `${FEE},uint32[],bytes[]`, {}, f =>
    (f[3] as readonly number[]).map((id, i) => step(id, (f[4] as Hex[])[i])),
  ),
  controllerPlan(
    'takeFeeAndSwapAndBridge',
    `${FEE},uint32,bytes,uint32,bytes`,
    {},
    f => [swapStep(f[3], f[4]), bridgeStep(f[5], f[6])],
  ),
  controllerPlan(
    'takeFeeAndRefuelAndSwapAndBridge',
    `${FEE},uint32,bytes,uint32,bytes,uint32,bytes`,
    {},
    f => [step(f[3], f[4]), swapStep(f[5], f[6]), bridgeStep(f[7], f[8])],
  ),
  controllerPlan(
    'refuelAndSwapAndBridge',
    'uint32,bytes,uint32,bytes,uint32,bytes',
    { fee: false },
    f => [step(f[0], f[1]), swapStep(f[2], f[3]), bridgeStep(f[4], f[5])],
  ),
]);

const holdsAddress = (param: SocketParam): boolean =>
  param.type.startsWith('address') ||
  (param.components ?? []).some(holdsAddress);

// Struct fields and address list elements get rows of their own, so each address reads as one.
function flattenArgs(
  params: readonly SocketParam[],
  values: readonly unknown[],
  prefix = '',
): DecodedCallArg[] {
  return params.flatMap((param, i) => {
    const name = `${prefix}${param.name}`;
    if (param.type.endsWith('[]') && holdsAddress(param)) {
      const element = { ...param, type: param.type.slice(0, -2) };
      return (values[i] as readonly unknown[]).flatMap((value, n) =>
        flattenArgs([{ ...element, name: `${name}[${n}]` }], [value]),
      );
    }
    if (param.type === 'tuple' && param.components) {
      const struct = values[i] as Record<string, unknown>;
      const fields = param.components.map(field => struct[field.name]);
      return flattenArgs(param.components, fields, `${name}.`);
    }
    return [{ name, type: param.type, value: formatDecodedValue(values[i]) }];
  });
}

const UNDECODED: SocketFunction = { call: null, misencoded: false };

function decodeFunction(
  implementation: SocketImplementation | null,
  disabled: boolean,
  data: string,
  sendsNothing: boolean,
): SocketFunction {
  const selector = data.slice(0, 10).toLowerCase();
  if (disabled && sendsNothing && selector === DISABLED_GETTER_SELECTOR) {
    return {
      call: { signature: DISABLED_GETTER, args: [] },
      misencoded: false,
    };
  }
  if (!implementation?.functions.includes(selector)) return UNDECODED;
  const { signature, args } = table.functions[selector];
  const { values, misencoded } = decodeArgs(
    args as readonly AbiParameter[],
    `0x${data.slice(10)}`,
  );
  return values
    ? {
        call: {
          signature,
          args: flattenArgs(args, values),
          ...(args.length === 0 && data.length > 10 && { packed: true }),
        },
        misencoded: false,
      }
    : { call: null, misencoded };
}

const inRanges = (ranges: string, id: number) =>
  ranges
    .split(',')
    .filter(Boolean)
    .some(range => {
      const [first, last = first] = range.split('-').map(Number);
      return id >= first && id <= last;
    });

function lookup(ids: Record<string, string>, id: number, empty: boolean) {
  const key: string | undefined = ids[id];
  const implementation =
    key && key !== DISABLED ? table.implementations[key] : null;
  return {
    target: {
      id,
      implementation: implementation?.name ?? null,
      disabled: key === DISABLED,
      empty: !key && empty,
    },
    implementation,
  };
}

function stepReturn(
  target: SocketTarget,
  implementation: SocketImplementation | null,
  data: string,
  { sendsNothing, sendsCoin }: Walk,
): StepReturn {
  if (target.empty) return 'nothing';
  const selector = data.slice(0, 10).toLowerCase();
  if (target.disabled) {
    return sendsNothing && selector === DISABLED_GETTER_SELECTOR
      ? 'word'
      : 'nothing';
  }
  if (!implementation) return 'unknown';
  if (implementation.functions.includes(selector)) {
    return STEP_RETURNS.get(table.functions[selector].returns) ?? 'unknown';
  }
  // The table leaves out view functions, which return one word and refuse coin; fallback and receive return none.
  return data.length < 10 || sendsCoin ? 'nothing' : 'word';
}

function swapOutputOf(
  returned: StepReturn,
  words: SwapReturnWords,
): SwapOutput {
  if (returned === 'nothing') return 'none';
  if (returned === 'bytes') return 'offset';
  if (returned === 'amountAndToken') return 'amount';
  if (returned === 'amount' && words === 1) return 'amount';
  if ((returned === 'amount' || returned === 'word') && words === 2) {
    return 'none';
  }
  return 'unknown';
}

function routeCall(
  walk: Walk,
  paired: PairedStep,
  depth: number,
  words?: SwapReturnWords,
): SocketRouteCall {
  const { target, implementation } = lookup(
    walk.chain.routes,
    paired.id,
    inRanges(walk.chain.emptyRoutes, paired.id),
  );
  const base = {
    ...target,
    data: paired.data,
    lacksBridgeAfterSwap: false,
    ...(paired.feedsBridge && {
      swapOutput: swapOutputOf(
        stepReturn(target, implementation, paired.data, walk),
        words,
      ),
    }),
  };
  if (paired.afterSwap) {
    return {
      ...base,
      misencoded: false,
      call: {
        signature: BRIDGE_AFTER_SWAP,
        args: [
          { name: 'amount', type: 'uint256', value: SWAP_OUTPUT_AMOUNT },
          { name: 'bridgeData', type: 'bytes', value: paired.data },
        ],
      },
      afterSwap: true,
      lacksBridgeAfterSwap:
        implementation !== null &&
        !implementation.functions.includes(BRIDGE_AFTER_SWAP_SELECTOR),
    };
  }
  const plan = planOf(implementation, paired.data);
  if (plan && depth < MAX_PLAN_DEPTH) {
    const { call, misencoded, ...planned } = decodePlan(
      walk,
      plan,
      paired.data,
      depth + 1,
      implementation?.swapReturnWords,
    );
    return {
      ...base,
      call,
      misencoded,
      afterSwap: false,
      ...(call && { plan: planned }),
    };
  }
  return {
    ...base,
    ...decodeFunction(
      implementation,
      target.disabled,
      paired.data,
      walk.sendsNothing,
    ),
    afterSwap: false,
    ...(plan && { nestedTooDeep: true as const }),
  };
}

function feeOf(fields: readonly unknown[]): SocketFee {
  const [recipient, token, amount] = fields as [string, string, bigint];
  return {
    recipient,
    token: token.toLowerCase() === NATIVE_TOKEN ? null : token,
    amount,
  };
}

function planOf(
  implementation: SocketImplementation | null,
  data: string,
): Plan | undefined {
  const selector = data.slice(0, 10).toLowerCase();
  return implementation?.functions.includes(selector)
    ? CONTROLLER_PLANS.get(selector)
    : undefined;
}

function decodePlan(
  walk: Walk,
  plan: Plan,
  data: string,
  depth: number,
  words: SwapReturnWords,
): SocketFunction & SocketPlan {
  const signature = table.functions[data.slice(0, 10).toLowerCase()].signature;
  const decoded = decodeArgs(plan.params, `0x${data.slice(10)}`);
  if (!decoded.values) {
    return {
      call: null,
      misencoded: decoded.misencoded,
      routes: [],
      unpaired: false,
    };
  }
  const values = decoded.values[0] as readonly unknown[];
  const steps = plan.steps(values);
  const paired = steps.filter(
    (planned): planned is PairedStep => planned.data !== undefined,
  );
  return {
    call: { signature, args: [] },
    misencoded: false,
    ...(plan.fee && { fee: feeOf(values) }),
    routes: paired.map(planned => routeCall(walk, planned, depth, words)),
    unpaired: paired.length < steps.length,
  };
}

function controllerCall(
  walk: Walk,
  id: number,
  data: string,
): SocketControllerCall {
  const { target, implementation } = lookup(
    walk.chain.controllers,
    id,
    inRanges(walk.chain.emptyControllers, id),
  );
  const plan = planOf(implementation, data);
  return {
    ...target,
    data,
    ...(plan
      ? decodePlan(walk, plan, data, 1, implementation?.swapReturnWords)
      : {
          ...decodeFunction(
            implementation,
            target.disabled,
            data,
            walk.sendsNothing,
          ),
          routes: [],
          unpaired: false,
        }),
  };
}

const coinSent = (value: string | undefined) =>
  value !== undefined && /^(0x[0-9a-f]+|[0-9]+)$/i.test(value)
    ? BigInt(value) !== 0n
    : undefined;

/** A call to Socket's gateway on a chain the app's table covers; null for any other call. */
export function decodeSocketGateway(
  dataHex: string,
  { chainId, contract, value }: CallTarget,
): SocketGatewayCall | UndecodedCall | null {
  const chain =
    chainId !== undefined && contract?.toLowerCase() === table.gateway
      ? table.chains[chainId]
      : undefined;
  if (!chain) return null;
  const coin = coinSent(value);
  const walk: Walk = {
    chain,
    sendsNothing: coin === false,
    sendsCoin: coin === true,
  };
  const selector = dataHex.slice(0, 10).toLowerCase();
  const encoded = `0x${dataHex.slice(10)}` as Hex;
  const base: SocketGatewayCall = {
    kind: 'socket-gateway',
    signature: null,
    args: [],
    controllers: [],
    routes: [],
    unpaired: false,
  };
  if (!table.gatewayFunctions.includes(selector)) {
    return {
      ...base,
      routes: [
        routeCall(
          walk,
          { id: parseInt(selector.slice(2), 16), data: encoded },
          0,
        ),
      ],
    };
  }
  const entry = table.functions[selector];
  const call = { ...base, signature: entry.signature };
  const asWritten = (misencoded: Misencoding | false): UndecodedCall =>
    misencoded
      ? { kind: 'misencoded-call', selector, misencoded }
      : { kind: 'unknown-call', selector };
  if (selector === EXECUTE_ROUTE) {
    const { values, misencoded } = decodeArgs(ROUTE_ARGS, encoded);
    if (!values) return asWritten(misencoded);
    const [id, data] = values;
    return { ...call, routes: [routeCall(walk, { id, data }, 0)] };
  }
  if (selector === EXECUTE_ROUTES) {
    const { values, misencoded } = decodeArgs(ROUTES_ARGS, encoded);
    if (!values) return asWritten(misencoded);
    const [ids, items] = values;
    const count = Math.min(ids.length, items.length);
    return {
      ...call,
      routes: ids
        .slice(0, count)
        .map((id, i) => routeCall(walk, { id, data: items[i] }, 0)),
      unpaired: ids.length !== items.length,
    };
  }
  if (selector === EXECUTE_CONTROLLER) {
    const { values, misencoded } = decodeArgs(CONTROLLER_ARGS, encoded);
    if (!values) return asWritten(misencoded);
    const [[id, data]] = values;
    return { ...call, controllers: [controllerCall(walk, id, data)] };
  }
  if (selector === EXECUTE_CONTROLLERS) {
    const { values, misencoded } = decodeArgs(CONTROLLERS_ARGS, encoded);
    if (!values) return asWritten(misencoded);
    return {
      ...call,
      controllers: values[0].map(([id, data]) =>
        controllerCall(walk, id, data),
      ),
    };
  }
  const { values, misencoded } = decodeArgs(
    entry.args as readonly AbiParameter[],
    encoded,
  );
  if (!values) return asWritten(misencoded);
  return {
    ...call,
    args: flattenArgs(entry.args, values),
    ...(selector === SWAP_AND_MULTI_BRIDGE && { alwaysFails: true }),
  };
}
