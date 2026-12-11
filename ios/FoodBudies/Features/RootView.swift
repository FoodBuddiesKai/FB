import FoodBudiesKit
import SwiftUI

/// Fixed brand row + run header + navigation above the page for the current destination.
struct RootView: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var accounts: AccountHolder
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        VStack(spacing: 0) {
            VStack(spacing: 6) {
                HStack {
                    Image("wordmark").resizable().scaledToFit().frame(height: 30)
                        .accessibilityLabel("FoodBudies 饭搭子")
                    Spacer()
                    MealLanguagePicker()
                }
                OutfitScope(account: accounts.account) { runHeader }
                MealNavigationTabs(destination: Binding(get: { router.destination }, set: { router.go($0) }))
            }
            .padding(.horizontal, 16)
            .padding(.top, 4)

            page
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(PaperBackground())
        .onAppear { run.startPolling() }
        .sheet(isPresented: $router.showInvite) { InviteSheet() }
        .sheet(isPresented: $auth.showSignIn) { SignInSheet() }
        .sheet(isPresented: $auth.showTerms) { TermsSheet() }
        .sheet(item: Binding(get: { router.openPostID.map { PostRef(id: $0) } }, set: { router.openPostID = $0?.id })) { ref in
            NavigationStack { PostDetailView(postID: ref.id) }
        }
        .alert(language.t("提示", "Notice"), isPresented: Binding(get: { auth.lastError != nil }, set: { if !$0 { auth.lastError = nil } })) {
            Button(language.t("好", "OK")) { auth.lastError = nil }
        } message: { Text(auth.lastError ?? "") }
    }

    @ViewBuilder private var runHeader: some View {
        if let view = run.run {
            CampusRunHeader(count: view.count, cutoff: view.cutoffDate, closed: !view.isOpen,
                            serverClockOffset: run.clockOffset,
                            allowsMinerHint: router.modalDepth == 0,
                            minerActivity: router.interactionSerial) {
                router.showInvite = true
            }
        } else {
            VStack(spacing: 8) {
                if run.loadFailed {
                    Text(language.t("暂时连不上服务器", "Can’t reach the server")).font(.subheadline.bold())
                    Button(language.t("重试", "Retry")) { Task { await run.refresh() } }
                } else {
                    ProgressView()
                }
            }
            .frame(maxWidth: .infinity, minHeight: 150)
            .background(Theme.straw, in: RoundedRectangle(cornerRadius: 22))
        }
    }

    @ViewBuilder private var page: some View {
        switch router.destination {
        case .menu: MenuView()
        case .community: CommunityView()
        case .hall: HallView()
        case .orders: OrdersView()
        case .profile: ProfileView()
        }
    }
}

private struct PostRef: Identifiable { let id: String }

/// Supplies the signed-in user's DaDa outfit to the header and its Q&A.
struct OutfitScope<Content: View>: View {
    let account: MealPersonalAccount?
    @ViewBuilder let content: () -> Content

    var body: some View {
        if let account { Observed(account: account, content: content) } else { content() }
    }

    private struct Observed: View {
        @ObservedObject var account: MealPersonalAccount
        let content: () -> Content
        var body: some View {
            content()
                .environment(\.dadaOutfit, account.data.outfit)
                .task { await account.load() }
        }
    }
}

/// Prompt shown in place of features that need an account.
struct SignInPrompt: View {
    @EnvironmentObject private var auth: AuthStore
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let message: String

    var body: some View {
        VStack(spacing: 14) {
            Image("miner").interpolation(.none).resizable().scaledToFit().frame(width: 70)
            Text(message).multilineTextAlignment(.center).font(.subheadline)
            Button { auth.showSignIn = true } label: {
                Text(language.t("登录", "Sign in")).bold().frame(maxWidth: 220, minHeight: 44)
            }
            .buttonStyle(.borderedProminent)
        }
        .padding(24)
        .frame(maxWidth: .infinity)
    }
}

/// Image from the API host. Media URLs are public; hall photos need the session token.
struct RemoteImage: View {
    let path: String?
    var authorized = false
    @State private var image: UIImage?
    @State private var failed = false

    var body: some View {
        ZStack {
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else if failed {
                Color.secondary.opacity(0.12).overlay(Image(systemName: "photo").foregroundStyle(.secondary))
            } else {
                Color.secondary.opacity(0.08).overlay(ProgressView())
            }
        }
        .task(id: path) { await load() }
    }

    private func load() async {
        guard let path else { failed = true; return }
        if let cached = ImageCache.shared.object(forKey: path as NSString) { image = cached; return }
        do {
            let data: Data
            if authorized, !path.hasPrefix("/media/") {
                var relative = path
                var query: [String: String] = [:]
                if let components = URLComponents(string: path) {
                    relative = components.path
                    for item in components.queryItems ?? [] { query[item.name] = item.value ?? "" }
                }
                data = try await APIClient.shared.raw("GET", relative, query: query)
            } else if let url = APIClient.shared.absolute(path) {
                data = try await URLSession.shared.data(from: url).0
            } else { failed = true; return }
            if let decoded = UIImage(data: data) {
                ImageCache.shared.setObject(decoded, forKey: path as NSString)
                image = decoded
            } else { failed = true }
        } catch { failed = true }
    }
}

enum ImageCache {
    static let shared: NSCache<NSString, UIImage> = {
        let cache = NSCache<NSString, UIImage>()
        cache.countLimit = 200
        return cache
    }()
}

/// Round avatar with the name's first character as a fallback.
struct AvatarView: View {
    let name: String
    let path: String?
    var size: CGFloat = 36

    var body: some View {
        ZStack {
            if path != nil {
                RemoteImage(path: path)
            } else {
                Circle().fill(Color(red: 1, green: 0.87, blue: 0.62))
                Text(String(name.prefix(1))).font(.system(size: size * 0.42, weight: .semibold))
            }
        }
        .frame(width: size, height: size)
        .clipShape(Circle())
        .accessibilityHidden(true)
    }
}

extension Date {
    /// Short time in the run's time zone (America/Chicago).
    var campusTime: String {
        let formatter = DateFormatter()
        formatter.timeZone = TimeZone(identifier: "America/Chicago")
        formatter.dateFormat = Calendar.current.isDateInToday(self) ? "HH:mm" : "M/d HH:mm"
        return formatter.string(from: self)
    }
}
