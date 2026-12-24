import {
  decodeAbiParameters,
  type AbiParameter,
  type DecodeAbiParametersReturnType,
  type Hex,
} from 'viem';

const WORD = 32;
const ARRAY = /^(.*)\[(\d*)\]$/;
const INTEGER = /^(u?)int([1-9]\d*)?$/;
const FIXED_BYTES = /^bytes([1-9]\d*)$/;
// viem takes seconds on valid data nested hundreds of levels deep.
const MAX_NESTING = 16;

// Thrown by the walk alone, so no other error reads as a layout.
const REFUSED = new Error('Not laid out the way an encoder writes it');

const unsupported = () => new Error('Unsupported type');

/** Why data is shown as written: its layout, or a value no encoder writes. */
export type Misencoding = 'layout' | 'value';

export type DecodedArgs<P extends readonly AbiParameter[]> =
  | { values: DecodeAbiParametersReturnType<P>; misencoded: false }
  | { values: null; misencoded: Misencoding | false };

/** Whether Solidity's ABI coder v2 takes every word of the static value at byte `at`. */
type Clean = (data: Hex, at: number) => boolean;

type Tuple = {
  kind: 'tuple';
  head: number;
  /** The static parameters, which sit in the head; null when coder v2 takes any word there. */
  clean: Clean | null;
  dynamicParts: { at: number; layout: Dynamic }[];
};
type Dynamic =
  | { kind: 'bytes' }
  | { kind: 'array'; element: Layout; length: number | null }
  | Tuple;
type Static = { kind: 'static'; size: number; clean: Clean | null };
type Layout = Dynamic | Static;

const headSize = (layout: Layout) =>
  layout.kind === 'static' ? layout.size : WORD;

const digitOf = (at: number) => 2 + 2 * at;

function zerosFrom(from: number, count: number): Clean {
  const zeros = '0'.repeat(count);
  return (data, at) => data.startsWith(zeros, digitOf(at) + from);
}

function signExtended(count: number): Clean {
  const zeros = '0'.repeat(count);
  const lower = 'f'.repeat(count);
  const upper = 'F'.repeat(count);
  return (data, at) => {
    const start = digitOf(at);
    // A sign digit below 8 is the only one whose extension is zeros.
    if (data.charCodeAt(start + count) < 56) {
      return data.startsWith(zeros, start);
    }
    // A fill is rarely mixed case, and startsWith checks one case far faster than the loop.
    if (data.startsWith(lower, start) || data.startsWith(upper, start)) {
      return true;
    }
    for (let i = start; i < start + count; i++) {
      const code = data.charCodeAt(i);
      if (code !== 102 && code !== 70) return false;
    }
    return true;
  };
}

const ZEROS_BEFORE_LAST = '0'.repeat(63);

const isBool: Clean = (data, at) => {
  const start = digitOf(at);
  const last = data.charCodeAt(start + 63);
  return (
    (last === 48 || last === 49) && data.startsWith(ZEROS_BEFORE_LAST, start)
  );
};

// As coder v2's validator, which reverts unless cleanup(word) is the word itself.
function wordOf(type: string): Clean | null {
  if (type === 'bool') return isBool;
  if (type === 'address') return zerosFrom(0, 24);
  const integer = INTEGER.exec(type);
  if (integer) {
    const bits = integer[2] ? Number(integer[2]) : 256;
    if (bits % 8 !== 0 || bits > 256) throw unsupported();
    if (bits === 256) return null;
    const fill = (256 - bits) / 4;
    return integer[1] ? zerosFrom(0, fill) : signExtended(fill);
  }
  const fixed = FIXED_BYTES.exec(type);
  if (fixed) {
    const size = Number(fixed[1]);
    if (size > 32) throw unsupported();
    return size === 32 ? null : zerosFrom(2 * size, 64 - 2 * size);
  }
  throw unsupported();
}

const words = new Map<string, Clean | null>();

// A type's rule is built once, not on every decode.
function cachedWordOf(type: string): Clean | null {
  if (!words.has(type)) words.set(type, wordOf(type));
  return words.get(type) ?? null;
}

function together(parts: { at: number; clean: Clean }[]): Clean | null {
  if (parts.length === 0) return null;
  return (data, at) => {
    for (let i = 0; i < parts.length; i++) {
      if (!parts[i].clean(data, at + parts[i].at)) return false;
    }
    return true;
  };
}

// One rule for every element, so a long fixed array costs nothing until its words are walked.
function repeated(clean: Clean, count: number, size: number): Clean {
  return (data, at) => {
    for (let i = 0; i < count; i++) {
      if (!clean(data, at + i * size)) return false;
    }
    return true;
  };
}

// Read once, so the walk's time follows the data however deep the types nest.
function tupleOf(params: readonly AbiParameter[], nesting: number): Tuple {
  let head = 0;
  const dynamicParts: Tuple['dynamicParts'] = [];
  const staticParts: { at: number; clean: Clean }[] = [];
  for (const param of params) {
    const layout = layoutOf(param, nesting);
    if (layout.kind !== 'static') dynamicParts.push({ at: head, layout });
    else if (layout.clean) staticParts.push({ at: head, clean: layout.clean });
    head += headSize(layout);
  }
  return { kind: 'tuple', head, clean: together(staticParts), dynamicParts };
}

function layoutOf(param: AbiParameter, nesting: number): Layout {
  if (param.type === 'bytes' || param.type === 'string') {
    return { kind: 'bytes' };
  }
  const array = ARRAY.exec(param.type);
  const tuple = param.type === 'tuple';
  if ((array || tuple) && nesting === MAX_NESTING) throw unsupported();
  if (array) {
    const length = array[2] === '' ? null : Number(array[2]);
    // Solidity has no zero-size type, and a count of them costs viem work no data pays for.
    if (length === 0) throw unsupported();
    const element = layoutOf(
      { ...param, type: array[1] } as AbiParameter,
      nesting + 1,
    );
    if (length === null || element.kind !== 'static') {
      return { kind: 'array', element, length };
    }
    return {
      kind: 'static',
      size: length * element.size,
      clean: element.clean && repeated(element.clean, length, element.size),
    };
  }
  if (tuple) {
    if (
      !('components' in param) ||
      !Array.isArray(param.components) ||
      param.components.length === 0
    ) {
      throw unsupported();
    }
    const parts = tupleOf(param.components, nesting + 1);
    return parts.dynamicParts.length > 0
      ? parts
      : { kind: 'static', size: parts.head, clean: parts.clean };
  }
  return { kind: 'static', size: WORD, clean: cachedWordOf(param.type) };
}

// A flag, not a throw, so a dirty word met first never hides a layout fault after it.
function checkLayout(layout: Tuple, data: Hex): boolean {
  const size = (data.length - 2) / 2;
  let clean = true;
  // Negated, so NaN is refused too.
  const fits = (end: number) => {
    if (!(end <= size)) throw REFUSED;
  };
  // An offset, length or count is never more than the data, so Number keeps it exact.
  const sizeWord = (at: number): number => {
    fits(at + WORD);
    const value = BigInt(`0x${data.slice(2 + 2 * at, 2 + 2 * (at + WORD))}`);
    if (value > BigInt(size)) throw REFUSED;
    return Number(value);
  };
  // A gap is read as a contract reads it; bytes two values share would be decoded once for each.
  const valueAt = (offsetAt: number, start: number, tail: number): number => {
    const at = start + sizeWord(offsetAt);
    if (at < tail) throw REFUSED;
    return at;
  };

  // Words are checked only once the data is known to hold them.
  const tupleEnd = (tuple: Tuple, start: number): number => {
    let tail = start + tuple.head;
    fits(tail);
    if (clean && tuple.clean) clean = tuple.clean(data, start);
    for (const { at, layout: part } of tuple.dynamicParts) {
      tail = valueEnd(part, valueAt(start + at, start, tail));
    }
    return tail;
  };

  // The head fits before any element is walked, so a count cannot outrun the data.
  const elementsEnd = (
    element: Layout,
    count: number,
    start: number,
  ): number => {
    let tail = start + count * headSize(element);
    fits(tail);
    if (element.kind === 'static') {
      const check = element.clean;
      for (let i = 0; clean && check && i < count; i++) {
        clean = check(data, start + i * element.size);
      }
      return tail;
    }
    for (let i = 0; i < count; i++) {
      tail = valueEnd(element, valueAt(start + i * WORD, start, tail));
    }
    return tail;
  };

  const valueEnd = (value: Dynamic, at: number): number => {
    if (value.kind === 'bytes') {
      const length = sizeWord(at);
      fits(at + WORD + length);
      return at + WORD + Math.ceil(length / WORD) * WORD;
    }
    if (value.kind === 'array') {
      return value.length === null
        ? elementsEnd(value.element, sizeWord(at), at + WORD)
        : elementsEnd(value.element, value.length, at);
    }
    return tupleEnd(value, at);
  };

  tupleEnd(layout, 0);
  return clean;
}

/** A signature with tuples nested deeper than decodeArgs reads, found without parsing it. */
export function nestsTooDeep(signature: string): boolean {
  let depth = 0;
  for (const char of signature) {
    if (char === '(') depth++;
    if (char === ')') depth--;
    // The function's own parentheses are one level more than its tuples.
    if (depth > MAX_NESTING + 1) return true;
  }
  return false;
}

/** Decodes only data laid out as an encoder writes it, every static word one coder v2 takes. */
export function decodeArgs<const P extends readonly AbiParameter[]>(
  params: P,
  data: Hex,
): DecodedArgs<P> {
  let layout: Tuple;
  try {
    layout = tupleOf(params, 0);
  } catch {
    return { values: null, misencoded: false };
  }
  // viem refuses fewer than 32 bytes after no arguments, which a contract ignores.
  if (params.length === 0) {
    return {
      values: [] as unknown as DecodeAbiParametersReturnType<P>,
      misencoded: false,
    };
  }
  let clean: boolean;
  // viem follows every offset on its own, so offsets that share bytes cost far more than the data.
  try {
    clean = checkLayout(layout, data);
  } catch (error) {
    return { values: null, misencoded: error === REFUSED ? 'layout' : false };
  }
  // No encoder writes such a word, and viem would show it whole or cut.
  if (!clean) return { values: null, misencoded: 'value' };
  try {
    return { values: decodeAbiParameters(params, data), misencoded: false };
  } catch {
    // viem 2.55 refuses nothing the checks take; should a later one, the call still shows as written.
    return { values: null, misencoded: 'value' };
  }
}
