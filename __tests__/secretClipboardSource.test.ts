import { readFileSync } from 'fs';
import { join, relative } from 'path';

import { ROOT, SRC, sourceFiles } from './platformGraph.testUtils';

const ANDROID = readFileSync(
  join(
    ROOT,
    'android/app/src/main/java/com/keycardpal/SecretClipboardModule.kt',
  ),
  'utf8',
);
const IOS = readFileSync(
  join(ROOT, 'ios/KeycardPal/SecretClipboardModule.mm'),
  'utf8',
);

describe('a secret on the clipboard', () => {
  // Only this module can mark a copy and give it an end.
  it('is never written with the clipboard library', () => {
    const users = sourceFiles()
      .filter(file =>
        /(from |require\()'@react-native-clipboard/.test(
          readFileSync(file, 'utf8'),
        ),
      )
      .map(file => relative(SRC, file));
    expect(users.sort()).toEqual([
      'components/about/Donation/Row.tsx',
      'screens/UrlQRScreen.tsx',
      'screens/address/AddressDetailScreen.tsx',
    ]);
  });

  it('is marked as sensitive on Android', () => {
    expect(ANDROID).toContain(
      'putBoolean(ClipDescription.EXTRA_IS_SENSITIVE, true)',
    );
  });

  // Without its end the app never clears it, and without the comparison it clears another app's clip.
  it('carries its end on Android, which is how the app knows it', () => {
    expect(ANDROID).toContain('putLong(ENDS_AT, endsAt.toLong())');
    expect(ANDROID).toContain(
      'primaryClipDescription?.extras?.getLong(ENDS_AT)',
    );
    expect(ANDROID).toContain('if (ownCopyEndsAt() == endsAt.toLong()) {');
  });

  // Reading it takes another app's data and shows the paste notice.
  it('is recognised on Android without reading the clip', () => {
    expect(ANDROID).not.toMatch(/\b(getP|p)rimaryClip\b/);
  });

  // clearPrimaryClip is API 28, and the app runs from API 24.
  it('is replaced by an empty clip before Android 9', () => {
    expect(ANDROID).toMatch(
      /SDK_INT >= Build\.VERSION_CODES\.P\) \{\s*clipboard\.clearPrimaryClip\(\)\s*\} else \{\s*clipboard\.setPrimaryClip\(ClipData\.newPlainText\(null, ""\)\)/,
    );
  });

  // No test renders the app itself.
  it('is cleared by the running app', () => {
    expect(readFileSync(join(SRC, 'App.tsx'), 'utf8')).toContain(
      'useClearCopiedSecret();',
    );
  });

  // 0 is a copy that is never cleared, and iOS counts in seconds.
  it('carries its reach and its end on iOS', () => {
    expect(IOS).toContain('UIPasteboardOptionLocalOnly : @(localOnly)');
    expect(IOS).toMatch(
      /if \(endsAt > 0\) \{\s*options\[UIPasteboardOptionExpirationDate\] =\s*\[NSDate dateWithTimeIntervalSince1970:endsAt \/ 1000\];\s*\}/,
    );
    expect(IOS).toMatch(/setItems:@\[ [^;]* \]\s*options:options\];/);
  });
});
