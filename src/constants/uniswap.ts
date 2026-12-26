// SwapProxy calls the router, so MSG_SENDER resolves to the proxy, which keeps what it is sent.
export const SWAP_PROXY_MSG_SENDER_WARNING =
  'Here MSG_SENDER is SwapProxy, not the account that called it';

// A V3 swap asks for the router's balance whoever pays it, and a pool short of liquidity takes less.
export const CALLER_PAYS_ROUTER_BALANCE_WARNING =
  "The caller pays up to the router's balance, and the router's own tokens stay with it";

// The contract called takes the token through the caller's allowance.
export const UNKNOWN_SWAP_PROXY_WARNING =
  'Not a known Uniswap SwapProxy contract';

// SwapProxy sends the amount to the router it is given before it calls it.
export const UNKNOWN_ROUTER_WARNING =
  'Not a known Universal Router. SwapProxy sends the amount to it, and the commands below run only if it is one. Only commands every version shares are named';

export const UNLISTED_ROUTER_WARNING =
  'Not a known Universal Router, so only commands every version shares are named';

export const UNPUBLISHED_ROUTER_WARNING =
  'Uniswap lists this Universal Router, but no source is published for its build, so only commands every version shares are named';

export const REJECTED_COMMAND_WARNING =
  'This router rejects the command, and the whole call fails';

export const IDLE_COMMAND_WARNING = 'This router does nothing for the command';

export const UNKNOWN_COMMAND_WARNING =
  'Universal Router versions run different commands for this byte';

export const REJECTED_ACTION_WARNING =
  'This router rejects the action, and the whole call fails';

// The router's own decoder refuses some V4 swap inputs decodeArgs reads, such as one with a gap.
export const REJECTED_INPUT_WARNING =
  'The router rejects this input, and the whole call fails';

export const REJECTED_AMOUNT_WARNING =
  'The router rejects this amount, and the whole call fails';

export const REJECTED_PORTION_WARNING =
  'The router rejects this portion, and the whole call fails';

// Only the router's adapter factory knows, and the review cannot ask it.
export const ADAPTER_SWEEP_CAPTION =
  'If this is a permissions adapter, this router sends the token it wraps';

export const ADAPTER_PAY_CAPTION =
  'If this is a permissions adapter, the payment is in the token it wraps';

export const ADAPTER_TAKE_CAPTION =
  'If this is a permissions adapter, the recipient gets the token it wraps';

// Version 1.0 sends a Permit2 transfer to these addresses as written.
export const MSG_SENDER_FROM_1_2_CAPTION =
  'From version 1.2 on, a Universal Router reads this as MSG_SENDER, the account that calls it';

export const ADDRESS_THIS_FROM_1_2_CAPTION =
  'From version 1.2 on, a Universal Router reads this as ADDRESS_THIS, the router itself';

export const RESOLVED_AMOUNT = 'Set by an earlier Resolve command';

// The resolver is any contract the commands name, and it answers only when the call runs.
export const RESOLVED_AMOUNT_WARNING =
  'The resolver contract decides this amount when the call runs';
