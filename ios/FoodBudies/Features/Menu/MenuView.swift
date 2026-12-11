import FoodBudiesKit
import SwiftUI

/// 「搭」: the menu with per-dish +/−, food/drink filters, and the cart bar at the bottom.
struct MenuView: View {
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var filter: MenuItem.Category?
    @State private var showCart = false
    @State private var showCheckout = false
    @State private var showOrder = false

    private var items: [MenuItem] { Catalog.items.filter { filter == nil || $0.category == filter } }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                VStack(alignment: .leading, spacing: 12) {
                    filters
                    ForEach(items) { item in
                        DishRow(item: item, highlighted: router.focusProductID == item.id).id(item.id)
                    }
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
            }
            .onChange(of: router.focusProductID) { id in
                guard let id else { return }
                filter = nil
                withAnimation { proxy.scrollTo(id, anchor: .center) }
                DispatchQueue.main.asyncAfter(deadline: .now() + 2) { router.focusProductID = nil }
            }
            .onAppear {
                if let id = router.focusProductID { proxy.scrollTo(id, anchor: .center) }
            }
        }
        .safeAreaInset(edge: .bottom) {
            MealCartBar(amountCents: run.displayTotalCents, state: barState,
                        showItems: { showCart = true },
                        openOrder: { if needsReview { showCheckout = true } else { showOrder = true } })
                .padding(.horizontal, 16).padding(.vertical, 8)
                .background(.ultraThinMaterial)
        }
        .sheet(isPresented: $showCart) { CartDetailsSheet() }
        .sheet(isPresented: $showCheckout) { CheckoutView() }
        .sheet(isPresented: $showOrder) { NavigationStack { OrderDetailView(inSheet: true) } }
    }

    private var needsReview: Bool { barState == .readyToPrepay || barState == .editing }

    private var barState: MealCartBarState {
        guard let view = run.run else { return .syncing }
        if !view.isOpen {
            switch view.payment?.status {
            case "settled": return .settled
            case "cancelled": return .cancelled
            default: return .closed
            }
        }
        if view.hasPrepaid { return run.basketChanged ? (run.basketIsEmpty ? .prepaid : .editing) : .prepaid }
        return run.basketIsEmpty ? .chooseItems : .readyToPrepay
    }

    private var filters: some View {
        HStack(spacing: 8) {
            chip(language.t("全部", "All"), nil)
            chip(language.t("餐品", "Food"), .food)
            chip(language.t("饮品", "Drinks"), .drink)
            Spacer()
        }
    }

    private func chip(_ title: String, _ value: MenuItem.Category?) -> some View {
        let active = filter == value
        return Button { filter = value; router.interactionSerial += 1 } label: {
            Text(title).font(.subheadline.weight(.semibold))
                .padding(.horizontal, 14).frame(minHeight: 36)
                .background(active ? Theme.tomato : Theme.card, in: Capsule())
                .foregroundStyle(active ? Color.white : Theme.ink)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? [.isSelected] : [])
    }
}

private struct DishRow: View {
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let item: MenuItem
    let highlighted: Bool

    var body: some View {
        let quantity = run.quantity(of: item)
        HStack(spacing: 12) {
            Image(item.imageName).resizable().scaledToFill()
                .frame(width: 92, height: 72).clipShape(RoundedRectangle(cornerRadius: 12))
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 6) {
                Text(item.name).font(.subheadline.weight(.semibold)).foregroundStyle(Theme.ink).lineLimit(2)
                Text(Money.format(item.priceCents)).font(.subheadline.bold()).foregroundStyle(Theme.tomato)
            }
            Spacer(minLength: 4)
            HStack(spacing: 4) {
                if quantity > 0 {
                    stepper("minus", label: language.t("减少", "Remove one")) { run.change(item, by: -1) }
                    Text("\(quantity)").font(.headline).monospacedDigit().frame(minWidth: 22)
                }
                stepper("plus", label: language.t("加一份", "Add one")) { run.change(item, by: 1) }
                    .disabled(quantity >= Catalog.maxQuantity || !run.isOpen)
            }
        }
        .padding(10)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Theme.tomato, lineWidth: highlighted ? 2 : 0))
        .accessibilityElement(children: .contain)
        .accessibilityLabel("\(item.name), \(Money.format(item.priceCents))")
        .accessibilityValue(language.t("已选 \(quantity) 份", "\(quantity) selected"))
    }

    private func stepper(_ symbol: String, label: String, action: @escaping () -> Void) -> some View {
        Button { action(); router.interactionSerial += 1 } label: {
            Image(systemName: symbol).font(.system(size: 15, weight: .bold))
                .frame(width: 32, height: 32)
                .background(symbol == "plus" ? Theme.tomato : Theme.straw, in: Circle())
                .foregroundStyle(symbol == "plus" ? Color.white : Theme.ink)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
    }
}

/// Itemised basket opened from the red amount in the cart bar.
struct CartDetailsSheet: View {
    @EnvironmentObject private var run: RunStore
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        NavigationStack {
            List {
                let lines = BasketLine.lines(run.quantities)
                if lines.isEmpty {
                    Text(language.t("购物篮是空的，先选餐品吧。", "Your basket is empty.")).foregroundStyle(.secondary)
                }
                ForEach(lines) { line in
                    HStack {
                        Text(line.item.name)
                        Spacer()
                        Text("× \(line.quantity)").foregroundStyle(.secondary)
                        Text(Money.format(line.item.priceCents * line.quantity)).monospacedDigit()
                    }
                }
                if !lines.isEmpty {
                    HStack {
                        Text(language.t("预收配送费", "Delivery prepaid"))
                        Spacer()
                        Text(Money.format(Catalog.prepaidFeeCents)).monospacedDigit()
                    }
                    HStack {
                        Text(language.t("预付合计", "Prepay total")).bold()
                        Spacer()
                        Text(Money.format(run.foodCents + Catalog.prepaidFeeCents)).bold().foregroundStyle(Theme.tomato)
                    }
                }
            }
            .navigationTitle(language.t("购物篮", "Basket"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }
}

struct BasketLine: Identifiable {
    let item: MenuItem
    let quantity: Int
    var id: String { item.id }

    static func lines(_ quantities: [Int]) -> [BasketLine] {
        zip(Catalog.items, quantities).compactMap { pair in pair.1 > 0 ? BasketLine(item: pair.0, quantity: pair.1) : nil }
    }
}
