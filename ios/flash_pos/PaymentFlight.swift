import ActivityKit
import Foundation

@objc(PaymentFlight)
final class PaymentFlight: NSObject {
    @objc static func requiresMainQueueSetup() -> Bool { false }
    @objc(dismissWaiting:resolve:reject:)
    func dismissWaiting(_ key: String, resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        Task { @MainActor in
            if #available(iOS 16.2, *) {
                for activity in Activity<PaymentFlightAttributes>.activities where activity.attributes.saleKey == key && activity.content.state.stage < 0 {
                    await activity.end(nil, dismissalPolicy: .immediate)
                }
            }
            resolve("")
        }
    }

    @objc(track:sats:stage:cents:resolve:reject:)
    func track(_ key: String, sats: NSNumber, stage: NSNumber, cents: NSNumber,
               resolve: @escaping RCTPromiseResolveBlock, reject: @escaping RCTPromiseRejectBlock) {
        guard #available(iOS 16.2, *), key.utf8.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }),
              (1...2_100_000_000_000_000).contains(sats.intValue), (-1...3).contains(stage.intValue),
              cents.intValue >= 0, stage.intValue == 3 || cents.intValue == 0 else {
            reject("flight_unavailable", "Lock screen updates are unavailable.", nil)
            return
        }
        Task { @MainActor in
            do {
                try await PaymentFlightTracker.shared.track(key, sats.intValue, stage.intValue, cents.intValue)
                resolve("")
            } catch { reject("flight_unavailable", "Could not show the lock screen update.", error) }
        }
    }
}

@available(iOS 16.2, *)
@MainActor
private final class PaymentFlightTracker {
    static let shared = PaymentFlightTracker()
    func track(_ key: String, _ sats: Int, _ stage: Int, _ cents: Int) async throws {
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { throw CocoaError(.userCancelled) }
        let beat = sats > 0 && stage >= 0
        let content = ActivityContent(state: PaymentFlightAttributes.ContentState(stage: stage, cents: cents, folded: beat), staleDate: nil)
        if let existing = Activity<PaymentFlightAttributes>.activities.first(where: { $0.attributes.saleKey == key }) {
            guard existing.attributes.sats == sats else { throw CocoaError(.fileReadCorruptFile) }
            if stage > existing.content.state.stage {
                await existing.update(content)
                if beat { settleWing(existing, stage, cents) }
            }
        } else {
            let attributes = PaymentFlightAttributes(saleKey: key, sats: sats)
            let activity = try Activity.request(attributes: attributes, content: content, pushType: nil)
            if beat { settleWing(activity, stage, cents) }
        }
    }

    private func settleWing(_ activity: Activity<PaymentFlightAttributes>, _ stage: Int, _ cents: Int) {
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 1_900_000_000)
            guard activity.activityState == .active, activity.content.state.stage == stage,
                  activity.content.state.folded == true else { return }
            let resting = ActivityContent(state: PaymentFlightAttributes.ContentState(stage: stage, cents: cents, folded: false), staleDate: nil)
            if stage == 3 {
                await activity.end(resting, dismissalPolicy: .after(Date().addingTimeInterval(300)))
            } else {
                await activity.update(resting)
            }
        }
    }

}
