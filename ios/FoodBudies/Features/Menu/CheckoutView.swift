import FoodBudiesKit
import StripePaymentSheet
import SwiftUI

/// 核单: review the basket, pickup point and amounts, then pay the difference by card.
struct CheckoutView: View {
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var router: Router
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var paymentSheet: PaymentSheet?
    @State private var showPaymentSheet = false
    @State private var checkoutID: String?
    @State private var operationID = UUID()
    @State private var errorText: String?
    @State private var showRules = false

    var body: some View {
        NavigationStack {
            Form {
                Section(language.t("餐品", "Items")) {
                    ForEach(BasketLine.lines(run.quantities)) { line in
                        HStack {
                            Text(line.item.name)
                            Spacer()
                            Text("× \(line.quantity)").foregroundStyle(.secondary)
                            Text(Money.format(line.item.priceCents * line.quantity)).monospacedDigit()
                        }
                    }
                }
                Section(language.t("取餐点", "Pickup point")) {
                    Picker(language.t("取餐点", "Pickup point"), selection: $run.stop) {
                        ForEach(Catalog.stops.indices, id: \.self) { index in Text(Catalog.stops[index]).tag(index) }
                    }
                    .pickerStyle(.inline)
                    .labelsHidden()
                }
                Section {
                    let quote = run.quote()
                    row(language.t("商品", "Food"), quote.foodCents)
                    row(language.t("预收配送费", "Delivery prepaid"), quote.feeCents)
                    if quote.alreadyPaidCents > 0 { row(language.t("已预付", "Already prepaid"), -quote.alreadyPaidCents) }
                    if (run.balanceCents ?? 0) > 0 {
                        Toggle(language.t("使用饭搭子余额（\(Money.format(run.balanceCents ?? 0))）",
                                          "Use FoodBudies balance (\(Money.format(run.balanceCents ?? 0)))"), isOn: $run.useBalance)
                        if quote.walletCents > 0 { row(language.t("余额抵扣", "Paid from balance"), -quote.walletCents) }
                    }
                    if quote.refundCents > 0 {
                        row(language.t("退回原付款方式", "Refund to original payment"), quote.refundCents, bold: true)
                    } else {
                        row(language.t("本次刷卡", "Charge to card"), quote.cardCents, bold: true)
                    }
                } footer: {
                    Button(language.t("计费规则：成团后按截单人数平分 $50，多付的退入余额", "How pricing works: $50 split by everyone at cutoff; the difference returns to your balance")) {
                        showRules = true
                    }
                    .font(.footnote)
                }
                if let errorText {
                    Section { Text(errorText).foregroundStyle(Theme.tomato) }
                }
            }
            .scrollContentBackground(.hidden)
            .background(PaperBackground())
            .navigationTitle(language.t("核对预付", "Review prepay"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(language.t("取消", "Cancel")) { dismiss() } }
            }
            .safeAreaInset(edge: .bottom) { payButton }
            .sheet(isPresented: $showRules) { NavigationStack { ScrollView { MealPrepaymentRules().padding() } } }
            .onChange(of: run.quantities) { _ in operationID = UUID() }
            .onChange(of: run.stop) { _ in operationID = UUID() }
            .onChange(of: run.useBalance) { _ in operationID = UUID() }
        }
        .onAppear { router.modalDepth += 1 }
        .onDisappear { router.modalDepth -= 1 }
    }

    private func row(_ title: String, _ cents: Int, bold: Bool = false) -> some View {
        HStack {
            Text(title).fontWeight(bold ? .bold : .regular)
            Spacer()
            Text(Money.format(cents)).monospacedDigit().fontWeight(bold ? .bold : .regular)
                .foregroundStyle(bold ? Theme.tomato : Theme.ink)
        }
    }

    @ViewBuilder private var payButton: some View {
        let quote = run.quote()
        let title = quote.cardCents > 0
            ? language.t("确认付款 \(Money.format(quote.cardCents))", "Pay \(Money.format(quote.cardCents))")
            : language.t("确认", "Confirm")
        VStack {
            if let sheet = paymentSheet {
                Color.clear.frame(height: 0)
                    .paymentSheet(isPresented: $showPaymentSheet, paymentSheet: sheet, onCompletion: paymentFinished)
            }
            Button { auth.requireSignIn { Task { await startCheckout() } } } label: {
                Group { if run.busy { ProgressView().tint(.white) } else { Text(title).bold() } }
                    .frame(maxWidth: .infinity, minHeight: 50)
            }
            .buttonStyle(.borderedProminent)
            .disabled(run.busy || run.basketIsEmpty || !run.isOpen)
        }
        .padding(.horizontal, 16).padding(.vertical, 8)
        .background(.ultraThinMaterial)
    }

    private func startCheckout() async {
        errorText = nil
        do {
            let response = try await run.beginCheckout(operationID: operationID)
            if response.status == "completed" {
                finish()
                return
            }
            guard let secret = response.clientSecret, let key = response.publishableKey, let id = response.checkoutId else {
                errorText = L10n.errorMessage("payments_unavailable"); return
            }
            STPAPIClient.shared.publishableKey = key
            var configuration = PaymentSheet.Configuration()
            configuration.merchantDisplayName = response.merchantDisplayName ?? "FoodBudies"
            configuration.returnURL = "foodbudies://stripe-redirect"
            configuration.allowsDelayedPaymentMethods = false
            if let merchantID = Bundle.main.object(forInfoDictionaryKey: "FBApplePayMerchantID") as? String, !merchantID.isEmpty {
                configuration.applePay = .init(merchantId: merchantID, merchantCountryCode: "US")
            }
            checkoutID = id
            paymentSheet = PaymentSheet(paymentIntentClientSecret: secret, configuration: configuration)
            showPaymentSheet = true
        } catch {
            errorText = error.localizedDescription
            if (error as? APIError)?.code == "payment_changed" { operationID = UUID(); await run.refresh() }
        }
    }

    private func paymentFinished(_ result: PaymentSheetResult) {
        switch result {
        case .completed:
            guard let id = checkoutID else { return }
            Task {
                do { try await run.completeCheckout(id: id); finish() }
                catch { errorText = error.localizedDescription; await run.refresh() }
            }
        case .canceled:
            break
        case .failed(let error):
            errorText = error.localizedDescription
        }
    }

    private func finish() {
        operationID = UUID()
        dismiss()
        router.go(.orders)
    }
}

/// The current run's order: status, amounts and actions (edit / withdraw).
struct OrderDetailView: View {
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var router: Router
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    var inSheet = false
    @State private var confirmWithdraw = false
    @State private var errorText: String?

    var body: some View {
        Group {
            if let view = run.run, let payment = view.payment {
                card(view: view, payment: payment)
            } else {
                VStack(spacing: 10) {
                    Image("miner").interpolation(.none).resizable().scaledToFit().frame(width: 64)
                    Text(language.t("本趟还没有订单。去「搭」选餐吧！", "No order for this run yet. Pick something in Meals!"))
                        .font(.subheadline).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Button(language.t("去选餐", "Go to menu")) { dismiss(); router.go(.menu) }
                }
                .frame(maxWidth: .infinity).padding(24)
                .background(Theme.card, in: RoundedRectangle(cornerRadius: 16))
            }
        }
        .toolbar {
            if inSheet { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
        .navigationTitle(inSheet ? language.t("我的拼单", "My order") : "")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog(language.t("退出本趟？预付款会原路退回。", "Leave this run? Your prepayment will be refunded."),
                            isPresented: $confirmWithdraw, titleVisibility: .visible) {
            Button(language.t("退出本趟", "Leave run"), role: .destructive) {
                Task {
                    do { try await run.withdraw() } catch { errorText = error.localizedDescription }
                }
            }
        }
    }

    private func status(_ payment: RunPayment, _ view: RunView) -> String {
        switch payment.status {
        case "prepaid": return language.t("已预付 · 等待 9 点截单", "Prepaid · waiting for 9 AM cutoff")
        case "settled": return language.t("已成团 · 已结算", "Confirmed · settled")
        case "cancelled": return language.t("未成团 · 已原路退款", "Not enough people · refunded")
        case "withdrawn": return language.t("已退出 · 已退款", "Left · refunded")
        default: return payment.status
        }
    }

    private func card(view: RunView, payment: RunPayment) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack {
                Text(view.day).font(.headline)
                Spacer()
                Text(status(payment, view)).font(.subheadline.bold()).foregroundStyle(Theme.tomato)
            }
            if payment.status == "prepaid" || payment.status == "settled", let quantities = view.quantities {
                ForEach(BasketLine.lines(quantities)) { line in
                    HStack {
                        Text(line.item.name).font(.subheadline)
                        Spacer()
                        Text("× \(line.quantity)").foregroundStyle(.secondary)
                    }
                }
                if let stop = view.stop, Catalog.stops.indices.contains(stop) {
                    Label(Catalog.stops[stop], systemImage: "mappin.and.ellipse").font(.subheadline)
                }
            }
            Divider()
            amount(language.t("商品", "Food"), payment.foodCents)
            amount(language.t("预付合计", "Prepaid"), payment.prepaidCents)
            if payment.walletUsedCents > 0 { amount(language.t("其中余额", "From balance"), payment.walletUsedCents) }
            if let fee = payment.finalFeeCents, payment.status == "settled" {
                amount(language.t("实际配送费", "Actual delivery"), fee)
                amount(language.t("实付", "Final total"), payment.foodCents + fee, bold: true)
                amount(language.t("退入饭搭子余额", "Returned to balance"), payment.creditCents)
            }
            if payment.externalRefundCents > 0 {
                amount(language.t("原路退款", "Refunded to card"), payment.externalRefundCents)
            }
            if view.isOpen && payment.status == "prepaid" {
                HStack {
                    Button(language.t("修改餐品", "Edit items")) { dismiss(); router.go(.menu) }
                    Spacer()
                    Button(language.t("退出本趟", "Leave run"), role: .destructive) { confirmWithdraw = true }
                }
                .padding(.top, 4)
                .disabled(run.busy)
            }
            if let errorText { Text(errorText).font(.footnote).foregroundStyle(Theme.tomato) }
        }
        .padding(14)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 16))
        .padding(inSheet ? 16 : 0)
    }

    private func amount(_ title: String, _ cents: Int, bold: Bool = false) -> some View {
        HStack {
            Text(title).font(.subheadline).fontWeight(bold ? .bold : .regular)
            Spacer()
            Text(Money.format(cents)).font(.subheadline).monospacedDigit().fontWeight(bold ? .bold : .regular)
        }
    }
}
