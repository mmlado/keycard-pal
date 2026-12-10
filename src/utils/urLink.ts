import { URDecoder } from '@ngraveio/bc-ur';

import type { ScanResult } from '@/types';

import { handleUR, INVALID_UR_MESSAGE } from './ur';

export type UrLink =
  | { kind: 'request'; result: ScanResult }
  | { kind: 'multi-part' };

const INVALID_UR: UrLink = {
  kind: 'request',
  result: { kind: 'error', message: INVALID_UR_MESSAGE },
};

/** A `ur:` link read as the scanner reads that one code; null for any other URL. */
export function readUrLink(url: string): UrLink | null {
  if (!/^ur:/i.test(url)) {
    return null;
  }

  // A part of several is never decoded: bc-ur allocates per part of the sequence it names.
  const [, sequence, ...rest] = url.split('/');
  if (rest.length === 1 && sequence !== '1-1') {
    return /^[1-9]\d*-[1-9]\d*$/.test(sequence)
      ? { kind: 'multi-part' }
      : INVALID_UR;
  }

  try {
    const decoder = new URDecoder();
    if (
      !decoder.receivePart(url) ||
      decoder.isError() ||
      !decoder.isComplete()
    ) {
      return INVALID_UR;
    }
    const ur = decoder.resultUR();
    return { kind: 'request', result: handleUR(ur.type, ur.cbor) };
  } catch {
    return INVALID_UR;
  }
}
