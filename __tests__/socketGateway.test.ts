import {
  encodeFunctionData,
  getAddress,
  parseAbi,
  toFunctionSelector,
  type Hex,
} from 'viem';

import { SWAP_OUTPUT_AMOUNT } from '../src/constants/socket';
import socketData from '../src/data/socketGateway.json';

import * as abiLayout from '../src/utils/abiLayout';
import {
  decodeSocketGateway,
  type SocketGatewayCall,
  type SocketRouteCall,
} from '../src/utils/socketGateway';

import socketCalls from './fixtures/socket/calls.json';

const GATEWAY = '0x3a23f943181408eac424116af7b7790c94cb97a5';
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';
const NATIVE = '0xEeeeeEeeeEeEeeEeEeEeeEEEeeeeEeeeeeeeEEeE';
const FEE_TAKER = '0xDA1c734b7843f18E9B1A25Bb997A45975315C001';
const HOLDER = '0x5AaFc1f252d544f744d17a4E734afd6efC47edE4';

const BRIDGE_NATIVE_TO =
  'bridgeNativeTo(uint256,(address[],address,uint256,uint32[],uint256,uint8,uint8,bytes32,bytes))';
const PERFORM_ACTION_WITH_IN =
  'performActionWithIn(address,address,uint256,bytes32,bytes)';

const abi = parseAbi([
  'function executeRoute(uint32 routeId, bytes routeData)',
  'function executeRoutes(uint32[] routeIds, bytes[] dataItems)',
  'function executeController((uint32 controllerId, bytes data) request)',
  'function executeControllers((uint32 controllerId, bytes data)[] requests)',
  'function rescueEther(address userAddress, uint256 amount)',
  'function disableRoute(uint32 routeId)',
  'function setApprovalForRouters(address[] routes, address[] tokens, bool isMax)',
  'function performActionWithIn(address fromToken, address toToken, uint256 amount, bytes32 metadata, bytes swapExtraData)',
  'function performAction(address fromToken, address toToken, uint256 amount, address receiverAddress, bytes32 metadata, bytes swapExtraData)',
  'function takeFeesAndBridge((address, address, uint256, uint32, bytes) request)',
  'function takeFeesAndSwap((address, address, uint256, uint32, bytes) request)',
  'function takeFeeAndSwapAndBridge((address, address, uint256, uint32, bytes, uint32, bytes) request)',
  'function takeFeesAndMultiBridge((address, address, uint256, uint32[], bytes[]) request)',
  'function takeFeeAndRefuelAndSwapAndBridge((address, address, uint256, uint32, bytes, uint32, bytes, uint32, bytes) request)',
  'function refuelAndSwapAndBridge((uint32, bytes, uint32, bytes, uint32, bytes) request)',
  'function swapAndMultiBridge((uint32 swapRouteId, bytes swapImplData, uint32[] bridgeRouteIds, bytes[] bridgeImplDataItems, uint256[] bridgeRatios, bytes[] eventDataItems) swapMultiBridgeRequest)',
]);

type Table = {
  chains: Record<
    string,
    { controllers: Record<string, string>; routes: Record<string, string> }
  >;
  functions: Record<string, { signature: string; returns: string }>;
  gatewayFunctions: string[];
  implementations: Record<
    string,
    { functions: string[]; swapReturnWords?: number }
  >;
};

const table = socketData as Table;

const encode = (functionName: string, args: unknown[]): Hex =>
  encodeFunctionData({ abi, functionName, args } as Parameters<
    typeof encodeFunctionData
  >[0]);

// What the gateway hands route 446 in a captured call: bridgeNativeTo.
const ACROSS = `0x${socketCalls['eth-fallback-446-bridgeNativeTo'].input.slice(
  10,
)}` as Hex;
const SWAP = encode('performActionWithIn', [
  USDC,
  NATIVE,
  1_000_000n,
  `0x${'00'.repeat(32)}`,
  '0x',
]);

const decode = (data: Hex) =>
  decodeSocketGateway(data, { chainId: 1, contract: GATEWAY });

function gatewayCall(data: Hex): SocketGatewayCall {
  const call = decode(data);
  if (call && call.kind === 'socket-gateway') return call;
  throw new Error(`Not decoded as a gateway call: ${JSON.stringify(call)}`);
}

const controllerOf = (id: number, data: Hex) =>
  gatewayCall(encode('executeController', [{ controllerId: id, data }]))
    .controllers[0];

describe('socketGateway.json', () => {
  it('names only implementations and functions it holds', () => {
    const { chains, functions, gatewayFunctions, implementations } = table;
    const named = Object.values(chains).flatMap(chain =>
      [chain.routes, chain.controllers].flatMap(Object.values),
    );
    expect(
      named.filter(key => key !== 'disabled' && !(key in implementations)),
    ).toEqual([]);
    const selectors = [
      ...gatewayFunctions,
      ...Object.values(implementations).flatMap(entry => entry.functions),
    ];
    expect(selectors.filter(selector => !(selector in functions))).toEqual([]);
  });

  it('records for every function an implementation lists a return a swap step is read by', () => {
    const listed = [
      ...new Set(
        Object.values(table.implementations).flatMap(entry => entry.functions),
      ),
    ].map(selector => table.functions[selector]);
    const namesReturning = (returns: string) => [
      ...new Set(
        listed
          .filter(fn => fn.returns === returns)
          .map(fn => fn.signature.split('(')[0])
          .sort(),
      ),
    ];
    expect([...new Set(listed.map(fn => fn.returns))].sort()).toEqual([
      '',
      'bytes',
      'uint256',
      'uint256,address',
    ]);
    expect(namesReturning('uint256')).toEqual(['performAction']);
    expect(namesReturning('uint256,address')).toEqual(['performActionWithIn']);
    expect(namesReturning('bytes')).toEqual([
      'refuelAndSwapAndBridge',
      'takeFeeAndRefuelAndSwapAndBridge',
      'takeFeeAndSwapAndBridge',
      'takeFeesAndBridge',
      'takeFeesAndSwap',
    ]);
  });

  it('records how many words each controller build reads from a swap step', () => {
    const readers = new Set(
      Object.entries(table.functions)
        .filter(([, fn]) =>
          [
            'refuelAndSwapAndBridge',
            'takeFeeAndRefuelAndSwapAndBridge',
            'takeFeeAndSwapAndBridge',
          ].includes(fn.signature.split('(')[0]),
        )
        .map(([selector]) => selector),
    );
    const entries = Object.values(table.implementations);
    expect(
      entries.filter(
        entry =>
          entry.functions.some(selector => readers.has(selector)) !==
          [1, 2].includes(entry.swapReturnWords ?? 0),
      ),
    ).toEqual([]);
    const oneWord = Object.entries(table.chains).flatMap(([chainId, chain]) =>
      (['controllers', 'routes'] as const).flatMap(kind =>
        Object.entries(chain[kind])
          .filter(
            ([, key]) => table.implementations[key]?.swapReturnWords === 1,
          )
          .map(([id]) => `${chainId} ${kind} ${id}`),
      ),
    );
    expect(oneWord).toEqual(['100 controllers 0']);
  });
});

describe('decodeSocketGateway', () => {
  it('reads only the gateway, on a chain the table covers', () => {
    const data = encode('executeRoute', [446, ACROSS]);
    expect(
      decodeSocketGateway(data, { chainId: 1, contract: getAddress(GATEWAY) }),
    ).toMatchObject({ kind: 'socket-gateway' });
    expect(
      decodeSocketGateway(data, { chainId: 1, contract: USDC }),
    ).toBeNull();
    expect(
      decodeSocketGateway(data, { chainId: 324, contract: GATEWAY }),
    ).toBeNull();
    expect(
      decodeSocketGateway(data, { chainId: undefined, contract: GATEWAY }),
    ).toBeNull();
    expect(
      decodeSocketGateway(data, { chainId: 1, contract: undefined }),
    ).toBeNull();
  });

  it('runs the route the first four bytes name with whatever follows them', () => {
    expect(decode('0x000001be')).toEqual({
      kind: 'socket-gateway',
      signature: null,
      args: [],
      controllers: [],
      routes: [
        {
          id: 446,
          implementation: 'AcrossImplV3',
          disabled: false,
          empty: false,
          data: '0x',
          call: null,
          misencoded: false,
          afterSwap: false,
          lacksBridgeAfterSwap: false,
        },
      ],
      unpaired: false,
    });
  });

  it('decodes executeRoute as the gateway decodes a route ID', () => {
    const viaRouteId = gatewayCall(`0x000001be${ACROSS.slice(2)}`);
    const viaExecuteRoute = gatewayCall(encode('executeRoute', [446, ACROSS]));
    expect(viaExecuteRoute.signature).toBe('executeRoute(uint32,bytes)');
    expect(viaExecuteRoute.routes).toEqual(viaRouteId.routes);
    expect(viaRouteId.routes[0].call?.signature).toBe(BRIDGE_NATIVE_TO);
  });

  it('marks a disabled route and names no implementation for an ID the table lacks', () => {
    expect(
      gatewayCall(encode('executeRoute', [386, '0x12345678'])).routes,
    ).toEqual([
      {
        id: 386,
        implementation: null,
        disabled: true,
        empty: false,
        data: '0x12345678',
        call: null,
        misencoded: false,
        afterSwap: false,
        lacksBridgeAfterSwap: false,
      },
    ]);
    expect(gatewayCall(`0xffffffff${ACROSS.slice(2)}`).routes).toEqual([
      {
        id: 4294967295,
        implementation: null,
        disabled: false,
        empty: false,
        data: ACROSS,
        call: null,
        misencoded: false,
        afterSwap: false,
        lacksBridgeAfterSwap: false,
      },
    ]);
  });

  it('keeps route data the implementation does not decode as written, with the reason', () => {
    const cut = ACROSS.slice(0, 74) as Hex;
    const dirty = `${SWAP.slice(0, 10)}01${SWAP.slice(12)}` as Hex;
    for (const [id, data, misencoded] of [
      [446, cut, 'layout'],
      [434, dirty, 'value'],
      [446, '0x12345678', false],
    ] as const) {
      expect(gatewayCall(encode('executeRoute', [id, data])).routes[0]).toEqual(
        expect.objectContaining({ data, call: null, misencoded }),
      );
    }
  });

  it('marks bytes sent after the selector of a function without parameters', () => {
    const callOf = (id: number, data: Hex) =>
      gatewayCall(encode('executeRoute', [id, data])).routes[0].call;
    const packed = `0x52106ce9${'ab'.repeat(20)}${'00'.repeat(31)}01` as Hex;
    expect(callOf(385, packed)).toEqual({
      signature: 'bridgeERC20ToOptimised()',
      args: [],
      packed: true,
    });
    expect(callOf(385, '0x52106ce9ab')).toHaveProperty('packed', true);
    expect(callOf(385, '0x52106ce9')).toEqual({
      signature: 'bridgeERC20ToOptimised()',
      args: [],
    });
    expect(callOf(446, ACROSS)).not.toHaveProperty('packed');
  });

  it('pairs the IDs of executeRoutes with their data items', () => {
    const paired = gatewayCall(
      encode('executeRoutes', [
        [446, 434],
        [ACROSS, SWAP],
      ]),
    );
    expect(
      paired.routes.map(route => [route.id, route.call?.signature]),
    ).toEqual([
      [446, BRIDGE_NATIVE_TO],
      [434, PERFORM_ACTION_WITH_IN],
    ]);
    expect(paired.unpaired).toBe(false);
    const unpaired = gatewayCall(
      encode('executeRoutes', [[446, 434], [ACROSS]]),
    );
    expect(unpaired.routes.map(route => route.id)).toEqual([446]);
    expect(unpaired.unpaired).toBe(true);
  });

  it('decodes each controller of executeControllers', () => {
    const bridge = encode('takeFeesAndBridge', [
      [FEE_TAKER, USDC, 150_000_000n, 446, ACROSS],
    ]);
    const call = gatewayCall(
      encode('executeControllers', [
        [
          { controllerId: 2, data: bridge },
          { controllerId: 7, data: '0x1234' },
        ],
      ]),
    );
    expect(call.signature).toBe('executeControllers((uint32,bytes)[])');
    expect(call.controllers).toEqual([
      {
        id: 2,
        implementation: 'FeesTakerController',
        disabled: false,
        empty: false,
        data: bridge,
        call: {
          signature:
            'takeFeesAndBridge((address,address,uint256,uint32,bytes))',
          args: [],
        },
        misencoded: false,
        fee: { recipient: FEE_TAKER, token: USDC, amount: 150_000_000n },
        routes: [
          expect.objectContaining({
            id: 446,
            implementation: 'AcrossImplV3',
            data: ACROSS,
          }),
        ],
        unpaired: false,
      },
      {
        id: 7,
        implementation: null,
        disabled: false,
        empty: false,
        data: '0x1234',
        call: null,
        misencoded: false,
        routes: [],
        unpaired: false,
      },
    ]);
  });

  it('runs a route per ID of takeFeesAndMultiBridge, with the fee in the native coin', () => {
    const multiBridge = (ids: number[], items: Hex[]) =>
      controllerOf(
        1,
        encode('takeFeesAndMultiBridge', [[FEE_TAKER, NATIVE, 1n, ids, items]]),
      );
    const short = multiBridge([446, 434], [ACROSS]);
    expect(short?.fee).toEqual({
      recipient: FEE_TAKER,
      token: null,
      amount: 1n,
    });
    expect(short?.routes.map(route => route.id)).toEqual([446]);
    expect(short?.unpaired).toBe(true);
    const extra = multiBridge([446], [ACROSS, SWAP]);
    expect(extra?.routes.map(route => route.id)).toEqual([446]);
    expect(extra?.unpaired).toBe(false);
  });

  it('follows refuelAndSwapAndBridge to the bridge the swap pays, with no fee', () => {
    const controller = controllerOf(
      0,
      encode('refuelAndSwapAndBridge', [[420, '0x', 434, SWAP, 446, '0xabcd']]),
    );
    expect(controller?.implementation).toBe('RefuelSwapAndBridgeController');
    expect(controller).not.toHaveProperty('fee');
    expect(controller?.routes).toEqual([
      {
        id: 420,
        implementation: 'RefuelBridgeImpl',
        disabled: false,
        empty: false,
        data: '0x',
        call: null,
        misencoded: false,
        afterSwap: false,
        lacksBridgeAfterSwap: false,
      },
      expect.objectContaining({
        id: 434,
        implementation: 'ZeroxV2SwapImpl',
        call: expect.objectContaining({ signature: PERFORM_ACTION_WITH_IN }),
      }),
      {
        id: 446,
        implementation: 'AcrossImplV3',
        disabled: false,
        empty: false,
        data: '0xabcd',
        call: {
          signature: 'bridgeAfterSwap(uint256,bytes)',
          args: [
            { name: 'amount', type: 'uint256', value: SWAP_OUTPUT_AMOUNT },
            { name: 'bridgeData', type: 'bytes', value: '0xabcd' },
          ],
        },
        misencoded: false,
        afterSwap: true,
        lacksBridgeAfterSwap: false,
      },
    ]);
  });

  it('follows the other fee controller functions into their routes', () => {
    const swap = controllerOf(
      2,
      encode('takeFeesAndSwap', [[FEE_TAKER, USDC, 1n, 434, SWAP]]),
    );
    expect(
      swap?.routes.map(route => [route.id, route.call?.signature]),
    ).toEqual([[434, PERFORM_ACTION_WITH_IN]]);
    const refuel = controllerOf(
      2,
      encode('takeFeeAndRefuelAndSwapAndBridge', [
        [FEE_TAKER, USDC, 1n, 420, '0x', 434, SWAP, 446, '0xabcd'],
      ]),
    );
    expect(refuel?.fee).toEqual({
      recipient: FEE_TAKER,
      token: USDC,
      amount: 1n,
    });
    expect(
      refuel?.routes.map(route => [route.id, route.afterSwap, route.data]),
    ).toEqual([
      [420, false, '0x'],
      [434, false, SWAP],
      [446, true, '0xabcd'],
    ]);
  });

  it('keeps a controller call that does not decode as written', () => {
    const data: Hex = `0x7cd5c291${'00'.repeat(8)}`;
    expect(controllerOf(2, data)).toEqual({
      id: 2,
      implementation: 'FeesTakerController',
      disabled: false,
      empty: false,
      data,
      call: null,
      misencoded: 'layout',
      routes: [],
      unpaired: false,
    });
  });

  it("decodes the gateway's other functions by their arguments", () => {
    expect(decode(encode('rescueEther', [HOLDER, 1n]))).toEqual({
      kind: 'socket-gateway',
      signature: 'rescueEther(address,uint256)',
      args: [
        { name: 'userAddress', type: 'address', value: HOLDER },
        { name: 'amount', type: 'uint256', value: '1' },
      ],
      controllers: [],
      routes: [],
      unpaired: false,
    });
    expect(gatewayCall(encode('disableRoute', [386])).args).toEqual([
      { name: 'routeId', type: 'uint32', value: '386' },
    ]);
    expect(
      gatewayCall(
        encode('setApprovalForRouters', [[HOLDER, FEE_TAKER], [USDC], true]),
      ).args,
    ).toEqual([
      { name: 'routeAddresses[0]', type: 'address', value: HOLDER },
      { name: 'routeAddresses[1]', type: 'address', value: FEE_TAKER },
      { name: 'tokenAddresses[0]', type: 'address', value: USDC },
      { name: 'isMax', type: 'bool', value: 'true' },
    ]);
  });

  it('marks swapAndMultiBridge, which never completes', () => {
    const request = 'swapMultiBridgeRequest';
    expect(
      decode(
        encode('swapAndMultiBridge', [
          {
            swapRouteId: 434,
            swapImplData: SWAP,
            bridgeRouteIds: [446],
            bridgeImplDataItems: ['0xabcd'],
            bridgeRatios: [10n ** 20n],
            eventDataItems: ['0x'],
          },
        ]),
      ),
    ).toEqual({
      kind: 'socket-gateway',
      signature:
        'swapAndMultiBridge((uint32,bytes,uint32[],bytes[],uint256[],bytes[]))',
      args: [
        { name: `${request}.swapRouteId`, type: 'uint32', value: '434' },
        { name: `${request}.swapImplData`, type: 'bytes', value: SWAP },
        { name: `${request}.bridgeRouteIds`, type: 'uint32[]', value: '[446]' },
        {
          name: `${request}.bridgeImplDataItems`,
          type: 'bytes[]',
          value: '["0xabcd"]',
        },
        {
          name: `${request}.bridgeRatios`,
          type: 'uint256[]',
          value: '["100000000000000000000"]',
        },
        { name: `${request}.eventDataItems`, type: 'bytes[]', value: '["0x"]' },
      ],
      controllers: [],
      routes: [],
      unpaired: false,
      alwaysFails: true,
    });
    expect(decode(encode('rescueEther', [HOLDER, 1n]))).not.toHaveProperty(
      'alwaysFails',
    );
  });

  it('shows requests whose offsets share one encoded request as written, for their layout', () => {
    const word = (value: number) => value.toString(16).padStart(64, '0');
    const request = `${word(2)}${word(64)}${word(4)}${'deadbeef'.padEnd(
      64,
      '0',
    )}`;
    const args = `0x${word(32)}${word(3)}${word(96).repeat(3)}${request}`;
    const selector = encode('executeControllers', [[]]).slice(0, 10);
    expect(decode(`${selector}${args.slice(2)}` as Hex)).toEqual({
      kind: 'misencoded-call',
      selector,
      misencoded: 'layout',
    });
  });

  it('marks an ID whose address runs no contract', () => {
    expect(
      gatewayCall(encode('executeRoute', [9, '0x12345678'])).routes[0],
    ).toMatchObject({ id: 9, implementation: null, empty: true });
    expect(controllerOf(2, '0x12345678')).toMatchObject({ empty: false });
  });

  it('reads a controller ID the table does not hold as unknown, not empty', () => {
    expect(controllerOf(3, '0x12345678')).toMatchObject({
      id: 3,
      implementation: null,
      empty: false,
    });
  });

  it('sends every bridge step bridgeAfterSwap and marks an implementation without it', () => {
    const controller = controllerOf(
      0,
      encode('refuelAndSwapAndBridge', [[420, '0x', 434, SWAP, 434, '0xabcd']]),
    );
    expect(controller.routes[2]).toEqual({
      id: 434,
      implementation: 'ZeroxV2SwapImpl',
      disabled: false,
      empty: false,
      data: '0xabcd',
      call: {
        signature: 'bridgeAfterSwap(uint256,bytes)',
        args: [
          { name: 'amount', type: 'uint256', value: SWAP_OUTPUT_AMOUNT },
          { name: 'bridgeData', type: 'bytes', value: '0xabcd' },
        ],
      },
      misencoded: false,
      afterSwap: true,
      lacksBridgeAfterSwap: true,
    });
  });

  it('marks the swap whose output a controller bridges', () => {
    const feeds = (id: number, data: Hex) =>
      controllerOf(id, data).routes.map(route => route.swapOutput);
    expect(
      feeds(
        2,
        encode('takeFeeAndSwapAndBridge', [
          [FEE_TAKER, USDC, 1n, 434, SWAP, 446, '0xabcd'],
        ]),
      ),
    ).toEqual(['amount', undefined]);
    expect(
      feeds(
        2,
        encode('takeFeeAndRefuelAndSwapAndBridge', [
          [FEE_TAKER, USDC, 1n, 420, '0x', 434, SWAP, 446, '0xabcd'],
        ]),
      ),
    ).toEqual([undefined, 'amount', undefined]);
    expect(
      feeds(
        0,
        encode('refuelAndSwapAndBridge', [
          [420, '0x', 434, SWAP, 446, '0xabcd'],
        ]),
      ),
    ).toEqual([undefined, 'amount', undefined]);
    expect(
      feeds(2, encode('takeFeesAndSwap', [[FEE_TAKER, USDC, 1n, 434, SWAP]])),
    ).toEqual([undefined]);
  });

  it('reads what a swap step returns as the amount the controller bridges', () => {
    const swapOutput = (id: number, data: Hex, target = { chainId: 1 }) =>
      (
        decodeSocketGateway(
          encode('executeController', [
            {
              controllerId: 0,
              data: encode('refuelAndSwapAndBridge', [
                [420, '0x', id, data, 446, '0xabcd'],
              ]),
            },
          ]),
          { ...target, contract: GATEWAY },
        ) as SocketGatewayCall
      ).controllers[0].routes[1].swapOutput;
    const performAction = encode('performAction', [
      USDC,
      NATIVE,
      1_000_000n,
      HOLDER,
      `0x${'00'.repeat(32)}`,
      '0x',
    ]);
    expect(swapOutput(434, SWAP)).toBe('amount');
    expect(swapOutput(434, performAction)).toBe('none');
    expect(swapOutput(446, ACROSS)).toBe('none');
    expect(swapOutput(10, SWAP)).toBe('none');
    expect(swapOutput(386, '0x')).toBe('none');
    expect(swapOutput(394, SWAP)).toBe('unknown');
    expect(swapOutput(434, '0x12345678')).toBe('none');
    expect(swapOutput(434, toFunctionSelector('socketGateway()'))).toBe('none');
    expect(swapOutput(434, '0x')).toBe('none');
    expect(swapOutput(434, '0x123456')).toBe('none');
    const linea = { chainId: 59144, contract: GATEWAY };
    const entries = [
      (data: Hex) => `0x00000183${data.slice(2)}` as Hex,
      (data: Hex) => encode('executeRoute', [387, data]),
      (data: Hex) => encode('executeRoutes', [[387], [data]]),
    ];
    for (const entry of entries) {
      const lineaSwap = (swapRoute: number, data: Hex) =>
        (
          decodeSocketGateway(
            entry(
              encode('takeFeeAndSwapAndBridge', [
                [FEE_TAKER, USDC, 1n, swapRoute, data, 402, '0xabcd'],
              ]),
            ),
            linea,
          ) as SocketGatewayCall
        ).routes[0].plan?.routes[0].swapOutput;
      expect(
        lineaSwap(
          387,
          encode('takeFeesAndSwap', [[FEE_TAKER, USDC, 1n, 394, SWAP]]),
        ),
      ).toBe('offset');
      expect(
        lineaSwap(
          387,
          encode('takeFeesAndMultiBridge', [
            [FEE_TAKER, USDC, 1n, [402], [ACROSS]],
          ]),
        ),
      ).toBe('none');
      expect(lineaSwap(394, SWAP)).toBe('amount');
      expect(lineaSwap(394, performAction)).toBe('none');
      expect(lineaSwap(394, '0x12345678')).toBe('none');
    }
  });

  it('reads one word as the swap amount under the Gnosis controller build that decodes no more', () => {
    const swapOutput = (
      controllerId: number,
      routeId: number,
      data: Hex,
      call: { value?: string } = { value: '0' },
    ) =>
      (
        decodeSocketGateway(
          encode('executeController', [
            {
              controllerId,
              data: encode('refuelAndSwapAndBridge', [
                [3, '0x', routeId, data, 390, '0xabcd'],
              ]),
            },
          ]),
          { chainId: 100, contract: GATEWAY, ...call },
        ) as SocketGatewayCall
      ).controllers[0].routes[1].swapOutput;
    const performAction = encode('performAction', [
      USDC,
      NATIVE,
      1_000_000n,
      HOLDER,
      `0x${'00'.repeat(32)}`,
      '0x',
    ]);
    expect(swapOutput(0, 388, performAction)).toBe('amount');
    expect(swapOutput(0, 9, performAction)).toBe('amount');
    expect(swapOutput(1, 388, performAction)).toBe('none');
    expect(swapOutput(0, 388, SWAP)).toBe('amount');
    expect(swapOutput(1, 388, SWAP)).toBe('amount');
    expect(swapOutput(0, 388, '0x12345678')).toBe('unknown');
    expect(swapOutput(1, 388, '0x12345678')).toBe('none');
    const getter = toFunctionSelector('socketGateway()');
    expect(swapOutput(0, 388, getter)).toBe('unknown');
    for (const data of ['0x12345678', getter] as const) {
      expect(swapOutput(0, 388, data, { value: '1' })).toBe('none');
      expect(swapOutput(0, 388, data, {})).toBe('unknown');
      expect(swapOutput(1, 388, data, { value: '1' })).toBe('none');
    }
    expect(swapOutput(0, 388, '0x')).toBe('none');
    expect(swapOutput(0, 390, '0x')).toBe('none');
    expect(swapOutput(0, 10, SWAP)).toBe('none');
    expect(swapOutput(0, 4, SWAP)).toBe('unknown');
  });

  it('reads a swap step whose return type it does not know as unknown', () => {
    jest.isolateModules(() => {
      const selector = toFunctionSelector(PERFORM_ACTION_WITH_IN);
      jest.doMock('../src/data/socketGateway.json', () => {
        const actual = jest.requireActual('../src/data/socketGateway.json');
        return {
          ...actual,
          functions: {
            ...actual.functions,
            [selector]: { ...actual.functions[selector], returns: 'bool' },
          },
        };
      });
      const isolated: typeof import('../src/utils/socketGateway') = require('../src/utils/socketGateway');
      const call = isolated.decodeSocketGateway(
        encode('executeController', [
          {
            controllerId: 0,
            data: encode('refuelAndSwapAndBridge', [
              [420, '0x', 434, SWAP, 446, '0xabcd'],
            ]),
          },
        ]),
        { chainId: 1, contract: GATEWAY },
      ) as SocketGatewayCall;
      expect(call.controllers[0].routes[1].swapOutput).toBe('unknown');
    });
  });

  it("reads the disabled contract's getter as one word, which only the one-word build takes", () => {
    jest.isolateModules(() => {
      jest.doMock('../src/data/socketGateway.json', () => {
        const actual = jest.requireActual('../src/data/socketGateway.json');
        return {
          ...actual,
          chains: {
            ...actual.chains,
            100: {
              ...actual.chains[100],
              routes: { ...actual.chains[100].routes, 4: 'disabled' },
            },
          },
        };
      });
      const isolated: typeof import('../src/utils/socketGateway') = require('../src/utils/socketGateway');
      const getter = toFunctionSelector('socketGateway()');
      const swapOutput = (controllerId: number, value: string) =>
        (
          isolated.decodeSocketGateway(
            encode('executeController', [
              {
                controllerId,
                data: encode('refuelAndSwapAndBridge', [
                  [3, '0x', 4, getter, 390, '0xabcd'],
                ]),
              },
            ]),
            { chainId: 100, contract: GATEWAY, value },
          ) as SocketGatewayCall
        ).controllers[0].routes[1].swapOutput;
      expect(swapOutput(0, '0')).toBe('unknown');
      expect(swapOutput(1, '0')).toBe('none');
      expect(swapOutput(0, '1')).toBe('none');
    });
  });

  it("reads the disabled contract's own getter only in a call that sends no coin", () => {
    const getter = toFunctionSelector('socketGateway()');
    const routeOf = (id: number, data: string, value?: string) =>
      (
        decodeSocketGateway(encode('executeRoute', [id, data]), {
          chainId: 1,
          contract: GATEWAY,
          value,
        }) as SocketGatewayCall
      ).routes[0];
    for (const data of [getter, `${getter}${'00'.repeat(40)}`]) {
      for (const value of ['0', '0x0']) {
        expect(routeOf(386, data, value)).toEqual(
          expect.objectContaining({
            disabled: true,
            call: { signature: 'socketGateway()', args: [] },
            misencoded: false,
          }),
        );
      }
    }
    for (const value of [undefined, '1', '', ' 0', 'abc']) {
      expect(routeOf(386, getter, value).call).toBeNull();
    }
    expect(routeOf(386, '0x12345678', '0').call).toBeNull();
    expect(routeOf(446, getter, '0').call).toBeNull();
  });

  it('runs a controller the gateway holds as a route with its fee and routes', () => {
    const linea = { chainId: 59144, contract: GATEWAY };
    const bridge = encode('takeFeesAndBridge', [
      [FEE_TAKER, NATIVE, 5n, 402, ACROSS],
    ]);
    const signature =
      'takeFeesAndBridge((address,address,uint256,uint32,bytes))';
    const plan = {
      fee: { recipient: FEE_TAKER, token: null, amount: 5n },
      routes: [
        expect.objectContaining({
          id: 402,
          call: expect.objectContaining({ signature: BRIDGE_NATIVE_TO }),
        }),
      ],
      unpaired: false,
    };
    for (const data of [
      `0x00000183${bridge.slice(2)}`,
      encode('executeRoute', [387, bridge]),
      encode('executeRoutes', [[387], [bridge]]),
    ] as Hex[]) {
      const call = decodeSocketGateway(data, linea) as SocketGatewayCall;
      expect(call.routes[0]).toEqual(
        expect.objectContaining({
          id: 387,
          implementation: 'FeesTakerController',
          call: { signature, args: [] },
          plan,
        }),
      );
    }
    expect(
      (
        decodeSocketGateway(
          `0x00000183${bridge.slice(2, 74)}`,
          linea,
        ) as SocketGatewayCall
      ).routes[0],
    ).toEqual(
      expect.objectContaining({ id: 387, call: null, misencoded: 'layout' }),
    );
  });

  it('follows controllers inside controllers three levels deep', () => {
    const linea = { chainId: 59144, contract: GATEWAY };
    const wrap = (data: Hex, fee: bigint) =>
      encode('takeFeesAndBridge', [[FEE_TAKER, NATIVE, fee, 387, data]]);
    const innermost = encode('takeFeesAndBridge', [
      [FEE_TAKER, NATIVE, 9n, 0, '0x'],
    ]);
    const entries = [
      (data: Hex) => `0x00000183${data.slice(2)}` as Hex,
      (data: Hex) => encode('executeRoute', [387, data]),
      (data: Hex) => encode('executeRoutes', [[387], [data]]),
    ];
    for (const entry of entries) {
      const levels = (data: Hex) => {
        const found = [];
        let route: SocketRouteCall | undefined = (
          decodeSocketGateway(entry(data), linea) as SocketGatewayCall
        ).routes[0];
        while (route) {
          found.push(route);
          route = route.plan?.routes[0];
        }
        return found;
      };
      const deep = levels(wrap(wrap(innermost, 6n), 5n));
      expect(deep.map(({ id, plan }) => [id, plan?.fee?.amount])).toEqual([
        [387, 5n],
        [387, 6n],
        [387, 9n],
        [0, undefined],
      ]);
      expect(deep[3]).toMatchObject({ empty: true, call: null });
      expect(deep.some(route => route.nestedTooDeep)).toBe(false);
      const tooDeep = levels(wrap(wrap(wrap(innermost, 7n), 6n), 5n));
      expect(tooDeep.map(({ id }) => id)).toEqual([387, 387, 387, 387]);
      expect(tooDeep[3]).toEqual(
        expect.objectContaining({
          nestedTooDeep: true,
          call: expect.objectContaining({
            signature:
              'takeFeesAndBridge((address,address,uint256,uint32,bytes))',
            args: expect.arrayContaining([
              { name: 'ftbRequest.routeId', type: 'uint32', value: '0' },
            ]),
          }),
        }),
      );
      expect(tooDeep[3].plan).toBeUndefined();
    }
    const controllerRoutes = (data: Hex) => {
      const found = [];
      let route: SocketRouteCall | undefined = (
        decodeSocketGateway(
          encode('executeController', [{ controllerId: 1, data }]),
          linea,
        ) as SocketGatewayCall
      ).controllers[0].routes[0];
      while (route) {
        found.push(route);
        route = route.plan?.routes[0];
      }
      return found;
    };
    expect(
      controllerRoutes(wrap(wrap(innermost, 6n), 5n)).map(({ id }) => id),
    ).toEqual([387, 387, 0]);
    const tooDeepInController = controllerRoutes(
      wrap(wrap(wrap(innermost, 7n), 6n), 5n),
    );
    expect(tooDeepInController.map(({ id }) => id)).toEqual([387, 387, 387]);
    expect(tooDeepInController[2].nestedTooDeep).toBe(true);
  });

  it("reads a controller ID in its chain's empty ranges as running nothing", () => {
    jest.isolateModules(() => {
      jest.doMock('../src/data/socketGateway.json', () => {
        const actual = jest.requireActual('../src/data/socketGateway.json');
        return {
          ...actual,
          chains: {
            ...actual.chains,
            1: {
              ...actual.chains[1],
              emptyControllers: '5',
            },
          },
        };
      });
      const isolated: typeof import('../src/utils/socketGateway') = require('../src/utils/socketGateway');
      const controller = (id: number) =>
        (
          isolated.decodeSocketGateway(
            encode('executeController', [{ controllerId: id, data: '0x' }]),
            { chainId: 1, contract: GATEWAY },
          ) as SocketGatewayCall
        ).controllers[0];
      expect(controller(5)).toEqual(
        expect.objectContaining({ implementation: null, empty: true }),
      );
      expect(controller(6)).toEqual(
        expect.objectContaining({ implementation: null, empty: false }),
      );
    });
  });

  it('shows gateway arguments that do not decode as written, with the reason', () => {
    const routes = encode('executeRoutes', [[446], [ACROSS]]);
    const route = encode('executeRoute', [446, ACROSS]);
    expect(decode(routes.slice(0, 138) as Hex)).toEqual({
      kind: 'misencoded-call',
      selector: routes.slice(0, 10),
      misencoded: 'layout',
    });
    expect(decode(`${route.slice(0, 10)}01${route.slice(12)}` as Hex)).toEqual({
      kind: 'misencoded-call',
      selector: route.slice(0, 10),
      misencoded: 'value',
    });
  });

  it('shows gateway arguments decodeArgs leaves undecoded without a reason as an unknown call', () => {
    const data = encode('rescueEther', [HOLDER, 1n]);
    const actual = abiLayout.decodeArgs;
    const layout = jest
      .spyOn(abiLayout, 'decodeArgs')
      .mockImplementation((types, encoded) =>
        encoded === `0x${data.slice(10)}`
          ? { values: null, misencoded: false }
          : actual(types, encoded),
      );
    try {
      expect(decode(data)).toEqual({
        kind: 'unknown-call',
        selector: data.slice(0, 10),
      });
    } finally {
      layout.mockRestore();
    }
  });
});
