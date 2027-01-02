import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { Button } from 'react-native-paper';

import { usePreferences } from '@/hooks/usePreferences';

import { copySecret } from '@/utils/secretClipboard';

const COPIED_MS = 2000;

export default function CopySecretButton({ secret }: { secret: string }) {
  const { preferences } = usePreferences();
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    [],
  );

  if (!preferences.secretCopyEnabled) {
    return null;
  }

  const handleCopy = async () => {
    try {
      await copySecret(secret, {
        clearAfter: preferences.secretClearAfter,
        universalClipboard: preferences.universalClipboardEnabled,
      });
    } catch {
      return;
    }
    setCopied(true);
    AccessibilityInfo.announceForAccessibility('Copied');
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setCopied(false), COPIED_MS);
  };

  return (
    <Button mode="outlined" onPress={handleCopy} testID="copy-secret">
      {copied ? 'Copied' : 'Copy'}
    </Button>
  );
}
