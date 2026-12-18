import {
  AMBIRE_FALLBACK_HANDLER_WARNING,
  AMBIRE_PRIVILEGE_WARNING,
  AMBIRE_SKIPPED_CALL_WARNING,
  AMBIRE_ZERO_ADDRESS_CALL_WARNING,
} from '../src/constants/ambire';
import { CUSTOM_TOKEN_CAPTION } from '../src/constants/customTokens';
import {
  CALLER_PAYS_ROUTER_BALANCE_WARNING,
  SWAP_PROXY_MSG_SENDER_WARNING,
  UNIVERSAL_ROUTERS,
  UNKNOWN_ROUTER_WARNING,
} from '../src/constants/uniswap';

import { describeCall } from '../src/utils/callDescription';
import { setCustomTokens } from '../src/utils/customTokens';
import { displayDecodedCall } from '../src/utils/decodedCallDisplay';
import { displayInnerCall } from '../src/utils/eip7730/display';
import * as eip7730Lookup from '../src/utils/eip7730/lookup';
import type {
  DecodedCall,
  RouterCommandDetail,
  RouterSwap,
} from '../src/utils/txParser';

import { now, outline } from './displayOutline.testUtils';
import ambireTxs from './fixtures/ambire/transactions.json';

const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const USDT = '0xdAC17F958D2ee523a2206206994597C13D831ec7';
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2';
const UNKNOWN_TOKEN = '0x00000000000000000000000000000000000BeeF0';
const ACCOUNT = '0x2Bb4AE547bF2892Ec719e02E5dab4f523F17F972';
const SWAP_PROXY = '0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9';
const ROUTER = '0x23617e59A5925b2A4Bf75d73ff6711cD0b29De85';
const FEE_COLLECTOR = '0x942f9CE5D9a33a82F88D233AEb3292E680230348';
const MSG_SENDER = '0x0000000000000000000000000000000000000001';
const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
const ZERO = '0x0000000000000000000000000000000000000000';
const CONTRACT_BALANCE = 2n ** 255n;

// What the app decodes itself, whatever a later registry describes.
beforeEach(() => {
  jest.spyOn(eip7730Lookup, 'lookupCalldata').mockReturnValue(null);
});

afterEach(() => {
  jest.restoreAllMocks();
  setCustomTokens([]);
});

function transaction(tx: { to: string; input: string }): string[] {
  const request = { chainId: 1, contract: tx.to, data: tx.input, depth: 0 };
  return outline(displayInnerCall(request, now(describeCall(request))));
}

const swap = (overrides: Partial<RouterSwap>): RouterSwap => ({
  kind: 'swap',
  pool: 'V3',
  exactOut: false,
  recipient: FEE_COLLECTOR,
  amount: 25_000_000n,
  limit: 10n ** 16n,
  path: [USDC, WETH],
  fees: [500],
  payerIsUser: false,
  minHopPrices: [],
  ...overrides,
});

function routerNodes(
  details: RouterCommandDetail[],
  viaProxy = false,
  proxiedRouter = ROUTER,
) {
  const execute = {
    deadline: '1800000000',
    commands: details.map((detail, index) => ({
      index,
      command: '0x00',
      name: 'Command',
      allowRevert: false,
      detail,
    })),
  };
  const call: DecodedCall = viaProxy
    ? {
        kind: 'swap-proxy-execute',
        router: proxiedRouter,
        token: USDC,
        amount: 25_000_000n,
        execute,
      }
    : { kind: 'universal-router-execute', ...execute };
  return displayDecodedCall(call, viaProxy ? SWAP_PROXY : ROUTER, 1, 0);
}

const router = (details: RouterCommandDetail[], viaProxy = false) =>
  outline(routerNodes(details, viaProxy));

describe('a real Ambire swap', () => {
  it('shows the tokens, the amounts and the recipient of each step', () => {
    expect(transaction(ambireTxs.executeBySenderSwap)).toEqual([
      '# Ambire Account Batch',
      'Call 1 of 2',
      '  Value: 0',
      '  # ERC-20 Approve',
      '  token USDC',
      `  Token contract: ${USDC}`,
      `  Spender: ${SWAP_PROXY}`,
      '  Allowance: 25 USDC',
      'Call 2 of 2',
      '  Value: 0',
      `  Contract: ${SWAP_PROXY}`,
      '  # Uniswap SwapProxy',
      `  Token: ${USDC} [USDC]`,
      '  Sent to router: 25 USDC',
      `  Router: ${ROUTER}`,
      '  # Uniswap Universal Router',
      '  Deadline: 1797271051',
      '  group',
      '    Command 1: V3 Swap Exact In',
      `    Token in: ${USDC} [USDC]`,
      '    Amount in: 25 USDC',
      `    Token out: ${WETH} [WETH]`,
      '    Minimum out: 0 WETH',
      '    Pool fee: 0.01%',
      '    Recipient: The router (ADDRESS_THIS)',
      '    Paid by: The router',
      '  group',
      '    Command 2: Pay Portion Full Precision',
      `    Token: ${WETH} [WETH]`,
      "    Portion: 0.5% of the router's balance",
      `    Recipient: ${FEE_COLLECTOR}`,
      '  group',
      '    Command 3: Unwrap WETH',
      '    Minimum: 0.017171399122616693 ETH',
      `    Recipient: ${ACCOUNT}`,
      '  group',
      '    Command 4: Sweep',
      '    Token: ETH',
      '    Minimum: 0',
      `    Recipient: ${ACCOUNT}`,
    ]);
  });

  it('names the account a deployment creates, which is the one its route pays', () => {
    const lines = transaction(ambireTxs.deployAndExecute);
    const account = '0xb05c6585F56e71E38B5f07a919a9dF37f6d02A70';
    expect(lines.slice(0, 2)).toEqual([
      '# Ambire Account Deployment',
      `Account: ${account}`,
    ]);
    expect(ambireTxs.deployAndExecute.input).toContain(
      account.slice(2).toLowerCase(),
    );
    expect(lines).toContain('Call 3 of 3');
    expect(lines[lines.length - 1]).toBe('Signature: 66 bytes');
  });

  it('leaves the account out when the factory address is not an address', () => {
    const call = {
      kind: 'ambire-batch' as const,
      entry: 'deployAndExecute' as const,
      calls: [],
      deploy: { code: '0x6000', salt: 1n },
    };
    expect(outline(displayDecodedCall(call, 'hello', 1, 0))).toEqual([
      '# Ambire Account Deployment',
      'Calls: None',
    ]);
  });
});

describe('an Ambire account batch', () => {
  const toZero = { to: ZERO, value: 0n, data: '0xdeadbeef' };

  it('says which accounts skip a call to the zero address and which make it', () => {
    expect(
      outline(
        displayDecodedCall(
          { kind: 'ambire-batch', entry: 'executeBySender', calls: [toZero] },
          ACCOUNT,
          1,
          0,
        ),
      ).slice(0, 4),
    ).toEqual([
      '# Ambire Account Batch',
      'Call 1 of 1',
      '  Value: 0',
      `  ! ${AMBIRE_ZERO_ADDRESS_CALL_WARNING}`,
    ]);
  });

  it('gives no such warning for a single call, which the account makes as written', () => {
    const lines = outline(
      displayDecodedCall(
        {
          kind: 'ambire-batch',
          entry: 'executeBySelfSingle',
          calls: [toZero],
        },
        ACCOUNT,
        1,
        0,
      ),
    );
    expect(lines).not.toContain(`  ! ${AMBIRE_ZERO_ADDRESS_CALL_WARNING}`);
    expect(lines).not.toContain(`  ! ${AMBIRE_SKIPPED_CALL_WARNING}`);
  });

  it('says when a batch holds no calls', () => {
    expect(
      outline(
        displayDecodedCall(
          { kind: 'ambire-batch', entry: 'executeBySelf', calls: [] },
          ACCOUNT,
          1,
          0,
        ),
      ),
    ).toEqual(['# Ambire Account Batch', 'Calls: None']);
  });

  it('warns when a privilege hands the account to another address', () => {
    const privilege = `0x${'00'.repeat(31)}01`;
    expect(
      outline(
        displayDecodedCall(
          { kind: 'ambire-set-privilege', address: FEE_COLLECTOR, privilege },
          ACCOUNT,
          1,
          0,
        ),
      ),
    ).toEqual([
      '# Ambire Account Privilege',
      `Address: ${FEE_COLLECTOR}`,
      `Privilege: ${privilege}`,
      `  ! ${AMBIRE_PRIVILEGE_WARNING}`,
    ]);
    expect(
      outline(
        displayDecodedCall(
          {
            kind: 'ambire-set-privilege',
            address: FEE_COLLECTOR,
            privilege: `0x${'00'.repeat(32)}`,
          },
          ACCOUNT,
          1,
          0,
        ),
      ),
    ).toContain('Privilege: None');
  });

  it('names the fallback handler a v2 account runs for any caller', () => {
    const fallback = (privilege: string) =>
      outline(
        displayDecodedCall(
          {
            kind: 'ambire-set-privilege',
            address: '0x0000000000000000000000000000000000006969',
            privilege,
          },
          ACCOUNT,
          1,
          0,
        ),
      );
    expect(
      fallback(`0x${'ff'.repeat(12)}${FEE_COLLECTOR.slice(2).toLowerCase()}`),
    ).toEqual([
      '# Ambire Account Fallback Handler',
      `Fallback handler: ${FEE_COLLECTOR}`,
      `  ! ${AMBIRE_FALLBACK_HANDLER_WARNING}`,
    ]);
    expect(fallback(`0x${'00'.repeat(32)}`)).toEqual([
      '# Ambire Account Fallback Handler',
      'Fallback handler: None',
    ]);
  });
});

describe('Universal Router rows', () => {
  it('names the caller and SwapProxy for MSG_SENDER, and warns through SwapProxy', () => {
    const detail = swap({ recipient: MSG_SENDER, payerIsUser: true });
    const direct = router([detail]);
    expect(direct).toContain('  Recipient: The caller (MSG_SENDER)');
    expect(direct).toContain('  Paid by: The caller, through Permit2');
    expect(direct).not.toContain(`    ! ${SWAP_PROXY_MSG_SENDER_WARNING}`);

    const proxied = router([detail], true);
    expect(proxied[0]).toBe('# Uniswap SwapProxy');
    const recipient = proxied.indexOf('  Recipient: SwapProxy (MSG_SENDER)');
    expect(proxied.slice(recipient, recipient + 3)).toEqual([
      '  Recipient: SwapProxy (MSG_SENDER)',
      `    ! ${SWAP_PROXY_MSG_SENDER_WARNING}`,
      '  Paid by: SwapProxy, through Permit2',
    ]);
  });

  it('warns about a SwapProxy router no Uniswap deployment lists', () => {
    expect(router([], true).slice(0, 4)).toEqual([
      '# Uniswap SwapProxy',
      `Token: ${USDC} [USDC]`,
      'Sent to router: 25 USDC',
      `Router: ${ROUTER}`,
    ]);
    const unknown = outline(routerNodes([], true, FEE_COLLECTOR));
    expect(unknown.slice(3, 5)).toEqual([
      `Router: ${FEE_COLLECTOR}`,
      `  ! ${UNKNOWN_ROUTER_WARNING}`,
    ]);
    const otherChain = outline(
      displayDecodedCall(
        {
          kind: 'swap-proxy-execute',
          router: ROUTER,
          token: USDC,
          amount: 1n,
          execute: { commands: [] },
        },
        SWAP_PROXY,
        // Gnosis, where Uniswap lists no Universal Router.
        100,
        0,
      ),
    );
    expect(otherChain).toContain(`  ! ${UNKNOWN_ROUTER_WARNING}`);
  });

  it('knows a router only on the chain Uniswap deployed it on', () => {
    // Router 2.1.2 on Arc, UnsupportedProtocol at the same address on Elysium.
    const arcRouter = '0x8702463e73f74d0b6765abceb314ef07acb92650';
    expect(UNIVERSAL_ROUTERS.get(5042)?.has(arcRouter)).toBe(true);
    expect(UNIVERSAL_ROUTERS.get(99901)?.has(arcRouter)).toBe(false);
    // Arc's and Robinhood's testnets, and another chain named Elysium.
    expect([5042002, 46630, 1339].some(id => UNIVERSAL_ROUTERS.has(id))).toBe(
      false,
    );
  });

  it('shows the most sold and the amount bought of an exact output swap', () => {
    expect(
      router([swap({ exactOut: true, amount: 10n ** 18n, limit: 4_000_000n })]),
    ).toEqual(
      expect.arrayContaining(['  Maximum in: 4 USDC', '  Amount out: 1 WETH']),
    );
  });

  it("names the router's whole balance and a V2 input already in the pool", () => {
    expect(router([swap({ amount: CONTRACT_BALANCE })])).toContain(
      "  Amount in: The router's whole balance",
    );
    expect(
      router([
        swap({
          pool: 'V2',
          amount: CONTRACT_BALANCE,
          payerIsUser: true,
          fees: [],
        }),
      ]),
    ).toContain("  Amount in: The router's whole balance");
    expect(router([swap({ pool: 'V2', amount: 0n, fees: [] })])).toContain(
      '  Amount in: Already sent to the pool',
    );
  });

  it('makes the caller pay a V3 swap as much as the router holds', () => {
    const lines = router([
      swap({ amount: CONTRACT_BALANCE, payerIsUser: true }),
    ]);
    const amount = lines.indexOf("  Amount in: Equal to the router's balance");
    expect(lines.slice(amount, amount + 2)).toEqual([
      "  Amount in: Equal to the router's balance",
      `    ! ${CALLER_PAYS_ROUTER_BALANCE_WARNING}`,
    ]);
  });

  it('lists the tokens a route passes through, its fees and hop prices', () => {
    const lines = router([
      swap({
        path: [WETH, USDT, USDC],
        fees: [500, 3000],
        minHopPrices: [7n, 8n],
      }),
    ]);
    expect(lines).toEqual(
      expect.arrayContaining([
        `  Via: ${USDT} [USDT]`,
        '  Pool fees: 0.05%, 0.3%',
        '  Minimum hop prices: 7, 8',
      ]),
    );
  });

  it('shows a token the route passes through as any other token row', () => {
    const hop = swap({ path: [WETH, UNKNOWN_TOKEN.toLowerCase(), USDC] });
    const group = routerNodes([hop]).find(node => node.kind === 'group');
    expect(
      group?.kind === 'group' && group.rows.find(row => row.label === 'Via'),
    ).toMatchObject({
      value: UNKNOWN_TOKEN,
      addToken: { chainId: 1, address: UNKNOWN_TOKEN },
    });

    setCustomTokens([
      {
        chainId: 1,
        address: UNKNOWN_TOKEN.toLowerCase(),
        symbol: 'HOPX',
        decimals: 18,
      },
    ]);
    const lines = router([hop]);
    const via = lines.indexOf(`  Via: ${UNKNOWN_TOKEN} [HOPX]`);
    expect(lines.slice(via, via + 2)).toEqual([
      `  Via: ${UNKNOWN_TOKEN} [HOPX]`,
      `    (${CUSTOM_TOKEN_CAPTION})`,
    ]);
  });

  it('gives a token nothing knows its raw units, and offers to add it', () => {
    const detail: RouterCommandDetail = {
      kind: 'permit2-transfer',
      token: UNKNOWN_TOKEN,
      recipient: ADDRESS_THIS,
      amount: 42n,
    };
    const group = displayDecodedCall(
      {
        kind: 'universal-router-execute',
        commands: [
          {
            index: 0,
            command: '0x02',
            name: 'Permit2 Transfer From',
            allowRevert: false,
            detail,
          },
        ],
      },
      ROUTER,
      1,
      0,
    ).find(node => node.kind === 'group');
    expect(group?.kind === 'group' && group.rows[1]).toMatchObject({
      label: 'Token',
      addToken: { chainId: 1, address: UNKNOWN_TOKEN },
    });
    expect(router([detail])).toEqual([
      '# Uniswap Universal Router',
      'Deadline: 1800000000',
      'group',
      '  Command 1: Command',
      `  Token: ${UNKNOWN_TOKEN}`,
      '  Amount (raw units): 42',
      '  Recipient: The router (ADDRESS_THIS)',
    ]);
  });

  it('shows a portion in basis points, wrapping, and a balance check', () => {
    expect(
      router([
        {
          kind: 'pay-portion',
          token: ZERO,
          recipient: FEE_COLLECTOR,
          bips: 25n,
        },
        { kind: 'wrap-eth', recipient: ADDRESS_THIS, amount: CONTRACT_BALANCE },
        {
          kind: 'balance-check',
          owner: ACCOUNT,
          token: USDC,
          minBalance: 1_000_000n,
        },
      ]).slice(2),
    ).toEqual([
      'group',
      '  Command 1: Command',
      '  Token: ETH',
      "  Portion: 0.25% of the router's balance",
      `  Recipient: ${FEE_COLLECTOR}`,
      'group',
      '  Command 2: Command',
      "  Amount: The router's whole balance",
      '  Recipient: The router (ADDRESS_THIS)',
      'group',
      '  Command 3: Command',
      `  Owner: ${ACCOUNT}`,
      `  Token: ${USDC} [USDC]`,
      '  Minimum balance: 1 USDC',
    ]);
  });
});
