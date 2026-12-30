#!/usr/bin/env node
/**
 * Reads SocketGateway's route and controller tables on every chain in CHAINS and
 * writes src/data/socketGateway.json: the implementation each ID names, the
 * functions of each implementation with what they return, and how many words
 * each controller build reads from a swap step's return, for the review's
 * decoding of gateway calls.
 *
 * Tables: eth_call and eth_getCode over the public RPCs in CHAINS.
 * ABIs: verified sources by code hash, from Sourcify, the chain's Blockscout or
 * Routescan, then Etherscan API v2 when ETHERSCAN_API_KEY is set (shell or root
 * .env). Each ABI found is kept in scripts/socket-abis.json under its code hash,
 * so a rerun asks only about code it has not seen and needs no key for the rest.
 * A controller's read of a swap return comes from its verified source; the run
 * stops on a controller whose source does not say it.
 *
 * To update: npm run generate:socket, then commit both JSON diffs.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { keccak256, toFunctionSignature } = require('viem');

const { functionEntry } = require('./lib/abi');
const { loadDotEnv } = require('./lib/dotenv');

const GATEWAY = '0x3a23f943181408eac424116af7b7790c94cb97a5';
const OUT = path.join(__dirname, '..', 'src', 'data', 'socketGateway.json');
const CACHE = path.join(__dirname, 'socket-abis.json');
// A cache written in another format is read as empty, so every ABI is asked again.
const CACHE_VERSION = 2;
const ENV_FILE = path.join(__dirname, '..', '.env');

// Gateway getters, from its verified source.
const ROUTES_COUNT = '0xfd326921';
const CONTROLLER_COUNT = '0x15b9a8b8';
const DISABLED_ROUTE_ADDRESS = '0x42cf3527';
const GET_ROUTE = '0x7095d471';
const CONTROLLERS = '0x90ea7413';

// Controller functions that read a swap step's return as the amount to bridge.
const SWAP_READERS = new Set([
  'refuelAndSwapAndBridge',
  'takeFeeAndRefuelAndSwapAndBridge',
  'takeFeeAndSwapAndBridge',
]);

// The chains whose gateway at GATEWAY still runs and answers a public RPC; `etherscan: false` where Etherscan's v2 API serves no such chain.
const CHAINS = [
  { chainId: 1, rpc: 'https://ethereum-rpc.publicnode.com' },
  {
    chainId: 10,
    rpc: 'https://optimism-rpc.publicnode.com',
    blockscout: 'https://explorer.optimism.io',
  },
  { chainId: 56, rpc: 'https://bsc-rpc.publicnode.com' },
  { chainId: 100, rpc: 'https://gnosis-rpc.publicnode.com' },
  {
    chainId: 130,
    rpc: 'https://unichain-rpc.publicnode.com',
    blockscout: 'https://unichain.blockscout.com',
  },
  {
    chainId: 137,
    rpc: 'https://polygon-bor-rpc.publicnode.com',
    blockscout: 'https://polygon.blockscout.com',
  },
  { chainId: 146, rpc: 'https://sonic-rpc.publicnode.com' },
  { chainId: 250, rpc: 'https://rpcapi.fantom.network', etherscan: false },
  {
    chainId: 480,
    rpc: 'https://worldchain-mainnet.g.alchemy.com/public',
    blockscout: 'https://worldchain-mainnet.explorer.alchemy.com',
  },
  { chainId: 5000, rpc: 'https://mantle-rpc.publicnode.com' },
  {
    chainId: 8453,
    rpc: 'https://base-rpc.publicnode.com',
    blockscout: 'https://base.blockscout.com',
  },
  // Mode's RPC rate-limits larger batches.
  {
    chainId: 34443,
    rpc: 'https://mainnet.mode.network',
    batch: 10,
    etherscan: false,
  },
  {
    chainId: 42161,
    rpc: 'https://arbitrum-one-rpc.publicnode.com',
    blockscout: 'https://arbitrum.blockscout.com',
  },
  {
    chainId: 43114,
    rpc: 'https://avalanche-c-chain-rpc.publicnode.com',
    routescan: true,
  },
  {
    chainId: 57073,
    rpc: 'https://rpc-gel.inkonchain.com',
    blockscout: 'https://explorer.inkonchain.com',
    etherscan: false,
  },
  { chainId: 59144, rpc: 'https://linea-rpc.publicnode.com' },
  { chainId: 80094, rpc: 'https://berachain-rpc.publicnode.com' },
  {
    chainId: 534352,
    rpc: 'https://scroll-rpc.publicnode.com',
    blockscout: 'https://scrollscan.com',
    etherscan: false,
  },
  {
    chainId: 1313161554,
    rpc: 'https://mainnet.aurora.dev',
    blockscout: 'https://explorer.mainnet.aurora.dev',
    etherscan: false,
  },
];

const RPC_BATCH = 50;
const RPC_IDLE_ROUNDS = 12;
const ATTEMPTS = 4;
const LOOKUP_DELAY_MS = 350;
// Some explorers refuse a client that does not name itself like a browser does.
const USER_AGENT = 'Mozilla/5.0 (compatible; keycard-pal-generator)';

const realSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const sortKeys = record =>
  Object.fromEntries(
    Object.keys(record)
      .sort()
      .map(key => [key, record[key]]),
  );

const sha256 = text => crypto.createHash('sha256').update(text).digest('hex');

const word = value => value.toString(16).padStart(64, '0');

function addressFromWord(result) {
  if (typeof result !== 'string' || !/^0x[0-9a-f]{64}$/i.test(result)) {
    return null;
  }
  const address = `0x${result.slice(-40)}`.toLowerCase();
  return /^0x0{40}$/.test(address) ? null : address;
}

/** The runtime code without Solidity's CBOR metadata, so builds that differ only there compare equal. */
function stripMetadata(code) {
  const hex = code.slice(2);
  if (hex.length < 4) return code;
  const length = parseInt(hex.slice(-4), 16) * 2;
  const start = hex.length - 4 - length;
  // The metadata is a CBOR map, 0xa1 to 0xa5 for one to five keys.
  if (
    length === 0 ||
    start < 0 ||
    !/^a[1-5]$/.test(hex.slice(start, start + 2))
  ) {
    return code;
  }
  return `0x${hex.slice(0, start)}`;
}

/** The types a function returns, written as in a signature: `uint256,address`. */
const returnTypes = item =>
  toFunctionSignature({
    type: 'function',
    name: 'f',
    inputs: item.outputs ?? [],
    outputs: [],
    stateMutability: 'view',
  }).slice(2, -1);

/** Every function of an ABI, each in the shape of a selectors.json entry, with what it returns. */
function normalizeAbi(abi) {
  return abi
    .filter(item => item.type === 'function')
    .map(item => ({ ...functionEntry(item), returns: returnTypes(item) }))
    .sort(
      (a, b) =>
        a.selector.localeCompare(b.selector) ||
        a.signature.localeCompare(b.signature),
    );
}

const isWrite = fn =>
  fn.stateMutability !== 'view' && fn.stateMutability !== 'pure';

async function fetchJson(url, { fetchImpl, sleep, init, notFound = [404] }) {
  let last;
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    try {
      const res = await fetchImpl(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, ...init?.headers },
      });
      if (notFound.includes(res.status)) return null;
      if (res.ok) return await res.json();
      last = new Error(`HTTP ${res.status} for ${url.split('?')[0]}`);
    } catch (err) {
      last = err;
    }
    await sleep(1000 * 2 ** attempt);
  }
  throw last;
}

const reverted = answer =>
  answer.error?.code === 3 || /revert/i.test(answer.error?.message ?? '');

/** JSON-RPC in batches; a call the node refuses, as a rate limit does, is asked again. */
async function rpcBatch(chain, calls, { fetchImpl, sleep }) {
  const results = new Array(calls.length);
  const size = chain.batch ?? RPC_BATCH;
  let pending = calls.map((_, i) => i);
  // A rate limit answers part of every batch, so only a round with no answer counts.
  for (let round = 0, idle = 0; pending.length; round++) {
    if (idle === RPC_IDLE_ROUNDS) {
      throw new Error(`Chain ${chain.chainId}: ${chain.rpc} did not answer`);
    }
    if (round) await sleep(1000 * Math.min(2 ** idle, 16));
    const refused = [];
    for (let at = 0; at < pending.length; at += size) {
      const chunk = pending.slice(at, at + size);
      // A refusal by HTTP status (429, 503) is a round with no answer, like any other.
      const reply = await fetchJson(chain.rpc, {
        fetchImpl,
        sleep,
        init: {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(
            chunk.map(id => ({ jsonrpc: '2.0', id, ...calls[id] })),
          ),
        },
        notFound: [],
      }).catch(() => null);
      const byId = new Map(
        (Array.isArray(reply) ? reply : []).map(answer => [answer.id, answer]),
      );
      for (const id of chunk) {
        const answer = byId.get(id);
        if (answer && ('result' in answer || reverted(answer))) {
          results[id] = answer;
        } else {
          refused.push(id);
        }
      }
    }
    idle = refused.length < pending.length ? 0 : idle + 1;
    pending = refused;
  }
  return results;
}

const ethCall = data => ({
  method: 'eth_call',
  params: [{ to: GATEWAY, data }, 'latest'],
});
const getCode = address => ({
  method: 'eth_getCode',
  params: [address, 'latest'],
});

/** The chain's route and controller IDs with their addresses, and the code at each address. */
async function readChain(chain, io) {
  const [gatewayCode, routes, controllers, disabled] = await rpcBatch(
    chain,
    [
      getCode(GATEWAY),
      ethCall(ROUTES_COUNT),
      ethCall(CONTROLLER_COUNT),
      ethCall(DISABLED_ROUTE_ADDRESS),
    ],
    io,
  );
  if (!gatewayCode.result || gatewayCode.result === '0x') {
    throw new Error(`Chain ${chain.chainId}: no gateway code at ${GATEWAY}`);
  }
  const routesCount = Number(BigInt(routes.result));
  const controllerCount = Number(BigInt(controllers.result));
  const routeIds = [...Array(routesCount).keys()];
  const controllerIds = [...Array(controllerCount).keys()];
  const answers = await rpcBatch(
    chain,
    [
      ...routeIds.map(id => ethCall(GET_ROUTE + word(id))),
      ...controllerIds.map(id => ethCall(CONTROLLERS + word(id))),
    ],
    io,
  );
  // An ID whose getter reverts or reads the zero address has no contract.
  const pairs = (ids, offset) =>
    ids
      .map(id => ({
        id,
        address: addressFromWord(answers[offset + id].result),
      }))
      .filter(entry => entry.address);
  const routeAddresses = pairs(routeIds, 0);
  const controllerAddresses = pairs(controllerIds, routesCount);
  // The gateway delegatecalls a controller's address without checking it, so zero runs nothing.
  const controllersWithoutAddress = controllerIds.filter(
    id => !addressFromWord(answers[routesCount + id].result),
  );
  const addresses = [
    ...new Set(
      [...routeAddresses, ...controllerAddresses].map(entry => entry.address),
    ),
  ].sort();
  const codes = await rpcBatch(chain, addresses.map(getCode), io);
  return {
    chainId: chain.chainId,
    gatewayCode: gatewayCode.result,
    disabledRoute: addressFromWord(disabled.result),
    routes: routeAddresses,
    controllers: controllerAddresses,
    controllerCount,
    controllersWithoutAddress,
    codes: new Map(addresses.map((address, i) => [address, codes[i].result])),
  };
}

const joinSources = files =>
  Object.values(files ?? {})
    .map(file => file?.content ?? '')
    .join('\n');

// Sourcify sends the sources only when asked: they are most of the answer.
async function fromSourcify(chainId, address, io, withSource) {
  const fields = withSource ? 'abi,compilation,sources' : 'abi,compilation';
  const answer = await fetchJson(
    `https://sourcify.dev/server/v2/contract/${chainId}/${address}?fields=${fields}`,
    io,
  );
  if (!Array.isArray(answer?.abi) || !answer.compilation?.name) return null;
  return {
    name: answer.compilation.name,
    abi: answer.abi,
    ...(withSource && { sourceText: joinSources(answer.sources) }),
  };
}

async function fromBlockscout(base, address, io) {
  const answer = await fetchJson(`${base}/api/v2/smart-contracts/${address}`, {
    ...io,
    notFound: [400, 404],
  });
  if (!answer?.is_verified || !Array.isArray(answer.abi) || !answer.name) {
    return null;
  }
  const files = [answer, ...(answer.additional_sources ?? [])];
  return {
    name: answer.name,
    abi: answer.abi,
    sourceText: files.map(file => file?.source_code ?? '').join('\n'),
  };
}

/** Etherscan's SourceCode: one file, a JSON map of files, or JSON compiler input in an extra pair of braces. */
function etherscanSourceText(sourceCode) {
  const text = String(sourceCode ?? '');
  if (!text.startsWith('{')) return text;
  try {
    const parsed = JSON.parse(text.startsWith('{{') ? text.slice(1, -1) : text);
    return joinSources(parsed.sources ?? parsed);
  } catch {
    return text;
  }
}

async function fromEtherscanApi(url, io) {
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const answer = await fetchJson(url.toString(), io);
    // A rate limit is an answer like "not verified", with only its text to tell them apart.
    if (/rate limit/i.test(String(answer?.result))) {
      await io.sleep(1000 * 2 ** attempt);
      continue;
    }
    // Status 0 is a refusal, a bad key or an unserved chain; an unverified contract answers 1.
    if (answer?.status !== '1') {
      throw new Error(
        `${String(url).split('?')[0]}: ${String(
          answer?.result ?? 'no answer',
        )}`,
      );
    }
    const source = Array.isArray(answer.result) ? answer.result[0] : null;
    if (!source?.ContractName || !source.ABI) return null;
    try {
      return {
        name: source.ContractName,
        abi: JSON.parse(source.ABI),
        sourceText: etherscanSourceText(source.SourceCode),
      };
    } catch {
      return null;
    }
  }
  throw new Error(`Rate limited: ${String(url).split('?')[0]}`);
}

function getSourceCodeUrl(base, address, params = {}) {
  const url = new URL(base);
  for (const [key, value] of Object.entries(params)) {
    url.searchParams.set(key, value);
  }
  url.searchParams.set('module', 'contract');
  url.searchParams.set('action', 'getsourcecode');
  url.searchParams.set('address', address);
  return url;
}

/** The first verified source of a contract: Sourcify, the chain's explorer, then Etherscan. */
async function lookupVerified(chain, address, io, withSource = false) {
  const sources = [
    ['sourcify', () => fromSourcify(chain.chainId, address, io, withSource)],
  ];
  if (chain.blockscout) {
    sources.push([
      'blockscout',
      () => fromBlockscout(chain.blockscout, address, io),
    ]);
  }
  if (chain.routescan) {
    const base = `https://api.routescan.io/v2/network/mainnet/evm/${chain.chainId}/etherscan/api`;
    sources.push([
      'routescan',
      () => fromEtherscanApi(getSourceCodeUrl(base, address), io),
    ]);
  }
  if (io.etherscanKey && chain.etherscan !== false) {
    sources.push([
      'etherscan',
      () =>
        fromEtherscanApi(
          getSourceCodeUrl('https://api.etherscan.io/v2/api', address, {
            chainid: String(chain.chainId),
            apikey: io.etherscanKey,
          }),
          io,
        ),
    ]);
  }
  // A source that does not answer fails the run: skipping it would leave a route unnamed.
  for (const [source, lookup] of sources) {
    const found = await lookup();
    await io.sleep(LOOKUP_DELAY_MS);
    if (found) return { ...found, source };
  }
  return null;
}

const SWAP_READ = /abi\.decode\(\s*swapResponseData\s*,\s*\(([^()]*)\)\s*\)/g;

/** How many words a controller's source reads from a swap step's return; null when it does not say one count. */
function swapReturnWords(sourceText) {
  const counts = new Set();
  for (const [, types] of String(sourceText ?? '').matchAll(SWAP_READ)) {
    const list = types.split(',').map(type => type.trim());
    counts.add(list[0] === 'uint256' ? list.length : 0);
  }
  const [count] = counts;
  return counts.size === 1 && (count === 1 || count === 2) ? count : null;
}

const readsSwapReturn = abi =>
  abi.some(item => item.type === 'function' && SWAP_READERS.has(item.name));

const cacheText = cache =>
  JSON.stringify(
    {
      version: CACHE_VERSION,
      codes: sortKeys(cache.codes),
      abis: sortKeys(cache.abis),
    },
    null,
    2,
  ) + '\n';

function readCache(file) {
  const empty = { codes: {}, abis: {} };
  if (!fs.existsSync(file)) return empty;
  const cache = JSON.parse(fs.readFileSync(file, 'utf8'));
  return cache.version === CACHE_VERSION ? cache : empty;
}

function addToCache(cache, codeHash, found, chainId, address) {
  const functions = normalizeAbi(found.abi);
  const abiKey = sha256(JSON.stringify(functions)).slice(0, 16);
  cache.abis[abiKey] = functions;
  cache.codes[codeHash] = {
    name: found.name,
    abi: abiKey,
    source: found.source,
    chainId,
    address,
    ...(found.swapReturnWords && { swapReturnWords: found.swapReturnWords }),
  };
}

/** A verified contract, and for a controller the words it reads from a swap step's return. */
async function lookupBuild(chain, address, io) {
  const found = await lookupVerified(chain, address, io);
  if (!found || !readsSwapReturn(found.abi)) return found;
  const sourceText =
    found.sourceText ??
    (await lookupVerified(chain, address, io, true))?.sourceText;
  const words = swapReturnWords(sourceText);
  if (!words) {
    throw new Error(
      `${found.name} at ${chain.chainId}:${address}: its source does not say how many words it reads from a swap step`,
    );
  }
  return { ...found, swapReturnWords: words };
}

/**
 * Names each code hash the tables reach: by its verified source, else by a verified
 * twin that differs from it in metadata alone. Drops cache entries no table reaches.
 */
async function resolveCodes(places, cache, io) {
  const byHash = new Map();
  for (const { chain, address, code } of places) {
    if (!code || code === '0x') continue;
    const hash = keccak256(code);
    if (!byHash.has(hash)) {
      byHash.set(hash, {
        stripped: keccak256(stripMetadata(code)),
        places: [],
      });
    }
    byHash.get(hash).places.push({ chain, address });
  }
  const hashes = [...byHash.keys()].sort();
  const twinOf = hash =>
    hashes.find(
      other =>
        cache.codes[other] &&
        byHash.get(other).stripped === byHash.get(hash).stripped,
    );
  for (const hash of hashes) {
    if (twinOf(hash)) continue;
    for (const { chain, address } of byHash.get(hash).places) {
      const found = await lookupBuild(chain, address, io);
      if (found) {
        addToCache(cache, hash, found, chain.chainId, address);
        io.persist(cache);
        console.log(
          `  ${found.name}: ${found.source} ${chain.chainId}:${address}`,
        );
        break;
      }
    }
  }
  for (const hash of Object.keys(cache.codes)) {
    if (!byHash.has(hash)) delete cache.codes[hash];
  }
  const usedAbis = new Set(Object.values(cache.codes).map(entry => entry.abi));
  for (const key of Object.keys(cache.abis)) {
    if (!usedAbis.has(key)) delete cache.abis[key];
  }
  const named = new Map();
  for (const hash of hashes) {
    const twin = cache.codes[hash] ? hash : twinOf(hash);
    if (twin) named.set(hash, cache.codes[twin]);
  }
  return named;
}

/** IDs as ranges like `0-384,390`, the form the app reads. */
function idRanges(ids) {
  const spans = [];
  for (const id of [...ids].sort((a, b) => a - b)) {
    const last = spans[spans.length - 1];
    if (last && id === last[1] + 1) last[1] = id;
    else spans.push([id, id]);
  }
  return spans
    .map(([first, last]) => (first === last ? `${first}` : `${first}-${last}`))
    .join(',');
}

/** The table the app reads: per chain, route and controller IDs to implementations. */
function buildTable(chainData, named, cache, gatewayEntry) {
  const implementations = {};
  const candidates = new Map();
  const offer = fn => {
    const entry = {
      signature: fn.signature,
      args: fn.args,
      returns: fn.returns,
    };
    const known = candidates.get(fn.selector);
    if (known && known[0].signature !== fn.signature) {
      throw new Error(
        `${fn.selector} is ${known[0].signature} and ${fn.signature}`,
      );
    }
    if (known && known[0].returns !== fn.returns) {
      throw new Error(
        `${fn.signature} returns (${known[0].returns}) and (${fn.returns})`,
      );
    }
    candidates.set(fn.selector, [...(known ?? []), entry]);
  };
  const offered = new Set();
  const implementationOf = entry => {
    const writes = cache.abis[entry.abi].filter(isWrite);
    // Builds that share a key can still differ in what a function returns.
    if (!offered.has(entry.abi)) {
      offered.add(entry.abi);
      writes.forEach(offer);
    }
    const selectors = writes.map(fn => fn.selector);
    const { swapReturnWords } = entry;
    // Two builds with the same functions can read a swap return differently, as on Gnosis.
    const material = swapReturnWords
      ? `${selectors.join(',')}|${swapReturnWords}`
      : selectors.join(',');
    const key = `${entry.name}.${sha256(material).slice(0, 8)}`;
    if (!implementations[key]) {
      implementations[key] = {
        name: entry.name,
        functions: selectors,
        ...(swapReturnWords && { swapReturnWords }),
      };
    }
    return key;
  };
  const gatewayFunctions = cache.abis[gatewayEntry.abi];
  gatewayFunctions.forEach(offer);

  const chains = {};
  for (const data of [...chainData].sort((a, b) => a.chainId - b.chainId)) {
    const describe = ({ address }) => {
      if (address === data.disabledRoute) return 'disabled';
      const code = data.codes.get(address);
      const entry = code && code !== '0x' ? named.get(keccak256(code)) : null;
      if (!entry) return null;
      return entry.name === 'DisabledSocketRoute'
        ? 'disabled'
        : implementationOf(entry);
    };
    const table = list => {
      const out = {};
      for (const entry of [...list].sort((a, b) => a.id - b.id)) {
        const value = describe(entry);
        if (value) out[entry.id] = value;
      }
      return out;
    };
    const noCode = list =>
      list
        .filter(({ address }) => data.codes.get(address) === '0x')
        .map(entry => entry.id);
    chains[data.chainId] = {
      controllers: table(data.controllers),
      routes: table(data.routes),
      emptyControllers: idRanges([
        ...noCode(data.controllers),
        ...data.controllersWithoutAddress,
      ]),
      emptyRoutes: idRanges(noCode(data.routes)),
    };
  }

  // Parameter names can differ between builds of one function; the first in JSON order wins.
  const functions = {};
  for (const selector of [...candidates.keys()].sort()) {
    const [first] = candidates
      .get(selector)
      .map(entry => JSON.stringify(entry))
      .sort();
    functions[selector] = JSON.parse(first);
  }
  return {
    gateway: GATEWAY,
    gatewayFunctions: gatewayFunctions.map(fn => fn.selector),
    chains,
    implementations: sortKeys(implementations),
    functions,
  };
}

/** What a rerun prints for the record: live IDs the table leaves unnamed. */
function unnamedIds(chainData, named) {
  const lines = [];
  for (const data of chainData) {
    for (const [kind, list] of [
      ['route', data.routes],
      ['controller', data.controllers],
    ]) {
      const ids = list
        .filter(({ address }) => {
          const code = data.codes.get(address);
          return (
            address !== data.disabledRoute &&
            code &&
            code !== '0x' &&
            !named.has(keccak256(code))
          );
        })
        .map(({ id }) => id);
      if (ids.length) {
        lines.push(`Chain ${data.chainId}: ${kind} ${ids.join(', ')} unnamed`);
      }
    }
  }
  return lines;
}

async function main({
  fetchImpl = fetch,
  sleep = realSleep,
  chains = CHAINS,
  out = OUT,
  cacheFile = CACHE,
  envFile = ENV_FILE,
} = {}) {
  loadDotEnv(envFile);
  const etherscanKey = process.env.ETHERSCAN_API_KEY || '';
  if (!etherscanKey) {
    console.warn(
      'ETHERSCAN_API_KEY is not set: code the cache does not name is looked up on Sourcify and the explorers only',
    );
  }
  // Each ABI found is written at once, so a run that fails later keeps it.
  const persist = cache => fs.writeFileSync(cacheFile, cacheText(cache));
  const io = { fetchImpl, sleep, etherscanKey, persist };
  const mainnet = chains.find(chain => chain.chainId === 1);
  if (!mainnet) throw new Error('CHAINS must list Ethereum');
  const cache = readCache(cacheFile);
  const chainData = [];
  for (const chain of chains) {
    const data = await readChain(chain, io);
    console.log(
      `Chain ${chain.chainId}: ${data.routes.length} route and ${data.controllers.length} controller IDs`,
    );
    chainData.push(data);
  }
  const places = chainData.flatMap(data => {
    const chain = chains.find(c => c.chainId === data.chainId);
    return [...data.codes].map(([address, code]) => ({ chain, address, code }));
  });
  // Every gateway runs one program; Ethereum's verified ABI stands for all of them.
  const gatewayCode = chainData.find(data => data.chainId === 1).gatewayCode;
  places.push({ chain: mainnet, address: GATEWAY, code: gatewayCode });
  const named = await resolveCodes(places, cache, io);
  const gatewayEntry = named.get(keccak256(gatewayCode));
  if (!gatewayEntry) throw new Error('The gateway has no verified source');
  const table = buildTable(chainData, named, cache, gatewayEntry);
  unnamedIds(chainData, named).forEach(line => console.log(line));
  fs.writeFileSync(out, JSON.stringify(table, null, 2) + '\n');
  fs.writeFileSync(cacheFile, cacheText(cache));
  console.log(
    `Wrote ${Object.keys(table.chains).length} chains and ${
      Object.keys(table.implementations).length
    } implementations to ${path.relative(process.cwd(), out)}`,
  );
}

module.exports = {
  buildTable,
  main,
  normalizeAbi,
  readChain,
  resolveCodes,
  stripMetadata,
  swapReturnWords,
};

if (require.main === module) {
  main().catch(err => {
    console.error(err.message);
    process.exit(1);
  });
}
