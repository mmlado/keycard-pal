/* eslint-disable no-bitwise */

/** A Universal Router deployment, by its name in Uniswap/universal-router's deploy-addresses. */
export type UniversalRouterKind =
  | 'V1'
  | 'V1_2_V2Support'
  | 'V1_2_NoV2Support'
  | 'V2'
  | 'V2_NoV2V3Support'
  | 'V2_1_1'
  | 'V2_1_2'
  | 'V2_2_0'
  | 'V2_3_1';

export type RouterCommand =
  | 'V3_SWAP_EXACT_IN'
  | 'V3_SWAP_EXACT_OUT'
  | 'PERMIT2_TRANSFER_FROM'
  | 'PERMIT2_PERMIT_BATCH'
  | 'SWEEP'
  | 'TRANSFER'
  | 'PAY_PORTION'
  | 'PAY_PORTION_FULL_PRECISION'
  | 'V2_SWAP_EXACT_IN'
  | 'V2_SWAP_EXACT_OUT'
  | 'PERMIT2_PERMIT'
  | 'WRAP_ETH'
  | 'UNWRAP_WETH'
  | 'PERMIT2_TRANSFER_FROM_BATCH'
  | 'BALANCE_CHECK_ERC20'
  | 'UNWRAP_WETH_EXACT'
  | 'SEAPORT'
  | 'SEAPORT_V1_4'
  | 'SEAPORT_V1_5'
  | 'LOOKS_RARE_721'
  | 'LOOKS_RARE_1155'
  | 'LOOKS_RARE_V2'
  | 'NFTX'
  | 'CRYPTOPUNKS'
  | 'OWNER_CHECK_721'
  | 'OWNER_CHECK_1155'
  | 'SWEEP_ERC721'
  | 'SWEEP_ERC1155'
  | 'X2Y2_721'
  | 'X2Y2_1155'
  | 'SUDOSWAP'
  | 'NFT20'
  | 'FOUNDATION'
  | 'ELEMENT_MARKET'
  | 'APPROVE_ERC20'
  | 'V4_SWAP'
  | 'V3_POSITION_MANAGER_PERMIT'
  | 'V3_POSITION_MANAGER_CALL'
  | 'V4_INITIALIZE_POOL'
  | 'V4_POSITION_MANAGER_CALL'
  | 'EXECUTE_SUB_PLAN'
  | 'ACROSS_V4_DEPOSIT_V3'
  | 'RESOLVE'
  | 'V4_PROTOCOL_FEE_UPDATE'
  | 'V3_PROTOCOL_FEE_UPDATE';

export const ROUTER_COMMAND_NAMES: Readonly<Record<RouterCommand, string>> = {
  V3_SWAP_EXACT_IN: 'V3 Swap Exact In',
  V3_SWAP_EXACT_OUT: 'V3 Swap Exact Out',
  PERMIT2_TRANSFER_FROM: 'Permit2 Transfer From',
  PERMIT2_PERMIT_BATCH: 'Permit2 Permit Batch',
  SWEEP: 'Sweep',
  TRANSFER: 'Transfer',
  PAY_PORTION: 'Pay Portion',
  PAY_PORTION_FULL_PRECISION: 'Pay Portion Full Precision',
  V2_SWAP_EXACT_IN: 'V2 Swap Exact In',
  V2_SWAP_EXACT_OUT: 'V2 Swap Exact Out',
  PERMIT2_PERMIT: 'Permit2 Permit',
  WRAP_ETH: 'Wrap ETH',
  UNWRAP_WETH: 'Unwrap WETH',
  PERMIT2_TRANSFER_FROM_BATCH: 'Permit2 Transfer From Batch',
  BALANCE_CHECK_ERC20: 'Balance Check ERC-20',
  UNWRAP_WETH_EXACT: 'Unwrap WETH Exact',
  SEAPORT: 'Seaport',
  SEAPORT_V1_4: 'Seaport 1.4',
  SEAPORT_V1_5: 'Seaport 1.5',
  LOOKS_RARE_721: 'LooksRare ERC-721',
  LOOKS_RARE_1155: 'LooksRare ERC-1155',
  LOOKS_RARE_V2: 'LooksRare V2',
  NFTX: 'NFTX',
  CRYPTOPUNKS: 'CryptoPunks',
  OWNER_CHECK_721: 'Owner Check ERC-721',
  OWNER_CHECK_1155: 'Owner Check ERC-1155',
  SWEEP_ERC721: 'Sweep ERC-721',
  SWEEP_ERC1155: 'Sweep ERC-1155',
  X2Y2_721: 'X2Y2 ERC-721',
  X2Y2_1155: 'X2Y2 ERC-1155',
  SUDOSWAP: 'Sudoswap',
  NFT20: 'NFT20',
  FOUNDATION: 'Foundation',
  ELEMENT_MARKET: 'Element Market',
  APPROVE_ERC20: 'Approve ERC-20',
  V4_SWAP: 'V4 Swap',
  V3_POSITION_MANAGER_PERMIT: 'V3 Position Manager Permit',
  V3_POSITION_MANAGER_CALL: 'V3 Position Manager Call',
  V4_INITIALIZE_POOL: 'V4 Initialize Pool',
  V4_POSITION_MANAGER_CALL: 'V4 Position Manager Call',
  EXECUTE_SUB_PLAN: 'Execute Sub Plan',
  ACROSS_V4_DEPOSIT_V3: 'Across V4 Deposit V3',
  RESOLVE: 'Resolve',
  V4_PROTOCOL_FEE_UPDATE: 'V4 Protocol Fee Update',
  V3_PROTOCOL_FEE_UPDATE: 'V3 Protocol Fee Update',
};

type DeploymentTable = Readonly<
  Record<number, Partial<Record<UniversalRouterKind, string>>>
>;

// Uniswap/universal-router deploy-addresses at 9df87d0, routers only.
const DEPLOYMENTS: DeploymentTable = {
  1: {
    V1: '0xef1c6e67703c7bd7107eed8303fbe6ec2554bf6b',
    V1_2_V2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
    V2: '0x66a9893cc07d91d95644aedd05d03f95e1dba8af',
    V2_1_1: '0x4c82d1fbfe28c977cbb58d8c7ff8fcf9f70a2cca',
    V2_1_2: '0x23617e59a5925b2a4bf75d73ff6711cd0b29de85',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  5: {
    V1: '0x4648a43b2c14da09fdf82b161150d3f634f40491',
    V1_2_V2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
  },
  10: {
    V1: '0xb555edf5dcf85f42ceef1f3630a52a108e55a654',
    V1_2_V2Support: '0xcb1355ff08ab38bbce60111f1bb2b784be25d7e8',
    V1_2_NoV2Support: '0xec8b0f7ffe3ae75d7ffab09429e3675bb63503e4',
    V2: '0x851116d9223fabed8e56c0e6b8ad0c31d98b3507',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xc09255d86db563cbc11c2fcf4a0c512e160111b4',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  56: {
    V1: '0x5dc88340e1c5c6366864ee415d6034cadd1a9897',
    V1_2_V2Support: '0x4dae2f939acf50408e13d58534ff8c2776d45265',
    V1_2_NoV2Support: '0xec8b0f7ffe3ae75d7ffab09429e3675bb63503e4',
    V2: '0x1906c1d672b88cd1b9ac7593301ca990f94eae07',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xdc264714f68d84cf29bc605589405e78bdbe7c9f',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  130: {
    V2: '0xef740bf23acae26f6492b10de645d6b98dc8eaf3',
    V2_1_1: '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7',
    V2_1_2: '0xd1b797d92d87b688193a2b976efc8d577d204343',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  137: {
    V1: '0x4c60051384bd2d3c01bfc845cf5f4b44bcbe9de5',
    V1_2_V2Support: '0xec7be89e9d109e7e3fec59c222cf297125fefda2',
    V1_2_NoV2Support: '0x643770e279d5d0733f21d6dc03a8efbabf3255b4',
    V2: '0x1095692a6237d83c6a72f3f5efedb9a670c49223',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xdc264714f68d84cf29bc605589405e78bdbe7c9f',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  143: {
    V2_1_1: '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7',
    V2_1_2: '0xa6ce4f10d83dbddac17e68e1837ca9ce6a1b596e',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  196: {
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x1cd182c94fcf42277b80dbb9060f88024809e61e',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  420: {
    V1: '0x4648a43b2c14da09fdf82b161150d3f634f40491',
    V1_2_NoV2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
  },
  480: {
    V1_2_V2Support: '0x7a250d5630b4cf539739df2c5dacb4c659f2488d',
    V2: '0x8ac7bee993bb44dab564ea4bc9ea67bf9eb5e743',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xf025e0fe9e331a0ef05c2ad3c4e9c64b625cda6f',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  999: {
    V2_1_2: '0xed270a1bcdc63cf1356d695e7f40961d4819d6bf',
    V2_2_0: '0xe783de89a7f0408687f051e3e6d0beb62719ebad',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  1301: {
    V2: '0x986dadb82491834f6d17bd3287eb84be0b4d4cc7',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xdf38f24fe153761634be942f9d859f3dba857e95',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  1868: {
    V2_NoV2V3Support: '0x4cded7edf52c8aa5259a54ec6a3ce7c6d2a455df',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x661e93cca42afacb172121ef892830ca3b70f08d',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  4217: {
    V2_1_2: '0x182a927119d56008d921126764bf884221b10f59',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  4326: {
    V2: '0x48fd03529d2a91be835f07f6b72f53b4aad6093d',
    V2_1_2: '0xaedd1cf4c14e833140a61e9c0d2b73a64795c823',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  4663: {
    V2_1_1: '0x8876789976decbfcbbbe364623c63652db8c0904',
    V2_1_2: '0x204faca1764b154221e35c0d20abb3c525710498',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  5042: {
    V2_1_1: '0x4fca4a51ab4f23a7447b3284fbd7d73289a89fb1',
    V2_1_2: '0x8702463e73f74d0b6765abceb314ef07acb92650',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  8453: {
    V1_2_V2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
    V1_2_NoV2Support: '0xec8b0f7ffe3ae75d7ffab09429e3675bb63503e4',
    V2: '0x6ff5693b99212da76ad316178a184ab56d299b43',
    V2_1_1: '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7',
    V2_1_2: '0xd6145b2d3f379919e8cdeda7b97e37c4b2ca9c40',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  42161: {
    V1: '0x4c60051384bd2d3c01bfc845cf5f4b44bcbe9de5',
    V1_2_V2Support: '0x5e325eda8064b456f4781070c0738d849c824258',
    V1_2_NoV2Support: '0xec8b0f7ffe3ae75d7ffab09429e3675bb63503e4',
    V2: '0xa51afafe0263b40edaef0df8781ea9aa03e381a3',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x2d01411773c8c24805306e89a41f7855c3c4fe65',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  42220: {
    V1: '0xc73d61d192fb994157168fb56730fdec64c9cb8f',
    V1_2_V2Support: '0x643770e279d5d0733f21d6dc03a8efbabf3255b4',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xe2023f3fa515cf070e07fd9d51c1d236e07843f4',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  43114: {
    V1_2_V2Support: '0x4dae2f939acf50408e13d58534ff8c2776d45265',
    V1_2_NoV2Support: '0x82635af6146972cd6601161c4472ffe97237d292',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x661e93cca42afacb172121ef892830ca3b70f08d',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  44787: {
    V1: '0x4648a43b2c14da09fdf82b161150d3f634f40491',
    V1_2_NoV2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
  },
  57073: {
    V2: '0x112908dac86e20e7241b0927479ea3bf935d1fa0',
    V2_1_2: '0x661e93cca42afacb172121ef892830ca3b70f08d',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  59144: {
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0xdc264714f68d84cf29bc605589405e78bdbe7c9f',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  80001: {
    V1: '0x4648a43b2c14da09fdf82b161150d3f634f40491',
    V1_2_NoV2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
  },
  81457: {
    V1_2_V2Support: '0x643770e279d5d0733f21d6dc03a8efbabf3255b4',
    V1_2_NoV2Support: '0xe463635f6e73c1e595554c3ae216472d0fb929a9',
    V2: '0xeabbcb3e8e415306207ef514f660a3f820025be3',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x661e93cca42afacb172121ef892830ca3b70f08d',
  },
  84531: {
    V1_2_NoV2Support: '0xd0872d928672ae2ff74bdb2f5130ac12229cafaf',
  },
  84532: {
    V2: '0x95273d871c8156636e114b63797d78d7e1720d81',
    V2_1_1: '0x8b844f885672f333bc0042cb669255f93a4c1e6b',
    V2_1_2: '0x8702463e73f74d0b6765abceb314ef07acb92650',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  99901: {
    V2_1_2: '0xa13f7611115752deb2b13813bdde16a5073e4b45',
    V2_2_0: '0x1b341fdd55d56f8e08409a2c25ddfad93eb03c1a',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  421613: {
    V1: '0x4648a43b2c14da09fdf82b161150d3f634f40491',
    V1_2_NoV2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
  },
  7777777: {
    V2: '0x3315ef7ca28db74abadc6c44570efdf06b04b020',
    V2_1_1: '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7',
    V2_1_2: '0xf025e0fe9e331a0ef05c2ad3c4e9c64b625cda6f',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
  11155111: {
    V1_2_V2Support: '0x3fc91a3afd70395cd496c647d5a6cc9d4b2b7fad',
    V2: '0x3a9d48ab9751398bbfa63ad67599bb04e4bdf98b',
    V2_1_1: '0x7dfd4f31be6814d2906bde155c3e1b146eac1468',
    V2_1_2: '0x7e4f6c5e954da5c61b3423d81e2277431ac043f3',
    V2_3_1: '0x0000000000f3c8b616435bd4cf6fd1486afd02c8',
  },
};

// Listed in the same files, but another build than that kind's, with no published source.
const UNPUBLISHED_BUILDS: DeploymentTable = {
  4217: { V2_1_1: '0xfdf682f51fe81aa4898f0ae2163d8a55c127fbc7' },
};

// One address can be a router on one chain and another contract on the next.
const byChainAndAddress = (
  table: DeploymentTable,
): ReadonlyMap<number, ReadonlyMap<string, UniversalRouterKind>> =>
  new Map(
    Object.entries(table).map(([chainId, routers]) => [
      Number(chainId),
      new Map(
        Object.entries(routers).map(([kind, address]) => [
          address,
          kind as UniversalRouterKind,
        ]),
      ),
    ]),
  );

const KINDS = byChainAndAddress(DEPLOYMENTS);
const UNPUBLISHED_BY_CHAIN = byChainAndAddress(UNPUBLISHED_BUILDS);

/** Listed with a published build of its kind, listed with an unpublished build, or unlisted. */
export type RouterDeployment =
  | { status: 'listed'; kind: UniversalRouterKind }
  | { status: 'unpublished-build'; kind: null }
  | { status: 'unlisted'; kind: null };

const UNLISTED: RouterDeployment = { status: 'unlisted', kind: null };

export function routerDeployment(
  chainId: number | undefined,
  address: string | undefined,
): RouterDeployment {
  if (chainId === undefined || !address) return UNLISTED;
  const lower = address.toLowerCase();
  const kind = KINDS.get(chainId)?.get(lower);
  if (kind) return { status: 'listed', kind };
  return UNPUBLISHED_BY_CHAIN.get(chainId)?.has(lower)
    ? { status: 'unpublished-build', kind: null }
    : UNLISTED;
}

const SWAP_PROXIES: ReadonlyMap<string, readonly number[]> = new Map([
  // Uniswap/contracts at 73b74ff.
  [
    '0x0000000085e102724e78ecd2f45dc9ca239affad',
    [
      1, 10, 56, 130, 137, 143, 196, 480, 999, 1301, 1868, 4326, 4663, 5042,
      8453, 10143, 42161, 42220, 43114, 57073, 59144, 81457, 99901, 7777777,
      11155111,
    ],
  ],
  // Not in that record, but the same deployer and source: the chains it has that code on.
  [
    '0x02e5be68d46dac0b524905bff209cf47ee6db2a9',
    [
      1, 10, 56, 130, 137, 143, 196, 324, 480, 1301, 1868, 4217, 4326, 4663,
      5042, 8453, 10143, 42161, 42220, 43114, 59144, 84532, 7777777, 11155111,
    ],
  ],
]);

export function isSwapProxy(
  chainId: number | undefined,
  address: string | undefined,
): boolean {
  if (chainId === undefined || !address) return false;
  return SWAP_PROXIES.get(address.toLowerCase())?.includes(chainId) ?? false;
}

// V2_2_0 runs V2_1's commands and adds the permissions adapter.
type Family = 'v1' | 'v1_2' | 'v2' | 'v2_1' | 'v2_2' | 'v2_3';

const FAMILIES: Readonly<Record<UniversalRouterKind, Family>> = {
  V1: 'v1',
  V1_2_V2Support: 'v1_2',
  V1_2_NoV2Support: 'v1_2',
  V2: 'v2',
  V2_NoV2V3Support: 'v2',
  V2_1_1: 'v2_1',
  V2_1_2: 'v2_1',
  V2_2_0: 'v2_2',
  V2_3_1: 'v2_3',
};

type CommandTable = {
  mask: number;
  commands: Readonly<Record<number, RouterCommand>>;
  /** Bytes no branch of the router matches, which succeed doing nothing. */
  idle: readonly number[];
};

// Every version runs these bytes as these commands, with or without the allow-revert flag.
const SHARED_COMMANDS: Readonly<Record<number, RouterCommand>> = {
  0x00: 'V3_SWAP_EXACT_IN',
  0x01: 'V3_SWAP_EXACT_OUT',
  0x02: 'PERMIT2_TRANSFER_FROM',
  0x03: 'PERMIT2_PERMIT_BATCH',
  0x04: 'SWEEP',
  0x05: 'TRANSFER',
  0x06: 'PAY_PORTION',
  0x08: 'V2_SWAP_EXACT_IN',
  0x09: 'V2_SWAP_EXACT_OUT',
  0x0a: 'PERMIT2_PERMIT',
  0x0b: 'WRAP_ETH',
  0x0c: 'UNWRAP_WETH',
  0x0d: 'PERMIT2_TRANSFER_FROM_BATCH',
};

const NFT_COMMANDS: Readonly<Record<number, RouterCommand>> = {
  0x12: 'NFTX',
  0x13: 'CRYPTOPUNKS',
  0x15: 'OWNER_CHECK_721',
  0x16: 'OWNER_CHECK_1155',
  0x17: 'SWEEP_ERC721',
  0x18: 'X2Y2_721',
  0x19: 'SUDOSWAP',
  0x1a: 'NFT20',
  0x1b: 'X2Y2_1155',
  0x1c: 'FOUNDATION',
  0x1d: 'SWEEP_ERC1155',
};

const V2_COMMANDS: Readonly<Record<number, RouterCommand>> = {
  ...SHARED_COMMANDS,
  0x0e: 'BALANCE_CHECK_ERC20',
  0x10: 'V4_SWAP',
  0x11: 'V3_POSITION_MANAGER_PERMIT',
  0x12: 'V3_POSITION_MANAGER_CALL',
  0x13: 'V4_INITIALIZE_POOL',
  0x14: 'V4_POSITION_MANAGER_CALL',
  0x21: 'EXECUTE_SUB_PLAN',
};

const V2_1_COMMANDS: Readonly<Record<number, RouterCommand>> = {
  ...V2_COMMANDS,
  0x07: 'PAY_PORTION_FULL_PRECISION',
  0x40: 'ACROSS_V4_DEPOSIT_V3',
};

// From the verified Dispatcher of each family; every other byte under the mask reverts.
const TABLES: Readonly<Record<Family, CommandTable>> = {
  v1: {
    mask: 0x1f,
    commands: {
      ...SHARED_COMMANDS,
      ...NFT_COMMANDS,
      0x10: 'SEAPORT',
      0x11: 'LOOKS_RARE_721',
      0x14: 'LOOKS_RARE_1155',
    },
    idle: [],
  },
  v1_2: {
    mask: 0x3f,
    commands: {
      ...SHARED_COMMANDS,
      ...NFT_COMMANDS,
      0x0e: 'BALANCE_CHECK_ERC20',
      0x10: 'SEAPORT_V1_5',
      0x11: 'LOOKS_RARE_V2',
      0x1e: 'ELEMENT_MARKET',
      0x20: 'SEAPORT_V1_4',
      0x21: 'EXECUTE_SUB_PLAN',
      0x22: 'APPROVE_ERC20',
    },
    idle: [0x14],
  },
  v2: { mask: 0x3f, commands: V2_COMMANDS, idle: [] },
  v2_1: { mask: 0x7f, commands: V2_1_COMMANDS, idle: [] },
  v2_2: { mask: 0x7f, commands: V2_1_COMMANDS, idle: [] },
  v2_3: {
    mask: 0x7f,
    commands: {
      ...V2_1_COMMANDS,
      0x0f: 'UNWRAP_WETH_EXACT',
      0x15: 'RESOLVE',
      0x16: 'V4_PROTOCOL_FEE_UPDATE',
      0x17: 'V3_PROTOCOL_FEE_UPDATE',
    },
    idle: [],
  },
};

export const ALLOW_REVERT_FLAG = 0x80;

// Sentinels from the router's Constants.sol.
export const MSG_SENDER = '0x0000000000000000000000000000000000000001';
export const ADDRESS_THIS = '0x0000000000000000000000000000000000000002';
export const CONTRACT_BALANCE = 2n ** 255n;

/** V2_3_1's sentinel for the amount an earlier RESOLVE command returned. */
export const USE_RESOLVED_AMOUNT = 2n ** 128n - 1n;

export type RouterByte = { byte: number } & (
  | { effect: 'run'; command: RouterCommand }
  // A placeholder: the router reverts the whole call, whatever the flag says.
  | { effect: 'reject' }
  | { effect: 'idle' }
  // The router's version is not known, and versions run different commands for this byte.
  | { effect: 'unknown' }
);

export function routerByte(
  kind: UniversalRouterKind | null,
  raw: number,
): RouterByte {
  if (!kind) {
    const byte = raw & ~ALLOW_REVERT_FLAG;
    const command = SHARED_COMMANDS[byte];
    return command
      ? { byte, effect: 'run', command }
      : { byte, effect: 'unknown' };
  }
  const table = TABLES[FAMILIES[kind]];
  const byte = raw & table.mask;
  const command = table.commands[byte];
  if (command) return { byte, effect: 'run', command };
  return { byte, effect: table.idle.includes(byte) ? 'idle' : 'reject' };
}

export type RouterRules = {
  /** Swaps carry the least price of each hop: a sixth V2 or V3 parameter, a field of each V4 swap. */
  hopPrices: boolean;
  /** PERMIT2_TRANSFER_FROM reads MSG_SENDER and ADDRESS_THIS as the caller and the router. */
  permit2RecipientMapped: boolean;
  /** BALANCE_CHECK_ERC20 reads its owner the same way. */
  balanceOwnerMapped: boolean;
  resolvedAmounts: boolean;
  /** A verified permissions adapter is swept, paid and taken in the token it wraps. */
  permissionsAdapters: boolean;
  /** SWEEP reads its minimum as a uint256; 1.2 to 2.2 read a uint160. */
  sweepMinimumUint256: boolean;
  /** PAY_PORTION rejects 0 bips; 2.0 on pay nothing for it. */
  rejectsZeroBips: boolean;
  /** Every V4 swap with an empty path reverts; before 2.3.1 only an exact input one with a minimum. */
  rejectsEmptyPath: boolean;
};

const V1_RULES: RouterRules = {
  hopPrices: false,
  permit2RecipientMapped: false,
  balanceOwnerMapped: false,
  resolvedAmounts: false,
  permissionsAdapters: false,
  sweepMinimumUint256: true,
  rejectsZeroBips: true,
  rejectsEmptyPath: false,
};

const V1_2_RULES: RouterRules = {
  ...V1_RULES,
  permit2RecipientMapped: true,
  sweepMinimumUint256: false,
};

const V2_RULES: RouterRules = { ...V1_2_RULES, rejectsZeroBips: false };

const V2_1_RULES: RouterRules = { ...V2_RULES, hopPrices: true };

const RULES: Readonly<Record<Family, RouterRules>> = {
  v1: V1_RULES,
  v1_2: V1_2_RULES,
  v2: V2_RULES,
  v2_1: V2_1_RULES,
  v2_2: { ...V2_1_RULES, permissionsAdapters: true },
  v2_3: {
    hopPrices: true,
    permit2RecipientMapped: true,
    balanceOwnerMapped: true,
    resolvedAmounts: true,
    permissionsAdapters: true,
    sweepMinimumUint256: true,
    rejectsZeroBips: false,
    rejectsEmptyPath: true,
  },
};

// 1.2 to 2.2 cut a sweep minimum to 160 bits, so without a known version a wider one is shown as written.
// Only 1.0 and 1.2 reject 0 bips, so without a known version no rejection is claimed.
const UNLISTED_RULES: RouterRules = {
  ...V1_RULES,
  sweepMinimumUint256: false,
  rejectsZeroBips: false,
};

// Versions disagree on these, so without a known version an input is read as the first version reads it.
export function routerRules(kind: UniversalRouterKind | null): RouterRules {
  return kind ? RULES[FAMILIES[kind]] : UNLISTED_RULES;
}
