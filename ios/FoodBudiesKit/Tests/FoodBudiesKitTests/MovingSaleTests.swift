import XCTest
@testable import FoodBudiesKit

final class MovingSaleTests: XCTestCase {
    @MainActor
    func testGalleryFillsVacanciesInOrderAndKeepsExistingImage() throws {
        let lamp = Data([1]), book = Data([2]), box = Data([3])
        var drafts = [MovingItemDraft(name: "台灯", price: "8", jpeg: lamp),
                      MovingItemDraft(name: "课本", price: "5.50")]
        let firstIDs = drafts.map(\.id)
        MovingSaleComposer.addPhotos([book, box], to: &drafts)
        XCTAssertEqual(drafts.map(\.jpeg), [lamp, book, box])
        XCTAssertEqual(Array(drafts.map(\.id).prefix(2)), firstIDs)
        XCTAssertEqual(drafts.count, 3)
        drafts.remove(at: 1)
        XCTAssertEqual(drafts[0].jpeg, lamp)
        XCTAssertEqual(drafts[1].jpeg, box)
        XCTAssertNotEqual(drafts[1].id, firstIDs[1])
    }

    func testFreeItemWithoutImageIsValid() throws {
        let row = MovingItemDraft(name: "  收纳盒  ", price: "0")
        let item = try row.item(at: 1)
        XCTAssertEqual(item.name, "收纳盒")
        XCTAssertEqual(item.priceCents, 0)
        XCTAssertEqual(item.id, row.id)
        XCTAssertNil(item.jpeg)
        XCTAssertEqual(try MovingItemDraft(name: "书", price: "5.5").item(at: 2).priceCents, 550)
        XCTAssertThrowsError(try MovingItemDraft(name: "书", price: "").item(at: 1))
        XCTAssertThrowsError(try MovingItemDraft(name: "", price: "0").item(at: 1))
        XCTAssertThrowsError(try MovingItemDraft(name: "书", price: "1.333").item(at: 1))
    }
}
