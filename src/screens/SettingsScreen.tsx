import React, { useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icons } from '@/assets/icons';
import type { DashboardAction, SettingsScreenProps } from '@/navigation/types';
import theme from '@/theme';

import KeyboardAwareScrollView from '@/components/KeyboardAwareScrollView';
import BundledTokensSettingsSection from '@/components/settings/BundledTokensSettingsSection';
import ClipboardSettingsSection from '@/components/settings/ClipboardSettingsSection';
import CustomTokensSettingsSection from '@/components/settings/CustomTokensSettingsSection';
import DashboardLayoutSettingsSection from '@/components/settings/DashboardLayoutSettingsSection';
import DeveloperCardsSettingsSection from '@/components/settings/DeveloperCardsSettingsSection';
import Eip7730SettingsSection from '@/components/settings/eip7730/Eip7730SettingsSection.online';
import EnsSettingsSection from '@/components/settings/ens/EnsSettingsSection.online';
import KeycardSettingsSection from '@/components/settings/KeycardSettingsSection';
import KeycardsInUseSettingsSection from '@/components/settings/KeycardsInUseSettingsSection';
import PinPadSettingsSection from '@/components/settings/PinPadSettingsSection';
import TenderlySettingsSection from '@/components/settings/tenderly/TenderlySettingsSection.online';
import TokenImagesSettingsSection from '@/components/settings/TokenImagesSettingsSection.online';
import WalletConnectSettingsSection from '@/components/settings/WalletConnectSettingsSection.online';

import { useIdentifyCard } from '@/hooks/keycard/useIdentifyCard';
import { useKeycardScreen } from '@/hooks/useKeycardScreen';
import { usePreferences } from '@/hooks/usePreferences';

import { resetLastTappedGeneration } from '@/utils/lastTappedGeneration';

export const dashboardEntry: DashboardAction = {
  label: 'Settings',
  icon: Icons.settings,
  navigate: nav => nav.navigate('Settings'),
};

export default function SettingsScreen({ navigation }: SettingsScreenProps) {
  const insets = useSafeAreaInsets();
  const { setPreference } = usePreferences();

  // "Set from my Keycard": a SELECT-only tap.
  const identify = useIdentifyCard();
  const { phase: identifyPhase, generation, start: startIdentify } = identify;

  // Keyed on the tap finishing: a second card of the same generation narrows the selection again.
  useEffect(() => {
    if (identifyPhase === 'done' && generation !== null) {
      setPreference('generationsInUse', [generation]);
      // The reminder must follow a tap outside the selection, never this one.
      resetLastTappedGeneration();
    }
  }, [identifyPhase, generation, setPreference]);

  // No `done` navigation here: the user stays in Settings.
  const { sheet } = useKeycardScreen({
    keycard: identify,
    navigation,
    title: 'Settings',
    stayOnCancel: true,
    // The Keycard link is already this screen's first row.
    hideNoCardExit: true,
  });

  return (
    <View style={styles.root}>
      <KeyboardAwareScrollView
        style={styles.container}
        contentContainerStyle={[
          styles.content,
          { paddingBottom: insets.bottom + 16 },
        ]}
      >
        <View style={styles.section}>
          <KeycardSettingsSection />
          <DashboardLayoutSettingsSection />
          <KeycardsInUseSettingsSection
            onSetFromCard={startIdentify}
            readingCard={identifyPhase === 'nfc'}
          />
          <PinPadSettingsSection />
          <ClipboardSettingsSection
            onOpen={() => navigation.navigate('ClipboardSettings')}
          />
          <TokenImagesSettingsSection />
          <EnsSettingsSection />
          <WalletConnectSettingsSection />
          <TenderlySettingsSection />
          <Eip7730SettingsSection />
          <BundledTokensSettingsSection
            onOpen={() => navigation.navigate('BundledTokens')}
          />
          <CustomTokensSettingsSection
            onOpen={() => navigation.navigate('CustomTokens')}
          />
          <DeveloperCardsSettingsSection />
        </View>
      </KeyboardAwareScrollView>

      {sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 24,
  },
  section: {
    gap: 16,
  },
});
