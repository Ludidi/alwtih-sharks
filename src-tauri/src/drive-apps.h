// Resolve names locally. Neither the installed-app inventory nor application
// paths are sent to the model. Only actual application bundles can be launched.
static const int AppMissing=10, AppAmbiguous=11;
static NSString *appKey(NSString *name) {
    if (![name isKindOfClass:NSString.class]) return @"";
    NSString *trimmed=[name stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if ([trimmed.pathExtension.lowercaseString isEqual:@"app"]) trimmed=trimmed.stringByDeletingPathExtension;
    return [trimmed.precomposedStringWithCanonicalMapping lowercaseString];
}
static BOOL validAppName(NSString *name) {
    if (![name isKindOfClass:NSString.class] || name.length>128 || !appKey(name).length) return NO;
    if ([name hasPrefix:@"-"] || [name hasPrefix:@"."] || [name hasPrefix:@"~"])return NO;
    return [name rangeOfCharacterFromSet:[NSCharacterSet characterSetWithCharactersInString:@"/\\:"]].location==NSNotFound &&
           [name rangeOfCharacterFromSet:NSCharacterSet.controlCharacterSet].location==NSNotFound;
}
static BOOL requiresLaunchReview(NSString *identity) {
    static NSRegularExpression *risk;
    static dispatch_once_t once;
    dispatch_once(&once,^{
        risk=[NSRegularExpression regularExpressionWithPattern:
            @"terminal|iterm|wezterm|ghostty|alacritty|kitty|warp-terminal|com.launchbar|cmux|hyperterm|script.?editor|automator|shortcuts|keychain|password|system.?settings|systempreferences|disk.?utility|installer|console|applet|终端|脚本编辑器|钥匙串|密码|快捷指令|磁盘工具|安装器"
            options:NSRegularExpressionCaseInsensitive error:NULL];
    });
    return !risk || [risk firstMatchInString:identity options:0 range:NSMakeRange(0,identity.length)]!=nil;
}
static NSDictionary *appCandidate(NSURL *url,NSString *query) {
    if (![url.pathExtension.lowercaseString isEqual:@"app"])return nil;
    NSURL *resolved=url.URLByResolvingSymlinksInPath;
    // macOS ships Safari as an /Applications link into the system Cryptex.
    if (![url.path isEqual:resolved.path]) {
        NSString *systemRoot=[NSURL fileURLWithPath:@"/System/Cryptexes/App/System/Applications"].URLByResolvingSymlinksInPath.path;
        if (![resolved.path hasPrefix:[systemRoot stringByAppendingString:@"/"]]) return nil;
    }
    url=resolved;
    NSBundle *bundle=[NSBundle bundleWithURL:url];
    NSDictionary *info=bundle.infoDictionary;
    NSString *bid=bundle.bundleIdentifier;
    BOOL finder=[bid isEqual:@"com.apple.finder"] && [info[@"CFBundlePackageType"] isEqual:@"FNDR"];
    if (!bid.length || (!finder && ![info[@"CFBundlePackageType"] isEqual:@"APPL"]) ||
        !bundle.executablePath || ![NSFileManager.defaultManager isExecutableFileAtPath:bundle.executablePath])return nil;
    NSString *file=url.lastPathComponent.stringByDeletingPathExtension;
    NSString *display=[NSFileManager.defaultManager displayNameAtPath:url.path];
    NSArray *names=@[file,display,info[@"CFBundleName"]?:@"",info[@"CFBundleDisplayName"]?:@"",
        [bundle objectForInfoDictionaryKey:@"CFBundleName"]?:@"",[bundle objectForInfoDictionaryKey:@"CFBundleDisplayName"]?:@""];
    // Compatibility aliases only. Other apps are matched by their own metadata.
    NSDictionary *aliases=@{@"browser":@"com.apple.Safari",@"浏览器":@"com.apple.Safari",
        @"chrome":@"com.google.Chrome",@"飞书":@"com.electron.lark"};
    BOOL match=[aliases[query] isEqual:bid];
    if (!aliases[query]) for(NSString *name in names) if([appKey(name) isEqual:query]){match=YES;break;}
    if (!match)return nil;
    NSString *identity=[NSString stringWithFormat:@"%@ %@ %@",bid,file,bundle.executableURL.lastPathComponent];
    return @{@"url":url,@"id":bid,@"title":file,@"review":@(requiresLaunchReview(identity))};
}
static NSDictionary *resolveApplication(NSString *name,NSArray<NSURL *> *roots,int *error) {
    *error=AppMissing;
    if (!validAppName(name))return nil;
    NSString *query=appKey(name);
    NSDictionary *match=nil;
    for (NSURL *root in roots) {
        NSDirectoryEnumerator *entries=[NSFileManager.defaultManager enumeratorAtURL:root
            includingPropertiesForKeys:@[NSURLIsDirectoryKey,NSURLIsPackageKey]
            options:NSDirectoryEnumerationSkipsHiddenFiles|NSDirectoryEnumerationSkipsPackageDescendants
            errorHandler:^BOOL(NSURL *ignored,NSError *failure){return YES;}];
        for(NSURL *url in entries){
            if(![url.pathExtension.lowercaseString isEqual:@"app"]){
                if(entries.level>=3)[entries skipDescendants];
                continue;
            }
            [entries skipDescendants];
            NSDictionary *candidate=appCandidate(url,query);
            if(!candidate)continue;
            if(match && ![match[@"url"] isEqual:candidate[@"url"]]){*error=AppAmbiguous;return nil;}
            match=candidate;
        }
    }
    if(match)*error=0;
    return match;
}
static NSDictionary *prepareLaunch(NSDictionary *action) {
    if(![action[@"name"] isEqual:@"computer_open"])return action;
    NSString *name=action[@"args"][@"app"];
    NSArray *roots=@[[NSURL fileURLWithPath:@"/Applications" isDirectory:YES],
        [NSURL fileURLWithPath:@"/System/Applications" isDirectory:YES],
        [NSURL fileURLWithPath:@"/System/Cryptexes/App/System/Applications" isDirectory:YES].URLByResolvingSymlinksInPath,
        [NSFileManager.defaultManager.homeDirectoryForCurrentUser URLByAppendingPathComponent:@"Applications" isDirectory:YES]];
    int error=0;
    NSDictionary *match;
    if([appKey(name) isEqual:@"finder"] || [appKey(name) isEqual:@"访达"]){
        match=appCandidate([NSURL fileURLWithPath:@"/System/Library/CoreServices/Finder.app"],@"finder");
        if(!match)error=AppMissing;
    } else match=resolveApplication(name,roots,&error);
    if(!match)return @{@"launchError":@(error)};
    return @{@"name":@"computer_open",@"args":@{@"app":match[@"title"],@"bundle":match}};
}
