import { decodeAbiParameters, parseAbiParameters, type Hex } from 'viem';

export type AmbireCall = { to: string; value: bigint; data: string };

export type AmbireBatchEntry =
  | 'execute'
  | 'executeBySender'
  | 'executeBySelf'
  | 'executeBySelfSingle'
  | 'deployAndExecute';

export type AmbireDecodedCall =
  | {
      kind: 'ambire-batch';
      entry: AmbireBatchEntry;
      calls: AmbireCall[];
      /** The account's signature over the calls. */
      signature?: string;
      /** The account deployAndExecute deploys first. */
      deploy?: { code: string; salt: bigint };
    }
  | { kind: 'ambire-set-privilege'; address: string; privilege: string };

const AMBIRE_EXECUTE = '0x6171d1c9';
const AMBIRE_EXECUTE_BY_SENDER = '0xabc5345e';
const AMBIRE_EXECUTE_BY_SELF = '0x6769de82';
const AMBIRE_EXECUTE_BY_SELF_SINGLE = '0xe6a6332e';
const AMBIRE_DEPLOY_AND_EXECUTE = '0x1e86da2a';
const AMBIRE_SET_ADDR_PRIVILEGE = '0x0d5828d4';
const AMBIRE_CALLS = parseAbiParameters(
  '(address to, uint256 value, bytes data)[] calls',
);
const AMBIRE_SIGNED_CALLS = parseAbiParameters(
  '(address to, uint256 value, bytes data)[] calls, bytes signature',
);
const AMBIRE_CALL = parseAbiParameters(
  '(address to, uint256 value, bytes data) call',
);
const AMBIRE_DEPLOY = parseAbiParameters(
  'bytes code, uint256 salt, (address to, uint256 value, bytes data)[] calls, bytes signature',
);
const AMBIRE_PRIVILEGE = parseAbiParameters('address addr, bytes32 priv');

const ambireCalls = (
  calls: readonly { to: string; value: bigint; data: string }[],
): AmbireCall[] => calls.map(({ to, value, data }) => ({ to, value, data }));

export function decodeAmbireCall(
  selector: string,
  args: Hex,
): AmbireDecodedCall | null {
  switch (selector) {
    case AMBIRE_EXECUTE: {
      const [calls, signature] = decodeAbiParameters(AMBIRE_SIGNED_CALLS, args);
      return {
        kind: 'ambire-batch',
        entry: 'execute',
        calls: ambireCalls(calls),
        signature,
      };
    }
    case AMBIRE_EXECUTE_BY_SENDER:
    case AMBIRE_EXECUTE_BY_SELF: {
      const [calls] = decodeAbiParameters(AMBIRE_CALLS, args);
      return {
        kind: 'ambire-batch',
        entry:
          selector === AMBIRE_EXECUTE_BY_SENDER
            ? 'executeBySender'
            : 'executeBySelf',
        calls: ambireCalls(calls),
      };
    }
    case AMBIRE_EXECUTE_BY_SELF_SINGLE: {
      const [call] = decodeAbiParameters(AMBIRE_CALL, args);
      return {
        kind: 'ambire-batch',
        entry: 'executeBySelfSingle',
        calls: ambireCalls([call]),
      };
    }
    case AMBIRE_DEPLOY_AND_EXECUTE: {
      const [code, salt, calls, signature] = decodeAbiParameters(
        AMBIRE_DEPLOY,
        args,
      );
      return {
        kind: 'ambire-batch',
        entry: 'deployAndExecute',
        calls: ambireCalls(calls),
        signature,
        deploy: { code, salt },
      };
    }
    case AMBIRE_SET_ADDR_PRIVILEGE: {
      const [address, privilege] = decodeAbiParameters(AMBIRE_PRIVILEGE, args);
      return { kind: 'ambire-set-privilege', address, privilege };
    }
    default:
      return null;
  }
}

// The account hashes the calls of these two entries into a user operation, and none for any other.
export function ambireUserOperationCalls(
  callData: string,
): AmbireCall[] | null {
  const selector = callData.slice(0, 10).toLowerCase();
  if (selector !== AMBIRE_EXECUTE && selector !== AMBIRE_EXECUTE_BY_SENDER) {
    return [];
  }
  try {
    const decoded = decodeAmbireCall(selector, `0x${callData.slice(10)}`);
    return decoded?.kind === 'ambire-batch' ? decoded.calls : null;
  } catch {
    return null;
  }
}
