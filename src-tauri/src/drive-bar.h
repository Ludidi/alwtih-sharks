// A nonactivating panel keeps the user's frontmost app as the command target.
@interface SharksPanel : NSPanel
@end
@implementation SharksPanel
- (BOOL)canBecomeKeyWindow { return self==bar; }
@end
static NSPanel *captionPanel;
static NSTextField *draft, *captionText;
static NSButton *speakerButton,*sendButton,*phaseButton,*brush,*swatch,*drawMode;
static NSArray<NSView *> *normalControls;
static NSView *toolsRow;
static NSMutableArray<NSString *> *recent;
static NSString *queued;
static BOOL voiceOutput, showCaptions, busy, liveMuted, toolsOpen, analysisEnabled, analysisChanged;
static NSUInteger captionRevision;
static void refresh(void);
static void switchDisplay(NSScreen *s);
static NSScreen *underMouse(void);
static void interruptDrive(void);
static NSPanel *panel(NSRect rect);
// Draw in the current appearance so the panel follows system theme changes.
static NSColor *phaseColor(void) {
    BOOL dark=[[NSAppearance.currentDrawingAppearance bestMatchFromAppearancesWithNames:@[NSAppearanceNameAqua,NSAppearanceNameDarkAqua]] isEqual:NSAppearanceNameDarkAqua];
    if (paused || liveMuted) return NSColor.secondaryLabelColor;
    if (busy) return NSColor.systemBlueColor;
    return dark ? NSColor.systemMintColor : [NSColor colorWithSRGBRed:0.02 green:0.45 blue:0.32 alpha:1];
}
@interface SharksBarSurface:NSView
@end
@implementation SharksBarSurface
- (BOOL)mouseDownCanMoveWindow {return YES;}
- (void)viewDidChangeEffectiveAppearance { [super viewDidChangeEffectiveAppearance];self.needsDisplay=YES; }
- (void)drawRect:(NSRect)dirty {
    NSRect bounds=self.bounds;
    CGFloat radius=pending?15:18;
    NSBezierPath *surface=[NSBezierPath bezierPathWithRoundedRect:NSInsetRect(bounds,0.5,0.5) xRadius:radius yRadius:radius];
    [NSColor.windowBackgroundColor setFill];[surface fill];
    [[NSColor.labelColor colorWithAlphaComponent:0.10] setStroke];[surface stroke];
    if (pending) {
        [[NSColor.systemBlueColor colorWithAlphaComponent:0.10] setFill];
        [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(14,NSHeight(bounds)-48,32,32) xRadius:10 yRadius:10] fill];
        return;
    }
    CGFloat y=NSHeight(bounds)-52;
    [[phaseColor() colorWithAlphaComponent:0.10] setFill];
    [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(29,y+11,88,30) xRadius:15 yRadius:15] fill];
    [[NSColor.labelColor colorWithAlphaComponent:0.13] setFill];
    NSRectFillUsingOperation(NSMakeRect(389,y+17,0.5,18),NSCompositingOperationSourceOver);
    NSRectFillUsingOperation(NSMakeRect(565,y+17,0.5,18),NSCompositingOperationSourceOver);
    if (toolsOpen) NSRectFillUsingOperation(NSMakeRect(16,42,NSWidth(bounds)-32,0.5),NSCompositingOperationSourceOver);
}
@end
// Nonactivating panels use the inactive system bezel even for colored buttons.
// Keep native button hit testing, focus and accessibility, and draw the two states explicitly.
@interface SharksDecisionButton:NSButton
@end
@implementation SharksDecisionButton
- (void)drawRect:(NSRect)dirty {
    BOOL primary=self==allowButton;
    BOOL pressed=self.cell.isHighlighted;
    NSColor *color=primary?[NSColor colorWithSRGBRed:0.08 green:0.39 blue:0.89 alpha:1]
                           :[NSColor.labelColor colorWithAlphaComponent:0.075];
    if(pressed) color=primary?[color shadowWithLevel:0.16]:[NSColor.labelColor colorWithAlphaComponent:0.15];
    [color setFill];
    [[NSBezierPath bezierPathWithRoundedRect:NSInsetRect(self.bounds,0,1) xRadius:9 yRadius:9] fill];
    NSDictionary *style=@{NSFontAttributeName:[NSFont systemFontOfSize:13 weight:NSFontWeightMedium],
                          NSForegroundColorAttributeName:primary?NSColor.whiteColor:NSColor.labelColor};
    NSSize size=[self.title sizeWithAttributes:style];
    [self.title drawAtPoint:NSMakePoint(round((NSWidth(self.bounds)-size.width)/2),round((NSHeight(self.bounds)-size.height)/2))
            withAttributes:style];
}
@end
static void displayCaption(NSString *text) {
    NSUInteger version=++captionRevision;
    if (!showCaptions || !text.length || !session) { [captionPanel orderOut:nil]; return; }
    if (!captionPanel) {
        captionPanel=panel(NSMakeRect(0,0,540,70));
        captionPanel.ignoresMouseEvents=YES;
        captionPanel.contentView.layer.backgroundColor=[NSColor.blackColor colorWithAlphaComponent:0.8].CGColor;
        captionPanel.contentView.layer.cornerRadius=14;
        captionText=[NSTextField wrappingLabelWithString:@""];
        captionText.textColor=NSColor.whiteColor;
        captionText.font=[NSFont systemFontOfSize:15 weight:NSFontWeightMedium];
        captionText.maximumNumberOfLines=2;
        captionText.alignment=NSTextAlignmentCenter;
        captionText.frame=NSMakeRect(14,10,512,46);
        [captionPanel.contentView addSubview:captionText];
    }
    NSRect area=findDisplay(selected).visibleFrame;
    CGFloat maxWidth=MIN(540,NSWidth(area)-60);
    NSDictionary *attributes=@{NSFontAttributeName:captionText.font};
    NSString *line=[[text componentsSeparatedByCharactersInSet:NSCharacterSet.newlineCharacterSet] componentsJoinedByString:@" "];
    CGFloat width=MIN(maxWidth,MAX(96,ceil([line sizeWithAttributes:attributes].width)+8));
    // Keep the most recent complete graphemes when a streaming answer spans more than two lines.
    while (line.length && [line boundingRectWithSize:NSMakeSize(width-6,CGFLOAT_MAX) options:NSStringDrawingUsesLineFragmentOrigin attributes:attributes].size.height>39) {
        line=[line substringFromIndex:NSMaxRange([line rangeOfComposedCharacterSequenceAtIndex:0])];
    }
    captionText.stringValue=line;
    CGFloat height=ceil([captionText.cell cellSizeForBounds:NSMakeRect(0,0,width,100)].height)+2;
    [captionPanel setFrame:NSMakeRect(round(NSMidX(area)-(width+32)/2),NSMinY(area)+32,width+32,height+20) display:YES];
    captionText.frame=NSMakeRect(16,10,width,height);
    [captionPanel orderFrontRegardless];
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW,6*NSEC_PER_SEC),dispatch_get_main_queue(),^{
        if(version==captionRevision) [captionPanel orderOut:nil];
    });
}
static void updateButtons(void) {
    BOOL hasText=draft.stringValue.length>0;
    sendButton.enabled=hasText || busy;
    sendButton.image=[NSImage imageWithSystemSymbolName:busy&&!hasText?@"stop.circle.fill":@"arrow.up.circle.fill" accessibilityDescription:nil];
    sendButton.contentTintColor=busy&&!hasText?NSColor.systemRedColor:NSColor.systemBlueColor;
    sendButton.toolTip=busy&&!hasText?tr(@"中断任务 (Esc)",@"Interrupt (Esc)"):tr(@"发送 (↩)",@"Send (↩)");
    phaseButton.title=paused?tr(@"已暂停",@"Paused"):busy?tr(@"执行中",@"Working"):liveMuted?tr(@"已静音",@"Muted"):tr(@"共享中",@"Live");
    [bar.effectiveAppearance performAsCurrentDrawingAppearance:^{ phaseButton.contentTintColor=phaseColor(); }];
    bar.contentView.needsDisplay=YES;
    phaseButton.image=[NSImage imageWithSystemSymbolName:paused?@"pause.circle.fill":@"waveform" accessibilityDescription:nil];
    muteButton.image=[NSImage imageWithSystemSymbolName:liveMuted?@"mic.slash":@"mic" accessibilityDescription:nil];
    speakerButton.image=[NSImage imageWithSystemSymbolName:voiceOutput?@"speaker.wave.2":@"speaker.slash" accessibilityDescription:nil];
    penButton.contentTintColor=toolsOpen?NSColor.systemBlueColor:NSColor.labelColor;
    drawMode.title=inkPanel && !inkPanel.ignoresMouseEvents?tr(@"完成",@"Done"):tr(@"绘制",@"Draw");
    brush.title=markerPen?tr(@"荧光笔",@"Marker"):tr(@"画笔",@"Pen");
    swatch.contentTintColor=inkColor();
}
static void resizeBar(void){
    if (!bar || pending) return;
    NSRect r=bar.frame;
    r.origin.y=NSMaxY(r)-52;
    r.size.height=52;
    resting=r;
    if(toolsOpen){r.origin.y-=42;r.size.height+=42;}
    NSRect bounds=findDisplay(selected).visibleFrame;
    r.origin.y=MAX(NSMinY(bounds),MIN(r.origin.y,NSMaxY(bounds)-r.size.height));
    [bar setFrame:r display:YES];
    for(NSView *v in normalControls) [v setFrameOrigin:NSMakePoint(v.frame.origin.x, (toolsOpen?42:0)+(52-v.frame.size.height)/2)];
    toolsRow.hidden=!toolsOpen;
    updateButtons();
}
@interface LiveBarControls : NSObject <NSTextFieldDelegate>
@end
static LiveBarControls *barControls;
@implementation LiveBarControls
- (void)controlTextDidChange:(NSNotification *)note { updateButtons(); }
- (void)submit:(id)sender {
    if(pending || queued) return;
    NSString *text=[draft.stringValue stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if(!text.length){if(busy)interruptDrive();return;}
    if(text.length>2000 || paused || busy){displayCaption(tr(@"请先恢复或中断当前任务，输入限 2000 字",@"Resume or stop the task first. Limit: 2000 characters."));return;}
    queued=text; draft.stringValue=@"";
    [recent insertObject:text atIndex:0]; if(recent.count>12)[recent removeLastObject];
    [bar makeFirstResponder:nil];[bar resignKeyWindow];
    updateButtons();
}
- (void)speaker:(id)sender { voiceOutput=!voiceOutput; updateButtons(); }
- (void)tools:(id)sender { toolsOpen=!toolsOpen;resizeBar(); }
- (void)brush:(id)sender {markerPen=!markerPen;updateButtons();}
- (void)color:(id)sender {colorIndex=(colorIndex+1)%6;updateButtons();}
- (void)clear:(id)sender {clearInk();displayCaption(@"");updateButtons();}
- (void)captions:(id)sender {showCaptions=!showCaptions;[sender setState:showCaptions];displayCaption(@"");}
- (void)recall:(NSMenuItem *)item {draft.stringValue=item.representedObject;[bar makeKeyWindow];[bar makeFirstResponder:draft];updateButtons();}
- (void)history:(NSButton *)sender {
    NSMenu *menu=[NSMenu new];
    [menu addItemWithTitle:tr(@"本次文字指令 · 选择后编辑",@"Text commands · Select to edit") action:nil keyEquivalent:@""];
    for(NSString *entry in recent){
        NSMenuItem *item=[menu addItemWithTitle:entry.length>42?[[entry substringToIndex:42] stringByAppendingString:@"…"]:entry action:@selector(recall:) keyEquivalent:@""];
        item.target=self;item.representedObject=entry;
    }
    [menu popUpMenuPositioningItem:nil atLocation:NSMakePoint(0,-3) inView:sender];
}
- (void)watch:(id)sender {analysisEnabled=!analysisEnabled;analysisChanged=YES;}
- (void)chooseScreen:(NSMenuItem *)item {
    if(!session || pending || busy || paused)return;
    NSScreen *s=item.tag?findDisplay((CGDirectDisplayID)item.tag):underMouse();
    if(!s)return;
    following=item.tag==0;
    switchDisplay(s);
}
- (void)options:(NSButton *)sender {
    NSMenu *menu=[NSMenu new];
    [menu addItemWithTitle:@"Codex · WebRTC" action:nil keyEquivalent:@""];
    [menu addItem:NSMenuItem.separatorItem];
    NSMenuItem *autoItem=[menu addItemWithTitle:tr(@"自动跟随鼠标",@"Follow pointer") action:@selector(chooseScreen:) keyEquivalent:@""];
    autoItem.target=self;autoItem.state=following;
    for (NSScreen *s in NSScreen.screens) {
        NSString *title=[NSString stringWithFormat:@"%@ · %.0f × %.0f",s.localizedName,s.frame.size.width,s.frame.size.height];
        NSMenuItem *item=[menu addItemWithTitle:title action:@selector(chooseScreen:) keyEquivalent:@""];
        item.tag=[s.deviceDescription[@"NSScreenNumber"] integerValue];item.target=self;
        item.state=!following && item.tag==selected;
    }
    [menu addItem:NSMenuItem.separatorItem];
    NSMenuItem *watch=[menu addItemWithTitle:tr(@"主动分析画面变化",@"Analyze screen changes") action:@selector(watch:) keyEquivalent:@""];
    watch.target=self;watch.state=analysisEnabled;
    [menu addItem:NSMenuItem.separatorItem];
    for(NSString *hint in @[tr(@"⌃Space  暂停 / 继续",@"⌃Space  Pause / Resume"),tr(@"⌥Space  显示 / 隐藏",@"⌥Space  Show / Hide"),tr(@"⌥D  绘制 / 完成",@"⌥D  Draw / Done"),tr(@"Esc  中断 · 双按停止共享",@"Esc  Interrupt · Twice ends sharing")])
        [menu addItemWithTitle:hint action:nil keyEquivalent:@""];
    [menu popUpMenuPositioningItem:nil atLocation:NSMakePoint(0,-3) inView:sender];
}
@end
static NSButton *barIcon(NSView *root, CGFloat x, NSString *symbol, NSString *tip,id receiver,SEL action) {
    NSButton *b=[NSButton buttonWithImage:[NSImage imageWithSystemSymbolName:symbol accessibilityDescription:tip] target:receiver action:action];
    b.bordered=NO;b.contentTintColor=NSColor.labelColor;b.toolTip=tip;b.frame=NSMakeRect(x,6,30,30);b.focusRingType=NSFocusRingTypeNone;
    [root addSubview:b];return b;
}
static void installControls(Class actions) {
    barControls=[LiveBarControls new];recent=[NSMutableArray array];
    liveMuted=busy=toolsOpen=markerPen=analysisChanged=NO;
    voiceOutput=showCaptions=YES; colorIndex=0;
    bar.becomesKeyOnlyIfNeeded=YES;
    bar.backgroundColor=NSColor.clearColor;
    bar.opaque=NO;
    bar.contentView=[[SharksBarSurface alloc]initWithFrame:bar.contentView.bounds];
    NSView *root=bar.contentView;
    root.wantsLayer=YES;
    NSImageView *grip=[NSImageView imageViewWithImage:[NSImage imageWithSystemSymbolName:@"ellipsis" accessibilityDescription:tr(@"拖动",@"Drag")]];
    grip.frame=NSMakeRect(5,0,24,24);grip.contentTintColor=NSColor.secondaryLabelColor;[root addSubview:grip];
    phaseButton=barIcon(root,32,@"waveform",tr(@"暂停或继续 (⌃Space)",@"Pause or resume (⌃Space)"),actions,@selector(toggle:));
    phaseButton.frame=NSMakeRect(29,0,88,32);phaseButton.imagePosition=NSImageLeft;phaseButton.imageHugsTitle=YES;phaseButton.font=[NSFont boldSystemFontOfSize:11];
    draft=[NSTextField new];draft.frame=NSMakeRect(128,0,222,19);draft.bordered=NO;draft.drawsBackground=NO;
    draft.font=[NSFont systemFontOfSize:13];
    draft.placeholderAttributedString=[[NSAttributedString alloc] initWithString:tr(@"输入指令，或直接说话…",@"Type a command or speak…") attributes:@{NSForegroundColorAttributeName:NSColor.secondaryLabelColor,NSFontAttributeName:draft.font}];
    draft.automaticTextCompletionEnabled=NO;draft.usesSingleLineMode=YES;draft.delegate=barControls;draft.target=barControls;draft.action=@selector(submit:);
    draft.cell.sendsActionOnEndEditing=NO;draft.focusRingType=NSFocusRingTypeNone;
    [root addSubview:draft];
    sendButton=barIcon(root,355,@"arrow.up.circle.fill",@"Send",barControls,@selector(submit:));
    muteButton=barIcon(root,394,@"mic",tr(@"麦克风",@"Microphone"),actions,@selector(mute:));
    speakerButton=barIcon(root,429,@"speaker.wave.2",tr(@"语音输出",@"Voice output"),barControls,@selector(speaker:));
    penButton=barIcon(root,464,@"paintbrush.pointed",tr(@"画笔与字幕",@"Ink and captions"),barControls,@selector(tools:));
    barIcon(root,499,@"clock.arrow.circlepath",tr(@"本次指令",@"Recent commands"),barControls,@selector(history:));
    barIcon(root,534,@"gearshape",tr(@"本次设置",@"Call settings"),barControls,@selector(options:));
    barIcon(root,569,@"minus",tr(@"隐藏 (⌥Space)",@"Hide (⌥Space)"),bar,@selector(orderOut:));
    NSButton *quit=barIcon(root,604,@"xmark",tr(@"停止共享",@"End sharing"),actions,@selector(stop:));
    quit.contentTintColor=NSColor.systemRedColor;
    normalControls=root.subviews.copy;
    toolsRow=[[NSView alloc]initWithFrame:NSMakeRect(0,0,644,42)];
    [root addSubview:toolsRow];
    drawMode=barIcon(toolsRow,18,@"pencil",tr(@"绘制 (⌥D)",@"Draw (⌥D)"),actions,@selector(draw:));
    brush=barIcon(toolsRow,125,@"highlighter",tr(@"切换画笔",@"Brush"),barControls,@selector(brush:));
    for(NSButton *b in @[drawMode,brush]){ [b setFrameSize:NSMakeSize(94,30)];b.imagePosition=NSImageLeft;b.imageHugsTitle=YES; }
    swatch=barIcon(toolsRow,230,@"circle.fill",tr(@"切换颜色",@"Next color"),barControls,@selector(color:));
    NSButton *cap=[NSButton checkboxWithTitle:tr(@"屏幕字幕",@"Captions") target:barControls action:@selector(captions:)];
    cap.frame=NSMakeRect(300,7,150,28);cap.state=YES;[toolsRow addSubview:cap];
    NSButton *clear=barIcon(toolsRow,490,@"eraser",tr(@"清除",@"Clear"),barControls,@selector(clear:));
    clear.title=tr(@"清除标注",@"Clear ink");clear.imagePosition=NSImageLeft;clear.imageHugsTitle=YES;[clear setFrameSize:NSMakeSize(120,30)];
}
static void discardControls(void){
    [captionPanel orderOut:nil];captionPanel=nil;captionText=nil;
    normalControls=nil;toolsRow=nil;recent=nil;queued=nil;draft=nil;barControls=nil;
    phaseButton=sendButton=brush=swatch=drawMode=speakerButton=nil;
}
char *sharks_draft(const char *keyBytes){
    __block char *text=NULL;
    dispatch_sync(dispatch_get_main_queue(),^{
        if (queued && [session isEqual:[NSString stringWithUTF8String:keyBytes]]) {
            text=strdup(queued.UTF8String);queued=nil;
        }
    });
    return text;
}
