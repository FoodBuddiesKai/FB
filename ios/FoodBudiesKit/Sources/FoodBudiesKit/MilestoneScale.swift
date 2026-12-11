import Foundation

/// Read-only group display. A personal order must use the server's settled fee.
public struct MilestoneScale: Equatable {
    public let count: Int
    public let marks: [Int]

    public init(count: Int) {
        // The wire format uses JavaScript safe integers. Leave room for the next flags.
        let bounded = min(max(0, count), 9_007_199_254_740_991)
        self.count = bounded
        let middle = max(10, bounded - bounded % 5)
        self.marks = [middle - 5, middle, middle + 5]
    }

    /// The three flags and their captions share centres at 1/6, 1/2 and 5/6.
    public static func flagPosition(at slot: Int) -> Double {
        precondition((0..<3).contains(slot))
        return Double(2 * slot + 1) / 6
    }

    /// At 22 the cart is 2/5 of the way from 20 to 25. Reaching 25 recentres
    /// the scale and the cart on that same flag in the next three-mark window.
    public var position: Double {
        if count < 5 { return Double(count) / 30 }
        return 0.5 + Double(count - marks[1]) / 15
    }

    public static func feeLabel(for count: Int, language: MealLanguage = .chinese) -> String {
        guard count >= 10 else { return language.text("未起送", "Below minimum") }
        guard count <= 5000 else { return "<$0.01" }
        let quotient = 5000 / count
        let remainder = 5000 % count
        let cents = quotient + (2 * remainder >= count ? 1 : 0)
        let amount = String(format: "$%d.%02d", cents / 100, cents % 100)
        return remainder == 0 ? amount : language.text("约", "≈") + amount
    }

    /// Plain-language quote for the miner. Final order charges use the ledger's cents.
    public func minerMessage(isOpen: Bool, language: MealLanguage = .chinese) -> String {
        let english = language == .english
        guard count >= 10 else {
            if !isOpen {
                return language.text("已截单，\(count) 人参加，未达到 10 人起送。", "Closed with \(count) joined. The 10-person minimum was not met.")
            }
            return language.text("已搭\(count)人啦！还差\(10 - count)人起送，10人时配送 $5/人。",
                                 "\(count) joined! \(10 - count) more to start. Delivery is $5 each at 10.")
        }

        func amount(_ people: Int) -> String {
            var label = Self.feeLabel(for: people, language: language)
            if label.hasSuffix(".00") { label.removeLast(3) }
            if label.hasPrefix("约") { label = "约 " + String(label.dropFirst()) }
            if label.hasPrefix("≈") { label = "about " + String(label.dropFirst()) }
            return label
        }
        let now = amount(count)
        if !isOpen {
            return language.text("已截单，\(count)人已成团。人均配送\(now)/人。", "Closed with \(count) joined. Delivery averages \(now) per person.")
        }
        let next = count - count % 5 + 5
        let nextAmount = amount(next)
        if english { return "\(count) joined! Delivery is \(now) each. With \(next - count) more, it’s \(nextAmount) each." }
        let current = now.hasPrefix("$") || now.hasPrefix("<") ? " " + now : now
        let prefix = "已搭\(count)人啦！现在配送费\(current)/人，再搭\(next - count)人"
        if nextAmount.hasPrefix("约") { return prefix + "，人均" + nextAmount + " 啦。" }
        if nextAmount.hasPrefix("<") { return prefix + "，每人不到 $0.01 啦。" }
        return prefix + "就是 " + nextAmount + "/人啦。"
    }

    /// Three compact lines keep the question action beside the current headcount.
    func minerQuoteLines(open: Bool, language: MealLanguage) -> [String] {
        let full = minerMessage(isOpen: open, language: language)
        if language == .chinese {
            return full.replacingOccurrences(of: "！", with: "！\n")
                .replacingOccurrences(of: "，再搭", with: "\n再搭")
                .components(separatedBy: "\n").filter { !$0.isEmpty }
        }
        return full.replacingOccurrences(of: "! ", with: "!\n")
            .replacingOccurrences(of: ". With ", with: ".\nWith ")
            .components(separatedBy: "\n").filter { !$0.isEmpty }
    }

    public static func clock(seconds: Int) -> String {
        let remaining = max(0, seconds)
        return String(format: "%02lld:%02lld:%02lld",
                      Int64(remaining / 3600), Int64((remaining / 60) % 60), Int64(remaining % 60))
    }
}
