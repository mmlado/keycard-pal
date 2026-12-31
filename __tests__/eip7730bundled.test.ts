// Real descriptors and no mocks, so a change to the bundled data or its parsing fails here.
import {
  encodeFunctionData,
  parseAbiItem,
  type AbiFunction,
  type AbiParameter,
} from 'viem';

import bundled from '../src/data/eip7730.json';
import { UNLIMITED_APPROVAL_WARNING } from '../src/constants/approval';
import { describeCall } from '../src/utils/callDescription';
import {
  displayDescriptor,
  displayMessage,
  ENCRYPTED_VALUE_LABEL,
  type DescriptorDisplay,
  type DisplayNode,
} from '../src/utils/eip7730/display';
import {
  formatEip7730Field,
  interpolateIntent,
  MAX_INTERPOLATED_VALUES,
} from '../src/utils/eip7730/format';
import * as lookup from '../src/utils/eip7730/lookup';
import {
  buildArgsEachResolver,
  buildArgsPathResolver,
  decodeArgsBySignature,
  resolveEip712FieldValue,
} from '../src/utils/eip7730/paths';
import { usesUnsupported } from '../src/utils/eip7730/schema';
import { isFieldShown } from '../src/utils/eip7730/visibility';
import {
  isMapRef,
  type Eip7730DisplayFormat,
  type Eip7730Index,
} from '../src/utils/eip7730/zip';
import { checksumEthAddress } from '../src/utils/ethereumAddress';
import { classifyEthPayload } from '../src/utils/ethPayload';
import { describeMessage } from '../src/utils/messageDescription';

// The bundled index answers at once; a promise here would make every review screen wait.
function now(result: lookup.FormatLookup): Eip7730DisplayFormat | null {
  if (result instanceof Promise)
    throw new Error('bundled lookup returned a promise');
  return result;
}
const lookupCalldata = (...args: Parameters<typeof lookup.lookupCalldata>) =>
  now(lookup.lookupCalldata(...args));
const lookupEip712 = (...args: Parameters<typeof lookup.lookupEip712>) =>
  now(lookup.lookupEip712(...args));

const USDT = '0xdac17f958d2ee523a2206206994597c13d831ec7';
const USDC = '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48';
const AAVE_V2_POOL = '0x7d2768de32b0b80b7a3454c06bdac94a69ddc7a9';
const AAVE_V4_SPOKE = '0x94e7a5dcbe816e498b89ab752661904e2f56c485';
const ONEINCH_V5 = '0x1111111254eeb25477b68fb85ed929f73a960582';
const USD8_BOOSTER = '0x6f74ce39bb1d75c56e2fe5f349a6a5f51ce6f12d';
const RECIPIENT = '0xd3cda913deb6f4967b2ef3aa68f5a843da74c4ef';
const AMOUNT = 1_500_000n;

const word = (v: string | bigint) =>
  typeof v === 'string'
    ? v.slice(2).padStart(64, '0')
    : v.toString(16).padStart(64, '0');

// The entry's intent and every row the review shows, element blocks included.
function rows(
  format: Eip7730DisplayFormat,
  display: DescriptorDisplay,
): Record<string, string> {
  const out: Record<string, string> = { intent: format.intent ?? '' };
  const walk = (nodes: DisplayNode[]) => {
    for (const node of nodes) {
      if (node.kind === 'text' || node.kind === 'address') {
        out[node.label] = node.value;
      } else if (node.kind === 'item') {
        walk(node.nodes);
      }
    }
  };
  walk(display.nodes);
  return out;
}

// The review's own answer for the call: the entry matched, decoded, fitted and displayed.
function renderCalldata(
  to: string,
  data: string,
  chainId = 1,
): Record<string, string> {
  const described = describeCall({
    chainId,
    contract: to,
    data,
    value: '0',
    depth: 0,
  });
  if (described instanceof Promise)
    throw new Error('bundled lookup returned a promise');
  expect(described.view).toBe('descriptor');
  const descriptor = described.descriptor!;
  return rows(
    descriptor.format,
    displayDescriptor(descriptor, { chainId, contract: to, depth: 0 }),
  );
}

describe('bundled EIP-7730 descriptors', () => {
  it('USDT transfer', () => {
    const out = renderCalldata(
      USDT,
      `0xa9059cbb${word(RECIPIENT)}${word(AMOUNT)}`,
    );
    expect(out.intent).toBe('Send');
    expect(out.Amount).toBe('1.5 USDT');
    expect(out.To).toBe(checksumEthAddress(RECIPIENT));
  });

  it('USDT unlimited approval reads "Unlimited USDT"', () => {
    const out = renderCalldata(
      USDT,
      `0x095ea7b3${word(ONEINCH_V5)}${word(2n ** 256n - 1n)}`,
    );
    expect(out.intent).toBe('Approve');
    expect(out.Amount).toBe('Unlimited USDT');
    const descriptor = lookupCalldata(1, USDT, '0x095ea7b3')!;
    const amount = descriptor.fields.find(f => f.label === 'Amount')!;
    expect(
      formatEip7730Field(amount, (2n ** 256n - 1n).toString(), descriptor, {
        chainId: 1,
        contractAddress: USDT,
        resolvePath: () => USDT,
      }).warnings,
    ).toEqual([UNLIMITED_APPROVAL_WARNING]);
  });

  it('USD8 Booster names its approval by the True and False enum keys', () => {
    const approval = (approved: bigint) =>
      renderCalldata(
        USD8_BOOSTER,
        `0xa22cb465${word(RECIPIENT)}${word(approved)}`,
      )['Access Rights'];
    expect(approval(1n)).toBe('Grant all');
    expect(approval(0n)).toBe('Deny all');
  });

  it('Aave v2 borrow resolves the token argument and the rate enum', () => {
    const out = renderCalldata(
      AAVE_V2_POOL,
      `0xa415bcad${word(USDT)}${word(AMOUNT)}${word(2n)}${word(0n)}${word(
        RECIPIENT,
      )}`,
    );
    expect(out.intent).toBe('Borrow');
    expect(out['Amount to borrow']).toBe('1.5 USDT');
    expect(out['Interest Rate mode']).toBe('variable');
  });

  describe('Aave V4 takes the token from its reserve map', () => {
    const supply = (reserveId: bigint) =>
      encodeFunctionData({
        abi: [
          parseAbiItem(
            'function supply(uint256 reserveId,uint256 amount,address onBehalfOf)',
          ) as AbiFunction,
        ],
        args: [reserveId, 750_728_116n, RECIPIENT],
      });

    it('shows the amount in the mapped token', () => {
      const out = renderCalldata(AAVE_V4_SPOKE, supply(7n));
      expect(out['Amount to supply']).toBe('750.728116 USDC');
    });

    it('does not use the entry for a reserve the map does not name', () => {
      const described = describeCall({
        chainId: 1,
        contract: AAVE_V4_SPOKE,
        data: supply(99n),
        depth: 0,
      });
      if (described instanceof Promise)
        throw new Error('bundled lookup returned a promise');
      expect(described).toMatchObject({ descriptor: null, rejected: true });
      expect(described.view).not.toBe('descriptor');
    });
  });

  it('Kiln vault: formats come through two includes, with constants and a fixed value', () => {
    const vault = '0x2a4e2dacc45186bed96d9f766cb6be6b0f8a26f1';
    const descriptor = lookupCalldata(1, vault, '0x6e553f65');
    expect(descriptor?.intent).toBe('Deposit');
    const out = renderCalldata(
      vault,
      '0x6e553f65' + word(AMOUNT) + word(RECIPIENT),
    );
    expect(out['Deposit asset']).toBe('1.5 USDC');
    expect(out['Send shares to']).toBe(checksumEthAddress(RECIPIENT));
    expect(
      descriptor!.fields.find(f => f.label === 'Share ticker')?.value,
    ).toBe('kmmUSDC');
  });

  it('1inch v4 on BSC exists only through an include, its constants resolved', () => {
    const swap = lookupCalldata(
      56,
      '0x1111111254fb6c44bac0bed2854e76f90643097d',
      '0xbc80f1a8',
    );
    expect(swap?.intent).toBe('Swap');
    expect(JSON.stringify(swap)).not.toContain('$.metadata.constants');
    expect(swap!.fields[0].params?.nativeCurrencyAddress).toContain(
      '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE',
    );
  });

  describe('USDC TransferWithAuthorization', () => {
    const types = {
      EIP712Domain: [
        { name: 'name', type: 'string' },
        { name: 'version', type: 'string' },
        { name: 'chainId', type: 'uint256' },
        { name: 'verifyingContract', type: 'address' },
      ],
      TransferWithAuthorization: [
        { name: 'from', type: 'address' },
        { name: 'to', type: 'address' },
        { name: 'value', type: 'uint256' },
        { name: 'validAfter', type: 'uint256' },
        { name: 'validBefore', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
      ],
    };
    const domain = {
      name: 'USD Coin',
      version: '2',
      chainId: 1,
      verifyingContract: USDC,
    };
    const message = {
      from: RECIPIENT,
      to: ONEINCH_V5,
      value: AMOUNT.toString(),
      validAfter: '0',
      validBefore: '1800000000',
      nonce: `0x${'11'.repeat(32)}`,
    };
    // The review's own answer for the message.
    const describe = (messageDomain: Record<string, unknown>) => {
      const described = describeMessage(
        {
          types,
          primaryType: 'TransferWithAuthorization',
          domain: messageDomain,
          message,
        },
        undefined,
      );
      if (described instanceof Promise)
        throw new Error('bundled lookup returned a promise');
      return described;
    };

    it('matches by encoded type and renders the amount', () => {
      const described = describe(domain);
      const descriptor = described.descriptor!;
      expect(descriptor.format.intent).toBe('Authorize USDC transfer');
      const out = rows(
        descriptor.format,
        displayMessage(descriptor, described),
      );
      expect(out.Amount).toBe('1.5 USDC');
    });

    it('does not match a message from another domain', () => {
      expect(describe({ ...domain, name: 'Fake Coin' }).descriptor).toBeNull();
    });

    // USDC hashes EIP-712's order, so it would not accept this signature.
    it('signs the domain fields in another order, described by no entry', () => {
      const typed = {
        types: { ...types, EIP712Domain: [...types.EIP712Domain].reverse() },
        primaryType: 'TransferWithAuthorization',
        domain,
        message,
      };
      const signData = Buffer.from(JSON.stringify(typed)).toString('hex');
      expect(classifyEthPayload(signData, 2).kind).toBe('eip712-json');
      expect(describeMessage(typed, undefined)).toEqual({
        descriptor: null,
        rejected: false,
        chainId: 1,
        verifyingContract: USDC,
      });
    });
  });
});

// The least a sentence can be filled with: a checksummed address per address field, a character per other field.
function shortestValues(sentence: string, inputs: readonly AbiParameter[]) {
  const typeAt = (path: string) => {
    let params: readonly AbiParameter[] | undefined = inputs;
    let type: string | undefined;
    for (const name of path.replace(/^#\./, '').split('.')) {
      const param: AbiParameter | undefined = params?.find(
        p => p.name === name,
      );
      type = param?.type;
      params = param && 'components' in param ? param.components : undefined;
    }
    return type;
  };
  const placeholders = sentence.match(/\{[^}]+\}/g) ?? [];
  return placeholders.reduce(
    (sum, p) => sum + (typeAt(p.slice(1, -1)) === 'address' ? 42 : 1),
    0,
  );
}

// A value of any ABI type, so calldata can be built for every bundled signature.
function sample(param: AbiParameter, bytesLength = 400): unknown {
  const array = param.type.match(/^(.*)\[(\d*)\]$/);
  if (array) {
    const inner = { ...param, type: array[1] } as AbiParameter;
    return Array.from({ length: Number(array[2] || 2) }, () =>
      sample(inner, bytesLength),
    );
  }
  if (param.type === 'tuple' && 'components' in param) {
    return Object.fromEntries(
      param.components.map((c, i) => [
        c.name || String(i),
        sample(c, bytesLength),
      ]),
    );
  }
  if (param.type === 'address') return RECIPIENT;
  if (param.type === 'bool') return true;
  if (param.type === 'string') return 'x';
  // Long enough for every byte slice the registry takes.
  if (param.type === 'bytes') return `0x${'12'.repeat(bytesLength)}`;
  if (param.type.startsWith('bytes')) {
    return `0x${'11'.repeat(Number(param.type.slice(5)))}`;
  }
  return 1n;
}

describe('empty arrays', () => {
  const MIDNIGHT_BUNDLES_V2 = '0x0bf30b530f816a619c3f28a3b9f44c441122555d';
  const ARRAY_LABELS = [
    'Collateral token',
    'LLTV',
    'Collateral index',
    'Collateral amount (base units of the token at the index)',
    'Cancel group',
    'Max consumed',
  ];

  function shownRows(nodes: DisplayNode[]): string[] {
    return nodes.flatMap(node =>
      node.kind === 'text' || node.kind === 'address'
        ? [`${node.label}: ${node.value}`]
        : node.kind === 'item'
        ? shownRows(node.nodes)
        : node.kind === 'group'
        ? shownRows(node.rows)
        : [],
    );
  }

  it('Morpho CancelAndMake shows no rows for its empty arrays', () => {
    const format = lookupCalldata(8453, MIDNIGHT_BUNDLES_V2, '0xb4691380')!;
    const item = parseAbiItem(`function ${format.signature}`) as AbiFunction;
    const review = (empty: boolean) => {
      const args = item.inputs.map(p =>
        !empty
          ? sample(p)
          : p.name === 'collateralSupplies' || p.name === 'groupsToCancel'
          ? []
          : p.name === 'market'
          ? { ...(sample(p) as object), collateralParams: [] }
          : sample(p),
      );
      const data = encodeFunctionData({ abi: [item], args });
      const described = describeCall({
        chainId: 8453,
        contract: MIDNIGHT_BUNDLES_V2,
        data,
        value: '0',
        depth: 0,
      });
      if (described instanceof Promise)
        throw new Error('bundled lookup returned a promise');
      expect(described.view).toBe('descriptor');
      return shownRows(
        displayDescriptor(described.descriptor!, {
          chainId: 8453,
          contract: MIDNIGHT_BUNDLES_V2,
          depth: 0,
        }).nodes,
      );
    };
    const count = (shown: string[], label: string) =>
      shown.filter(row => row.startsWith(`${label}: `)).length;
    const full = review(false);
    expect(ARRAY_LABELS.map(label => count(full, label))).toEqual([
      2, 2, 2, 2, 2, 2,
    ]);
    expect(count(full, 'Oracle')).toBe(3);
    const empty = review(true);
    expect(ARRAY_LABELS.map(label => count(empty, label))).toEqual([
      0, 0, 0, 0, 0, 0,
    ]);
    expect(count(empty, 'Oracle')).toBe(1);
    expect(empty.filter(row => row.endsWith(': —'))).toEqual([]);
  });
});

describe('elements 2.1.0 does not define', () => {
  it('no bundled entry needs one', () => {
    const marked = (bundled as unknown as Eip7730Index).formats.filter(
      usesUnsupported,
    );
    expect(marked.map(format => format.signature ?? format.intent)).toEqual([]);
  });
});

describe('visibility rules', () => {
  const DAI = '0x6b175474e89094c44da98b954eedeac495271d0f';
  const encodedType =
    'Permit(address holder,address spender,uint256 nonce,uint256 expiry,bool allowed)';
  const domain = { name: 'Dai Stablecoin', version: '1', chainId: 1 };

  it('hides a DAI permit expiry of zero and shows any other', () => {
    const descriptor = lookupEip712(1, DAI, encodedType, domain)!;
    const labels = (expiry: string) => {
      const source = {
        resolvePath: (path: string) =>
          resolveEip712FieldValue(path, { spender: RECIPIENT, expiry }, {}),
      };
      return descriptor.fields
        .filter(field => isFieldShown(field, source))
        .map(field => field.label);
    };
    expect(labels('0')).not.toContain('Valid until');
    expect(labels('1800000000')).toContain('Valid until');
  });
});

describe('encrypted amounts', () => {
  const CUSDC = '0xe978f22157048e5db8e5d07971376e86671672b2';

  it('shows a confidential transfer amount as the placeholder, the handle only as itself', () => {
    const handle = `0x${'ab'.repeat(32)}`;
    const selector = Object.keys(
      (bundled as unknown as Eip7730Index).contracts[CUSDC] ?? {},
    ).find(key => {
      const format = lookupCalldata(1, CUSDC, key);
      return format?.signature?.startsWith(
        'confidentialTransfer(address to,bytes32 amount)',
      );
    });
    expect(selector).toBeDefined();
    const descriptor = lookupCalldata(1, CUSDC, selector!)!;
    const args = { to: RECIPIENT, amount: handle };
    const container = { to: CUSDC, chainId: 1 };
    const { [ENCRYPTED_VALUE_LABEL]: shownHandle, ...out } = rows(
      descriptor,
      displayDescriptor(
        {
          format: descriptor,
          resolvePath: buildArgsPathResolver(args, container),
          resolveEach: buildArgsEachResolver(args, container),
          miscasedAt: () => false,
        },
        { chainId: 1, contract: CUSDC, depth: 0 },
      ),
    );
    expect(Object.values(out)).toContain('[Encrypted Amount]');
    expect(JSON.stringify(out)).not.toContain('abab');
    expect(shownHandle).toBe(handle);
  });
});

describe('sentences', () => {
  it('fills a real entry sentence the way its fields are shown', () => {
    const token = '0x004e9c3ef86bc1ca1f0bb5c7662861ee93350568';
    const data = '0xa9059cbb' + word(RECIPIENT) + word(150_000_000n);
    const descriptor = lookupCalldata(1, token, '0xa9059cbb')!;
    const { args } = decodeArgsBySignature(descriptor.signature!, data);
    const sentence = interpolateIntent(descriptor, {
      chainId: 1,
      contractAddress: token,
      resolvePath: buildArgsPathResolver(args!, { to: token, chainId: 1 }),
    });
    expect(sentence).toBe(
      'Send 1.5 uniBTC to 0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef',
    );
  });

  it('fills every bundled sentence from calldata built for its signature', () => {
    let filled = 0;
    for (const format of (bundled as unknown as Eip7730Index).formats) {
      if (!format.signature || !format.interpolatedIntent) continue;
      const item = parseAbiItem(`function ${format.signature}`) as AbiFunction;
      const data = encodeFunctionData({
        abi: [item],
        // An address-sized `bytes`: a 400-byte one is past the sentence's value limit.
        args: item.inputs.map(p => sample(p, 20)),
      });
      const resolvePath = buildArgsPathResolver(
        decodeArgsBySignature(format.signature, data).args!,
        { from: RECIPIENT, to: USDT, value: '1', chainId: 1 },
      );
      const sentence = interpolateIntent(format, {
        chainId: 1,
        contractAddress: USDT,
        resolvePath,
      });
      // Slices and negative indices are not read yet.
      if (/\[-|\[\d*:/.test(JSON.stringify(format.fields))) continue;
      if (
        sentence === null &&
        shortestValues(format.interpolatedIntent, item.inputs) >
          MAX_INTERPOLATED_VALUES
      ) {
        continue;
      }
      expect([format.interpolatedIntent, sentence]).not.toEqual([
        format.interpolatedIntent,
        null,
      ]);
      filled += 1;
    }
    expect(filled).toBeGreaterThan(150);
  });
});

describe('every bundled calldata descriptor', () => {
  const formats = (bundled as unknown as Eip7730Index).formats.filter(
    f => f.signature,
  );

  it('decodes calldata built for its own signature, and its field and param paths resolve', () => {
    let paths = 0;
    for (const format of formats) {
      const item = parseAbiItem(`function ${format.signature}`) as AbiFunction;
      const data = encodeFunctionData({
        abi: [item],
        args: item.inputs.map(p => sample(p)),
      });
      const { args } = decodeArgsBySignature(format.signature!, data);
      expect([format.signature, args]).not.toEqual([format.signature, null]);
      const resolve = buildArgsPathResolver(args!, {
        from: RECIPIENT,
        to: USDT,
        value: '0',
        chainId: 1,
      });
      for (const field of format.fields) {
        // `$.` points into the descriptor.
        if (!field.path || field.path.startsWith('$.')) continue;
        expect([format.signature, field.path, resolve(field.path)]).not.toEqual(
          [format.signature, field.path, null],
        );
        paths += 1;
        for (const [key, value] of Object.entries(field.params ?? {})) {
          if (isMapRef(value)) {
            expect(format.metadata?.maps?.[value.map]).toBeDefined();
            expect([
              format.signature,
              value.keyPath,
              resolve(value.keyPath),
            ]).not.toEqual([format.signature, value.keyPath, null]);
            paths += 1;
            continue;
          }
          if (!key.endsWith('Path') || typeof value !== 'string') continue;
          if (value.startsWith('$.')) continue;
          expect([format.signature, key, resolve(value)]).not.toEqual([
            format.signature,
            key,
            null,
          ]);
          paths += 1;
        }
      }
    }
    expect(formats.length).toBeGreaterThan(800);
    expect(paths).toBeGreaterThan(2700);
  });
});
