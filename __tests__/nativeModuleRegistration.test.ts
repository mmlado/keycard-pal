import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

import { ROOT, SRC } from './platformGraph.testUtils';

const read = (...path: string[]) => readFileSync(join(ROOT, ...path), 'utf8');

const NATIVE = join(SRC, 'native');
const MODULES = readdirSync(NATIVE).flatMap(file => {
  const source = readFileSync(join(NATIVE, file), 'utf8');
  return /TurboModuleRegistry\.get<Spec>\(\s*'(\w+)'/.exec(source)?.[1] ?? [];
});

// A module missing on a platform fails no build; it is only null there.
describe("the app's own native modules", () => {
  it('are found', () => {
    expect(MODULES).toContain('SecretClipboard');
    expect(MODULES.length).toBeGreaterThan(1);
  });

  it.each(MODULES)('%s is registered on Android', name => {
    const appPackage = read(
      'android/app/src/main/java/com/keycardpal/AppModulesPackage.kt',
    );
    expect(appPackage).toContain(
      `Native${name}Spec.NAME -> ${name}Module(reactContext)`,
    );
    expect(appPackage).toContain(`Native${name}Spec.NAME to turboModuleInfo(`);
  });

  it.each(MODULES)('%s is registered on iOS', name => {
    const { modulesProvider } = JSON.parse(read('package.json')).codegenConfig
      .ios;
    expect(modulesProvider[name]).toBe(`${name}Module`);
    expect(read('ios/KeycardPal.xcodeproj/project.pbxproj')).toContain(
      `${name}Module.mm in Sources */,`,
    );
    expect(read('ios/KeycardPal', `${name}Module.mm`)).toContain(
      `RCT_EXPORT_MODULE(${name})`,
    );
  });
});
