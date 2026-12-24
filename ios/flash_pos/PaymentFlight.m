#import <React/RCTBridgeModule.h>

@interface RCT_EXTERN_MODULE(PaymentFlight, NSObject)
RCT_EXTERN_METHOD(dismissWaiting:(NSString *)key resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
RCT_EXTERN_METHOD(track:(NSString *)key sats:(nonnull NSNumber *)sats stage:(nonnull NSNumber *)stage cents:(nonnull NSNumber *)cents resolve:(RCTPromiseResolveBlock)resolve reject:(RCTPromiseRejectBlock)reject)
@end
