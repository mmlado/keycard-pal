import { URDecoder } from '@ngraveio/bc-ur';

import type { ScanResult } from '@/types';

import { handleUR } from './ur';

export type UrLink =
  | { kind: 'request'; result: ScanResult }
  | { kind: 'multi-part' };

const INVALID_UR: UrLink = {
  kind: 'request',
  result: { kind: 'error', message: 'The code is not a valid UR.' },
};

/** A `ur:` link read as the scanner reads that one code; null for any other URL. */
export function readUrLink(url: string): UrLink | null {
  if (!/^ur:/i.test(url)) {
    return null;
  }

  try {
    const decoder = new URDecoder();
    if (!decoder.receivePart(url) || decoder.isError()) {
      return INVALID_UR;
    }
    if (!decoder.isComplete()) {
      return { kind: 'multi-part' };
    }
    const ur = decoder.resultUR();
    return { kind: 'request', result: handleUR(ur.type, ur.cbor) };
  } catch {
    return INVALID_UR;
  }
}
