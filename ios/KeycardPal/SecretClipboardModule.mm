#import "SecretClipboardModule.h"

#import <KeycardPalSpec/KeycardPalSpec.h>
#import <UIKit/UIKit.h>

@interface SecretClipboardModule () <NativeSecretClipboardSpec>
@end

@implementation SecretClipboardModule

RCT_EXPORT_MODULE(SecretClipboard)

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (dispatch_queue_t)methodQueue {
  return dispatch_get_main_queue();
}

- (void)write:(NSString *)text
       endsAt:(double)endsAt
    localOnly:(BOOL)localOnly
      resolve:(RCTPromiseResolveBlock)resolve
       reject:(RCTPromiseRejectBlock)reject {
  NSMutableDictionary<UIPasteboardOption, id> *options =
      [@{UIPasteboardOptionLocalOnly : @(localOnly)} mutableCopy];
  if (endsAt > 0) {
    options[UIPasteboardOptionExpirationDate] =
        [NSDate dateWithTimeIntervalSince1970:endsAt / 1000];
  }
  [[UIPasteboard generalPasteboard]
      setItems:@[ @{@"public.utf8-plain-text" : text} ]
       options:options];
  resolve(nil);
}

// iOS clears the copy at its expiration date, so there is never one to clear.
- (void)endsAt:(RCTPromiseResolveBlock)resolve
        reject:(RCTPromiseRejectBlock)reject {
  resolve(@0);
}

- (void)clear:(double)endsAt
      resolve:(RCTPromiseResolveBlock)resolve
       reject:(RCTPromiseRejectBlock)reject {
  resolve(nil);
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeSecretClipboardSpecJSI>(
      params);
}

@end
