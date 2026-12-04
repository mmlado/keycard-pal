import { readFileSync } from 'fs';
import { join } from 'path';

import { INBOUND_UR_TYPES } from '../src/utils/ur';

const ROOT = join(__dirname, '..');
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8');

const MANIFEST = read('android/app/src/main/AndroidManifest.xml');
const MAIN_ACTIVITY = read(
  'android/app/src/main/java/com/keycardpal/MainActivity.kt',
);
const INFO_PLIST = read('ios/KeycardPal/Info.plist');
const APP_DELEGATE = read('ios/KeycardPal/AppDelegate.swift');

function filterFor(action: string): string {
  const filters = MANIFEST.match(/<intent-filter>[\s\S]*?<\/intent-filter>/g);
  const matching = (filters ?? []).filter(filter =>
    filter.includes(`android.intent.action.${action}`),
  );
  expect(matching).toHaveLength(1);
  return matching[0];
}

const viewFilter = () => filterFor('VIEW');

function dataValues(filter: string, attribute: string): string[] {
  return [
    ...filter.matchAll(new RegExp(`<data android:${attribute}="([^"]*)"`, 'g')),
  ].map(([, value]) => value);
}

describe('the Android link filter', () => {
  it('can be opened by another app but not by a web page', () => {
    expect(viewFilter()).toContain('android.intent.category.DEFAULT');
    expect(MANIFEST).not.toContain(
      '<category android:name="android.intent.category.BROWSABLE"',
    );
  });

  it('takes the scheme in either case, which Android compares exactly', () => {
    expect(dataValues(viewFilter(), 'scheme')).toEqual(['ur', 'UR']);
  });

  it('takes exactly the types the app reads, in either case', () => {
    expect(INBOUND_UR_TYPES.length).toBeGreaterThan(0);
    expect(dataValues(viewFilter(), 'sspPrefix').sort()).toEqual(
      INBOUND_UR_TYPES.flatMap(type => [
        `${type}/`,
        `${type.toUpperCase()}/`,
      ]).sort(),
    );
  });

  it('matches on nothing but the scheme and the type', () => {
    const data = viewFilter().match(/<data [^>]*>/g) ?? [];
    expect(
      data.every(tag =>
        /^<data android:(scheme|sspPrefix)="[^"]*" \/>$/.test(tag),
      ),
    ).toBe(true);
  });
});

describe('the Android share target', () => {
  it('takes shared plain text and nothing else', () => {
    const filter = filterFor('SEND');
    expect(filter).toContain('android.intent.category.DEFAULT');
    expect(filter.match(/<data [^>]*>/g)).toEqual([
      '<data android:mimeType="text/plain" />',
    ]);
  });

  it('hands shared text to Linking as a link, a UR as written and other text as an empty one', () => {
    expect(MAIN_ACTIVITY).toContain(
      'intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()?.trim().orEmpty()',
    );
    expect(MAIN_ACTIVITY).toContain(
      'if (text.startsWith("ur:", ignoreCase = true)) text else "ur:"',
    );
    expect(MAIN_ACTIVITY).toContain(
      'Intent(intent).setAction(Intent.ACTION_VIEW).setData(Uri.parse(link))',
    );
  });
});

describe('MainActivity', () => {
  it('keeps a link that arrives before JavaScript runs', () => {
    expect(MAIN_ACTIVITY).toMatch(
      /override fun onNewIntent\(intent: Intent\) \{\s*val link = asLink\(intent\)\s*super\.onNewIntent\(link\)[\s\S]*?setIntent\(link\)/,
    );
  });

  it('does not open a link again when it is restored or started from recents', () => {
    expect(MAIN_ACTIVITY).toMatch(
      /if \(savedInstanceState != null \|\| \(intent\.flags and Intent\.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY\) != 0\) \{\s*intent\.data = null\s*\} else \{\s*intent = asLink\(intent\)\s*\}[\s\S]*super\.onCreate\(null\)/,
    );
  });
});

describe('the iOS link registration', () => {
  it('registers the ur scheme and no other', () => {
    const types =
      /<key>CFBundleURLTypes<\/key>\s*<array>([\s\S]*?)<\/array>\s*<key>CFBundleVersion<\/key>/.exec(
        INFO_PLIST,
      )?.[1];
    const schemes =
      /<key>CFBundleURLSchemes<\/key>\s*<array>([\s\S]*?)<\/array>/.exec(
        types ?? '',
      )?.[1];
    expect(
      [...(schemes ?? '').matchAll(/<string>([^<]*)<\/string>/g)].map(
        ([, scheme]) => scheme,
      ),
    ).toEqual(['ur']);
    expect(INFO_PLIST.match(/<key>CFBundleURLSchemes<\/key>/g)).toHaveLength(1);
  });

  it('starts React Native with the link the scene was opened with', () => {
    expect(APP_DELEGATE).toContain('connectionOptions.urlContexts.first?.url');
    expect(APP_DELEGATE).toContain('launchOptions = [.url: url]');
    expect(APP_DELEGATE).toContain('launchOptions: launchOptions');
    expect(APP_DELEGATE).not.toContain('launchOptions: nil');
  });

  it('hands a link that arrives later to Linking', () => {
    expect(APP_DELEGATE).toMatch(
      /func scene\(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>\) \{[\s\S]*?RCTLinkingManager\.application\(UIApplication\.shared, open: url, options: \[:\]\)/,
    );
  });
});
