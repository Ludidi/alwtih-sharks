// Included by drive.m. All methods run on the AppKit thread.
static NSPanel *pointerPanel, *inkPanel;
static NSButton *penButton,*muteButton;
static BOOL following, interruptPending, mutePending, blocked, displayChanged;
static NSTimeInterval lastEscape;
static NSUInteger pointerVersion,displayRevision;
static const int Failed=4, Paused=5, Interrupted=6, TimedOut=7, WrongDisplay=8, PermissionLost=9;

static BOOL markerPen;
static NSUInteger colorIndex;
static NSColor *inkColor(void) {
    return @[NSColor.systemBlueColor,NSColor.systemYellowColor,NSColor.systemRedColor,NSColor.systemGreenColor,NSColor.systemPurpleColor,NSColor.whiteColor][colorIndex%6];
}
@interface SharksInk : NSView
@property(strong) NSMutableArray<NSBezierPath *> *paths;
@property(strong) NSMutableArray<NSColor *> *colors;
@end
@implementation SharksInk
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
- (void)mark:(NSString *)shape from:(NSPoint)p to:(NSPoint)q {
    if (!self.paths) {self.paths=[NSMutableArray array]; self.colors=[NSMutableArray array];}
    NSRect box=NSMakeRect(MIN(p.x,q.x),MIN(p.y,q.y),MAX(5,fabs(q.x-p.x)),MAX(5,fabs(q.y-p.y)));
    NSBezierPath *path=[NSBezierPath bezierPath];
    if ([shape isEqual:@"ellipse"]) path=[NSBezierPath bezierPathWithOvalInRect:box];
    else {
        [path moveToPoint:p]; [path lineToPoint:q];
        if ([shape isEqual:@"arrow"]) {
            CGFloat angle=atan2(q.y-p.y,q.x-p.x);
            for(int sign=-1;sign<=1;sign+=2) {
                [path moveToPoint:q]; [path lineToPoint:NSMakePoint(q.x-16*cos(angle+sign*0.5),q.y-16*sin(angle+sign*0.5))];
            }
        }
    }
    BOOL bold=[shape isEqual:@"highlight"];
    path.lineWidth=bold?16:3;
    path.lineCapStyle=NSLineCapStyleRound;
    [self.paths addObject:path];[self.colors addObject:[inkColor() colorWithAlphaComponent:bold?0.38:1]];
    self.needsDisplay=YES;
}
- (void)mouseDown:(NSEvent *)event {
    if (!self.paths) { self.paths=[NSMutableArray array]; self.colors=[NSMutableArray array]; }
    NSBezierPath *path=[NSBezierPath bezierPath];
    path.lineWidth=markerPen?16:3;path.lineCapStyle=NSLineCapStyleRound;
    [self.paths addObject:path];
    [self.colors addObject:[inkColor() colorWithAlphaComponent:markerPen?0.38:1]];
    [path moveToPoint:event.locationInWindow];
}
- (void)mouseDragged:(NSEvent *)event {
    [self.paths.lastObject lineToPoint:event.locationInWindow];
    self.needsDisplay=YES;
}
- (void)drawRect:(NSRect)dirty {
    for(NSUInteger i=0;i<self.paths.count;i++){
        [self.colors[i] setStroke];[self.paths[i] stroke];
    }
}
@end

static void clearInk(void) {
    [highlight orderOut:nil];
    [inkPanel orderOut:nil];
    inkPanel=nil;

}
@interface SharksPointer:NSView
@property BOOL clicking;
@end
@implementation SharksPointer
- (void)drawRect:(NSRect)dirty {
    if(self.clicking) {
        NSBezierPath *ring=[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(2,14,36,36)];
        [[NSColor.systemBlueColor colorWithAlphaComponent:0.22] setFill];[ring fill];
        [NSColor.systemBlueColor setStroke];ring.lineWidth=2;[ring stroke];
    }
    NSBezierPath *arrow=[NSBezierPath bezierPath];
    [arrow moveToPoint:NSMakePoint(20,32)];[arrow lineToPoint:NSMakePoint(23,8)];
    [arrow lineToPoint:NSMakePoint(29,15)];[arrow lineToPoint:NSMakePoint(41,16)];
    [arrow closePath];[NSColor.systemBlueColor setFill];[arrow fill];[NSColor.whiteColor setStroke];
    arrow.lineWidth=1.5;[arrow stroke];
    NSRect badge=NSMakeRect(31,1,21,13);
    [NSColor.systemBlueColor setFill];[[NSBezierPath bezierPathWithRoundedRect:badge xRadius:5 yRadius:5] fill];
    [@"AI" drawAtPoint:NSMakePoint(36,1) withAttributes:@{NSFontAttributeName:[NSFont boldSystemFontOfSize:10],NSForegroundColorAttributeName:NSColor.whiteColor}];
}
@end
static void indicate(CGPoint p, BOOL click) {
    NSUInteger generation=++pointerVersion;
    NSPoint c=cocoa(p);
    [pointerPanel setFrame:NSMakeRect(c.x-20,c.y-32,54,52) display:YES];
    SharksPointer *view=(SharksPointer *)pointerPanel.contentView;
    view.clicking=click;view.needsDisplay=YES;
    pointerPanel.alphaValue=1;
    [pointerPanel orderFrontRegardless];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,420*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        if(generation==pointerVersion){view.clicking=NO;view.needsDisplay=YES;}
    });
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,3400*NSEC_PER_MSEC),dispatch_get_main_queue(),^{
        if(generation==pointerVersion)[pointerPanel orderOut:nil];
    });
}
static NSString *axText(AXUIElementRef element, CFStringRef attribute) {
    CFTypeRef value=NULL;
    if (!element || AXUIElementCopyAttributeValue(element,attribute,&value)!=kAXErrorSuccess) return @"";
    id result=CFBridgingRelease(value);
    return [result isKindOfClass:NSString.class]?result:@"";
}
