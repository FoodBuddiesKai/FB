import ImageIO
import PhotosUI
import SwiftUI
import UIKit

public enum PersonalPostScope: Equatable { case own, liked }

private enum PersonalRoute: Hashable, Identifiable {
    case edit, own, liked
    var id: Self { self }
}

/// Host supplies authorized posts and the same post-detail router used by the ordinary feeds.
@MainActor
public struct MealPersonalSettings: View {
    @ObservedObject private var account: MealPersonalAccount
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var route: PersonalRoute?
    @State private var pendingPost: ProfilePostKey?
    private let loadPosts: (PersonalPostScope) async throws -> [ProfilePostSummary]
    private let openPost: (ProfilePostKey) -> Void

    public init(account: MealPersonalAccount,
                loadPosts: @escaping (PersonalPostScope) async throws -> [ProfilePostSummary],
                openPost: @escaping (ProfilePostKey) -> Void) {
        self.account = account
        self.loadPosts = loadPosts
        self.openPost = openPost
    }

    public var body: some View {
        VStack(spacing: 0) {
            if account.ready {
                Button { route = .edit } label: {
                    HStack {
                        ProfileAvatar(profile: account.data.profile, size: 48)
                        Text(verbatim: account.data.profile.displayName(language)).font(.headline).lineLimit(2)
                        Spacer()
                        Image(systemName: "chevron.right").font(.caption)
                    }.padding(12).contentShape(Rectangle())
                }
                .accessibilityLabel(language.text("编辑资料", "Edit profile"))
                .accessibilityValue(account.data.profile.displayName(language))
                Divider()
                DaDaOutfitChoices(account: account)
                Divider()
                row(language.text("我赞过的", "Liked posts"), to: .liked)
                Divider()
                row(language.text("我的帖子", "My posts"), to: .own)
            } else if account.failed {
                Button(language.text("重新加载", "Try again")) { Task { await account.load() } }
                    .frame(minHeight: 44)
            } else { ProgressView().padding() }
        }
        .buttonStyle(.plain)
        .background(Color(red: 1, green: 0.98, blue: 0.94), in: RoundedRectangle(cornerRadius: 15))
        .task { await account.load() }
        .sheet(item: $route, onDismiss: {
            if let key = pendingPost { pendingPost = nil; openPost(key) }
        }) { page in
            switch page {
            case .edit: EditMealProfile(account: account)
            case .own, .liked:
                PersonalPostList(account: account, scope: page == .own ? .own : .liked, load: loadPosts) { key in
                    pendingPost = key
                    route = nil
                }
            }
        }
    }

    private func row(_ title: String, to page: PersonalRoute) -> some View {
        Button { route = page } label: {
            HStack {
                Text(title)
                Spacer()
                Image(systemName: "chevron.right").font(.caption)
            }
            .padding(.horizontal, 12).frame(minHeight: 48).contentShape(Rectangle())
        }
    }
}

private struct ProfileAvatar: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let profile: MealUserProfile
    let size: CGFloat
    init(profile: MealUserProfile, size: CGFloat) { self.profile = profile; self.size = size }
    var body: some View {
        ZStack {
            if let bytes = profile.avatarJPEG, let image = UIImage(data: bytes) {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Circle().fill(Color(red: 1, green: 0.87, blue: 0.62))
                Text(String(profile.displayName(language).prefix(1))).font(.headline)
            }
        }.frame(width: size, height: size).clipShape(Circle()).accessibilityHidden(true)
    }
}

/// Export a centered square portrait, preserving orientation and dropping source metadata.
private func profileAvatarJPEG(_ item: PhotosPickerItem) async throws -> Data {
    guard let data = try await item.loadTransferable(type: Data.self), data.count <= 10 * 1024 * 1024,
          let source = CGImageSourceCreateWithData(data as CFData, nil) else { throw PersonalAccountError.badPhoto }
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1024
    ]
    guard let thumb = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        throw PersonalAccountError.badPhoto
    }
    let side = min(thumb.width, thumb.height)
    let crop = CGRect(x: CGFloat((thumb.width - side) / 2), y: CGFloat((thumb.height - side) / 2), width: CGFloat(side), height: CGFloat(side))
    guard let square = thumb.cropping(to: crop) else { throw PersonalAccountError.badPhoto }
    let format = UIGraphicsImageRendererFormat()
    format.scale = 1; format.opaque = true
    let rect = CGRect(x: 0, y: 0, width: 256, height: 256)
    let normalized = UIGraphicsImageRenderer(size: rect.size, format: format).image { context in
        UIColor(red: 1, green: 248 / 255, blue: 233 / 255, alpha: 1).setFill(); context.fill(rect)
        UIImage(cgImage: square).draw(in: rect)
    }
    guard let photo = normalized.jpegData(compressionQuality: 0.82) else { throw PersonalAccountError.badPhoto }
    return photo
}

@MainActor
private struct EditMealProfile: View {
    @ObservedObject var account: MealPersonalAccount
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @Environment(\.dismiss) private var dismiss
    @State private var draft: MealUserProfile
    @State private var selection: PhotosPickerItem?
    @State private var processing = false
    @State private var message = ""

    init(account: MealPersonalAccount) {
        self.account = account
        _draft = State(initialValue: account.data.profile)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ProfileAvatar(profile: draft, size: 64)
                    PhotosPicker(selection: $selection, matching: .images) {
                        Text(draft.avatarJPEG == nil ? language.text("选择头像", "Choose photo") : language.text("更换头像", "Change photo"))
                    }
                    .onChange(of: selection) { item in
                        guard let item else { return }
                        processing = true; message = ""
                        Task { @MainActor in
                            defer { processing = false; selection = nil }
                            do { draft.avatarJPEG = try await profileAvatarJPEG(item) }
                            catch { message = language.text("照片读取失败，请重新选择。", "Couldn’t read this photo. Choose another.") }
                        }
                    }
                    if draft.avatarJPEG != nil {
                        Button(language.text("移除头像", "Remove photo"), role: .destructive) { draft.avatarJPEG = nil }
                    }
                }
                Section(language.text("昵称", "Nickname")) {
                    TextField(language.text("昵称", "Nickname"), text: $draft.nickname)
                        .onChange(of: draft.nickname) { name in
                            if name.count > MealUserProfile.nicknameLimit { draft.nickname = String(name.prefix(MealUserProfile.nicknameLimit)) }
                        }
                }
                if !message.isEmpty { Text(message).foregroundStyle(.secondary) }
            }
            .disabled(processing || account.busy)
            .navigationTitle(language.text("编辑资料", "Edit profile")).navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(language.text("取消", "Cancel")) { dismiss() }.disabled(account.busy)
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button(language.text("保存", "Save")) {
                        var value = draft
                        value.nickname = value.nickname.trimmingCharacters(in: .whitespacesAndNewlines)
                        Task {
                            if await account.update(.profile(value)) { dismiss() }
                            else { message = language.text("保存失败，请重试。", "Couldn’t save. Try again.") }
                        }
                    }
                    .disabled(processing || account.busy || !draft.isValid)
                }
            }
            .interactiveDismissDisabled(account.busy)
        }
    }
}

@MainActor
private struct DaDaOutfitChoices: View {
    @ObservedObject var account: MealPersonalAccount
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var preview: DaDaOutfit?
    @State private var failed = false
    init(account: MealPersonalAccount) { self.account = account }

    var body: some View {
        VStack(alignment: .leading, spacing: 7) {
            Text(language.text("搭搭的造型", "DaDa’s look")).font(.headline).accessibilityAddTraits(.isHeader)
            HStack(spacing: 8) {
                ForEach(DaDaOutfit.allCases, id: \.self) { option in
                    let selected = option == (preview ?? account.data.outfit)
                    Button {
                        preview = option == account.data.outfit ? nil : option
                        failed = false
                    } label: {
                        VStack(spacing: 2) {
                            Image(option.imageName, bundle: .module).interpolation(.none)
                                .resizable().scaledToFit().frame(width: 50, height: 52)
                                .overlay(alignment: .topTrailing) {
                                    if selected { Image(systemName: "checkmark.circle.fill").font(.caption).foregroundStyle(.red) }
                                }
                            Text(option.label(language)).font(.subheadline).multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity, minHeight: 66)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain).accessibilityAddTraits(selected ? [.isSelected] : [])
                }
            }
            if let preview, preview != account.data.outfit {
                HStack {
                    Button(language.text("取消", "Cancel")) { self.preview = nil; failed = false }
                    Spacer()
                    Button(language.text("保存", "Save")) {
                        Task {
                            if await account.update(.outfit(preview)) { self.preview = nil; failed = false }
                            else { failed = true }
                        }
                    }.fontWeight(.semibold)
                }.frame(minHeight: 44)
            }
            if failed { Text(language.text("保存失败，请重试。", "Couldn’t save. Try again.")).foregroundStyle(.secondary) }
        }
        .disabled(account.busy)
        .padding(12)
    }
}

@MainActor
private struct PersonalPostList: View {
    @ObservedObject var account: MealPersonalAccount
    let scope: PersonalPostScope
    let load: (PersonalPostScope) async throws -> [ProfilePostSummary]
    let select: (ProfilePostKey) -> Void
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @Environment(\.dismiss) private var dismiss
    @State private var items: [ProfilePostSummary]?
    @State private var failed = false

    init(account: MealPersonalAccount, scope: PersonalPostScope,
         load: @escaping (PersonalPostScope) async throws -> [ProfilePostSummary],
         select: @escaping (ProfilePostKey) -> Void) {
        self.account = account; self.scope = scope; self.load = load; self.select = select
    }

    var body: some View {
        NavigationStack {
            List {
                if failed { Button(language.text("重新加载", "Try again")) { Task { await fetch() } } }
                else if let items {
                    let visible = scope == .own ? account.data.ownPosts(from: items, accountID: account.accountID)
                        : account.data.likedPosts(from: items)
                    if visible.isEmpty {
                        Text(scope == .own ? language.text("还没有发布帖子", "No posts yet")
                             : language.text("还没有赞过帖子", "No liked posts yet")).foregroundStyle(.secondary)
                    }
                    ForEach(visible) { item in
                        HStack {
                            Button {
                                select(item.id)
                            } label: {
                                HStack {
                                    Text(item.title).lineLimit(3)
                                    Spacer()
                                    Image(systemName: "chevron.right").font(.caption)
                                }.frame(minHeight: 44).contentShape(Rectangle())
                            }.buttonStyle(.plain)
                            MealPostLikeButton(account: account, post: item.id)
                        }
                    }
                } else { ProgressView() }
            }
            .task { await fetch() }
            .navigationTitle(scope == .own ? language.text("我的帖子", "My posts") : language.text("我赞过的", "Liked posts"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(language.text("关闭", "Close")) { dismiss() } }
            }
        }
    }

    private func fetch() async {
        failed = false
        do { items = try await load(scope) } catch { failed = true }
    }
}

/// Mount in the host's talk/market feed and post details. The same model drives the liked-posts list.
@MainActor
public struct MealPostLikeButton: View {
    @ObservedObject private var account: MealPersonalAccount
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var showError = false
    private let post: ProfilePostKey
    public init(account: MealPersonalAccount, post: ProfilePostKey) {
        self.account = account; self.post = post
    }
    public var body: some View {
        let liked = account.data.likes[post] != nil
        Button {
            Task { if !(await account.update(.like(post, !liked))) { showError = true } }
        } label: {
            Image(systemName: liked ? "heart.fill" : "heart")
                .foregroundStyle(liked ? Color(red: 0.72, green: 0.21, blue: 0.15) : Color.secondary)
                .frame(width: 44, height: 44)
        }
        .buttonStyle(.plain)
        .disabled(!account.ready || account.busy)
        .task { await account.load() }
        .accessibilityLabel(language.text(liked ? "取消点赞" : "点赞", liked ? "Unlike" : "Like"))
        .accessibilityAddTraits(liked ? [.isSelected] : [])
        .alert(language.text("点赞更新失败", "Couldn’t update the like"), isPresented: $showError) {
            Button(language.text("关闭", "Close")) { }
        }
    }
}
