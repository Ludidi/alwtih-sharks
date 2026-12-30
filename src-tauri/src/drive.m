// Drive lives in the host process. No helper executable, pasteboard or image files.
// All Cocoa state, including authorization and one-shot decisions, is main-thread only.
#import <Cocoa/Cocoa.h>
#import <ScreenCaptureKit/ScreenCaptureKit.h>
#import <ApplicationServices/ApplicationServices.h>

static const int Waiting = 1, Done = 2, Denied = 3, Stopped = 0;
static const int64_t marker = 0x53484b53;
static NSString *session;
static NSPanel *bar, *highlight;
static NSTextField *label, *requestTitle;
static NSImageView *requestIcon;
static NSButton *allowButton, *deny, *alwaysButton;
static id globalMonitor, localMonitor, sleepObserver, switchObserver;
static NSDictionary *pending;
static NSRunningApplication *target;
static NSTimer *expiry;
static NSRect screen, resting, appKitFrame;
static CGDirectDisplayID selected;
static NSScreen *findDisplay(CGDirectDisplayID display) {
    for (NSScreen *s in NSScreen.screens)
        if ([s.deviceDescription[@"NSScreenNumber"] unsignedIntValue]==display) return s;
    return nil;
}
static BOOL paused, chinese;
static int status;

static NSString *tr(NSString *cn, NSString *en) { return chinese ? cn : en; }
static BOOL validDisplay(void) {
    NSScreen *s=findDisplay(selected);
    return s && NSEqualRects(screen, CGDisplayBounds(selected)) && NSEqualRects(appKitFrame,s.frame)
        && AXIsProcessTrusted() && CGPreflightScreenCaptureAccess();
}
static CGPoint point(NSDictionary *a, NSString *suffix) {
    return CGPointMake(screen.origin.x+round((screen.size.width-1)*[a[[@"x" stringByAppendingString:suffix]] doubleValue]/1000),
                       screen.origin.y+round((screen.size.height-1)*[a[[@"y" stringByAppendingString:suffix]] doubleValue]/1000));
}
static NSPoint cocoa(CGPoint p) { return NSMakePoint(appKitFrame.origin.x+p.x-screen.origin.x,NSMaxY(appKitFrame)-(p.y-screen.origin.y)); }
static void showRect(CGPoint p, CGPoint q) {
    NSRect rect = NSMakeRect(MIN(cocoa(p).x,cocoa(q).x),MIN(cocoa(p).y,cocoa(q).y),
                              MAX(8,fabs(p.x-q.x)),MAX(8,fabs(p.y-q.y)));
    [highlight setFrame:NSIntersectionRect(rect,appKitFrame) display:YES];
    [highlight orderFrontRegardless];
}
#include "drive-ui.h"
#include "drive-mouse.h"
#include "drive-keyboard.h"
#include "drive-apps.h"
#include "drive-grants.h"
#include "drive-stream.h"
#include "drive-bar.h"
static BOOL post(CGEventRef e) {
    if (!e) return NO;
    CGEventSetIntegerValueField(e,kCGEventSourceUserData,marker);
    CGEventPost(kCGHIDEventTap,e);
    CFRelease(e);
    return YES;
}
static BOOL mouse(CGEventType type, CGPoint p, BOOL right, int clicks) {
    CGEventRef e = CGEventCreateMouseEvent(NULL,type,p,right?kCGMouseButtonRight:kCGMouseButtonLeft);
    if (!e) return NO;
    CGEventSetFlags(e,0);
    CGEventSetIntegerValueField(e,kCGMouseEventClickState,clicks);
    return post(e);
}
// Keyboard events target the focused window, independently of the mouse position.
static BOOL focusOnDisplay(void) {
    if (NSScreen.screens.count==1) return YES;
    AXUIElementRef app=AXUIElementCreateApplication(target.processIdentifier);
    CFTypeRef window=NULL, pos=NULL, size=NULL;
    CGPoint p; CGSize z;
    BOOL ok=app && AXUIElementCopyAttributeValue(app,kAXFocusedWindowAttribute,&window)==kAXErrorSuccess
        && AXUIElementCopyAttributeValue(window,kAXPositionAttribute,&pos)==kAXErrorSuccess
        && AXUIElementCopyAttributeValue(window,kAXSizeAttribute,&size)==kAXErrorSuccess
        && CFGetTypeID(pos)==AXValueGetTypeID() && CFGetTypeID(size)==AXValueGetTypeID()
        && AXValueGetValue(pos,kAXValueCGPointType,&p) && AXValueGetValue(size,kAXValueCGSizeType,&z)
        && CGRectContainsPoint(screen,CGPointMake(p.x+z.width/2,p.y+z.height/2));
    if (size) CFRelease(size);
    if (pos) CFRelease(pos);
    if (window) CFRelease(window);
    if (app) CFRelease(app);
    return ok;
}
static BOOL performAction(NSDictionary *request) {
    NSString *name=request[@"name"];
    NSDictionary *a=request[@"args"];
    if (!validDisplay() || paused || !session) return NO;
    if ([name isEqual:@"computer_clear"]) { clearInk();updateButtons();return YES; }
    if ([name isEqual:@"computer_open"]) {
        NSDictionary *chosen=a[@"bundle"];
        NSURL *url=chosen[@"url"];
        if (!url)return NO;
        NSDictionary *current=appCandidate(url,appKey(chosen[@"title"]));
        if(![current isEqual:chosen])return NO;
        return [NSWorkspace.sharedWorkspace openURL:url];
    }
    if ([name isEqual:@"computer_url"]) {
        NSURL *url=[NSURL URLWithString:a[@"url"]];
        return [url.scheme isEqual:@"https"] && url.host.length && !url.user && !url.password
            && [NSWorkspace.sharedWorkspace openURL:url];
    }
    CGPoint p=point(a,@""), q=point(a,@"2");
    if ([name isEqual:@"computer_draw"]) { showRect(p,q); return YES; }
    if ([name isEqual:@"computer_mark"]) {
        if (!inkPanel) {
            inkPanel=panel(appKitFrame);
            inkPanel.contentView=[[SharksInk alloc] initWithFrame:inkPanel.contentView.bounds];
            inkPanel.ignoresMouseEvents=YES;
            inkPanel.level=bar.level-1;
        }
        NSPoint start=cocoa(p),end=cocoa(q);
        start.x-=appKitFrame.origin.x; start.y-=appKitFrame.origin.y;
        end.x-=appKitFrame.origin.x; end.y-=appKitFrame.origin.y;
        [(SharksInk *)inkPanel.contentView mark:a[@"shape"] from:start to:end];
        [inkPanel orderFrontRegardless];
        return YES;
    }
    if (bar.isKeyWindow || !target.active || target.terminated || NSEvent.pressedMouseButtons ||
        (NSEvent.modifierFlags & (NSEventModifierFlagCommand|NSEventModifierFlagOption|NSEventModifierFlagControl|NSEventModifierFlagShift))) return NO;
    if ([name isEqual:@"computer_key"] || [name isEqual:@"computer_type"]) {
        if (!focusOnDisplay()) return NO;
        NSDictionary *codes=@{@"enter":@36,@"tab":@48,@"backspace":@51,@"left":@123,@"right":@124,
             @"up":@126,@"down":@125,@"cmd+l":@37,@"cmd+f":@3,@"cmd+t":@17,@"cmd+a":@0};
        NSString *text=a[@"text"], *key=a[@"key"];
        if (!text && (!key || !codes[key])) return NO;
        for (NSUInteger i=0;i<MAX(1,text.length);) {
            NSUInteger count=text ? MIN(20,text.length-i) : 0;
            if (count && CFStringIsSurrogateHighCharacter([text characterAtIndex:i+count-1])) count--;
            if (text && !count) return NO;
            UniChar buffer[20];
            if (count) [text getCharacters:buffer range:NSMakeRange(i,count)];
            for (int down=1;down>=0;down--) {
                CGEventRef e=CGEventCreateKeyboardEvent(NULL,key?[codes[key] intValue]:0,down);
                if (!e) return NO;
                CGEventSetFlags(e,[key hasPrefix:@"cmd+"]?kCGEventFlagMaskCommand:0);
                if (text) CGEventKeyboardSetUnicodeString(e,count,buffer);
                if (!post(e)) return NO;
            }
            i+=MAX(1,count);
        }
        return YES;
    }
    NSRect blocked=bar.isVisible?NSInsetRect(bar.frame,-5,-5):NSZeroRect;
    if (NSPointInRect(cocoa(p),blocked) || (a[@"x2"] && NSPointInRect(cocoa(q),blocked))) return NO;
    indicate(p,[name isEqual:@"computer_click"]);
    if (!mouse(kCGEventMouseMoved,p,NO,0)) return NO;
    if ([name isEqual:@"computer_move"]) return YES;
    if ([name isEqual:@"computer_scroll"]) {
        CGEventRef e=CGEventCreateScrollWheelEvent(NULL,kCGScrollEventUnitLine,1,-[a[@"lines"] intValue]);
        if (!e) return NO;
        CGEventSetLocation(e,p);
        CGEventSetFlags(e,0);
        return post(e);
    }
    if ([name isEqual:@"computer_drag"]) {
        if (!mouse(kCGEventLeftMouseDown,p,NO,1)) return NO;
        BOOL ok=YES;
        for (int i=1;i<=12 && ok;i++)
            ok=mouse(kCGEventLeftMouseDragged,CGPointMake(p.x+(q.x-p.x)*i/12,p.y+(q.y-p.y)*i/12),NO,1);
        return mouse(kCGEventLeftMouseUp,q,NO,1) && ok;
    }
    if (![name isEqual:@"computer_click"]) return NO;
    BOOL right=[a[@"button"] isEqual:@"right"];
    int count=[a[@"button"] isEqual:@"double"]?2:1;
    for (int i=1;i<=count;i++) {
        if (!mouse(right?kCGEventRightMouseDown:kCGEventLeftMouseDown,p,right,i)) return NO;
        if (!mouse(right?kCGEventRightMouseUp:kCGEventLeftMouseUp,p,right,i)) return NO;
    }
    return YES;
}

static void refresh(void) {
    for(NSView *v in normalControls) v.hidden=pending!=nil;
    allowButton.hidden=deny.hidden=!pending;
    alwaysButton.hidden=!pending || !pendingGrant;
    label.hidden=requestTitle.hidden=requestIcon.hidden=!pending;
    bar.contentView.needsDisplay=YES;
    if(pending){
        toolsRow.hidden=YES;
        [bar orderFrontRegardless];
    } else {
        [bar setFrame:resting display:YES];
        resizeBar();
    }
}
static void decide(BOOL allow) {
    if (!pending) return;
    [expiry invalidate]; expiry=nil;
    [highlight orderOut:nil];
    status=allow?(performAction(pending)?Done:Failed):Denied;
    pending=nil;pendingGrant=0; label.toolTip=nil;label.stringValue=@"";requestTitle.stringValue=@"";
    refresh();
}
static void interruptDrive(void) {
    decide(NO); clearInk(); [pointerPanel orderOut:nil];
    queued=nil;displayCaption(@"");updateButtons();
    blocked=YES; interruptPending=YES; status=Interrupted;
}
static void pauseDrive(void) { stopSensor();paused=YES; interruptDrive(); status=Paused; refresh(); }
static void closeDrive(void) {
    if (!session) return;
    stopSensor();
    decide(NO);
    if (globalMonitor) [NSEvent removeMonitor:globalMonitor];
    if (localMonitor) [NSEvent removeMonitor:localMonitor];
    NSNotificationCenter *center=NSWorkspace.sharedWorkspace.notificationCenter;
    if (sleepObserver) [center removeObserver:sleepObserver];
    if (switchObserver) [center removeObserver:switchObserver];
    sleepObserver=switchObserver=nil;
    globalMonitor=localMonitor=nil;
    [bar orderOut:nil]; [highlight orderOut:nil];
    clearInk(); [pointerPanel orderOut:nil]; pointerPanel=nil;
    discardControls();penButton=muteButton=nil;
    bar=highlight=nil; label=requestTitle=nil;requestIcon=nil; allowButton=deny=alwaysButton=nil; target=nil;grantAccount=nil;callGrants=0;
    session=nil; status=Stopped;
}
static NSPanel *panel(NSRect r);
@interface SharksBar : NSObject
@end
@implementation SharksBar
+ (void)confirm:(id)sender {
    int grant=pendingGrant & CallControls;
    if(grant && category(pending[@"name"],pending[@"args"])!=grant){decide(NO);return;}
    decide(YES);
    if(status==Done)callGrants|=grant;
}
+ (void)always:(id)sender {
    if (!pending || !pendingGrant || !grantAccount.length) return;
    int grant=pendingGrant;
    if(category(pending[@"name"],pending[@"args"])!=grant){decide(NO);return;}
    decide(YES);
    if(status==Done) storeFlags(grantAccount,grantFlags(grantAccount)|grant);
}
+ (void)reject:(id)sender { decide(NO); }
+ (void)stop:(id)sender { closeDrive(); }
+ (void)toggle:(id)sender { if (paused) { paused=NO; blocked=NO;startSensor(selected,bar.windowNumber);refresh(); } else pauseDrive(); }
+ (void)mute:(id)sender { mutePending=YES; }
+ (void)draw:(id)sender {
    if (!inkPanel) {
        if (pending) return;
        inkPanel=panel(appKitFrame);
        inkPanel.contentView=[[SharksInk alloc] initWithFrame:inkPanel.contentView.bounds];
        inkPanel.backgroundColor=[NSColor.blackColor colorWithAlphaComponent:0.01];
        inkPanel.level=bar.level-1;
        [inkPanel orderFrontRegardless];

    } else if (!inkPanel.ignoresMouseEvents) {
        inkPanel.ignoresMouseEvents=YES;
    } else inkPanel.ignoresMouseEvents=NO;
    toolsOpen=YES;resizeBar();
}
@end

static void installApproval(void) {
    requestIcon=[[NSImageView alloc] initWithFrame:NSZeroRect];
    requestIcon.contentTintColor=NSColor.systemBlueColor;
    requestTitle=[NSTextField labelWithString:@""];
    requestTitle.font=[NSFont systemFontOfSize:13 weight:NSFontWeightSemibold];
    requestTitle.lineBreakMode=NSLineBreakByTruncatingMiddle;
    label=[NSTextField wrappingLabelWithString:@""];
    label.font=[NSFont systemFontOfSize:12];
    label.textColor=NSColor.secondaryLabelColor;
    label.lineBreakMode=NSLineBreakByCharWrapping;
    label.maximumNumberOfLines=0;
    deny=[SharksDecisionButton buttonWithTitle:tr(@"拒绝",@"Deny") target:SharksBar.class action:@selector(reject:)];
    allowButton=[SharksDecisionButton buttonWithTitle:tr(@"允许一次",@"Allow once") target:SharksBar.class action:@selector(confirm:)];
    alwaysButton=[SharksDecisionButton buttonWithTitle:tr(@"始终允许",@"Always allow") target:SharksBar.class action:@selector(always:)];
    deny.bordered=allowButton.bordered=alwaysButton.bordered=NO;
    for (NSView *v in @[requestIcon,requestTitle,label,deny,allowButton,alwaysButton]) {
        v.hidden=YES;
        [bar.contentView addSubview:v];
    }
}
static NSPanel *panel(NSRect r) {
    NSPanel *p=[[SharksPanel alloc] initWithContentRect:r styleMask:NSWindowStyleMaskBorderless|NSWindowStyleMaskNonactivatingPanel backing:NSBackingStoreBuffered defer:NO];
    p.hidesOnDeactivate=NO;
    p.level=NSStatusWindowLevel;
    p.collectionBehavior=NSWindowCollectionBehaviorCanJoinAllSpaces|NSWindowCollectionBehaviorFullScreenAuxiliary;
    p.sharingType=NSWindowSharingNone;
    p.opaque=NO; p.backgroundColor=NSColor.clearColor;
    p.contentView.wantsLayer=YES;
    return p;
}
static void observe(NSEvent *event) {
    if (!session || event.type!=NSEventTypeKeyDown || event.isARepeat) return;
    CGEventRef cg=event.CGEvent;
    if (cg && CGEventGetIntegerValueField(cg,kCGEventSourceUserData)==marker) return;
    NSEventModifierFlags mods=event.modifierFlags & (NSEventModifierFlagOption|NSEventModifierFlagControl|NSEventModifierFlagCommand|NSEventModifierFlagShift);
    if (mods==NSEventModifierFlagControl && event.keyCode==49) { [SharksBar toggle:nil]; return; }
    if (mods==NSEventModifierFlagOption && event.keyCode==49 && !pending) {
        if (bar.isVisible) [bar orderOut:nil]; else [bar orderFrontRegardless];
        return;
    }
    if (mods==NSEventModifierFlagOption && event.keyCode==2 && !pending) {
        [bar orderFrontRegardless]; [SharksBar draw:nil]; return;
    }
    if (event.keyCode!=53) return;
    NSTimeInterval now=event.timestamp;
    if (lastEscape>0 && now-lastEscape<=0.45) { closeDrive(); return; }
    lastEscape=now;
    if (!busy && !pending && (inkPanel||highlight.isVisible||captionPanel.isVisible)) { clearInk();displayCaption(@"");updateButtons();return; }
    interruptDrive();
}
static NSScreen *underMouse(void) {
    NSPoint p=NSEvent.mouseLocation;
    for (NSScreen *s in NSScreen.screens) if (NSPointInRect(p,s.frame)) return s;
    return nil;
}
static void switchDisplay(NSScreen *s) {
    if (!s) return;
    CGDirectDisplayID next=[s.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
    if (next==selected) return;
    selected=next; screen=CGDisplayBounds(next); appKitFrame=s.frame;
    resting=NSMakeRect(NSMidX(s.visibleFrame)-322,NSMaxY(s.visibleFrame)-58,644,46);
    clearInk(); [pointerPanel orderOut:nil]; refresh();
    displayRevision++;displayChanged=YES;
    startSensor(selected,bar.windowNumber);
}
static void followMouse(void) {
    if (following && !paused && !pending && !(inkPanel && !inkPanel.ignoresMouseEvents)) switchDisplay(underMouse());
}
static int begin(NSString *key, BOOL zh, CGDirectDisplayID display) {
    if (session) return -1;
    following=display==0;
    NSScreen *s=following?underMouse():findDisplay(display);
    if (!s || !CGPreflightScreenCaptureAccess()) return -1;
    display=[s.deviceDescription[@"NSScreenNumber"] unsignedIntValue];
    displayRevision=1;lastEscape=0; interruptPending=mutePending=blocked=displayChanged=NO;
    if (!AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)@{(__bridge NSString *)kAXTrustedCheckOptionPrompt:@YES})) return -2;
    chinese=zh; session=key; paused=NO; status=Done;
    selected=display;
    screen=CGDisplayBounds(display);
    appKitFrame=s.frame;
    NSRect visible=s.visibleFrame;
    bar=panel(NSMakeRect(NSMidX(visible)-322,NSMaxY(visible)-64,644,52));
    resting=bar.frame;
    bar.movableByWindowBackground=YES;
    bar.hasShadow=YES;
    installControls(SharksBar.class);
    installApproval();
    highlight=panel(NSMakeRect(0,0,1,1));
    highlight.ignoresMouseEvents=YES;
    highlight.contentView.layer.borderColor=NSColor.systemBlueColor.CGColor;
    highlight.contentView.layer.borderWidth=3;
    highlight.contentView.layer.cornerRadius=6;
    pointerPanel=panel(NSMakeRect(0,0,16,16));
    pointerPanel.contentView=[[SharksPointer alloc] initWithFrame:pointerPanel.contentView.bounds];
    pointerPanel.ignoresMouseEvents=YES;
    NSEventMask mask=NSEventMaskKeyDown;
    globalMonitor=[NSEvent addGlobalMonitorForEventsMatchingMask:mask handler:^(NSEvent *e){ observe(e); }];
    localMonitor=[NSEvent addLocalMonitorForEventsMatchingMask:mask handler:^NSEvent *(NSEvent *e){ observe(e); return e; }];
    if (!globalMonitor || !localMonitor) { closeDrive(); return -2; }
    NSNotificationCenter *center=NSWorkspace.sharedWorkspace.notificationCenter;
    void (^stop)(NSNotification *)=^(NSNotification *note){ (void)note; closeDrive(); };
    sleepObserver=[center addObserverForName:NSWorkspaceScreensDidSleepNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:stop];
    switchObserver=[center addObserverForName:NSWorkspaceSessionDidResignActiveNotification object:nil queue:NSOperationQueue.mainQueue usingBlock:stop];
    refresh(); [bar orderFrontRegardless];
    startSensor(selected,bar.windowNumber);
    return status;
}

static void presentRequest(NSDictionary *request, NSRect area, int grant);
static void submit(NSDictionary *request) {
    if (paused) { status=Paused; return; }
    if (blocked) { status=Interrupted; return; }
    if(request[@"launchError"]){status=[request[@"launchError"] intValue];return;}
    if (pending || !validDisplay()) { status=Failed; return; }
    if (inkPanel && !inkPanel.ignoresMouseEvents) { status=Paused; return; }
    followMouse();
    NSString *name=request[@"name"];
    NSDictionary *a=request[@"args"];
    target=NSWorkspace.sharedWorkspace.frontmostApplication;
    if (displayChanged && ![name isEqual:@"computer_open"]) {status=WrongDisplay; return;}
    int grant=category(name,a);
    BOOL automatic=[@[@"computer_move",@"computer_scroll",@"computer_draw",@"computer_mark",@"computer_clear"] containsObject:name];
    if (automatic || (grant & (callGrants|grantFlags(grantAccount)))) {
        status=performAction(request)?Done:Failed;
        return;
    }
    presentRequest(request,findDisplay(selected).visibleFrame,grant);
}
static void presentRequest(NSDictionary *request,NSRect area,int grant) {
    NSString *name=request[@"name"];
    NSDictionary *a=request[@"args"];
    [highlight orderOut:nil];
    NSDictionary *verbs=@{@"computer_open":tr(@"打开应用",@"Open app"),@"computer_url":tr(@"打开网页",@"Open website"),@"computer_type":tr(@"输入文字",@"Type text"),
        @"computer_key":tr(@"按键",@"Press key"),@"computer_click":tr(@"点击",@"Click"),@"computer_drag":tr(@"拖动",@"Drag")};
    NSString *verb=verbs[name] ?: name;
    pendingGrant=grantAccount.length?grant:0;
    BOOL mouseScope=pendingGrant==MouseControl;
    BOOL keyboardScope=pendingGrant==KeyboardControl;
    allowButton.title=(mouseScope||keyboardScope)?tr(@"本次通话允许",@"Allow for call"):tr(@"允许一次",@"Allow once");
    alwaysButton.toolTip=grantTitle(pendingGrant);
    alwaysButton.accessibilityHelp=grantTitle(pendingGrant);
    BOOL website=[name isEqual:@"computer_url"];
    NSString *appName=website?tr(@"默认浏览器",@"Default browser"):(target.localizedName ?: @"Sharks Live");
    requestTitle.stringValue=mouseScope?tr(@"鼠标操作 · 单击、双击、右键和拖拽",@"Mouse · Click, double-click, right-click and drag"):
        keyboardScope?tr(@"键盘操作 · 文字输入和快捷键",@"Keyboard · Typing and shortcuts"):
        [NSString stringWithFormat:@"%@ · %@",verb,appName];
    if ([name isEqual:@"computer_open"]) requestTitle.stringValue=grant?verb:tr(@"打开应用 · 需单独确认",@"Open app · Requires confirmation");
    NSString *symbol=[name isEqual:@"computer_open"]?@"app":website?@"globe":a[@"x"]?@"cursorarrow.click":@"keyboard";
    requestIcon.image=[[NSImage imageWithSystemSymbolName:symbol accessibilityDescription:verb]
        imageWithSymbolConfiguration:[NSImageSymbolConfiguration configurationWithPointSize:16 weight:NSFontWeightMedium]];
    NSMutableString *description=[NSMutableString string];
    if(keyboardScope)[description appendFormat:@"%@ · %@ ",appName,verb];
    if (a[@"x"]) {
        if(mouseScope)[description appendFormat:@"%@ · %@ ",appName,verb];
        CGPoint p=point(a,@"");
        NSDictionary *buttons=@{@"left":tr(@"左键",@"Left click"),@"right":tr(@"右键",@"Right click"),@"double":tr(@"双击",@"Double click")};
        [description appendFormat:@"%@(%g, %g)",a[@"button"]?[buttons[a[@"button"]] stringByAppendingString:@" "]:@"",p.x,p.y];
        showRect(CGPointMake(p.x-12,p.y-12),CGPointMake(p.x+12,p.y+12));
        if (a[@"x2"]) {
            CGPoint q=point(a,@"2");
            [description appendFormat:@" → (%g, %g)",q.x,q.y];
        }
    } else if ([name isEqual:@"computer_open"]) [description appendString:a[@"app"]];
    else [description appendString:a[@"url"] ?: a[@"text"] ?: a[@"key"] ?: @""];
    label.stringValue=description;
    label.toolTip=description;
    // Keep the full target readable. Long requests use the full width and a separate action row.
    CGFloat width=MIN(644,NSWidth(area)-20);
    CGFloat compactWidth=width-252-(pendingGrant?116:0);
    BOOL stacked=width<520 || compactWidth<240 || requestTitle.intrinsicContentSize.width>compactWidth || [label.cell cellSizeForBounds:NSMakeRect(0,0,compactWidth,1000)].height>22;
    CGFloat textWidth=stacked?width-72:compactWidth;
    CGFloat height=ceil([label.cell cellSizeForBounds:NSMakeRect(0,0,textWidth,1000)].height)+2;
    CGFloat h=MAX(64,45+height)+(stacked?38:0);
    NSRect frame=NSMakeRect(round(NSMidX(area)-width/2),NSMaxY(area)-h-12,width,h);
    [bar setFrame:frame display:YES];
    requestIcon.frame=NSMakeRect(18,h-44,24,24);
    requestTitle.frame=NSMakeRect(56,h-30,textWidth,18);
    label.frame=NSMakeRect(56,h-33-height,textWidth,height);
    CGFloat y=stacked?9:floor((h-32)/2);
    deny.frame=NSMakeRect(width-188-(pendingGrant?116:0),y,68,32);
    alwaysButton.frame=NSMakeRect(width-228,y,108,32);
    allowButton.frame=NSMakeRect(width-112,y,100,32);
    pending=request; status=Waiting; refresh();
    expiry=[NSTimer scheduledTimerWithTimeInterval:18 repeats:NO block:^(NSTimer *t){ if(t==expiry) {decide(NO);status=TimedOut;} }];
}

// Rust sends only requests received directly from its own isolated child process.
int sharks_drive(const char *keyBytes, const char *operation, const char *payload) {
    // Directory lookups run on the Runtime reader, before entering AppKit.
    NSDictionary *action=nil;
    if (!strcmp(operation,"action")) {
        NSData *json=[NSData dataWithBytes:payload length:strlen(payload)];
        NSDictionary *input=[NSJSONSerialization JSONObjectWithData:json options:0 error:nil];
        if (![input isKindOfClass:NSDictionary.class])return Denied;
        action=prepareLaunch(input);
    }
    __block int result=Stopped;
    void (^work)(void)=^{
        NSString *key=[NSString stringWithUTF8String:keyBytes];
        if (!strcmp(operation,"preferences")) {result=preferences(key,[NSString stringWithUTF8String:payload]);return;}
        if (!strcmp(operation,"begin")) {
            char *suffix=NULL;
            CGDirectDisplayID display=(CGDirectDisplayID)strtoul(payload+1,&suffix,10);
            if(!suffix || *suffix!=':'){result=-1;return;}
            result=begin(key,payload[0]=='z',display);
            if(result==Done)grantAccount=[NSString stringWithUTF8String:suffix+1];
            return;
        }
        if (![session isEqual:key]) return;
        if (!strcmp(operation,"end")) { closeDrive(); return; }
        if (!validDisplay()) { result=AXIsProcessTrusted() && CGPreflightScreenCaptureAccess()?WrongDisplay:PermissionLost; closeDrive(); return; }
        if (!strcmp(operation,"signals")) {
            followMouse();
            result=16 | (interruptPending?1:0) | (mutePending?2:0) | (paused?4:0) | (displayChanged?8:0);
            if (sensor.failed) {result|=32;sensor.failed=NO;}
            if(!voiceOutput)result|=64;
            if(queued)result|=128;
            if(analysisChanged){result|=1<<22; if (analysisEnabled) result|=1<<23;analysisChanged=NO;}
            result|=(sensor.changes<<8);
            sensor.changes=0;
            interruptPending=mutePending=NO;
            return;
        }
        if (!strcmp(operation,"seen") && strtoul(payload,NULL,10)==displayRevision) displayChanged=NO;
        if (!strcmp(operation,"discard") && pending) { decide(NO); status=Interrupted; }
        if (!strcmp(operation,"cancel")) { interruptDrive(); interruptPending=NO; }
        if (!strcmp(operation,"speech") && !paused) blocked=NO;
        if (!strcmp(operation,"muted") || !strcmp(operation,"unmuted")) {liveMuted=!strcmp(operation,"muted"); updateButtons();}
        if (!strcmp(operation,"working")) {busy=payload[0]=='1';updateButtons();}
        if (!strcmp(operation,"analysis")) analysisEnabled=payload[0]=='1';
        if (!strcmp(operation,"caption")) displayCaption([NSString stringWithUTF8String:payload]);
        if (!strcmp(operation,"show")) [bar orderFrontRegardless];
        if(action)submit(action);
        result=status;
    };
    if (NSThread.isMainThread) work(); else dispatch_sync(dispatch_get_main_queue(),work);
    return result;
}

// Status reads never start an audio stream, capture pixels or trigger a prompt.
#import <AVFoundation/AVFoundation.h>
int sharks_permissions(int request) {
    __block int result=0;
    void (^work)(void)=^{
        AVAuthorizationStatus mic=[AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio];
        if (request==1 && mic==AVAuthorizationStatusNotDetermined) {
            [AVCaptureDevice requestAccessForMediaType:AVMediaTypeAudio completionHandler:^(BOOL granted){ (void)granted; }];
        } else if (request>=1 && request<=3) {
            if (request==2 && !CGPreflightScreenCaptureAccess()) CGRequestScreenCaptureAccess();
            if (request==3 && !AXIsProcessTrusted())
                AXIsProcessTrustedWithOptions((__bridge CFDictionaryRef)@{(__bridge NSString *)kAXTrustedCheckOptionPrompt:@YES});
            NSArray *panes=@[@"Privacy_Microphone",@"Privacy_ScreenCapture",@"Privacy_Accessibility"];
            NSString *url=[@"x-apple.systempreferences:com.apple.preference.security?" stringByAppendingString:panes[request-1]];
            if (![NSWorkspace.sharedWorkspace openURL:[NSURL URLWithString:url]]) { result=-1; return; }
        }
        if ([AVCaptureDevice authorizationStatusForMediaType:AVMediaTypeAudio]==AVAuthorizationStatusAuthorized) result|=1;
        if (CGPreflightScreenCaptureAccess()) result|=2;
        if (AXIsProcessTrusted()) result|=4;

    };
    if (NSThread.isMainThread) work(); else dispatch_sync(dispatch_get_main_queue(),work);
    return result;
}

// Returned strings are copied into Rust and freed by sharks_free.
void sharks_free(char *s) { free(s); }
char *sharks_displays(void) {
    __block char *result=NULL;
    dispatch_sync(dispatch_get_main_queue(), ^{
        NSMutableArray *items=[NSMutableArray array];
        for (NSScreen *s in NSScreen.screens) {
            NSNumber *number=s.deviceDescription[@"NSScreenNumber"];
            [items addObject:@{@"id":number,@"name":s.localizedName,@"width":@(s.frame.size.width),
                               @"height":@(s.frame.size.height),@"primary":@(number.unsignedIntValue==CGMainDisplayID())}];
        }
        NSData *data=[NSJSONSerialization dataWithJSONObject:items options:0 error:nil];
        if (data) result=strdup([[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding].UTF8String);
    });
    return result;
}

// Called from a blocking worker only. Never fall back to a different screen.
char *sharks_frame(const char *keyBytes) {
    @autoreleasepool {
        NSString *key=[NSString stringWithUTF8String:keyBytes];
        __block CGDirectDisplayID display=0;
        __block NSInteger toolbar=0,cursor=0,caption=0;
        __block NSUInteger revision=0;
        dispatch_sync(dispatch_get_main_queue(), ^{
            if ([key isEqual:session] && !paused && !blocked && validDisplay()) {
                display=selected;revision=displayRevision;
                toolbar=bar.windowNumber; cursor=pointerPanel.windowNumber;caption=captionPanel.windowNumber;
            }
        });
        if (!display) return NULL;
        dispatch_semaphore_t done=dispatch_semaphore_create(0);
        __block NSString *jpeg=nil;
        [SCShareableContent getShareableContentExcludingDesktopWindows:NO onScreenWindowsOnly:YES
            completionHandler:^(SCShareableContent *content,NSError *error) {
            SCDisplay *match=nil;
            for (SCDisplay *d in content.displays) if (d.displayID==display) match=d;
            if (error || !match) { dispatch_semaphore_signal(done); return; }
            NSMutableArray *exclude=[NSMutableArray array];
            for (SCWindow *w in content.windows) if (w.windowID==toolbar || w.windowID==cursor || w.windowID==caption) [exclude addObject:w];
            SCContentFilter *filter=[[SCContentFilter alloc] initWithDisplay:match excludingWindows:exclude];
            SCStreamConfiguration *config=[SCStreamConfiguration new];
            double scale=MIN(1.0,1280.0/MAX(match.width,match.height));
            config.width=MAX(1,round(match.width*scale));
            config.height=MAX(1,round(match.height*scale));
            config.showsCursor=NO;
            [SCScreenshotManager captureImageWithFilter:filter configuration:config
                completionHandler:^(CGImageRef image,NSError *failure) {
                if (image && !failure) {
                    NSBitmapImageRep *bitmap=[[NSBitmapImageRep alloc] initWithCGImage:image];
                    NSData *data=[bitmap representationUsingType:NSBitmapImageFileTypeJPEG
                        properties:@{NSImageCompressionFactor:@0.76}];
                    jpeg=[data base64EncodedStringWithOptions:0];
                }
                dispatch_semaphore_signal(done);
            }];
        }];
        if (dispatch_semaphore_wait(done,dispatch_time(DISPATCH_TIME_NOW,4*NSEC_PER_SEC))) return NULL;
        __block BOOL valid=NO;
        dispatch_sync(dispatch_get_main_queue(), ^{
            valid=[session isEqual:key] && !paused && !blocked && selected==display && revision==displayRevision && validDisplay();
        });
        if (!valid) return strdup("changed");
        return jpeg.length ? strdup([[NSString stringWithFormat:@"%lu:",(unsigned long)revision] stringByAppendingString:jpeg].UTF8String) : NULL;
    }
}
