/* eslint-disable no-bitwise */
import {
  formatEther,
  formatGwei,
  type AbiParameter,
  type Hex,
  parseAbiParameters,
} from 'viem';

import {
  IDLE_COMMAND_WARNING,
  REJECTED_COMMAND_WARNING,
  UNKNOWN_COMMAND_WARNING,
} from '@/constants/uniswap';
import selectorsData from '@/data/selectors.json';

import { decodeArgs, type Misencoding } from './abiLayout';
import type { TransactionFields } from './ethPayload';
import { checksumEthAddress } from './ethereumAddress';
import { isWholeBytes } from './hex';
import {
  ALLOW_REVERT_FLAG,
  ROUTER_COMMAND_NAMES,
  routerByte,
  routerDeployment,
  routerRules,
  type RouterCommand,
  type RouterDeployment,
  type RouterRules,
  type UniversalRouterKind,
} from './universalRouter';
import { decodeV4Actions, type V4Action } from './v4Actions';

type SelectorArg = AbiParameter & { name: string };

type SelectorEntry = {
  name: string;
  signature: string;
  args: SelectorArg[];
  highRisk?: boolean;
  risk?: string;
};

type SelectorsData = {
  selectors: Record<string, SelectorEntry[]>;
};

export type DecodedCallArg = {
  name: string;
  type: string;
  value: string;
};

export type RouterSwap = {
  kind: 'swap';
  pool: 'V2' | 'V3';
  exactOut: boolean;
  recipient: string;
  /** Exact in: the amount sold. Exact out: the amount bought. */
  amount: bigint;
  /** Exact in: the least bought. Exact out: the most sold. */
  limit: bigint;
  /** From the token sold to the token bought. */
  path: string[];
  /** The fee of each V3 pool on the path, in millionths. */
  fees: number[];
  payerIsUser: boolean;
  minHopPrices: bigint[];
};

export type RouterCommandDetail =
  | RouterSwap
  | {
      kind: 'permit2-transfer';
      token: string;
      recipient: string;
      amount: bigint;
    }
  | { kind: 'sweep'; token: string; recipient: string; amountMin: bigint }
  | { kind: 'transfer'; token: string; recipient: string; value: bigint }
  | { kind: 'pay-portion'; token: string; recipient: string; bips: bigint }
  | {
      kind: 'pay-portion-full-precision';
      token: string;
      recipient: string;
      portion: bigint;
    }
  | { kind: 'wrap-eth'; recipient: string; amount: bigint }
  | { kind: 'unwrap-weth'; recipient: string; amountMin: bigint }
  | { kind: 'unwrap-weth-exact'; recipient: string; amount: bigint }
  | {
      kind: 'balance-check';
      owner: string;
      token: string;
      minBalance: bigint;
    }
  | { kind: 'v4-swap'; actions: V4Action[] };

export type UniversalRouterCommand = {
  index: number;
  /** The byte the router runs, after its mask. */
  command: string;
  name: string;
  allowRevert: boolean;
  detail?: RouterCommandDetail;
  rawInput?: string;
  error?: string;
  /** Why the input is shown as written: its layout, or a value no encoder writes. */
  misencoded?: Misencoding;
  /** Set when the router's own decoder rejects an input decodeArgs reads. */
  inputRejected?: boolean;
  /** Set when the router runs no known command for the byte. */
  warning?: string;
};

export type UniversalRouterExecute = {
  deployment: RouterDeployment;
  deadline?: string;
  commands: UniversalRouterCommand[];
  error?: string;
};

export type DecodedCall =
  | { kind: 'erc20-transfer'; to: string; amount: bigint }
  | { kind: 'erc20-transferFrom'; from: string; to: string; amount: bigint }
  | { kind: 'erc20-approve'; spender: string; amount: bigint }
  | ({ kind: 'universal-router-execute' } & UniversalRouterExecute)
  | {
      kind: 'swap-proxy-execute';
      router: string;
      token: string;
      amount: bigint;
      execute: UniversalRouterExecute;
    }
  | {
      kind: 'contract-call';
      selector: string;
      functionName: string;
      signature: string;
      args: DecodedCallArg[];
      highRisk?: boolean;
      risk?: string;
    }
  | {
      kind: 'multi-send';
      calls: MultiSendCall[];
      malformed?: { error: string; rawInput: string };
    }
  | {
      kind: 'safe-exec-transaction';
      to: string;
      value: bigint;
      data: string;
      operation: SafeOperation;
      safeTxGas: bigint;
      baseGas: bigint;
      gasPrice: bigint;
      gasToken: string;
      refundReceiver: string;
      signatures: string;
    }
  | { kind: 'unknown-call'; selector: string }
  // Shown as written, for its layout or a value no encoder writes.
  | { kind: 'misencoded-call'; selector: string; misencoded: Misencoding };

export type SafeOperation = 'call' | 'delegatecall';

export type MultiSendCall = {
  operation: SafeOperation;
  to: string;
  value: bigint;
  data: string;
};

const selectors = (selectorsData as SelectorsData).selectors;

const MULTI_SEND_SELECTOR = '0x8d80ff0a';
const SAFE_EXEC_TRANSACTION =
  'execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)';
const MULTI_SEND_HEADER = 1 + 20 + 32 + 32;

const SWAP_PROXY_SELECTOR = '0x2894adf9';
const SWAP_PROXY_ARGS = parseAbiParameters(
  'address router, address token, uint256 amount, bytes commands, bytes[] inputs, uint256 deadline',
);

const ADDRESSES_AMOUNT = parseAbiParameters('address, address, uint256');
// Some routers read these amounts as uint160, so a wider one is not the amount they use.
const ADDRESSES_UINT160 = parseAbiParameters('address, address, uint160');
const RECIPIENT_AMOUNT = parseAbiParameters('address, uint256');
const V3_SWAP = parseAbiParameters('address, uint256, uint256, bytes, bool');
const V3_SWAP_WITH_HOPS = parseAbiParameters(
  'address, uint256, uint256, bytes, bool, uint256[]',
);
const V2_SWAP = parseAbiParameters(
  'address, uint256, uint256, address[], bool',
);
const V2_SWAP_WITH_HOPS = parseAbiParameters(
  'address, uint256, uint256, address[], bool, uint256[]',
);
const V3_TOKEN_LENGTH = 20;
const V3_FEE_LENGTH = 3;
const V3_HOP_LENGTH = V3_FEE_LENGTH + V3_TOKEN_LENGTH;

// Carries decodeArgs' reason out of a command's decoder, so the input shows it.
class MisencodedInput extends Error {
  constructor(readonly misencoded: Misencoding) {
    super(`Misencoded input: ${misencoded}`);
  }
}

// Carries the router's own refusal of an input decodeArgs reads.
class RejectedInput extends Error {}

function inputArgs<const P extends readonly AbiParameter[]>(
  params: P,
  input: Hex,
) {
  const { values, misencoded } = decodeArgs(params, input);
  if (values) return values;
  throw misencoded ? new MisencodedInput(misencoded) : new Error('Undecoded');
}

function v3Path(path: Hex, exactOut: boolean) {
  const bytes = Buffer.from(path.slice(2), 'hex');
  if (
    bytes.length < V3_TOKEN_LENGTH + V3_HOP_LENGTH ||
    (bytes.length - V3_TOKEN_LENGTH) % V3_HOP_LENGTH
  ) {
    throw new Error('Not a V3 path');
  }
  const token = (at: number) =>
    checksumEthAddress(`0x${bytes.toString('hex', at, at + V3_TOKEN_LENGTH)}`);
  const tokens = [token(0)];
  const fees: number[] = [];
  for (let at = V3_TOKEN_LENGTH; at < bytes.length; at += V3_HOP_LENGTH) {
    fees.push(parseInt(bytes.toString('hex', at, at + V3_FEE_LENGTH), 16));
    tokens.push(token(at + V3_FEE_LENGTH));
  }
  // An exact output path runs from the token bought to the token sold.
  return exactOut
    ? { tokens: tokens.reverse(), fees: fees.reverse() }
    : { tokens, fees };
}

// An older router reads five parameters and ignores a sixth.
function v3Swap(input: Hex, exactOut: boolean, hopPrices: boolean): RouterSwap {
  const args = hopPrices
    ? inputArgs(V3_SWAP_WITH_HOPS, input)
    : inputArgs(V3_SWAP, input);
  const [recipient, amount, limit, path, payerIsUser] = args;
  const { tokens, fees } = v3Path(path, exactOut);
  return {
    kind: 'swap',
    pool: 'V3',
    exactOut,
    recipient,
    amount,
    limit,
    path: tokens,
    fees,
    payerIsUser,
    minHopPrices: args.length === 6 ? [...args[5]] : [],
  };
}

function v2Swap(input: Hex, exactOut: boolean, hopPrices: boolean): RouterSwap {
  const args = hopPrices
    ? inputArgs(V2_SWAP_WITH_HOPS, input)
    : inputArgs(V2_SWAP, input);
  const [recipient, amount, limit, path, payerIsUser] = args;
  if (path.length < 2) throw new Error('Not a V2 path');
  return {
    kind: 'swap',
    pool: 'V2',
    exactOut,
    recipient,
    amount,
    limit,
    path: [...path],
    fees: [],
    payerIsUser,
    minHopPrices: args.length === 6 ? [...args[5]] : [],
  };
}

const addressesAndAmount = (input: Hex) => inputArgs(ADDRESSES_AMOUNT, input);
const recipientAmount = (input: Hex) => inputArgs(RECIPIENT_AMOUNT, input);

const COMMAND_DECODERS: Partial<
  Record<RouterCommand, (input: Hex, rules: RouterRules) => RouterCommandDetail>
> = {
  V3_SWAP_EXACT_IN: (input, rules) => v3Swap(input, false, rules.hopPrices),
  V3_SWAP_EXACT_OUT: (input, rules) => v3Swap(input, true, rules.hopPrices),
  PERMIT2_TRANSFER_FROM: input => {
    const [token, recipient, amount] = inputArgs(ADDRESSES_UINT160, input);
    return { kind: 'permit2-transfer', token, recipient, amount };
  },
  SWEEP: (input, rules) => {
    const [token, recipient, amountMin] = rules.sweepMinimumUint256
      ? addressesAndAmount(input)
      : inputArgs(ADDRESSES_UINT160, input);
    return { kind: 'sweep', token, recipient, amountMin };
  },
  TRANSFER: input => {
    const [token, recipient, value] = addressesAndAmount(input);
    return { kind: 'transfer', token, recipient, value };
  },
  PAY_PORTION: input => {
    const [token, recipient, bips] = addressesAndAmount(input);
    return { kind: 'pay-portion', token, recipient, bips };
  },
  PAY_PORTION_FULL_PRECISION: input => {
    const [token, recipient, portion] = addressesAndAmount(input);
    return { kind: 'pay-portion-full-precision', token, recipient, portion };
  },
  V2_SWAP_EXACT_IN: (input, rules) => v2Swap(input, false, rules.hopPrices),
  V2_SWAP_EXACT_OUT: (input, rules) => v2Swap(input, true, rules.hopPrices),
  WRAP_ETH: input => {
    const [recipient, amount] = recipientAmount(input);
    return { kind: 'wrap-eth', recipient, amount };
  },
  UNWRAP_WETH: input => {
    const [recipient, amountMin] = recipientAmount(input);
    return { kind: 'unwrap-weth', recipient, amountMin };
  },
  UNWRAP_WETH_EXACT: input => {
    const [recipient, amount] = recipientAmount(input);
    return { kind: 'unwrap-weth-exact', recipient, amount };
  },
  BALANCE_CHECK_ERC20: input => {
    const [owner, token, minBalance] = addressesAndAmount(input);
    return { kind: 'balance-check', owner, token, minBalance };
  },
  V4_SWAP: (input, rules) => {
    const read = decodeV4Actions(input, rules);
    if ('actions' in read) return { kind: 'v4-swap', actions: read.actions };
    throw 'misencoded' in read
      ? new MisencodedInput(read.misencoded)
      : new RejectedInput();
  },
};

function formatDecodedValue(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'string') return value;
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (value == null) return String(value);
  return JSON.stringify(value, (_, nested) =>
    typeof nested === 'bigint' ? nested.toString() : nested,
  );
}

function formatCommandByte(command: number): string {
  return `0x${command.toString(16).padStart(2, '0')}`;
}

const UNREAD_WARNINGS = {
  reject: REJECTED_COMMAND_WARNING,
  idle: IDLE_COMMAND_WARNING,
  unknown: UNKNOWN_COMMAND_WARNING,
};

const UNREAD_NAMES = {
  reject: 'Invalid command',
  idle: 'Empty command',
  unknown: 'Unknown command',
};

function decodeUniversalRouterCommand(
  input: string,
  raw: number,
  index: number,
  kind: UniversalRouterKind | null,
): UniversalRouterCommand {
  const read = routerByte(kind, raw);
  const base = {
    index,
    command: formatCommandByte(read.byte),
    allowRevert: (raw & ALLOW_REVERT_FLAG) !== 0,
  };
  if (read.effect !== 'run') {
    return {
      ...base,
      name: `${UNREAD_NAMES[read.effect]} ${formatCommandByte(read.byte)}`,
      rawInput: input,
      warning: UNREAD_WARNINGS[read.effect],
    };
  }

  const name = ROUTER_COMMAND_NAMES[read.command];
  const decode = COMMAND_DECODERS[read.command];
  if (!decode) {
    return {
      ...base,
      name,
      rawInput: input,
      error: 'Unsupported command input',
    };
  }
  try {
    return {
      ...base,
      name,
      detail: decode(input as Hex, routerRules(kind)),
    };
  } catch (failure) {
    return {
      ...base,
      name,
      rawInput: input,
      ...(failure instanceof MisencodedInput
        ? { misencoded: failure.misencoded }
        : failure instanceof RejectedInput
        ? { inputRejected: true }
        : { error: 'Could not decode command input' }),
    };
  }
}

function decodeUniversalRouterExecute(
  commandsHex: string,
  inputs: readonly string[],
  deadline: bigint | undefined,
  deployment: RouterDeployment,
): UniversalRouterExecute {
  const commands = Buffer.from(commandsHex.replace(/^0x/, ''), 'hex');
  const head = {
    deployment,
    ...(deadline !== undefined && { deadline: deadline.toString() }),
  };
  if (commands.length !== inputs.length) {
    return {
      ...head,
      commands: [],
      error: `Command count ${commands.length} does not match input count ${inputs.length}`,
    };
  }

  return {
    ...head,
    commands: Array.from(commands).map((command, index) =>
      decodeUniversalRouterCommand(
        inputs[index],
        command,
        index,
        deployment.kind,
      ),
    ),
  };
}

// The route's own router argument names the deployment its commands go to.
function decodeSwapProxy(args: Hex, chainId: number | undefined): DecodedCall {
  const { values, misencoded } = decodeArgs(SWAP_PROXY_ARGS, args);
  if (!values) {
    return misencoded
      ? { kind: 'misencoded-call', selector: SWAP_PROXY_SELECTOR, misencoded }
      : { kind: 'unknown-call', selector: SWAP_PROXY_SELECTOR };
  }
  const [router, token, amount, commands, inputs, deadline] = values;
  return {
    kind: 'swap-proxy-execute',
    router,
    token,
    amount,
    execute: decodeUniversalRouterExecute(
      commands,
      inputs,
      deadline,
      routerDeployment(chainId, router),
    ),
  };
}

// The contract checks none of this framing and reads past the end of a short batch.
function decodeMultiSend(transactions: string): DecodedCall {
  const bytes = Buffer.from(transactions.slice(2), 'hex');
  // Not subarray: on Hermes it returns a plain Uint8Array, whose toString ignores 'hex'.
  const hex = (from: number, to: number) =>
    `0x${bytes.toString('hex', from, to)}`;
  const word = (at: number) => BigInt(hex(at, at + 32));
  const malformed = (error: string): DecodedCall => ({
    kind: 'multi-send',
    calls: [],
    malformed: { error, rawInput: transactions },
  });
  const calls: MultiSendCall[] = [];
  for (let i = 0; i < bytes.length; ) {
    const n = calls.length + 1;
    if (bytes.length - i < MULTI_SEND_HEADER) {
      return malformed(`The batch ends inside call ${n}`);
    }
    const operation = bytes[i];
    if (operation > 1) {
      return malformed(`Call ${n} has an unknown operation (${operation})`);
    }
    const start = i + MULTI_SEND_HEADER;
    const dataLength = word(i + 53);
    if (dataLength > BigInt(bytes.length - start)) {
      return malformed(`The batch ends inside call ${n}`);
    }
    const end = start + Number(dataLength);
    calls.push({
      operation: operation === 0 ? 'call' : 'delegatecall',
      to: checksumEthAddress(hex(i + 1, i + 21)),
      value: word(i + 21),
      data: hex(start, end),
    });
    i = end;
  }
  return { kind: 'multi-send', calls };
}

// Every version's deadline form checks the deadline, then runs the form without one.
const UNIVERSAL_ROUTER_EXECUTES = new Set([
  'execute(bytes,bytes[],uint256)',
  'execute(bytes,bytes[])',
]);

function toSpecializedDecodedCall(
  entry: SelectorEntry,
  decodedArgs: readonly unknown[],
  target: CallTarget,
): DecodedCall | null {
  if (UNIVERSAL_ROUTER_EXECUTES.has(entry.signature)) {
    const [commands, inputs, deadline] = decodedArgs as [
      string,
      readonly string[],
      bigint | undefined,
    ];
    return {
      kind: 'universal-router-execute',
      ...decodeUniversalRouterExecute(
        commands,
        inputs,
        deadline,
        routerDeployment(target.chainId, target.contract),
      ),
    };
  }
  if (entry.signature === SAFE_EXEC_TRANSACTION) {
    const operation = decodedArgs[3] as number;
    // Any other operation is listed as written.
    if (operation > 1) return null;
    return {
      kind: 'safe-exec-transaction',
      to: decodedArgs[0] as string,
      value: decodedArgs[1] as bigint,
      data: decodedArgs[2] as string,
      operation: operation === 0 ? 'call' : 'delegatecall',
      safeTxGas: decodedArgs[4] as bigint,
      baseGas: decodedArgs[5] as bigint,
      gasPrice: decodedArgs[6] as bigint,
      gasToken: decodedArgs[7] as string,
      refundReceiver: decodedArgs[8] as string,
      signatures: decodedArgs[9] as string,
    };
  }
  if (entry.signature === 'transfer(address,uint256)') {
    return {
      kind: 'erc20-transfer',
      to: decodedArgs[0] as string,
      amount: decodedArgs[1] as bigint,
    };
  }
  if (entry.signature === 'transferFrom(address,address,uint256)') {
    return {
      kind: 'erc20-transferFrom',
      from: decodedArgs[0] as string,
      to: decodedArgs[1] as string,
      amount: decodedArgs[2] as bigint,
    };
  }
  if (entry.signature === 'approve(address,uint256)') {
    return {
      kind: 'erc20-approve',
      spender: decodedArgs[0] as string,
      amount: decodedArgs[1] as bigint,
    };
  }
  return null;
}

/** Where a call goes: some contracts read the same calldata differently on each deployment. */
export type CallTarget = {
  chainId: number | undefined;
  contract: string | undefined;
};

const NO_TARGET: CallTarget = { chainId: undefined, contract: undefined };

export function decodeCalldata(
  dataHex: string,
  target: CallTarget = NO_TARGET,
): DecodedCall | null {
  if (!dataHex || dataHex === '0x' || dataHex.replace('0x', '').length < 8) {
    return null;
  }
  if (!isWholeBytes(dataHex)) return null;

  const selector = dataHex.slice(0, 10).toLowerCase();
  const encodedArgs = `0x${dataHex.slice(10)}` as Hex;
  // selectors.json does not hold SwapProxy.
  if (selector === SWAP_PROXY_SELECTOR) {
    return decodeSwapProxy(encodedArgs, target.chainId);
  }
  if (selector === MULTI_SEND_SELECTOR) {
    const { values, misencoded } = decodeArgs([{ type: 'bytes' }], encodedArgs);
    if (values) return decodeMultiSend(values[0]);
    return misencoded
      ? { kind: 'misencoded-call', selector, misencoded }
      : { kind: 'unknown-call', selector };
  }

  const entries = selectors[selector];
  if (!entries) {
    return { kind: 'unknown-call', selector };
  }

  for (const entry of entries) {
    const { values: decodedArgs, misencoded } = decodeArgs(
      entry.args,
      encodedArgs,
    );
    // A later entry that reads the bytes otherwise must not drop the warning.
    if (misencoded) return { kind: 'misencoded-call', selector, misencoded };
    if (!decodedArgs) continue;
    const specialized = toSpecializedDecodedCall(entry, decodedArgs, target);
    if (specialized) return specialized;

    const isHighRiskApproval =
      entry.name === 'setApprovalForAll' && decodedArgs[1] === true;
    return {
      kind: 'contract-call',
      selector,
      functionName: entry.name,
      signature: entry.signature,
      args: entry.args.map((arg, index) => ({
        name: arg.name || `arg${index}`,
        type: arg.type,
        value: formatDecodedValue(decodedArgs[index]),
      })),
      highRisk: entry.highRisk && isHighRiskApproval,
      risk: entry.highRisk && isHighRiskApproval ? entry.risk : undefined,
    };
  }

  return { kind: 'unknown-call', selector };
}

export type ParsedTx = {
  to?: string;
  value?: string;
  valueWei?: string; // for simulation
  data?: string;
  fees: ParsedFees;
};

export type ParsedFees =
  | { kind: 'legacy'; gasPrice: string; gasLimit: string }
  | {
      kind: 'eip1559';
      maxFeePerGas: string;
      maxPriorityFeePerGas: string;
      gasLimit: string;
    }
  | { kind: 'unknown' };

function bufToHex(b: Uint8Array): string {
  return '0x' + Buffer.from(b).toString('hex');
}

export function weiToNative(wei: bigint, symbol: string): string {
  if (wei === 0n) {
    return '0';
  }

  const eth = formatEther(wei);
  if (Number(eth) < 0.000001) {
    return `${wei.toString()} wei`;
  }

  return `${eth} ${symbol}`;
}

function weiToGwei(wei: bigint): string {
  if (wei === 0n) {
    return '0';
  }

  return `${formatGwei(wei)} Gwei`;
}

function toAddress(b: Uint8Array): string | undefined {
  if (b.length === 0) return undefined; // contract creation
  return checksumEthAddress('0x' + Buffer.from(b).toString('hex'));
}

/** The review's text for a transaction the classification decoded. */
export function formatTx(
  tx: TransactionFields,
  nativeCurrencySymbol: string = 'ETH',
): ParsedTx {
  const gasLimit = tx.gasLimit.toString();
  return {
    to: toAddress(tx.to),
    value: weiToNative(tx.value, nativeCurrencySymbol),
    valueWei: tx.value.toString(),
    data: tx.data.length > 0 ? bufToHex(tx.data) : undefined,
    fees:
      tx.fees.kind === 'legacy'
        ? { kind: 'legacy', gasPrice: weiToGwei(tx.fees.gasPrice), gasLimit }
        : {
            kind: 'eip1559',
            maxFeePerGas: weiToGwei(tx.fees.maxFeePerGas),
            maxPriorityFeePerGas: weiToGwei(tx.fees.maxPriorityFeePerGas),
            gasLimit,
          },
  };
}
