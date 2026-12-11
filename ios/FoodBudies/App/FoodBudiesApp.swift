import FoodBudiesKit
import StripePaymentSheet
import SwiftUI

@main
struct FoodBudiesApp: App {
    @StateObject private var auth = AuthStore()
    @StateObject private var run = RunStore()
    @StateObject private var router = Router()
    @StateObject private var accounts = AccountHolder()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(auth)
                .environmentObject(run)
                .environmentObject(router)
                .environmentObject(accounts)
                .tint(Theme.tomato)
                .task { await auth.restore() }
                .onOpenURL { url in
                    if StripeAPI.handleURLCallback(with: url) { return }
                    router.handle(url)
                }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { activity in
                    if let url = activity.webpageURL { router.handle(url) }
                }
                .onChange(of: scenePhase) { phase in
                    if phase == .active { run.startPolling() } else { run.stopPolling() }
                }
                .onChange(of: auth.me?.id) { id in
                    accounts.switchTo(userID: id)
                    run.resetForAccountChange()
                }
        }
    }
}

/// One MealPersonalAccount per signed-in user, replaced when the account changes.
@MainActor
final class AccountHolder: ObservableObject {
    @Published private(set) var account: MealPersonalAccount?

    func switchTo(userID: String?) {
        guard account?.accountID != userID else { return }
        account = userID.map { MealPersonalAccount(accountID: $0, original: MealUserProfile(nickname: ""),
                                                   repository: RemotePersonalAccountRepository()) }
    }
}
