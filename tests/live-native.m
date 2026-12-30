// Standalone, synthetic AppKit checks. No permissions, capture or injected HID input.
#import <Cocoa/Cocoa.h>
#import <ApplicationServices/ApplicationServices.h>
#import <assert.h>
#define CGEventPost(t,e) abort()
#import "../src-tauri/src/drive.m"
@interface TestPanel:SharksPanel
@end
@implementation TestPanel
- (void)orderFrontRegardless {}
@end
@interface SyntheticKey:NSObject
@property NSTimeInterval timestamp;
@property NSEventType type;
@end
@implementation SyntheticKey
- (BOOL)isARepeat { return NO; }
- (CGEventRef)CGEvent { return NULL; }
- (NSEventModifierFlags)modifierFlags { return 0; }
- (unsigned short)keyCode { return 53; }
@end
static BOOL safePoint(CGPoint p){return p.x < 500;}
int main(int argc,char **argv){
 @autoreleasepool {
   assert(validAppName(@"飞书") && validAppName(@"Visual Studio Code"));
   assert(!validAppName(@"../malicious.app") && !validAppName(@"file:///tmp/app"));
   assert([appKey(@"Feishu.app") isEqual:@"feishu"]);
   assert(requiresLaunchReview(@"com.apple.Terminal") && requiresLaunchReview(@"com.googlecode.iterm2"));
   assert(!requiresLaunchReview(@"com.electron.lark Lark Feishu"));
   assert(category(@"computer_open",@{@"bundle":@{@"review":@YES}})==0);
   assert(category(@"computer_open",@{@"bundle":@{@"review":@NO}})==LaunchApp);
   assert(category(@"computer_open",@{})==0);
   assert(([prepareLaunch(@{@"name":@"computer_open",@"args":@{@"app":@"file:///tmp/app"}})[@"launchError"] intValue]==AppMissing));
   NSString *user=NSUUID.UUID.UUIDString;
   [NSUserDefaults.standardUserDefaults setInteger:(16|32|64) forKey:grantKey(user)];
   assert(preferences(user,@"read")==0);
   grantAccount=user;callGrants=MouseControl;
   assert(preferences(user,@"read")==256);
   assert(preferences(user,@"mouse")==0 && !callGrants);
   callGrants=CallControls;
   assert(preferences(user,@"keyboard")==256 && callGrants==MouseControl);
   assert(preferences(user,@"always:routine")==AllRoutine && !callGrants);
   assert(!(preferences(user,@"read") & (SkipPrompt|AutoObserve)));
   assert(preferences(user,@"keyboard")== (AllRoutine & ~KeyboardControl));
   assert(preferences(user,@"rememberQuiet")== (SkipPrompt | (AllRoutine & ~KeyboardControl)));
   assert(preferences(user,@"always:routine")== (SkipPrompt|AllRoutine));
   assert(preferences(user,@"reset")==0);
   assert(preferences(user,@"always:website")==OpenSite);
   assert(preferences(user,@"always:mouse")== (OpenSite|MouseControl));
   assert(preferences(user,@"call:mouse")==-1);
   session=@"mock";
   assert(preferences(user,@"call:mouse")== (OpenSite|256|LiveActive));
   assert(preferences(user,@"call:launch")==-1);
   assert(preferences(user,@"call:keyboard")== (OpenSite|256|1024|LiveActive));
   assert(preferences(user,@"remember")== (3|OpenSite|256|1024|LiveActive));
   assert(preferences(user,@"routine")== (3|LiveActive) && !callGrants);
   assert(preferences(user,@"always:routine")== (3|AllRoutine|LiveActive));
   assert(preferences(user,@"mouse")== (3|(AllRoutine&~MouseControl)|LiveActive));
   assert(preferences(user,@"routine")== (3|LiveActive));
   session=nil;
   assert(preferences(user,@"read")==3);
   assert(preferences(user,@"reset")==0);
   NSDictionary *type=@{@"effect":@"routine",@"text":@"synthetic"};
   assert(ordinaryKeyboardContext(type,@"AXTextField",@"",@"Search",@"com.apple.Safari"));
   assert(!ordinaryKeyboardContext(type,@"AXTextField",@"AXSecureTextField",@"",@"com.apple.Safari"));
   assert(!ordinaryKeyboardContext(type,@"AXTextArea",@"",@"",@"com.apple.Terminal"));
   assert(!ordinaryKeyboardContext(type,@"AXTextField",@"",@"验证码",@"test"));
   assert(!ordinaryKeyboardContext(@{@"effect":@"uncertain",@"text":@"hello"},@"AXTextField",@"",@"",@"test"));
   assert(!ordinaryKeyboardContext(@{@"effect":@"sensitive",@"key":@"cmd+l"},@"AXTextField",@"",@"",@"test"));
   NSDictionary *enter=@{@"effect":@"routine",@"key":@"enter"};
   assert(!ordinaryKeyboardContext(enter,@"AXTextArea",@"",@"Chat",@"test"));
   assert(ordinaryKeyboardContext(enter,@"AXTextField",@"AXSearchField",@"Search",@"test"));
   assert(ordinaryKeyboardContext(@{@"effect":@"routine",@"key":@"cmd+l"},@"AXWebArea",@"",@"",@"test"));
   storeFlags(user,MouseControl|OpenSite);
   assert(preferences(user,@"mouse")==OpenSite);
   preferences(user,@"reset");grantAccount=nil;
   screen=NSMakeRect(0,0,1001,1001);
   assert(ordinaryMouse(@"computer_click",@{@"x":@50,@"y":@50,@"effect":@"routine"},safePoint));
   assert(!ordinaryMouse(@"computer_click",@{@"x":@50,@"y":@50,@"effect":@"sensitive"},safePoint));
   assert(!ordinaryMouse(@"computer_click",@{@"x":@50,@"y":@50,@"effect":@"uncertain"},safePoint));
   assert(!ordinaryMouse(@"computer_drag",@{@"x":@50,@"y":@50,@"x2":@510,@"y2":@10,@"effect":@"routine"},safePoint));
   assert(ordinaryMouse(@"computer_drag",@{@"x":@50,@"y":@50,@"x2":@410,@"y2":@10,@"effect":@"routine"},safePoint));
   for (NSString *item in @[@"发送消息",@"立即支付",@"移到废纸篓",@"删除文件",@"Send message",@"deleteButton",@"pay_now",@"Confirm"]) assert(sensitiveLabel(item));
   assert(!sensitiveLabel(@"Search field"));
   assert(!sensitiveLabel(@"Open folder"));
   assert(preferences(user,@"remember")==3);
   storeFlags(user,grantFlags(user)|OpenSite|LaunchApp);
   assert(preferences(user,@"website")==7);
   assert(preferences(user,@"startup")==LaunchApp);
   assert(preferences(user,@"reset")==0);
   assert(category(@"computer_key",@{@"key":@"enter"})==0);
   assert(category(@"computer_drag",@{})==0);
   assert(category(@"computer_url",@{@"url":@"https://example.org"})==OpenSite);
   assert(category(@"computer_url",@{@"url":@"https://example.org/pay?amount=1"})==0);
   session=@"mock"; screen=NSMakeRect(-1920,-240,1920,1080);
   appKitFrame=NSMakeRect(-1920,60,1920,1080);
   CGPoint p=point(@{@"x":@0,@"y":@0},@"");
   assert(p.x==-1920 && p.y==-240 && cocoa(p).y==1140);
   CGPoint q=point(@{@"x2":@1000,@"y2":@1000},@"2");
   assert(q.x==-1 && q.y==839 && cocoa(q).y==61);
   SyntheticKey *key=[SyntheticKey new];
   for(NSNumber *type in @[@(NSEventTypeMouseMoved),@(NSEventTypeLeftMouseDown),@(NSEventTypeScrollWheel)]) {
     key.type=type.unsignedIntegerValue;observe((NSEvent *)key);
     assert(!paused && !blocked);
   }
   pending=@{@"name":@"computer_key",@"args":@{@"key":@"enter"}};
   key.type=NSEventTypeKeyDown;key.timestamp=4;observe((NSEvent *)key);
   assert(session && interruptPending && blocked && !pending && status==Interrupted);
   [SharksBar confirm:nil];assert(status==Interrupted);
   key.timestamp=4.4;observe((NSEvent *)key);
   assert(!session && status==Stopped);
   if(argc>1){
     [NSApplication sharedApplication];
     resting=NSMakeRect(0,0,644,52);
     bar=[[TestPanel alloc]initWithContentRect:resting styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:NO];
     installControls(SharksBar.class);
     assert(draft && normalControls.count==11);
     for(NSView *a in normalControls)for(NSView *b in normalControls)if(a!=b)assert(!NSIntersectsRect(a.frame,b.frame));
     SharksInk *ink=[[SharksInk alloc]initWithFrame:NSMakeRect(0,0,320,240)];
     for(NSString *shape in @[@"ellipse",@"arrow",@"line",@"highlight"])[ink mark:shape from:NSMakePoint(20,30) to:NSMakePoint(100,50)];
     assert(ink.paths.count==4 && ink.colors.count==4);
     assert(ink.paths.lastObject.lineWidth==16);
     [barControls brush:nil];assert(markerPen);
     [barControls color:nil];assert(colorIndex==1);
     [barControls speaker:nil];assert(!voiceOutput);
     draft.stringValue=@"synthetic";[barControls submit:nil];
     assert([queued isEqual:@"synthetic"] && recent.count==1);
     grantAccount=user;installApproval();
     NSString *longURL=[@"https://example.org/" stringByPaddingToLength:512 withString:@"test" startingAtIndex:0];
     for(NSDictionary *request in @[@{@"name":@"computer_url",@"args":@{@"url":longURL}},@{@"name":@"computer_url",@"args":@{@"url":@"https://www.google.com"}},@{@"name":@"computer_key",@"args":@{@"key":@"enter"}}]){
         presentRequest(request,NSMakeRect(0,0,1280,800),category(request[@"name"],request[@"args"]));
         assert(alwaysButton.hidden==(pendingGrant==0));
         if(!alwaysButton.hidden){
           assert(!NSIntersectsRect(alwaysButton.frame,allowButton.frame));
           assert(!NSIntersectsRect(alwaysButton.frame,deny.frame));
           assert(!NSIntersectsRect(alwaysButton.frame,label.frame));
         }
         assert(status==Waiting && !allowButton.hidden && !deny.hidden && !label.hidden);
         assert(NSContainsRect(bar.contentView.bounds,allowButton.frame) && NSContainsRect(bar.contentView.bounds,deny.frame));
         assert(!NSIntersectsRect(label.frame,allowButton.frame));
         assert(!NSIntersectsRect(label.frame,deny.frame));
         assert(!NSIntersectsRect(requestTitle.frame,label.frame));
         assert(NSContainsRect(bar.contentView.bounds,label.frame));
         assert(NSMaxX(deny.frame)<NSMinX(allowButton.frame));
         assert([allowButton isKindOfClass:SharksDecisionButton.class]);
         if(label.stringValue.length==512)assert(NSMinY(label.frame)>NSMaxY(deny.frame));
         else assert(NSHeight(bar.frame)<=68);
         [SharksBar reject:nil];
         assert(!pending && status==Denied && allowButton.hidden && deny.hidden);
     }
     NSDictionary *click=@{@"name":@"computer_click",@"args":@{@"button":@"left",@"x":@70,@"y":@50,@"effect":@"routine"}};
     presentRequest(@{@"name":@"computer_type",@"args":type},NSMakeRect(0,0,1280,800),KeyboardControl);
     assert(!alwaysButton.hidden && [allowButton.title isEqual:@"Allow for call"]);
     assert([requestTitle.stringValue containsString:@"Keyboard"]);
     assert(!NSIntersectsRect(label.frame,deny.frame));
     [SharksBar reject:nil];
     presentRequest(click,NSMakeRect(0,0,1280,800),MouseControl);
     assert(!alwaysButton.hidden && [allowButton.title isEqual:@"Allow for call"]);
     [SharksBar reject:nil];
     presentRequest(click,NSMakeRect(0,0,1280,800),0);
     assert(alwaysButton.hidden && [allowButton.title isEqual:@"Allow once"]);
     [SharksBar reject:nil];
     discardControls();assert(!queued && !recent);
   }
   puts("PASS: multi-display mapping, input policy, Escape, teardown and synthetic controls");
 }
}
