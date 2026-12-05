import { CryptoHDKey } from '@keystonehq/bc-ur-registry';
import { EthSignRequest } from '@keystonehq/bc-ur-registry-eth';
import { URDecoder } from '@ngraveio/bc-ur';
import bytewords from '@ngraveio/bc-ur/dist/bytewords';
import FountainEncoder, {
  FountainEncoderPart,
} from '@ngraveio/bc-ur/dist/fountainEncoder';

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

// The whole code written as part 1 of 1, which the encoder itself never writes.
function partOfOne(checksumOffset = 0): string {
  const ur = signRequest().toUR();
  const part = new FountainEncoder(ur.cbor, 1000).nextPart();
  const written = new FountainEncoderPart(
    1,
    1,
    part.messageLength,
    part.checksum + checksumOffset,
    part.fragment,
  );
  const body = bytewords.encode(
    written.cbor().toString('hex'),
    bytewords.STYLES.MINIMAL,
  );
  return `ur:${ur.type}/1-1/${body}`;
}

const MULTI_PART = { kind: 'multi-part' };
const INVALID = {
  kind: 'request',
  result: { kind: 'error', message: 'The code is not a valid UR.' },
};

describe('readUrLink', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('has fixtures of the three shapes', () => {
    expect(SINGLE_PART).toMatch(/^ur:eth-sign-request\/[a-z]+$/);
    expect(FIRST_OF_SEVERAL).toMatch(/^ur:eth-sign-request\/1-\d+\/[a-z]+$/);
    expect(partOfOne()).toMatch(/^ur:eth-sign-request\/1-1\/[a-z]+$/);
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

  it('reads a whole code written as one part of one', () => {
    expect(readUrLink(partOfOne())).toEqual(readUrLink(SINGLE_PART));
  });

  it('says a code is one part of several', () => {
    expect(readUrLink(FIRST_OF_SEVERAL)).toEqual(MULTI_PART);
    expect(readUrLink(FIRST_OF_SEVERAL.toUpperCase())).toEqual(MULTI_PART);
  });

  // The decoder allocates per part of the sequence a part names, and reads the count with Number().
  it.each([
    ['a part of a long sequence', '1-100000000', MULTI_PART],
    ['a part past the end of its sequence', '100000001-100000000', MULTI_PART],
    ['a count written as an exponent', '1-1e8', INVALID],
    ['a count written in hex', '1-0x5f5e100', INVALID],
    ['a count with a space', '1- 100000000', INVALID],
  ])('answers for %s without decoding it', (_, sequence, answer) => {
    const receivePart = jest.spyOn(URDecoder.prototype, 'receivePart');
    expect(readUrLink(`ur:eth-sign-request/${sequence}/lpad`)).toEqual(answer);
    expect(receivePart).not.toHaveBeenCalled();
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
    ['a code that holds nothing', 'ur:eth-sign-request/aeaeaeae'],
    ['a broken sequence', 'ur:eth-sign-request/0-3/lpadaxcs'],
    ['a sequence of three counts', 'ur:eth-sign-request/1-2-3/lpadaxcs'],
    [
      'one part of several written as the only one',
      FIRST_OF_SEVERAL.replace(/\/1-\d+\//, '/1-1/'),
    ],
    ['a whole code whose checksum fails', partOfOne(1)],
    ['too many parts', `${FIRST_OF_SEVERAL}/more`],
    ['a type that is not a UR type', 'ur:eth sign/abcd'],
  ])('shows %s as an invalid code', (_, url) => {
    expect(readUrLink(url)).toEqual(INVALID);
  });
});
