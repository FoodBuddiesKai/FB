import Foundation
import FoodBudiesKit
import ImageIO
import UIKit
import UniformTypeIdentifiers

/// Community, profile and hall calls on top of APIClient.
enum CommunityAPI {
    private static var api: APIClient { .shared }

    struct PhotoUpload: Encodable { let mime = "image/jpeg"; let data: String }

    // MARK: Posts

    static func posts(topic: String, day: String?) async throws -> [Post] {
        var query = ["topic": topic]
        if let day { query["day"] = day }
        let list: PostList = try await api.request("GET", "/api/posts", query: query)
        return list.posts
    }

    static func post(_ id: String) async throws -> Post {
        let envelope: PostEnvelope = try await api.request("GET", "/api/posts/\(id)")
        return envelope.post
    }

    static func publishTalk(day: String, text: String, jpeg: Data?, productID: String?) async throws -> Post {
        struct Body: Encodable {
            let topic = "meal"; let day: String; let operationId: String; let text: String; let productId: String?; let photo: String?
        }
        let photo = try jpeg.map { try ImageTools.uploadJPEG($0) }?.base64EncodedString()
        let envelope: PostEnvelope = try await api.request("POST", "/api/posts", body: Body(day: day,
            operationId: UUID().uuidString.lowercased(), text: text, productId: productID, photo: photo))
        return envelope.post
    }

    static func publishListing(_ items: [MovingSaleItem], text: String = "") async throws -> Post {
        struct Item: Encodable { let id: String; let name: String; let priceCents: Int; let photo: String? }
        struct Body: Encodable { let topic = "secondhand"; let operationId: String; let text: String; let items: [Item] }
        let mapped = try items.map { item in
            Item(id: item.id.uuidString.lowercased(), name: item.name, priceCents: item.priceCents,
                 photo: try item.jpeg.map { try ImageTools.uploadJPEG($0) }?.base64EncodedString())
        }
        let envelope: PostEnvelope = try await api.request("POST", "/api/posts",
            body: Body(operationId: UUID().uuidString.lowercased(), text: text, items: mapped))
        return envelope.post
    }

    static func deletePost(_ id: String) async throws { try await api.raw("DELETE", "/api/posts/\(id)") }

    static func setLike(_ id: String, liked: Bool) async throws -> Post {
        struct Body: Encodable { let liked: Bool }
        let envelope: PostEnvelope = try await api.request("PUT", "/api/posts/\(id)/like", body: Body(liked: liked))
        return envelope.post
    }

    static func comments(_ postID: String) async throws -> [Comment] {
        let list: CommentList = try await api.request("GET", "/api/posts/\(postID)/comments")
        return list.comments
    }

    static func addComment(_ postID: String, text: String, itemID: String?) async throws -> [Comment] {
        struct Body: Encodable { let operationId: String; let text: String; let itemId: String? }
        let list: CommentList = try await api.request("POST", "/api/posts/\(postID)/comments",
            body: Body(operationId: UUID().uuidString.lowercased(), text: text, itemId: itemID))
        return list.comments
    }

    static func deleteComment(_ id: String) async throws { try await api.raw("DELETE", "/api/comments/\(id)") }

    static func activity(_ kind: String) async throws -> [Post] {
        let list: PostList = try await api.request("GET", "/api/me/activity", query: ["kind": kind])
        return list.posts
    }

    // MARK: Safety

    static func report(type: String, id: String, reason: String) async throws {
        struct Body: Encodable { let targetType: String; let targetId: String; let reason: String }
        try await api.raw("POST", "/api/reports", body: Body(targetType: type, targetId: id, reason: reason))
    }

    static func block(userID: String) async throws {
        struct Body: Encodable { let userId: String }
        try await api.raw("POST", "/api/blocks", body: Body(userId: userID))
    }

    static func unblock(userID: String) async throws { try await api.raw("DELETE", "/api/blocks/\(userID)") }

    static func blocked() async throws -> [BlockedUser] {
        let list: BlockList = try await api.request("GET", "/api/blocks")
        return list.users
    }

    // MARK: Reminder hall

    static func hall(day: String) async throws -> HallSnapshot {
        try await api.request("GET", "/api/runs/\(Catalog.runID)/reminders", query: ["campus": Catalog.campus, "day": day])
    }

    static func sendHall(day: String, kind: String, text: String, jpeg: Data? = nil, noticeID: String? = nil,
                         pickup: String? = nil) async throws -> HallSnapshot {
        struct Body: Encodable {
            let kind: String; let operationId: String; let text: String
            let photo: PhotoUpload?; let noticeId: String?; let pickup: String?
        }
        let photo = try jpeg.map { PhotoUpload(data: try ImageTools.hallJPEG($0).base64EncodedString()) }
        return try await api.request("POST", "/api/runs/\(Catalog.runID)/reminders",
            query: ["campus": Catalog.campus, "day": day],
            body: Body(kind: kind, operationId: UUID().uuidString.lowercased(), text: text, photo: photo,
                       noticeId: noticeID, pickup: pickup))
    }
}

/// Re-encodes photos before upload: orientation applied, metadata (incl. location) stripped.
enum ImageTools {
    enum Failure: Error { case unreadable, tooLarge }

    static func jpeg(_ data: Data, maxPixel: Int, quality: CGFloat) throws -> Data {
        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else { throw Failure.unreadable }
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: maxPixel
        ]
        guard let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else { throw Failure.unreadable }
        let output = NSMutableData()
        guard let destination = CGImageDestinationCreateWithData(output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else {
            throw Failure.unreadable
        }
        CGImageDestinationAddImage(destination, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        guard CGImageDestinationFinalize(destination) else { throw Failure.unreadable }
        return output as Data
    }

    /// Posts and listings: longest side 1600 px, under 2 MB.
    static func uploadJPEG(_ data: Data) throws -> Data {
        for (pixels, quality) in [(1600, 0.8), (1280, 0.7), (1024, 0.6)] {
            let result = try jpeg(data, maxPixel: pixels, quality: quality)
            if result.count < 1_900_000 { return result }
        }
        throw Failure.tooLarge
    }

    /// Reminder hall: longest side 1280 px, under 350 KiB (server limit).
    static func hallJPEG(_ data: Data) throws -> Data {
        for (pixels, quality) in [(1280, 0.7), (1024, 0.6), (800, 0.5), (640, 0.45)] {
            let result = try jpeg(data, maxPixel: pixels, quality: quality)
            if result.count < 350 * 1024 { return result }
        }
        throw Failure.tooLarge
    }
}

/// Backs the handoff kit's MealPersonalAccount with the real account API, so the kit's
/// profile editor, DaDa outfit choice and like buttons read and write server data.
actor RemotePersonalAccountRepository: PersonalAccountRepository {
    private var lastProfile: MealUserProfile?

    func fetch() async throws -> PersonalAccountData {
        let me: Me = try await APIClient.shared.request("GET", "/api/me")
        var avatar: Data?
        if let url = APIClient.shared.absolute(me.avatarURL) {
            avatar = try? await URLSession.shared.data(from: url).0
        }
        let liked = (try? await CommunityAPI.activity("likes")) ?? []
        var likes: [ProfilePostKey: Date] = [:]
        // The server returns likes newest first; spread synthetic times so the kit keeps that order.
        for (index, post) in liked.enumerated() {
            likes[key(for: post)] = Date(timeIntervalSince1970: TimeInterval(liked.count - index))
        }
        let profile = MealUserProfile(nickname: me.nickname, avatarJPEG: avatar)
        lastProfile = profile
        return PersonalAccountData(profile: profile, outfit: DaDaOutfit(rawValue: me.outfit) ?? .classic, likes: likes)
    }

    func apply(_ change: PersonalAccountChange) async throws -> PersonalAccountData {
        switch change {
        case .profile(let profile):
            guard profile.isValid else { throw PersonalAccountError.nicknameTooLong }
            struct Name: Encodable { let nickname: String }
            try await APIClient.shared.raw("PATCH", "/api/me", body: Name(nickname: profile.nickname.trimmingCharacters(in: .whitespacesAndNewlines)))
            if profile.avatarJPEG != lastProfile?.avatarJPEG {
                struct Avatar: Encodable { let photo: String? }
                try await APIClient.shared.raw("PUT", "/api/me/avatar", body: Avatar(photo: profile.avatarJPEG?.base64EncodedString()))
            }
        case .outfit(let outfit):
            struct Outfit: Encodable { let outfit: String }
            try await APIClient.shared.raw("PATCH", "/api/me", body: Outfit(outfit: outfit.rawValue))
        case .like(let key, let liked):
            _ = try await CommunityAPI.setLike(key.id, liked: liked)
        }
        return try await fetch()
    }

    nonisolated func key(for post: Post) -> ProfilePostKey {
        ProfilePostKey(kind: post.isMarket ? .market : .talk, id: post.id)
    }
}

extension Post {
    var profileKey: ProfilePostKey { ProfilePostKey(kind: isMarket ? .market : .talk, id: id) }
}
