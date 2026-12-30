// A small, in-memory motion sensor. Only change counts cross into the UI;
// full-resolution action evidence is captured separately after settling.
#import <CoreMedia/CoreMedia.h>
#import <CoreVideo/CoreVideo.h>
@interface SharksSensor : NSObject <SCStreamOutput,SCStreamDelegate>
@property(nonatomic,strong) SCStream *stream;
@property(nonatomic) NSUInteger changes;
@property(nonatomic) BOOL failed;
@property(nonatomic) BOOL stopped;
@property(nonatomic,strong) NSData *previous;
@end
static SharksSensor *sensor;
@implementation SharksSensor
- (void)stream:(SCStream *)stream didStopWithError:(NSError *)error {
    dispatch_async(dispatch_get_main_queue(), ^{ if (!self.stopped) self.failed=YES; });
}
- (void)stream:(SCStream *)stream didOutputSampleBuffer:(CMSampleBufferRef)sample ofType:(SCStreamOutputType)type {
    CVPixelBufferRef buffer=CMSampleBufferGetImageBuffer(sample);
    if (type!=SCStreamOutputTypeScreen || !buffer || !CMSampleBufferDataIsReady(sample)) return;
    if (CVPixelBufferLockBaseAddress(buffer,kCVPixelBufferLock_ReadOnly)) return;
    const uint8_t *base=CVPixelBufferGetBaseAddress(buffer);
    size_t stride=CVPixelBufferGetBytesPerRow(buffer),w=CVPixelBufferGetWidth(buffer),h=CVPixelBufferGetHeight(buffer);
    NSMutableData *grid=[NSMutableData dataWithLength:64*36*3];
    uint8_t *out=grid.mutableBytes;
    const uint8_t *old=self.previous.bytes;
    NSUInteger changed=0;
    if (base && w && h) {
        for(size_t i=0;i<64*36;i++) {
            const uint8_t *pixel=base+((i/64)*h/36)*stride+4*((i%64)*w/64);
            memcpy(out+3*i,pixel,3);
            if (old && abs(pixel[0]-old[3*i])+abs(pixel[1]-old[3*i+1])+abs(pixel[2]-old[3*i+2])>55) changed++;
        }
        if (!old || changed>=10) self.previous=grid;
    }
    CVPixelBufferUnlockBaseAddress(buffer,kCVPixelBufferLock_ReadOnly);
    if (changed>=10) dispatch_async(dispatch_get_main_queue(), ^{ self.changes=MAX(self.changes,changed); });
}
@end

static void stopSensor(void) {
    sensor.stopped=YES;
    [sensor.stream stopCaptureWithCompletionHandler:nil];
    sensor.stream=nil; sensor=nil;
}
static void startSensor(CGDirectDisplayID display,NSInteger toolbar) {
    stopSensor();
    SharksSensor *owner=[SharksSensor new];
    sensor=owner;
    [SCShareableContent getShareableContentExcludingDesktopWindows:NO onScreenWindowsOnly:YES
        completionHandler:^(SCShareableContent *content,NSError *error) {
        dispatch_async(dispatch_get_main_queue(), ^{
            if (owner.stopped) return;
            SCDisplay *match=nil;
            for (SCDisplay *d in content.displays) if(d.displayID==display) match=d;
            if (error || !match) {owner.failed=YES; return;}
            NSMutableArray *exclude=[NSMutableArray array];
            for (SCWindow *w in content.windows) if (w.windowID==toolbar) [exclude addObject:w];
            SCContentFilter *filter=[[SCContentFilter alloc] initWithDisplay:match excludingWindows:exclude];
            SCStreamConfiguration *config=[SCStreamConfiguration new];
            config.width=256; config.height=144; config.queueDepth=3;
            config.minimumFrameInterval=CMTimeMake(22,100);
            config.pixelFormat=kCVPixelFormatType_32BGRA;
            config.showsCursor=NO; config.capturesAudio=NO;
            owner.stream=[[SCStream alloc] initWithFilter:filter configuration:config delegate:owner];
            if (![owner.stream addStreamOutput:owner type:SCStreamOutputTypeScreen
                sampleHandlerQueue:dispatch_queue_create("com.alwith.u.sharks.motion",DISPATCH_QUEUE_SERIAL) error:NULL]) {
                owner.failed=YES;return;
            }
            [owner.stream startCaptureWithCompletionHandler:^(NSError *failure) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    if (owner.stopped) return;
                    if (failure) owner.failed=YES;
                });
            }];
        });
    }];
}
