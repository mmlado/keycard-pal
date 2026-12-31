import type { Eip7730FieldContext } from './format';
import { sliceRange } from './paths';
import { normalizeFieldPath, type Eip7730Field } from './zip';

export type ArraySelector = {
  prefix: string;
  base: string;
  slice?: [string | undefined, string | undefined];
};

export function firstArraySelector(path: string): ArraySelector | null {
  const p = normalizeFieldPath(path);
  const m = /\[(\*?|(-?\d+)?:(-?\d+)?)\]/.exec(p);
  if (!m) return null;
  return {
    prefix: p.slice(0, m.index + m[0].length),
    base: p.slice(0, m.index),
    ...(m[1].includes(':') && { slice: [m[2], m[3]] }),
  };
}

/** Null when the selector takes no array, as a slice of bytes does. */
export function arrayIndices(
  selector: ArraySelector,
  ctx: Pick<Eip7730FieldContext, 'resolveEach'>,
): number[] | null {
  if (!ctx.resolveEach) return null;
  const length = ctx.resolveEach(`${selector.base}[]`).length;
  if (!selector.slice) return Array.from({ length }, (_, i) => i);
  if (length === 0) return null;
  const [start, end] = sliceRange(length, ...selector.slice);
  return Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i);
}

/** The path reaches an array where the selector takes its elements, though it may hold none. */
export function holdsArray(
  selector: ArraySelector,
  ctx: Pick<Eip7730FieldContext, 'resolveEach'>,
): boolean {
  const each = ctx.resolveEach;
  if (!each) return false;
  if (each(`${selector.base}[]`).length > 0) return true;
  // An empty array reads as "[]", and so does a string, which has bytes to slice.
  const read = each(selector.base);
  return (
    read.length === 1 &&
    read[0] === '[]' &&
    each(`${selector.base}[:]`).length === 0
  );
}

function bindPath(path: string, selector: ArraySelector, index: number) {
  const p = normalizeFieldPath(path);
  return p.startsWith(selector.prefix)
    ? `${selector.base}[${index}]${p.slice(selector.prefix.length)}`
    : path;
}

/** The path reaches every array it selects from, and the selection takes no element at the last. */
export function allArraysEmpty(
  path: string,
  ctx: Pick<Eip7730FieldContext, 'resolveEach'>,
): boolean {
  const selector = firstArraySelector(path);
  if (!selector) return false;
  const indices = arrayIndices(selector, ctx);
  if (!indices?.length) return holdsArray(selector, ctx);
  return indices.every(n => allArraysEmpty(bindPath(path, selector, n), ctx));
}

// Every array a param reads pairs with the element by position in its own selection.
function bindParam(
  path: string,
  selector: ArraySelector,
  own: number,
  at: (s: ArraySelector) => number | undefined,
) {
  const bound = bindPath(path, selector, own);
  if (bound !== path) return bound;
  const other = firstArraySelector(path);
  const index = other ? at(other) : undefined;
  return other && index !== undefined ? bindPath(path, other, index) : path;
}

/** `n` is the element's position in the field's own selection, not its index. */
export function bindField(
  field: Eip7730Field,
  selector: ArraySelector,
  n: number,
  ctx: Pick<Eip7730FieldContext, 'resolveEach'> = {},
): Eip7730Field {
  // Without a resolver only a whole array can be paired; a slice stays unbound.
  const at = (s: ArraySelector) =>
    arrayIndices(s, ctx)?.[n] ?? (s.slice ? undefined : n);
  const own = at(selector) ?? n;
  const params = field.params
    ? Object.fromEntries(
        Object.entries(field.params).map(([key, value]) => [
          key,
          key.endsWith('Path') && typeof value === 'string'
            ? bindParam(value, selector, own, at)
            : value,
        ]),
      )
    : undefined;
  return {
    ...field,
    path: bindPath(field.path, selector, own),
    ...(params && { params }),
  };
}
