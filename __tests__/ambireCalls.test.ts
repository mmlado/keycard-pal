import { encodeFunctionData, parseAbi } from 'viem';

import { ambireUserOperationCalls } from '../src/utils/ambire/calls';

const AMBIRE_ACCOUNT_ABI = parseAbi([
  'function execute((address to, uint256 value, bytes data)[] calls, bytes signature)',
  'function executeBySender((address to, uint256 value, bytes data)[] calls)',
  'function executeBySelf((address to, uint256 value, bytes data)[] calls)',
]);
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as const;

describe('ambireUserOperationCalls', () => {
  const calls = [{ to: USDC, value: 0n, data: '0x1234' as const }];

  it('reads the calls of executeBySender and execute', () => {
    expect(
      ambireUserOperationCalls(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'executeBySender',
          args: [calls],
        }),
      ),
    ).toEqual(calls);
    expect(
      ambireUserOperationCalls(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'execute',
          args: [calls, '0x01'],
        }),
      ),
    ).toEqual(calls);
  });

  it('reads no calls from any other call', () => {
    expect(
      ambireUserOperationCalls(
        encodeFunctionData({
          abi: AMBIRE_ACCOUNT_ABI,
          functionName: 'executeBySelf',
          args: [calls],
        }),
      ),
    ).toEqual([]);
    expect(ambireUserOperationCalls('0x')).toEqual([]);
  });

  it('gives null for an executeBySender that does not decode', () => {
    expect(ambireUserOperationCalls('0xABC5345Edeadbeef')).toBeNull();
  });
});
