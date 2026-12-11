import Foundation
import SwiftUI

/// One shared run state for the header, menu, orders and hall. Polls the server about every
/// 3 seconds while the app is active, keeps the basket outside every view, and runs checkout.
@MainActor
final class RunStore: ObservableObject {
    @Published private(set) var run: RunView?
    @Published private(set) var clockOffset: TimeInterval = 0
    @Published private(set) var loadFailed = false
    @Published var quantities: [Int] = Array(repeating: 0, count: Catalog.items.count)
    @Published var stop: Int = 0
    @Published var useBalance = true
    @Published private(set) var busy = false

    private let api = APIClient.shared
    private var poller: Task<Void, Never>?
    private var seededFromServer = false

    var day: String? { run?.day }
    var count: Int { run?.count ?? 0 }
    var isOpen: Bool { run?.isOpen ?? false }
    var balanceCents: Int? { run?.wallet.balanceCents }
    var foodCents: Int { Catalog.foodCents(quantities) }
    var basketIsEmpty: Bool { quantities.allSatisfy { $0 == 0 } }
    var basketChanged: Bool { run?.quantities != nil && (run?.quantities != quantities || run?.stop != stop) }

    /// Amount shown in the menu's bottom bar.
    var displayTotalCents: Int? {
        guard let run else { return nil }
        if let payment = run.payment, !basketChanged {
            switch payment.status {
            case "settled": return payment.foodCents + (payment.finalFeeCents ?? 0)
            case "prepaid": return payment.prepaidCents
            default: break
            }
        }
        return basketIsEmpty ? 0 : foodCents + Catalog.prepaidFeeCents
    }

    // MARK: Sync

    func startPolling() {
        guard poller == nil else { return }
        poller = Task { [weak self] in
            while !Task.isCancelled {
                await self?.refresh()
                try? await Task.sleep(nanoseconds: 3_000_000_000)
            }
        }
    }

    func stopPolling() {
        poller?.cancel()
        poller = nil
    }

    func refresh() async {
        do {
            let requested = Date()
            let view: RunView = try await api.request("GET", "/api/runs/\(Catalog.runID)")
            let received = Date()
            let midpoint = requested.addingTimeInterval(received.timeIntervalSince(requested) / 2)
            clockOffset = view.serverNow / 1000 - midpoint.timeIntervalSince1970
            apply(view)
            loadFailed = false
        } catch {
            loadFailed = run == nil
        }
    }

    /// Loads the user's saved basket once, so an existing order shows its items.
    private func apply(_ view: RunView) {
        if run?.day != view.day { seededFromServer = false }
        run = view
        if !seededFromServer, let saved = view.quantities, saved.count == quantities.count {
            quantities = saved
            stop = view.stop ?? 0
            seededFromServer = true
        } else if !view.joined && !seededFromServer {
            seededFromServer = true
        }
    }

    func resetForAccountChange() {
        seededFromServer = false
        quantities = Array(repeating: 0, count: Catalog.items.count)
        Task { await refresh() }
    }

    // MARK: Basket

    func quantity(of item: MenuItem) -> Int {
        guard let index = Catalog.items.firstIndex(of: item) else { return 0 }
        return quantities[index]
    }

    func change(_ item: MenuItem, by delta: Int) {
        guard let index = Catalog.items.firstIndex(of: item) else { return }
        quantities[index] = min(Catalog.maxQuantity, max(0, quantities[index] + delta))
    }

    // MARK: Checkout

    /// Quote shown on the review screen before paying.
    struct Quote {
        let foodCents: Int
        let feeCents: Int
        let alreadyPaidCents: Int
        let walletCents: Int
        let cardCents: Int
        let refundCents: Int
    }

    func quote() -> Quote {
        let previous = run?.hasPrepaid == true ? run?.payment : nil
        let paid = (previous?.walletUsedCents ?? 0) + (previous?.externalPaidCents ?? 0)
        let difference = foodCents + Catalog.prepaidFeeCents - paid
        let wallet = useBalance ? min(balanceCents ?? 0, max(0, difference)) : 0
        return Quote(foodCents: foodCents, feeCents: Catalog.prepaidFeeCents, alreadyPaidCents: paid,
                     walletCents: wallet, cardCents: max(0, difference) - wallet, refundCents: max(0, -difference))
    }

    /// Starts a checkout. Returns the PaymentSheet details when card money is needed.
    func beginCheckout(operationID: UUID) async throws -> CheckoutResponse {
        guard let run else { throw APIError.network }
        busy = true
        defer { busy = false }
        let body = OrderRequest(quantities: quantities, stop: stop, useBalance: useBalance,
                                revision: run.paymentRevision, operationId: operationID.uuidString.lowercased())
        let response: CheckoutResponse = try await api.request("POST", "/api/runs/\(Catalog.runID)/checkout",
                                                               query: ["day": run.day], body: body)
        if let updated = response.run { self.run = updated }
        return response
    }

    /// Called after Stripe's PaymentSheet reports success.
    func completeCheckout(id: String) async throws {
        busy = true
        defer { busy = false }
        // The card may take a moment to settle; retry briefly while Stripe finishes.
        var lastError: Error = APIError.network
        for attempt in 0..<5 {
            do {
                let response: CheckoutResponse = try await api.request("POST", "/api/checkouts/\(id)/complete")
                if let updated = response.run { run = updated }
                return
            } catch let error as APIError where error.code == "payment_incomplete" {
                lastError = error
                try? await Task.sleep(nanoseconds: UInt64(1_000_000_000 * (attempt + 1)))
            }
        }
        throw lastError
    }

    func withdraw() async throws {
        guard let run else { return }
        busy = true
        defer { busy = false }
        let body = WithdrawRequest(operationId: UUID().uuidString.lowercased(), revision: run.paymentRevision, useBalance: false)
        let updated: RunView = try await api.request("DELETE", "/api/runs/\(Catalog.runID)", query: ["day": run.day], body: body)
        self.run = updated
        quantities = Array(repeating: 0, count: Catalog.items.count)
    }
}
