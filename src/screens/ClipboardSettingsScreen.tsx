import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Icons } from '@/assets/icons';
import {
  ALLOW_COPY_HINT,
  ALLOW_COPY_LABEL,
  APP_CLEARS_HINT,
  CLEAR_AFTER_CHOICES,
  CLEAR_AFTER_HEADING,
  IOS_CLEARS_HINT,
  UNIVERSAL_CLIPBOARD_HINT,
  UNIVERSAL_CLIPBOARD_LABEL,
} from '@/constants/clipboard';
import theme from '@/theme';

import SettingsToggleRow from '@/components/settings/SettingsToggleRow';

import { usePreferences } from '@/hooks/usePreferences';

export default function ClipboardSettingsScreen() {
  const insets = useSafeAreaInsets();
  const { preferences, setPreference } = usePreferences();

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingBottom: insets.bottom + 16 },
      ]}
    >
      <View style={styles.section}>
        <SettingsToggleRow
          label={ALLOW_COPY_LABEL}
          value={preferences.secretCopyEnabled}
          onValueChange={value => setPreference('secretCopyEnabled', value)}
        />
        <Text style={styles.hint}>{ALLOW_COPY_HINT}</Text>
      </View>

      {preferences.secretCopyEnabled && (
        <View style={styles.section}>
          <Text variant="bodyMedium" style={styles.heading}>
            {CLEAR_AFTER_HEADING}
          </Text>
          <View accessibilityRole="radiogroup">
            {CLEAR_AFTER_CHOICES.map(({ value, label }) => {
              const checked = preferences.secretClearAfter === value;
              const Radio = checked ? Icons.radioOn : Icons.radioOff;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="radio"
                  accessibilityLabel={label}
                  accessibilityState={{ checked }}
                  style={styles.choice}
                  onPress={() => setPreference('secretClearAfter', value)}
                  testID={`clear-after-${value}`}
                >
                  <Radio width={24} height={24} />
                  <Text variant="bodyMedium" style={styles.choiceLabel}>
                    {label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text style={styles.hint}>
            {Platform.OS === 'ios' ? IOS_CLEARS_HINT : APP_CLEARS_HINT}
          </Text>
        </View>
      )}

      {preferences.secretCopyEnabled && Platform.OS === 'ios' && (
        <View style={styles.section}>
          <SettingsToggleRow
            label={UNIVERSAL_CLIPBOARD_LABEL}
            value={preferences.universalClipboardEnabled}
            onValueChange={value =>
              setPreference('universalClipboardEnabled', value)
            }
          />
          <Text style={styles.hint}>{UNIVERSAL_CLIPBOARD_HINT}</Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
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
    gap: 8,
  },
  heading: {
    color: theme.colors.onSurfaceMuted,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 48,
  },
  choiceLabel: {
    flex: 1,
    color: theme.colors.onSurface,
  },
  hint: {
    color: theme.colors.onSurfaceMuted,
    fontSize: 12,
  },
});
