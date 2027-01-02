import { useCallback, useState } from 'react';
import {
  StyleSheet,
  Text,
  type TextLayoutEvent,
  type TextStyle,
  useWindowDimensions,
} from 'react-native';

import theme from '@/theme';

const ETH_ADDRESS_RE = /^0x[0-9a-fA-F]{40}$/;
const BTC_BECH32_RE =
  /^(bc1|tb1|bcrt1)[023456789acdefghjklmnpqrstuvwxyz]{11,}$/i;
const BTC_BASE58_RE = /^[13mn2][A-HJ-NP-Za-km-z1-9]{25,62}$/;

/** React Native's own default, used when the caller sets no size. */
const DEFAULT_FONT_SIZE = 14;
/** Below this an address reads worse shrunk than wrapped. */
const MIN_FIT_SCALE = 0.8;
/** Headroom for rounding in the second layout pass. */
const FIT_MARGIN = 0.99;

type Props = {
  address: string;
  selectable?: boolean;
  style?: TextStyle | TextStyle[];
};

type Fit = { scale: number; fullSizeRoom: number };

export function isDisplayAddress(value: string): boolean {
  return (
    ETH_ADDRESS_RE.test(value) ||
    BTC_BECH32_RE.test(value) ||
    BTC_BASE58_RE.test(value)
  );
}

// A split address is easy to misread; one a little smaller on one line is not.
function nextFit(
  fit: Fit | undefined,
  lines: TextLayoutEvent['nativeEvent']['lines'],
): Fit | undefined {
  const needed = lines.reduce((sum, line) => sum + line.width, 0);
  const room = Math.max(...lines.map(line => line.width));
  const scale = (fit?.scale ?? 1) * (room / needed) * FIT_MARGIN;
  const shrinks = lines.length > 1 && scale >= MIN_FIT_SCALE;
  if (!fit || fit.scale === 1) {
    if (room === fit?.fullSizeRoom) return fit;
    return shrinks ? { scale, fullSizeRoom: room } : undefined;
  }
  if (shrinks) return { ...fit, scale };
  if (lines.length < 2) return fit;
  // It was drawn wider than its room: it would wrap there again, and loop.
  return needed > fit.fullSizeRoom ? { ...fit, scale: 1 } : undefined;
}

function chunkAddress(address: string): { prefix: string; groups: string[] } {
  const hasHexPrefix = address.startsWith('0x') || address.startsWith('0X');
  const prefix = hasHexPrefix ? address.slice(0, 2) : '';
  const body = hasHexPrefix ? address.slice(2) : address;
  const groups = body.match(/.{1,4}/g) ?? [];
  return { prefix, groups };
}

export default function AddressText(props: Props) {
  const { width, fontScale } = useWindowDimensions();
  // Fabric reports only changed lines, so a new window measures a new text.
  return (
    <FittedAddress key={`${props.address} ${width} ${fontScale}`} {...props} />
  );
}

function FittedAddress({ address, selectable = false, style }: Props) {
  const { prefix, groups } = chunkAddress(address);
  const flattened = StyleSheet.flatten(style);
  const activeColor = flattened?.color ?? theme.colors.onSurface;
  const baseSize = flattened?.fontSize ?? DEFAULT_FONT_SIZE;
  const [fit, setFit] = useState<Fit>();
  const scale = fit?.scale ?? 1;

  const handleTextLayout = useCallback(
    (event: TextLayoutEvent) => {
      if (!ETH_ADDRESS_RE.test(address)) return;
      // Set even when unchanged: of reports flushed together, the last wins.
      setFit(nextFit(fit, event.nativeEvent.lines));
    },
    [address, fit],
  );

  return (
    <Text
      selectable={selectable}
      style={[
        styles.address,
        style,
        scale !== 1 && { fontSize: baseSize * scale },
      ]}
      onTextLayout={handleTextLayout}
    >
      {prefix ? (
        <Text style={[styles.address, { color: theme.colors.onSurfaceMuted }]}>
          {prefix}
        </Text>
      ) : null}
      {groups.map((group, index) => (
        <Text
          key={`${index}-${group}`}
          style={[
            styles.address,
            index % 2 === 0 ? styles.activeGroup : null,
            {
              color:
                index % 2 === 0 ? activeColor : theme.colors.onSurfaceSubtle,
            },
          ]}
        >
          {group}
        </Text>
      ))}
    </Text>
  );
}

const styles = StyleSheet.create({
  address: {
    fontFamily: theme.monospace,
  },
  activeGroup: {
    fontWeight: '600',
  },
});
