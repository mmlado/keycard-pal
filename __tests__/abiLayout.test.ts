import fs from 'fs';
import path from 'path';
import ts from 'typescript';
import {
  checksumAddress,
  decodeAbiParameters,
  encodeAbiParameters,
  parseAbiParameters,
  type AbiParameter,
  type Hex,
} from 'viem';

import {
  MISENCODED_CALL_WARNING,
  MISENCODED_INPUT_WARNING,
} from '../src/constants/abiLayout';
import { decodeArgs, nestsTooDeep } from '../src/utils/abiLayout';

import { SRC, sourceFiles } from './platformGraph.testUtils';

// Counts the decoder's runs; it decodes as before.
jest.mock('viem', () => {
  const actual = jest.requireActual('viem');
  return {
    ...actual,
    decodeAbiParameters: jest.fn(actual.decodeAbiParameters),
  };
});

const decoder = decodeAbiParameters as unknown as jest.Mock;
const word = (value: number | bigint) => value.toString(16).padStart(64, '0');
const refused = { values: null, misencoded: 'layout' };
const value = { values: null, misencoded: 'value' };
const undecoded = { values: null, misencoded: false };

beforeEach(() => decoder.mockClear());

describe('decodeArgs', () => {
  const cases: [string, readonly unknown[]][] = [
    [
      'uint32[] ids, bytes[] items',
      [
        [1, 2],
        ['0x12', '0x3456'],
      ],
    ],
    ['(uint32, bytes)[]', [[[7, '0xabcdef']]]],
    [
      'string name, address[2] pair, bool flag',
      ['Socket', ['0x' + '11'.repeat(20), '0x' + '22'.repeat(20)], true],
    ],
    [
      '(uint256 a, (address b, bytes c) inner), bytes[2]',
      [
        [5n, ['0x' + '33'.repeat(20), '0x99']],
        ['0x01', '0x'],
      ],
    ],
    [
      '(uint256, address)[3]',
      [
        [
          [1n, '0x' + '44'.repeat(20)],
          [2n, '0x' + '55'.repeat(20)],
          [3n, '0x' + '66'.repeat(20)],
        ],
      ],
    ],
    [
      'bytes[][] nested, string[] names',
      [
        [['0x01', '0x0203'], []],
        ['', 'a'],
      ],
    ],
    [
      '(string label, uint8[] parts)[2] pairs, uint256[2][] grid',
      [
        [
          ['x', [1, 2]],
          ['y', []],
        ],
        [
          [1n, 2n],
          [3n, 4n],
        ],
      ],
    ],
    ['bytes32 id, int8 delta', ['0x' + '77'.repeat(32), -3]],
  ];

  it.each(cases)('decodes what an encoder writes: %s', (types, values) => {
    const params = parseAbiParameters(types);
    const data = encodeAbiParameters(params, values as never);
    expect(decodeArgs(params, data)).toEqual({
      values: decodeAbiParameters(params, data),
      misencoded: false,
    });
  });

  it('reads past bytes after the encoding', () => {
    const params = parseAbiParameters('uint32[], bytes[]');
    const data = encodeAbiParameters(params, [[1], ['0x12']]);
    expect(decodeArgs(params, `${data}d00dfeeddeadbeef`)).toEqual({
      values: [[1], ['0x12']],
      misencoded: false,
    });
  });

  it('reads a last value whose padding the data leaves out', () => {
    const params = parseAbiParameters('uint256 n, bytes data');
    const data = encodeAbiParameters(params, [7n, '0x1234']);
    expect(decodeArgs(params, data.slice(0, -60) as Hex)).toEqual({
      values: [7n, '0x1234'],
      misencoded: false,
    });
  });

  it('refuses items whose offsets share one encoded value, and runs no decoder on them', () => {
    const params = parseAbiParameters('bytes[]');
    const item = `${word(2)}${'ab'.padEnd(64, '0')}`;
    const shared = `0x${word(32)}${word(3)}${word(96).repeat(3)}${item}` as Hex;
    expect(decodeAbiParameters(params, shared)[0]).toHaveLength(3);
    decoder.mockClear();
    expect(decodeArgs(params, shared)).toEqual(refused);
    expect(decoder).not.toHaveBeenCalled();
  });

  it('decodes values that start after a gap, as a contract reads them', () => {
    const params = parseAbiParameters('bytes');
    const late: Hex = `0x${word(64)}${word(0)}${word(1)}${'ab'.padEnd(
      64,
      '0',
    )}`;
    expect(decodeArgs(params, late)).toEqual({
      values: ['0xab'],
      misencoded: false,
    });
    const pair = parseAbiParameters('bytes a, uint256[] b');
    const lateSecond: Hex = `0x${word(64)}${word(160)}${word(1)}${'cd'.padEnd(
      64,
      '0',
    )}${word(0)}${word(1)}${word(7)}`;
    expect(decodeArgs(pair, lateSecond)).toEqual({
      values: ['0xcd', [7n]],
      misencoded: false,
    });
    const items = parseAbiParameters('bytes[]');
    const item = (byte: string) => `${word(1)}${byte.padEnd(64, '0')}`;
    const lateItem: Hex = `0x${word(32)}${word(2)}${word(64)}${word(160)}${item(
      '01',
    )}${word(0)}${item('02')}`;
    expect(decodeArgs(items, lateItem)).toEqual({
      values: decodeAbiParameters(items, lateItem),
      misencoded: false,
    });
    expect(decodeArgs(items, lateItem).values).toEqual([['0x01', '0x02']]);
  });

  it('refuses a value that starts inside the head, inside an earlier value or before it', () => {
    const inHead: Hex = `0x${word(0)}${word(0)}`;
    expect(decodeAbiParameters(parseAbiParameters('bytes'), inHead)).toEqual([
      '0x',
    ]);
    expect(decodeArgs(parseAbiParameters('bytes'), inHead)).toEqual(refused);
    const pair = parseAbiParameters('bytes a, bytes b');
    const inFirst: Hex = `0x${word(64)}${word(96)}${word(64)}${word(
      1,
    )}${'cd'.padEnd(64, '0')}`;
    expect(decodeAbiParameters(pair, inFirst)[1]).toBe('0xcd');
    expect(decodeArgs(pair, inFirst)).toEqual(refused);
    // The second value sits in the gap the first one left, so it is out of head order.
    const beforeFirst: Hex = `0x${word(128)}${word(64)}${word(0)}${word(
      0,
    )}${word(0)}`;
    expect(decodeAbiParameters(pair, beforeFirst)).toEqual(['0x', '0x']);
    expect(decodeArgs(pair, beforeFirst)).toEqual(refused);
  });

  it('refuses an offset, length or count past the data', () => {
    const params = parseAbiParameters('bytes');
    expect(decodeArgs(params, `0x${word(4096)}`)).toEqual(refused);
    expect(
      decodeArgs(parseAbiParameters('uint32[]'), `0x${word(32)}${word(9)}`),
    ).toEqual(refused);
    expect(decodeArgs(params, `0x${word(32)}`)).toEqual(refused);
    expect(decodeArgs(params, `0x${word(32)}${'ff'.repeat(32)}`)).toEqual(
      refused,
    );
  });

  it('refuses bytes whose content runs past the data', () => {
    const params = parseAbiParameters('bytes');
    expect(
      decodeArgs(params, `0x${word(32)}${word(40)}${'ab'.repeat(32)}`),
    ).toEqual(refused);
  });

  it('refuses arguments the data cuts short', () => {
    const params = parseAbiParameters('address to, uint256 amount');
    expect(decodeArgs(params, `0x${word(1)}`)).toEqual(refused);
    expect(decodeArgs(params, '0x')).toEqual(refused);
  });

  it('refuses at once a type far larger than the data', () => {
    expect(
      decodeArgs(parseAbiParameters('uint256[1000000000000]'), `0x${word(1)}`),
    ).toEqual(refused);
    expect(decoder).not.toHaveBeenCalled();
  });

  it('decodes no arguments whatever bytes follow them', () => {
    for (const data of ['0x', '0xab', `0x${'ab'.repeat(31)}`, `0x${word(1)}`]) {
      expect(decodeArgs([], data as Hex)).toEqual({
        values: [],
        misencoded: false,
      });
    }
  });

  it('runs no decoder and gives no warning for a type it does not know, wherever it sits', () => {
    const unknown: AbiParameter[][] = [
      [{ type: 'uint256[0]' }],
      [{ type: 'function' }],
      [{ type: 'tuple' } as AbiParameter],
      [{ type: 'tuple', components: [] }],
      [{ type: 'tuple[]', components: [] }],
      [
        { type: 'bytes' },
        {
          type: 'tuple',
          components: [{ type: 'bytes' }, { type: 'function' }],
        } as AbiParameter,
      ],
    ];
    for (const params of unknown) {
      expect(decodeArgs(params, `0x${word(32)}${word(0)}`)).toEqual(undecoded);
    }
    expect(decoder).not.toHaveBeenCalled();
  });

  // Each value nests a single element per level, as an array or a tuple of one.
  const nested = (levels: number, leaf: unknown): unknown =>
    levels === 0 ? leaf : [nested(levels - 1, leaf)];

  it.each([
    ['arrays', (n: number) => `uint256${'[]'.repeat(n)}`],
    ['fixed arrays', (n: number) => `uint256${'[1]'.repeat(n)}`],
    ['tuples', (n: number) => `${'('.repeat(n)}uint256${')'.repeat(n)}`],
    [
      'tuples and arrays',
      (n: number) =>
        Array.from(Array(n).keys()).reduce(
          (type, level) => (level % 2 ? `${type}[]` : `(${type})`),
          'uint256',
        ),
    ],
  ])(
    'decodes %s nested 16 levels deep, and leaves 17 undecoded with no warning',
    (_, type) => {
      const at16 = parseAbiParameters(`bytes, ${type(16)}`);
      const data = encodeAbiParameters(at16, ['0x01', nested(16, 5n)] as never);
      expect(decodeArgs(at16, data)).toEqual({
        values: decodeAbiParameters(at16, data),
        misencoded: false,
      });
      const at17 = parseAbiParameters(`bytes, ${type(17)}`);
      const deeper = encodeAbiParameters(at17, [
        '0x01',
        nested(17, 5n),
      ] as never);
      decoder.mockClear();
      expect(decodeArgs(at17, deeper)).toEqual(undecoded);
      expect(decoder).not.toHaveBeenCalled();
    },
  );

  it('gives no warning for data that is not hex, since only its own refusal is a layout', () => {
    expect(decodeArgs([{ type: 'bytes' }], `0x${'zz'.repeat(32)}`)).toEqual(
      undecoded,
    );
    expect(decoder).not.toHaveBeenCalled();
  });

  it('shows the data as written under the value warning should the decoder refuse what the checks took', () => {
    decoder.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    expect(decodeArgs(parseAbiParameters('uint256'), `0x${word(1)}`)).toEqual(
      value,
    );
  });
});

describe('decodeArgs on a word Solidity ABI coder v2 refuses', () => {
  const twos = (n: bigint) => word(BigInt.asUintN(256, n));
  const decoded = (params: readonly AbiParameter[], data: Hex) => ({
    values: decodeAbiParameters(params, data),
    misencoded: false,
  });

  // Swaps the one word of the data equal to `clean` for `dirty`.
  function swapWord(data: Hex, clean: string, dirty: string): Hex {
    const words = data.slice(2).match(/.{64}/g)!;
    const at = words.flatMap((w, i) => (w === clean ? [i] : []));
    expect(at).toHaveLength(1);
    words[at[0]] = dirty;
    return `0x${words.join('')}`;
  }

  it('refuses a uint8 of 300, which a decoder shows whole, and decodes 255', () => {
    const uint8 = parseAbiParameters('uint8');
    expect(decodeAbiParameters(uint8, `0x${word(300)}`)).toEqual([300]);
    decoder.mockClear();
    expect(decodeArgs(uint8, `0x${word(300)}`)).toEqual(value);
    expect(decoder).not.toHaveBeenCalled();
    expect(decodeArgs(uint8, `0x${word(255)}`)).toEqual({
      values: [255],
      misencoded: false,
    });
  });

  it('refuses an int8 word of 0x80 and decodes its sign extension as -128', () => {
    const int8 = parseAbiParameters('int8');
    expect(decodeAbiParameters(int8, `0x${word(0x80)}`)).toEqual([128]);
    expect(decodeArgs(int8, `0x${word(0x80)}`)).toEqual(value);
    for (const extended of ['ff', 'FF', 'fF']) {
      expect(decodeArgs(int8, `0x${extended.repeat(31)}80`)).toEqual({
        values: [-128],
        misencoded: false,
      });
    }
    expect(decodeArgs(int8, `0x${'FF'.repeat(30)}FE80`)).toEqual(value);
  });

  it('refuses a uint48 of 2^48, which a decoder shows, and a uint64 of 2^64', () => {
    const uint48 = parseAbiParameters('uint48');
    expect(decodeAbiParameters(uint48, `0x${word(2n ** 48n)}`)).toEqual([
      2 ** 48,
    ]);
    expect(decodeArgs(uint48, `0x${word(2n ** 48n)}`)).toEqual(value);
    expect(decodeArgs(uint48, `0x${word(2n ** 48n - 1n)}`)).toEqual({
      values: [2 ** 48 - 1],
      misencoded: false,
    });
    const uint64 = parseAbiParameters('uint64');
    expect(decodeAbiParameters(uint64, `0x${word(2n ** 64n)}`)).toEqual([
      2n ** 64n,
    ]);
    expect(decodeArgs(uint64, `0x${word(2n ** 64n)}`)).toEqual(value);
  });

  it('refuses an address with any of its top 12 bytes set, which a decoder reads from the low 20', () => {
    const address = parseAbiParameters('address');
    const low = 'ab'.repeat(20);
    for (const top of [
      `${'00'.repeat(11)}01`,
      `80${'00'.repeat(11)}`,
      'ff'.repeat(12),
    ]) {
      const data: Hex = `0x${top}${low}`;
      expect(decodeAbiParameters(address, data)).toEqual([
        checksumAddress(`0x${low}`),
      ]);
      expect(decodeArgs(address, data)).toEqual(value);
    }
    const leftAligned: Hex = `0x${low}${'00'.repeat(12)}`;
    expect(decodeArgs(address, leftAligned)).toEqual(value);
    expect(decodeArgs(address, `0x${'00'.repeat(12)}${low}`)).toEqual({
      values: [checksumAddress(`0x${low}`)],
      misencoded: false,
    });
  });

  it('refuses a bool other than 0 or 1, and runs no decoder on it', () => {
    const bool = parseAbiParameters('bool');
    for (const dirty of [word(2), word(0x100), word(2n ** 255n + 1n)]) {
      expect(decodeArgs(bool, `0x${dirty}`)).toEqual(value);
    }
    expect(
      decodeArgs(parseAbiParameters('uint8'), `0x${word(2n ** 64n)}`),
    ).toEqual(value);
    expect(decoder).not.toHaveBeenCalled();
    expect(decodeArgs(bool, `0x${word(0)}`)).toEqual({
      values: [false],
      misencoded: false,
    });
    expect(decodeArgs(bool, `0x${word(1)}`)).toEqual({
      values: [true],
      misencoded: false,
    });
  });

  it('refuses a bytes4 with a byte set after its fourth, and decodes a bytes32 of any word', () => {
    const bytes4 = parseAbiParameters('bytes4');
    const dirty: Hex = `0x12345678${'00'.repeat(27)}01`;
    expect(decodeAbiParameters(bytes4, dirty)).toEqual(['0x12345678']);
    expect(decodeArgs(bytes4, dirty)).toEqual(value);
    const bytes32 = parseAbiParameters('bytes32');
    for (const any of ['ff'.repeat(32), word(1), word(2n ** 255n)]) {
      expect(decodeArgs(bytes32, `0x${any}`)).toEqual({
        values: [`0x${any}`],
        misencoded: false,
      });
    }
  });

  const bits = Array.from({ length: 32 }, (_, i) => 8 * (i + 1));

  it.each(bits)(
    'decodes a uint%i up to its largest value and refuses a word past it',
    size => {
      const type = parseAbiParameters(`uint${size}`);
      const max = 2n ** BigInt(size) - 1n;
      for (const clean of [0n, max]) {
        const data: Hex = `0x${word(clean)}`;
        expect(decodeArgs(type, data)).toEqual(decoded(type, data));
      }
      if (size < 256) {
        for (const dirty of [max + 1n, 2n ** 255n]) {
          expect(decodeArgs(type, `0x${word(dirty)}`)).toEqual(value);
        }
      }
    },
  );

  it.each(bits)(
    'decodes an int%i from its least to its largest value, sign extended, and refuses a word one past either',
    size => {
      const type = parseAbiParameters(`int${size}`);
      const half = 2n ** BigInt(size - 1);
      for (const clean of [-half, -1n, 0n, half - 1n]) {
        const data: Hex = `0x${twos(clean)}`;
        expect(decodeArgs(type, data)).toEqual({
          values: [size > 48 ? clean : Number(clean)],
          misencoded: false,
        });
      }
      if (size < 256) {
        for (const dirty of [half, -half - 1n]) {
          expect(decodeArgs(type, `0x${twos(dirty)}`)).toEqual(value);
        }
      }
    },
  );

  it.each(bits.map(size => size / 8))(
    'decodes a bytes%i with zeros after its bytes and refuses a word with any of them set',
    size => {
      const type = parseAbiParameters(`bytes${size}`);
      const full: Hex = `0x${'ff'.repeat(size)}${'00'.repeat(32 - size)}`;
      expect(decodeArgs(type, full)).toEqual({
        values: [`0x${'ff'.repeat(size)}`],
        misencoded: false,
      });
      if (size < 32) {
        for (const dirty of [
          `${'00'.repeat(size)}01${'00'.repeat(31 - size)}`,
          `${'00'.repeat(31)}01`,
        ]) {
          expect(decodeArgs(type, `0x${dirty}`)).toEqual(value);
        }
      }
    },
  );

  it.each<[string, string, unknown[], string, string]>([
    [
      'a static tuple',
      '(uint8 a, address b) t, uint256 n',
      [[0x5a, '0x' + '11'.repeat(20)], 7n],
      word(0x5a),
      word(0x15a),
    ],
    [
      'an address in a static tuple',
      '(uint8 a, address b) t, uint256 n',
      [[1, '0x' + '5a'.repeat(20)], 7n],
      `${'00'.repeat(12)}${'5a'.repeat(20)}`,
      `01${'00'.repeat(11)}${'5a'.repeat(20)}`,
    ],
    [
      'a fixed array',
      'uint16[3] xs',
      [[1, 2, 0x5a5a]],
      word(0x5a5a),
      word(0x15a5a),
    ],
    [
      'a dynamic array of static elements',
      'uint32[] xs',
      [[3, 0x5a5a5a5a]],
      word(0x5a5a5a5a),
      word(0x15a5a5a5a),
    ],
    [
      'a dynamic array of static tuples',
      '(address who, int16 delta)[] ps',
      [
        [
          ['0x' + '11'.repeat(20), -2],
          ['0x' + '22'.repeat(20), -0x5a5],
        ],
      ],
      twos(-0x5a5n),
      word(BigInt.asUintN(16, -0x5a5n)),
    ],
    [
      'a static member of a dynamic tuple',
      '(int8 d, bytes data) t',
      [[-3, '0xabcd']],
      twos(-3n),
      word(0xfd),
    ],
    [
      'a fixed array of static tuples inside dynamic tuples in an array',
      '(uint256 id, (bool ok, bytes4 sel)[2] pairs, string note)[] items',
      [
        [
          [
            1n,
            [
              [true, '0x11111111'],
              [false, '0x22222222'],
            ],
            'a',
          ],
          [
            2n,
            [
              [true, '0x33333333'],
              [false, '0x5a5a5a5a'],
            ],
            'b',
          ],
        ],
      ],
      `5a5a5a5a${'00'.repeat(28)}`,
      `5a5a5a5a${'00'.repeat(27)}01`,
    ],
  ])('refuses a dirty word in %s', (_, types, values, clean, dirty) => {
    const params = parseAbiParameters(types);
    const data = encodeAbiParameters(params, values as never);
    expect(decodeArgs(params, data)).toEqual(decoded(params, data));
    const dirtied = swapWord(data, clean, dirty);
    expect(() => decodeAbiParameters(params, dirtied)).not.toThrow();
    decoder.mockClear();
    expect(decodeArgs(params, dirtied)).toEqual(value);
    expect(decoder).not.toHaveBeenCalled();
  });

  it('decodes stray bytes in a gap, after the encoding and in the padding of bytes or a string', () => {
    const gap: Hex = `0x${word(64)}${'ff'.repeat(32)}${word(1)}${'ab'.padEnd(
      64,
      '0',
    )}`;
    expect(decodeArgs(parseAbiParameters('bytes'), gap)).toEqual({
      values: ['0xab'],
      misencoded: false,
    });
    const withBytes = parseAbiParameters('uint8 n, bytes b');
    const after: Hex = `${encodeAbiParameters(withBytes, [
      5,
      '0x01',
    ])}${'ff'.repeat(32)}`;
    expect(decodeArgs(withBytes, after)).toEqual({
      values: [5, '0x01'],
      misencoded: false,
    });
    const padded: Hex = `0x${word(32)}${word(1)}61${'ff'.repeat(31)}`;
    expect(decodeArgs(parseAbiParameters('bytes'), padded)).toEqual({
      values: ['0x61'],
      misencoded: false,
    });
    expect(decodeArgs(parseAbiParameters('string'), padded)).toEqual({
      values: ['a'],
      misencoded: false,
    });
    const items = parseAbiParameters('string[] names, uint8 n');
    const paddedItem: Hex = `0x${word(64)}${word(5)}${word(1)}${word(32)}${word(
      1,
    )}61${'ff'.repeat(31)}`;
    expect(decodeArgs(items, paddedItem)).toEqual({
      values: [['a'], 5],
      misencoded: false,
    });
  });

  it('answers the layout when the data also holds a dirty word, whichever comes first', () => {
    const dirtyFirst: Hex = `0x${word(300)}${word(0)}`;
    expect(
      decodeArgs(parseAbiParameters('uint8 a, bytes b'), dirtyFirst),
    ).toEqual(refused);
    const faultFirst: Hex = `0x${word(0)}${word(300)}`;
    expect(
      decodeArgs(parseAbiParameters('bytes b, uint8 a'), faultFirst),
    ).toEqual(refused);
    // A dirty element, then a value that starts inside the array before it.
    const pair = parseAbiParameters('uint8[] a, bytes b');
    const overlapping: Hex = `0x${word(64)}${word(96)}${word(1)}${word(
      300,
    )}${word(0)}`;
    expect(decodeArgs(pair, overlapping)).toEqual(refused);
    // A dirty element, then a count past the data.
    const cut: Hex = `0x${word(64)}${word(128)}${word(1)}${word(300)}${word(
      9,
    )}`;
    expect(decodeArgs(pair, cut)).toEqual(refused);
    expect(decoder).not.toHaveBeenCalled();
  });

  it('leaves an integer of an unknown size undecoded, with no warning', () => {
    for (const type of [
      'uint7',
      'int0',
      'uint08',
      'uint264',
      'int1024',
      'bytes0',
      'bytes33',
      'bytes04',
    ]) {
      expect(decodeArgs([{ type }], `0x${word(1)}`)).toEqual(undecoded);
    }
    expect(decoder).not.toHaveBeenCalled();
    for (const type of ['uint', 'int']) {
      const data: Hex = `0x${'ff'.repeat(32)}`;
      expect(decodeArgs([{ type }], data)).toEqual({
        values: [type === 'int' ? -1n : 2n ** 256n - 1n],
        misencoded: false,
      });
    }
  });

  // Deterministic, so a failure reproduces.
  function generator(seed: number) {
    let state = seed;
    return () => (state = (state * 16807) % 2147483647) / 2147483647;
  }

  const LEAVES = [
    ...bits.map(size => `uint${size}`),
    ...bits.map(size => `int${size}`),
    ...bits.map(size => `bytes${size / 8}`),
    'address',
    'bool',
    'bytes',
    'string',
  ];

  function randomType(next: () => number, depth: number): string {
    const pick = next();
    if (depth > 0 && pick < 0.15) return `${randomType(next, depth - 1)}[]`;
    if (depth > 0 && pick < 0.25) {
      return `${randomType(next, depth - 1)}[${1 + Math.floor(next() * 3)}]`;
    }
    if (depth > 0 && pick < 0.4) {
      const count = 1 + Math.floor(next() * 3);
      const parts = Array.from({ length: count }, () =>
        randomType(next, depth - 1),
      );
      return `(${parts.join(', ')})`;
    }
    return LEAVES[Math.floor(next() * LEAVES.length)];
  }

  const randomBytes = (next: () => number, count: number) =>
    Array.from({ length: count }, () =>
      Math.floor(next() * 256)
        .toString(16)
        .padStart(2, '0'),
    ).join('');

  function randomBelow(next: () => number, bound: bigint): bigint {
    const edge = next();
    if (edge < 0.1) return 0n;
    if (edge < 0.2) return bound - 1n;
    return BigInt(`0x${randomBytes(next, 32)}`) % bound;
  }

  function randomValue(next: () => number, param: AbiParameter): unknown {
    const array = /^(.*)\[(\d*)\]$/.exec(param.type);
    if (array) {
      const length =
        array[2] === '' ? Math.floor(next() * 4) : Number(array[2]);
      const element = { ...param, type: array[1] } as AbiParameter;
      return Array.from({ length }, () => randomValue(next, element));
    }
    if (param.type === 'tuple' && 'components' in param) {
      return param.components.map(part => randomValue(next, part));
    }
    const integer = /^(u?)int(\d+)$/.exec(param.type);
    if (integer) {
      const size = BigInt(integer[2]);
      return integer[1]
        ? randomBelow(next, 2n ** size)
        : randomBelow(next, 2n ** size) - 2n ** (size - 1n);
    }
    if (param.type === 'address') return `0x${randomBytes(next, 20)}`;
    if (param.type === 'bool') return next() < 0.5;
    if (param.type === 'bytes') {
      return `0x${randomBytes(next, Math.floor(next() * 70))}`;
    }
    if (param.type === 'string') {
      return randomBytes(next, Math.floor(next() * 40));
    }
    return `0x${randomBytes(next, Number(param.type.slice(5)))}`;
  }

  // The leaves of a value, each with the indices that lead to it.
  function leaves(
    param: AbiParameter,
    tree: unknown,
    route: number[] = [],
  ): { param: AbiParameter; route: number[] }[] {
    const array = /^(.*)\[(\d*)\]$/.exec(param.type);
    if (array) {
      const element = { ...param, type: array[1] } as AbiParameter;
      return (tree as unknown[]).flatMap((item, i) =>
        leaves(element, item, [...route, i]),
      );
    }
    if (param.type === 'tuple' && 'components' in param) {
      return param.components.flatMap((part, i) =>
        leaves(part, (tree as unknown[])[i], [...route, i]),
      );
    }
    return [{ param, route }];
  }

  const replaced = (tree: unknown, route: number[], leaf: unknown): unknown =>
    route.length === 0
      ? leaf
      : (tree as unknown[]).map((item, i) =>
          i === route[0] ? replaced(item, route.slice(1), leaf) : item,
        );

  // What coder v2's validator accepts, worked out on the number.
  function v2Accepts(type: string, dirty: bigint): boolean {
    if (type === 'bool') return dirty <= 1n;
    if (type === 'address') return dirty < 2n ** 160n;
    const integer = /^(u?)int(\d+)$/.exec(type);
    if (integer) {
      const size = Number(integer[2]);
      return integer[1]
        ? dirty < 2n ** BigInt(size)
        : BigInt.asUintN(256, BigInt.asIntN(size, dirty)) === dirty;
    }
    const size = Number(type.slice(5));
    return dirty % 2n ** BigInt(8 * (32 - size)) === 0n;
  }

  function randomWord(next: () => number, clean: string): string {
    const kind = next();
    if (kind < 0.3) return randomBytes(next, 32);
    const at = Math.floor(next() * 32);
    const byte = randomBytes(next, 1);
    // One byte changed, or the clean word cut or filled from one byte on.
    if (kind < 0.7)
      return `${clean.slice(0, 2 * at)}${byte}${clean.slice(2 * at + 2)}`;
    const fill = next() < 0.5 ? '00' : 'ff';
    return `${clean.slice(0, 2 * at)}${fill.repeat(32 - at)}`;
  }

  it('decodes random encodings as before, and refuses one dirty word exactly where coder v2 does', () => {
    const next = generator(702);
    let dirtyRefused = 0;
    let dirtyDecoded = 0;
    for (let round = 0; round < 300; round++) {
      const types = Array.from({ length: 1 + Math.floor(next() * 3) }, () =>
        randomType(next, 3),
      ).join(', ');
      const params = parseAbiParameters(types);
      const values = params.map(param => randomValue(next, param));
      const data = encodeAbiParameters(params, values as never);
      expect([types, decodeArgs(params, data)]).toEqual([
        types,
        decoded(params, data),
      ]);
      const all = params.flatMap((param, i) =>
        leaves(param, values[i], [i]).filter(
          ({ param: leaf }) => !['bytes', 'string'].includes(leaf.type),
        ),
      );
      if (all.length === 0) continue;
      const { param: leaf, route } = all[Math.floor(next() * all.length)];
      // The leaf's word is the one word two encodings that differ only there differ in.
      const other = randomValue(next, leaf);
      const otherData = encodeAbiParameters(
        params,
        replaced(values, route, other) as never,
      );
      const words = data.slice(2).match(/.{64}/g)!;
      const otherWords = otherData.slice(2).match(/.{64}/g)!;
      const at = words.flatMap((w, i) => (w === otherWords[i] ? [] : [i]));
      if (at.length !== 1) continue;
      for (let tries = 0; tries < 3; tries++) {
        const dirty = randomWord(next, words[at[0]]);
        const dirtied: Hex = `0x${words
          .map((w, i) => (i === at[0] ? dirty : w))
          .join('')}`;
        const accepts = v2Accepts(leaf.type, BigInt(`0x${dirty}`));
        expect([types, leaf.type, dirty, decodeArgs(params, dirtied)]).toEqual([
          types,
          leaf.type,
          dirty,
          accepts ? decoded(params, dirtied) : value,
        ]);
        if (accepts) dirtyDecoded++;
        else dirtyRefused++;
      }
    }
    expect(dirtyRefused).toBeGreaterThan(200);
    expect(dirtyDecoded).toBeGreaterThan(100);
  });

  describe('timed', () => {
    beforeAll(() => jest.useRealTimers());
    afterAll(() => jest.useFakeTimers());

    it('checks 640 KB of narrow words, and refuses at once a narrow type far larger than the data, within 250 ms', () => {
      const count = 10_000;
      const array = parseAbiParameters('uint8[] xs');
      const elements = `${word(0x5a).repeat(count - 1)}${word(0x15a)}`;
      const narrow: Hex = `0x${word(32)}${word(count)}${elements}`;
      const tuples = parseAbiParameters(
        `(address who, uint16 n)[${count / 2}]`,
      );
      const pair = `${'00'.repeat(12)}${'5a'.repeat(20)}${word(0x5a5a)}`;
      const fixed: Hex = `0x${pair.repeat(count / 2 - 1)}${'00'.repeat(
        12,
      )}${'5a'.repeat(20)}${word(0x15a5a)}`;
      expect((narrow.length + fixed.length - 4) / 2).toBeGreaterThan(640_000);
      const huge = parseAbiParameters('(address who, uint8 n)[1000000000]');
      const started = Date.now();
      expect(decodeArgs(array, narrow)).toEqual(value);
      expect(decodeArgs(tuples, fixed)).toEqual(value);
      expect(decodeArgs(huge, fixed)).toEqual(refused);
      expect(Date.now() - started).toBeLessThan(250);
      expect(decoder).not.toHaveBeenCalled();
    });
  });
});

describe('nestsTooDeep', () => {
  const tuples = (levels: number) =>
    `f(${'('.repeat(levels)}uint256${')'.repeat(levels)})`;

  it('finds tuples nested past 16 levels, not counting the parentheses of the function', () => {
    expect(nestsTooDeep(tuples(16))).toBe(false);
    expect(nestsTooDeep(`${tuples(16)} returns ((uint256))`)).toBe(false);
    expect(nestsTooDeep(tuples(17))).toBe(true);
  });
});

describe('the warnings', () => {
  it('say why a call or a Universal Router input is shown as written', () => {
    expect(MISENCODED_CALL_WARNING).toEqual({
      layout:
        'This call is shown as written, not decoded, because its data is not laid out the way an encoder writes it.',
      value:
        'This call is shown as written, not decoded, because one of its values is not one an encoder writes.',
    });
    expect(MISENCODED_INPUT_WARNING).toEqual({
      layout:
        'This input is shown as written, not decoded, because its data is not laid out the way an encoder writes it.',
      value:
        'This input is shown as written, not decoded, because one of its values is not one an encoder writes.',
    });
  });
});

describe('decoding request data', () => {
  const DECODERS = new Set([
    'decodeAbiParameters',
    'decodeDeployData',
    'decodeErrorResult',
    'decodeEventLog',
    'decodeFunctionData',
    'decodeFunctionResult',
    'parseEventLogs',
  ]);

  function viemDecoders(file: string): string[] {
    const source = ts.createSourceFile(
      file,
      fs.readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    );
    return source.statements.flatMap(statement => {
      if (
        !(
          ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
        ) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteral(statement.moduleSpecifier) ||
        !/^viem(\/|$)/.test(statement.moduleSpecifier.text)
      ) {
        return [];
      }
      const bindings = ts.isImportDeclaration(statement)
        ? statement.importClause?.namedBindings
        : statement.exportClause;
      // A namespace or a whole module reaches every decoder.
      if (
        !bindings ||
        ts.isNamespaceImport(bindings) ||
        ts.isNamespaceExport(bindings)
      ) {
        return ['*'];
      }
      return bindings.elements
        .map(element => (element.propertyName ?? element.name).text)
        .filter(name => DECODERS.has(name));
    });
  }

  // viem follows every offset on its own, so request data reaches it only through the layout check.
  it('goes through the layout check', () => {
    const layout = path.join(SRC, 'utils', 'abiLayout.ts');
    expect(viemDecoders(layout)).toEqual(['decodeAbiParameters']);
    const decoding = sourceFiles()
      .filter(file => file !== layout)
      .filter(file => viemDecoders(file).length > 0)
      .map(file => path.relative(SRC, file));
    expect(decoding).toEqual([]);
  });
});
