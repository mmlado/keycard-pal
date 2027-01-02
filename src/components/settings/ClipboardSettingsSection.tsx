import {
  CLEAR_AFTER_CHOICES,
  CLIPBOARD_SETTINGS_TITLE,
} from '@/constants/clipboard';

import SettingsLinkRow from '@/components/settings/SettingsLinkRow';

import { usePreferences } from '@/hooks/usePreferences';

export default function ClipboardSettingsSection({
  onOpen,
}: {
  onOpen: () => void;
}) {
  const { preferences } = usePreferences();
  const { secretClearAfter, secretCopyEnabled } = preferences;
  const time = CLEAR_AFTER_CHOICES.find(
    choice => choice.value === secretClearAfter,
  )!.label;
  return (
    <SettingsLinkRow
      label={CLIPBOARD_SETTINGS_TITLE}
      detail={secretCopyEnabled ? time : 'Off'}
      onPress={onOpen}
      testID="settings-clipboard"
    />
  );
}
