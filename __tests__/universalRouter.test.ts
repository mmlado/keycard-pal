import {
  isSwapProxy,
  routerByte,
  routerDeployment,
  routerRules,
  type RouterDeployment,
  type UniversalRouterKind,
} from '../src/utils/universalRouter';

const listed = (kind: UniversalRouterKind): RouterDeployment => ({
  status: 'listed',
  kind,
});
const UNLISTED: RouterDeployment = { status: 'unlisted', kind: null };
const UNPUBLISHED_BUILD: RouterDeployment = {
  status: 'unpublished-build',
  kind: null,
};

describe('routerDeployment', () => {
  it('finds a deployment by its chain and address, in any case', () => {
    const router = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af';
    expect(routerDeployment(1, router)).toEqual(listed('V2'));
    expect(routerDeployment(1, router.toLowerCase())).toEqual(listed('V2'));
    expect(routerDeployment(1, `0x${router.slice(2).toUpperCase()}`)).toEqual(
      listed('V2'),
    );
  });

  it('knows an address only on the chains Uniswap deployed a router at', () => {
    const address = '0x8702463e73f74d0b6765abceb314ef07acb92650';
    expect(routerDeployment(5042, address)).toEqual(listed('V2_1_2'));
    expect(routerDeployment(84532, address)).toEqual(listed('V2_1_2'));
    // Soneium and Elysium list another Uniswap contract at it.
    expect(routerDeployment(1868, address)).toEqual(UNLISTED);
    expect(routerDeployment(99901, address)).toEqual(UNLISTED);
  });

  it('marks only the build Uniswap lists at the 2.1.1 address on Tempo as having no published source', () => {
    const address = '0xFdf682F51FE81Aa4898F0AE2163d8A55c127fbC7';
    expect(routerDeployment(4217, address)).toEqual(UNPUBLISHED_BUILD);
    expect(routerDeployment(4217, address.toLowerCase())).toEqual(
      UNPUBLISHED_BUILD,
    );
    for (const chainId of [130, 143, 8453, 7777777]) {
      expect(routerDeployment(chainId, address)).toEqual(listed('V2_1_1'));
    }
    expect(routerDeployment(1, address)).toEqual(UNLISTED);
    expect(
      routerDeployment(4217, '0x182a927119d56008d921126764bf884221b10f59'),
    ).toEqual(listed('V2_1_2'));
    expect(
      routerDeployment(4217, '0x0000000000f3c8b616435bd4cf6fd1486afd02c8'),
    ).toEqual(listed('V2_3_1'));
  });

  it('answers unlisted without a chain or an address', () => {
    const router = '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af';
    expect(routerDeployment(undefined, router)).toEqual(UNLISTED);
    expect(routerDeployment(1, undefined)).toEqual(UNLISTED);
    expect(routerDeployment(1, '')).toEqual(UNLISTED);
    expect(
      routerDeployment(undefined, '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7'),
    ).toEqual(UNLISTED);
  });
});

describe('isSwapProxy', () => {
  it('knows both SwapProxy addresses, in any case', () => {
    expect(isSwapProxy(1, '0x0000000085E102724E78ecd2F45dc9cA239AFfaD')).toBe(
      true,
    );
    expect(isSwapProxy(1, '0x02E5be68D46DAc0B524905bfF209cf47EE6dB2a9')).toBe(
      true,
    );
    expect(
      isSwapProxy(4217, '0x02e5be68d46dac0b524905bff209cf47ee6db2a9'),
    ).toBe(true);
  });

  it('knows the second address on Robinhood, Arc and zkSync Era, which run the same code there', () => {
    for (const chainId of [324, 4663, 5042]) {
      expect(
        isSwapProxy(chainId, '0x02e5be68d46dac0b524905bff209cf47ee6db2a9'),
      ).toBe(true);
    }
  });

  it('knows an address only on the chains it is a SwapProxy on', () => {
    expect(
      isSwapProxy(4217, '0x0000000085e102724e78ecd2f45dc9ca239affad'),
    ).toBe(false);
    expect(isSwapProxy(999, '0x02e5be68d46dac0b524905bff209cf47ee6db2a9')).toBe(
      false,
    );
    expect(isSwapProxy(1, '0x66a9893cC07D91D95644AEDD05D03f95e1dBA8Af')).toBe(
      false,
    );
  });

  it('answers false without a chain or an address', () => {
    const proxy = '0x02e5be68d46dac0b524905bff209cf47ee6db2a9';
    expect(isSwapProxy(undefined, proxy)).toBe(false);
    expect(isSwapProxy(1, undefined)).toBe(false);
    expect(isSwapProxy(1, '')).toBe(false);
  });
});

describe('routerByte', () => {
  it('masks the byte as the router does before it looks it up', () => {
    expect(routerByte('V1', 0xa1)).toEqual({
      byte: 0x01,
      effect: 'run',
      command: 'V3_SWAP_EXACT_OUT',
    });
    expect(routerByte('V2', 0xa1)).toEqual({
      byte: 0x21,
      effect: 'run',
      command: 'EXECUTE_SUB_PLAN',
    });
    expect(routerByte('V2_1_2', 0xc0)).toEqual({
      byte: 0x40,
      effect: 'run',
      command: 'ACROSS_V4_DEPOSIT_V3',
    });
  });

  it('tells a byte the router rejects from one it skips', () => {
    expect(routerByte('V1_2_V2Support', 0x14)).toEqual({
      byte: 0x14,
      effect: 'idle',
    });
    expect(routerByte('V2', 0x14)).toEqual({
      byte: 0x14,
      effect: 'run',
      command: 'V4_POSITION_MANAGER_CALL',
    });
    expect(routerByte('V2', 0x22)).toEqual({ byte: 0x22, effect: 'reject' });
  });

  it('names only the shared bytes of an unlisted router', () => {
    expect(routerByte(null, 0x8b)).toEqual({
      byte: 0x0b,
      effect: 'run',
      command: 'WRAP_ETH',
    });
    expect(routerByte(null, 0x07)).toEqual({ byte: 0x07, effect: 'unknown' });
    expect(routerByte(null, 0x40)).toEqual({ byte: 0x40, effect: 'unknown' });
  });
});

describe('routerRules', () => {
  it('reads hop prices from 2.1 on and resolved amounts on 2.3.1 only', () => {
    expect(routerRules('V2')).toMatchObject({
      hopPrices: false,
      resolvedAmounts: false,
    });
    expect(routerRules('V2_2_0')).toMatchObject({
      hopPrices: true,
      resolvedAmounts: false,
      balanceOwnerMapped: false,
    });
    expect(routerRules('V2_3_1')).toEqual({
      hopPrices: true,
      permit2RecipientMapped: true,
      balanceOwnerMapped: true,
      resolvedAmounts: true,
      permissionsAdapters: true,
      sweepMinimumUint256: true,
      rejectsZeroBips: false,
      rejectsEmptyPath: true,
    });
  });

  it('rejects an empty V4 swap path on 2.3.1 only', () => {
    for (const kind of [
      'V1',
      'V1_2_V2Support',
      'V1_2_NoV2Support',
      'V2',
      'V2_NoV2V3Support',
      'V2_1_1',
      'V2_1_2',
      'V2_2_0',
    ] as const) {
      expect(routerRules(kind).rejectsEmptyPath).toBe(false);
    }
    expect(routerRules('V2_3_1').rejectsEmptyPath).toBe(true);
  });

  it('reads a sweep minimum as a uint256 on 1.0 and 2.3.1 only', () => {
    expect(routerRules('V1').sweepMinimumUint256).toBe(true);
    expect(routerRules('V2_3_1').sweepMinimumUint256).toBe(true);
    for (const kind of [
      'V1_2_V2Support',
      'V1_2_NoV2Support',
      'V2',
      'V2_NoV2V3Support',
      'V2_1_1',
      'V2_1_2',
      'V2_2_0',
    ] as const) {
      expect(routerRules(kind).sweepMinimumUint256).toBe(false);
    }
  });

  it('reads permissions adapters on 2.2.0 and 2.3.1 only', () => {
    for (const kind of [
      'V1',
      'V1_2_V2Support',
      'V1_2_NoV2Support',
      'V2',
      'V2_NoV2V3Support',
      'V2_1_1',
      'V2_1_2',
    ] as const) {
      expect(routerRules(kind).permissionsAdapters).toBe(false);
    }
    expect(routerRules('V2_2_0').permissionsAdapters).toBe(true);
    expect(routerRules('V2_3_1').permissionsAdapters).toBe(true);
  });

  it('rejects a portion of 0 bips on 1.0 and 1.2 only', () => {
    for (const kind of ['V1', 'V1_2_V2Support', 'V1_2_NoV2Support'] as const) {
      expect(routerRules(kind).rejectsZeroBips).toBe(true);
    }
    for (const kind of [
      'V2',
      'V2_NoV2V3Support',
      'V2_1_1',
      'V2_1_2',
      'V2_2_0',
      'V2_3_1',
    ] as const) {
      expect(routerRules(kind).rejectsZeroBips).toBe(false);
    }
  });

  it('reads the input of an unlisted router as version 1.0 does, but a sweep minimum as 1.2 does, and rejects no 0 bips', () => {
    expect(routerRules(null)).toEqual({
      hopPrices: false,
      permit2RecipientMapped: false,
      balanceOwnerMapped: false,
      resolvedAmounts: false,
      permissionsAdapters: false,
      sweepMinimumUint256: false,
      rejectsZeroBips: false,
      rejectsEmptyPath: false,
    });
    expect(routerRules('V1').permit2RecipientMapped).toBe(false);
    expect(routerRules('V1_2_NoV2Support').permit2RecipientMapped).toBe(true);
  });
});
