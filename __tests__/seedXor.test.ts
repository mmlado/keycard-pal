import { deriveMnemonicFingerprint } from '../src/hooks/keycard/useVerifyMnemonic';
import { formatFingerprint } from '../src/utils/keycardName';
import { addSeedXorPart, combineSeedXorParts } from '../src/utils/seedXor';

import { SEED_XOR_VECTORS } from './seedXorVectors.testUtils';

const split = (phrase: string) => phrase.split(' ');
const addAll = (parts: string[]) =>
  parts.reduce<string[][]>((all, part) => addSeedXorPart(all, split(part)), []);

const ZERO_12 = `${'abandon '.repeat(11)}about`;

describe('combineSeedXorParts', () => {
  it.each([12, 18, 24] as const)('combines %i-word parts', count => {
    const { parts, phrase, fingerprint } = SEED_XOR_VECTORS[count];
    const combined = combineSeedXorParts(parts.map(split));
    expect(combined.join(' ')).toBe(phrase);
    expect(formatFingerprint(deriveMnemonicFingerprint(combined))).toBe(
      fingerprint,
    );
  });

  it('gives the same phrase in any order', () => {
    const { parts, phrase } = SEED_XOR_VECTORS[24];
    const reversed = [...parts].reverse().map(split);
    expect(combineSeedXorParts(reversed).join(' ')).toBe(phrase);
  });

  it('gives back a part when the other parts and the phrase are combined', () => {
    const { parts, phrase } = SEED_XOR_VECTORS[18];
    const others = [phrase, ...parts.slice(1)].map(split);
    expect(combineSeedXorParts(others).join(' ')).toBe(parts[0]);
  });

  it('gives a valid but different phrase when a part is missing', () => {
    const { parts, phrase } = SEED_XOR_VECTORS[12];
    const partial = combineSeedXorParts(parts.slice(0, 2).map(split));
    expect(partial).toHaveLength(12);
    expect(partial.join(' ')).not.toBe(phrase);
  });

  it('needs two parts', () => {
    expect(() => combineSeedXorParts([split(ZERO_12)])).toThrow(
      'Seed XOR needs at least 2 parts.',
    );
  });
});

describe('addSeedXorPart', () => {
  it('adds each part after the ones before it', () => {
    const { parts } = SEED_XOR_VECTORS[12];
    expect(addAll(parts)).toEqual(parts.map(split));
  });

  it('takes capitals, which phone keyboards write', () => {
    const { parts } = SEED_XOR_VECTORS[12];
    expect(addSeedXorPart([], split(parts[0].toUpperCase()))).toEqual([
      split(parts[0]),
    ]);
  });

  it.each([
    ['a wrong checksum', 'abandon '.repeat(12).trim()],
    ['a word outside the list', `${'abandon '.repeat(11)}keycard`],
    // 15 words is valid BIP39, but no Seed XOR length.
    ['an unsupported length', `${'abandon '.repeat(14)}address`],
  ])('refuses a part with %s', (_reason, part) => {
    expect(() => addSeedXorPart([], split(part))).toThrow(
      'This part is not a valid phrase. Check its words.',
    );
  });

  it('refuses a part of another length', () => {
    const first = addAll([SEED_XOR_VECTORS[12].parts[0]]);
    expect(() =>
      addSeedXorPart(first, split(SEED_XOR_VECTORS[24].parts[0])),
    ).toThrow('Every part needs the same number of words.');
  });

  it('refuses a part entered twice', () => {
    const { parts } = SEED_XOR_VECTORS[12];
    const entered = addAll(parts.slice(0, 2));
    expect(() => addSeedXorPart(entered, split(parts[0]))).toThrow(
      'You already entered this part.',
    );
  });

  it('refuses the same part in another Unicode form', () => {
    const { parts } = SEED_XOR_VECTORS[12];
    const fullwidth = parts[0].replace(/[a-z]/g, letter =>
      String.fromCharCode(letter.charCodeAt(0) + 0xfee0),
    );
    expect(() =>
      addSeedXorPart(addAll(parts.slice(0, 2)), split(fullwidth)),
    ).toThrow('You already entered this part.');
  });

  it('refuses a part that cancels the others out', () => {
    const { parts, phrase } = SEED_XOR_VECTORS[12];
    expect(() => addSeedXorPart(addAll(parts), split(phrase))).toThrow(
      'These parts cancel each other out. One of them is wrong.',
    );
  });
});
