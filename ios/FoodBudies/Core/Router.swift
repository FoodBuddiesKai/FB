import Foundation
import FoodBudiesKit
import SwiftUI

/// Navigation and drafts that must survive tab switches (basket lives in RunStore).
@MainActor
final class Router: ObservableObject {
    enum CommunityTab: Hashable { case talk, market }

    @Published var destination: MealDestination = .menu
    @Published var communityTab: CommunityTab = .talk
    @Published var showInvite = false
    @Published var openPostID: String?
    @Published var focusProductID: String?
    @Published var talkDraft = TalkPostDraft()
    @Published var talkProductID: String?
    @Published var hallDraft = TalkPostDraft()
    /// Incremented on taps, tab switches and scroll ends; DaDa stays quiet right after activity.
    @Published var interactionSerial = 0
    @Published var modalDepth = 0

    func go(_ target: MealDestination) {
        destination = target
        interactionSerial += 1
    }

    /// From a dish linked in a 唠唠 post back to that dish on the menu.
    func showDish(_ productID: String) {
        openPostID = nil
        destination = .menu
        focusProductID = productID
        interactionSerial += 1
    }

    /// Invite links: https://<api-host>/run/?run=umn-afternoon&day=YYYY-MM-DD or foodbudies://run/<day>.
    func handle(_ url: URL) {
        let isInvite = url.scheme == "foodbudies" ? url.host == "run" : url.path.hasPrefix("/run")
        if isInvite { destination = .menu }
    }
}
