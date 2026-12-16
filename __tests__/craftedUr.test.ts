import { URDecoder } from '@ngraveio/bc-ur';
import bytewords from '@ngraveio/bc-ur/dist/bytewords';
import { FountainEncoderPart } from '@ngraveio/bc-ur/dist/fountainEncoder';

import { INBOUND_UR_TYPES, handleUR } from '../src/utils/ur';
import { readUrLink } from '../src/utils/urLink';

// The npm releases take seconds for most of these codes, or run out of memory.
const LIMIT_MS = 1000;

// The clock stands still in this suite.
beforeAll(() => jest.useRealTimers());

const INVALID = {
  kind: 'request',
  result: { kind: 'error', message: 'The code is not a valid UR.' },
};

const CONTAINERS: [string, string][] = [
  ['an array of 2^32 items', '9affffffff'],
  ['an array of 2^33 items', '9b00000001ffffffff'],
  ['a map of 2^64 items', 'bbffffffffffffffff'],
  ['an array of 2^32 items in a map', 'a1019affffffff'],
  ['an array of 2^32 items behind a tag', 'd901919affffffff'],
  ['a byte string of 4 GB', '5affffffff00'],
  ['a text of 4 GB in a map', 'a1017affffffff00'],
];

function bodyOf(cborHex: string): string {
  return bytewords.encode(cborHex, bytewords.STYLES.MINIMAL);
}

function partOf(seqNum: number, seqLength: number): string {
  const part = new FountainEncoderPart(
    seqNum,
    seqLength,
    100,
    7,
    Buffer.alloc(20, 1),
  );
  return `ur:eth-sign-request/${seqNum}-${seqLength}/${bodyOf(
    part.cbor().toString('hex'),
  )}`;
}

function within<T>(read: () => T): T {
  const start = Date.now();
  const answer = read();
  expect(Date.now() - start).toBeLessThan(LIMIT_MS);
  return answer;
}

describe('a code that declares more than it holds', () => {
  describe.each(INBOUND_UR_TYPES)('as a whole %s', type => {
    it.each(CONTAINERS)('is refused at once with %s', (_, cbor) => {
      expect(
        within(() => handleUR(type, Buffer.from(cbor, 'hex'))),
      ).toMatchObject({ kind: 'error' });
      expect(
        within(() => readUrLink(`ur:${type}/${bodyOf(cbor)}`)),
      ).toMatchObject({ kind: 'request', result: { kind: 'error' } });
    });
  });

  it.each(CONTAINERS)('is refused at once as a part with %s', (_, cbor) => {
    const part = `ur:eth-sign-request/1-2/${bodyOf(cbor)}`;
    within(() => {
      expect(() => new URDecoder().receivePart(part)).toThrow();
    });
    expect(within(() => readUrLink(part))).toEqual(INVALID);
  });

  it('is refused at once as a part with an array in place of a number', () => {
    const part = `ur:eth-sign-request/1-2/${bodyOf('859affffffff0a0a0a4101')}`;
    within(() => {
      expect(() => new URDecoder().receivePart(part)).toThrow();
    });
  });

  it.each([10_001, 100_000_000, 2 ** 32 - 1])(
    'is refused at once as the first of %d parts',
    count => {
      within(() => {
        expect(() => new URDecoder().receivePart(partOf(1, count))).toThrow();
      });
      expect(within(() => readUrLink(partOf(1, count)))).toEqual(INVALID);
    },
  );

  it('does not hold up the scanner with parts mixed from 10,000', () => {
    const decoder = new URDecoder();
    within(() => {
      for (let seqNum = 10_001; seqNum <= 10_050; seqNum++) {
        expect(decoder.receivePart(partOf(seqNum, 10_000))).toBe(true);
      }
    });
    expect(decoder.expectedPartCount()).toBe(10_000);
    expect(decoder.isComplete()).toBeFalsy();
  });
});
