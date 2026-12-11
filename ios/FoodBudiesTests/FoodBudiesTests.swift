import XCTest
@testable import FoodBudies

final class FoodBudiesTests: XCTestCase {
    func testMoneyFormatting() {
        XCTAssertEqual(Money.format(0), "$0.00")
        XCTAssertEqual(Money.format(250), "$2.50")
        XCTAssertEqual(Money.format(-283), "-$2.83")
        XCTAssertEqual(Money.format(123456), "$1234.56")
    }

    func testCatalogMatchesBackendOrder() {
        // Must stay in the same order and prices as backend/src/menu.mjs.
        XCTAssertEqual(Catalog.items.map(\.id), ["meal", "shrimp", "pandan-lunch", "pandan", "curry", "niangpi",
                                                 "roujiamo", "purple-tea", "osmanthus", "jasmine"])
        XCTAssertEqual(Catalog.items.first?.priceCents, 500)
        XCTAssertEqual(Catalog.foodCents([1, 1, 0, 0, 0, 0, 0, 0, 0, 0]), 1500)
    }

    func testBasketLinesSkipEmptyItems() {
        let lines = BasketLine.lines([2, 0, 0, 0, 0, 0, 0, 0, 0, 1])
        XCTAssertEqual(lines.map(\.id), ["meal", "jasmine"])
        XCTAssertEqual(lines.map(\.quantity), [2, 1])
    }
}
