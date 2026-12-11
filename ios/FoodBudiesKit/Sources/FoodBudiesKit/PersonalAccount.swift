import CryptoKit
import Foundation
import SwiftUI

public enum DaDaOutfit: String, CaseIterable, Codable, Hashable {
    case classic, sprout, chef
    var imageName: String { self == .classic ? "miner" : "bao-" + rawValue }

    func label(_ language: MealLanguage) -> String {
        switch self {
        case .classic: return language.text("原味", "Classic")
        case .sprout: return language.text("青芽", "Sprout")
        case .chef: return language.text("小厨", "Chef")
        }
    }
}

/// Supply the environment value above the persistent header so existing screens share the account’s DaDa.
private struct DaDaOutfitKey: EnvironmentKey { static let defaultValue = DaDaOutfit.classic }
public extension EnvironmentValues {
    var dadaOutfit: DaDaOutfit {
        get { self[DaDaOutfitKey.self] }
        set { self[DaDaOutfitKey.self] = newValue }
    }
}

public struct MealUserProfile: Codable, Equatable {
    public var nickname: String
    public var avatarJPEG: Data?

    public static let nicknameLimit = 24

    public var isValid: Bool {
        nickname.trimmingCharacters(in: .whitespacesAndNewlines).count <= Self.nicknameLimit
    }

    public func displayName(_ language: MealLanguage) -> String {
        let name = nickname.trimmingCharacters(in: .whitespacesAndNewlines)
        return name.isEmpty ? language.text("饭搭子", "Food buddy") : name
    }

    public init(nickname: String, avatarJPEG: Data? = nil) {
        self.nickname = nickname
        self.avatarJPEG = avatarJPEG
    }
}

public enum ProfilePostKind: String, Codable, Hashable { case talk, market }

public struct ProfilePostKey: Codable, Hashable {
    public let kind: ProfilePostKind
    public let id: String
    public init(kind: ProfilePostKind, id: String) { self.kind = kind; self.id = id }
}

/// Already-authorized items from the host's ordinary feeds. Open a post by key, never by its title.
public struct ProfilePostSummary: Identifiable {
    public let id: ProfilePostKey
    public let authorID: String
    public let title: String
    public let publishedAt: Date
    public init(id: ProfilePostKey, authorID: String, title: String, publishedAt: Date) {
        self.id = id
        self.authorID = authorID
        self.title = title
        self.publishedAt = publishedAt
    }
}

public struct PersonalAccountData: Codable, Equatable {
    public var profile: MealUserProfile
    public var outfit: DaDaOutfit
    public var likes: [ProfilePostKey: Date]

    public init(profile: MealUserProfile, outfit: DaDaOutfit = .classic, likes: [ProfilePostKey: Date] = [:]) {
        self.profile = profile; self.outfit = outfit; self.likes = likes
    }

    public func ownPosts(from posts: [ProfilePostSummary], accountID: String) -> [ProfilePostSummary] {
        posts.filter { $0.authorID == accountID }.sorted { $0.publishedAt > $1.publishedAt }
    }

    public func likedPosts(from posts: [ProfilePostSummary]) -> [ProfilePostSummary] {
        posts.filter { likes[$0.id] != nil }.sorted { (likes[$0.id] ?? .distantPast) > (likes[$1.id] ?? .distantPast) }
    }
}

public enum PersonalAccountError: Error { case nicknameTooLong, badPhoto }

/// Production adapters bind the account ID to the authenticated session and return canonical data.
public enum PersonalAccountChange {
    case profile(MealUserProfile), outfit(DaDaOutfit), like(ProfilePostKey, Bool)
}
public protocol PersonalAccountRepository {
    func fetch() async throws -> PersonalAccountData
    func apply(_ change: PersonalAccountChange) async throws -> PersonalAccountData
}

/// Reuse one actor per signed-in demo account. Updates read, patch and atomically replace its private file.
public actor LocalPersonalAccountRepository: PersonalAccountRepository {
    private let file: URL
    private let original: MealUserProfile

    public init(accountID: String, original: MealUserProfile, directory: URL) {
        let hash = SHA256.hash(data: Data(accountID.utf8)).map { String(format: "%02x", $0) }.joined()
        self.file = directory.appendingPathComponent(hash + ".json")
        self.original = original
    }

    public func fetch() async throws -> PersonalAccountData { try readSnapshot() }

    private func readSnapshot() throws -> PersonalAccountData {
        guard FileManager.default.fileExists(atPath: file.path) else { return PersonalAccountData(profile: original) }
        return try JSONDecoder().decode(PersonalAccountData.self, from: Data(contentsOf: file))
    }

    public func apply(_ change: PersonalAccountChange) async throws -> PersonalAccountData {
        var current = try readSnapshot()
        switch change {
        case .profile(var profile):
            guard profile.isValid else { throw PersonalAccountError.nicknameTooLong }
            profile.nickname = profile.nickname.trimmingCharacters(in: .whitespacesAndNewlines)
            current.profile = profile
        case .outfit(let outfit): current.outfit = outfit
        case .like(let key, let value):
            if value { if current.likes[key] == nil { current.likes[key] = Date() } }
            else { current.likes.removeValue(forKey: key) }
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(current).write(to: file, options: [.atomic, .completeFileProtection])
        return current
    }
}

@MainActor
public final class MealPersonalAccount: ObservableObject {
    public let accountID: String
    @Published public private(set) var data: PersonalAccountData
    @Published public private(set) var ready = false
    @Published public private(set) var busy = false
    @Published public private(set) var failed = false
    private let repository: PersonalAccountRepository

    public init(accountID: String, original: MealUserProfile, repository: PersonalAccountRepository) {
        self.accountID = accountID; self.data = PersonalAccountData(profile: original); self.repository = repository
    }

    public func load() async {
        guard !busy && !ready else { return }
        busy = true; failed = false
        defer { busy = false }
        do { data = try await repository.fetch(); ready = true }
        catch { failed = true }
    }

    @discardableResult
    public func update(_ change: PersonalAccountChange) async -> Bool {
        guard ready && !busy else { return false }
        busy = true; failed = false
        defer { busy = false }
        do { data = try await repository.apply(change); return true }
        catch { failed = true; return false }
    }
}
