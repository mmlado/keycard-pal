/* eslint-disable no-bitwise */
import {
  entropyToMnemonic,
  mnemonicToEntropy,
  validateMnemonic,
} from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';

export const SEED_XOR_WORD_COUNTS = [12, 18, 24];
export const SEED_XOR_MIN_PARTS = 2;

/** Any two or more parts give a valid phrase, so it never tells that one is missing. */
export function combineSeedXorParts(parts: string[][]): string[] {
  if (parts.length < SEED_XOR_MIN_PARTS) {
    throw new Error(`Seed XOR needs at least ${SEED_XOR_MIN_PARTS} parts.`);
  }

  const combined = mnemonicToEntropy(parts[0].join(' '), wordlist);
  try {
    for (const part of parts.slice(1)) {
      const entropy = mnemonicToEntropy(part.join(' '), wordlist);
      try {
        if (entropy.length !== combined.length) {
          throw new Error('Every part needs the same number of words.');
        }
        entropy.forEach((byte, i) => {
          combined[i] ^= byte;
        });
      } finally {
        entropy.fill(0);
      }
    }
    if (combined.every(byte => byte === 0)) {
      throw new Error(
        'These parts cancel each other out. One of them is wrong.',
      );
    }
    return entropyToMnemonic(combined, wordlist).split(' ');
  } finally {
    combined.fill(0);
  }
}

/** The parts with one more, or an error that says why it does not belong. */
export function addSeedXorPart(parts: string[][], words: string[]): string[][] {
  const part = words.map(word => word.normalize('NFKD').toLowerCase());
  const phrase = part.join(' ');
  if (
    !SEED_XOR_WORD_COUNTS.includes(part.length) ||
    !validateMnemonic(phrase, wordlist)
  ) {
    throw new Error('This part is not a valid phrase. Check its words.');
  }
  // Two equal parts cancel out, so a repeat is a mistake, never a share.
  if (parts.some(other => other.join(' ') === phrase)) {
    throw new Error('You already entered this part.');
  }

  const next = [...parts, part];
  if (next.length >= SEED_XOR_MIN_PARTS) {
    combineSeedXorParts(next);
  }
  return next;
}
