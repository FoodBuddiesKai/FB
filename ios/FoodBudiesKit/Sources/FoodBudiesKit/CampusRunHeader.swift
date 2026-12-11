import SwiftUI
import UIKit

private let tomato = Color(red: 0.718, green: 0.208, blue: 0.153)
private let ink = Color(red: 0.200, green: 0.161, blue: 0.125)
private let umber = Color(red: 0.44, green: 0.32, blue: 0.20)
private let straw = Color(red: 1, green: 0.847, blue: 0.467)

@MainActor
public struct CampusRunHeader: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    private let scale: MilestoneScale
    private let cutoff: Date
    private let closed: Bool
    private let serverClockOffset: TimeInterval
    private let allowsMinerHint: Bool
    private let minerActivity: Int
    private let onInvite: () -> Void

    /// Pass the server cutoff and the server-device time difference measured on fetch.
    public init(count: Int, cutoff: Date, closed: Bool = false,
                serverClockOffset: TimeInterval = 0, onDemoCount _: (() -> Void)? = nil,
                onRules _: (() -> Void)? = nil,
                allowsMinerHint: Bool = true, minerActivity: Int = 0,
                onInvite: @escaping () -> Void) {
        self.scale = MilestoneScale(count: count)
        self.cutoff = cutoff
        self.closed = closed
        self.serverClockOffset = serverClockOffset
        self.allowsMinerHint = allowsMinerHint
        self.minerActivity = minerActivity
        self.onInvite = onInvite
    }

    public var body: some View {
        TimelineView(.periodic(from: .now, by: 1)) { tick in
            let seconds = max(0, Int(ceil(cutoff.timeIntervalSince(tick.date) - serverClockOffset)))
            let locked = closed || seconds == 0
            VStack(alignment: .leading, spacing: 10) {
                VStack(alignment: .leading, spacing: 3) {
                    if locked {
                        Text(language.text("已截单", "Closed")).bold().foregroundStyle(tomato)
                    } else {
                        HStack(alignment: .lastTextBaseline, spacing: 3) {
                            Text(language.text("倒计时", "Countdown")).font(.caption.weight(.semibold))
                            Text(MilestoneScale.clock(seconds: seconds))
                                .font(.title3.bold()).monospacedDigit()
                        }.foregroundStyle(tomato)
                    }
                    Text(language.text("上午 9 点截单", "9 AM cutoff")).font(.caption.weight(.semibold))
                }
                DeliveryMilestoneTrack(count: scale.count, isOpen: !locked, allowsHint: allowsMinerHint, activity: minerActivity)
                Rectangle().fill(umber.opacity(0.35)).frame(height: 1)
                HStack(spacing: 8) {
                    Spacer(minLength: 0)
                    if !locked {
                        Button(action: onInvite) {
                            Label(language.text("邀请饭搭子", "Invite friends"), systemImage: "plus")
                                .font(.subheadline.bold()).padding(.horizontal, 11)
                                .frame(minHeight: 44)
                        }
                        .foregroundStyle(Color.white)
                        .background(tomato, in: RoundedRectangle(cornerRadius: 11))
                    } else {
                        Text(scale.count >= 10 ? language.text("本趟已成团", "Group confirmed")
                             : language.text("未成团", "Minimum not met"))
                            .font(.caption.weight(.semibold)).foregroundStyle(umber)
                    }
                }
            }
            .foregroundStyle(ink)
            .padding(14)
            .background {
                ZStack {
                    straw
                    Image("paper-grain", bundle: .module).resizable(resizingMode: .tile)
                        .accessibilityHidden(true).allowsHitTesting(false)
                }
            }
            .clipShape(RoundedRectangle(cornerRadius: 17))
            .overlay { RoundedRectangle(cornerRadius: 17).strokeBorder(umber.opacity(0.38)) }
        }
    }
}

private struct MilestoneFlag: View {
    let reached: Bool

    var body: some View {
        ZStack(alignment: .topLeading) {
            Rectangle().fill(umber).frame(width: 1.4, height: 37).offset(x: -0.7)
            ZStack(alignment: .topLeading) {
                Path { path in
                    path.move(to: CGPoint(x: 0, y: 0))
                    path.addLine(to: CGPoint(x: 16, y: 0))
                    path.addLine(to: CGPoint(x: 13, y: 5))
                    path.addLine(to: CGPoint(x: 16, y: 10))
                    path.addLine(to: CGPoint(x: 0, y: 10))
                    path.closeSubpath()
                }.fill(reached ? tomato : Color.white.opacity(0.6))
                if reached {
                    Image(systemName: "checkmark")
                        .font(.system(size: 7, weight: .bold))
                        .foregroundStyle(.white).offset(x: 2, y: 1)
                }
            }.frame(width: 16, height: 10).offset(y: reached ? 0 : 4)
        }.frame(width: 17, height: 37, alignment: .topLeading)
    }
}

@MainActor
public struct DeliveryMilestoneTrack: View {
    @AppStorage(MealLanguage.preferenceKey) private var language = MealLanguage.chinese
    private let scale: MilestoneScale
    private let isOpen: Bool
    @Environment(\.accessibilityReduceMotion) private var reducedMotion
    @Environment(\.scenePhase) private var scenePhase
    @Environment(\.dadaOutfit) private var outfit
    @State private var showQuote = false
    @State private var showingHint = false
    @State private var hintOrdinal = 0
    @State private var chatting = false
    @State private var keyboardVisible = false
    private let allowsHint: Bool
    private let activity: Int
    private struct HintTimerKey: Equatable { let eligible: Bool; let activity: Int }

    public init(count: Int, isOpen: Bool = true, allowsHint: Bool = true, activity: Int = 0) {
        self.scale = MilestoneScale(count: count)
        self.isOpen = isOpen
        self.allowsHint = allowsHint
        self.activity = activity
    }

    private var canOfferHint: Bool {
        allowsHint && scenePhase == .active && !keyboardVisible && !showQuote && !chatting
    }

    private func openConversation() {
        showingHint = false
        chatting = true
    }

    private func scheduleHints() async {
        showingHint = false
        guard canOfferHint else { return }
        let budget = MinerHintBudget.session
        while budget.shown < 2 {
            do { try await Task.sleep(nanoseconds: UInt64(budget.delay(after: Date()) * 1_000_000_000)) }
            catch { return }
            guard !Task.isCancelled && canOfferHint else { return }
            guard budget.claim(at: Date()) else { continue }
            hintOrdinal = budget.shown
            showingHint = true
            do { try await Task.sleep(nanoseconds: 5_000_000_000) }
            catch { return }
            showingHint = false
        }
    }

    private func miner(lift: CGFloat, glow: Double) -> some View {
        Image(outfit.imageName, bundle: .module)
            .interpolation(.none).resizable().scaledToFit().frame(width: 33, height: 35)
            .overlay(alignment: .topLeading) {
                Circle().fill(Color.yellow.opacity(0.20 + 0.15 * glow)).frame(width: 9, height: 9)
                    .blur(radius: 1.6).position(x: 26, y: 7)
            }
            .offset(y: -lift).accessibilityHidden(true)
    }

    public var body: some View {
        VStack(spacing: 4) {
            if showQuote || showingHint {
                MinerBubblePlacement(fraction: CGFloat(scale.position)) {
                    VStack(alignment: .leading, spacing: 3) {
                        if showQuote {
                            let parts = scale.minerQuoteLines(open: isOpen, language: language)
                            HStack(alignment: .firstTextBaseline, spacing: 6) {
                                Text(parts.first ?? "").fontWeight(.semibold)
                                Spacer(minLength: 0)
                                Button(language.text("问一句", "Ask"), action: openConversation)
                                    .font(.caption.weight(.semibold)).frame(minWidth: 44, minHeight: 44)
                            }
                            ForEach(Array(parts.dropFirst().enumerated()), id: \.offset) { line in
                                Text(line.element)
                            }
                        } else {
                            Button(MinerHintBudget.session.line(forOrdinal: hintOrdinal, language: language), action: openConversation)
                                .frame(minHeight: 44)
                        }
                    }
                    .buttonStyle(.plain).font(.subheadline).foregroundStyle(ink)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 10).padding(.vertical, 3)
                    .background(Color(red: 1, green: 0.98, blue: 0.9), in: RoundedRectangle(cornerRadius: 12))
                    .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(umber.opacity(0.3)).allowsHitTesting(false) }
                }
            }
            GeometryReader { geometry in
                let width = geometry.size.width
                let center = width * CGFloat(scale.position)
                ZStack(alignment: .topLeading) {
                    Capsule().fill(Color.white.opacity(0.52)).frame(width: width, height: 5).offset(y: 43)
                    Capsule().fill(tomato).frame(width: center, height: 5).offset(y: 43)
                    ForEach(Array(scale.marks.enumerated()), id: \.element) { index, mark in
                        MilestoneFlag(reached: mark <= scale.count)
                            .accessibilityHidden(true)
                            .offset(x: width * CGFloat(MilestoneScale.flagPosition(at: index)), y: 7)
                            .transition(.identity)
                    }
                    Button {
                        if showingHint {
                            showingHint = false
                            chatting = true
                        } else {
                            showQuote.toggle()
                        }
                    } label: {
                        Group {
                            if reducedMotion || !isOpen || showingHint || showQuote || chatting { miner(lift: 0, glow: 0.5) }
                            else {
                                TimelineView(.animation(minimumInterval: 1.0 / 12.0)) { tick in
                                    let t = tick.date.timeIntervalSinceReferenceDate
                                    miner(lift: CGFloat(1 + sin(t * 5)) * 0.8, glow: (1 + sin(t * 2.4)) / 2)
                                }
                            }
                        }
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(language.text(showQuote ? "收起搭搭提示" : "询问搭搭配送费", showQuote ? "Hide delivery details" : "Ask DaDa about delivery"))
                    .accessibilityValue(showQuote ? scale.minerMessage(isOpen: isOpen, language: language) : language.text("已搭\(scale.count)人", "\(scale.count) joined"))
                    .position(x: center, y: 43 - 17.5)
                    Text("···").bold().foregroundStyle(umber).offset(x: width + 1, y: 32).accessibilityHidden(true)
                }
                .frame(width: width, height: 48, alignment: .topLeading)
            }.frame(height: 48)
            HStack(alignment: .top, spacing: 0) {
                ForEach(scale.marks, id: \.self) { mark in
                    let people = language.text("\(mark)人", "\(mark) people")
                    let amount = MilestoneScale.feeLabel(for: mark, language: language)
                    ViewThatFits(in: .horizontal) {
                        HStack(spacing: 3) { Text(people); Text(amount) }.fixedSize()
                        VStack(spacing: 1) {
                            Text(people).minimumScaleFactor(0.55)
                            Text(amount)
                        }
                    }
                    .font(.caption.weight(.semibold)).foregroundStyle(umber)
                    .frame(maxWidth: .infinity)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel(Text(people + " · " + amount + " · " + (mark <= scale.count ? language.text("已达成", "Reached") : language.text("待达成", "Upcoming"))))
                }
            }
        }
        .padding(.horizontal, 17)
        .animation(reducedMotion ? nil : .easeInOut(duration: 0.48), value: scale.count)
        .sheet(isPresented: $chatting) { MinerConversation(scale: scale, open: isOpen) }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillShowNotification)) { _ in keyboardVisible = true }
        .onReceive(NotificationCenter.default.publisher(for: UIResponder.keyboardWillHideNotification)) { _ in keyboardVisible = false }
        .task(id: HintTimerKey(eligible: canOfferHint, activity: activity)) { await scheduleHints() }
        .onChange(of: scenePhase) { phase in
            if phase == .background { showingHint = false }
        }
        .onDisappear { showingHint = false }
    }
}


/// Places the bubble above/right of the miner and keeps its whole text within the rail.
private struct MinerBubblePlacement: Layout {
    let fraction: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let bubble = subviews.first else { return .zero }
        let width = max(0, proposal.width ?? 230)
        let size = bubble.sizeThatFits(ProposedViewSize(width: min(230, width), height: nil))
        return CGSize(width: width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let bubble = subviews.first else { return }
        let proposed = ProposedViewSize(width: min(230, bounds.width), height: nil)
        let width = bubble.sizeThatFits(proposed).width
        let left = max(0, min(bounds.width - width, bounds.width * fraction + 8))
        bubble.place(at: CGPoint(x: bounds.minX + left, y: bounds.minY), anchor: .topLeading, proposal: proposed)
    }
}
