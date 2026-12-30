import { formatDecodedValue } from '../src/utils/abiValue';

describe('formatDecodedValue', () => {
  it('writes each kind of decoded value as text', () => {
    expect(
      [
        2n ** 255n,
        '0xabcd',
        true,
        false,
        null,
        undefined,
        7,
        [1n, { amount: 2n, to: '0x01' }],
      ].map(formatDecodedValue),
    ).toEqual([
      (2n ** 255n).toString(),
      '0xabcd',
      'true',
      'false',
      'null',
      'undefined',
      '7',
      '["1",{"amount":"2","to":"0x01"}]',
    ]);
  });
});
