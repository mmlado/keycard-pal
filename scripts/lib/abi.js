const { toFunctionSelector, toFunctionSignature } = require('viem');

// The review decodes by name, so an unnamed parameter gets one.
function normalizeArg(arg, index) {
  const normalized = { name: arg.name || `arg${index}`, type: arg.type };
  if (arg.components) normalized.components = arg.components.map(normalizeArg);
  return normalized;
}

/** A function of a verified ABI in the shape of a selectors.json entry. */
function functionEntry(item) {
  const fn = {
    type: 'function',
    name: item.name,
    inputs: item.inputs ?? [],
    outputs: [],
    stateMutability: item.stateMutability ?? 'nonpayable',
  };
  return {
    selector: toFunctionSelector(fn),
    name: item.name,
    signature: toFunctionSignature(fn),
    stateMutability: fn.stateMutability,
    args: fn.inputs.map(normalizeArg),
  };
}

module.exports = { functionEntry };
