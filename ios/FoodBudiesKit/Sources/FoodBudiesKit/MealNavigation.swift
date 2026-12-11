import SwiftUI

public enum MealLanguage: String, CaseIterable {
    case chinese = "zh"
    case english = "en"

    public static let preferenceKey = "foodbudies.uiLanguage"

    public var alternate: MealLanguage { self == .chinese ? .english : .chinese }

    public var switchHint: String { self == .chinese ? "EN" : "中" }

    func text(_ chinese: String, _ english: String) -> String {
        self == .english ? english : chinese
    }
}

public enum MealDestination: Equatable {
    case menu, community, hall, orders, profile
    public var isMyMeals: Bool { self == .hall || self == .orders || self == .profile }

    func menuLabel(_ language: MealLanguage) -> String { language.text("搭", "Meals") }
}

/// Put in the top-right of the brand row. Host views read the same AppStorage key.
public struct MealLanguagePicker: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    public init() {}

    public var body: some View {
        Button {
            language = language.alternate
        } label: {
            HStack(spacing: 4) {
                Image(systemName: "globe").font(.system(size: 19, weight: .medium))
                Text(verbatim: language.switchHint).font(.caption.weight(.semibold))
            }
            .frame(minWidth: 44, minHeight: 44)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(language.text("切换到英文", "Switch to Chinese"))
        .accessibilityValue(language.text("中文", "English"))
    }
}

/// Place below the always-mounted run header. Orders deep links set destination = .orders.
public struct MealNavigationTabs: View {
    @Binding private var destination: MealDestination
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    private let accent = Color(red: 0.72, green: 0.21, blue: 0.15)

    public init(destination: Binding<MealDestination>) { _destination = destination }

    public var body: some View {
        VStack(alignment: .leading, spacing: 1) {
            HStack(spacing: 19) {
                tab(destination.menuLabel(language), to: .menu, selected: destination == .menu)
                tab(language.text("社区", "Community"), to: .community, selected: destination == .community)
                tab(language.text("我的搭饭", "My Meals"), to: .hall, selected: destination.isMyMeals)
            }
            if destination.isMyMeals {
                HStack(spacing: 8) {
                    section(language.text("提醒大厅", "Reminders"), to: .hall)
                    section(language.text("订单", "Orders"), to: .orders)
                    section(language.text("个人设置", "Profile"), to: .profile)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func tab(_ title: String, to target: MealDestination, selected: Bool) -> some View {
        Button { destination = target } label: {
            Text(title).font(.headline).lineLimit(1).minimumScaleFactor(0.8)
                .frame(minHeight: 44)
                .foregroundStyle(selected ? accent : Color.primary)
                .overlay(alignment: .bottomLeading) {
                    if selected { Capsule().fill(accent).frame(width: 17, height: 2) }
                }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
        .accessibilityAddTraits(selected ? [.isSelected] : [])
    }

    private func section(_ title: String, to target: MealDestination) -> some View {
        let active = destination == target
        return Button { destination = target } label: {
            Text(title).font(.subheadline.weight(.semibold))
                .padding(.horizontal, 11).padding(.vertical, 5)
                .background(active ? accent : Color.clear, in: Capsule())
                .foregroundStyle(active ? Color.white : Color.primary)
                .frame(minHeight: 44)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? [.isSelected] : [])
    }
}

/// Always above the order receipt. nil indicates the account balance is loading.
public struct MealBalanceCard: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    private let balanceCents: Int?
    private let showLedger: () -> Void

    public init(balanceCents: Int?, showLedger: @escaping () -> Void) {
        self.balanceCents = balanceCents
        self.showLedger = showLedger
    }

    public var body: some View {
        Button(action: showLedger) {
            HStack {
                VStack(alignment: .leading, spacing: 4) {
                    Text(language.text("饭搭子余额", "FoodBudies balance")).font(.subheadline.bold())
                    Text(balanceCents.map { String(format: "$%lld.%02lld", Int64($0 / 100), Int64($0 % 100)) } ?? "—")
                        .font(.title.bold()).monospacedDigit()
                }
                Spacer()
                Text(language.text("余额明细", "Balance history")).font(.subheadline)
                Image(systemName: "chevron.right").font(.caption2)
            }
            .padding(14).foregroundStyle(.primary)
            .background(Color(red: 1, green: 0.95, blue: 0.80), in: RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
    }
}
