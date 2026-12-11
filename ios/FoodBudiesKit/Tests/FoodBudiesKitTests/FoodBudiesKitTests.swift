import XCTest
import UIKit
@testable import FoodBudiesKit

final class FoodBudiesKitTests: XCTestCase {
    func testGlobeCyclesBetweenBothLanguages() {
        XCTAssertEqual(MealLanguage.chinese.switchHint, "EN")
        XCTAssertEqual(MealLanguage.english.switchHint, "中")
        XCTAssertEqual(MealLanguage.chinese.alternate, .english)
        XCTAssertEqual(MealLanguage.english.alternate, .chinese)
    }

    func testQuickPostCanSendJustAPhotoOrJustText() {
        XCTAssertFalse(TalkPostDraft(text: "   ").hasContent)
        XCTAssertTrue(TalkPostDraft(text: "来啦").hasContent)
        XCTAssertTrue(TalkPostDraft(jpeg: Data([1])).hasContent)
    }

    func testMenuTabAlwaysKeepsItsPlainLabel() {
        for page in [MealDestination.menu, .community, .hall, .orders] {
            XCTAssertEqual(page.menuLabel(.chinese), "搭")
            XCTAssertEqual(page.menuLabel(.english), "Meals")
        }
    }

    func testMinerAnswersKnownTopicsWithLiveRunState() {
        XCTAssertEqual(MinerTopic.matching("明早几点截单"), .cutoff)
        XCTAssertEqual(MinerTopic.matching("Where does my refund go?"), .credit)
        XCTAssertEqual(MinerTopic.matching("现在配送多少？"), .delivery)
        XCTAssertEqual(MinerTopic.matching("favorite color"), .unknown)
        XCTAssertTrue(MinerTopic.delivery.answer(scale: .init(count: 22), open: true, language: .chinese).contains("$2.27"))
        XCTAssertTrue(MinerTopic.delivery.answer(scale: .init(count: 23), open: true, language: .chinese).contains("$2.17"))
        XCTAssertTrue(MinerTopic.cutoff.answer(scale: .init(count: 9), open: false, language: .chinese).contains("已截单"))
        XCTAssertEqual(MilestoneScale(count: 22).minerQuoteLines(open: true, language: .chinese).count, 3)
    }

    @MainActor
    func testIdleHintsWaitAndHaveASessionCap() {
        let clock = Date(timeIntervalSince1970: 1000)
        let budget = MinerHintBudget()
        XCTAssertEqual(budget.delay(after: clock), 45)
        XCTAssertEqual(budget.line(forOrdinal: 1, language: .chinese), "点我，随时聊聊！")
        XCTAssertEqual(budget.line(forOrdinal: 2, language: .english), "Curious about delivery?")
        XCTAssertTrue(budget.claim(at: clock))
        XCTAssertFalse(budget.claim(at: clock.addingTimeInterval(179)))
        XCTAssertTrue(budget.claim(at: clock.addingTimeInterval(180)))
        XCTAssertFalse(budget.claim(at: clock.addingTimeInterval(900)))
    }

    @MainActor
    func testCartAmountAndCaptionMatchTheReferenceSRGBColors() {
        for (color, expected) in [(MealCartBar.amountInk, [183, 47, 35]),
                                  (MealCartBar.captionInk, [101, 87, 72])] {
            var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, opacity: CGFloat = 0
            XCTAssertTrue(UIColor(color).getRed(&red, green: &green, blue: &blue, alpha: &opacity))
            XCTAssertEqual([red, green, blue].map { Int(($0 * 255).rounded()) }, expected)
            XCTAssertEqual(opacity, 1, accuracy: 0.0001)
        }
    }

    func testPriceExplanationAndOrderControlsAreIndependent() {
        XCTAssertTrue(MealCartBarState.chooseItems.offersPrepayRules)
        XCTAssertFalse(MealCartBarState.chooseItems.canOpenOrder)
        XCTAssertTrue(MealCartBarState.readyToPrepay.offersPrepayRules)
        XCTAssertTrue(MealCartBarState.readyToPrepay.canOpenOrder)
        for state in [MealCartBarState.prepaid, .editing, .syncing, .closed, .settled, .cancelled, .unpaid] {
            XCTAssertFalse(state.offersPrepayRules)
        }
        XCTAssertEqual(MealCartBarState.readyToPrepay.priceLabel(.english), "Prepay")
        XCTAssertEqual(MealCartBarState.prepaid.priceLabel(.chinese), "已预付")
        XCTAssertEqual(MealCartBarState.editing.priceLabel(.chinese), "修改后")
    }

    func testDictationAppendsToDraftAndPreservesPhoto() {
        var draft = TalkPostDraft(text: "先点菜", jpeg: Data([1]))
        draft.appendDictation(" 再拿餐 ", language: .chinese)
        XCTAssertEqual(draft.text, "先点菜再拿餐")
        XCTAssertEqual(draft.jpeg, Data([1]))
        draft = TalkPostDraft(text: "Lunch")
        draft.appendDictation(" together ", language: .english)
        draft.appendDictation(" ", language: .english)
        XCTAssertEqual(draft.text, "Lunch together")
    }

    func testMinerQuoteTracksRealCountAndClosedState() {
        XCTAssertEqual(MilestoneScale(count: 22).minerMessage(isOpen: true),
                       "已搭22人啦！现在配送费约 $2.27/人，再搭3人就是 $2/人啦。")
        XCTAssertTrue(MilestoneScale(count: 25).minerMessage(isOpen: true).contains("再搭5人，人均约 $1.67 啦。"))
        XCTAssertTrue(MilestoneScale(count: 20).minerMessage(isOpen: true).contains("再搭5人"))
        XCTAssertTrue(MilestoneScale(count: 51).minerMessage(isOpen: true).contains("再搭4人"))
        XCTAssertTrue(MilestoneScale(count: 0).minerMessage(isOpen: true).contains("还差10人"))
        XCTAssertFalse(MilestoneScale(count: 9).minerMessage(isOpen: false).contains("$"))
        XCTAssertFalse(MilestoneScale(count: 22).minerMessage(isOpen: false).contains("再搭"))
        XCTAssertTrue(MilestoneScale(count: 5001).minerMessage(isOpen: true, language: .english).contains("<$0.01"))
    }

    func testEarlyAndOpenEndedFlags() {
        for n in [0, 5, 9, 10, 14] { XCTAssertEqual(MilestoneScale(count: n).marks, [5, 10, 15]) }
        XCTAssertEqual(MilestoneScale(count: 20).marks, [15, 20, 25])
        XCTAssertEqual(MilestoneScale(count: 25).marks, [20, 25, 30])
        XCTAssertEqual(MilestoneScale(count: 55).marks, [50, 55, 60])
    }

    func testAmountsUseIntegerCents() {
        XCTAssertEqual(MilestoneScale.feeLabel(for: 5), "未起送")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 10), "$5.00")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 15), "约$3.33")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 20), "$2.50")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 21), "约$2.38")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 25), "$2.00")
        XCTAssertEqual(MilestoneScale.feeLabel(for: 5001), "<$0.01")
    }

    func testCartUsesFlagAnchorsAtEveryIntermediateCount() {
        let from = MilestoneScale.flagPosition(at: 1)
        let to = MilestoneScale.flagPosition(at: 2)
        for n in 20...24 {
            let scale = MilestoneScale(count: n)
            XCTAssertEqual(scale.marks, [15, 20, 25])
            XCTAssertEqual((scale.position - from) / (to - from), Double(n - 20) / 5, accuracy: 0.0000001)
        }
        let rolled = MilestoneScale(count: 25)
        XCTAssertEqual(rolled.marks, [20, 25, 30])
        XCTAssertEqual(rolled.position, from, accuracy: 0.0000001)
        for n in [5, 10, 15, 20, 25, 55] {
            let scale = MilestoneScale(count: n)
            guard let slot = scale.marks.firstIndex(of: n) else { return XCTFail("Missing current marker") }
            XCTAssertEqual(scale.position, MilestoneScale.flagPosition(at: slot), accuracy: 0.0000001)
        }
        XCTAssertEqual(MilestoneScale(count: 0).position, 0, accuracy: 0.0000001)
    }

    func testPublicPriceAtEachStepFrom20To25() {
        let expected = ["$2.50", "约$2.38", "约$2.27", "约$2.17", "约$2.08", "$2.00"]
        XCTAssertEqual((20...25).map { MilestoneScale.feeLabel(for: $0) }, expected)
    }

    func testRailAndClock() {
        XCTAssertEqual(MilestoneScale(count: 0).position, 0, accuracy: 0.001)
        XCTAssertEqual(MilestoneScale(count: 20).position, 0.5, accuracy: 0.001)
        XCTAssertEqual(MilestoneScale.clock(seconds: -1), "00:00:00")
        XCTAssertEqual(MilestoneScale.clock(seconds: 2520), "00:42:00")
    }

    func testInviteReferencesDayAndRunOnly() throws {
        let root = try XCTUnwrap(URL(string: "https://example.com/open?demo=1#fn"))
        let invite = try XCTUnwrap(CampusInvite(openRunURL: root, runID: "umn-afternoon",
                                                day: "2026-12-11", message: "一起拼饭"))
        XCTAssertEqual(invite.destination.absoluteString, "https://example.com/open?run=umn-afternoon&day=2026-12-11")
        XCTAssertNotNil(invite.qrImage())
        let local = try XCTUnwrap(URL(string: "file:///menu"))
        XCTAssertNil(CampusInvite(openRunURL: local, runID: "umn", day: "2026-12-11", message: ""))
    }
}
