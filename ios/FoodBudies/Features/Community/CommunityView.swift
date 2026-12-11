import FoodBudiesKit
import SwiftUI

/// 社区: 唠唠 (talk about today's run) and 闲置 (campus secondhand listings).
struct CommunityView: View {
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 8) {
                tab(language.t("唠唠", "Talk"), .talk)
                tab(language.t("闲置", "Secondhand"), .market)
                Spacer()
            }
            .padding(.horizontal, 16).padding(.vertical, 6)
            switch router.communityTab {
            case .talk: TalkFeed()
            case .market: MarketFeed()
            }
        }
    }

    private func tab(_ title: String, _ value: Router.CommunityTab) -> some View {
        let active = router.communityTab == value
        return Button { router.communityTab = value; router.interactionSerial += 1 } label: {
            Text(title).font(.subheadline.weight(.semibold))
                .padding(.horizontal, 14).frame(minHeight: 36)
                .background(active ? Theme.tomato : Theme.card, in: Capsule())
                .foregroundStyle(active ? Color.white : Theme.ink)
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(active ? [.isSelected] : [])
    }
}

/// Loads and refreshes one feed.
@MainActor
final class FeedModel: ObservableObject {
    @Published var posts: [Post] = []
    @Published var loading = false
    @Published var errorText: String?

    func load(topic: String, day: String?) async {
        if topic == "meal" && day == nil { return }
        loading = posts.isEmpty
        defer { loading = false }
        do { posts = try await CommunityAPI.posts(topic: topic, day: day); errorText = nil }
        catch { errorText = error.localizedDescription }
    }

    func replace(_ post: Post) {
        if let index = posts.firstIndex(where: { $0.id == post.id }) { posts[index] = post }
    }

    func remove(_ id: String) { posts.removeAll { $0.id == id } }
}

struct TalkFeed: View {
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @StateObject private var feed = FeedModel()

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                if feed.loading { ProgressView().padding() }
                if !feed.loading && feed.posts.isEmpty {
                    Text(language.t("今天还没人唠，来说第一句吧。", "No posts yet today. Say hi!"))
                        .font(.subheadline).foregroundStyle(.secondary).padding(.top, 30)
                }
                ForEach(feed.posts) { post in PostCard(post: post, feed: feed) }
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
        }
        .refreshable { await feed.load(topic: "meal", day: run.day) }
        .task(id: run.day) { await feed.load(topic: "meal", day: run.day) }
        .safeAreaInset(edge: .bottom) { composer }
    }

    @ViewBuilder private var composer: some View {
        VStack(spacing: 6) {
            if auth.me?.termsAccepted == true {
                DishLinkPicker(productID: $router.talkProductID)
                TalkQuickComposer(draft: $router.talkDraft) { draft in
                    let (day, productID) = await MainActor.run { (run.day, router.talkProductID) }
                    guard let day else { throw APIError.network }
                    let post = try await CommunityAPI.publishTalk(day: day, text: draft.text.trimmingCharacters(in: .whitespacesAndNewlines),
                                                                  jpeg: draft.jpeg, productID: productID)
                    await MainActor.run {
                        router.talkProductID = nil
                        feed.posts.insert(post, at: 0)
                    }
                }
            } else {
                Button { auth.requireCommunityTerms {} } label: {
                    Label(language.t("登录后参与唠唠", "Sign in to join the talk"), systemImage: "bubble.left.and.bubble.right")
                        .font(.subheadline.bold()).frame(maxWidth: .infinity, minHeight: 46)
                }
                .buttonStyle(.borderedProminent)
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 6)
        .background(.ultraThinMaterial)
    }
}

/// 关联餐品: attach one menu dish to a 唠唠 post.
private struct DishLinkPicker: View {
    @Binding var productID: String?
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        HStack {
            Menu {
                Button(language.t("不关联", "None")) { productID = nil }
                ForEach(Catalog.items) { item in Button(item.name) { productID = item.id } }
            } label: {
                Label(Catalog.item(productID)?.name ?? language.t("关联餐品", "Link a dish"), systemImage: "fork.knife")
                    .font(.caption.weight(.semibold)).lineLimit(1)
                    .padding(.horizontal, 10).frame(minHeight: 30)
                    .background(productID == nil ? Theme.card : Theme.straw, in: Capsule())
            }
            Spacer()
        }
    }
}

struct MarketFeed: View {
    @EnvironmentObject private var auth: AuthStore
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @StateObject private var feed = FeedModel()
    @State private var composing = false

    var body: some View {
        ScrollView {
            LazyVStack(spacing: 10) {
                if feed.loading { ProgressView().padding() }
                if !feed.loading && feed.posts.isEmpty {
                    Text(language.t("还没有闲置，发第一份清单吧。", "No listings yet."))
                        .font(.subheadline).foregroundStyle(.secondary).padding(.top, 30)
                }
                ForEach(feed.posts) { post in PostCard(post: post, feed: feed) }
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
        }
        .refreshable { await feed.load(topic: "secondhand", day: nil) }
        .task { await feed.load(topic: "secondhand", day: nil) }
        .safeAreaInset(edge: .bottom) {
            MarketListingBar { auth.requireCommunityTerms { composing = true } }
                .padding(.horizontal, 16).padding(.vertical, 8)
                .background(.ultraThinMaterial)
        }
        .sheet(isPresented: $composing) {
            NavigationStack {
                MovingSaleComposer(
                    publish: { items in
                        let post = try await CommunityAPI.publishListing(items)
                        await MainActor.run { feed.posts.insert(post, at: 0) }
                    },
                    onPublished: { composing = false },
                    onCancel: { composing = false })
                .navigationTitle(language.t("发闲置", "New listing"))
                .navigationBarTitleDisplayMode(.inline)
            }
        }
    }
}

/// One post in either feed. Tapping opens the detail with comments.
struct PostCard: View {
    @EnvironmentObject private var router: Router
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var accounts: AccountHolder
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let post: Post
    @ObservedObject var feed: FeedModel

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                AvatarView(name: post.author.name, path: post.author.avatarURL, size: 32)
                VStack(alignment: .leading, spacing: 1) {
                    Text(post.author.name).font(.subheadline.bold())
                    Text(post.date.campusTime).font(.caption).foregroundStyle(.secondary)
                }
                Spacer()
                PostActionsMenu(post: post, onRemoved: { feed.remove(post.id) })
            }
            if !post.text.isEmpty { Text(post.text).font(.body).foregroundStyle(Theme.ink) }
            if let photo = post.photoURL {
                RemoteImage(path: photo).frame(maxWidth: .infinity).frame(height: 200)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
            }
            if let items = post.items, !items.isEmpty { ListingItemsPreview(items: items) }
            if let dish = Catalog.item(post.productId) {
                Button { router.showDish(dish.id) } label: {
                    Label(dish.name, systemImage: "fork.knife").font(.caption.weight(.semibold))
                        .padding(.horizontal, 10).frame(minHeight: 30)
                        .background(Theme.straw, in: Capsule())
                }
                .buttonStyle(.plain)
            }
            HStack(spacing: 4) {
                LikeControl(post: post, onChange: feed.replace)
                Text("\(post.likeCount)").font(.caption).foregroundStyle(.secondary)
                Spacer().frame(width: 12)
                Image(systemName: "bubble.right").foregroundStyle(.secondary)
                Text("\(post.commentCount)").font(.caption).foregroundStyle(.secondary)
                Spacer()
                if post.isMarket {
                    Text(language.t("问这件 / 评论", "Ask / comment")).font(.caption.bold()).foregroundStyle(Theme.tomato)
                }
            }
        }
        .padding(12)
        .background(Theme.card, in: RoundedRectangle(cornerRadius: 16))
        .contentShape(Rectangle())
        .onTapGesture { router.openPostID = post.id }
        .accessibilityAddTraits(.isButton)
    }
}

/// Like button: the kit's MealPostLikeButton when signed in, otherwise a sign-in prompt.
struct LikeControl: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var accounts: AccountHolder
    let post: Post
    let onChange: (Post) -> Void

    var body: some View {
        if let account = accounts.account, auth.isSignedIn {
            MealPostLikeButton(account: account, post: post.profileKey)
                .simultaneousGesture(TapGesture().onEnded {
                    Task {
                        try? await Task.sleep(nanoseconds: 800_000_000)
                        if let fresh = try? await CommunityAPI.post(post.id) { onChange(fresh) }
                    }
                })
        } else {
            Button { auth.showSignIn = true } label: {
                Image(systemName: "heart").foregroundStyle(.secondary).frame(width: 44, height: 44)
            }
            .buttonStyle(.plain)
        }
    }
}

struct ListingItemsPreview: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let items: [ListingItem]

    var body: some View {
        VStack(spacing: 6) {
            ForEach(items) { item in
                HStack(spacing: 10) {
                    if item.hasPhoto {
                        RemoteImage(path: item.photoURL).frame(width: 48, height: 48)
                            .clipShape(RoundedRectangle(cornerRadius: 8))
                    } else {
                        RoundedRectangle(cornerRadius: 8).fill(Theme.straw.opacity(0.5)).frame(width: 48, height: 48)
                            .overlay(Image(systemName: "shippingbox").foregroundStyle(Theme.umber))
                    }
                    Text(item.name).font(.subheadline).lineLimit(2)
                    Spacer()
                    Text(item.priceCents == 0 ? language.t("免费", "Free") : Money.format(item.priceCents))
                        .font(.subheadline.bold()).foregroundStyle(Theme.tomato)
                }
            }
        }
    }
}

/// "…" menu on posts: report, block the author, or delete your own post.
struct PostActionsMenu: View {
    @EnvironmentObject private var auth: AuthStore
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let post: Post
    let onRemoved: () -> Void
    @State private var reporting = false
    @State private var confirmBlock = false
    @State private var confirmDelete = false

    var body: some View {
        Menu {
            if post.owned || auth.me?.isAdmin == true {
                Button(language.t("删除", "Delete"), role: .destructive) { confirmDelete = true }
            }
            if !post.owned {
                Button(language.t("举报", "Report")) { auth.requireSignIn { reporting = true } }
                Button(language.t("屏蔽此用户", "Block this user"), role: .destructive) { auth.requireSignIn { confirmBlock = true } }
            }
        } label: {
            Image(systemName: "ellipsis").frame(width: 44, height: 44).foregroundStyle(.secondary)
        }
        .accessibilityLabel(language.t("更多操作", "More actions"))
        .sheet(isPresented: $reporting) { ReportSheet(targetType: "post", targetID: post.id) }
        .confirmationDialog(language.t("屏蔽后将不再看到 TA 的内容。", "You won’t see their posts anymore."),
                            isPresented: $confirmBlock, titleVisibility: .visible) {
            Button(language.t("屏蔽", "Block"), role: .destructive) {
                Task { try? await CommunityAPI.block(userID: post.authorId); onRemoved() }
            }
        }
        .confirmationDialog(language.t("删除这条帖子？", "Delete this post?"), isPresented: $confirmDelete, titleVisibility: .visible) {
            Button(language.t("删除", "Delete"), role: .destructive) {
                Task { try? await CommunityAPI.deletePost(post.id); onRemoved() }
            }
        }
    }
}

/// Report with a reason (UGC guideline 1.2). Reviewed by admins within 24 hours.
struct ReportSheet: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let targetType: String
    let targetID: String
    @State private var sent = false

    private var reasons: [String] {
        [language.t("垃圾广告", "Spam"), language.t("骚扰或仇恨", "Harassment or hate"),
         language.t("色情或暴力", "Sexual or violent content"), language.t("诈骗", "Scam"), language.t("其他", "Other")]
    }

    var body: some View {
        NavigationStack {
            List {
                if sent {
                    Label(language.t("已收到举报，我们会在 24 小时内处理。", "Thanks. We review reports within 24 hours."),
                          systemImage: "checkmark.seal")
                } else {
                    ForEach(reasons, id: \.self) { reason in
                        Button(reason) {
                            Task {
                                try? await CommunityAPI.report(type: targetType, id: targetID, reason: reason)
                                sent = true
                            }
                        }
                    }
                }
            }
            .navigationTitle(language.t("举报", "Report"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
        }
        .presentationDetents([.medium])
    }
}
