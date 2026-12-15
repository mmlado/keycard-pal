import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icons } from '@/assets/icons';
import { INSPECT_CARD_TITLE } from '@/constants/cardInspection';
import { DashboardAction, KeycardMenuScreenProps } from '@/navigation/types';
import theme from '@/theme';

import EntryList, { EntryListItem } from '@/components/EntryList';

import { usePreferences } from '@/hooks/usePreferences';

import { INSTALL_LOCK_SUPPORTED } from '@/utils/installLockSupport';

export const dashboardEntry: DashboardAction = {
  label: 'Keycard',
  icon: Icons.keycard,
  navigate: nav => nav.navigate('KeycardMenu'),
};

export default function KeycardMenuScreen({
  navigation,
}: KeycardMenuScreenProps) {
  const insets = useSafeAreaInsets();
  const { preferences } = usePreferences();
  const entries: EntryListItem[] = [
    {
      label: INSPECT_CARD_TITLE,
      icon: Icons.cardInspect,
      requiresNfc: true,
      onPress: () => navigation.navigate('InspectCard'),
    },
    {
      label: 'Initialize',
      icon: Icons.cardInit,
      requiresNfc: true,
      onPress: () => navigation.navigate('InitCard'),
    },
    {
      label: 'Key pair',
      icon: Icons.key,
      onPress: () => navigation.navigate('KeyPairMenu'),
    },
    {
      label: 'Derive with BIP85',
      icon: Icons.bip85,
      generationBoundRoute: 'Bip85',
      onPress: () => navigation.navigate('Bip85Menu'),
    },
    {
      label: 'Set card name',
      icon: Icons.cardName,
      onPress: () => navigation.navigate('SetCardName'),
    },
    {
      label: 'Secrets',
      icon: Icons.secrets,
      onPress: () => navigation.navigate('SecretsMenu'),
    },
    {
      label: 'Manage pairing slots',
      icon: Icons.pairingSlots,
      requiresNfc: true,
      generationBoundRoute: 'PairingSlots',
      onPress: () => navigation.navigate('PairingSlots'),
    },
    {
      label: 'Factory reset',
      icon: Icons.factoryReset,
      onPress: () => navigation.navigate('FactoryReset'),
    },
  ];
  if (INSTALL_LOCK_SUPPORTED && preferences.developerCardOptions === 'shown') {
    entries.push({
      label: 'Developer cards',
      icon: Icons.developerCards,
      generationBoundRoute: 'InstallLock',
      onPress: () => navigation.navigate('DeveloperCardsMenu'),
    });
  }

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom }]}>
      <EntryList entries={entries} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
});
