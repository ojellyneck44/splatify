import Foundation
import WebKit

/// The website's scan and model engine (js/phone.js, js/mesh-worker.js), bundled in the app by ios/bundle-web.mjs and run in a web view:
/// a splat made here is made by the same code, settings and fixes as on splatify.net. Swift does the screens; this does the work.
/// WebGPU in a web view needs iOS 26. The Simulator has no GPU for it: ios/enginetest runs this same file on the Mac instead.
@MainActor
public final class SplatEngine: NSObject {
    public enum Event {
        case sending(label: String, progress: Double, left: Double)
        case film(Data)
        case created([String: Any])
        case sent(job: [String: Any], local: Bool, token: String?, whereTo: String)
        case sendFailed(message: String, cancelled: Bool)
        case state(id: String, stage: String, progress: Double, eta: Double, detail: String, live: Bool)
        case done(id: String, name: String)
        case stopped(id: String, name: String, error: String, cancelled: Bool, movedAway: Bool)
        /// The account's copy of a video on its way up: nil when it's done.
        case upload(job: String, name: String, part: Double?)
        /// On a screen's stage: the 3D view is up (or can't be shown), a model is being made, a part of a figure was tapped.
        case shown(Bool)
        case making(Double)
        case picked(String)
        case toast(String)
        /// iOS closed the engine for memory; it has been started again and is ready to carry on.
        case restarted
    }

    public let webView: WKWebView
    public var onEvent: (Event) -> Void = { _ in }
    public var onLog: (String) -> Void = { _ in }
    private let files: EngineFiles
    private let page: String
    private var ready = false
    private var died = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    /// - Parameters:
    ///   - web: the bundled copy of the site's engine
    ///   - local: the folder videos are read from and models written to, as /local/<name>
    ///   - token: the signed-in session, sent with every request to the server
    ///   - setup: script run before the engine (tests)
    ///   - page: "engine" makes splats; "stage" shows one, or its model, on a screen (ios/Engine)
    public init(page: String = "engine", web: URL, local: URL, server: URL, setup: String = "", token: @escaping @MainActor () -> String?) {
        self.page = page
        files = EngineFiles(web: web, local: local, server: server, token: token)
        let cfg = WKWebViewConfiguration()
        cfg.setURLSchemeHandler(files, forURLScheme: "splatify-app")
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.applicationNameForUserAgent = "Version/26.0 Safari/604.1"
        #if os(iOS)
        cfg.allowsInlineMediaPlayback = true
        #endif
        if !setup.isEmpty { cfg.userContentController.addUserScript(WKUserScript(source: setup, injectionTime: .atDocumentStart, forMainFrameOnly: true)) }
        webView = WKWebView(frame: CGRect(x: 0, y: 0, width: 390, height: 520), configuration: cfg)
        super.init()
        cfg.userContentController.add(Mouth(self), name: "engine")
        webView.navigationDelegate = self
        #if os(iOS)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.isScrollEnabled = false
        webView.scrollView.contentInsetAdjustmentBehavior = .never
        #endif
        load()
    }

    private func load() { webView.load(URLRequest(url: URL(string: "splatify-app://app/\(page).html")!)) }

    private func whenReady() async {
        if ready { return }
        await withCheckedContinuation { waiters.append($0) }
    }

    @discardableResult
    public func call(_ name: String, _ args: [String: Any] = [:]) async throws -> Any? {
        await whenReady()
        do {
            // Errors come back as a value: WebKit's own error for a rejected promise buries the message.
            let out = try await webView.callAsyncJavaScript(
                "try { return { ok: (await window.engine[name](args)) ?? null } } catch (e) { return { error: e.message || String(e) } }",
                arguments: ["name": name, "args": args], in: nil, contentWorld: .page) as? [String: Any]
            if let error = out?["error"] as? String { throw EngineError(message: error) }
            return out?["ok"]
        } catch let e as EngineError { throw e } catch {
            throw EngineError(message: died ? "Your iPhone ran out of memory. Close your other apps, then try again." : error.localizedDescription)
        }
    }

    fileprivate func heard(_ m: [String: Any]) {
        func s(_ k: String) -> String { m[k] as? String ?? "" }
        func d(_ k: String) -> Double { (m[k] as? NSNumber)?.doubleValue ?? 0 }
        func b(_ k: String) -> Bool { (m[k] as? NSNumber)?.boolValue ?? false }
        switch s("type") {
        case "ready":
            ready = true
            let w = waiters; waiters = []; w.forEach { $0.resume() }
            if died { died = false; onEvent(.restarted) }
        case "log": onLog("\(s("level")): \(s("text"))")
        case "sending": onEvent(.sending(label: s("label"), progress: d("progress"), left: d("left")))
        case "film": if let data = Data(base64Encoded: String(s("jpeg").split(separator: ",").last ?? "")) { onEvent(.film(data)) }
        case "created": onEvent(.created(m["job"] as? [String: Any] ?? [:]))
        case "sent": onEvent(.sent(job: m["job"] as? [String: Any] ?? [:], local: b("local"), token: m["token"] as? String, whereTo: s("where")))
        case "sendfailed": onEvent(.sendFailed(message: s("message"), cancelled: b("cancelled")))
        case "state": onEvent(.state(id: s("id"), stage: s("stage"), progress: d("progress"), eta: d("eta"), detail: s("detail"), live: b("live")))
        case "done": onEvent(.done(id: s("id"), name: s("name")))
        case "stopped": onEvent(.stopped(id: s("id"), name: s("name"), error: s("error"), cancelled: b("cancelled"), movedAway: b("movedAway")))
        case "upload": if m["error"] == nil { onEvent(.upload(job: s("job"), name: s("name"), part: b("done") ? nil : d("size") > 0 ? d("sent") / d("size") : 0)) }
        case "shown": onEvent(.shown(true))
        case "unshown": onEvent(.shown(false))
        case "making": onEvent(.making(d("progress")))
        case "picked": onEvent(.picked(s("bone")))
        case "toast": onEvent(.toast(s("text")))
        default: break
        }
    }
}

public struct EngineError: LocalizedError {
    public let message: String
    public var errorDescription: String? { message }
}

extension SplatEngine: WKNavigationDelegate {
    /// iOS closes a web view that runs out of memory. The run's last checkpoint is kept, so it can carry on.
    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        onLog("the engine was closed by the system")
        ready = false; died = true
        load()
    }
    /// The engine page is the only page: nothing it loads may take the view elsewhere.
    public func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
        action.request.url?.scheme == "splatify-app" ? .allow : .cancel
    }
}

/// Holds the engine weakly: the web view keeps its message handlers for good.
private final class Mouth: NSObject, WKScriptMessageHandler {
    weak var engine: SplatEngine?
    init(_ e: SplatEngine) { engine = e }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        if let body = m.body as? [String: Any] { engine?.heard(body) }
    }
}

/// Answers the engine's addresses: its own files from the app, /api from the server with the session added, /local from the app's folder.
@MainActor
private final class EngineFiles: NSObject, WKURLSchemeHandler {
    private let web: URL, local: URL, server: URL, token: @MainActor () -> String?
    private var open: [ObjectIdentifier: Task<Void, Never>] = [:]
    private let session: URLSession = {
        let c = URLSessionConfiguration.default
        c.timeoutIntervalForRequest = 90 // a big upload on a weak signal: this long with nothing moving
        c.httpMaximumConnectionsPerHost = 8
        return URLSession(configuration: c)
    }()

    init(web: URL, local: URL, server: URL, token: @escaping @MainActor () -> String?) {
        self.web = web.standardizedFileURL; self.local = local.standardizedFileURL; self.server = server; self.token = token
    }

    func webView(_ webView: WKWebView, start task: any WKURLSchemeTask) {
        let key = ObjectIdentifier(task)
        open[key] = Task { [weak self] in
            guard let self else { return }
            do { try await self.answer(task, key) } catch { if self.open[key] != nil { task.didFailWithError(error) } }
            self.open[key] = nil
        }
    }

    func webView(_ webView: WKWebView, stop task: any WKURLSchemeTask) {
        open.removeValue(forKey: ObjectIdentifier(task))?.cancel()
    }

    private func answer(_ task: any WKURLSchemeTask, _ key: ObjectIdentifier) async throws {
        let req = task.request
        guard let url = req.url else { throw URLError(.badURL) }
        let path = url.path
        if path.hasPrefix("/api/") || path.hasPrefix("/models/hero/") { return try await relay(task, key, req, url) }
        let isLocal = path.hasPrefix("/local/")
        let root = isLocal ? local : web
        let file = root.appendingPathComponent(isLocal ? String(path.dropFirst(7)) : path).standardizedFileURL
        guard file.path.hasPrefix(root.path + "/") else { throw URLError(.noPermissionsToReadFile) }
        if isLocal, req.httpMethod == "PUT" {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try (Self.body(req) ?? Data()).write(to: file, options: .atomic)
            return send(task, key, url, 200, ["Content-Length": "0"], Data())
        }
        guard let h = try? FileHandle(forReadingFrom: file), let size = try? h.seekToEnd() else {
            return send(task, key, url, 404, ["Content-Length": "0"], Data())
        }
        defer { try? h.close() }
        try h.seek(toOffset: 0)
        guard open[key] != nil else { return }
        task.didReceive(reply(url, 200, ["Content-Type": Self.type(file.pathExtension), "Content-Length": "\(size)"]))
        while let part = try h.read(upToCount: 4 << 20), !part.isEmpty { // in pieces: a video can be hundreds of MB
            guard open[key] != nil else { return }
            task.didReceive(part)
            await Task.yield()
        }
        if open[key] != nil { task.didFinish() }
    }

    /// What the page sent: whole, or (XMLHttpRequest) as a stream.
    private static func body(_ req: URLRequest) -> Data? {
        if let b = req.httpBody { return b }
        guard let s = req.httpBodyStream else { return nil }
        s.open(); defer { s.close() }
        var d = Data(), part = [UInt8](repeating: 0, count: 1 << 16)
        while case let n = s.read(&part, maxLength: part.count), n > 0 { d.append(contentsOf: part[..<n]) }
        return d
    }

    private func relay(_ task: any WKURLSchemeTask, _ key: ObjectIdentifier, _ req: URLRequest, _ url: URL) async throws {
        var parts = URLComponents(url: url, resolvingAgainstBaseURL: false)!
        parts.scheme = server.scheme; parts.host = server.host; parts.port = server.port
        var out = URLRequest(url: parts.url!)
        out.httpMethod = req.httpMethod
        for (k, v) in req.allHTTPHeaderFields ?? [:] where !["origin", "referer", "user-agent", "host"].contains(k.lowercased()) { out.setValue(v, forHTTPHeaderField: k) }
        if let t = token(), !t.isEmpty { out.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization") }
        let (data, resp): (Data, URLResponse)
        if let body = Self.body(req) { (data, resp) = try await session.upload(for: out, from: body) } else { (data, resp) = try await session.data(for: out) }
        let http = resp as? HTTPURLResponse
        send(task, key, url, http?.statusCode ?? 502, ["Content-Type": http?.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream", "Content-Length": "\(data.count)", "Cache-Control": "no-store"], data)
    }

    private func send(_ task: any WKURLSchemeTask, _ key: ObjectIdentifier, _ url: URL, _ status: Int, _ headers: [String: String], _ data: Data) {
        guard open[key] != nil else { return }
        task.didReceive(reply(url, status, headers)); task.didReceive(data); task.didFinish()
    }

    private func reply(_ url: URL, _ status: Int, _ headers: [String: String]) -> HTTPURLResponse {
        HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers)!
    }

    private static func type(_ ext: String) -> String {
        ["html": "text/html; charset=utf-8", "js": "text/javascript", "mjs": "text/javascript", "css": "text/css", "json": "application/json", "wasm": "application/wasm",
         "svg": "image/svg+xml", "jpg": "image/jpeg", "png": "image/png", "woff2": "font/woff2", "mov": "video/quicktime", "mp4": "video/mp4", "m4v": "video/mp4"][ext.lowercased()] ?? "application/octet-stream"
    }
}
