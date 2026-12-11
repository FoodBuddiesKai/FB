import FoodBudiesKit
import SwiftUI

/// 个人设置: the kit's profile / DaDa outfit / my posts / my likes, plus account and safety settings.
struct ProfileView: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var accounts: AccountHolder
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var confirmDelete = false
    @State private var deleteError: String?
    @State private var showBlocked = false
    @State private var showReports = false

    var body: some View {
        if !auth.isSignedIn {
            ScrollView {
                SignInPrompt(message: language.t("登录后设置昵称、头像和搭搭的造型。", "Sign in to set your name, photo and DaDa’s outfit."))
                links.padding(16)
            }
        } else {
            ScrollView {
                VStack(spacing: 14) {
                    if let account = accounts.account {
                        MealPersonalSettings(account: account, loadPosts: loadPosts, openPost: { router.openPostID = $0.id })
                    }
                    VStack(spacing: 0) {
                        if auth.me?.isAdmin == true {
                            row(language.t("举报处理（管理员）", "Reports (admin)"), systemImage: "exclamationmark.shield") { showReports = true }
                            Divider()
                        }
                        row(language.t("屏蔽的用户", "Blocked users"), systemImage: "hand.raised") { showBlocked = true }
                        Divider()
                        links
                        Divider()
                        row(language.t("退出登录", "Sign out"), systemImage: "rectangle.portrait.and.arrow.right") {
                            Task { await auth.signOut() }
                        }
                        Divider()
                        row(language.t("删除账号", "Delete account"), systemImage: "trash", destructive: true) { confirmDelete = true }
                    }
                    .background(Theme.card, in: RoundedRectangle(cornerRadius: 15))
                    if let deleteError { Text(deleteError).font(.footnote).foregroundStyle(Theme.tomato) }
                    Text(versionText).font(.caption2).foregroundStyle(.secondary)
                }
                .padding(16)
            }
            .sheet(isPresented: $showBlocked) { BlockedUsersSheet() }
            .sheet(isPresented: $showReports) { AdminReportsSheet() }
            .confirmationDialog(language.t("删除账号后，你的资料、帖子、评论和图片都会被删除，且无法恢复。",
                                           "Deleting your account removes your profile, posts, comments and photos. This can’t be undone."),
                                isPresented: $confirmDelete, titleVisibility: .visible) {
                Button(language.t("永久删除账号", "Delete account permanently"), role: .destructive) {
                    Task {
                        do { try await auth.deleteAccount(); deleteError = nil }
                        catch { deleteError = error.localizedDescription }
                    }
                }
            }
        }
    }

    private var versionText: String {
        let version = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? ""
        let build = Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? ""
        return "FoodBudies 饭搭子 \(version) (\(build))"
    }

    private var links: some View {
        VStack(spacing: 0) {
            link(language.t("社区规范与用户协议", "Community rules & terms"), "terms", "doc.text")
            Divider()
            link(language.t("隐私政策", "Privacy policy"), "privacy", "lock.shield")
            Divider()
            link(language.t("帮助与联系我们", "Help & contact"), "support", "questionmark.circle")
        }
    }

    private func link(_ title: String, _ path: String, _ symbol: String) -> some View {
        Link(destination: APIClient.shared.baseURL.appendingPathComponent(path)) {
            HStack {
                Label(title, systemImage: symbol)
                Spacer()
                Image(systemName: "arrow.up.right").font(.caption)
            }
            .padding(.horizontal, 12).frame(minHeight: 48).contentShape(Rectangle())
        }
        .foregroundStyle(Theme.ink)
    }

    private func row(_ title: String, systemImage: String, destructive: Bool = false, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            HStack {
                Label(title, systemImage: systemImage)
                Spacer()
            }
            .padding(.horizontal, 12).frame(minHeight: 48).contentShape(Rectangle())
            .foregroundStyle(destructive ? Theme.tomato : Theme.ink)
        }
        .buttonStyle(.plain)
    }

    private func loadPosts(_ scope: PersonalPostScope) async throws -> [ProfilePostSummary] {
        let posts = try await CommunityAPI.activity(scope == .own ? "posts" : "likes")
        return posts.map { post in
            let title: String
            if !post.text.isEmpty { title = post.text }
            else if let items = post.items, !items.isEmpty { title = items.map(\.name).joined(separator: "、") }
            else { title = L10n.language.t("[图片]", "[Photo]") }
            return ProfilePostSummary(id: post.profileKey, authorID: post.authorId, title: title, publishedAt: post.date)
        }
    }
}

struct BlockedUsersSheet: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var users: [BlockedUser] = []
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            List {
                if loaded && users.isEmpty { Text(language.t("没有屏蔽任何人。", "You haven’t blocked anyone.")).foregroundStyle(.secondary) }
                ForEach(users) { user in
                    HStack {
                        Text(user.name)
                        Spacer()
                        Button(language.t("取消屏蔽", "Unblock")) {
                            Task { try? await CommunityAPI.unblock(userID: user.id); users.removeAll { $0.id == user.id } }
                        }
                    }
                }
            }
            .task { users = (try? await CommunityAPI.blocked()) ?? []; loaded = true }
            .navigationTitle(language.t("屏蔽的用户", "Blocked users"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
    }
}

/// Admins: open reports, remove the content or dismiss.
struct AdminReportsSheet: View {
    struct Report: Decodable, Identifiable {
        let id: Int
        let target_type: String
        let target_id: String
        let reason: String
        let created_at: Double
    }
    struct ReportList: Decodable { let reports: [Report] }
    struct Resolve: Encodable { let remove: Bool }

    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var reports: [Report] = []
    @State private var loaded = false

    var body: some View {
        NavigationStack {
            List {
                if loaded && reports.isEmpty { Text(language.t("没有待处理的举报。", "No open reports.")).foregroundStyle(.secondary) }
                ForEach(reports) { report in
                    VStack(alignment: .leading, spacing: 6) {
                        Text("\(report.target_type) · \(report.reason)").font(.subheadline.bold())
                        Text(Date(timeIntervalSince1970: report.created_at / 1000).campusTime).font(.caption).foregroundStyle(.secondary)
                        HStack {
                            if report.target_type == "post" {
                                Button(language.t("查看", "View")) { dismiss(); router.openPostID = report.target_id }
                            }
                            Spacer()
                            Button(language.t("忽略", "Dismiss")) { Task { await resolve(report, remove: false) } }
                            Button(language.t("移除", "Remove"), role: .destructive) { Task { await resolve(report, remove: true) } }
                        }
                        .buttonStyle(.bordered)
                    }
                }
            }
            .task { await load() }
            .refreshable { await load() }
            .navigationTitle(language.t("举报处理", "Reports"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
    }

    private func load() async {
        let list: ReportList? = try? await APIClient.shared.request("GET", "/api/reports")
        reports = list?.reports ?? []
        loaded = true
    }

    private func resolve(_ report: Report, remove: Bool) async {
        _ = try? await APIClient.shared.raw("POST", "/api/reports/\(report.id)", body: Resolve(remove: remove))
        reports.removeAll { $0.target_type == report.target_type && $0.target_id == report.target_id }
    }
}
