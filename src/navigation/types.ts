import { NavigationProp } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';

import type { WCContext } from '@/constants/walletConnect';
import type { ScanResult } from '@/types';

import type { EntryListItem } from '@/components/EntryList';

import type { Bip85Format } from '@/utils/bip85';
import type { ExportTargetId } from '@/utils/exportTargets';

export type KeycardParams =
  | {
      operation: 'sign';
      signMode: 'eth';
      signData: string; // hex-encoded bytes to sign
      derivationPath: string;
      chainId?: number;
      requestId?: string;
      dataType?: number;
      wcContext?: WCContext;
    }
  | {
      operation: 'sign';
      signMode: 'btc';
      psbtHex: string;
    }
  | {
      operation: 'sign';
      signMode: 'btc-message';
      requestId: string;
      signDataHex: string;
      derivationPath: string;
      address?: string;
      origin?: string;
    }
  | {
      operation: 'export_key';
      target: ExportTargetId;
    };

export type SecretType = 'pin' | 'puk' | 'pairing';

export type RootStackParamList = {
  Welcome: undefined;
  Dashboard: { toast?: string } | undefined;
  WalletConnectPairing: { uri: string };
  KeycardMenu: undefined;
  InspectCard: undefined;
  SetCardName: undefined;
  InitCard: undefined;
  SecretsMenu: undefined;
  ChangeSecret: { secretType: SecretType };
  // Launched from a card inspection, it takes only the card that was inspected.
  UnblockPin: { cardKey?: string } | undefined;
  QRScanner: undefined;
  TransactionDetail: { result: ScanResult; wcContext?: WCContext };
  Keycard: KeycardParams;
  ExportKey: undefined;
  KeyPairMenu: undefined;
  KeySize: undefined;
  GenerateKey: { size: 12 | 24; passphrase?: boolean };
  ConfirmKey: { words: string[]; passphrase?: string };
  Mnemonic: { mode?: 'import' | 'verify' } | undefined;
  Slip39: { mode: 'generate' | 'import' | 'verify' };
  SeedXor: { mode: 'import' | 'verify' };
  Bip85Menu: undefined;
  Bip85: { format: Bip85Format };
  // `lee`: no recovery phrase can restore the key, so the screen cannot ask for a backup.
  FactoryReset: { cardKey?: string; lee?: boolean } | undefined;
  DeveloperCardsMenu: undefined;
  LockInstalls: undefined;
  UnlockInstalls: undefined;
  PairingSlots: undefined;
  AddressMenu: undefined;
  AddressList: { coin: 'btc' | 'eth' };
  AddressDetail: { address: string; derivationPath?: string; title?: string };
  QRResult: { title: string; description?: string } & (
    | { urString: string }
    | { seedWords: string[] }
  );
  About: undefined;
  HowItWorks: undefined;
  LicenseDetail: {
    packageName: string;
    licenseType: string;
  };
  UrlQR: {
    url: string;
    title?: string;
  };
  Settings: undefined;
  ClipboardSettings: undefined;
  BundledTokens: undefined;
  CustomTokens: undefined;
  // Add takes what the review already knows; edit names a saved token.
  CustomToken:
    | { mode: 'add'; chainId?: number; address?: string }
    | { mode: 'edit'; chainId: number; address: string };
};

export type WelcomeScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Welcome'
>;

export type DashboardScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Dashboard'
>;

export type InitCardScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'InitCard'
>;

export type KeycardMenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'KeycardMenu'
>;

export type InspectCardScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'InspectCard'
>;

export type SetCardNameScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'SetCardName'
>;

export type QRScannerScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'QRScanner'
>;

export type TransactionDetailScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'TransactionDetail'
>;

export type KeycardScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Keycard'
>;

export type QRResultScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'QRResult'
>;

export type ExportKeyScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'ExportKey'
>;

export type MnemonicScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Mnemonic'
>;

export type Slip39ScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Slip39'
>;

export type SeedXorScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'SeedXor'
>;

export type FactoryResetSreenProps = NativeStackScreenProps<
  RootStackParamList,
  'FactoryReset'
>;

export type PairingSlotsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'PairingSlots'
>;

export type KeyPairMenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'KeyPairMenu'
>;

export type KeySizeScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'KeySize'
>;

export type ConfirmKeySreenProps = NativeStackScreenProps<
  RootStackParamList,
  'ConfirmKey'
>;

export type GenerateKeyScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'GenerateKey'
>;

export type AddressMenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'AddressMenu'
>;

export type AddressListScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'AddressList'
>;

export type AddressDetailScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'AddressDetail'
>;

export type DeveloperCardsMenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'DeveloperCardsMenu'
>;

export type LockInstallsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'LockInstalls'
>;

export type UnlockInstallsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'UnlockInstalls'
>;

export type Bip85MenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Bip85Menu'
>;

export type Bip85ScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Bip85'
>;

export type SecretsMenuScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'SecretsMenu'
>;

export type ChangeSecretScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'ChangeSecret'
>;

export type UnblockPinScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'UnblockPin'
>;

export type AboutScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'About'
>;

export type LicenseDetailScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'LicenseDetail'
>;

export type UrlQRScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'UrlQR'
>;

export type BundledTokensScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'BundledTokens'
>;

export type CustomTokensScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'CustomTokens'
>;

export type CustomTokenScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'CustomToken'
>;

export type SettingsScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'Settings'
>;

export type WalletConnectPairingScreenProps = NativeStackScreenProps<
  RootStackParamList,
  'WalletConnectPairing'
>;

export type DashboardAction = Omit<EntryListItem, 'onPress'> & {
  navigate: (navigation: NavigationProp<RootStackParamList>) => void;
};
