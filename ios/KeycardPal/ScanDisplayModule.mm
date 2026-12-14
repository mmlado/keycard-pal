#import "ScanDisplayModule.h"

#import <KeycardPalSpec/KeycardPalSpec.h>
#import <UIKit/UIKit.h>

@interface ScanDisplayModule () <NativeScanDisplaySpec>
@end

@implementation ScanDisplayModule {
  BOOL _raised;
  CGFloat _previousBrightness;
}

RCT_EXPORT_MODULE(ScanDisplay)

- (instancetype)init {
  if (self = [super init]) {
    // Brightness is system-wide and outlives the app.
    [[NSNotificationCenter defaultCenter]
        addObserver:self
           selector:@selector(restoreDisplay)
               name:UIApplicationWillTerminateNotification
             object:nil];
  }
  return self;
}

- (void)dealloc {
  [[NSNotificationCenter defaultCenter] removeObserver:self];
}

+ (BOOL)requiresMainQueueSetup {
  return NO;
}

- (dispatch_queue_t)methodQueue {
  return dispatch_get_main_queue();
}

- (void)restoreDisplay {
  if (!_raised) {
    return;
  }
  _raised = NO;
  [UIScreen mainScreen].brightness = _previousBrightness;
  [UIApplication sharedApplication].idleTimerDisabled = NO;
}

- (void)raise {
  if (!_raised) {
    _raised = YES;
    _previousBrightness = [UIScreen mainScreen].brightness;
  }
  [UIScreen mainScreen].brightness = 1.0;
  [UIApplication sharedApplication].idleTimerDisabled = YES;
}

- (void)restore {
  [self restoreDisplay];
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params {
  return std::make_shared<facebook::react::NativeScanDisplaySpecJSI>(params);
}

@end
