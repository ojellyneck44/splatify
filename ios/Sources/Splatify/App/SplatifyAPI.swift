import Foundation
import SwiftUI
import AuthenticationServices
import Security
import UIKit

public struct SplatEntry: Identifiable, Codable, Hashable, Sendable {
    public let id: String
    public var name: String
    public var createdAt: Double
    public var status: String
    public var saved: Bool?
    public var isLocal: Bool?

    public init(id: String, name: String, createdAt: Double, status: String, saved: Bool? = nil, isLocal: Bool? = nil) {
        self.id = id
        self.name = name
        self.createdAt = createdAt
        self.status = status
        self.saved = saved
        self.isLocal = isLocal
    }
}

public struct UserInfo: Codable, Sendable {
    public let id: String?
    public let email: String?
    public let name: String?
}

public struct AuthProviders: Codable, Sendable {
    public let email: Bool?
    public let google: Bool?
    public let github: Bool?
    public let apple: Bool?
}

public struct AuthMeResponse: Codable, Sendable {
    public let user: UserInfo?
    public let providers: AuthProviders?
}

public struct AccountDataPayload: Codable, Sendable {
    public var splats: [SplatEntry]
    public var rooms: [String]?
    public var gone: [String]?
}

@MainActor
public final class SplatifyStore: ObservableObject {
    public static let baseURL = URL(string: "https://splatify.net")!

    @Published public var user: UserInfo?
    @Published public var providers = AuthProviders(email: true, google: true, github: true, apple: true)
    @Published public var splats: [SplatEntry] = []
    @Published public var gone: Set<String> = []
    @Published public var blockedIDs: Set<String> = []
    @Published public var activeProgress: (name: String, progress: Double, detail: String)?
    @Published public var statusMessage: String?

    private let session: URLSession
    private let cacheDir: URL
    private let localListURL: URL
    private let blockedURL: URL
    private var sessionToken: String? {
        didSet { saveSessionToken(sessionToken) }
    }

    public init() {
        let cfg = URLSessionConfiguration.default
        cfg.httpCookieAcceptPolicy = .always
        cfg.httpShouldSetCookies = true
        cfg.requestCachePolicy = .useProtocolCachePolicy
        self.session = URLSession(configuration: cfg)

        let appSup = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("Splatify", isDirectory: true)
        try? FileManager.default.createDirectory(at: appSup, withIntermediateDirectories: true)
        self.cacheDir = appSup.appendingPathComponent("splats", isDirectory: true)
        try? FileManager.default.createDirectory(at: self.cacheDir, withIntermediateDirectories: true)
        self.localListURL = appSup.appendingPathComponent("splats-list.json")
        self.blockedURL = appSup.appendingPathComponent("blocked.json")
        self.sessionToken = Self.loadSessionToken()

        loadLocal()
        Task { await refreshAuthAndSync() }
    }

    private func authedRequest(path: String, method: String = "GET") -> URLRequest {
        var req = URLRequest(url: Self.baseURL.appendingPathComponent(path))
        req.httpMethod = method
        if method != "GET" {
            req.setValue("application/json", forHTTPHeaderField: "Content-Type")
            req.setValue(Self.baseURL.absoluteString, forHTTPHeaderField: "Origin")
        }
        if let token = sessionToken, !token.isEmpty {
            req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        return req
    }

    private static let keychainService = "net.splatify.app"
    private static let keychainAccount = "session_token"

    private static func loadSessionToken() -> String? {
        let q: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: keychainService,
            kSecAttrAccount as String: keychainAccount,
            kSecReturnData as String: true,
            kSecMatchLimit as String: kSecMatchLimitOne,
        ]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess,
              let data = out as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    private func saveSessionToken(_ token: String?) {
        let base: [String: Any] = [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: Self.keychainService,
            kSecAttrAccount as String: Self.keychainAccount,
        ]
        SecItemDelete(base as CFDictionary)
        guard let token, !token.isEmpty, let data = token.data(using: .utf8) else { return }
        var item = base
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        SecItemAdd(item as CFDictionary, nil)
    }

    private func loadLocal() {
        if let d = try? Data(contentsOf: localListURL),
           let payload = try? JSONDecoder().decode(AccountDataPayload.self, from: d) {
            splats = payload.splats.sorted { $0.createdAt > $1.createdAt }
            gone = Set(payload.gone ?? [])
        }
        if let d = try? Data(contentsOf: blockedURL),
           let b = try? JSONDecoder().decode([String].self, from: d) {
            blockedIDs = Set(b)
        }
    }

    private func saveLocal() {
        let payload = AccountDataPayload(splats: splats, rooms: [], gone: Array(gone.suffix(1000)))
        if let d = try? JSONEncoder().encode(payload) {
            try? d.write(to: localListURL)
        }
    }

    public func refreshAuthAndSync() async {
        do {
            let (data, _) = try await session.data(for: authedRequest(path: "api/auth/me"))
            let me = try JSONDecoder().decode(AuthMeResponse.self, from: data)
            self.user = me.user
            if let p = me.providers { self.providers = p }
            if me.user != nil {
                await pullRemoteList()
            }
        } catch {
            // Offline or server unreachable; local list remains usable
        }
    }

    public func pullRemoteList() async {
        guard user != nil else { return }
        do {
            let (data, resp) = try await session.data(for: authedRequest(path: "api/auth/data"))
            guard (resp as? HTTPURLResponse)?.statusCode == 200 else { return }
            let remote = try JSONDecoder().decode(AccountDataPayload.self, from: data)
            let mergedGone = gone.union(remote.gone ?? [])
            var byId: [String: SplatEntry] = [:]
            for j in remote.splats + splats where !mergedGone.contains(j.id) {
                if let old = byId[j.id], old.status == "ready", j.status != "ready" {
                    var copy = j; copy.status = "ready"; byId[j.id] = copy
                } else {
                    byId[j.id] = j
                }
            }
            self.gone = mergedGone
            self.splats = byId.values.sorted { $0.createdAt > $1.createdAt }
            saveLocal()
        } catch {}
    }

    public func pushRemoteList() async {
        guard user != nil else { return }
        var req = authedRequest(path: "api/auth/data", method: "PUT")
        let payload = AccountDataPayload(splats: splats.filter { $0.isLocal != true }, rooms: [], gone: Array(gone.suffix(1000)))
        req.httpBody = try? JSONEncoder().encode(payload)
        _ = try? await session.data(for: req)
    }

    public func startEmailCode(email: String) async throws {
        var req = authedRequest(path: "api/auth/email/start", method: "POST")
        req.httpBody = try JSONEncoder().encode(["email": email])
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? "Could not send code"
            throw NSError(domain: "Splatify", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }
    }

    public func verifyEmailCode(email: String, code: String) async throws {
        var req = authedRequest(path: "api/auth/email/verify", method: "POST")
        req.httpBody = try JSONEncoder().encode(["email": email, "code": code])
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? "Invalid code"
            throw NSError(domain: "Splatify", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let tok = obj["token"] as? String, !tok.isEmpty {
            sessionToken = tok
        }
        await refreshAuthAndSync()
    }

    public func signInWithApple(identityToken: String, fullName: String?, email: String?) async throws {
        var req = authedRequest(path: "api/auth/apple", method: "POST")
        var body: [String: String] = ["identityToken": identityToken]
        if let fullName, !fullName.isEmpty { body["name"] = fullName }
        if let email, !email.isEmpty { body["email"] = email }
        req.httpBody = try JSONEncoder().encode(body)
        let (data, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
            let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String ?? "Apple sign-in unavailable"
            throw NSError(domain: "Splatify", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: msg])
        }
        if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
           let tok = obj["token"] as? String, !tok.isEmpty {
            sessionToken = tok
        }
        await refreshAuthAndSync()
    }

    public func signInWithOAuth(provider: String) async throws {
        var comps = URLComponents(url: Self.baseURL.appendingPathComponent("api/auth/\(provider)"), resolvingAgainstBaseURL: false)!
        comps.queryItems = [URLQueryItem(name: "native", value: "1")]
        guard let url = comps.url else { return }

        let callbackURL: URL = try await withCheckedThrowingContinuation { cont in
            let authSession = ASWebAuthenticationSession(url: url, callbackURLScheme: "splatify") { cb, err in
                if let err {
                    cont.resume(throwing: err)
                } else if let cb {
                    cont.resume(returning: cb)
                } else {
                    cont.resume(throwing: NSError(domain: "Splatify", code: -1, userInfo: [NSLocalizedDescriptionKey: "Sign in cancelled."]))
                }
            }
            authSession.presentationContextProvider = WebAuthPresenter.shared
            authSession.prefersEphemeralWebBrowserSession = false
            authSession.start()
        }

        let cbComps = URLComponents(url: callbackURL, resolvingAgainstBaseURL: false)
        let items = cbComps?.queryItems ?? []
        let status = items.first(where: { $0.name == "signin" })?.value
        let tok = items.first(where: { $0.name == "token" })?.value
        guard status == "ok", let tok, !tok.isEmpty else {
            throw NSError(domain: "Splatify", code: 401, userInfo: [NSLocalizedDescriptionKey: "Sign in failed."])
        }
        sessionToken = tok
        await refreshAuthAndSync()
    }

    public func signOut() async {
        let req = authedRequest(path: "api/auth/logout", method: "POST")
        _ = try? await session.data(for: req)
        sessionToken = nil
        user = nil
    }

    /// Required by Apple App Store Guideline 5.1.1(v): in-app account deletion.
    public func deleteAccount() async throws {
        let req = authedRequest(path: "api/auth/delete", method: "POST")
        let (_, resp) = try await session.data(for: req)
        if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
            throw NSError(domain: "Splatify", code: http.statusCode, userInfo: [NSLocalizedDescriptionKey: "Could not delete account."])
        }
        sessionToken = nil
        user = nil
        splats.removeAll { $0.isLocal != true }
        saveLocal()
    }

    public func removeSplats(ids: Set<String>) {
        for id in ids { gone.insert(id) }
        splats.removeAll { ids.contains($0.id) }
        saveLocal()
        Task { await pushRemoteList() }
    }

    public func hideSharedSplat(id: String) {
        blockedIDs.insert(id)
        if let d = try? JSONEncoder().encode(Array(blockedIDs)) {
            try? d.write(to: blockedURL)
        }
        splats.removeAll { $0.id == id }
        saveLocal()
    }

    public func loadSplat(id: String) async throws -> (GaussianCloud, ViewJSON) {
        let dir = cacheDir.appendingPathComponent(id, isDirectory: true)
        let plyFile = dir.appendingPathComponent("splat.ply")
        let viewFile = dir.appendingPathComponent("view.json")

        let plyData: Data
        let viewData: Data
        if FileManager.default.fileExists(atPath: plyFile.path),
           FileManager.default.fileExists(atPath: viewFile.path),
           let p = try? Data(contentsOf: plyFile),
           let v = try? Data(contentsOf: viewFile) {
            plyData = p
            viewData = v
        } else {
            async let pFetch = session.data(from: Self.baseURL.appendingPathComponent("api/jobs/\(id)/splat.ply"))
            async let vFetch = session.data(from: Self.baseURL.appendingPathComponent("api/jobs/\(id)/view.json"))
            let (pd, pr) = try await pFetch
            let (vd, vr) = try await vFetch
            guard (pr as? HTTPURLResponse)?.statusCode == 200,
                  (vr as? HTTPURLResponse)?.statusCode == 200 else {
                throw NSError(domain: "Splatify", code: 404, userInfo: [NSLocalizedDescriptionKey: "Splat files not found."])
            }
            try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
            try? pd.write(to: plyFile)
            try? vd.write(to: viewFile)
            plyData = pd
            viewData = vd
        }
        let cloud = try PlyIO.read(data: plyData)
        let view = try JSONDecoder().decode(ViewJSON.self, from: viewData)
        return (cloud, view)
    }

    public func runNativeScan(
        name: String,
        videoURL: URL,
        recordedPoses: [(timestamp: Double, R: [Double], t: [Double], f: Double)]? = nil,
        room: Bool = false
    ) async {
        let id = "local-\(UUID().uuidString.prefix(12))"
        let workDir = cacheDir.appendingPathComponent(id, isDirectory: true)
        let framesDir = workDir.appendingPathComponent("frames", isDirectory: true)
        activeProgress = (name, 0.02, "Preparing video")

        do {
            let frames = try await FrameExtractor.extract(
                videoURL: videoURL, targetCount: 72, maxDimension: 960, outputDir: framesDir
            ) { [weak self] p, msg in
                Task { @MainActor in self?.activeProgress = (name, p, msg) }
            }
            let solve = try await NativeSfM.solve(frames: frames, recordedPoses: recordedPoses, room: room) { [weak self] p, msg in
                Task { @MainActor in self?.activeProgress = (name, p, msg) }
            }
            let cloud = try await NativeTrainer.train(solve: solve, iterations: 240) { [weak self] p, msg in
                Task { @MainActor in self?.activeProgress = (name, p, msg) }
            }
            activeProgress = (name, 0.94, "Packing compressed splat")
            let plyData = PlyIO.writeCompressed(cloud: cloud)
            let viewData = try JSONEncoder().encode(solve.view)
            try FileManager.default.createDirectory(at: workDir, withIntermediateDirectories: true)
            try plyData.write(to: workDir.appendingPathComponent("splat.ply"))
            try viewData.write(to: workDir.appendingPathComponent("view.json"))
            if let firstFrame = frames.first?.imageURL {
                try? FileManager.default.copyItem(at: firstFrame, to: workDir.appendingPathComponent("thumb.jpg"))
            }
            try? FileManager.default.removeItem(at: framesDir)

            let entry = SplatEntry(id: id, name: name, createdAt: Date().timeIntervalSince1970 * 1000, status: "ready", isLocal: true)
            splats.insert(entry, at: 0)
            saveLocal()
            activeProgress = nil
        } catch {
            activeProgress = nil
            statusMessage = error.localizedDescription
        }
    }

    public func localThumbURL(id: String) -> URL? {
        let u = cacheDir.appendingPathComponent(id, isDirectory: true).appendingPathComponent("thumb.jpg")
        return FileManager.default.fileExists(atPath: u.path) ? u : nil
    }

    public func localPlyURL(id: String) -> URL? {
        let u = cacheDir.appendingPathComponent(id, isDirectory: true).appendingPathComponent("splat.ply")
        return FileManager.default.fileExists(atPath: u.path) ? u : nil
    }

    public func renameSplat(id: String, name: String) {
        let trimmed = String(name.trimmingCharacters(in: .whitespacesAndNewlines).prefix(60))
        guard !trimmed.isEmpty, let idx = splats.firstIndex(where: { $0.id == id }) else { return }
        splats[idx].name = trimmed
        saveLocal()
        Task { await pushRemoteList() }
    }
}

@MainActor
private final class WebAuthPresenter: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = WebAuthPresenter()
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .flatMap { $0.windows }
            .first(where: \.isKeyWindow) ?? ASPresentationAnchor()
    }
}
