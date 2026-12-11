import AuthenticationServices
import Foundation
import SwiftUI

/// Signed-in state. Browsing the menu, run and community works signed out; paying, posting
/// and the reminder hall ask the user to sign in with Apple first.
@MainActor
final class AuthStore: ObservableObject {
    @Published private(set) var me: Me?
    @Published var showSignIn = false
    @Published var showTerms = false
    @Published var lastError: String?

    private let api = APIClient.shared
    private var afterSignIn: (@MainActor () -> Void)?

    var isSignedIn: Bool { me != nil }

    init() {
        NotificationCenter.default.addObserver(forName: .sessionExpired, object: nil, queue: .main) { [weak self] _ in
            Task { @MainActor in self?.clearSession() }
        }
    }

    func restore() async {
        guard api.token != nil else { return }
        do { me = try await api.request("GET", "/api/me") }
        catch let error as APIError where error.status == 401 { clearSession() }
        catch {}
    }

    /// Runs `action` now if signed in, otherwise after the user signs in.
    func requireSignIn(_ action: @escaping @MainActor () -> Void) {
        if isSignedIn { action() } else { afterSignIn = action; showSignIn = true }
    }

    /// Like requireSignIn, but also requires accepting the community rules (UGC guideline 1.2).
    func requireCommunityTerms(_ action: @escaping @MainActor () -> Void) {
        requireSignIn { [weak self] in
            guard let self else { return }
            if self.me?.termsAccepted == true { action() } else { self.afterSignIn = action; self.showTerms = true }
        }
    }

    func handleApple(_ result: Result<ASAuthorization, Error>) async {
        switch result {
        case .failure(let error):
            if (error as? ASAuthorizationError)?.code != .canceled { lastError = L10n.errorMessage("network") }
        case .success(let authorization):
            guard let credential = authorization.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = credential.identityToken, let token = String(data: tokenData, encoding: .utf8) else {
                lastError = L10n.errorMessage("invalid_token"); return
            }
            let name = [credential.fullName?.givenName, credential.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
            struct Body: Encodable { let identityToken: String; let fullName: String }
            do {
                let response: SignInResponse = try await api.request("POST", "/api/auth/apple", body: Body(identityToken: token, fullName: name))
                api.token = response.token
                me = try await api.request("GET", "/api/me")
                showSignIn = false
                let next = afterSignIn
                afterSignIn = nil
                next?()
            } catch { lastError = error.localizedDescription }
        }
    }

    func acceptTerms() async {
        struct Body: Encodable { let acceptTerms = true }
        do {
            me = try await api.request("PATCH", "/api/me", body: Body())
            showTerms = false
            let next = afterSignIn
            afterSignIn = nil
            next?()
        } catch { lastError = error.localizedDescription }
    }

    func refresh() async {
        if let updated: Me = try? await api.request("GET", "/api/me") { me = updated }
    }

    func update(_ me: Me) { self.me = me }

    func signOut() async {
        _ = try? await api.raw("POST", "/api/auth/signout")
        clearSession()
    }

    func deleteAccount() async throws {
        try await api.raw("DELETE", "/api/me")
        clearSession()
    }

    private func clearSession() {
        api.token = nil
        me = nil
    }
}
