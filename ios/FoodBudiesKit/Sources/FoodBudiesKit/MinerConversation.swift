import SwiftUI

enum MinerTopic: Hashable {
    case delivery, cutoff, credit, unknown

    static func matching(_ question: String) -> Self {
        let text = question.lowercased()
        func mentions(_ words: [String]) -> Bool { words.contains { text.contains($0) } }
        if mentions(["返", "退", "余额", "差额", "cancel", "refund", "balance", "credit", "money back"]) { return .credit }
        if mentions(["几点", "截止", "截单", "时间", "钟", "when", "time", "cutoff", "cut-off", "close", "deadline"]) { return .cutoff }
        if mentions(["费", "运", "配送", "钱", "人", "拼", "搭", "delivery", "fee", "cost", "price", "join", "share", "people"]) { return .delivery }
        return .unknown
    }

    func label(_ language: MealLanguage) -> String {
        switch self {
        case .delivery: return language.text("配送费", "Delivery fee")
        case .cutoff: return language.text("几点截单", "Cutoff time")
        case .credit: return language.text("差额退到哪", "Where’s my credit?")
        case .unknown: return ""
        }
    }

    func answer(scale: MilestoneScale, open: Bool, language: MealLanguage) -> String {
        switch self {
        case .delivery: return scale.minerMessage(isOpen: open, language: language)
        case .cutoff:
            return open ? language.text("每天上午 9 点截单，按明尼苏达当地时间。", "Orders close daily at 9 AM Minnesota time.")
                : language.text("本趟已截单。每天上午 9 点截止，按明尼苏达当地时间。", "This run is closed. The daily cutoff is 9 AM Minnesota time.")
        case .credit:
            return language.text("成团后，多收的配送费退到饭搭子余额，下次可以抵扣。比如 25 人时每人 $2，预收 $5，退 $3。未成团时，余额部分退回余额，其他款项原路退回。",
                                 "After cutoff, excess delivery goes to your FoodBudies balance for a future order. At 25 people you owe $2 of the $5 deposit and get $3 back. If the group falls short, everything returns to its original payment source.")
        case .unknown:
            return language.text("可以问我配送费、几点截单，或者差额退到哪。", "Ask me about the delivery fee, the cutoff, or your credit.")
        }
    }
}

/// A small rule-based dialog for the current run. No order or network action occurs here.
struct MinerConversation: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    @Environment(\.dismiss) private var dismiss
    let scale: MilestoneScale
    let open: Bool
    @State private var topic: MinerTopic?
    @State private var asked = ""
    @State private var draft = ""
    @FocusState private var typing: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack {
                Text(language.text("问搭搭", "Ask DaDa")).font(.headline).accessibilityAddTraits(.isHeader)
                Spacer()
                Button { dismiss() } label: { Image(systemName: "xmark").frame(width: 44, height: 44) }
                    .accessibilityLabel(language.text("关闭", "Close"))
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 8) {
                    HStack(spacing: 6) {
                        ForEach([MinerTopic.delivery, .cutoff, .credit], id: \.self) { option in
                            Button { ask(option, text: "") } label: {
                                Text(option.label(language)).font(.subheadline)
                                    .padding(.horizontal, 7).padding(.vertical, 4).frame(minHeight: 44)
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    if !asked.isEmpty {
                        Text(verbatim: asked).font(.subheadline).foregroundStyle(.secondary)
                    }
                    if let topic {
                        Text(topic.answer(scale: scale, open: open, language: language))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(10)
                            .background(.yellow.opacity(0.12), in: RoundedRectangle(cornerRadius: 11))
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            HStack {
                TextField(language.text("问一句…", "Ask a question…"), text: $draft)
                    .textFieldStyle(.roundedBorder).focused($typing)
                    .submitLabel(.send).onSubmit(submit)
                    .onChange(of: draft) { if $0.count > 200 { draft = String($0.prefix(200)) } }
                Button(action: submit) {
                    Image(systemName: "arrow.up.circle.fill").font(.title2).frame(width: 44, height: 44)
                }
                .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                .accessibilityLabel(language.text("发送问题", "Send question"))
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .tint(Color(red: 0.72, green: 0.21, blue: 0.15))
        .presentationDetents([.medium, .large]).presentationDragIndicator(.visible)
    }

    private func ask(_ chosen: MinerTopic, text: String) {
        topic = chosen
        asked = text
        draft = ""
        typing = false
    }

    private func submit() {
        let question = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !question.isEmpty else { return }
        ask(.matching(question), text: question)
    }
}

/// Shared across the foreground session, including tab and run view remounts.
@MainActor
final class MinerHintBudget {
    static let session = MinerHintBudget()
    private(set) var shown = 0
    private var last: Date?

    func line(forOrdinal index: Int, language: MealLanguage) -> String {
        index < 2 ? language.text("点我，随时聊聊！", "Tap me to chat anytime!")
            : language.text("想知道配送费？问我呀。", "Curious about delivery?")
    }

    func delay(after date: Date) -> Double {
        max(45, last.map { 180 - date.timeIntervalSince($0) } ?? 0)
    }

    func claim(at date: Date) -> Bool {
        guard shown < 2, last.map({ date.timeIntervalSince($0) >= 180 }) ?? true else { return false }
        shown += 1
        last = date
        return true
    }
}
