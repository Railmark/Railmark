// A private test surface, with no file, network, clipboard or system actions.
#import <Cocoa/Cocoa.h>
#import <unistd.h>

@interface OrderFixture : NSObject <NSApplicationDelegate>
@property(strong) NSWindow *panel;
@end

@implementation OrderFixture
- (void)applicationDidFinishLaunching:(NSNotification *)notification {
  self.panel = [[NSWindow alloc] initWithContentRect:NSMakeRect(90,100,360,180)
    styleMask:NSWindowStyleMaskTitled backing:NSBackingStoreBuffered defer:NO];
  self.panel.title = @"Railmark · Local order test";
  self.panel.releasedWhenClosed = NO;
  NSTextField *state = [NSTextField textFieldWithString:@"paid"];
  state.frame = NSMakeRect(20,125,315,26);
  state.editable = NO;
  state.selectable = YES;
  [state setAccessibilityLabel:@"Order O-42"];
  [self.panel.contentView addSubview:state];
  NSButton *review = [NSButton checkboxWithTitle:@"Review O-42" target:nil action:NULL];
  review.frame = NSMakeRect(20,75,315,26);
  [review setAccessibilityLabel:@"Review O-42"];
  [self.panel.contentView addSubview:review];
  NSTextField *note = [NSTextField textFieldWithString:@""];
  note.frame = NSMakeRect(20,25,315,26);
  [note setAccessibilityLabel:@"Test note"];
  [self.panel.contentView addSubview:note];
  [self.panel orderFrontRegardless];
  printf("%ld\n",(long)self.panel.windowNumber);
  fflush(stdout);
  // The test owns stdin. Exit even if the launching process crashes.
  dispatch_async(dispatch_get_global_queue(QOS_CLASS_BACKGROUND,0), ^{
    char b;
    read(STDIN_FILENO,&b,1);
    dispatch_async(dispatch_get_main_queue(),^{[NSApp terminate:nil];});
  });
}
@end

int main(void) {
  @autoreleasepool {
    NSApplication *app = [NSApplication sharedApplication];
    [app setActivationPolicy:NSApplicationActivationPolicyAccessory];
    OrderFixture *delegate = [OrderFixture new];
    app.delegate = delegate;
    [app run];
    (void)delegate;
  }
  return 0;
}
