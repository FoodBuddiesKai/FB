import Foundation

/// Errors returned by the FoodBudies API, keyed by the server's `error` code.
struct APIError: LocalizedError, Equatable {
    let status: Int
    let code: String

    var errorDescription: String? { L10n.errorMessage(code) }

    static let network = APIError(status: 0, code: "network")
    static let decoding = APIError(status: 0, code: "decoding")
}

/// Thin async JSON client for the Cloudflare Worker API.
final class APIClient {
    static let shared = APIClient()

    let baseURL: URL
    private let session: URLSession
    private let decoder = JSONDecoder()
    private let encoder = JSONEncoder()
    var token: String? {
        get { Keychain.read("session") }
        set { if let value = newValue { Keychain.write("session", value) } else { Keychain.delete("session") } }
    }

    init(baseURL: URL? = nil, session: URLSession = .shared) {
        let configured = Bundle.main.object(forInfoDictionaryKey: "FBAPIBaseURL") as? String
        self.baseURL = baseURL ?? URL(string: configured ?? "") ?? URL(string: "http://localhost:8787")!
        self.session = session
    }

    /// Resolves server-relative paths such as `/media/p/…jpg` against the API host.
    func absolute(_ path: String?) -> URL? {
        guard let path, !path.isEmpty else { return nil }
        if path.hasPrefix("http") { return URL(string: path) }
        return URL(string: path, relativeTo: baseURL)?.absoluteURL
    }

    func request<T: Decodable>(_ method: String, _ path: String, query: [String: String] = [:],
                               body: Encodable? = nil, as type: T.Type = T.self) async throws -> T {
        let data = try await raw(method, path, query: query, body: body)
        do { return try decoder.decode(T.self, from: data) } catch { throw APIError.decoding }
    }

    @discardableResult
    func raw(_ method: String, _ path: String, query: [String: String] = [:], body: Encodable? = nil) async throws -> Data {
        var components = URLComponents(url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { components.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        request.timeoutInterval = 30
        if let token { request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization") }
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try encoder.encode(AnyEncodable(body))
        }
        let data: Data, response: URLResponse
        do { (data, response) = try await session.data(for: request) } catch { throw APIError.network }
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let code = (try? decoder.decode(ErrorBody.self, from: data))?.error ?? "http_\(status)"
            if status == 401 { NotificationCenter.default.post(name: .sessionExpired, object: nil) }
            throw APIError(status: status, code: code)
        }
        return data
    }

    private struct ErrorBody: Decodable { let error: String }
}

private struct AnyEncodable: Encodable {
    let value: Encodable
    init(_ value: Encodable) { self.value = value }
    func encode(to encoder: Encoder) throws { try value.encode(to: encoder) }
}

extension Notification.Name {
    static let sessionExpired = Notification.Name("FoodBudies.sessionExpired")
}
