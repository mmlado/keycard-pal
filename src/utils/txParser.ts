/* eslint-disable no-bitwise */
import {
  decodeAbiParameters,
  formatEther,
  formatGwei,
  type AbiParameter,
  parseAbiParameters,
} from 'viem';

import selectorsData from '../data/selectors.json';

import { decodeAmbireCall, type AmbireDecodedCall } from '@/utils/ambire/calls';

import type { TransactionFields } from './ethPayload';
import { checksumEthAddress } from './ethereumAddress';
import { isWholeBytes } from './hex';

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
  | {
      kind: 'balance-check';
      owner: string;
      token: string;
      minBalance: bigint;
    };

export type UniversalRouterCommand = {
  index: number;
  command: string;
  name: string;
  allowRevert: boolean;
  detail?: RouterCommandDetail;
  rawInput?: string;
  error?: string;
};

export type UniversalRouterExecute = {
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
  | AmbireDecodedCall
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
  | { kind: 'unknown-call'; selector: string };

export type SafeOperation = 'call' | 'delegatecall';

export type MultiSendCall = {
  operation: SafeOperation;
  to: string;
  value: bigint;
  data: string;
};

const selectors = (selectorsData as SelectorsData).selectors;

type Hex = `0x${string}`;

const MULTI_SEND_SELECTOR = '0x8d80ff0a';
const SAFE_EXEC_TRANSACTION =
  'execTransaction(address,uint256,bytes,uint8,uint256,uint256,uint256,address,address,bytes)';
const MULTI_SEND_HEADER = 1 + 20 + 32 + 32;

const SWAP_PROXY_EXECUTE = '0x2894adf9';
const SWAP_PROXY_ARGS = parseAbiParameters(
  'address router, address token, uint256 amount, bytes commands, bytes[] inputs, uint256 deadline',
);

const UNIVERSAL_ROUTER_COMMAND_MASK = 0x7f;
const UNIVERSAL_ROUTER_ALLOW_REVERT = 0x80;

const PAYMENT = parseAbiParameters('address, address, uint256');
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
const V3_TOKEN = 20;
const V3_HOP = 3 + V3_TOKEN;

// Routers from 2.1 read per-hop minimum prices after the swap's own five words.
function minHopPrices(
  params: typeof V3_SWAP_WITH_HOPS | typeof V2_SWAP_WITH_HOPS,
  input: Hex,
): bigint[] {
  try {
    return [...decodeAbiParameters(params, input)[5]];
  } catch {
    return [];
  }
}

function v3Path(path: Hex, exactOut: boolean) {
  const bytes = Buffer.from(path.slice(2), 'hex');
  if (bytes.length < V3_TOKEN + V3_HOP || (bytes.length - V3_TOKEN) % V3_HOP) {
    throw new Error('Not a V3 path');
  }
  const token = (at: number) =>
    checksumEthAddress(`0x${bytes.toString('hex', at, at + V3_TOKEN)}`);
  const tokens = [token(0)];
  const fees: number[] = [];
  for (let at = V3_TOKEN; at < bytes.length; at += V3_HOP) {
    fees.push(parseInt(bytes.toString('hex', at, at + 3), 16));
    tokens.push(token(at + 3));
  }
  // An exact output path runs from the token bought to the token sold.
  return exactOut
    ? { tokens: tokens.reverse(), fees: fees.reverse() }
    : { tokens, fees };
}

function v3Swap(input: Hex, exactOut: boolean): RouterSwap {
  const [recipient, amount, limit, path, payerIsUser] = decodeAbiParameters(
    V3_SWAP,
    input,
  );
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
    minHopPrices: minHopPrices(V3_SWAP_WITH_HOPS, input),
  };
}

function v2Swap(input: Hex, exactOut: boolean): RouterSwap {
  const [recipient, amount, limit, path, payerIsUser] = decodeAbiParameters(
    V2_SWAP,
    input,
  );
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
    minHopPrices: minHopPrices(V2_SWAP_WITH_HOPS, input),
  };
}

const payment = (input: Hex) => decodeAbiParameters(PAYMENT, input);

// The router reads these amounts as uint160 and drops the higher bits.
function uint160(value: bigint): bigint {
  if (value >> 160n !== 0n) throw new Error('Not a uint160');
  return value;
}

const UNIVERSAL_ROUTER_COMMANDS: Record<
  number,
  { name: string; decode?: (input: Hex) => RouterCommandDetail }
> = {
  0x00: { name: 'V3 Swap Exact In', decode: input => v3Swap(input, false) },
  0x01: { name: 'V3 Swap Exact Out', decode: input => v3Swap(input, true) },
  0x02: {
    name: 'Permit2 Transfer From',
    decode: input => {
      const [token, recipient, amount] = payment(input);
      return {
        kind: 'permit2-transfer',
        token,
        recipient,
        amount: uint160(amount),
      };
    },
  },
  0x03: { name: 'Permit2 Permit Batch' },
  0x04: {
    name: 'Sweep',
    decode: input => {
      const [token, recipient, amountMin] = payment(input);
      return { kind: 'sweep', token, recipient, amountMin: uint160(amountMin) };
    },
  },
  0x05: {
    name: 'Transfer',
    decode: input => {
      const [token, recipient, value] = payment(input);
      return { kind: 'transfer', token, recipient, value };
    },
  },
  0x06: {
    name: 'Pay Portion',
    decode: input => {
      const [token, recipient, bips] = payment(input);
      return { kind: 'pay-portion', token, recipient, bips };
    },
  },
  0x07: {
    name: 'Pay Portion Full Precision',
    decode: input => {
      const [token, recipient, portion] = payment(input);
      return { kind: 'pay-portion-full-precision', token, recipient, portion };
    },
  },
  0x08: { name: 'V2 Swap Exact In', decode: input => v2Swap(input, false) },
  0x09: { name: 'V2 Swap Exact Out', decode: input => v2Swap(input, true) },
  0x0a: { name: 'Permit2 Permit' },
  0x0b: {
    name: 'Wrap ETH',
    decode: input => {
      const [recipient, amount] = decodeAbiParameters(RECIPIENT_AMOUNT, input);
      return { kind: 'wrap-eth', recipient, amount };
    },
  },
  0x0c: {
    name: 'Unwrap WETH',
    decode: input => {
      const [recipient, amountMin] = decodeAbiParameters(
        RECIPIENT_AMOUNT,
        input,
      );
      return { kind: 'unwrap-weth', recipient, amountMin };
    },
  },
  0x0d: { name: 'Permit2 Transfer From Batch' },
  0x0e: {
    name: 'Balance Check ERC-20',
    decode: input => {
      const [owner, token, minBalance] = payment(input);
      return { kind: 'balance-check', owner, token, minBalance };
    },
  },
  0x10: { name: 'V4 Swap' },
  0x11: { name: 'V3 Position Manager Permit' },
  0x12: { name: 'V3 Position Manager Call' },
  0x13: { name: 'V4 Initialize Pool' },
  0x14: { name: 'V4 Position Manager Call' },
  0x21: { name: 'Execute Sub Plan' },
  // Routers before 2.1 mask with 0x3f, the first one with 0x1f, so bytes from 0x40 run other commands there.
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

function decodeUniversalRouterCommand(
  input: string,
  commandByte: number,
  index: number,
): UniversalRouterCommand {
  const command = commandByte & UNIVERSAL_ROUTER_COMMAND_MASK;
  const definition = UNIVERSAL_ROUTER_COMMANDS[command];
  const name =
    definition?.name ?? `Unknown command ${formatCommandByte(command)}`;
  const base = {
    index,
    command: formatCommandByte(command),
    name,
    allowRevert: (commandByte & UNIVERSAL_ROUTER_ALLOW_REVERT) !== 0,
  };

  if (!definition?.decode) {
    return {
      ...base,
      rawInput: input,
      error: definition ? 'Unsupported command input' : 'Unknown command',
    };
  }

  try {
    return { ...base, detail: definition.decode(input as Hex) };
  } catch {
    return {
      ...base,
      rawInput: input,
      error: 'Could not decode command input',
    };
  }
}

function decodeUniversalRouterExecute(
  commandsHex: string,
  inputs: readonly string[],
  deadline: bigint,
): UniversalRouterExecute {
  const commands = Buffer.from(commandsHex.replace(/^0x/, ''), 'hex');
  if (commands.length !== inputs.length) {
    return {
      deadline: deadline.toString(),
      commands: [],
      error: `Command count ${commands.length} does not match input count ${inputs.length}`,
    };
  }

  return {
    deadline: deadline.toString(),
    commands: Array.from(commands).map((command, index) =>
      decodeUniversalRouterCommand(inputs[index], command, index),
    ),
  };
}

function decodeSwapProxy(args: Hex): DecodedCall {
  const [router, token, amount, commands, inputs, deadline] =
    decodeAbiParameters(SWAP_PROXY_ARGS, args);
  return {
    kind: 'swap-proxy-execute',
    router,
    token,
    amount,
    execute: decodeUniversalRouterExecute(commands, inputs, deadline),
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

function toSpecializedDecodedCall(
  entry: SelectorEntry,
  decodedArgs: readonly unknown[],
): DecodedCall | null {
  if (entry.signature === 'execute(bytes,bytes[],uint256)') {
    return {
      kind: 'universal-router-execute',
      ...decodeUniversalRouterExecute(
        decodedArgs[0] as string,
        decodedArgs[1] as readonly string[],
        decodedArgs[2] as bigint,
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

export function decodeCalldata(dataHex: string): DecodedCall | null {
  if (!dataHex || dataHex === '0x' || dataHex.replace('0x', '').length < 8) {
    return null;
  }
  if (!isWholeBytes(dataHex)) return null;

  const selector = dataHex.slice(0, 10).toLowerCase();
  const encodedArgs = `0x${dataHex.slice(10)}` as `0x${string}`;
  // selectors.json holds none of these.
  try {
    if (selector === SWAP_PROXY_EXECUTE) return decodeSwapProxy(encodedArgs);
    const ambire = decodeAmbireCall(selector, encodedArgs);
    if (ambire) return ambire;
  } catch {
    return { kind: 'unknown-call', selector };
  }
  if (selector === MULTI_SEND_SELECTOR) {
    try {
      const [transactions] = decodeAbiParameters(
        [{ type: 'bytes' }],
        encodedArgs,
      );
      return decodeMultiSend(transactions);
    } catch {
      return { kind: 'unknown-call', selector };
    }
  }

  const entries = selectors[selector];
  if (!entries) {
    return { kind: 'unknown-call', selector };
  }

  for (const entry of entries) {
    try {
      const decodedArgs = decodeAbiParameters(entry.args, encodedArgs);
      const specialized = toSpecializedDecodedCall(entry, decodedArgs);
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
    } catch {
      // Try the next overloaded ABI entry for this selector.
    }
  }

  return { kind: 'unknown-call', selector };
}

export type ParsedTx = {
  to?: string;
  value?: string; // in ETH, e.g. "0.01"
  valueWei?: string; // raw value in Wei as decimal string, for simulation
  data?: string; // hex calldata
  fees: ParsedFees;
};

export type ParsedFees =
  | { kind: 'legacy'; gasPrice: string; gasLimit: string } // gasPrice in Gwei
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

export function weiToGwei(wei: bigint): string {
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
