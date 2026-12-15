import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  INSPECT_CARD_PROMPT,
  INSPECT_CARD_TITLE,
  READ_CARD_LABEL,
} from '@/constants/cardInspection';
import type { InspectCardScreenProps } from '@/navigation/types';
import theme from '@/theme';

import { Icons } from '@/assets/icons';
import PrimaryButton from '@/components/PrimaryButton';
import QuietButton from '@/components/QuietButton';

import { useInspectCard } from '@/hooks/keycard/useInspectCard';
import { useReadCardIdentity } from '@/hooks/keycard/useReadCardIdentity';
import { useKeycardScreen } from '@/hooks/useKeycardScreen';

import {
  describeInspection,
  type CardFacts,
  type InspectionAction,
  type InspectionActionId,
} from '@/utils/cardInspection';

export default function InspectCardScreen({
  navigation,
}: InspectCardScreenProps) {
  const insets = useSafeAreaInsets();

  const inspect = useInspectCard();
  const { facts, phase, start } = inspect;

  const readIdentity = useReadCardIdentity(facts?.cardKey ?? null);
  const {
    phase: identityPhase,
    result: identity,
    pinBlocked: identityBlocked,
    start: startIdentity,
    reset: resetIdentity,
  } = readIdentity;

  // State, not the step's phase: Apple's Cancel idles the step before its cancel is counted.
  const [identityRequested, setIdentityRequested] = useState(false);
  const identityTapping = identityRequested && identityPhase !== 'done';

  // The step moves the card's counters; what the read it started on said stays stale until a new read replaces it.
  const [step, setStep] = useState<{
    facts: CardFacts;
    blocked: boolean;
  } | null>(null);
  const pinStepStarted = step !== null && step.facts === facts;

  // Cancel clears the runner's flag, so the outcome is kept here.
  useEffect(() => {
    if (identityBlocked) {
      setStep(current => current && { ...current, blocked: true });
    }
  }, [identityBlocked]);

  const { sheet } = useKeycardScreen({
    keycard: inspect,
    activeKeycard: identityTapping ? readIdentity : inspect,
    navigation,
    title: INSPECT_CARD_TITLE,
    // With a result on screen, a cancelled tap leaves it there.
    stayOnCancel: facts !== null,
  });

  // Once per mount, not on focus: Apple's Cancel puts the read back to 'idle'.
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current) {
      return;
    }
    startedRef.current = true;
    start();
  }, [start]);

  const view = useMemo(() => {
    if (!facts) {
      return null;
    }
    const shown =
      pinStepStarted && step?.blocked
        ? { ...facts, pinAttemptsLeft: 0 }
        : facts;
    return describeInspection(shown, identity, pinStepStarted);
  }, [facts, identity, pinStepStarted, step]);

  const handleAction = useCallback(
    (id: InspectionActionId) => {
      const cardKey = facts?.cardKey ?? undefined;
      switch (id) {
        case 'initialize':
          navigation.navigate('InitCard');
          return;
        case 'key-pair':
          navigation.navigate('KeyPairMenu');
          return;
        case 'check-identity':
          if (facts) {
            setStep({ facts, blocked: false });
          }
          setIdentityRequested(true);
          startIdentity();
          return;
        case 'unblock-pin':
          navigation.navigate('UnblockPin', { cardKey });
          return;
        case 'factory-reset':
          navigation.navigate('FactoryReset', { cardKey, lee: facts?.lee });
          return;
        case 'read-another':
          // The name and fingerprint belong to the card before this one.
          resetIdentity();
          setIdentityRequested(false);
          start();
          return;
      }
    },
    [facts, navigation, startIdentity, resetIdentity, start],
  );

  const renderAction = (action: InspectionAction) =>
    action === view?.primary ? (
      <PrimaryButton
        key={action.id}
        label={action.label}
        icon={action.nfc ? Icons.nfcActivate : undefined}
        onPress={() => handleAction(action.id)}
        testID={`inspect-action-${action.id}`}
      />
    ) : (
      <QuietButton
        key={action.id}
        label={action.label}
        icon={action.nfc ? Icons.nfcActivate : undefined}
        onPress={() => handleAction(action.id)}
        testID={`inspect-action-${action.id}`}
      />
    );

  return (
    <View style={[styles.container, { paddingBottom: insets.bottom + 16 }]}>
      {view ? (
        <>
          <ScrollView contentContainerStyle={styles.content}>
            <Text accessibilityRole="header" style={styles.headline}>
              {view.headline}
            </Text>
            {view.notice && <Text style={styles.notice}>{view.notice}</Text>}
            <View style={styles.rows}>
              {view.rows.map(row => (
                <View
                  key={row.id}
                  style={styles.row}
                  accessible
                  accessibilityLabel={`${row.label}: ${row.value}`}
                  testID={`inspect-row-${row.id}`}
                >
                  <Text style={styles.rowLabel}>{row.label}</Text>
                  <Text
                    style={[
                      styles.rowValue,
                      row.id === 'fingerprint' && styles.monospace,
                      row.warning && styles.warning,
                    ]}
                  >
                    {row.value}
                  </Text>
                </View>
              ))}
            </View>
          </ScrollView>

          <View style={styles.footer}>
            {view.caution && (
              <Text style={[styles.caution, styles.warning]}>
                {view.caution}
              </Text>
            )}
            {view.primary && renderAction(view.primary)}
            {view.quiet.map(renderAction)}
          </View>
        </>
      ) : (
        <>
          <View style={styles.prompt}>
            <Text style={styles.promptText}>{INSPECT_CARD_PROMPT}</Text>
          </View>
          <View style={styles.footer}>
            <PrimaryButton
              label={READ_CARD_LABEL}
              icon={Icons.nfcActivate}
              onPress={start}
              disabled={phase !== 'idle'}
              testID="inspect-read"
            />
          </View>
        </>
      )}

      {sheet}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  content: {
    paddingHorizontal: 24,
    paddingTop: 16,
    paddingBottom: 16,
    gap: 16,
  },
  headline: {
    color: theme.colors.onSurface,
    fontSize: 20,
    fontWeight: '600',
    lineHeight: 28,
  },
  notice: {
    color: theme.colors.onSurfaceMuted,
    fontSize: 15,
    lineHeight: 22,
  },
  rows: {
    gap: 8,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 12,
    paddingHorizontal: 16,
    backgroundColor: theme.colors.surfaceList,
    borderRadius: 12,
  },
  rowLabel: {
    color: theme.colors.onSurfaceMuted,
    fontSize: 15,
  },
  rowValue: {
    flexShrink: 1,
    color: theme.colors.onSurface,
    fontSize: 15,
    fontWeight: '600',
    textAlign: 'right',
  },
  monospace: {
    fontFamily: theme.monospace,
  },
  warning: {
    color: theme.colors.error,
  },
  caution: {
    fontSize: 14,
    lineHeight: 20,
    textAlign: 'center',
  },
  footer: {
    paddingHorizontal: 24,
    gap: 8,
  },
  prompt: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  promptText: {
    color: theme.colors.onSurfaceMuted,
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
});
