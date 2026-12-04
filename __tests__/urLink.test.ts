import { CryptoHDKey } from '@keystonehq/bc-ur-registry';
import { EthSignRequest } from '@keystonehq/bc-ur-registry-eth';

import { readUrLink } from '../src/utils/urLink';

const EIP1559_TX_HEX =
  '02e80180843b9aca008504a817c8008252089400000000000000000000000000000000000000010180c0';

function signRequest() {
  return EthSignRequest.constructETHRequest(
    Buffer.from(EIP1559_TX_HEX, 'hex'),
    4,
    "m/44'/60'/0'/0/0",
    '12345678',
    undefined,
    1,
  );
}

const SINGLE_PART = signRequest().toUREncoder(1000).nextPart();
const FIRST_OF_SEVERAL = signRequest().toUREncoder(20).nextPart();

describe('readUrLink', () => {
  it('has fixtures of the two shapes', () => {
    expect(SINGLE_PART).toMatch(/^ur:eth-sign-request\/[a-z]+$/);
    expect(FIRST_OF_SEVERAL).toMatch(/^ur:eth-sign-request\/1-\d+\/[a-z]+$/);
  });

  it.each(['https://keycard.tech', 'wc:abc@2?relay-protocol=irn', 'urn:x', ''])(
    'leaves %p alone',
    url => {
      expect(readUrLink(url)).toBeNull();
    },
  );

  it('reads a code of one part as its request', () => {
    const link = readUrLink(SINGLE_PART);
    expect(link).toMatchObject({
      kind: 'request',
      result: {
        kind: 'eth-sign-request',
        request: {
          signData: EIP1559_TX_HEX,
          dataType: 4,
          chainId: 1,
          derivationPath: "m/44'/60'/0'/0/0",
        },
      },
    });
  });

  it('reads the capitals a wallet writes the code in', () => {
    expect(readUrLink(SINGLE_PART.toUpperCase())).toEqual(
      readUrLink(SINGLE_PART),
    );
  });

  it('says a code is one part of several', () => {
    expect(readUrLink(FIRST_OF_SEVERAL)).toEqual({ kind: 'multi-part' });
    expect(readUrLink(FIRST_OF_SEVERAL.toUpperCase())).toEqual({
      kind: 'multi-part',
    });
  });

  it('hands a type the app does not read to the review as unsupported', () => {
    const hdKey = new CryptoHDKey({
      isMaster: false,
      key: Buffer.alloc(33, 2),
      chainCode: Buffer.alloc(32, 1),
    });
    expect(readUrLink(hdKey.toUREncoder(1000).nextPart())).toEqual({
      kind: 'request',
      result: { kind: 'unsupported', type: 'crypto-hdkey' },
    });
  });

  it.each([
    ['nothing after the scheme, as other shared text arrives', 'ur:'],
    ['no body', 'ur:eth-sign-request'],
    ['an empty body', 'ur:eth-sign-request/'],
    ['a body that is not bytewords', 'ur:eth-sign-request/zzzzzzzzzz'],
    ['a broken checksum', `${SINGLE_PART.slice(0, -1)}x`],
    ['a broken sequence', 'ur:eth-sign-request/0-3/lpadaxcs'],
    ['too many parts', `${FIRST_OF_SEVERAL}/more`],
    ['a type that is not a UR type', 'ur:eth sign/abcd'],
  ])('shows %s as an invalid code', (_, url) => {
    expect(readUrLink(url)).toEqual({
      kind: 'request',
      result: { kind: 'error', message: 'The code is not a valid UR.' },
    });
  });
});
