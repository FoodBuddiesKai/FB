import AuthenticationServices
import FoodBudiesKit
import SwiftUI

/// Sign in with Apple. Shown only when a feature needs an account.
struct SignInSheet: View {
    @EnvironmentObject private var auth: AuthStore
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        VStack(spacing: 18) {
            Spacer()
            Image("wordmark").resizable().scaledToFit().frame(height: 60)
            Image("miner").interpolation(.none).resizable().scaledToFit().frame(width: 110)
            Text(language.t("登录后即可预付拼饭、发帖和查看到餐通知。", "Sign in to prepay, post and get arrival notices."))
                .multilineTextAlignment(.center).font(.subheadline)
            Spacer()
            SignInWithAppleButton(.signIn) { request in
                request.requestedScopes = [.fullName]
            } onCompletion: { result in
                Task { await auth.handleApple(result) }
            }
            .signInWithAppleButtonStyle(.black)
            .frame(height: 50)
            Text(language.t("登录即表示同意", "By signing in you agree to the")) +
                Text(" ") + Text(LocalizedStringKey("[\(language.t("用户协议", "Terms"))](\(APIClient.shared.baseURL.appendingPathComponent("terms").absoluteString))")) +
                Text(language.t(" 和 ", " and ")) +
                Text(LocalizedStringKey("[\(language.t("隐私政策", "Privacy Policy"))](\(APIClient.shared.baseURL.appendingPathComponent("privacy").absoluteString))"))
            Button(language.t("先逛逛", "Not now")) { dismiss() }.padding(.bottom, 8)
        }
        .font(.footnote)
        .padding(24)
        .background(PaperBackground())
    }
}

/// Community rules that must be accepted before posting (App Store guideline 1.2).
struct TermsSheet: View {
    @EnvironmentObject private var auth: AuthStore
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text(language.t("发帖前请阅读社区规范", "Community rules")).font(.title3.bold())
                    rule("hand.raised", language.t("零容忍：禁止骚扰、仇恨、色情、暴力、诈骗或违法内容。",
                                                  "Zero tolerance for harassment, hate, sexual, violent, fraudulent or illegal content."))
                    rule("exclamationmark.bubble", language.t("看到不当内容可以举报，也可以屏蔽对方。我们会在 24 小时内处理举报，移除违规内容并封禁违规账号。",
                                                             "Report or block anyone abusive. Reports are reviewed within 24 hours; offending content and accounts are removed."))
                    rule("bag", language.t("闲置交易由同学之间自行完成，FoodBudies 不参与、不担保。",
                                          "Secondhand deals happen between students; FoodBudies is not a party to them."))
                    Link(language.t("阅读完整用户协议", "Read the full terms"),
                         destination: APIClient.shared.baseURL.appendingPathComponent("terms"))
                }
                .padding(20)
            }
            .safeAreaInset(edge: .bottom) {
                Button { Task { await auth.acceptTerms() } } label: {
                    Text(language.t("同意并继续", "Agree and continue")).bold().frame(maxWidth: .infinity, minHeight: 50)
                }
                .buttonStyle(.borderedProminent)
                .padding(16)
            }
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(language.t("取消", "Cancel")) { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func rule(_ symbol: String, _ text: String) -> some View {
        Label { Text(text) } icon: { Image(systemName: symbol).foregroundStyle(Theme.tomato) }
    }
}

/// 邀请饭搭子: copy link, QR code and the system share sheet. Sharing never changes the head count.
struct InviteSheet: View {
    @EnvironmentObject private var run: RunStore
    @Environment(\.dismiss) private var dismiss
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @State private var copied = false
    @State private var showQR = false
    @State private var showShare = false

    private var invite: CampusInvite? {
        guard let day = run.day else { return nil }
        let message = language.t("一起拼饭！10 人起送，人越多配送费越便宜，每天上午 9 点截单。",
                                 "Join our group meal! Delivery starts at 10 people and gets cheaper as more join. Orders close at 9 AM.")
        return CampusInvite(openRunURL: APIClient.shared.baseURL.appendingPathComponent("run/"), runID: Catalog.runID, day: day, message: message)
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                if let invite {
                    Text(language.t("已有 \(run.count) 位饭搭子", "\(run.count) friends joined")).font(.headline)
                    if showQR, let image = invite.qrImage() {
                        Image(uiImage: image).interpolation(.none).resizable().scaledToFit()
                            .frame(width: 220, height: 220).padding(12).background(Color.white, in: RoundedRectangle(cornerRadius: 12))
                            .accessibilityLabel(language.t("邀请二维码", "Invite QR code"))
                    }
                    HStack(spacing: 12) {
                        action(copied ? language.t("已复制", "Copied") : language.t("复制链接", "Copy link"), "link") {
                            invite.copyLink(); copied = true
                        }
                        action(language.t("二维码", "QR code"), "qrcode") { showQR.toggle() }
                        action(language.t("更多", "More"), "square.and.arrow.up") { showShare = true }
                    }
                    Text(invite.destination.absoluteString).font(.caption).foregroundStyle(.secondary).lineLimit(1).truncationMode(.middle)
                } else {
                    ProgressView()
                }
                Spacer()
            }
            .padding(20)
            .navigationTitle(language.t("邀请饭搭子", "Invite friends"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button(language.t("完成", "Done")) { dismiss() } } }
            .sheet(isPresented: $showShare) {
                if let invite { SystemInviteSheet(invite: invite) { _ in showShare = false } }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private func action(_ title: String, _ symbol: String, perform: @escaping () -> Void) -> some View {
        Button(action: perform) {
            VStack(spacing: 6) {
                Image(systemName: symbol).font(.title2)
                Text(title).font(.caption.bold())
            }
            .frame(width: 90, height: 70)
            .background(Theme.card, in: RoundedRectangle(cornerRadius: 14))
        }
        .buttonStyle(.plain)
    }
}
