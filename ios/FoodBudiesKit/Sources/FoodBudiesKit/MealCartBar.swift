import SwiftUI

/// The host maps the active run and receipt into a display state; it owns payment and settlement.
public enum MealCartBarState: Equatable {
    case chooseItems, readyToPrepay, prepaid, editing, syncing, closed, unpaid, settled, cancelled

    public var offersPrepayRules: Bool { self == .chooseItems || self == .readyToPrepay }

    var canOpenOrder: Bool {
        switch self {
        case .chooseItems, .syncing, .closed: return false
        default: return true
        }
    }

    func priceLabel(_ language: MealLanguage) -> String {
        switch self {
        case .chooseItems, .readyToPrepay: return language.text("预付", "Prepay")
        case .prepaid: return language.text("已预付", "Prepaid")
        case .editing: return language.text("修改后", "Revised total")
        case .syncing: return language.text("等待同步", "Syncing")
        case .closed: return language.text("已截单", "Closed")
        case .unpaid: return language.text("未预付", "Unpaid")
        case .settled: return language.text("结算合计", "Final total")
        case .cancelled: return language.text("未成团 · 应付", "Not confirmed · due")
        }
    }

    func actionLabel(_ language: MealLanguage) -> String {
        switch self {
        case .chooseItems: return language.text("先选餐品", "Select food")
        case .readyToPrepay: return language.text("去预付", "Review & pay")
        case .editing: return language.text("确认修改", "Review changes")
        case .syncing: return language.text("等待同步", "Syncing")
        case .closed: return language.text("已截单", "Closed")
        case .prepaid, .settled, .unpaid, .cancelled: return language.text("查看拼单", "View order")
        }
    }
}

/// Mount in the menu's bottom safe area. Both supplied closures navigate to a view.
@MainActor
public struct MealCartBar: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var showingRules = false
    private let amountCents: Int?
    private let state: MealCartBarState
    private let showItems: () -> Void
    private let openOrder: () -> Void
    private let accent = Color(red: 0.72, green: 0.21, blue: 0.15)
    static let amountInk = Color(.sRGB, red: 183 / 255, green: 47 / 255, blue: 35 / 255)
    static let captionInk = Color(.sRGB, red: 101 / 255, green: 87 / 255, blue: 72 / 255)

    public init(amountCents: Int?, state: MealCartBarState, showItems: @escaping () -> Void,
                openOrder: @escaping () -> Void) {
        self.amountCents = amountCents
        self.state = state
        self.showItems = showItems
        self.openOrder = openOrder
    }

    public var body: some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 8) {
                priceAndStatus.fixedSize(horizontal: true, vertical: false)
                Spacer(minLength: 0)
                orderButton.fixedSize(horizontal: true, vertical: false)
            }
            VStack(alignment: .leading, spacing: 4) {
                priceAndStatus
                orderButton.frame(maxWidth: .infinity, alignment: .trailing)
            }
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 12).padding(.vertical, 4)
        .background(Color(red: 1, green: 0.98, blue: 0.94))
        .overlay(alignment: .top) { Divider() }
        .sheet(isPresented: $showingRules) { MealPrepaymentRules() }
    }

    private var priceAndStatus: some View {
        HStack(spacing: 5) {
            let amount = amountCents.map {
                String(format: "$%lld.%02lld", Int64($0 / 100), Int64($0 % 100))
            } ?? "—"
            Button(action: showItems) {
                HStack(spacing: 3) {
                    Text(verbatim: amount).font(.title2.bold()).monospacedDigit().foregroundStyle(Self.amountInk)
                    Image(systemName: "chevron.up").font(.caption2).foregroundStyle(Self.captionInk)
                }
                .frame(minWidth: 44, minHeight: 44)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(language.text("查看购物明细", "View cart details"))
            .accessibilityValue(amount)
            if state.offersPrepayRules {
                Button { showingRules = true } label: {
                    Text(state.priceLabel(language)).font(.subheadline).underline().foregroundStyle(Self.captionInk)
                        .frame(minWidth: 44, minHeight: 44)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(language.text("查看预付和退差说明", "How prepayment and credits work"))
            } else {
                Text(state.priceLabel(language)).font(.subheadline).foregroundStyle(Self.captionInk)
            }
        }
    }

    private var orderButton: some View {
        Button(action: openOrder) {
            Text(state.actionLabel(language)).font(.headline)
                .padding(.horizontal, 14).frame(minHeight: 44)
                .foregroundStyle(.white)
                .background(accent.opacity(state.canOpenOrder ? 1 : 0.5), in: RoundedRectangle(cornerRadius: 12))
        }
        .buttonStyle(.plain).disabled(!state.canOpenOrder)
        .accessibilityLabel(state == .readyToPrepay
                            ? language.text("去预付，先核对订单", "Review order before prepaying")
                            : state.actionLabel(language))
    }
}

@MainActor
public struct MealPrepaymentRules: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @Environment(\.dismiss) private var dismiss

    public init() {}

    public var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 13) {
                HStack(alignment: .top) {
                    Text(language.text("预付怎么算？", "How prepayment works"))
                        .font(.title2.bold()).accessibilityAddTraits(.isHeader)
                    Spacer()
                    Button { dismiss() } label: {
                        Image(systemName: "xmark").frame(width: 44, height: 44)
                    }
                    .buttonStyle(.plain).accessibilityLabel(language.text("关闭", "Close"))
                }
                Text(language.text("现在付餐费和 $5 配送预付款。同一个人点多份餐，也只算一人。",
                                   "Pay for your food plus a $5 delivery deposit. Multiple items from one person count as one share."))
                Text(language.text("满 10 人起送。截单时，实际参加的人一起平分 $50 配送费，多收的配送费自动退到饭搭子余额，下次拼餐可抵扣。",
                                   "Delivery starts at 10 people. At cutoff, the group shares the $50 delivery fee. Any excess goes to your FoodBudies balance for a future order."))
                Text(language.text("若截单时共 25 人，每人配送 $2，你的余额会收到 $3。",
                                   "If 25 people have joined at cutoff, delivery is $2 each. You get $3 back in your balance."))
                    .fontWeight(.semibold)
                Text(language.text("未成团时，已用余额退回余额，其他已付款项原路退还。",
                                   "If the group falls short, balance payments return to your balance and other payments return to their original method."))
                    .font(.subheadline)
            }
            .frame(maxWidth: .infinity, alignment: .leading).padding(18)
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
