const fs = require('fs');
const os = require('os');
const path = require('path');
const { keccak256 } = require('viem');

const {
  buildTable,
  main,
  normalizeAbi,
  readChain,
  resolveCodes,
  stripMetadata,
  swapReturnWords,
} = require('../scripts/generate-socket');

const GATEWAY = '0x3a23f943181408eac424116af7b7790c94cb97a5';
const ROUTE = '0x00000000000000000000000000000000000000a1';
const DISABLED = '0x00000000000000000000000000000000000000d1';
const CONTROLLER = '0x00000000000000000000000000000000000000c1';
const TWIN = '0x00000000000000000000000000000000000000a2';
const UNVERIFIED = '0x00000000000000000000000000000000000000e1';
const EMPTY = [
  '0x00000000000000000000000000000000000000f1',
  '0x00000000000000000000000000000000000000f2',
  '0x00000000000000000000000000000000000000f3',
];

const word = value => `0x${value.toString(16).padStart(64, '0')}`;
const addressWord = address => `0x${address.slice(2).padStart(64, '0')}`;
// Code, then a 10-byte CBOR map and its length, as Solidity appends metadata.
const withMetadata = (body, fill) => `0x${body}a2${fill.repeat(9)}000a`;

const response = (status, body) => ({
  ok: status === 200,
  status,
  json: async () => body,
});

const io = fetchImpl => ({
  fetchImpl,
  sleep: jest.fn(async () => {}),
  persist: jest.fn(),
  etherscanKey: '',
});

const isEtherscan = url => new URL(url).hostname === 'api.etherscan.io';

describe('stripMetadata', () => {
  it('drops the CBOR metadata Solidity appends', () => {
    expect(stripMetadata(withMetadata('6080604052', '00'))).toBe(
      '0x6080604052',
    );
  });

  it('keeps code whose tail is not a CBOR map', () => {
    expect(stripMetadata('0x6080604052000a')).toBe('0x6080604052000a');
    expect(stripMetadata('0x60806040520003')).toBe('0x60806040520003');
    expect(stripMetadata('0x')).toBe('0x');
  });
});

describe('normalizeAbi', () => {
  it('keeps functions, names unnamed arguments and sorts by selector', () => {
    const functions = normalizeAbi([
      { type: 'event', name: 'Sent', inputs: [] },
      {
        type: 'function',
        name: 'send',
        inputs: [
          {
            name: 'request',
            type: 'tuple',
            components: [{ name: '', type: 'address' }],
          },
        ],
        stateMutability: 'payable',
      },
      {
        type: 'function',
        name: 'count',
        inputs: [{ name: '', type: 'uint32' }],
        outputs: [{ name: '', type: 'uint256' }],
        stateMutability: 'view',
      },
    ]);
    expect(functions).toEqual([
      {
        selector: '0x9d0bbb6a',
        name: 'count',
        signature: 'count(uint32)',
        stateMutability: 'view',
        args: [{ name: 'arg0', type: 'uint32' }],
        returns: 'uint256',
      },
      {
        selector: '0xf910c5b9',
        name: 'send',
        signature: 'send((address))',
        stateMutability: 'payable',
        args: [
          {
            name: 'request',
            type: 'tuple',
            components: [{ name: 'arg0', type: 'address' }],
          },
        ],
        returns: '',
      },
    ]);
  });

  it('writes what a function returns as a signature writes its types', () => {
    const [fn] = normalizeAbi([
      {
        type: 'function',
        name: 'swap',
        inputs: [],
        outputs: [
          { name: 'amount', type: 'uint256' },
          { name: '', type: 'address' },
          {
            name: 'route',
            type: 'tuple',
            components: [
              { name: 'id', type: 'uint32' },
              { name: 'data', type: 'bytes' },
            ],
          },
        ],
        stateMutability: 'payable',
      },
    ]);
    expect(fn.returns).toBe('uint256,address,(uint32,bytes)');
  });
});

describe('swapReturnWords', () => {
  it('reads the words a controller decodes from a swap step', () => {
    expect(
      swapReturnWords(
        '(uint256 swapAmount, ) = abi.decode(\n  swapResponseData,\n  (uint256, address)\n);',
      ),
    ).toBe(2);
    expect(
      swapReturnWords(
        'uint256 swapAmount = abi.decode(swapResponseData, (uint256));',
      ),
    ).toBe(1);
  });

  it('says nothing when the source reads none, both counts or other types', () => {
    expect(swapReturnWords('contract Empty {}')).toBeNull();
    expect(swapReturnWords(undefined)).toBeNull();
    expect(
      swapReturnWords(
        'abi.decode(swapResponseData, (uint256)); abi.decode(swapResponseData, (uint256, address));',
      ),
    ).toBeNull();
    expect(
      swapReturnWords('abi.decode(swapResponseData, (address))'),
    ).toBeNull();
    expect(
      swapReturnWords(
        'abi.decode(swapResponseData, (uint256, address, uint256))',
      ),
    ).toBeNull();
  });
});

const CHAIN_CODES = {
  [GATEWAY]: '0x6001',
  [ROUTE]: '0x6002',
  [DISABLED]: '0x6003',
  [CONTROLLER]: '0x6004',
};
const rpcAnswer = ({ id, method, params }) => {
  if (method === 'eth_getCode') return { id, result: CHAIN_CODES[params[0]] };
  const data = params[0].data;
  const result = {
    '0xfd326921': word(3),
    '0x15b9a8b8': word(1),
    '0x42cf3527': addressWord(DISABLED),
    [`0x7095d471${word(0).slice(2)}`]: addressWord(ROUTE),
    [`0x7095d471${word(1).slice(2)}`]: addressWord(DISABLED),
    [`0x90ea7413${word(0).slice(2)}`]: addressWord(CONTROLLER),
  }[data];
  return result
    ? { id, result }
    : { id, error: { code: 3, message: 'execution reverted' } };
};
const rpc = (init, answer = rpcAnswer) =>
  response(200, JSON.parse(init.body).map(answer));

describe('readChain', () => {
  it('reads every ID, leaves out one that reverts and asks again for a refused call', async () => {
    let refused = false;
    const fetchImpl = jest.fn(async (url, init) => {
      const calls = JSON.parse(init.body);
      return response(
        200,
        calls.map(call => {
          if (
            !refused &&
            call.method === 'eth_getCode' &&
            call.params[0] === ROUTE
          ) {
            refused = true;
            return {
              id: call.id,
              error: { code: -32017, message: 'Rate limit' },
            };
          }
          return rpcAnswer(call);
        }),
      );
    });
    const chain = { chainId: 1, rpc: 'https://rpc.example' };
    const data = await readChain(chain, io(fetchImpl));
    expect(data.disabledRoute).toBe(DISABLED);
    expect(data.routes).toEqual([
      { id: 0, address: ROUTE },
      { id: 1, address: DISABLED },
    ]);
    expect(data.controllers).toEqual([{ id: 0, address: CONTROLLER }]);
    expect(data.controllerCount).toBe(1);
    expect(data.controllersWithoutAddress).toEqual([]);
    expect(data.codes.get(ROUTE)).toBe('0x6002');
    expect(refused).toBe(true);
  });

  it('lists the controller IDs that read no address', async () => {
    const fetchImpl = jest.fn(async (url, init) =>
      response(
        200,
        JSON.parse(init.body).map(call =>
          call.params[0].data === '0x15b9a8b8'
            ? { id: call.id, result: word(2) }
            : rpcAnswer(call),
        ),
      ),
    );
    const data = await readChain(
      { chainId: 1, rpc: 'https://rpc.example' },
      io(fetchImpl),
    );
    expect(data.controllerCount).toBe(2);
    expect(data.controllersWithoutAddress).toEqual([1]);
  });

  it('asks again when the node refuses by HTTP status', async () => {
    let refusals = 6;
    const fetchImpl = jest.fn(async (url, init) =>
      refusals-- > 0
        ? response(429, {})
        : response(200, JSON.parse(init.body).map(rpcAnswer)),
    );
    const data = await readChain(
      { chainId: 1, rpc: 'https://rpc.example' },
      io(fetchImpl),
    );
    expect(data.routes).toHaveLength(2);
    const refusing = jest.fn(async () => response(429, {}));
    await expect(
      readChain({ chainId: 1, rpc: 'https://rpc.example' }, io(refusing)),
    ).rejects.toThrow('did not answer');
  });

  it('asks again when the connection fails', async () => {
    let failures = 2;
    const fetchImpl = jest.fn(async (url, init) => {
      if (failures-- > 0) throw new TypeError('fetch failed');
      return rpc(init);
    });
    const data = await readChain(
      { chainId: 1, rpc: 'https://rpc.example' },
      io(fetchImpl),
    );
    expect(data.routes).toHaveLength(2);
  });

  it('fails when the gateway has no code', async () => {
    const fetchImpl = jest.fn(async (url, init) =>
      rpc(init, call =>
        call.method === 'eth_getCode'
          ? { id: call.id, result: '0x' }
          : rpcAnswer(call),
      ),
    );
    await expect(
      readChain({ chainId: 1, rpc: 'https://rpc.example' }, io(fetchImpl)),
    ).rejects.toThrow('Chain 1: no gateway code');
  });

  it('fails when the node keeps refusing a call', async () => {
    const fetchImpl = jest.fn(async (url, init) =>
      response(
        200,
        JSON.parse(init.body).map(({ id }) => ({
          id,
          error: { code: -32017, message: 'Rate limit' },
        })),
      ),
    );
    await expect(
      readChain({ chainId: 1, rpc: 'https://rpc.example' }, io(fetchImpl)),
    ).rejects.toThrow('did not answer');
  });

  it('keeps asking while a rate limit answers part of every batch', async () => {
    const withManyRoutes = call =>
      call.params[0].data === '0xfd326921'
        ? { id: call.id, result: word(20) }
        : rpcAnswer(call);
    const fetchImpl = jest.fn(async (url, init) =>
      response(
        200,
        JSON.parse(init.body).map((call, i) =>
          i === 0
            ? withManyRoutes(call)
            : { id: call.id, error: { code: -32017, message: 'Rate limit' } },
        ),
      ),
    );
    const data = await readChain(
      { chainId: 1, rpc: 'https://rpc.example' },
      io(fetchImpl),
    );
    expect(data.routes).toEqual([
      { id: 0, address: ROUTE },
      { id: 1, address: DISABLED },
    ]);
  });
});

describe('resolveCodes', () => {
  const abi = [
    {
      type: 'function',
      name: 'bridge',
      inputs: [{ name: 'amount', type: 'uint256' }],
      stateMutability: 'payable',
    },
  ];
  const chain = { chainId: 1 };
  const code = withMetadata('6080604052', '11');
  const twinCode = withMetadata('6080604052', '22');
  const places = [
    { chain, address: ROUTE, code },
    { chain, address: TWIN, code: twinCode },
    { chain, address: UNVERIFIED, code: '0x60806040' },
  ];
  const sourcify = jest.fn(async url =>
    url.includes(ROUTE)
      ? response(200, { abi, compilation: { name: 'BridgeImpl' } })
      : response(404, {}),
  );

  it('names code by its source, and its twin by the same name', async () => {
    const cache = {
      codes: { [keccak256('0x6009')]: { name: 'Gone', abi: 'stale' } },
      abis: { stale: [] },
    };
    const named = await resolveCodes(places, cache, io(sourcify));
    expect(named.get(keccak256(code)).name).toBe('BridgeImpl');
    expect(named.get(keccak256(twinCode)).name).toBe('BridgeImpl');
    expect(named.has(keccak256('0x60806040'))).toBe(false);
    expect(Object.keys(cache.codes)).toEqual([keccak256(code)]);
    expect(Object.keys(cache.abis)).toHaveLength(1);
  });

  it('asks no source about code the cache already names', async () => {
    const cache = { codes: {}, abis: {} };
    await resolveCodes(places.slice(0, 1), cache, io(sourcify));
    const fetchImpl = jest.fn(async () => response(404, {}));
    const named = await resolveCodes(places.slice(0, 2), cache, io(fetchImpl));
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(named.get(keccak256(twinCode)).name).toBe('BridgeImpl');
  });

  it('fails when a source does not answer', async () => {
    const fetchImpl = jest.fn(async () => response(500, {}));
    await expect(
      resolveCodes(places.slice(0, 1), { codes: {}, abis: {} }, io(fetchImpl)),
    ).rejects.toThrow('HTTP 500');
  });

  describe('through Etherscan', () => {
    const etherscan = answer =>
      jest.fn(async url =>
        isEtherscan(url) ? response(200, answer) : response(404, {}),
      );
    const withKey = fetchImpl => ({ ...io(fetchImpl), etherscanKey: 'key' });
    const fresh = () => ({ codes: {}, abis: {} });

    it('fails on a refusal, such as a bad key', async () => {
      const fetchImpl = etherscan({
        status: '0',
        message: 'NOTOK',
        result: 'Invalid API Key (#err2)',
      });
      await expect(
        resolveCodes(places.slice(0, 1), fresh(), withKey(fetchImpl)),
      ).rejects.toThrow('Invalid API Key (#err2)');
    });

    it('names no unverified contract', async () => {
      const fetchImpl = etherscan({
        status: '1',
        message: 'OK',
        result: [
          { ContractName: '', ABI: 'Contract source code not verified' },
        ],
      });
      const named = await resolveCodes(
        places.slice(0, 1),
        fresh(),
        withKey(fetchImpl),
      );
      expect(named.size).toBe(0);
    });

    it('waits out a rate limit, and fails when it does not end', async () => {
      let limited = 2;
      const fetchImpl = jest.fn(async url => {
        if (!isEtherscan(url)) return response(404, {});
        return limited-- > 0
          ? response(200, { status: '0', result: 'Max rate limit reached' })
          : response(200, {
              status: '1',
              result: [
                { ContractName: 'BridgeImpl', ABI: JSON.stringify(abi) },
              ],
            });
      });
      const named = await resolveCodes(
        places.slice(0, 1),
        fresh(),
        withKey(fetchImpl),
      );
      expect(named.get(keccak256(code))).toMatchObject({
        name: 'BridgeImpl',
        source: 'etherscan',
      });
      const limiting = etherscan({ status: '0', result: 'Max rate limit' });
      await expect(
        resolveCodes(places.slice(0, 1), fresh(), withKey(limiting)),
      ).rejects.toThrow('Rate limited');
    });

    it('names nothing for an ABI that does not parse', async () => {
      const fetchImpl = etherscan({
        status: '1',
        result: [{ ContractName: 'BridgeImpl', ABI: '{' }],
      });
      const named = await resolveCodes(
        places.slice(0, 1),
        fresh(),
        withKey(fetchImpl),
      );
      expect(named.size).toBe(0);
    });

    it('asks nothing for a chain it does not serve', async () => {
      const fetchImpl = etherscan({ status: '0', result: 'Missing chainid' });
      const unserved = [
        { ...places[0], chain: { chainId: 250, etherscan: false } },
      ];
      const named = await resolveCodes(unserved, fresh(), withKey(fetchImpl));
      expect(named.size).toBe(0);
      expect(fetchImpl.mock.calls.some(([url]) => isEtherscan(url))).toBe(
        false,
      );
    });
  });
});

describe("resolveCodes through the chain's explorer", () => {
  const abi = [
    {
      type: 'function',
      name: 'bridge',
      inputs: [{ name: 'amount', type: 'uint256' }],
      stateMutability: 'payable',
    },
  ];
  const code = withMetadata('6080604052', '11');
  const unverified = '0x60806040';
  const fresh = () => ({ codes: {}, abis: {} });

  it('names code verified on Blockscout', async () => {
    const chain = { chainId: 534352, blockscout: 'https://scroll.example' };
    const fetchImpl = jest.fn(async url =>
      url.startsWith('https://scroll.example/api/v2/smart-contracts/')
        ? response(
            200,
            url.includes(ROUTE)
              ? { is_verified: true, name: 'BridgeImpl', abi }
              : { is_verified: false },
          )
        : response(404, {}),
    );
    const named = await resolveCodes(
      [
        { chain, address: ROUTE, code },
        { chain, address: UNVERIFIED, code: unverified },
      ],
      fresh(),
      io(fetchImpl),
    );
    expect(named.get(keccak256(code))).toMatchObject({
      name: 'BridgeImpl',
      source: 'blockscout',
    });
    expect(named.has(keccak256(unverified))).toBe(false);
  });

  it('names code verified on Routescan', async () => {
    const chain = { chainId: 43114, routescan: true };
    const fetchImpl = jest.fn(async url =>
      url.startsWith('https://api.routescan.io/v2/network/mainnet/evm/43114/')
        ? response(200, {
            status: '1',
            result: [{ ContractName: 'BridgeImpl', ABI: JSON.stringify(abi) }],
          })
        : response(404, {}),
    );
    const named = await resolveCodes(
      [{ chain, address: ROUTE, code }],
      fresh(),
      io(fetchImpl),
    );
    expect(named.get(keccak256(code))).toMatchObject({
      name: 'BridgeImpl',
      source: 'routescan',
    });
  });
});

describe('resolveCodes for a controller', () => {
  const abi = [
    {
      type: 'function',
      name: 'refuelAndSwapAndBridge',
      inputs: [
        {
          name: 'request',
          type: 'tuple',
          components: [{ name: 'refuelRouteId', type: 'uint32' }],
        },
      ],
      outputs: [{ name: '', type: 'bytes' }],
      stateMutability: 'payable',
    },
  ];
  const code = withMetadata('6080604052', '11');
  const places = [{ chain: { chainId: 100 }, address: CONTROLLER, code }];
  const fresh = () => ({ codes: {}, abis: {} });
  const oneWord =
    'uint256 swapAmount = abi.decode(swapResponseData, (uint256));';
  const twoWords =
    '(uint256 swapAmount, ) = abi.decode(\n  swapResponseData,\n  (uint256, address)\n);';

  it('asks Sourcify again for the source, and keeps the words it reads', async () => {
    const fetchImpl = jest.fn(async url => {
      if (!url.includes('sourcify')) return response(404, {});
      const answer = { abi, compilation: { name: 'RefuelController' } };
      return response(
        200,
        url.includes('fields=abi,compilation,sources')
          ? { ...answer, sources: { 'Refuel.sol': { content: oneWord } } }
          : answer,
      );
    });
    const cache = fresh();
    const named = await resolveCodes(places, cache, io(fetchImpl));
    expect(named.get(keccak256(code))).toMatchObject({
      name: 'RefuelController',
      swapReturnWords: 1,
    });
    expect(cache.codes[keccak256(code)].swapReturnWords).toBe(1);
    const asked = fetchImpl.mock.calls.map(([url]) => url);
    expect(asked.filter(url => url.includes('sources'))).toHaveLength(1);
  });

  it("reads the source in the explorer's answer", async () => {
    const chain = { chainId: 534352, blockscout: 'https://scroll.example' };
    const fetchImpl = jest.fn(async url =>
      url.startsWith('https://scroll.example/api/v2/smart-contracts/')
        ? response(200, {
            is_verified: true,
            name: 'FeesTakerController',
            abi,
            source_code: 'contract FeesTakerController {}',
            additional_sources: [{ file_path: 'B.sol', source_code: twoWords }],
          })
        : response(404, {}),
    );
    const named = await resolveCodes(
      [{ chain, address: CONTROLLER, code }],
      fresh(),
      io(fetchImpl),
    );
    expect(named.get(keccak256(code)).swapReturnWords).toBe(2);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['one file', twoWords],
    ['a map of files', JSON.stringify({ 'B.sol': { content: twoWords } })],
    [
      'compiler input in an extra pair of braces',
      `{${JSON.stringify({ sources: { 'B.sol': { content: twoWords } } })}}`,
    ],
    ['text that only opens like JSON', `{ ${twoWords}`],
  ])('reads Etherscan source given as %s', async (_, SourceCode) => {
    const fetchImpl = jest.fn(async url =>
      isEtherscan(url)
        ? response(200, {
            status: '1',
            result: [
              {
                ContractName: 'FeesTakerController',
                ABI: JSON.stringify(abi),
                SourceCode,
              },
            ],
          })
        : response(404, {}),
    );
    const named = await resolveCodes(places, fresh(), {
      ...io(fetchImpl),
      etherscanKey: 'key',
    });
    expect(named.get(keccak256(code)).swapReturnWords).toBe(2);
  });

  it('stops on a controller whose source does not say what it reads', async () => {
    const fetchImpl = jest.fn(async url =>
      url.includes('sourcify')
        ? response(200, {
            abi,
            compilation: { name: 'FeesTakerController' },
            sources: {
              'B.sol': { content: 'contract FeesTakerController {}' },
            },
          })
        : response(404, {}),
    );
    await expect(resolveCodes(places, fresh(), io(fetchImpl))).rejects.toThrow(
      `FeesTakerController at 100:${CONTROLLER}: its source does not say how many words it reads from a swap step`,
    );
  });
});

describe('main', () => {
  const verified = {
    [GATEWAY]: {
      abi: [
        {
          type: 'function',
          name: 'executeRoute',
          inputs: [
            { name: 'routeId', type: 'uint32' },
            { name: 'routeData', type: 'bytes' },
          ],
          stateMutability: 'payable',
        },
      ],
      compilation: { name: 'SocketGateway' },
    },
    [ROUTE]: {
      abi: [
        {
          type: 'function',
          name: 'bridge',
          inputs: [{ name: 'amount', type: 'uint256' }],
          stateMutability: 'payable',
        },
      ],
      compilation: { name: 'BridgeImpl' },
    },
  };
  const world = names =>
    jest.fn(async (url, init) => {
      if (url === 'https://rpc.example') return rpc(init);
      const address = Object.keys(names).find(key => url.includes(key));
      return address ? response(200, names[address]) : response(404, {});
    });
  let dir;
  let savedKey;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'generate-socket-'));
    savedKey = process.env.ETHERSCAN_API_KEY;
    delete process.env.ETHERSCAN_API_KEY;
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    jest.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
    if (savedKey === undefined) delete process.env.ETHERSCAN_API_KEY;
    else process.env.ETHERSCAN_API_KEY = savedKey;
  });

  it('writes the table and the cache, and names code from the cache on the next run', async () => {
    const files = {
      out: path.join(dir, 'table.json'),
      cacheFile: path.join(dir, 'cache.json'),
      envFile: path.join(dir, '.env'),
    };
    fs.writeFileSync(files.envFile, "# key\nNO_VALUE\nETHERSCAN_API_KEY=''\n");
    const chains = [{ chainId: 1, rpc: 'https://rpc.example' }];
    const options = { ...files, chains, sleep: async () => {} };
    await main({ ...options, fetchImpl: world(verified) });
    const table = JSON.parse(fs.readFileSync(files.out, 'utf8'));
    const [route] = Object.keys(table.implementations);
    expect(table.chains[1]).toEqual({
      controllers: {},
      routes: { 0: route, 1: 'disabled' },
      emptyControllers: '',
      emptyRoutes: '',
    });
    expect(table.gatewayFunctions).toHaveLength(1);
    expect(process.env.ETHERSCAN_API_KEY).toBe('');
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining('ETHERSCAN_API_KEY is not set'),
    );
    expect(console.log).toHaveBeenCalledWith('Chain 1: controller 0 unnamed');

    expect(JSON.parse(fs.readFileSync(files.cacheFile, 'utf8')).version).toBe(
      2,
    );

    const cached = world({});
    await main({ ...options, fetchImpl: cached });
    expect(JSON.parse(fs.readFileSync(files.out, 'utf8'))).toEqual(table);
    const lookups = cached.mock.calls
      .map(([url]) => url)
      .filter(url => url !== 'https://rpc.example');
    expect(lookups.some(url => url.includes(ROUTE))).toBe(false);
    expect(lookups.some(url => url.includes(GATEWAY))).toBe(false);
  });

  it('asks again about code a cache of another format names', async () => {
    const files = {
      out: path.join(dir, 'table.json'),
      cacheFile: path.join(dir, 'cache.json'),
      envFile: path.join(dir, '.env'),
    };
    const old = {
      codes: {
        [keccak256(CHAIN_CODES[ROUTE])]: { name: 'OldName', abi: 'old' },
      },
      abis: { old: [] },
    };
    fs.writeFileSync(files.cacheFile, JSON.stringify(old));
    const fetchImpl = world(verified);
    await main({
      ...files,
      chains: [{ chainId: 1, rpc: 'https://rpc.example' }],
      sleep: async () => {},
      fetchImpl,
    });
    const table = JSON.parse(fs.readFileSync(files.out, 'utf8'));
    expect(table.implementations[table.chains[1].routes[0]].name).toBe(
      'BridgeImpl',
    );
    expect(fetchImpl.mock.calls.some(([url]) => url.includes(ROUTE))).toBe(
      true,
    );
  });

  it('refuses a chain list without Ethereum', async () => {
    await expect(
      main({
        chains: [{ chainId: 10, rpc: 'https://rpc.example' }],
        fetchImpl: jest.fn(),
        out: path.join(dir, 'table.json'),
        cacheFile: path.join(dir, 'cache.json'),
        envFile: path.join(dir, '.env'),
      }),
    ).rejects.toThrow('CHAINS must list Ethereum');
  });
});

describe('buildTable', () => {
  const fn = (
    selector,
    signature,
    stateMutability = 'nonpayable',
    returns = '',
  ) => ({
    selector,
    name: signature.slice(0, signature.indexOf('(')),
    signature,
    stateMutability,
    args: [],
    returns,
  });
  const cache = {
    codes: {},
    abis: {
      route: [
        fn('0x00000001', 'bridge()'),
        fn('0x00000002', 'quote()', 'view'),
      ],
      controller: [fn('0x00000003', 'takeFees()', 'payable', 'bytes')],
      gateway: [fn('0x00000004', 'owner()', 'view')],
      clash: [fn('0x00000001', 'swap()')],
      returning: [fn('0x00000001', 'bridge()', 'payable', 'uint256')],
    },
  };
  const chainData = codes => [
    {
      chainId: 10,
      disabledRoute: DISABLED,
      routes: [
        { id: 6, address: EMPTY[2] },
        { id: 4, address: EMPTY[1] },
        { id: 3, address: EMPTY[0] },
        { id: 2, address: UNVERIFIED },
        { id: 1, address: DISABLED },
        { id: 0, address: ROUTE },
      ],
      controllers: [{ id: 0, address: CONTROLLER }],
      controllerCount: 3,
      controllersWithoutAddress: [2],
      codes: new Map(Object.entries(codes)),
    },
  ];
  const codes = {
    [ROUTE]: '0x6002',
    [DISABLED]: '0x6003',
    [CONTROLLER]: '0x6004',
    [UNVERIFIED]: '0x6005',
    [EMPTY[0]]: '0x',
    [EMPTY[1]]: '0x',
    [EMPTY[2]]: '0x',
  };
  const gateway = { name: 'SocketGateway', abi: 'gateway' };

  it('names each ID, marks a disabled one, leaves out unnamed code and lists the empty ones', () => {
    const named = new Map([
      [keccak256('0x6002'), { name: 'BridgeImpl', abi: 'route' }],
      [keccak256('0x6004'), { name: 'FeesTaker', abi: 'controller' }],
    ]);
    const table = buildTable(chainData(codes), named, cache, gateway);
    const [route] = Object.keys(table.implementations);
    expect(table.chains[10]).toEqual({
      controllers: { 0: expect.stringMatching(/^FeesTaker\./) },
      routes: { 0: route, 1: 'disabled' },
      emptyControllers: '2',
      emptyRoutes: '3-4,6',
    });
    expect(table.functions['0x00000001']).toEqual({
      signature: 'bridge()',
      args: [],
      returns: '',
    });
    expect(table.functions['0x00000003'].returns).toBe('bytes');
    expect(table.implementations[route]).toEqual({
      name: 'BridgeImpl',
      functions: ['0x00000001'],
    });
    expect(Object.keys(table.functions)).toEqual([
      '0x00000001',
      '0x00000003',
      '0x00000004',
    ]);
    expect(table.gatewayFunctions).toEqual(['0x00000004']);
  });

  it('reads code named DisabledSocketRoute as disabled', () => {
    const named = new Map([
      [keccak256('0x6002'), { name: 'DisabledSocketRoute', abi: 'route' }],
    ]);
    const table = buildTable(chainData(codes), named, cache, gateway);
    expect(table.chains[10].routes).toEqual({ 0: 'disabled', 1: 'disabled' });
  });

  it('gives a controller its read of a swap return and a key of its own for each read', () => {
    const twoControllers = chainData({
      ...codes,
      [CONTROLLER]: '0x6004',
      [TWIN]: '0x6006',
    });
    twoControllers[0].controllers.push({ id: 1, address: TWIN });
    const named = new Map([
      [
        keccak256('0x6004'),
        { name: 'FeesTaker', abi: 'controller', swapReturnWords: 1 },
      ],
      [
        keccak256('0x6006'),
        { name: 'FeesTaker', abi: 'controller', swapReturnWords: 2 },
      ],
    ]);
    const table = buildTable(twoControllers, named, cache, gateway);
    const { 0: oneWord, 1: twoWords } = table.chains[10].controllers;
    expect(oneWord).not.toBe(twoWords);
    expect(table.implementations[oneWord].swapReturnWords).toBe(1);
    expect(table.implementations[twoWords].swapReturnWords).toBe(2);
  });

  it('refuses one signature with two return types, under one name too', () => {
    for (const name of ['BridgeImplV2', 'BridgeImpl']) {
      const named = new Map([
        [keccak256('0x6002'), { name: 'BridgeImpl', abi: 'route' }],
        [keccak256('0x6004'), { name, abi: 'returning' }],
      ]);
      expect(() => buildTable(chainData(codes), named, cache, gateway)).toThrow(
        'bridge() returns (uint256) and ()',
      );
    }
  });

  it('refuses one selector for two signatures', () => {
    const named = new Map([
      [keccak256('0x6002'), { name: 'BridgeImpl', abi: 'route' }],
      [keccak256('0x6004'), { name: 'SwapImpl', abi: 'clash' }],
    ]);
    expect(() => buildTable(chainData(codes), named, cache, gateway)).toThrow(
      '0x00000001 is swap() and bridge()',
    );
  });
});
