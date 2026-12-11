import SwiftUI
import FoodBudiesKit

/// Chinese / English strings. The language follows the globe switch (MealLanguage.preferenceKey).
enum L10n {
    static var language: MealLanguage {
        MealLanguage(rawValue: UserDefaults.standard.string(forKey: MealLanguage.preferenceKey) ?? "zh") ?? .chinese
    }

    static func errorMessage(_ code: String) -> String {
        let en = language == .english
        switch code {
        case "network": return en ? "Can’t reach FoodBudies. Check your connection." : "网络连接失败，请检查网络后重试。"
        case "sign_in_required", "invalid_token": return en ? "Please sign in again." : "请重新登录。"
        case "account_suspended": return en ? "This account has been suspended." : "该账号已被停用。"
        case "cutoff_reached": return en ? "This run closed at 9 AM." : "本趟已在上午 9 点截单。"
        case "payment_changed": return en ? "Your order changed. Please review it again." : "订单已变化，请重新核对。"
        case "payment_incomplete": return en ? "Payment wasn’t completed." : "付款未完成。"
        case "payments_unavailable", "payment_provider_error": return en ? "Payments are unavailable right now." : "暂时无法付款，请稍后再试。"
        case "terms_required": return en ? "Please accept the community rules first." : "请先同意社区规范。"
        case "content_rejected": return en ? "This content isn’t allowed by the community rules." : "内容不符合社区规范，请修改后再发。"
        case "active_order": return en ? "Withdraw from your open order before deleting the account." : "你还有进行中的订单，请先退出本趟再删除账号。"
        case "forbidden": return en ? "You don’t have permission to do that." : "没有操作权限。"
        case "not_found": return en ? "It’s no longer available." : "内容已不存在。"
        case "invalid_photo": return en ? "This photo can’t be used." : "图片无法使用，请换一张。"
        default: return en ? "Something went wrong. Please try again." : "出了点问题，请重试。"
        }
    }
}

extension MealLanguage {
    /// Picks the Chinese or English string.
    func t(_ chinese: String, _ english: String) -> String { self == .english ? english : chinese }
}

enum Money {
    static func format(_ cents: Int) -> String {
        let sign = cents < 0 ? "-" : ""
        let value = abs(cents)
        return String(format: "%@$%d.%02d", sign, value / 100, value % 100)
    }
}

enum Theme {
    static let tomato = Color(red: 183 / 255, green: 47 / 255, blue: 35 / 255)
    static let umber = Color(red: 101 / 255, green: 87 / 255, blue: 72 / 255)
    static let ink = Color(red: 0.20, green: 0.16, blue: 0.13)
    static let straw = Color(red: 1, green: 0.847, blue: 0.467)
    static let cream = Color(red: 0.984, green: 0.965, blue: 0.918)
    static let card = Color(red: 1, green: 0.98, blue: 0.94)
}

/// Matte cream paper texture used behind every screen.
struct PaperBackground: View {
    var body: some View {
        Theme.cream
            .overlay(Image("paper-grain").resizable(resizingMode: .tile).opacity(0.35))
            .ignoresSafeArea()
    }
}
