import Foundation

// MARK: - Menu (must match backend/src/menu.mjs: same IDs, order and cent prices)

struct MenuItem: Identifiable, Hashable {
    enum Category: String { case food, drink }
    let id: String
    let name: String
    let priceCents: Int
    let category: Category
    var imageName: String { "menu-" + id }
}

enum Catalog {
    static let items: [MenuItem] = [
        MenuItem(id: "meal", name: "Pub Buffet 定制盒饭", priceCents: 500, category: .food),
        MenuItem(id: "shrimp", name: "Shrimp Fried Rice", priceCents: 1000, category: .food),
        MenuItem(id: "pandan-lunch", name: "Pandan Chicken Lunch Set", priceCents: 2750, category: .food),
        MenuItem(id: "pandan", name: "Pandan Chicken Set", priceCents: 2108, category: .food),
        MenuItem(id: "curry", name: "Curry Tofu Casserole Set", priceCents: 1731, category: .food),
        MenuItem(id: "niangpi", name: "Lanzhou-Style Niangpi", priceCents: 1636, category: .food),
        MenuItem(id: "roujiamo", name: "Niangpi & Pork Roujiamo Set", priceCents: 2607, category: .food),
        MenuItem(id: "purple-tea", name: "Da Hong Pao Soy & Purple Rice Meal Tea", priceCents: 954, category: .drink),
        MenuItem(id: "osmanthus", name: "Osmanthus Fermented-Rice Jelly Milk Tea", priceCents: 900, category: .drink),
        MenuItem(id: "jasmine", name: "Jasmine Triple-Fruit Tea", priceCents: 1009, category: .drink)
    ]
    static let stops = ["Coffman Union", "Northrop Mall", "Superblock"]
    static let runID = "umn-afternoon"
    static let campus = "umn"
    static let prepaidFeeCents = 500
    static let deliveryCents = 5000
    static let minimumPeople = 10
    static let maxQuantity = 30

    static func item(_ id: String?) -> MenuItem? { items.first { $0.id == id } }

    static func foodCents(_ quantities: [Int]) -> Int {
        zip(items, quantities).reduce(0) { $0 + $1.0.priceCents * $1.1 }
    }
}

// MARK: - Run

struct RunPayment: Codable, Equatable {
    let status: String          // prepaid | withdrawn | settled | cancelled
    let foodCents: Int
    let prepaidCents: Int
    let walletUsedCents: Int
    let externalPaidCents: Int
    let creditCents: Int
    let externalRefundCents: Int
    let finalFeeCents: Int?
}

struct WalletEntry: Codable, Equatable, Identifiable {
    let day: String
    let kind: String
    let deltaCents: Int
    let createdAt: Double
    var id: String { "\(day)-\(kind)-\(createdAt)-\(deltaCents)" }
}

struct Wallet: Codable, Equatable {
    let balanceCents: Int
    let entries: [WalletEntry]
}

struct RunView: Codable, Equatable {
    let day: String
    let cutoffAt: Double        // Unix ms
    let serverNow: Double       // Unix ms
    let phase: String           // open | locked | cancelled
    let count: Int
    let joined: Bool
    let index: Int?
    let quantities: [Int]?
    let stop: Int?
    let payment: RunPayment?
    let paymentRevision: Int
    let wallet: Wallet

    var cutoffDate: Date { Date(timeIntervalSince1970: cutoffAt / 1000) }
    var isOpen: Bool { phase == "open" }
    var hasPrepaid: Bool { payment?.status == "prepaid" }
}

struct OrderRequest: Encodable {
    let quantities: [Int]
    let stop: Int
    let useBalance: Bool
    let revision: Int
    let operationId: String
}

struct WithdrawRequest: Encodable {
    let operationId: String
    let revision: Int
    let useBalance: Bool
}

struct CheckoutResponse: Decodable {
    let status: String                // completed | requires_payment
    let run: RunView?
    let checkoutId: String?
    let amountCents: Int?
    let clientSecret: String?
    let publishableKey: String?
    let merchantDisplayName: String?
}

// MARK: - Account

struct Me: Codable, Equatable {
    let id: String
    let nickname: String
    let displayName: String
    let avatarURL: String?
    let outfit: String
    let termsAccepted: Bool
    let isAdmin: Bool
}

struct SignInResponse: Decodable { let token: String; let userId: String }

// MARK: - Community

struct Author: Codable, Hashable {
    let id: String
    let name: String
    let avatarURL: String?
}

struct ListingItem: Codable, Hashable, Identifiable {
    let id: String
    let name: String
    let priceCents: Int
    let hasPhoto: Bool
    let photoURL: String?
}

struct Post: Codable, Hashable, Identifiable {
    let id: String
    let topic: String           // meal | secondhand
    let authorId: String
    let author: Author
    let owned: Bool
    let liked: Bool
    let likeCount: Int
    let commentCount: Int
    let text: String
    let productId: String?
    let photoURL: String?
    let items: [ListingItem]?
    let runDay: String?
    let createdAt: Double

    var date: Date { Date(timeIntervalSince1970: createdAt / 1000) }
    var isMarket: Bool { topic == "secondhand" }
}

struct PostList: Decodable { let posts: [Post] }
struct PostEnvelope: Decodable { let post: Post }

struct Comment: Codable, Hashable, Identifiable {
    let id: String
    let postId: String
    let authorId: String
    let author: Author
    let owned: Bool
    let text: String
    let itemId: String?
    let itemName: String?
    let createdAt: Double
}

struct CommentList: Decodable { let comments: [Comment] }

// MARK: - Reminder hall

struct HallMessage: Codable, Hashable, Identifiable {
    let id: String
    let sequence: Int
    let authorName: String
    let authorKey: String
    let authorRole: String
    let avatarURL: String?
    let isMine: Bool
    let text: String
    let createdAt: Double
    let hasPhoto: Bool?
    let photoURL: String?
    let pickup: String?
    let replies: [HallMessage]?

    var date: Date { Date(timeIntervalSince1970: createdAt / 1000) }
}

struct HallSnapshot: Decodable {
    struct Viewer: Decodable { let canReply: Bool; let canPostArrival: Bool }
    let viewer: Viewer
    let notices: [HallMessage]
    let messages: [HallMessage]
}

struct BlockedUser: Decodable, Identifiable { let id: String; let name: String }
struct BlockList: Decodable { let users: [BlockedUser] }

struct OK: Decodable {}
