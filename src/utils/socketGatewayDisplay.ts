import { MISENCODED_CALL_WARNING } from '@/constants/abiLayout';
import {
  DISABLED_SOCKET_IMPLEMENTATION,
  DISABLED_SOCKET_WARNING,
  FAILING_FUNCTION_WARNING,
  NESTED_ROUTES_WARNING,
  NO_BRIDGE_AFTER_SWAP_WARNING,
  NO_SOCKET_CONTRACT_WARNING,
  NO_SOCKET_IMPLEMENTATION,
  NO_SWAP_OUTPUT_WARNING,
  ROUTE_ID_FUNCTION,
  SOCKET_GATEWAY_SECTION,
  SWAP_OFFSET_WARNING,
  UNKNOWN_SOCKET_IMPLEMENTATION,
  UNPAIRED_ROUTES_WARNING,
} from '@/constants/socket';

import {
  addressRow,
  amountRow,
  argRow,
  dataText,
  nativeValue,
  textRow,
  tokenRow,
} from '@/utils/displayRows';
import type { DisplayNode, DisplayRow } from '@/utils/eip7730/display';
import type {
  SocketControllerCall,
  SocketFee,
  SocketGatewayCall,
  SocketPlan,
  SocketRouteCall,
} from '@/utils/socketGateway';

const unpairedWarning = (unpaired: boolean): DisplayNode[] =>
  unpaired ? [{ kind: 'warning', text: UNPAIRED_ROUTES_WARNING }] : [];

function targetWarnings(
  target: SocketControllerCall | SocketRouteCall,
): string[] {
  const afterSwap = 'afterSwap' in target && target.afterSwap;
  const swapOutput = 'swapOutput' in target ? target.swapOutput : undefined;
  // The disabled contract reverts on all but empty calldata and, in a call sending no coin, its getter.
  if (
    target.disabled &&
    (afterSwap || (target.data !== '0x' && !target.call))
  ) {
    return [DISABLED_SOCKET_WARNING];
  }
  if (swapOutput === 'none') return [NO_SWAP_OUTPUT_WARNING];
  if (swapOutput === 'offset') return [SWAP_OFFSET_WARNING];
  return target.empty || (target.disabled && !target.call)
    ? [NO_SOCKET_CONTRACT_WARNING]
    : [];
}

function targetRow(target: SocketControllerCall | SocketRouteCall): DisplayRow {
  const name = target.empty
    ? NO_SOCKET_IMPLEMENTATION
    : target.disabled
    ? DISABLED_SOCKET_IMPLEMENTATION
    : target.implementation ?? UNKNOWN_SOCKET_IMPLEMENTATION;
  return {
    ...textRow('Implementation', name),
    warnings: [
      ...targetWarnings(target),
      ...('lacksBridgeAfterSwap' in target && target.lacksBridgeAfterSwap
        ? [NO_BRIDGE_AFTER_SWAP_WARNING]
        : []),
      ...('nestedTooDeep' in target && target.nestedTooDeep
        ? [NESTED_ROUTES_WARNING]
        : []),
    ],
  };
}

const functionRows = ({
  call,
  data,
  misencoded,
}: SocketControllerCall | SocketRouteCall): DisplayRow[] =>
  call
    ? [
        textRow('Function', call.signature),
        ...call.args.map(argRow),
        ...(call.packed ? [textRow('Data', dataText(data))] : []),
      ]
    : [
        {
          ...textRow('Data', dataText(data)),
          warnings: misencoded ? [MISENCODED_CALL_WARNING[misencoded]] : [],
        },
      ];

function feeRows(fee: SocketFee, chainId: number | undefined): DisplayRow[] {
  const recipient = addressRow('Fee recipient', fee.recipient);
  return fee.token === null
    ? [recipient, textRow('Fee', nativeValue(fee.amount, chainId))]
    : [
        recipient,
        tokenRow('Fee token', fee.token, chainId),
        amountRow('Fee', fee.amount, fee.token, chainId),
      ];
}

function routeItem(
  route: SocketRouteCall,
  chainId: number | undefined,
): DisplayNode {
  return {
    kind: 'item',
    title: `Route ${route.id}`,
    nodes: [
      targetRow(route),
      ...functionRows(route),
      ...(route.plan ? planNodes(route.plan, chainId) : []),
    ],
  };
}

function planNodes(
  plan: SocketPlan,
  chainId: number | undefined,
): DisplayNode[] {
  return [
    ...(plan.fee ? feeRows(plan.fee, chainId) : []),
    ...unpairedWarning(plan.unpaired),
    ...plan.routes.map(route => routeItem(route, chainId)),
  ];
}

const controllerItem = (
  controller: SocketControllerCall,
  chainId: number | undefined,
): DisplayNode => ({
  kind: 'item',
  title: `Controller ${controller.id}`,
  nodes: [
    targetRow(controller),
    ...functionRows(controller),
    ...planNodes(controller, chainId),
  ],
});

export const displaySocketGateway = (
  call: SocketGatewayCall,
  chainId: number | undefined,
): DisplayNode[] => [
  { kind: 'section', title: SOCKET_GATEWAY_SECTION },
  {
    ...textRow('Function', call.signature ?? ROUTE_ID_FUNCTION),
    warnings: call.alwaysFails ? [FAILING_FUNCTION_WARNING] : [],
  },
  ...call.args.map(argRow),
  ...unpairedWarning(call.unpaired),
  ...call.controllers.map(controller => controllerItem(controller, chainId)),
  ...call.routes.map(route => routeItem(route, chainId)),
];
