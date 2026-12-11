import FoodBudiesKit
import SwiftUI

/// 订单: balance card first, then this run's order.
struct OrdersView: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var run: RunStore
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var showLedger = false

    var body: some View {
        if !auth.isSignedIn {
            SignInPrompt(message: language.t("登录后查看订单和饭搭子余额。", "Sign in to see your orders and balance."))
        } else {
            ScrollView {
                VStack(spacing: 12) {
                    MealBalanceCard(balanceCents: run.balanceCents) { showLedger = true }
                    OrderDetailView()
                }
                .padding(16)
            }
            .refreshable { await run.refresh() }
            .sheet(isPresented: $showLedger) { LedgerSheet() }
        }
    }
}

/// 余额明细: the latest 30 balance changes.
struct LedgerSheet: View {
    @EnvironmentObject private var run: RunStore
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        NavigationStack {
            List {
                let entries = run.run?.wallet.entries ?? []
                if entries.isEmpty {
                    Text(language.t("还没有余额变动。成团后多付的配送费会退到这里。",
                                    "No balance changes yet. Delivery overpayments return here after a run is confirmed."))
                        .foregroundStyle(.secondary)
                }
                ForEach(entries) { entry in
                    HStack {
                        VStack(alignment: .leading) {
                            Text(label(entry.kind)).font(.subheadline.bold())
                            Text(entry.day).font(.caption).foregroundStyle(.secondary)
                        }
                        Spacer()
                        Text((entry.deltaCents > 0 ? "+" : "") + Money.format(entry.deltaCents))
                            .monospacedDigit().foregroundStyle(entry.deltaCents > 0 ? Color.green : Theme.ink)
                    }
                }
            }
            .navigationTitle(language.t("余额明细", "Balance history"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
    }

    private func label(_ kind: String) -> String {
        switch kind {
        case "settled": return language.t("配送费退差", "Delivery difference returned")
        case "cancelled": return language.t("未成团退回", "Run not confirmed — returned")
        case "withdraw": return language.t("退出本趟退回", "Left run — returned")
        case "prepay", "edit": return language.t("余额抵扣", "Used for prepay")
        default: return kind
        }
    }
}
