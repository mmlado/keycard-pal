import { encodeFunctionData, parseAbiItem, type AbiFunction } from 'viem';

import {
  callAsWritten,
  describeCall,
  MAX_CALL_DEPTH,
  readCallSlice,
  type CallDescription,
  type CallRequest,
} from '../src/utils/callDescription';
import * as eip7730Lookup from '../src/utils/eip7730/lookup';
import * as paths from '../src/utils/eip7730/paths';
import * as txParser from '../src/utils/txParser';

const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const UNKNOWN = '0x000000000000000000000000000000000000dEaD';
const RECIPIENT = '0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
const SENDER = '0x2222222222222222222222222222222222222222';

function encode(signature: string, args: unknown[]): string {
  return encodeFunctionData({
    abi: [parseAbiItem(`function ${signature}`) as AbiFunction],
    args,
  });
}

const transfer = encode('transfer(address to, uint256 amount)', [
  RECIPIENT,
  1_500_000n,
]);
const unknownCall =
  '0xdeadbeef0000000000000000000000000000000000000000000000000000000000000001';

// The bundled index answers at once.
function describe0(request: Partial<CallRequest>): CallDescription {
  const description = describeCall({
    chainId: 1,
    contract: USDT,
    data: transfer,
    depth: 0,
    ...request,
  });
  if (description instanceof Promise) throw new Error('waited for a slice');
  return description;
}

afterEach(() => jest.restoreAllMocks());

describe('describeCall', () => {
  it("matches the registry's entry and decodes the call by its signature", () => {
    const description = describe0({ from: SENDER, value: '5' });
    expect(description).toMatchObject({
      view: 'descriptor',
      rejected: false,
      selector: '0xa9059cbb',
      decoded: { kind: 'erc20-transfer' },
      contractRow: 'token-contract',
    });
    expect(description.descriptor?.format.intent).toBe('Send');
    expect(description.descriptor?.resolvePath('@.value')).toBe('5');
    expect(description.descriptor?.resolvePath('@.from')).toBe(SENDER);
  });

  it("shows the app's own decoding, with a warning, when the request fails the entry", () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Send',
      signature: 'transfer(address to, uint256 amount)',
      fields: [
        {
          path: 'to',
          label: 'To',
          format: 'raw',
          visible: { mustMatch: [UNKNOWN] },
        },
      ],
    });
    expect(describe0({})).toMatchObject({
      view: 'decoded',
      descriptor: null,
      rejected: true,
      decoded: { kind: 'erc20-transfer' },
    });
  });

  it('ignores an entry whose signature does not fit the bytes', () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Send',
      signature: 'transfer(address to, uint256 amount, bytes memo)',
      fields: [],
    });
    expect(describe0({})).toMatchObject({
      view: 'decoded',
      descriptor: null,
      rejected: false,
    });
  });

  it("shows the app's own decoding alone when no entry names the call", () => {
    expect(describe0({ contract: UNKNOWN })).toMatchObject({
      view: 'decoded',
      descriptor: null,
      rejected: false,
      decoded: { kind: 'erc20-transfer' },
      contractRow: 'token-contract',
    });
  });

  it('decodes without asking the registry when the chain is unknown', () => {
    const lookup = jest.spyOn(eip7730Lookup, 'lookupCalldata');
    expect(describe0({ chainId: undefined }).view).toBe('decoded');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('shows a call nothing knows as written, selector included', () => {
    expect(describe0({ contract: UNKNOWN, data: unknownCall })).toMatchObject({
      view: 'raw',
      descriptor: null,
      selector: '0xdeadbeef',
      decoded: { kind: 'unknown-call' },
      contractRow: 'to',
    });
  });

  it('shows data without a selector as written', () => {
    expect(describe0({ data: '0x' })).toMatchObject({
      view: 'raw',
      selector: null,
      decoded: null,
    });
  });

  it('never decodes data that is not whole bytes', () => {
    const lookup = jest.spyOn(eip7730Lookup, 'lookupCalldata');
    expect(describe0({ data: transfer.slice(0, -1) })).toMatchObject({
      view: 'raw',
      selector: null,
      decoded: null,
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('shows a call past the depth limit as written, keeping its selector', () => {
    const lookup = jest.spyOn(eip7730Lookup, 'lookupCalldata');
    expect(describe0({ depth: MAX_CALL_DEPTH + 1 })).toMatchObject({
      view: 'raw',
      selector: '0xa9059cbb',
      decoded: null,
      contractRow: 'contract',
    });
    expect(lookup).not.toHaveBeenCalled();
  });

  it('names the contract To for the transaction and Contract for an inner call', () => {
    expect(
      describe0({ contract: UNKNOWN, data: unknownCall }).contractRow,
    ).toBe('to');
    expect(
      describe0({ contract: UNKNOWN, data: unknownCall, depth: 1 }).contractRow,
    ).toBe('contract');
    expect(describe0({ depth: 1 }).contractRow).toBe('token-contract');
  });

  it('names an NFT contract To or Contract when its entry has no token amount', () => {
    // A bundled ERC-721 deployment, its token ID formatted nftName.
    const nft = '0x0a5c44da5f71b884c16a195cec304f47ac0233cf';
    const transferFrom = encode(
      'transferFrom(address from, address to, uint256 tokenId)',
      [SENDER, RECIPIENT, 7n],
    );
    expect(describe0({ contract: nft, data: transferFrom })).toMatchObject({
      view: 'descriptor',
      decoded: { kind: 'erc20-transferFrom' },
      contractRow: 'to',
    });
    expect(
      describe0({ contract: nft, data: transferFrom, depth: 1 }).contractRow,
    ).toBe('contract');
  });

  it('waits for an entry in a saved slice', async () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue(
      Promise.resolve({
        intent: 'Pay',
        signature: 'transfer(address to, uint256 amount)',
        fields: [],
      }),
    );
    const pending = describeCall({
      chainId: 1,
      contract: USDT,
      data: transfer,
      depth: 0,
    });
    expect(pending).toBeInstanceOf(Promise);
    const description = await pending;
    expect(description.view).toBe('descriptor');
    expect(description.descriptor?.format.intent).toBe('Pay');
  });
});

describe('describeCall on data not laid out the way an encoder writes it', () => {
  const POSITIONS = '0xc36442b4a4522e871399cd717abdd847ab11fe88';
  // Its bundled entry describes buy(bytes[]), which selectors.json does not know.
  const NFT_LOANS = '0xf46a58cada29ff34cf62f72357d2b37815506feb';
  const word = (n: number) => n.toString(16).padStart(64, '0');
  // Every offset points at one element.
  const shared = (selector: string, count: number, inner: string) => {
    const body = inner
      .slice(2)
      .padEnd(Math.ceil((inner.length - 2) / 64) * 64, '0');
    return `${selector}${word(32)}${word(count)}${word(32 * count).repeat(
      count,
    )}${word((inner.length - 2) / 2)}${body}`;
  };
  const asWritten = {
    view: 'raw',
    descriptor: null,
    rejected: false,
    misencoded: 'layout',
    contractRow: 'to',
  };

  it('shows a call its entry and selectors.json both know as written', () => {
    const data = shared('0xac9650d8', 3, transfer);
    expect(describe0({ contract: POSITIONS, data })).toMatchObject({
      ...asWritten,
      selector: '0xac9650d8',
    });
  });

  it('shows a call only selectors.json knows as written', () => {
    const data = shared('0xac9650d8', 3, transfer);
    expect(describe0({ contract: UNKNOWN, data })).toMatchObject({
      ...asWritten,
      decoded: {
        kind: 'misencoded-call',
        selector: '0xac9650d8',
        misencoded: 'layout',
      },
    });
  });

  it('shows a call only its entry knows as written', () => {
    const data = shared('0x903da4ed', 3, transfer);
    expect(describe0({ contract: NFT_LOANS, data })).toMatchObject({
      ...asWritten,
      decoded: { kind: 'unknown-call' },
    });
    expect(
      describe0({
        contract: NFT_LOANS,
        data: shared('0x903da4ed', 1, transfer),
      }),
    ).toMatchObject({ view: 'descriptor', misencoded: false });
  });

  it('decodes a call with bytes after its arguments', () => {
    const data = `${transfer}deadbeef`;
    expect(describe0({ data })).toMatchObject({
      view: 'descriptor',
      misencoded: false,
    });
    expect(describe0({ contract: UNKNOWN, data })).toMatchObject({
      view: 'decoded',
      misencoded: false,
      decoded: { kind: 'erc20-transfer' },
    });
  });

  it("keeps the warning when the entry refuses what the app's own decoding reads", () => {
    jest
      .spyOn(paths, 'decodeArgsBySignature')
      .mockReturnValue({ args: null, misencoded: 'layout' });
    expect(describe0({})).toMatchObject({
      ...asWritten,
      decoded: { kind: 'erc20-transfer' },
    });
    expect(describe0({ depth: 1 }).contractRow).toBe('contract');
  });

  it("shows the entry, with no warning, when only the app's own decoding refuses", () => {
    jest.spyOn(txParser, 'decodeCalldata').mockReturnValue({
      kind: 'misencoded-call',
      selector: '0xa9059cbb',
      misencoded: 'layout',
    });
    expect(describe0({})).toMatchObject({
      view: 'descriptor',
      misencoded: false,
    });
  });

  it("warns for both when the request fails the entry and the app's own decoding refuses", () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Send',
      signature: 'transfer(address to, uint256 amount)',
      fields: [
        {
          path: 'to',
          label: 'To',
          format: 'raw',
          visible: { mustMatch: [UNKNOWN] },
        },
      ],
    });
    jest.spyOn(txParser, 'decodeCalldata').mockReturnValue({
      kind: 'misencoded-call',
      selector: '0xa9059cbb',
      misencoded: 'layout',
    });
    expect(describe0({})).toMatchObject({
      ...asWritten,
      rejected: true,
    });
  });
});

describe('describeCall on data with a value no encoder writes', () => {
  const BAYC = '0xBC4CA0EdA7647A8aB7C2061c2E118A18a936f13D';
  const approval = (approved: number) =>
    `${encode('setApprovalForAll(address operator, bool approved)', [
      RECIPIENT,
      true,
    ]).slice(0, -1)}${approved}`;
  const asWritten = {
    view: 'raw',
    descriptor: null,
    rejected: false,
    misencoded: 'value',
  };

  it('shows a call only selectors.json knows as written', () => {
    expect(describe0({ contract: BAYC, data: approval(2) })).toMatchObject({
      ...asWritten,
      contractRow: 'to',
      decoded: {
        kind: 'misencoded-call',
        selector: '0xa22cb465',
        misencoded: 'value',
      },
    });
  });

  it('shows a call whose entry decodes it by its signature as written', () => {
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Approve all',
      signature: 'setApprovalForAll(address operator, bool approved)',
      fields: [{ path: 'approved', label: 'Approved', format: 'raw' }],
    });
    expect(describe0({ contract: BAYC, data: approval(2) })).toMatchObject(
      asWritten,
    );
    expect(describe0({ contract: BAYC, data: approval(1) })).toMatchObject({
      view: 'descriptor',
      misencoded: false,
    });
  });

  it("keeps the warning when the entry refuses a value the app's own decoding reads", () => {
    jest
      .spyOn(paths, 'decodeArgsBySignature')
      .mockReturnValue({ args: null, misencoded: 'value' });
    expect(describe0({})).toMatchObject({
      ...asWritten,
      decoded: { kind: 'erc20-transfer' },
    });
  });

  // Made up; its 20 bytes sit at the front of the word, not the end.
  const leftAligned = `0xa9059cbb${'12'.repeat(20)}${'00'.repeat(
    12,
  )}${transfer.slice(-64)}`;

  it('shows a transfer whose recipient sits in the first 20 bytes of its word as written, by its entry and selectors.json alike', () => {
    expect(describe0({ data: leftAligned })).toMatchObject({
      ...asWritten,
      contractRow: 'to',
      decoded: {
        kind: 'misencoded-call',
        selector: '0xa9059cbb',
        misencoded: 'value',
      },
    });
    expect(describe0({ contract: UNKNOWN, data: leftAligned })).toMatchObject(
      asWritten,
    );
  });

  it("shows the call as written when its entry refuses a word the app's own decoding would read", () => {
    jest.spyOn(txParser, 'decodeCalldata').mockReturnValue({
      kind: 'erc20-transfer',
      to: '0x0000000000000000000000000000000000000000',
      amount: 1_500_000n,
    });
    expect(describe0({ data: leftAligned })).toMatchObject({
      ...asWritten,
      decoded: { kind: 'erc20-transfer' },
    });
  });

  it('shows a call its entry decodes with a narrow integer past its size as written', () => {
    const signature = 'lock(uint8 level, address owner)';
    const data = encode(signature, [5, RECIPIENT]);
    jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue({
      intent: 'Lock',
      signature,
      fields: [{ path: 'level', label: 'Level', format: 'raw' }],
    });
    expect(describe0({ contract: UNKNOWN, data })).toMatchObject({
      view: 'descriptor',
      misencoded: false,
    });
    const dirty = `${data.slice(0, 10)}${(0x105)
      .toString(16)
      .padStart(64, '0')}${data.slice(74)}`;
    expect(describe0({ contract: UNKNOWN, data: dirty })).toMatchObject({
      ...asWritten,
      decoded: { kind: 'unknown-call' },
    });
  });
});

describe('callAsWritten', () => {
  it('shows a call by its selector and bytes, with nothing looked up or decoded', () => {
    const lookup = jest.spyOn(eip7730Lookup, 'lookupCalldata');
    const decode = jest.spyOn(txParser, 'decodeCalldata');
    const request = { chainId: 1, contract: USDT, data: transfer, depth: 1 };
    expect(callAsWritten(request)).toEqual({
      view: 'raw',
      descriptor: null,
      rejected: false,
      misencoded: false,
      decoded: null,
      selector: '0xa9059cbb',
      contractRow: 'contract',
    });
    expect(callAsWritten({ ...request, depth: 0 }).contractRow).toBe('to');
    expect(
      callAsWritten({ ...request, data: transfer.slice(0, -1) }).selector,
    ).toBeNull();
    expect(lookup).not.toHaveBeenCalled();
    expect(decode).not.toHaveBeenCalled();
  });
});

describe('readCallSlice', () => {
  const request = { chainId: 1, contract: USDT, data: transfer, depth: 1 };

  it('starts reading the saved slice describeCall would wait for, and decodes nothing', () => {
    const slice = Promise.resolve(null);
    const lookup = jest
      .spyOn(eip7730Lookup, 'lookupCalldata')
      .mockReturnValue(slice);
    const decode = jest.spyOn(txParser, 'decodeCalldata');
    expect(readCallSlice(request)).toBe(slice);
    expect(lookup).toHaveBeenCalledWith(1, USDT, '0xa9059cbb');
    expect(decode).not.toHaveBeenCalled();
  });

  it('reads nothing where describeCall looks nothing up, or for a slice it has', () => {
    const lookup = jest.spyOn(eip7730Lookup, 'lookupCalldata');
    for (const nothing of [
      { ...request, data: transfer.slice(0, -1) },
      { ...request, data: '0x' },
      { ...request, depth: MAX_CALL_DEPTH + 1 },
      { ...request, chainId: undefined },
      { ...request, contract: undefined },
    ]) {
      expect(readCallSlice(nothing)).toBeNull();
    }
    expect(lookup).not.toHaveBeenCalled();
    // The bundled index answers at once.
    expect(readCallSlice(request)).toBeNull();
    expect(lookup).toHaveBeenCalledTimes(1);
  });
});
