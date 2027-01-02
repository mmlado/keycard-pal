import { CLEAR_AFTER_CHOICES, SecretClearAfter } from '@/constants/clipboard';
import NativeSecretClipboard from '@/native/NativeSecretClipboard';

function milliseconds(clearAfter: SecretClearAfter): number {
  return clearAfter === 'never' ? 0 : Number(clearAfter) * 1000;
}

const LONGEST = Math.max(
  ...CLEAR_AFTER_CHOICES.map(({ value }) => milliseconds(value)),
);

const LOOKS = 10;
const LOOK_AGAIN_MS = 1000;

/** The one way a secret reaches the clipboard. Rejects when it did not. */
export async function copySecret(
  text: string,
  {
    clearAfter,
    universalClipboard,
  }: { clearAfter: SecretClearAfter; universalClipboard: boolean },
): Promise<void> {
  if (!NativeSecretClipboard) {
    throw new Error('The SecretClipboard module is missing');
  }
  const time = milliseconds(clearAfter);
  const endsAt = time === 0 ? 0 : Date.now() + time;
  await NativeSecretClipboard.write(text, endsAt, !universalClipboard);
  clearCopiedSecretWhenDue();
}

/** Android has no expiry of its own. */
export async function clearCopiedSecretWhenDue(looks = 1): Promise<void> {
  try {
    const endsAt = (await NativeSecretClipboard?.endsAt()) ?? 0;
    if (endsAt === 0) {
      // The notification shade hides the copy, and closing it over the NFC sheet gives no focus event.
      if (looks > 1) {
        setTimeout(clearCopiedSecretWhenDue, LOOK_AGAIN_MS, looks - 1);
      }
      return;
    }
    const left = endsAt - Date.now();
    // More time left than any choice gives means the phone's clock was set back.
    if (left > 0 && left <= LONGEST) {
      setTimeout(clearCopiedSecretWhenDue, left, LOOKS);
    } else {
      await NativeSecretClipboard?.clear(endsAt);
    }
  } catch {
    // The next focus tries again.
  }
}
