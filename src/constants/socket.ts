export const SOCKET_GATEWAY_SECTION = 'Socket Gateway';

// The gateway runs any first four bytes that name none of its functions as a route ID.
export const ROUTE_ID_FUNCTION = 'None, the first four bytes name the route';

export const UNKNOWN_SOCKET_IMPLEMENTATION = 'Unknown';

export const DISABLED_SOCKET_IMPLEMENTATION = 'Disabled';

export const DISABLED_SOCKET_WARNING =
  'Socket disabled this ID, and the whole call fails';

// The controller hands the bridge whatever the swap returned.
export const SWAP_OUTPUT_AMOUNT = 'The amount the swap returns';

// Its ratio loop never advances, so it runs out of gas or reverts.
export const FAILING_FUNCTION_WARNING =
  'The gateway never completes this function, and the whole call fails';

export const UNPAIRED_ROUTES_WARNING =
  'The route IDs and data items do not pair up, and the whole call fails';

export const NO_SOCKET_IMPLEMENTATION = 'None';

// The gateway delegatecalls the ID's address, and an address with no code runs nothing.
export const NO_SOCKET_CONTRACT_WARNING =
  'No contract runs for this ID, so whatever the call sends stays in the gateway';

// Each controller build decodes one or two words from a swap step, and a shorter return reverts.
export const NO_SWAP_OUTPUT_WARNING =
  'The controller cannot read a swap amount from this step, and the whole call fails';

// A bytes return opens with its offset, 32, which the controller reads as the amount.
export const SWAP_OFFSET_WARNING =
  'The bridge is handed 32 base units instead of the swap output, so the call fails or the output stays in the gateway';

export const NO_BRIDGE_AFTER_SWAP_WARNING =
  'This route has no bridgeAfterSwap function, so the bridge step fails or does nothing and the swap output can stay in the gateway';

export const NESTED_ROUTES_WARNING =
  'The routes this runs are nested too deep for the review to check';
