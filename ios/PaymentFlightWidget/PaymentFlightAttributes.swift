import ActivityKit
import Foundation

@available(iOS 16.2, *)
struct PaymentFlightAttributes: ActivityAttributes {
    struct ContentState: Codable, Hashable {
        let stage: Int
        let cents: Int
        var folded: Bool? = nil
        var singleStroke: Bool? = nil
    }
    let saleKey: String
    let sats: Int
}
