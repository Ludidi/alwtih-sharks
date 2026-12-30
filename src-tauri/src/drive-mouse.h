// A model can require review, but cannot waive the local target check.
// Only inspect accessible control metadata; never read field values.
static BOOL sensitiveLabel(NSString *text) {
    if (!text.length) return NO;
    static NSRegularExpression *sensitive;
    static dispatch_once_t once;
    dispatch_once(&once,^{
        NSString *pattern=@"删除|移除|抹掉|清空|废纸篓|回收站|卸载|覆盖|格式化|销毁|支付|付款|购买|结算|下单|转账|汇款|提现|订阅|充值|捐赠|发送|提交|发布|分享|共享|转发|邀请|上传|授权|允许|同意|批准|登录|登出|退出登录|密码|验证码|密钥|确认|确定|永久|安装|运行|执行|保存更改|\\b(delete|remove|erase|trash|discard|wipe|empty|uninstall|overwrite|pay|payment|buy|purchase|checkout|order|transfer|withdraw|subscribe|donate|send|submit|publish|post|share|forward|invite|upload|authorize|allow|grant|accept|approve|sign[ -]?(in|out)|log[ -]?(in|out)|password|passcode|secret|confirm|ok|install|execute|run|save changes)\\b";
        sensitive=[NSRegularExpression regularExpressionWithPattern:pattern options:NSRegularExpressionCaseInsensitive error:NULL];
    });
    NSString *words=[[text stringByReplacingOccurrencesOfString:@"_" withString:@" "] stringByReplacingOccurrencesOfString:@"([a-z])([A-Z])" withString:@"$1 $2" options:NSRegularExpressionSearch range:NSMakeRange(0,text.length)];
    return !sensitive || [sensitive firstMatchInString:words options:0 range:NSMakeRange(0,words.length)]!=nil;
}
static BOOL ordinaryTarget(CGPoint p) {
    AXUIElementRef root=AXUIElementCreateSystemWide(), item=NULL;
    if(!root)return NO;
    AXUIElementSetMessagingTimeout(root,0.12);
    AXError result=AXUIElementCopyElementAtPosition(root,p.x,p.y,&item);
    CFRelease(root);
    if(result!=kAXErrorSuccess || !item)return NO;
    BOOL safe=YES,identified=NO;
    for(int depth=0;item && depth<4;depth++){
        NSString *role=axText(item,kAXRoleAttribute);
        if ([role isEqual:@"AXApplication"] || [role isEqual:@"AXWindow"]) break;
        NSString *sub=axText(item,kAXSubroleAttribute);
        if (!role.length || [sub isEqual:@"AXSecureTextField"] || [sub isEqual:@"AXCloseButton"] || [role isEqual:@"AXSheet"]) {safe=NO;break;}
        for(NSString *key in @[@"AXTitle",@"AXDescription",@"AXHelp",@"AXIdentifier"]){
            NSString *text=axText(item,(__bridge CFStringRef)key);
            if (sensitiveLabel(text)){safe=NO;break;}
            if (text.length && ![key isEqual:@"AXIdentifier"]) identified=YES;
        }
        if(!safe)break;
        if ([@[@"AXTextField",@"AXTextArea",@"AXScrollBar",@"AXSplitter",@"AXSlider",@"AXList",@"AXOutline",@"AXTabGroup"] containsObject:role]) identified=YES;
        if ([@[@"AXButton",@"AXMenuItem",@"AXLink",@"AXCheckBox",@"AXRadioButton"] containsObject:role])break;
        AXUIElementRef parent=NULL;
        AXUIElementCopyAttributeValue(item,kAXParentAttribute,(CFTypeRef *)&parent);
        CFRelease(item);item=parent;
    }
    if(item)CFRelease(item);
    return safe && identified;
}
static BOOL ordinaryMouse(NSString *name,NSDictionary *args, BOOL (*inspect)(CGPoint)) {
    if(![args[@"effect"] isEqual:@"routine"] || !args[@"x"] || !args[@"y"]) return NO;
    if(!inspect(point(args,@"")))return NO;
    if([name isEqual:@"computer_drag"])return args[@"x2"] && args[@"y2"] && inspect(point(args,@"2"));
    return [name isEqual:@"computer_click"];
}
