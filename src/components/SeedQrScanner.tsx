import { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';

import theme from '@/theme';

import { type ReadCodeEvent } from '@/components/Camera';
import CameraView from '@/components/CameraView';

import {
  decodeCompactSeedQr,
  decodeSeedQr,
  isCompactSeedQrBytes,
  isSeedQrPayload,
  type SeedQrDecodeResult,
} from '@/utils/seedQr';

const SCAN_ERROR_LINGER_MS = 2000;

type Props = {
  onScanned: (words: string[]) => void;
  /** Refuses a phrase of any other length. */
  wordCount?: number;
};

/** A camera over the whole screen that reads a SeedQR of either format. */
export default function SeedQrScanner({ onScanned, wordCount }: Props) {
  const [error, setError] = useState<string | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearErrorTimer = useCallback(() => {
    if (errorTimer.current) {
      clearTimeout(errorTimer.current);
      errorTimer.current = null;
    }
  }, []);

  useEffect(() => clearErrorTimer, [clearErrorTimer]);

  // The scanner re-reports a rejection every frame, so the notice expires on a timer.
  const reject = useCallback(
    (message: string) => {
      setError(message);
      clearErrorTimer();
      errorTimer.current = setTimeout(
        () => setError(null),
        SCAN_ERROR_LINGER_MS,
      );
    },
    [clearErrorTimer],
  );

  const handleCodeScanned = useCallback(
    (event: ReadCodeEvent) => {
      const { codeStringValue, codeBytesBase64 } = event.nativeEvent;
      const bytes = codeBytesBase64
        ? new Uint8Array(Buffer.from(codeBytesBase64, 'base64'))
        : null;
      if (!codeStringValue && !bytes) return;

      let decoded: SeedQrDecodeResult;
      if (bytes && isCompactSeedQrBytes(bytes)) {
        decoded = decodeCompactSeedQr(bytes);
      } else if (codeStringValue && isSeedQrPayload(codeStringValue)) {
        decoded = decodeSeedQr(codeStringValue);
      } else {
        reject('Not a valid SeedQR. Scan a 12 or 24 word SeedQR.');
        return;
      }

      if (decoded.kind === 'error') {
        reject(decoded.message);
        return;
      }
      if (wordCount !== undefined && decoded.words.length !== wordCount) {
        reject(
          `This SeedQR has ${decoded.words.length} words. Scan one with ${wordCount}.`,
        );
        return;
      }

      onScanned(decoded.words);
    },
    [onScanned, reject, wordCount],
  );

  return (
    <CameraView style={StyleSheet.absoluteFill} onReadCode={handleCodeScanned}>
      {error && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}
    </CameraView>
  );
}

const styles = StyleSheet.create({
  errorContainer: {
    alignItems: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    bottom: 100,
    left: 24,
    padding: 16,
    position: 'absolute',
    right: 24,
    borderRadius: 8,
  },
  errorText: {
    color: theme.colors.error,
    fontSize: 14,
    textAlign: 'center',
  },
});
