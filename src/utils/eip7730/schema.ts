// scripts/generate-eip7730.js loads this file under plain Node: no `@/` imports, no React Native.
import type { Eip7730DisplayFormat, Eip7730FieldFormat } from './zip';

type Json = Record<string, unknown>;

const FORMAT_PARAMS: Record<Eip7730FieldFormat, string[]> = {
  raw: [],
  amount: ['threshold', 'message'],
  tokenAmount: [
    'token',
    'tokenPath',
    'nativeCurrencyAddress',
    'threshold',
    'message',
    'chainId',
    'chainIdPath',
  ],
  date: ['encoding'],
  duration: [],
  unit: ['base', 'decimals', 'prefix'],
  enum: ['$ref'],
  nftName: ['collection', 'collectionPath'],
  chainId: [],
  tokenTicker: ['chainId', 'chainIdPath'],
  addressName: ['types', 'sources', 'senderAddress'],
  interoperableAddressName: ['types', 'sources', 'senderAddress'],
  calldata: [
    'callee',
    'calleePath',
    'selector',
    'selectorPath',
    'amount',
    'amountPath',
    'spender',
    'spenderPath',
    'chainId',
    'chainIdPath',
  ],
};

/** What ERC-7730 2.1.0 defines at each place the index builder reads. */
export const SCHEMA_2_1_0 = {
  root: ['$comment', '$schema', 'context', 'display', 'includes', 'metadata'],
  context: ['$id', 'contract', 'eip712'],
  contract: ['abi', 'deployments', 'factory'],
  eip712: ['deployments', 'domain', 'domainSeparator', 'schemas'],
  metadata: [
    'constants',
    'contractName',
    'enums',
    'info',
    'maps',
    'owner',
    'token',
  ],
  display: ['definitions', 'formats'],
  entry: ['$id', 'fields', 'intent', 'interpolatedIntent'],
  group: ['$id', 'fields', 'iteration', 'label', 'path'],
  iteration: ['sequential', 'bundled'],
  field: [
    '$id',
    '$ref',
    'encryption',
    'format',
    'label',
    'params',
    'path',
    'separator',
    'value',
    'visible',
  ],
  visible: ['always', 'never', 'optional'],
  visibleRule: ['ifNotIn', 'mustMatch'],
  encryption: ['fallbackLabel', 'plaintextType', 'scheme'],
  mapReference: ['keyPath', 'map'],
  params: FORMAT_PARAMS,
  dateEncoding: ['blockheight', 'timestamp'],
  addressTypes: ['wallet', 'eoa', 'contract', 'token', 'collection'],
};

const FORMATS = Object.keys(FORMAT_PARAMS);

// A reference names a place by its first two keys.
const PLACES: Partial<Record<string, string[]>> = {
  context: SCHEMA_2_1_0.context,
  display: SCHEMA_2_1_0.display,
  metadata: SCHEMA_2_1_0.metadata,
};

const isObject = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isFormat = (value: unknown): value is Eip7730FieldFormat =>
  typeof value === 'string' && FORMATS.includes(value);

const isOneOf = (value: unknown, known: string[]) =>
  typeof value === 'string' && known.includes(value);

// The spec's naming convention gives a key starting with `$` no meaning, `$ref` aside.
const isChecked = (key: string) => !key.startsWith('$') || key === '$ref';

const hasUnknownKey = (raw: Json, known: string[]) =>
  Object.keys(raw).some(key => isChecked(key) && !known.includes(key));

function isUnknownReference(text: string): boolean {
  if (!text.startsWith('$.')) return false;
  const [top, next] = text.slice(2).split('.');
  if (!SCHEMA_2_1_0.root.includes(top)) return true;
  const known = PLACES[top];
  return known !== undefined && next !== undefined && !known.includes(next);
}

function textsIn(value: unknown, depth = 0): string[] {
  if (typeof value === 'string') return [value];
  if (depth >= 3 || typeof value !== 'object' || value === null) return [];
  return Object.values(value).flatMap(item => textsIn(item, depth + 1));
}

const hasUnknownReference = (value: unknown) =>
  textsIn(value).some(isUnknownReference);

export function hasUnknownDescriptorKey(raw: Json): boolean {
  const { context, display } = raw;
  return (
    hasUnknownKey(raw, SCHEMA_2_1_0.root) ||
    (isObject(display) && hasUnknownKey(display, SCHEMA_2_1_0.display)) ||
    (isObject(context) &&
      (hasUnknownKey(context, SCHEMA_2_1_0.context) ||
        (isObject(context.contract) &&
          hasUnknownKey(context.contract, SCHEMA_2_1_0.contract)) ||
        (isObject(context.eip712) &&
          hasUnknownKey(context.eip712, SCHEMA_2_1_0.eip712))))
  );
}

export function hasUnknownEntryKey(raw: Json): boolean {
  return hasUnknownKey(raw, SCHEMA_2_1_0.entry);
}

export function hasUnknownGroupElement(raw: Json): boolean {
  return (
    hasUnknownKey(raw, SCHEMA_2_1_0.group) ||
    (raw.iteration !== undefined &&
      !isOneOf(raw.iteration, SCHEMA_2_1_0.iteration)) ||
    hasUnknownReference(raw.path)
  );
}

function hasUnknownVisibility(visible: unknown): boolean {
  if (visible === undefined) return false;
  if (isObject(visible))
    return hasUnknownKey(visible, SCHEMA_2_1_0.visibleRule);
  return !isOneOf(visible, SCHEMA_2_1_0.visible);
}

function hasUnknownParam(
  format: Eip7730FieldFormat,
  params: Json,
  resolveConstant: (value: unknown) => unknown,
): boolean {
  const known = SCHEMA_2_1_0.params[format];
  return Object.entries(params).some(([key, raw]) => {
    if (!isChecked(key)) return false;
    if (!known.includes(key)) return true;
    if (isObject(raw)) return hasUnknownKey(raw, SCHEMA_2_1_0.mapReference);
    const value = resolveConstant(raw);
    if (key === 'encoding') return !isOneOf(value, SCHEMA_2_1_0.dateEncoding);
    if (key === 'types') {
      return [value]
        .flat()
        .some(type => !isOneOf(type, SCHEMA_2_1_0.addressTypes));
    }
    return false;
  });
}

/** A `$.` reference in the field to a place 2.1.0 does not define. */
export function hasUnknownFieldReference(field: Json): boolean {
  const { path, value, $ref, params, visible } = field;
  return hasUnknownReference([path, value, $ref, params, visible]);
}

export function hasUnknownFieldElement(
  field: Json,
  resolveConstant: (value: unknown) => unknown,
): boolean {
  const { format, params, encryption } = field;
  return (
    hasUnknownKey(field, SCHEMA_2_1_0.field) ||
    (format !== undefined && !isFormat(format)) ||
    hasUnknownVisibility(field.visible) ||
    (isObject(encryption) &&
      hasUnknownKey(encryption, SCHEMA_2_1_0.encryption)) ||
    (isFormat(format) &&
      isObject(params) &&
      hasUnknownParam(format, params, resolveConstant))
  );
}

/** The entry, or one of its fields, needs an element 2.1.0 does not define. */
export function usesUnsupported(format: Eip7730DisplayFormat): boolean {
  return (
    format.unsupported === true ||
    format.fields.some(field => field.unsupported === true)
  );
}
