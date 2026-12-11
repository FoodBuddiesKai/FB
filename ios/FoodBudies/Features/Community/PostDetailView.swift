import FoodBudiesKit
import SwiftUI

/// Post detail: full content, listing items with 「问这件」, and comments.
struct PostDetailView: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var router: Router
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let postID: String

    @State private var post: Post?
    @State private var comments: [Comment] = []
    @State private var missing = false
    @State private var draft = ""
    @State private var askingItem: ListingItem?
    @State private var sending = false
    @State private var errorText: String?
    @State private var reportingComment: Comment?
    @FocusState private var inputFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if let post {
                    header(post)
                    if !post.text.isEmpty { Text(post.text).font(.body) }
                    if let photo = post.photoURL {
                        RemoteImage(path: photo).frame(maxWidth: .infinity).frame(height: 280)
                            .clipShape(RoundedRectangle(cornerRadius: 14))
                    }
                    if let dish = Catalog.item(post.productId) {
                        Button { router.showDish(dish.id) } label: {
                            Label(dish.name, systemImage: "fork.knife").font(.subheadline.weight(.semibold))
                                .padding(.horizontal, 12).frame(minHeight: 36)
                                .background(Theme.straw, in: Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    if let items = post.items, !items.isEmpty { itemList(items) }
                    HStack {
                        LikeControl(post: post) { self.post = $0 }
                        Text("\(post.likeCount)").font(.caption).foregroundStyle(.secondary)
                    }
                    Divider()
                    Text(language.t("评论", "Comments")).font(.headline)
                    if comments.isEmpty {
                        Text(language.t("还没有评论。", "No comments yet.")).font(.subheadline).foregroundStyle(.secondary)
                    }
                    ForEach(comments) { comment in commentRow(comment) }
                } else if missing {
                    Text(language.t("这条内容已不存在。", "This post is no longer available.")).foregroundStyle(.secondary)
                } else {
                    ProgressView().frame(maxWidth: .infinity).padding(40)
                }
            }
            .padding(16)
        }
        .background(PaperBackground())
        .navigationTitle(post?.isMarket == true ? language.t("闲置清单", "Listing") : language.t("唠唠", "Talk"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .cancellationAction) { Button(language.t("关闭", "Close")) { dismiss() } }
            if let post {
                ToolbarItem(placement: .primaryAction) { PostActionsMenu(post: post) { dismiss() } }
            }
        }
        .safeAreaInset(edge: .bottom) { if post != nil { inputBar } }
        .task { await load() }
        .sheet(item: $reportingComment) { comment in ReportSheet(targetType: "comment", targetID: comment.id) }
        .onAppear { router.modalDepth += 1 }
        .onDisappear { router.modalDepth -= 1 }
    }

    private func load() async {
        do {
            post = try await CommunityAPI.post(postID)
            comments = try await CommunityAPI.comments(postID)
        } catch {
            if (error as? APIError)?.status == 404 { missing = true } else { errorText = error.localizedDescription }
        }
    }

    private func header(_ post: Post) -> some View {
        HStack(spacing: 10) {
            AvatarView(name: post.author.name, path: post.author.avatarURL, size: 40)
            VStack(alignment: .leading) {
                Text(post.author.name).font(.headline)
                Text(post.date.campusTime).font(.caption).foregroundStyle(.secondary)
            }
        }
    }

    private func itemList(_ items: [ListingItem]) -> some View {
        VStack(spacing: 10) {
            ForEach(items) { item in
                VStack(alignment: .leading, spacing: 8) {
                    if item.hasPhoto {
                        RemoteImage(path: item.photoURL).frame(maxWidth: .infinity).frame(height: 200)
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                    }
                    HStack {
                        Text(item.name).font(.headline)
                        Spacer()
                        Text(item.priceCents == 0 ? language.t("免费", "Free") : Money.format(item.priceCents))
                            .font(.headline).foregroundStyle(Theme.tomato)
                    }
                    Button {
                        auth.requireCommunityTerms {
                            askingItem = item
                            inputFocused = true
                        }
                    } label: {
                        Label(language.t("问这件", "Ask about this"), systemImage: "questionmark.bubble")
                            .font(.subheadline.bold()).frame(minHeight: 36)
                    }
                }
                .padding(12)
                .background(Theme.card, in: RoundedRectangle(cornerRadius: 14))
            }
        }
    }

    private func commentRow(_ comment: Comment) -> some View {
        HStack(alignment: .top, spacing: 8) {
            AvatarView(name: comment.author.name, path: comment.author.avatarURL, size: 30)
            VStack(alignment: .leading, spacing: 3) {
                HStack {
                    Text(comment.author.name).font(.subheadline.bold())
                    Text(Date(timeIntervalSince1970: comment.createdAt / 1000).campusTime).font(.caption).foregroundStyle(.secondary)
                }
                if let itemName = comment.itemName {
                    Text(language.t("问：\(itemName)", "About: \(itemName)")).font(.caption.bold()).foregroundStyle(Theme.tomato)
                }
                Text(comment.text).font(.subheadline)
            }
            Spacer()
        }
        .contextMenu {
            if comment.owned || auth.me?.isAdmin == true {
                Button(language.t("删除", "Delete"), role: .destructive) {
                    Task {
                        try? await CommunityAPI.deleteComment(comment.id)
                        comments.removeAll { $0.id == comment.id }
                    }
                }
            }
            if !comment.owned {
                Button(language.t("举报", "Report")) { auth.requireSignIn { reportingComment = comment } }
                Button(language.t("屏蔽此用户", "Block this user"), role: .destructive) {
                    Task {
                        try? await CommunityAPI.block(userID: comment.authorId)
                        comments.removeAll { $0.authorId == comment.authorId }
                    }
                }
            }
        }
    }

    private var inputBar: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let item = askingItem {
                HStack {
                    Text(language.t("问这件：\(item.name)", "Asking about: \(item.name)")).font(.caption.bold())
                    Button { askingItem = nil } label: { Image(systemName: "xmark.circle.fill") }
                        .accessibilityLabel(language.t("取消问这件", "Stop asking about this item"))
                }
                .foregroundStyle(Theme.tomato)
            }
            if let errorText { Text(errorText).font(.caption).foregroundStyle(Theme.tomato) }
            HStack {
                TextField(language.t("写评论…", "Write a comment…"), text: $draft, axis: .vertical)
                    .lineLimit(1...4)
                    .focused($inputFocused)
                    .padding(.horizontal, 12).padding(.vertical, 10)
                    .background(Color.white, in: RoundedRectangle(cornerRadius: 18))
                    .onTapGesture { if auth.me?.termsAccepted != true { auth.requireCommunityTerms {} } }
                Button { Task { await send() } } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.system(size: 32))
                }
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || sending)
                .accessibilityLabel(language.t("发送", "Send"))
            }
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(.ultraThinMaterial)
    }

    private func send() async {
        guard auth.me?.termsAccepted == true else { auth.requireCommunityTerms {}; return }
        sending = true
        defer { sending = false }
        do {
            comments = try await CommunityAPI.addComment(postID, text: draft.trimmingCharacters(in: .whitespacesAndNewlines),
                                                         itemID: askingItem?.id)
            draft = ""
            askingItem = nil
            errorText = nil
        } catch { errorText = error.localizedDescription }
    }
}
