import React, { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

import theme from '@/theme';

import BlurredSecret from '@/components/BlurredSecret';
import BottomActionArea from '@/components/BottomActionArea';
import CopySecretButton from '@/components/CopySecretButton';
import PrimaryButton from '@/components/PrimaryButton';
import QrCodeImage from '@/components/QrCodeImage';

import { bip85Format, bip85Path, type Bip85Format } from '@/utils/bip85';
import { hasSeedQr } from '@/utils/seedQr';

type Props = {
  format: Bip85Format;
  index: number;
  entropy: Uint8Array;
  onDone: () => void;
  onShowSeedQr: (words: string[]) => void;
};

export const BIP85_RESULT_EXPLAINER =
  'Derived from the key on this Keycard, including any passphrase it was ' +
  'loaded with. Anyone who sees it can use it.';

export const BIP85_INVALID_KEY =
  'This index gives an invalid key. Use the next index.';

const QR_MARGIN_TOP = 24;
const CONTENT_PADDING_BOTTOM = 16;
/** A smaller code is hard to scan, so the result scrolls instead. */
const QR_MIN_SIZE = 240;

export default function Bip85Review({
  format,
  index,
  entropy,
  onDone,
  onShowSeedQr,
}: Props) {
  const { title, layout, copyable, encode } = bip85Format(format);
  const [revealed, setRevealed] = useState(false);
  const [visibleHeight, setVisibleHeight] = useState(Infinity);
  const [path, setPath] = useState({ width: QR_MIN_SIZE, bottom: 0 });
  const secret = useMemo(() => encode(entropy), [encode, entropy]);

  const handleButton = useCallback(() => {
    if (!revealed && secret !== null) {
      setRevealed(true);
      return;
    }
    onDone();
  }, [revealed, secret, onDone]);

  const words = layout === 'words' && secret ? secret.split(' ') : [];
  const half = words.length / 2;

  // A code taller than the visible part could not be scanned.
  const qrRoom = Math.max(
    0,
    visibleHeight - QR_MARGIN_TOP - CONTENT_PADDING_BOTTOM,
  );
  const qrSize = Math.min(
    path.width,
    qrRoom,
    Math.max(qrRoom - path.bottom, QR_MIN_SIZE),
  );

  return (
    <View style={styles.container}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        onLayout={({ nativeEvent }) =>
          setVisibleHeight(nativeEvent.layout.height)
        }
        testID="bip85-result"
      >
        <Text style={styles.description}>
          {secret === null ? BIP85_INVALID_KEY : BIP85_RESULT_EXPLAINER}
        </Text>
        {secret !== null && (
          <BlurredSecret
            revealed={revealed}
            hiddenLabel={`${title} hidden. Reveal shows it.`}
            style={
              layout === 'words' ? styles.wordGridWrapper : styles.textWrapper
            }
          >
            {layout === 'words' ? (
              <View style={styles.wordGrid}>
                <View style={styles.column}>
                  {words.slice(0, half).map((word, i) => (
                    <View key={i} style={styles.wordCell}>
                      <Text style={styles.wordIndex} numberOfLines={1}>
                        {i + 1}.
                      </Text>
                      <Text style={styles.wordText}>{word}</Text>
                    </View>
                  ))}
                </View>
                <View style={styles.column}>
                  {words.slice(half).map((word, i) => (
                    <View key={i} style={styles.wordCell}>
                      <Text style={styles.wordIndex} numberOfLines={1}>
                        {half + i + 1}.
                      </Text>
                      <Text style={styles.wordText}>{word}</Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : (
              <Text style={styles.secretText} testID="bip85-secret">
                {secret}
              </Text>
            )}
          </BlurredSecret>
        )}
        <Text
          style={styles.path}
          onLayout={({ nativeEvent: { layout: box } }) =>
            setPath({ width: box.width, bottom: box.y + box.height })
          }
        >
          {bip85Path(format, index)}
        </Text>
        {revealed && layout === 'text' && secret !== null && (
          <View style={styles.qrCode}>
            <QrCodeImage
              value={secret}
              size={qrSize}
              testID="bip85-qr-code"
              accessible
              accessibilityRole="image"
              accessibilityLabel="QR code"
            />
          </View>
        )}
      </ScrollView>

      <BottomActionArea style={styles.buttonArea}>
        {copyable && secret !== null && <CopySecretButton secret={secret} />}
        {revealed && hasSeedQr(words) && (
          <Button mode="outlined" onPress={() => onShowSeedQr(words)}>
            Show SeedQR
          </Button>
        )}
        <PrimaryButton
          testID="primary-button"
          label={revealed || secret === null ? 'Done' : 'Reveal'}
          onPress={handleButton}
        />
      </BottomActionArea>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: CONTENT_PADDING_BOTTOM,
  },
  description: {
    color: theme.colors.onSurfaceVariant,
    fontSize: 14,
    lineHeight: 22,
  },
  wordGridWrapper: {
    marginVertical: 24,
  },
  wordGrid: {
    flexDirection: 'row',
  },
  column: {
    flex: 1,
  },
  wordCell: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 4,
    gap: 6,
  },
  wordIndex: {
    color: theme.colors.onSurfaceDisabled,
    fontSize: 13,
    minWidth: 22,
    flexShrink: 0,
    textAlign: 'right',
  },
  wordText: {
    color: theme.colors.onSurface,
    fontSize: 15,
    fontWeight: '500',
    flex: 1,
  },
  textWrapper: {
    marginVertical: 24,
    padding: 16,
    borderRadius: 12,
    backgroundColor: theme.colors.surface,
    overflow: 'hidden',
  },
  secretText: {
    color: theme.colors.onSurface,
    fontFamily: theme.monospace,
    fontSize: 16,
    lineHeight: 24,
  },
  path: {
    color: theme.colors.onSurfaceVariant,
    fontFamily: theme.monospace,
    fontSize: 12,
  },
  qrCode: {
    marginTop: QR_MARGIN_TOP,
    alignItems: 'center',
  },
  buttonArea: {
    paddingHorizontal: 24,
    paddingTop: 16,
    gap: 8,
  },
});
