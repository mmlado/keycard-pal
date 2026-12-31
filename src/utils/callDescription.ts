import type { Misencoding } from '@/utils/abiLayout';
import { lookupCalldata, type FormatLookup } from '@/utils/eip7730/lookup';
import { withMapValues } from '@/utils/eip7730/maps';
import {
  buildArgsEachResolver,
  buildArgsPathResolver,
  decodeArgsBySignature,
} from '@/utils/eip7730/paths';
import { usesUnsupported } from '@/utils/eip7730/schema';
import { fitsRequest } from '@/utils/eip7730/visibility';
import type { Eip7730DisplayFormat } from '@/utils/eip7730/zip';
import { isWholeBytes } from '@/utils/hex';
import { decodeCalldata, type DecodedCall } from '@/utils/txParser';

// Deeper than this a crafted registry or calldata could nest without end.
export const MAX_CALL_DEPTH = 3;

// A request laid out the way an encoder writes it can still hold thousands of calls.
export const MAX_DESCRIBED_CALLS = 512;

export type CallRequest = {
  chainId: number | undefined;
  /** The transaction's `to`, or an inner call's callee. */
  contract: string | undefined;
  data: string;
  /** What `@.from` and `@.value` read. */
  from?: string;
  value?: string;
  /** 0 for the transaction itself. */
  depth: number;
};

/** A registry entry that matched a call or a message, with the values it reads. */
export type MatchedDescriptor = {
  format: Eip7730DisplayFormat;
  resolvePath: (path: string) => string | null;
  resolveEach: (path: string) => string[];
  miscasedAt: (path: string) => boolean;
};

export type CallDescription = {
  /** The entry's fields, the app's own section, or the selector and data as written. */
  view: 'descriptor' | 'decoded' | 'raw';
  descriptor: MatchedDescriptor | null;
  /** An entry names the call but the request fails its rules; the review warns over its own view. */
  rejected: boolean;
  /** Why the call is shown as written, when the decoder whose view the review would show refuses it. */
  misencoded: Misencoding | false;
  /** The app's own decoding, through selectors.json. */
  decoded: DecodedCall | null;
  /** When the data is whole bytes that begin with a selector. */
  selector: string | null;
  /** A token call's own section names its contract "Token contract". */
  contractRow: 'to' | 'contract' | 'token-contract';
};

type Match = Pick<CallDescription, 'descriptor' | 'rejected' | 'misencoded'>;

const NO_MATCH: Match = {
  descriptor: null,
  rejected: false,
  misencoded: false,
};

// Every kind is listed, so a new decoder cannot leave out whether its section outranks a partly shown entry.
const OWN_SECTION: Record<DecodedCall['kind'], 'review' | 'erc20' | null> = {
  'erc20-transfer': 'erc20',
  'erc20-transferFrom': 'erc20',
  'erc20-approve': 'erc20',
  'universal-router-execute': 'review',
  'swap-proxy-execute': 'review',
  'multi-send': 'review',
  'safe-exec-transaction': 'review',
  'socket-gateway': 'review',
  'contract-call': null,
  'unknown-call': null,
  'misencoded-call': null,
};

function matchEntry(
  request: CallRequest,
  format: Eip7730DisplayFormat | null,
): Match {
  if (!format?.signature) return NO_MATCH;
  const { args, misencoded } = decodeArgsBySignature(
    format.signature,
    request.data,
  );
  // An entry whose signature does not fit the bytes is not describing this call.
  if (!args) return { ...NO_MATCH, misencoded };
  const container = {
    from: request.from,
    to: request.contract,
    value: request.value,
    chainId: request.chainId,
  };
  const resolvePath = buildArgsPathResolver(args, container);
  const resolveEach = buildArgsEachResolver(args, container);
  // Decoded calldata already reads in the canonical key form.
  const resolved = withMapValues(format, resolveEach);
  if (!resolved) return { ...NO_MATCH, rejected: true };
  const descriptor = {
    format: resolved,
    resolvePath,
    resolveEach,
    // Calldata holds an address as 20 bytes, with no case to get wrong.
    miscasedAt: () => false,
  };
  return fitsRequest(resolved, descriptor)
    ? { ...NO_MATCH, descriptor }
    : { ...NO_MATCH, rejected: true };
}

// ERC-721's transferFrom and approve share ERC-20's selectors; only an entry tells them apart.
const writesTokenAmount = (format: Eip7730DisplayFormat) =>
  format.fields.some(
    field =>
      field.format === 'tokenAmount' || field.writtenFormat === 'tokenAmount',
  );

function isTokenCall(
  decoded: DecodedCall | null,
  descriptor: MatchedDescriptor | null,
): boolean {
  if (!decoded || OWN_SECTION[decoded.kind] !== 'erc20') return false;
  return !descriptor || writesTokenAmount(descriptor.format);
}

// The app's own section reads the whole call; an entry shown in part does not.
function yieldsToOwnSection(
  format: Eip7730DisplayFormat | null,
  decoded: DecodedCall | null,
): boolean {
  if (!format || !decoded || !usesUnsupported(format)) return false;
  const own = OWN_SECTION[decoded.kind];
  return own === 'review' || (own === 'erc20' && writesTokenAmount(format));
}

function describe(
  request: CallRequest,
  format: Eip7730DisplayFormat | null,
  decoded: DecodedCall | null,
  selector: string | null,
): CallDescription {
  const match = matchEntry(
    request,
    yieldsToOwnSection(format, decoded) ? null : format,
  );
  // The entry's refusal stands, so the app's own decoding never shows what the entry refused.
  const misencoded =
    match.misencoded ||
    (!match.descriptor && decoded?.kind === 'misencoded-call'
      ? decoded.misencoded
      : false);
  const view = match.descriptor
    ? 'descriptor'
    : misencoded || !decoded || decoded.kind === 'unknown-call'
    ? 'raw'
    : 'decoded';
  const contractRow =
    view !== 'raw' && isTokenCall(decoded, match.descriptor)
      ? 'token-contract'
      : request.depth === 0
      ? 'to'
      : 'contract';
  return { view, ...match, misencoded, decoded, selector, contractRow };
}

// Data that is not whole bytes decodes shifted, so it is only ever shown as written.
const selectorOf = (data: string): string | null =>
  isWholeBytes(data) && /^0x[0-9a-f]{8}/i.test(data) ? data.slice(0, 10) : null;

const readableSelector = (selector: string | null, depth: number) =>
  depth <= MAX_CALL_DEPTH ? selector : null;

// Shared with readCallSlice, so a slice read ahead is the one describeCall waits for.
function lookupEntry(
  request: CallRequest,
  selector: string | null,
): FormatLookup {
  const { chainId, contract, depth } = request;
  const readable = readableSelector(selector, depth);
  return readable !== null && chainId !== undefined && contract
    ? lookupCalldata(chainId, contract, readable)
    : null;
}

/** A call past MAX_DESCRIBED_CALLS: nothing is looked up or decoded. */
export function callAsWritten(request: CallRequest): CallDescription {
  return describe(request, null, null, selectorOf(request.data));
}

/** Starts reading the saved slice describeCall would wait for; null when it would not wait. */
export function readCallSlice(
  request: CallRequest,
): Promise<Eip7730DisplayFormat | null> | null {
  const found = lookupEntry(request, selectorOf(request.data));
  return found instanceof Promise ? found : null;
}

/** Waits only while the entry's saved slice is read. */
export function describeCall(
  request: CallRequest,
): CallDescription | Promise<CallDescription> {
  const { chainId, contract, data, value, depth } = request;
  const selector = selectorOf(data);
  const decoded =
    readableSelector(selector, depth) !== null
      ? decodeCalldata(data, { chainId, contract, value })
      : null;
  const found = lookupEntry(request, selector);
  return found instanceof Promise
    ? found.then(format => describe(request, format, decoded, selector))
    : describe(request, found, decoded, selector);
}
