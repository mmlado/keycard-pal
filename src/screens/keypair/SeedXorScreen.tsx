import { useCallback, useMemo, useState } from 'react';
import {
  Keyboard,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { Button, Text } from 'react-native-paper';

import { APP_NAME } from '@/constants/app';
import type { SeedXorScreenProps } from '@/navigation/types';
import theme from '@/theme';

import { Icons } from '@/assets/icons';
import BottomActionArea from '@/components/BottomActionArea';
import MnemonicWordEntry from '@/components/MnemonicWordEntry';
import PreparingKeyCard from '@/components/PreparingKeyCard';
import PrimaryButton from '@/components/PrimaryButton';
import SeedQrScanner from '@/components/SeedQrScanner';
import VerifyResult from '@/components/VerifyResult';

import { deriveMnemonicKeyPair, useLoadKey } from '@/hooks/keycard/useLoadKey';
import { useVerifyFingerprint } from '@/hooks/keycard/useVerifyFingerprint';
import { deriveMnemonicFingerprint } from '@/hooks/keycard/useVerifyMnemonic';
import { useKeycardScreen } from '@/hooks/useKeycardScreen';

import { formatFingerprint } from '@/utils/keycardName';
import { hasSeedQrLength } from '@/utils/seedQr';
import {
  SEED_XOR_MIN_PARTS,
  SEED_XOR_WORD_COUNTS,
  addSeedXorPart,
  combineSeedXorParts,
} from '@/utils/seedXor';
import { enteredWords } from '@/utils/wordEntry';

function CheckRow({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.checkRow}>
      <Text style={styles.checkLabel}>{label}</Text>
      <Text style={styles.checkValue}>{value}</Text>
    </View>
  );
}

export default function SeedXorScreen({
  navigation,
  route,
}: SeedXorScreenProps) {
  const { mode } = route.params;
  const [step, setStep] = useState<'entry' | 'combined' | 'fingerprint'>(
    'entry',
  );
  const [parts, setParts] = useState<string[][]>([]);
  const [wordCount, setWordCount] = useState(12);
  const [input, setInput] = useState('');
  const words = useMemo(() => enteredWords(input), [input]);
  const [partError, setPartError] = useState<string | null>(null);
  const [passphrase, setPassphrase] = useState('');
  const [fingerprint, setFingerprint] = useState(0);
  const [scanning, setScanning] = useState(false);
  const [preparing, setPreparing] = useState(false);

  const combinedWords = useMemo(
    () => (parts.length < SEED_XOR_MIN_PARTS ? [] : combineSeedXorParts(parts)),
    [parts],
  );

  const loadKey = useLoadKey();
  const verifyFingerprint = useVerifyFingerprint();
  const keycard = mode === 'verify' ? verifyFingerprint : loadKey;
  const verifyResult =
    mode === 'verify' && verifyFingerprint.phase === 'done'
      ? verifyFingerprint.result
      : null;

  const editPart = useCallback((text: string) => {
    setInput(text);
    setPartError(null);
  }, []);

  const stepBack = useCallback(() => {
    // The reset of a review opened above removes this screen too, and is no back step.
    if (!navigation.isFocused()) {
      return false;
    }
    // The fingerprint and the key must come from the parts still entered.
    if (preparing) {
      return true;
    }
    if (scanning) {
      setScanning(false);
      return true;
    }
    if (step === 'fingerprint') {
      setStep('combined');
      return true;
    }
    if (parts.length === 0) {
      return false;
    }
    if (step === 'entry' && parts.length >= SEED_XOR_MIN_PARTS) {
      editPart('');
      setStep('combined');
      return true;
    }
    // Reopens the last part, so a wrong one can be corrected.
    editPart(parts[parts.length - 1].join(' '));
    setParts(parts.slice(0, -1));
    setStep('entry');
    return true;
  }, [editPart, navigation, parts, preparing, scanning, step]);

  const { leave, sheet } = useKeycardScreen({
    keycard,
    navigation,
    title: scanning
      ? 'Scan SeedQR'
      : mode === 'verify'
      ? 'Verify Seed XOR parts'
      : 'Import Seed XOR parts',
    // A verify shows its own result, so nothing follows it on the Dashboard.
    done: mode === 'verify' ? undefined : {},
    hold: verifyResult !== null,
    stayOnCancel: true,
    stepBack,
    canStepBack: scanning || parts.length > 0,
  });

  const handleScanPress = useCallback(() => {
    // The word input keeps focus under the scanner overlay, so the keyboard would cover it.
    Keyboard.dismiss();
    setScanning(true);
  }, []);

  const handleScanned = useCallback(
    (scanned: string[]) => {
      editPart(scanned.join(' '));
      setWordCount(scanned.length);
      setScanning(false);
    },
    [editPart],
  );

  const handleAddPart = useCallback(() => {
    try {
      const next = addSeedXorPart(parts, words);
      setParts(next);
      editPart('');
      if (next.length >= SEED_XOR_MIN_PARTS) {
        Keyboard.dismiss();
        setStep('combined');
      }
    } catch (e: any) {
      setPartError(e.message);
    }
  }, [editPart, parts, words]);

  // The derivation blocks the JS thread, so the loading state is drawn first.
  const prepare = useCallback((derive: () => void) => {
    Keyboard.dismiss();
    setPreparing(true);
    setTimeout(() => {
      try {
        derive();
      } finally {
        setPreparing(false);
      }
    }, 0);
  }, []);

  const handleCombined = useCallback(() => {
    prepare(() => {
      const derived = deriveMnemonicFingerprint(
        combinedWords,
        passphrase || undefined,
      );
      if (mode === 'verify') {
        verifyFingerprint.start(derived);
      } else {
        setFingerprint(derived);
        setStep('fingerprint');
      }
    });
  }, [combinedWords, mode, passphrase, prepare, verifyFingerprint]);

  const handleImport = useCallback(() => {
    prepare(() =>
      loadKey.start(
        deriveMnemonicKeyPair(combinedWords, passphrase || undefined),
      ),
    );
  }, [combinedWords, loadKey, passphrase, prepare]);

  if (verifyResult) {
    return (
      <View style={styles.container}>
        <VerifyResult
          matches={verifyResult === 'match'}
          text={
            verifyResult === 'match'
              ? 'Seed XOR parts match'
              : 'Seed XOR parts do not match'
          }
          onDone={leave}
        />
        {sheet}
      </View>
    );
  }

  const firstPart = parts.length === 0;

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        {step === 'entry' && (
          <>
            <Text style={styles.description}>
              {`Enter part ${
                parts.length + 1
              }. You need every part, in any order, all with the same number of words.`}
            </Text>
            <MnemonicWordEntry
              value={input}
              onChangeText={editPart}
              wordCount={wordCount}
              wordCountOptions={firstPart ? SEED_XOR_WORD_COUNTS : undefined}
              onWordCountChange={setWordCount}
              wordList={wordlist}
              wordListName="BIP39"
              placeholder={`Enter part ${parts.length + 1}`}
              errors={[partError]}
              // The first scan sets the length, so only a fixed one can rule scanning out.
              onScanPress={
                firstPart || hasSeedQrLength(wordCount)
                  ? handleScanPress
                  : undefined
              }
              scanTestID="scan-seedqr-button"
              // Keyboard.dismiss() leaves the input focused, and Android raises the keyboard again.
              editable={!scanning}
            />
          </>
        )}

        {step === 'combined' && (
          <>
            <CheckRow
              label={`Word ${combinedWords.length} of the phrase from ${parts.length} parts`}
              value={combinedWords[combinedWords.length - 1]}
            />
            {/* Above the text: two buttons and the keyboard leave little room on a small iPhone. */}
            <TextInput
              style={styles.passphraseInput}
              value={passphrase}
              onChangeText={setPassphrase}
              placeholder="Passphrase (optional)"
              placeholderTextColor={theme.colors.onSurfacePlaceholder}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={styles.description}>
              {`If you know the last word of your original phrase, compare it with this one. ${APP_NAME} cannot tell whether a part is missing, because any set of parts gives a valid phrase.`}
            </Text>
          </>
        )}

        {step === 'fingerprint' && (
          <>
            <CheckRow
              label="Fingerprint"
              value={formatFingerprint(fingerprint)}
            />
            <Text style={styles.description}>
              If you know the fingerprint of your original wallet, compare it
              with this one. If they differ, a part is missing or wrong, or the
              passphrase is not the one you used.
            </Text>
          </>
        )}
      </ScrollView>

      <BottomActionArea style={styles.buttonContainer}>
        {step === 'entry' && (
          <PrimaryButton
            label="Add part"
            onPress={handleAddPart}
            disabled={words.length !== wordCount}
          />
        )}
        {step === 'combined' && (
          <>
            <Button
              mode="outlined"
              onPress={() => setStep('entry')}
              disabled={preparing}
            >
              Add another part
            </Button>
            <PrimaryButton
              label={mode === 'verify' ? 'Verify' : 'Continue'}
              icon={mode === 'verify' ? Icons.nfcActivate : undefined}
              onPress={handleCombined}
              disabled={preparing}
            />
          </>
        )}
        {step === 'fingerprint' && (
          <PrimaryButton
            label="Import to Keycard"
            icon={Icons.nfcActivate}
            onPress={handleImport}
            disabled={preparing}
          />
        )}
      </BottomActionArea>

      {preparing && (
        <View style={styles.preparing}>
          <PreparingKeyCard
            description={`${APP_NAME} is deriving the key from the combined phrase.`}
          />
        </View>
      )}

      {sheet}

      {scanning && (
        <SeedQrScanner
          onScanned={handleScanned}
          wordCount={firstPart ? undefined : wordCount}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    gap: 20,
    padding: 16,
  },
  description: {
    color: theme.colors.onSurfaceVariant,
    fontSize: 14,
    lineHeight: 22,
  },
  checkRow: {
    backgroundColor: theme.colors.surfaceElevated,
    borderRadius: 8,
    gap: 4,
    padding: 16,
  },
  checkLabel: {
    color: theme.colors.onSurfaceVariant,
    fontSize: 13,
  },
  checkValue: {
    color: theme.colors.onSurface,
    fontFamily: theme.monospace,
    fontSize: 20,
  },
  passphraseInput: {
    backgroundColor: theme.colors.surfaceVariant,
    borderBottomColor: theme.colors.onSurface,
    borderBottomWidth: 3,
    borderTopLeftRadius: 4,
    borderTopRightRadius: 4,
    color: theme.colors.onSurface,
    fontSize: 16,
    height: 52,
    paddingBottom: 4,
    paddingHorizontal: 16,
    paddingTop: 4,
  },
  buttonContainer: {
    gap: 8,
    paddingHorizontal: 16,
  },
  preparing: {
    ...StyleSheet.absoluteFill,
    backgroundColor: theme.colors.background,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
});
