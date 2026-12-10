import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { URDecoder } from '@ngraveio/bc-ur';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';

import type { QRScannerScreenProps } from '@/navigation/types';
import theme from '@/theme';

import { type ReadCodeEvent } from '@/components/Camera';
import CameraView from '@/components/CameraView';

import { handleUR, INVALID_UR_MESSAGE } from '@/utils/ur';
import {
  detectWcUri,
  refreshWcDetection,
} from '@/utils/walletConnect/qrDetector.online';

export default function QRScannerScreen({ navigation }: QRScannerScreenProps) {
  const isFocused = useIsFocused();
  const insets = useSafeAreaInsets();

  useLayoutEffect(() => {
    navigation.setOptions({ title: 'Scan' });
  }, [navigation]);
  const [progress, setProgress] = useState(0);
  const decoderRef = useRef<URDecoder | null>(null);
  const scannedRef = useRef(false);

  useFocusEffect(
    useCallback(() => {
      scannedRef.current = false;
      setProgress(0);
      decoderRef.current = null;
      refreshWcDetection();
    }, []),
  );

  const onCodeScanned = useCallback(
    (event: ReadCodeEvent) => {
      if (scannedRef.current) {
        return;
      }

      const value = event.nativeEvent.codeStringValue;
      if (!value) {
        return;
      }

      if (detectWcUri(value, navigation)) {
        scannedRef.current = true;
        return;
      }

      const upperValue = value.toUpperCase();

      if (!upperValue.startsWith('UR:')) {
        return;
      }

      if (!decoderRef.current) {
        decoderRef.current = new URDecoder();
      }

      const decoder = decoderRef.current;
      if (!takesPart(decoder, value)) {
        // The decoder stays bound to the first code it took, so start over.
        decoderRef.current = null;
        setProgress(0);
        return;
      }

      if (decoder.isError()) {
        scannedRef.current = true;
        decoderRef.current = null;
        navigation.navigate('TransactionDetail', {
          result: { kind: 'error', message: INVALID_UR_MESSAGE },
        });
        return;
      }

      setProgress(decoder.estimatedPercentComplete());

      if (decoder.isComplete()) {
        scannedRef.current = true;
        decoderRef.current = null;
        const ur = decoder.resultUR();
        navigation.navigate('TransactionDetail', {
          result: handleUR(ur.type, ur.cbor),
        });
      }
    },
    [navigation],
  );

  return (
    <CameraView onReadCode={isFocused ? onCodeScanned : () => {}}>
      {progress > 0 && (
        <View
          testID="scan-progress"
          style={[styles.progressTrack, { bottom: insets.bottom + 27 }]}
        >
          <View
            style={[styles.progressFill, { width: `${progress * 100}%` }]}
          />
        </View>
      )}
    </CameraView>
  );
}

function takesPart(decoder: URDecoder, part: string): boolean {
  try {
    return decoder.receivePart(part);
  } catch {
    return false;
  }
}

const styles = StyleSheet.create({
  progressTrack: {
    position: 'absolute',
    left: 20,
    width: 335,
    height: 16,
    borderRadius: 24,
    backgroundColor: theme.colors.progressTrack,
    overflow: 'hidden',
  },
  progressFill: {
    height: '100%',
    borderRadius: 24,
    backgroundColor: theme.colors.success,
  },
});
