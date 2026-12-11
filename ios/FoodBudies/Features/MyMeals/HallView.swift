import FoodBudiesKit
import SwiftUI

/// 提醒大厅: one timeline of arrival notices, replies and messages for today's run.
struct HallView: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var run: RunStore
    @EnvironmentObject private var router: Router
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var snapshot: HallSnapshot?
    @State private var replyingTo: HallMessage?
    @State private var announcing = false
    @State private var errorText: String?
    @State private var reporting: HallMessage?

    var body: some View {
        if !auth.isSignedIn {
            SignInPrompt(message: language.t("登录后查看本趟的到餐通知和群聊。", "Sign in to see arrival notices and chat for this run."))
        } else {
            content
        }
    }

    private var timeline: [HallMessage] {
        guard let snapshot else { return [] }
        return (snapshot.notices + snapshot.messages).sorted { ($0.createdAt, $0.sequence) < ($1.createdAt, $1.sequence) }
    }

    private var content: some View {
        VStack(spacing: 0) {
            if snapshot?.viewer.canPostArrival == true {
                HStack {
                    Spacer()
                    Button { announcing = true } label: {
                        Label(language.t("发布到餐通知", "Post arrival notice"), systemImage: "megaphone.fill").font(.subheadline.bold())
                    }
                    .padding(.horizontal, 16).frame(minHeight: 40)
                }
            }
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if timeline.isEmpty {
                            Text(language.t("餐到了会在这里通知大家。", "Arrival notices will appear here."))
                                .font(.subheadline).foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 30)
                        }
                        ForEach(timeline) { entry in
                            Group {
                                if entry.pickup != nil { notice(entry) } else { bubble(entry) }
                            }
                            .id(entry.id)
                        }
                    }
                    .padding(.horizontal, 16).padding(.vertical, 8)
                }
                .onChange(of: timeline.last?.id) { id in
                    if let id { withAnimation { proxy.scrollTo(id, anchor: .bottom) } }
                }
            }
        }
        .safeAreaInset(edge: .bottom) { composer }
        .task(id: run.day) { await poll() }
        .sheet(isPresented: $announcing) { ArrivalComposer { pickup, text in await post(kind: "arrival", text: text, pickup: pickup) } }
        .sheet(item: $reporting) { message in ReportSheet(targetType: "hall", targetID: message.id) }
    }

    private func poll() async {
        while !Task.isCancelled {
            await reload()
            try? await Task.sleep(nanoseconds: 5_000_000_000)
        }
    }

    private func reload() async {
        guard let day = run.day else { return }
        do { snapshot = try await CommunityAPI.hall(day: day); errorText = nil }
        catch { errorText = error.localizedDescription }
    }

    @discardableResult
    private func post(kind: String, text: String, jpeg: Data? = nil, pickup: String? = nil) async -> Bool {
        guard let day = run.day else { return false }
        do {
            snapshot = try await CommunityAPI.sendHall(day: day, kind: kind, text: text, jpeg: jpeg,
                                                       noticeID: kind == "reply" ? replyingTo?.id : nil, pickup: pickup)
            if kind == "reply" { replyingTo = nil }
            errorText = nil
            return true
        } catch {
            errorText = error.localizedDescription
            return false
        }
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: 4) {
            if let notice = replyingTo {
                HStack {
                    Text(language.t("回复通知：\(notice.text)", "Replying to: \(notice.text)")).font(.caption.bold()).lineLimit(1)
                    Button { replyingTo = nil } label: { Image(systemName: "xmark.circle.fill") }
                        .accessibilityLabel(language.t("取消回复", "Cancel reply"))
                }
                .foregroundStyle(Theme.tomato).padding(.horizontal, 12)
            }
            if let errorText { Text(errorText).font(.caption).foregroundStyle(Theme.tomato).padding(.horizontal, 12) }
            ReminderMessageComposer(draft: $router.hallDraft) { draft in
                let isReply = await MainActor.run { replyingTo != nil }
                let text = draft.text.trimmingCharacters(in: .whitespacesAndNewlines)
                let ok = await post(kind: isReply ? "reply" : "message", text: text, jpeg: isReply ? nil : draft.jpeg)
                if !ok { throw APIError.network }
            }
        }
        .padding(.horizontal, 8).padding(.vertical, 6)
        .background(.ultraThinMaterial)
    }

    private func notice(_ entry: HallMessage) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Image(systemName: "megaphone.fill").foregroundStyle(Theme.tomato)
                Text(entry.authorName).font(.subheadline.bold())
                Spacer()
                Text(entry.date.campusTime).font(.caption).foregroundStyle(.secondary)
            }
            if let pickup = entry.pickup { Label(pickup, systemImage: "mappin.and.ellipse").font(.subheadline.bold()) }
            Text(entry.text).font(.body)
            ForEach(entry.replies ?? []) { reply in
                HStack(alignment: .top, spacing: 6) {
                    Text(reply.authorName + "：").font(.caption.bold())
                    Text(reply.text).font(.caption)
                }
            }
            Button { replyingTo = entry } label: {
                Label(language.t("回复", "Reply"), systemImage: "arrowshape.turn.up.left").font(.caption.bold())
            }
            .frame(minHeight: 32)
        }
        .padding(12)
        .background(Theme.straw, in: RoundedRectangle(cornerRadius: 16))
    }

    private func bubble(_ entry: HallMessage) -> some View {
        HStack(alignment: .top, spacing: 8) {
            if entry.isMine { Spacer(minLength: 40) } else { AvatarView(name: entry.authorName, path: entry.avatarURL, size: 32) }
            VStack(alignment: entry.isMine ? .trailing : .leading, spacing: 3) {
                if !entry.isMine { Text(entry.authorName).font(.caption.bold()) }
                VStack(alignment: .leading, spacing: 6) {
                    if entry.hasPhoto == true {
                        RemoteImage(path: entry.photoURL, authorized: true).frame(width: 180, height: 180)
                            .clipShape(RoundedRectangle(cornerRadius: 10))
                    }
                    if !entry.text.isEmpty { Text(entry.text).font(.subheadline) }
                }
                .padding(10)
                .background(entry.isMine ? Theme.straw : Theme.card, in: RoundedRectangle(cornerRadius: 14))
                Text(entry.date.campusTime).font(.caption2).foregroundStyle(.secondary)
            }
            if !entry.isMine { Spacer(minLength: 40) }
        }
        .contextMenu {
            if !entry.isMine {
                Button(language.t("举报", "Report")) { reporting = entry }
                Button(language.t("屏蔽此用户", "Block this user"), role: .destructive) {
                    Task { try? await CommunityAPI.block(userID: entry.authorKey); await reload() }
                }
            }
        }
    }
}

/// Admin-only: announce where the food has arrived.
private struct ArrivalComposer: View {
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    let send: (String, String) async -> Bool
    @State private var pickup = Catalog.stops.first ?? ""
    @State private var text = ""
    @State private var sending = false

    var body: some View {
        NavigationStack {
            Form {
                Section(language.t("取餐点", "Pickup point")) {
                    TextField(language.t("例如 Coffman 南门", "e.g. Coffman south door"), text: $pickup)
                }
                Section(language.t("通知内容", "Message")) {
                    TextField(language.t("餐已送到，请来取餐。", "Food is here — come pick it up."), text: $text, axis: .vertical)
                        .lineLimit(2...5)
                }
            }
            .navigationTitle(language.t("到餐通知", "Arrival notice"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button(language.t("取消", "Cancel")) { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button(language.t("发布", "Post")) {
                        sending = true
                        Task {
                            if await send(pickup.trimmingCharacters(in: .whitespaces), text.trimmingCharacters(in: .whitespacesAndNewlines)) { dismiss() }
                            sending = false
                        }
                    }
                    .disabled(sending || pickup.trimmingCharacters(in: .whitespaces).isEmpty || text.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            }
        }
        .presentationDetents([.medium])
    }
}
