import { CryptoMultiAccounts } from '@keystonehq/bc-ur-registry';
import { URDecoder } from '@ngraveio/bc-ur';
import * as secp from '@noble/secp256k1';
import { HDKey } from '@scure/bip32';

import { buildEthereumLeafAccountsUR } from '../src/utils/cryptoMultiAccounts';
import { pubKeyToEthAddress } from '../src/utils/ethereumAddress';
import { getExportTarget } from '../src/utils/exportTargets';

// BIP39 seed of "abandon ... about" with no passphrase.
const SEED = Buffer.from(
  '5eb00bbddcf069084889a8ab9155568165f5c453ccb85e70811aaed6f6da5fc19a5ac40b389cd370d086206dec8aa6c43daea6690f20ad3d8d48b2d2ce9e38e4',
  'hex',
);
const ACCOUNT_PATH = "m/44'/60'/0'";
const master = HDKey.fromMasterSeed(SEED);
const account = master.derive(ACCOUNT_PATH);

function exportResponse(key: HDKey): Uint8Array {
  const publicKey = secp.Point.fromBytes(key.publicKey!).toBytes(false);
  return Uint8Array.from([
    0xa1,
    publicKey.length + key.chainCode!.length + 4,
    0x80,
    publicKey.length,
    ...publicKey,
    0x82,
    key.chainCode!.length,
    ...key.chainCode!,
  ]);
}

function decode(ur: string): CryptoMultiAccounts {
  const decoder = new URDecoder();
  decoder.receivePart(ur);
  return CryptoMultiAccounts.fromCBOR(decoder.resultUR().cbor);
}

// Models Backpack's import, which skips a key that carries a chain code.
function backpackAccounts(accounts: CryptoMultiAccounts) {
  return accounts
    .getKeys()
    .filter(key => key.getOrigin().getComponents()[1].getIndex() === 60)
    .filter(key => !key.getChainCode() || !key.getParentFingerprint())
    .map(key => ({
      path: `m/${key.getOrigin().getPath()}`,
      address: pubKeyToEthAddress(key.getKey()),
    }));
}

describe('buildEthereumLeafAccountsUR', () => {
  const ur = buildEthereumLeafAccountsUR(
    master.fingerprint,
    exportResponse(account),
    ACCOUNT_PATH,
    10,
    'account.standard',
  );
  const accounts = decode(ur);

  it('is a crypto-multi-accounts under the master fingerprint', () => {
    expect(ur.startsWith('ur:crypto-multi-accounts/')).toBe(true);
    expect(accounts.getMasterFingerprint().readUInt32BE(0)).toBe(
      master.fingerprint,
    );
  });

  it('gives Backpack the ten addresses of the account, each at its own path', () => {
    const imported = backpackAccounts(accounts);

    expect(imported).toHaveLength(10);
    expect(imported[0]).toEqual({
      path: "m/44'/60'/0'/0/0",
      address: '0x9858EfFD232B4033E47d90003D41EC34EcaEda94',
    });
    imported.forEach(({ path, address }, index) => {
      expect(path).toBe(`${ACCOUNT_PATH}/0/${index}`);
      expect(address).toBe(pubKeyToEthAddress(master.derive(path).publicKey!));
    });
  });

  it('carries no chain code, the parent fingerprint and the source on every key', () => {
    const parent = account.deriveChild(0).fingerprint;
    for (const key of accounts.getKeys()) {
      expect(key.getChainCode()).toBeUndefined();
      expect(key.getParentFingerprint().readUInt32BE(0)).toBe(parent);
      expect(key.getOrigin().getSourceFingerprint().readUInt32BE(0)).toBe(
        master.fingerprint,
      );
      expect(key.getOrigin().getDepth()).toBe(5);
      expect(key.getNote()).toBe('account.standard');
    }
  });
});

describe('Backpack export target', () => {
  it('builds the address keys from the one account key it exports', () => {
    const target = getExportTarget('backpack');
    expect(target.keys).toEqual([
      { derivationPath: ACCOUNT_PATH, parentPath: 'm' },
    ]);

    const ur = target.buildUr({
      masterFingerprint: master.fingerprint,
      keys: [
        {
          entry: target.keys[0],
          exportRespData: exportResponse(account),
          parentFingerprint: master.fingerprint,
        },
      ],
    });

    expect(backpackAccounts(decode(ur)).map(a => a.path)).toEqual(
      Array.from({ length: 10 }, (_, i) => `${ACCOUNT_PATH}/0/${i}`),
    );
  });
});
