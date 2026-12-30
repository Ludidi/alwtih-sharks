// Only flags are persisted. No URLs, keystrokes, images or task details.
// Retired narrow permissions (16, 32 and 64) must not imply broader access.
enum {
    SkipPrompt=1, AutoObserve=2, LaunchApp=4, OpenSite=8, MouseControl=128, KeyboardControl=512,
    CallControls=MouseControl|KeyboardControl, AllRoutine=LaunchApp|OpenSite|CallControls,
    StoredGrants=SkipPrompt|AutoObserve|AllRoutine, LiveActive=2048
};
// Temporary bits are shifted one place in UI responses and never persisted.
static int callGrants;
static NSString *grantAccount;
static int pendingGrant;
static NSString *grantKey(NSString *account){
    return [@"Sharks.Live.v1." stringByAppendingString:account];
}
static int grantFlags(NSString *account){
    if (!account.length) return 0;
    return (int)[NSUserDefaults.standardUserDefaults integerForKey:grantKey(account)] & StoredGrants;
}
static void storeFlags(NSString *account,int flags){
    if (!account.length) return;
    flags &= StoredGrants;
    if (flags) [NSUserDefaults.standardUserDefaults setInteger:flags forKey:grantKey(account)];
    else [NSUserDefaults.standardUserDefaults removeObjectForKey:grantKey(account)];
}
static int preferences(NSString *account, NSString *operation){
    int flags=grantFlags(account);
    BOOL active=[account isEqual:grantAccount];
    if (![operation isEqual:@"read"]) {
        if ([operation isEqual:@"reset"]) {
            flags=0;
            if(active)callGrants=0;
        } else if ([operation isEqual:@"remember"]) flags|=SkipPrompt|AutoObserve;
        else if ([operation isEqual:@"rememberQuiet"]) flags=(flags|SkipPrompt)&~AutoObserve;
        else if ([operation isEqual:@"startup"]) flags&=~(SkipPrompt|AutoObserve);
        else {
            NSDictionary *groups=@{@"launch":@(LaunchApp),@"website":@(OpenSite),
                @"mouse":@(MouseControl),@"keyboard":@(KeyboardControl),@"routine":@(AllRoutine)};
            NSArray<NSString *> *parts=[operation componentsSeparatedByString:@":"];
            if(parts.count>2)return -1;
            NSString *mode=parts.count==2?parts.firstObject:@"ask";
            int scope=[groups[parts.lastObject] intValue];
            if (!scope)return -1;
            if ([mode isEqual:@"always"]) flags|=scope;
            else if ([mode isEqual:@"ask"]) flags&=~scope;
            else if ([mode isEqual:@"call"] && active && session && (scope&CallControls)==scope) flags&=~scope;
            else return -1;
            if(active) {
                callGrants&=~scope;
                if([mode isEqual:@"call"])callGrants|=scope;
            }
        }
        storeFlags(account,flags);
    }
    return flags | (active ? (callGrants&CallControls)<<1 : 0) | (active && session ? LiveActive : 0);
}
// Fail closed on paths, query strings, credentials, unknown targets and
// submitting/editing shortcuts. A grant never overrides the native action guard.
static int category(NSString *name, NSDictionary *args){
    if ([name isEqual:@"computer_open"]) return args[@"bundle"] && ![args[@"bundle"][@"review"] boolValue] ? LaunchApp:0;
    if ([name isEqual:@"computer_url"]) {
        NSURL *url=[NSURL URLWithString:args[@"url"]];
        return [url.scheme isEqual:@"https"] && url.host.length && !url.user && !url.password &&
            !url.port && !url.query && !url.fragment && (!url.path.length || [url.path isEqual:@"/"]) ? OpenSite:0;
    }
    if ([name isEqual:@"computer_key"] || [name isEqual:@"computer_type"])
        return ordinaryKeyboard(args)?KeyboardControl:0;
    if ([name isEqual:@"computer_click"] || [name isEqual:@"computer_drag"])
        return ordinaryMouse(name,args,ordinaryTarget)?MouseControl:0;
    return 0;
}
static NSString *grantTitle(int flag){
    switch(flag){
        case LaunchApp:return tr(@"打开已安装的应用",@"Launch installed apps");
        case OpenSite:return tr(@"打开 HTTPS 网站首页",@"Open HTTPS home pages");
        case MouseControl:return tr(@"普通鼠标操作（单击、双击、右键、拖拽）",@"Mouse clicks, double-clicks, right-clicks and drags");
        case KeyboardControl:return tr(@"普通键盘操作（文字输入和快捷键）",@"Typing and keyboard shortcuts");
        default:return @"";
    }
}
