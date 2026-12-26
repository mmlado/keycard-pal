import { CUSTOM_TOKEN_CAPTION } from '../src/constants/customTokens';
import {
  ADAPTER_PAY_CAPTION,
  ADAPTER_SWEEP_CAPTION,
  ADAPTER_TAKE_CAPTION,
} from '../src/constants/uniswap';

import { setCustomTokens } from '../src/utils/customTokens';
import { displayDecodedCall } from '../src/utils/decodedCallDisplay';
import {
  displayDescriptor,
  type DisplayNode,
} from '../src/utils/eip7730/display';
import {
  buildArgsEachResolver,
  buildArgsPathResolver,
} from '../src/utils/eip7730/paths';
import type { Eip7730Field } from '../src/utils/eip7730/zip';
import type { RouterCommandDetail } from '../src/utils/txParser';
import type { UniversalRouterKind } from '../src/utils/universalRouter';

const RECIPIENT = '0xD3CDa913deb6F4967B2eF3Aa68F5a843da74c4Ef';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const TOKEN = '0x000000000000000000000000000000000000dEaD';
const CUSTOM = {
  chainId: 1,
  address: TOKEN.toLowerCase(),
  symbol: 'FOO',
  decimals: 6,
};
const USDC_TAKEN =
  'Another token on Ethereum Mainnet uses the symbol USDC. Check the contract address.';

function fields(list: Eip7730Field[], args: Record<string, unknown>) {
  const container = { to: RECIPIENT, chainId: 1 };
  return displayDescriptor(
    {
      format: { fields: list },
      resolvePath: buildArgsPathResolver(args, container),
      resolveEach: buildArgsEachResolver(args, container),
      miscasedAt: () => false,
    },
    { chainId: 1, contract: undefined, depth: 0 },
  ).nodes;
}

const byLabel = (nodes: DisplayNode[], label: string) =>
  nodes.find(node => 'label' in node && node.label === label);

afterEach(() => setCustomTokens([]));

describe("the app's own ERC-20 sections", () => {
  const transfer = {
    kind: 'erc20-transfer' as const,
    to: RECIPIENT,
    amount: 1_500_000n,
  };

  it('offers to add an unknown token, on the chain of the call', () => {
    const nodes = displayDecodedCall(transfer, TOKEN.toLowerCase(), 10);
    expect(byLabel(nodes, 'Token contract')).toMatchObject({
      value: TOKEN,
      addToken: { chainId: 10, address: TOKEN },
    });
    expect(nodes.some(node => node.kind === 'token')).toBe(false);
  });

  it('shows a custom token with its caption, its exact amount and no offer', () => {
    setCustomTokens([CUSTOM]);
    const nodes = displayDecodedCall(transfer, TOKEN, 1);
    expect(nodes.find(node => node.kind === 'token')).toEqual({
      kind: 'token',
      token: { symbol: 'FOO', decimals: 6, custom: true },
      caption: CUSTOM_TOKEN_CAPTION,
      warnings: [],
    });
    expect(byLabel(nodes, 'Token contract')).not.toHaveProperty('addToken');
    expect(byLabel(nodes, 'Amount')).toMatchObject({ value: '1.5 FOO' });
  });

  it('warns when the custom symbol is a bundled one on the chain', () => {
    setCustomTokens([{ ...CUSTOM, symbol: 'USDC' }]);
    const nodes = displayDecodedCall(transfer, TOKEN, 1);
    expect(nodes.find(node => node.kind === 'token')).toMatchObject({
      warnings: [USDC_TAKEN],
    });
  });

  it('leaves a bundled token as it was', () => {
    const nodes = displayDecodedCall(transfer, USDC, 1);
    const token = nodes.find(node => node.kind === 'token');
    expect(token).toMatchObject({ warnings: [] });
    expect(token).not.toHaveProperty('caption');
    expect(byLabel(nodes, 'Token contract')).not.toHaveProperty('addToken');
  });
});

describe('a Universal Router command', () => {
  const pull: RouterCommandDetail = {
    kind: 'permit2-transfer',
    token: TOKEN.toLowerCase(),
    recipient: RECIPIENT,
    amount: 1_500_000n,
  };
  const swap: RouterCommandDetail = {
    kind: 'swap',
    pool: 'V3',
    exactOut: false,
    recipient: RECIPIENT,
    amount: 10n ** 18n,
    limit: 1_000_000n,
    path: [WETH, TOKEN.toLowerCase(), USDC],
    fees: [500, 500],
    payerIsUser: false,
    minHopPrices: [],
  };

  const rows = (
    detail: RouterCommandDetail,
    kind: UniversalRouterKind = 'V2_1_2',
  ) => {
    const group = displayDecodedCall(
      {
        kind: 'universal-router-execute',
        deployment: { status: 'listed', kind },
        commands: [
          {
            index: 0,
            command: '0x00',
            name: 'Command',
            allowRevert: false,
            detail,
          },
        ],
      },
      '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85',
      1,
    ).find(node => node.kind === 'group');
    return group?.kind === 'group' ? group.rows : [];
  };

  it('offers to add an unknown token, on every row that names it', () => {
    expect(byLabel(rows(pull), 'Token')).toMatchObject({
      value: TOKEN,
      addToken: { chainId: 1, address: TOKEN },
    });
    expect(byLabel(rows(pull), 'Amount (raw units)')).toMatchObject({
      value: '1500000',
    });
    expect(byLabel(rows(swap), 'Via')).toMatchObject({
      value: TOKEN,
      addToken: { chainId: 1, address: TOKEN },
    });
  });

  it('captions a custom token, gives its amount and makes no offer', () => {
    setCustomTokens([CUSTOM]);
    for (const row of [
      byLabel(rows(pull), 'Token'),
      byLabel(rows(swap), 'Via'),
    ]) {
      expect(row).toMatchObject({
        token: { symbol: 'FOO', custom: true },
        caption: CUSTOM_TOKEN_CAPTION,
      });
      expect(row).not.toHaveProperty('addToken');
    }
    expect(byLabel(rows(pull), 'Amount')).toMatchObject({ value: '1.5 FOO' });
  });

  it('keeps the adapter caption on a custom token that 2.2.0 and 2.3.1 sweep', () => {
    setCustomTokens([CUSTOM]);
    const sweep: RouterCommandDetail = {
      kind: 'sweep',
      token: TOKEN.toLowerCase(),
      recipient: RECIPIENT,
      amountMin: 0n,
    };
    for (const kind of ['V2_2_0', 'V2_3_1'] as const) {
      expect(byLabel(rows(sweep, kind), 'Token')).toMatchObject({
        token: { symbol: 'FOO', custom: true },
        caption: `${CUSTOM_TOKEN_CAPTION}. ${ADAPTER_SWEEP_CAPTION}`,
      });
    }
    expect(byLabel(rows(sweep), 'Token')).toMatchObject({
      caption: CUSTOM_TOKEN_CAPTION,
    });
  });

  it('adds the adapter caption to a custom token that 2.2.0 and 2.3.1 pay or take in a V4 swap', () => {
    setCustomTokens([CUSTOM]);
    const currency = TOKEN.toLowerCase();
    const v4: RouterCommandDetail = {
      kind: 'v4-swap',
      actions: [
        {
          index: 0,
          action: '0x0b',
          name: 'Settle',
          detail: { kind: 'settle', currency, amount: 5n, payerIsUser: true },
        },
        {
          index: 1,
          action: '0x0e',
          name: 'Take',
          detail: { kind: 'take', currency, recipient: RECIPIENT, amount: 5n },
        },
      ],
    };
    const tokens = (kind: UniversalRouterKind) =>
      displayDecodedCall(
        {
          kind: 'universal-router-execute',
          deployment: { status: 'listed', kind },
          commands: [
            {
              index: 0,
              command: '0x10',
              name: 'V4 Swap',
              allowRevert: false,
              detail: v4,
            },
          ],
        },
        '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85',
        1,
      )
        .flatMap(node => (node.kind === 'item' ? node.nodes : []))
        .map(node =>
          node.kind === 'group' ? byLabel(node.rows, 'Token') : undefined,
        );
    for (const kind of ['V2_2_0', 'V2_3_1'] as const) {
      expect(tokens(kind)).toMatchObject([
        {
          token: { symbol: 'FOO', custom: true },
          caption: `${CUSTOM_TOKEN_CAPTION}. ${ADAPTER_PAY_CAPTION}`,
        },
        {
          token: { symbol: 'FOO', custom: true },
          caption: `${CUSTOM_TOKEN_CAPTION}. ${ADAPTER_TAKE_CAPTION}`,
        },
      ]);
    }
    expect(tokens('V2_1_2')).toMatchObject([
      { caption: CUSTOM_TOKEN_CAPTION },
      { caption: CUSTOM_TOKEN_CAPTION },
    ]);
  });
});

describe('a descriptor tokenAmount field', () => {
  const amount = (params: Record<string, unknown>): Eip7730Field => ({
    path: 'amount',
    label: 'Amount',
    format: 'tokenAmount',
    params,
  });

  it('offers to add an unknown token beside its contract', () => {
    const nodes = fields([amount({ token: TOKEN })], { amount: 7n });
    expect(byLabel(nodes, 'Token contract')).toMatchObject({
      value: TOKEN,
      addToken: { chainId: 1, address: TOKEN },
    });
  });

  it('offers the chain the descriptor names for the token, not the request', () => {
    const nodes = fields([amount({ token: TOKEN, chainIdPath: 'dstChain' })], {
      amount: 7n,
      dstChain: 8453n,
    });
    expect(byLabel(nodes, 'Token contract')).toMatchObject({
      addToken: { chainId: 8453, address: TOKEN },
    });
  });

  it('captions a custom token and keeps its contract in view', () => {
    setCustomTokens([CUSTOM]);
    const nodes = fields([amount({ token: TOKEN })], { amount: 7_000_000n });
    expect(byLabel(nodes, 'Amount')).toMatchObject({
      value: '7 FOO',
      caption: CUSTOM_TOKEN_CAPTION,
      warnings: [],
    });
    const contract = byLabel(nodes, 'Token contract');
    expect(contract).toMatchObject({ value: TOKEN });
    expect(contract).not.toHaveProperty('addToken');
  });

  it('adds the duplicate warning to the threshold message too', () => {
    setCustomTokens([{ ...CUSTOM, symbol: 'USDC' }]);
    const nodes = fields([amount({ token: TOKEN, threshold: '1000' })], {
      amount: 5000n,
    });
    expect(byLabel(nodes, 'Amount')).toMatchObject({
      value: 'Unlimited USDC',
      caption: CUSTOM_TOKEN_CAPTION,
    });
    expect(
      (byLabel(nodes, 'Amount') as { warnings: string[] }).warnings,
    ).toContain(USDC_TAKEN);
  });

  it('shows a bundled token with neither caption nor contract row', () => {
    const nodes = fields([amount({ token: USDC })], { amount: 1_500_000n });
    expect(byLabel(nodes, 'Amount')).toMatchObject({ value: '1.5 USDC' });
    expect(byLabel(nodes, 'Amount')).not.toHaveProperty('caption');
    expect(byLabel(nodes, 'Token contract')).toBeUndefined();
  });
});

describe('descriptor address fields that name a token', () => {
  const ticker: Eip7730Field = {
    path: 'token',
    label: 'Token',
    format: 'tokenTicker',
  };
  const tokenOnly: Eip7730Field = {
    path: 'token',
    label: 'Asset',
    format: 'addressName',
    params: { types: ['token'] },
  };

  it.each([
    ['tokenTicker', ticker, 'Token'],
    ['addressName for tokens only', tokenOnly, 'Asset'],
  ])('%s offers to add an unknown token', (_, field, label) => {
    expect(byLabel(fields([field], { token: TOKEN }), label)).toMatchObject({
      kind: 'address',
      addToken: { chainId: 1, address: TOKEN },
    });
  });

  it.each([
    ['tokenTicker', ticker, 'Token'],
    ['addressName for tokens only', tokenOnly, 'Asset'],
  ])('%s captions a custom token', (_, field, label) => {
    setCustomTokens([CUSTOM]);
    const row = byLabel(fields([field], { token: TOKEN }), label);
    expect(row).toMatchObject({
      token: { symbol: 'FOO', custom: true },
      caption: CUSTOM_TOKEN_CAPTION,
    });
    expect(row).not.toHaveProperty('addToken');
  });

  it('makes no offer for an address that may be a wallet', () => {
    const either: Eip7730Field = {
      ...tokenOnly,
      params: { types: ['token', 'wallet'] },
    };
    expect(
      byLabel(fields([either], { token: TOKEN }), 'Asset'),
    ).not.toHaveProperty('addToken');
  });
});
