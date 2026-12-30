// A routine model classification is necessary but not sufficient. Inspect
// focused control metadata locally, without reading the contents of the field.
static BOOL ordinaryKeyboardContext(NSDictionary *args, NSString *role, NSString *subrole,
                                    NSString *context, NSString *bundleID) {
    if (![args[@"effect"] isEqual:@"routine"] || !role.length || !bundleID.length) return NO;
    if ([subrole isEqual:@"AXSecureTextField"] || sensitiveLabel(context)) return NO;
    static NSRegularExpression *privateContext;
    static dispatch_once_t once;
    dispatch_once(&once, ^{
        privateContext=[NSRegularExpression regularExpressionWithPattern:
            @"terminal|iterm|wezterm|ghostty|alacritty|kitty|warp-terminal|password|passphrase|one.time|credit.card|card.number|api.key|token|cvv|otp|银行卡|卡号|信用卡|口令|终端|命令行|安全码|动态码|助记词"
            options:NSRegularExpressionCaseInsensitive error:NULL];
    });
    NSString *metadata=[NSString stringWithFormat:@"%@ %@",bundleID,context];
    if (!privateContext || [privateContext firstMatchInString:metadata options:0 range:NSMakeRange(0,metadata.length)])return NO;
    BOOL editable=[@[@"AXTextField",@"AXTextArea",@"AXComboBox"] containsObject:role];
    NSString *key=args[@"key"];
    if (!key) return editable && [args[@"text"] length]>0;
    if ([key isEqual:@"enter"]) return [subrole isEqual:@"AXSearchField"] && [role isEqual:@"AXTextField"];
    if ([key isEqual:@"backspace"] || [key isEqual:@"cmd+a"]) return editable;
    return [@[@"cmd+l",@"cmd+f",@"cmd+t",@"left",@"right",@"up",@"down",@"tab"] containsObject:key];
}

static BOOL ordinaryKeyboard(NSDictionary *args) {
    if (![args[@"effect"] isEqual:@"routine"] || !target.active) return NO;
    AXUIElementRef app=AXUIElementCreateApplication(target.processIdentifier),field=NULL;
    if (!app) return NO;
    AXUIElementSetMessagingTimeout(app,0.15);
    AXError result=AXUIElementCopyAttributeValue(app,kAXFocusedUIElementAttribute,(CFTypeRef *)&field);
    CFRelease(app);
    if (result!=kAXErrorSuccess || !field) return NO;
    NSMutableString *context=[NSMutableString string];
    for(NSString *attr in @[@"AXTitle",@"AXDescription",@"AXHelp",@"AXIdentifier",@"AXPlaceholderValue"]){
        [context appendFormat:@" %@",axText(field,(__bridge CFStringRef)attr)];
    }
    BOOL safe=ordinaryKeyboardContext(args,axText(field,kAXRoleAttribute),axText(field,kAXSubroleAttribute),
                                      context,target.bundleIdentifier);
    CFRelease(field);
    return safe;
}
