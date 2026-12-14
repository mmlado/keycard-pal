#import "BuildConfigModule.h"

#import <KeycardPalSpec/KeycardPalSpec.h>

@interface BuildConfigModule () <NativeBuildConfigSpec>
@end

@implementation BuildConfigModule

RCT_EXPORT_MODULE(BuildConfig)

- (facebook::react::ModuleConstants<JS::NativeBuildConfig::Constants>)
    constantsToExport {
  return [self getConstants];
}

- (facebook::react::ModuleConstants<JS::NativeBuildConfig::Constants>)
    getConstants {
  id raw = [[NSBundle mainBundle] objectForInfoDictionaryKey:@"WC_PROJECT_ID"];
  id rawInternet =
      [[NSBundle mainBundle] objectForInfoDictionaryKey:@"INTERNET_ENABLED"];
  NSString *wcProjectId = @"";
  BOOL internetEnabled = [rawInternet respondsToSelector:@selector(boolValue)]
                             ? [rawInternet boolValue]
                             : NO;
  if ([raw isKindOfClass:[NSString class]]) {
    NSString *str = (NSString *)raw;
    // Xcode leaves the literal "$(WC_PROJECT_ID)" when the build var is unset
    if (![str hasPrefix:@"$("]) {
      wcProjectId = str;
    }
  }
  return facebook::react::typedConstants<JS::NativeBuildConfig::Constants>({
      .INTERNET_ENABLED = internetEnabled,
      .WC_PROJECT_ID = wcProjectId,
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeBuildConfigSpecJSI>(params);
}

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

@end
