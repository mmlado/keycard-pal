import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import theme from '@/theme';

import type { IconComponent } from '@/assets/icons';

type Props = {
  label: string;
  onPress: () => void;
  icon?: IconComponent;
  disabled?: boolean;
  testID?: string;
};

// The secondary action under a PrimaryButton: text only, so it never competes with it.
export default function QuietButton({
  label,
  onPress,
  icon: Icon,
  disabled = false,
  testID,
}: Props) {
  const color = disabled
    ? theme.colors.onSurfaceDisabled
    : theme.colors.onSurfaceVariant;

  return (
    <Pressable
      style={styles.button}
      android_ripple={{ color: theme.colors.ripple }}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={8}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
    >
      <View style={styles.content}>
        {Icon && <Icon width={20} height={20} color={color} />}
        <Text variant="labelLarge" style={[styles.text, { color }]}>
          {label}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    overflow: 'hidden',
    paddingVertical: 10,
    paddingHorizontal: 24,
    minHeight: 44,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  text: {
    fontWeight: '600',
  },
});
