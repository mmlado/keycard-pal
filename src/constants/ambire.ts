// Only v2 and EIP-7702 accounts verify these messages, and both leave out a call to the zero address.
export const AMBIRE_SKIPPED_CALL_WARNING =
  'The account skips a call to the zero address';

// Calldata does not say which account version runs it.
export const AMBIRE_ZERO_ADDRESS_CALL_WARNING =
  'Ambire v2 and EIP-7702 accounts skip a call to the zero address; v1 accounts make it, and any value it sends is lost';

export const AMBIRE_PRIVILEGE_WARNING =
  'Gives this address control of the account';

// A v2 account delegate calls the address this slot holds for every call it does not handle.
export const AMBIRE_FALLBACK_HANDLER_WARNING =
  "On an Ambire v2 account, anyone can run this contract's code as the account, with access to all its funds and settings";

// The account signs calls, user operations and messages as this same hash.
export const AMBIRE_HASH_ONLY_WARNING =
  'This signs only a hash. The calls or the message it approves are not shown.';

export const AMBIRE_CALLS_MISMATCH_WARNING =
  'The calls this message lists differ from its call data, so the account will refuse this signature';
