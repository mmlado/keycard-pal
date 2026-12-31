import { MISENCODED_CALL_WARNING } from '@/constants/abiLayout';
import { MISCASED_ADDRESS_WARNING } from '@/constants/eip712';
import {
  DESCRIPTOR_CHECK_FAILED_WARNING,
  UNSUPPORTED_DESCRIPTOR_WARNING,
  UNSUPPORTED_FIELD_WARNING,
} from '@/constants/eip7730';
import { TOO_MANY_CALLS_WARNING } from '@/constants/innerCalls';

import {
  callAsWritten,
  describeCall,
  MAX_DESCRIBED_CALLS,
  readCallSlice,
  type CallDescription,
  type CallRequest,
  type MatchedDescriptor,
} from '@/utils/callDescription';
import {
  delegateCallWarnings,
  displayDecodedCall,
  tokenContractRows,
} from '@/utils/decodedCallDisplay';
import { dataText } from '@/utils/displayRows';
import { checksumEthAddress } from '@/utils/ethereumAddress';
import { lookupToken, type TokenMetadata } from '@/utils/tokenMetadata';

import {
  allArraysEmpty,
  arrayIndices,
  bindField,
  firstArraySelector,
  holdsArray,
  type ArraySelector,
} from './arrays';
import {
  describeFieldValue,
  interpolateIntent,
  SENDER_TEXT,
  type Eip7730FieldContext,
  type FieldValue,
  type TokenPlace,
} from './format';
import { descriptorReview } from './source';
import { isFieldShown } from './visibility';
import {
  interpolationParts,
  type Eip7730DisplayFormat,
  type Eip7730Field,
} from './zip';

export const ENCRYPTED_VALUE_LABEL = 'Encrypted value';
export const SIGNER_CAPTION = 'The address signing this';
export const MESSAGE_SECTION = 'Message';
const TOKEN_CONTRACT_LABEL = 'Token contract';

type Row = {
  label: string;
  value: string;
  token?: TokenMetadata;
  caption?: string;
  warnings: string[];
  /** The value is a token contract no source knows; the review offers to add it. */
  addToken?: TokenPlace;
  /** A delegate call's Operation row: describeInnerCalls lifts its warning only for a call it describes. */
  delegateCall?: DelegateCall;
};

type DelegateCall = { target: string; depth: number; data: string };

export type DisplayRow =
  | ({ kind: 'text' } & Row)
  // `ens` is false where the descriptor's sources leave ENS out.
  | ({ kind: 'address'; ens: boolean } & Row);

export type DisplayNode =
  | DisplayRow
  | { kind: 'warning'; text: string }
  | { kind: 'section'; title: string }
  | { kind: 'item'; title?: string; nodes: DisplayNode[] }
  // Rows that read as one entry, such as a Universal Router command and its arguments.
  | { kind: 'group'; rows: DisplayRow[] }
  // Left to describeInnerCalls, since its entry may wait for a saved slice.
  | {
      kind: 'call';
      request: CallRequest;
      /** A row above already names the contract it calls. */
      calleeShown?: boolean;
    }
  | {
      kind: 'token';
      token: TokenMetadata;
      caption?: string;
      warnings: string[];
    }
  | { kind: 'entry'; display: DescriptorDisplay };

export type DescriptorDisplay = {
  /** The sentence when it fills, else the intent. */
  heading: string | undefined;
  interpolated: boolean;
  /** Only the outermost entry says where the descriptors came from. */
  source: boolean;
  review: string;
  nodes: DisplayNode[];
};

export type CallPlace = Pick<CallRequest, 'chainId' | 'contract' | 'depth'>;

type Scope = {
  format: Eip7730DisplayFormat;
  ctx: Eip7730FieldContext;
  each: (path: string) => string[];
  miscasedAt: (path: string) => boolean;
  depth: number;
  shownContract: string | undefined;
};

type Entry = { field: Eip7730Field; selector: ArraySelector };
type Item = { field: Eip7730Field } | { entries: Entry[] };

const textRow = (label: string, value: string): DisplayNode => ({
  kind: 'text',
  label,
  value,
  warnings: [],
});

const addressRow = (label: string, value: string): DisplayNode => ({
  kind: 'address',
  label,
  value,
  ens: true,
  warnings: [],
});

function arrayKey(entry: Entry, position: number): string {
  const iteration = entry.field.group?.iteration;
  if (iteration === 'bundled') return `group-${entry.field.group?.id}`;
  if (iteration === 'sequential') return `field-${position}`;
  return entry.selector.prefix;
}

function itemsOf(fields: Eip7730Field[]): Item[] {
  const items: Item[] = [];
  const arrays = new Map<string, Entry[]>();
  fields.forEach((field, position) => {
    const selector =
      field.value === undefined ? firstArraySelector(field.path) : null;
    if (!selector) {
      items.push({ field });
      return;
    }
    const entry = { field, selector };
    const key = arrayKey(entry, position);
    const known = arrays.get(key);
    if (known) {
      known.push(entry);
      return;
    }
    const entries = [entry];
    arrays.set(key, entries);
    items.push({ entries });
  });
  // An array of inner calls alone already lists its calls.
  return items.flatMap(item =>
    'entries' in item &&
    item.entries.every(e => e.field.format === 'calldata') &&
    !item.entries.some(e => e.field.separator)
      ? item.entries.map(({ field }) => ({ field }))
      : [item],
  );
}

function separatorTitle(entries: Entry[], index: number): string | null {
  const template = entries.find(e => e.field.separator)?.field.separator;
  const parts = template ? interpolationParts(template) : null;
  if (!parts) return null;
  let title = '';
  for (const part of parts) {
    if ('text' in part) title += part.text;
    else if (part.path === 'index') title += String(index);
    else return null;
  }
  return title;
}

const SELECTOR_RE = /^0x[0-9a-f]{8}$/i;

// The spec lets the selector come apart from the arguments.
function withSelector(data: string, selector: string | undefined): string {
  return selector &&
    SELECTOR_RE.test(selector) &&
    !data.toLowerCase().startsWith(selector.toLowerCase())
    ? `${selector}${data.slice(2)}`
    : data;
}

function pick(
  params: Record<string, unknown> | undefined,
  pathKey: string,
  valueKey: string,
  each: (path: string) => string[],
): string[] {
  const path = params?.[pathKey];
  if (typeof path === 'string') return each(path);
  const value = params?.[valueKey];
  return typeof value === 'string' || typeof value === 'number'
    ? [String(value)]
    : [];
}

// viem hashes an EIP-712 uint through BigInt, so "", " 1", true and ["1"] sign as numbers.
function signedAmount(text: string | undefined): string | undefined {
  if (text === 'true' || text === 'false') return text === 'true' ? '1' : '0';
  if (text === undefined) return undefined;
  try {
    return BigInt(
      text.startsWith('[') ? String(JSON.parse(text)) : text,
    ).toString();
  } catch {
    return undefined;
  }
}

function innerCalls(field: Eip7730Field, s: Scope): DisplayNode[] {
  const calls = field.value !== undefined ? [field.value] : s.each(field.path);
  if (calls.length === 0) {
    return allArraysEmpty(field.path, s.ctx) ? [] : [textRow(field.label, '—')];
  }
  const { params } = field;
  const callees = pick(params, 'calleePath', 'callee', s.each);
  const amounts = pick(params, 'amountPath', 'amount', s.each);
  const spenders = pick(params, 'spenderPath', 'spender', s.each);
  const chainIds = pick(params, 'chainIdPath', 'chainId', s.each);
  const selectors = pick(params, 'selectorPath', 'selector', s.each);
  // The spec lets one callee or value stand for every call.
  const at = (list: string[], i: number) =>
    list.length === 1 ? list[0] : list[i];
  return [
    { kind: 'section', title: field.label },
    ...calls.map((data, i): DisplayNode => {
      const chainId = Number(at(chainIds, i) ?? s.ctx.chainId);
      const request = {
        chainId: Number.isSafeInteger(chainId) ? chainId : undefined,
        contract: at(callees, i),
        data: withSelector(data, at(selectors, i)),
        from: at(spenders, i),
        value: signedAmount(at(amounts, i)),
        depth: s.depth + 1,
      };
      return {
        kind: 'item',
        title:
          calls.length > 1 ? `Call ${i + 1} of ${calls.length}` : undefined,
        nodes: [{ kind: 'call', request }],
      };
    }),
  ];
}

function addressNameRow(
  label: string,
  shown: Extract<FieldValue, { kind: 'address' }>,
  warnings: string[],
): DisplayNode {
  const token = shown.token ? { token: shown.token } : {};
  const caption = shown.caption ? { caption: shown.caption } : {};
  if (shown.name && !shown.sender) {
    return {
      kind: 'text',
      label,
      value: shown.name,
      ...token,
      ...caption,
      warnings,
    };
  }
  if (!shown.address) {
    return { kind: 'text', label, value: SENDER_TEXT, warnings };
  }
  return {
    kind: 'address',
    label,
    value: shown.address,
    ens: shown.ens,
    ...token,
    ...(shown.sender ? { caption: SIGNER_CAPTION } : caption),
    ...(shown.addToken && { addToken: shown.addToken }),
    warnings,
  };
}

function fieldRows(field: Eip7730Field, s: Scope): DisplayNode[] {
  if (field.format === 'calldata') return innerCalls(field, s);
  const raw = field.value ?? s.ctx.resolvePath(field.path);
  // A constant comes from the descriptor, not the request.
  const miscased =
    field.value === undefined && s.miscasedAt(field.path)
      ? [MISCASED_ADDRESS_WARNING]
      : [];
  const shown = describeFieldValue(field, raw, s.format, s.ctx);
  if (shown.kind === 'address') {
    return [
      addressNameRow(field.label, shown, [...shown.warnings, ...miscased]),
    ];
  }
  const rows: DisplayNode[] = [
    {
      kind: 'text',
      label: field.label,
      value: shown.text,
      ...(shown.caption && { caption: shown.caption }),
      warnings: [
        ...(shown.warnings ?? []),
        ...miscased,
        ...(field.unsupported ? [UNSUPPORTED_FIELD_WARNING] : []),
      ],
    },
  ];
  if (shown.encryptedValue !== undefined) {
    rows.push(textRow(ENCRYPTED_VALUE_LABEL, shown.encryptedValue));
  }
  const contract = shown.tokenContract;
  if (contract && contract.address !== s.shownContract?.toLowerCase()) {
    const address = checksumEthAddress(contract.address);
    rows.push({
      kind: 'address',
      label: TOKEN_CONTRACT_LABEL,
      value: address,
      ens: true,
      warnings: [],
      ...(!contract.custom && {
        addToken: { chainId: contract.chainId, address },
      }),
    });
  }
  return rows;
}

function shownRows(fields: Eip7730Field[], s: Scope): DisplayNode[] {
  return fields
    .filter(field => isFieldShown(field, s.ctx))
    .flatMap(field => fieldRows(field, s));
}

function arrayNodes(entries: Entry[], s: Scope): DisplayNode[] {
  const fields = entries.map(e => e.field);
  const first = entries[0].selector;
  const indices = arrayIndices(first, s.ctx);
  // A slice of bytes is one value; a path that reaches no array shows its rows empty.
  if (!indices?.length) {
    return holdsArray(first, s.ctx) ? [] : shownRows(fields, s);
  }
  const bound = (n: number) =>
    entries.map(({ field, selector }) => bindField(field, selector, n, s.ctx));
  if (indices.length === 1 && !entries.some(e => e.field.separator)) {
    return fieldNodes(bound(0), s, false);
  }
  return indices.map(
    (index, n): DisplayNode => ({
      kind: 'item',
      title:
        separatorTitle(entries, index) ?? `Item ${n + 1} of ${indices.length}`,
      nodes: fieldNodes(bound(n), s, false),
    }),
  );
}

// Inside an element block a group's label would repeat, so only the outer list shows it.
function fieldNodes(
  fields: Eip7730Field[],
  s: Scope,
  groupLabels: boolean,
): DisplayNode[] {
  const nodes: DisplayNode[] = [];
  let labelled: number | undefined;
  for (const item of itemsOf(fields)) {
    const rows =
      'field' in item
        ? shownRows([item.field], s)
        : arrayNodes(item.entries, s);
    if (rows.length === 0) continue;
    const first = 'field' in item ? item.field : item.entries[0].field;
    const group = groupLabels ? first.group : undefined;
    if (group?.label !== undefined) {
      if (group.id !== labelled) {
        nodes.push({ kind: 'section', title: group.label });
      }
      labelled = group.id;
    }
    nodes.push(...rows);
  }
  return nodes;
}

type EntryParts = Omit<DescriptorDisplay, 'nodes'> & {
  warnings: DisplayNode[];
  rows: DisplayNode[];
};

function describeEntry(
  descriptor: MatchedDescriptor,
  place: CallPlace & { shownContract?: string },
): EntryParts {
  const { format, resolvePath, resolveEach, miscasedAt } = descriptor;
  const ctx = {
    chainId: place.chainId,
    contractAddress: place.contract,
    resolvePath,
    resolveEach,
  };
  const sentence = interpolateIntent(format, ctx);
  return {
    heading: sentence ?? format.intent,
    interpolated: sentence !== null,
    source: place.depth === 0,
    review: descriptorReview(format.reviewedBy),
    warnings: format.unsupported
      ? [{ kind: 'warning', text: UNSUPPORTED_DESCRIPTOR_WARNING }]
      : [],
    rows: fieldNodes(
      format.fields,
      {
        format,
        ctx,
        each: resolveEach,
        miscasedAt,
        depth: place.depth,
        shownContract: place.shownContract,
      },
      true,
    ),
  };
}

export function displayDescriptor(
  descriptor: MatchedDescriptor,
  place: CallPlace & { shownContract?: string },
): DescriptorDisplay {
  const { warnings, rows, ...display } = describeEntry(descriptor, place);
  return { ...display, nodes: [...warnings, ...rows] };
}

/** The Domain section above names the verifying contract, so no row repeats it. */
export function displayMessage(
  descriptor: MatchedDescriptor,
  domain: {
    chainId: number | undefined;
    verifyingContract: string | undefined;
  },
): DescriptorDisplay {
  const { warnings, rows, ...display } = describeEntry(descriptor, {
    chainId: domain.chainId,
    contract: domain.verifyingContract,
    depth: 0,
    shownContract: domain.verifyingContract,
  });
  const message: DisplayNode[] =
    rows.length > 0
      ? [{ kind: 'section', title: MESSAGE_SECTION }, ...rows]
      : [];
  return { ...display, nodes: [...warnings, ...message] };
}

export function displayCallSection(
  description: CallDescription,
  place: CallPlace,
): DisplayNode[] {
  const { descriptor, decoded, view, contractRow } = description;
  if (descriptor) {
    const tokenCall = contractRow === 'token-contract';
    return [
      ...(tokenCall
        ? tokenContractRows(
            lookupToken(place.chainId, place.contract),
            place.contract,
            place.chainId,
          )
        : []),
      {
        kind: 'entry',
        display: displayDescriptor(descriptor, {
          ...place,
          shownContract: tokenCall ? place.contract : undefined,
        }),
      },
    ];
  }
  return view === 'decoded' && decoded
    ? displayDecodedCall(decoded, place.contract, place.chainId, place.depth)
    : [];
}

function displayInnerCall(
  request: CallRequest,
  description: CallDescription,
  calleeShown = false,
): DisplayNode[] {
  const nodes: DisplayNode[] = [];
  if (description.rejected) {
    nodes.push({ kind: 'warning', text: DESCRIPTOR_CHECK_FAILED_WARNING });
  }
  if (description.misencoded) {
    nodes.push({
      kind: 'warning',
      text: MISENCODED_CALL_WARNING[description.misencoded],
    });
  }
  if (description.contractRow === 'contract' && !calleeShown) {
    nodes.push(
      addressRow(
        'Contract',
        request.contract ? checksumEthAddress(request.contract) : '—',
      ),
    );
  }
  if (description.view !== 'raw') {
    return [...nodes, ...displayCallSection(description, request)];
  }
  // A call with no data only moves value, so it has no function to name.
  if (description.selector) {
    nodes.push(textRow('Contract call', description.selector));
  }
  nodes.push(textRow('Data', dataText(request.data)));
  return nodes;
}

type CallNode = Extract<DisplayNode, { kind: 'call' }>;

/** What describeCall answered, by request: a walk that reuses it describes no call again. */
export type CallDescriptions = Map<
  string,
  CallDescription | Promise<CallDescription>
>;

function describeOnce(
  request: CallRequest,
  descriptions: CallDescriptions,
): CallDescription | Promise<CallDescription> {
  const { chainId, contract, data, from, value, depth } = request;
  const key = JSON.stringify([chainId, contract, data, from, value, depth]);
  const known = descriptions.get(key);
  if (known) return known;
  const asked = describeCall(request);
  const description =
    asked instanceof Promise
      ? asked.then(answer => {
          descriptions.set(key, answer);
          return answer;
        })
      : asked;
  descriptions.set(key, description);
  return description;
}

const asWritten = ({ request, calleeShown }: CallNode): DisplayNode[] =>
  displayInnerCall(request, callAsWritten(request), calleeShown);

// A call put between an Operation row and its own must not lift the row's warning.
const isCallOf = (call: DelegateCall, request: CallRequest) =>
  call.target === request.contract &&
  call.depth === request.depth &&
  call.data === request.data;

// One count in document order across every level, so a request always describes the same calls.
export function describeInnerCalls(
  nodes: DisplayNode[],
  descriptions: CallDescriptions = new Map(),
): DisplayNode[] | Promise<DisplayNode[]> {
  return describeFrom(nodes, descriptions, new Map());
}

type ShownCall = { nodes: DisplayNode[]; operationWarnings?: string[] };

// `shown` outlives a pass, so each call's rows are built, and its batch decoded, once.
function describeFrom(
  nodes: DisplayNode[],
  descriptions: CallDescriptions,
  shown: Map<CallNode, ShownCall>,
): DisplayNode[] | Promise<DisplayNode[]> {
  let left = MAX_DESCRIBED_CALLS;
  let leftOut = false;
  const waiting: Promise<unknown>[] = [];
  let operation: { row: DisplayRow; call: DelegateCall } | undefined;
  const walk = (list: DisplayNode[]): DisplayNode[] =>
    list.flatMap((node): DisplayNode[] => {
      switch (node.kind) {
        case 'text':
        case 'address': {
          if (!node.delegateCall) return [node];
          const { delegateCall, ...row } = node;
          operation = { row, call: delegateCall };
          return [row];
        }
        case 'item':
          return [{ ...node, nodes: walk(node.nodes) }];
        case 'entry':
          return [
            {
              ...node,
              display: { ...node.display, nodes: walk(node.display.nodes) },
            },
          ];
        case 'call': {
          const before = operation;
          operation = undefined;
          // A waiting call's own calls come first, so no later call can be counted yet.
          if (waiting.length > 0) {
            // A call beyond what is left is shown as written, whatever the waiting call holds.
            if (left > 0) {
              left -= 1;
              const read = readCallSlice(node.request);
              if (read) waiting.push(read);
            }
            return [];
          }
          if (left === 0) {
            leftOut = true;
            return asWritten(node);
          }
          left -= 1;
          let described = shown.get(node);
          if (!described) {
            const description = describeOnce(node.request, descriptions);
            if (description instanceof Promise) {
              waiting.push(description);
              return [];
            }
            described = {
              nodes: displayInnerCall(
                node.request,
                description,
                node.calleeShown,
              ),
            };
            shown.set(node, described);
          }
          if (before && isCallOf(before.call, node.request)) {
            const { target, depth, data } = before.call;
            described.operationWarnings ??= delegateCallWarnings(
              target,
              depth,
              data,
            );
            before.row.warnings = described.operationWarnings;
          }
          return walk(described.nodes);
        }
        default:
          return [node];
      }
    });
  const result = walk(nodes);
  if (waiting.length > 0) {
    return Promise.all(waiting).then(() =>
      describeFrom(nodes, descriptions, shown),
    );
  }
  return leftOut
    ? [{ kind: 'warning', text: TOO_MANY_CALLS_WARNING }, ...result]
    : result;
}
