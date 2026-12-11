import XCTest
@testable import FoodBudiesKit

final class PersonalAccountTests: XCTestCase {
    func testNicknameAndDestinations() {
        XCTAssertTrue(MealDestination.profile.isMyMeals)
        XCTAssertFalse(MealDestination.community.isMyMeals)
        XCTAssertTrue(MealUserProfile(nickname: String(repeating: "🌱", count: 24)).isValid)
        XCTAssertFalse(MealUserProfile(nickname: String(repeating: "🌱", count: 25)).isValid)
        XCTAssertEqual(MealUserProfile(nickname: "  ").displayName(.english), "Food buddy")
        XCTAssertEqual(DaDaOutfit.allCases.map(\.rawValue), ["classic", "sprout", "chef"])
    }

    func testPersistedProfileOutfitAndLikesAreScopedToAccountAndPostType() async throws {
        let directory = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: directory) }
        let initial = MealUserProfile(nickname: "Kai")
        let repo = LocalPersonalAccountRepository(accountID: "kai", original: initial, directory: directory)
        let talk = ProfilePostKey(kind: .talk, id: "same")
        let market = ProfilePostKey(kind: .market, id: "same")
        let day = Date(timeIntervalSince1970: 100)
        let posts = [
            ProfilePostSummary(id: talk, authorID: "kai", title: "Rice", publishedAt: day),
            ProfilePostSummary(id: market, authorID: "ann", title: "Lamp", publishedAt: day)
        ]
        _ = try await repo.apply(.profile(.init(nickname: " K ", avatarJPEG: Data([1]))))
        _ = try await repo.apply(.outfit(.sprout))
        let liked = try await repo.apply(.like(market, true))
        let repeatWrite = try await repo.apply(.like(market, true))
        XCTAssertEqual(liked.likes, repeatWrite.likes)
        let reload = LocalPersonalAccountRepository(accountID: "kai", original: initial, directory: directory)
        let saved = try await reload.fetch()
        XCTAssertEqual(saved.profile.nickname, "K")
        XCTAssertEqual(saved.profile.avatarJPEG, Data([1]))
        XCTAssertEqual(saved.outfit, .sprout)
        XCTAssertEqual(saved.ownPosts(from: posts, accountID: "kai").map(\.id), [talk])
        XCTAssertEqual(saved.likedPosts(from: posts).map(\.id), [market])
        let other = LocalPersonalAccountRepository(accountID: "ann", original: .init(nickname: "Ann"), directory: directory)
        let fresh = try await other.fetch()
        XCTAssertEqual(fresh.outfit, .classic)
        XCTAssertTrue(fresh.likes.isEmpty)
        let removed = try await reload.apply(.like(market, false))
        XCTAssertTrue(removed.likedPosts(from: posts).isEmpty)
    }
}
