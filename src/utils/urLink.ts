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

  try {
    const decoder = new URDecoder();
    if (!decoder.receivePart(url) || decoder.isError()) {
      return INVALID_UR;
    }
    if (decoder.isComplete()) {
      const ur = decoder.resultUR();
      return { kind: 'request', result: handleUR(ur.type, ur.cbor) };
    }
    return decoder.expectedPartCount() > 1
      ? { kind: 'multi-part' }
      : INVALID_UR;
  } catch {
    return INVALID_UR;
  }
}
