import AuthenticationServices
import Security
import SwiftUI

/// One of your splats, as the list keeps it here and with your account (the site's splatlet.v1 entries).
struct Splat: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var name: String
    var createdAt: Double
    var status: String
    var saved: Bool?
    var renderQueue: Bool?
    var prefer: String?
    var v: Int? // counted up when it's saved again after being removed, as in js/account.js
}

/// A splat as the server tells it (functions/_lib/jobs.js PUBLIC).
struct Job: Codable, Identifiable, Hashable, Sendable {
    struct Score: Codable, Hashable, Sendable { var db: Double?; var frames: Int? }
    let id: String
    var name = "", createdAt: Double = 0, status = ""
    var kind: String?, frames: Int?, stage: String?, progress: Double?, eta: Double?, detail: String?, error: String?, size: Double?, format: String?, worker: String?, prefer: String?, method: String?
    var pick: String?, video: String?, token: String?, deleteKey: String?, score: Score?
    var updatedAt: Double?, hasLog: Bool?, keepFrames: Bool?, room: Bool?, renderQueue: Bool?
    var ext: String { format == "ply" ? "ply" : "sog" }
    var final: Bool { status == "ready" || status == "failed" }
    var splat: Splat { Splat(id: id, name: name, createdAt: createdAt, status: status, renderQueue: renderQueue, prefer: renderQueue == true ? "link" : nil) }
}

struct APIError: LocalizedError { let status: Int; let message: String; var errorDescription: String? { message } }
struct User: Codable, Sendable { var email: String?; var name: String? }
struct Order: Codable, Identifiable, Hashable, Sendable {
    let id: String
    var job = "", name = "", status = ""
    var mm: Int?, price: Int?, atCost: Bool?, reason: String?, tracking: String?, payment: String?, createdAt: Double?, next: [String]?
}

enum Page: Hashable { case splat(String), model(String), pose(String), figurine(String), figurines, order(String), orders }

@MainActor
final class Store: ObservableObject {
    /// Why this phone can't: too old an iOS, or (rarely) no graphics the engine can use.
    static var cant: String { if #available(iOS 26, *) { "This iPhone can't make splats itself. Another device can." } else { "This iPhone can't make splats itself: it needs iOS 26 or newer." } }
    static let site = URL(string: "https://splatify.net")!
    static let stages = ["Waiting to start", "Finding where each frame was taken", "Training the splat", "Packing it to view on a phone", "Ready to spin"]
    static func stage(_ s: String?) -> Int { ["upload": -1, "queued": 0, "download": 1, "cameras": 1, "training": 2, "packing": 3, "ready": 4][s ?? ""] ?? 0 }
    static func api(_ path: String) -> URL { URL(string: "https://splatify.net/api/\(path)")! }

    @Published var path: [Page] = []
    @Published var splats: [Splat] = [] { didSet { if splats != oldValue { keepList() } } }
    @Published var jobs: [String: Job] = [:]
    @Published var queue: [Job] = []
    @Published var user: User?
    @Published var providers: [String: Bool] = ["email": true, "google": true, "github": true]
    @Published var toast: String?
    @Published var notice: String?
    @Published var sheet: Sheet?
    /// This phone can make splats (it has WebGPU: iOS 26 and an iPhone 12 or newer); nil until it's known.
    @Published var here: Bool?
    @Published var minutes: [String: [String: Int]] = [:]
    /// The splat being made on this phone, and how far it is.
    @Published var running: Job?
    @Published var liveUp = false
    @Published var liveShown = false
    @Published var sending: Sending?
    @Published var uploading: [String: Double] = [:]
    @Published var orders: [Order] = []
    @Published private(set) var hidden: Set<String> = []
    /// Where to get a newer app, once this one is too old for the server (functions/api: APP_MIN).
    @Published var update: URL?

    enum Sheet: Identifiable, Equatable { case new, guide, account, film; var id: Self { self } }
    struct Sending: Equatable { var label = "Getting ready…", progress = 0.0, left = 0.0, film: [Data] = [], error: String?, id: String?, name = "", done = false }

    let work: URL, engine: SplatEngine
    private(set) var rooms: [String] = [], gone: [String] = []
    private var deleteKeys: [String: String] = [:], tried: Set<String> = [], claimNow: Set<String> = [], claiming = false, queueRun: [String] = [], queueMade = 0, queueTotal = 0
    private var pushing: Task<Void, Never>?, videoURL: URL?, remakeOf: String?, scan: [String: Any] = [:]
    private let defaults = UserDefaults.standard

    init() {
        let support = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("Splatify", isDirectory: true)
        work = support.appendingPathComponent("work", isDirectory: true)
        try? FileManager.default.createDirectory(at: work.appendingPathComponent("videos"), withIntermediateDirectories: true)
        try? FileManager.default.removeItem(at: work.appendingPathComponent("exports"))
        token = Self.savedToken()
        engine = SplatEngine(web: Self.web, local: work, server: Self.site) { Store.savedToken() }
        engine.onEvent = { [weak self] in self?.heard($0) }
        engine.onLog = { print("engine:", $0) }
        load()
        Task { await start() }
    }
    static var web: URL { Bundle.app.url(forResource: "Web", withExtension: nil)! }

    private func start() async {
        async let account: Void = refreshAccount()
        Task { await checkVersion() }
        await unfinishedSend()
        if let c = try? await engine.call("caps") as? [String: Any] {
            for k in ["stamp", "chisel"] { minutes[k] = c[k] as? [String: Int] }
            here = c["train"] as? Bool ?? false
        } else { here = false }
        await account
        await refresh()
        _ = try? await engine.call("prune")
        while !Task.isCancelled { try? await Task.sleep(for: .seconds(15)); if UIApplication.shared.applicationState == .active { await refresh() } }
    }

    private struct Wanted: Decodable { var min: String; var url: URL }
    private func checkVersion() async {
        guard let w: Wanted = try? await get("app"), let v = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String else { return }
        update = v.compare(w.min, options: .numeric) == .orderedAscending ? w.url : nil
    }

    func refresh() async {
        await sendDeletes()
        await pull() // a splat started on another device since: the account's list was only read when the app opened
        for s in splats where s.status != "ready" && s.status != "failed" && running?.id != s.id { _ = try? await job(s.id) }
        await refreshQueue()
        await runPending()
    }

    // ── The list, kept on this phone and with the account ──
    private struct Kept: Codable { var splats: [Splat]; var rooms: [String]?; var gone: [String]? }
    private var listFile: URL { work.deletingLastPathComponent().appendingPathComponent("list.json") }

    private func load() {
        if let d = try? Data(contentsOf: listFile), let k = try? JSONDecoder().decode(Kept.self, from: d) { rooms = k.rooms ?? []; gone = k.gone ?? []; splats = k.splats }
        deleteKeys = defaults.dictionary(forKey: "deleteKeys") as? [String: String] ?? [:]
        hidden = Set(defaults.stringArray(forKey: "hidden") ?? [])
        if let d = try? Data(contentsOf: jobsFile), let l = try? JSONDecoder().decode([Job].self, from: d) { jobs = Dictionary(l.map { ($0.id, $0) }) { a, _ in a } }
        if let d = defaults.data(forKey: "orders") { orders = (try? JSONDecoder().decode([Order].self, from: d)) ?? [] }
    }
    // Finished splats as the server last told them, so their pages open at once, and without a signal
    private var jobsFile: URL { work.deletingLastPathComponent().appendingPathComponent("jobs.json") }
    private func keepJobs() { try? JSONEncoder().encode(jobs.values.filter { $0.status == "ready" && entry($0.id) != nil }).write(to: jobsFile, options: .atomic) }
    private func keepList() {
        try? JSONEncoder().encode(Kept(splats: splats, rooms: rooms, gone: gone)).write(to: listFile, options: .atomic)
        guard user != nil else { return }
        pushing?.cancel()
        pushing = Task { try? await Task.sleep(for: .milliseconds(800)); if !Task.isCancelled { await push() } }
    }
    private func push() async { _ = try? await send("auth/data", "PUT", Kept(splats: splats, rooms: rooms, gone: gone)) }
    private func pull() async {
        guard user != nil, let r: Kept = try? await get("auth/data") else { return }
        gone = Array(Set(gone).union(r.gone ?? [])).suffix(1000); rooms = Array(Set(rooms).union(r.rooms ?? [])).suffix(200)
        var by: [String: Splat] = [:]; let off = goneAt, done = ["ready", "failed"]
        for s in r.splats + splats where (s.v ?? 0) > (off[s.id] ?? -1) { var n = s; n.v = s.v ?? by[s.id]?.v; if let old = by[s.id], done.contains(old.status), !done.contains(s.status) { n.status = old.status }; by[s.id] = n }
        let all = by.values.sorted { $0.createdAt > $1.createdAt }
        if splats != all { splats = all }
        let told = { (l: [Splat]) in Set(l.map { "\($0.id)|\($0.name)|\($0.status)|\($0.saved == true)|\($0.v ?? 0)" }) } // what the account keeps of each (cleanData, functions/_lib/auth.js)
        if !told(all).isSubset(of: told(r.splats)) || !Set(gone).isSubset(of: r.gone ?? []) || !Set(rooms).isSubset(of: r.rooms ?? []) { await push() }
        // splats made here before signing in: their keys let the account delete them from any device
        for (id, key) in deleteKeys where !(defaults.stringArray(forKey: "keepers") ?? []).contains(id) {
            if (try? await raw("jobs/\(id)/keeper", "PUT", headers: ["x-delete-key": key])) != nil { defaults.set((defaults.stringArray(forKey: "keepers") ?? []) + [id], forKey: "keepers") }
        }
    }

    /// Which copy of a splat each removal took off the list: an id, or id~v for one saved again after it (js/account.js)
    private var goneAt: [String: Int] { gone.reduce(into: [:]) { m, g in let p = g.split(separator: "~"); guard let id = p.first.map(String.init) else { return }; m[id] = max(m[id] ?? 0, p.count > 1 ? Int(p[1]) ?? 0 : 0) } }
    func key(_ id: String) -> String { deleteKeys[id] ?? "" }
    func entry(_ id: String) -> Splat? { splats.first { $0.id == id } }
    var shown: [Splat] { splats.filter { !hidden.contains($0.id) } }
    func isRoom(_ j: Job) -> Bool { j.room == true || rooms.contains(j.id) }
    var nextName: String { "Splat \(1 + (splats.compactMap { s in s.name.hasPrefix("Splat ") ? Int(s.name.dropFirst(6)) : nil }.max() ?? 0))" }

    func remember(_ j: Job, saved: Bool? = nil) {
        var s = j.splat; let i = splats.firstIndex { $0.id == j.id }
        if let i { s.saved = splats[i].saved; s.renderQueue = s.renderQueue ?? splats[i].renderQueue; s.prefer = s.prefer ?? splats[i].prefer; if s.createdAt == 0 { s.createdAt = splats[i].createdAt } }
        if let i { s.v = splats[i].v } else if saved == true, let was = goneAt[j.id] { s.v = was + 1 }
        if let saved { s.saved = saved }
        if let k = j.deleteKey { deleteKeys[j.id] = k; defaults.set(deleteKeys, forKey: "deleteKeys") }
        if let i { if splats[i] != s { splats[i] = s } } else { splats = ([s] + splats).sorted { $0.createdAt > $1.createdAt } }
    }
    func forget(_ id: String) {
        let mark = entry(id)?.v.map { "\(id)~\($0)" } ?? id
        gone = Array((gone.filter { $0 != mark } + [mark]).suffix(1000)); deleteKeys[id] = nil; defaults.set(deleteKeys, forKey: "deleteKeys"); splats.removeAll { $0.id == id }; jobs[id] = nil
    }
    func hide(_ id: String) { hidden.insert(id); defaults.set(Array(hidden), forKey: "hidden"); if entry(id)?.saved == true { forget(id) } }

    // ── The server ──
    @discardableResult
    func raw(_ path: String, _ method: String = "GET", body: Data? = nil, headers: [String: String] = [:]) async throws -> Data {
        var r = URLRequest(url: Self.api(path)); r.httpMethod = method; r.httpBody = body
        if method != "GET" { r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.setValue(Self.site.absoluteString, forHTTPHeaderField: "Origin") }
        if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        for (k, v) in headers { r.setValue(v, forHTTPHeaderField: k) }
        let (d, resp) = try await URLSession.shared.data(for: r), code = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(code) else { throw APIError(status: code, message: (try? JSONSerialization.jsonObject(with: d) as? [String: Any])?["error"] as? String ?? "Something went wrong (\(code)).") }
        return d
    }
    func get<T: Decodable>(_ path: String) async throws -> T { try JSONDecoder().decode(T.self, from: await raw(path)) }
    @discardableResult func send(_ path: String, _ method: String = "POST", _ body: some Encodable) async throws -> Data { try await raw(path, method, body: JSONEncoder().encode(body)) }

    /// Asks the server about a splat and keeps what it says. nil: it's gone.
    @discardableResult
    func job(_ id: String) async throws -> Job? {
        do {
            let j: Job = try await get("jobs/\(id)")
            if running?.id != id, jobs[id] != j { jobs[id] = j; if j.status == "ready" { keepJobs() } }
            if entry(id) != nil { remember(j) }
            return j
        } catch let e as APIError where e.status == 404 { if entry(id) != nil { forget(id) }; return nil }
    }

    func status(_ s: Splat) -> (text: String, color: Color) {
        let j = running?.id == s.id ? running! : jobs[s.id], st = j?.status ?? s.status
        switch st {
        case "uploading": return ("Not sent yet", Ink.paper3)
        case "queued": return (waits(s.id) ? (s.renderQueue == true ? "In your render queue" : "Waiting for your other device") : "Starting on this phone", Ink.lamp)
        case "processing": return ("\(Self.stages[max(0, Self.stage(j?.stage))]) · \(Int((j?.progress ?? 0) * 100))%", Ink.lamp)
        case "ready": return ("Ready", Ink.lime)
        case "failed": return ("Didn't work", Ink.signal)
        default: return (st, Ink.paper3)
        }
    }
    /// Sent to wait for another device, and not one this phone was asked to make.
    func waits(_ id: String) -> Bool { (jobs[id]?.prefer ?? entry(id)?.prefer) == "link" && (jobs[id]?.status ?? entry(id)?.status) == "queued" && !claimNow.contains(id) && !(defaults.stringArray(forKey: "makeHere") ?? []).contains(id) }

    // ── Sending a video ──
    var version: String { get { defaults.string(forKey: "version") ?? "chisel" } set { objectWillChange.send(); defaults.set(newValue, forKey: "version") } }
    var place: String { get { let w = defaults.string(forKey: "where") ?? "here"; return w == "queue" && user == nil ? "here" : w == "here" && here == false ? "link" : w } set { objectWillChange.send(); defaults.set(newValue, forKey: "where") } }
    var isolate: Bool { get { defaults.bool(forKey: "isolate") } set { objectWillChange.send(); defaults.set(newValue, forKey: "isolate") } }
    var filmsRoom: Bool { get { defaults.bool(forKey: "filmsRoom") } set { objectWillChange.send(); defaults.set(newValue, forKey: "filmsRoom") } }
    var keepVideos: Bool { get { defaults.object(forKey: "keepVideos") as? Bool ?? true } set { objectWillChange.send(); defaults.set(newValue, forKey: "keepVideos"); if newValue { Task { _ = try? await engine.call("uploads") } } } }

    /// video: a file of ours to take over (moved, not copied).
    func start(video: URL, name: String, version v: String? = nil, remake: String? = nil, room: Bool) {
        guard sending == nil || sending?.error != nil else { return }
        let ext = video.pathExtension.lowercased() == "mov" ? "mov" : "mp4", at = work.appendingPathComponent("sending.\(ext)")
        sending = Sending(name: name); videoURL = at; scan = [:]
        do { try? FileManager.default.removeItem(at: at); try FileManager.default.moveItem(at: video, to: at) } catch { sending?.error = "This video can't be opened here. Try recording a new one."; return }
        scan = ["video": "/local/\(at.lastPathComponent)", "type": ext == "mov" ? "video/quicktime" : "video/mp4", "name": name, "version": v ?? version, "where": place, "isolate": !room && isolate, "room": room]
        if let remake { scan["remake"] = remake }
        send(name)
    }
    private func send(_ name: String) {
        sending = Sending(name: name); remakeOf = scan["remake"] as? String; awake(); defaults.set(name, forKey: "sendingName")
        let args = scan
        Task { do { try await engine.call("scan", args) } catch { sending?.error = error.localizedDescription; awake() } }
    }
    /// The video stays here until the next one: a dropped connection mustn't cost a walk just filmed.
    var canSendAgain: Bool { sending?.error != nil && !scan.isEmpty && videoURL.map { FileManager.default.fileExists(atPath: $0.path) } == true }
    func sendAgain() { if canSendAgain, let name = sending?.name { send(name) } }
    func cancelSend() { Task { _ = try? await engine.call("cancelSend") }; sending = nil; defaults.removeObject(forKey: "sendingName"); defaults.removeObject(forKey: "sendingID"); awake() }

    /// A send the app didn't live to finish: said once, its half-sent splat deleted.
    private func unfinishedSend() async {
        guard let name = defaults.string(forKey: "sendingName") else { return }
        let id = defaults.string(forKey: "sendingID")
        defaults.removeObject(forKey: "sendingName"); defaults.removeObject(forKey: "sendingID")
        if let id, let j = try? await job(id), j.status == "uploading" { _ = try? await raw("jobs/\(id)", "DELETE", headers: ["x-delete-key": deleteKeys[id] ?? ""]) ; forget(id) }
        notice = "“\(name)” didn’t finish sending: splatify was closed while it was \(id == nil ? "reading the video" : "uploading"). Try again with splatify open the whole time; if it happens again, film at 1080p or trim the video shorter."
    }

    private func video(of id: String) -> URL { work.appendingPathComponent("videos/\(id)") }
    func hasVideo(_ id: String) -> Bool { FileManager.default.fileExists(atPath: video(of: id).path) }
    /// The video a failed splat was made from, out of its keeping place and ready to send again.
    func takeVideo(_ id: String) -> URL? {
        let ext = defaults.string(forKey: "videoType.\(id)") ?? "mov", to = FileManager.default.temporaryDirectory.appendingPathComponent("again.\(ext)")
        try? FileManager.default.removeItem(at: to)
        return (try? FileManager.default.copyItem(at: video(of: id), to: to)) == nil ? nil : to
    }
    /// A video the account keeps, back on this phone for a remake.
    func fetchVideo(_ vid: String, _ progress: @escaping (Double) -> Void) async throws -> URL {
        var r = URLRequest(url: Self.api("videos/\(vid)")); if let token { r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let w = Watch(); let seen = Task { while !Task.isCancelled { progress(w.part); try? await Task.sleep(for: .milliseconds(300)) } }; defer { seen.cancel() }
        let (tmp, resp) = try await URLSession.shared.download(for: r, delegate: w)
        guard (resp as? HTTPURLResponse)?.statusCode == 200 else { throw APIError(status: 0, message: "That video is no longer kept.") }
        let to = FileManager.default.temporaryDirectory.appendingPathComponent("remake.\(resp.mimeType == "video/quicktime" ? "mov" : "mp4")")
        try? FileManager.default.removeItem(at: to); try FileManager.default.moveItem(at: tmp, to: to); return to
    }
    private func keep(_ id: String) {
        guard let videoURL else { return }
        defaults.set(videoURL.pathExtension, forKey: "videoType.\(id)")
        try? FileManager.default.moveItem(at: videoURL, to: video(of: id))
        let fm = FileManager.default, old = ((try? fm.contentsOfDirectory(at: work.appendingPathComponent("videos"), includingPropertiesForKeys: [.creationDateKey])) ?? [])
            .sorted { ((try? $0.resourceValues(forKeys: [.creationDateKey]))?.creationDate ?? .distantPast) > ((try? $1.resourceValues(forKeys: [.creationDateKey]))?.creationDate ?? .distantPast) }
        for f in old.dropFirst(3) where uploading[f.lastPathComponent] == nil { try? fm.removeItem(at: f) } // a copy still going to the account stays
    }

    // ── Making splats here ──
    func awake() { UIApplication.shared.isIdleTimerDisabled = running != nil || busyMaking > 0 || (sending != nil && sending?.error == nil) }
    var busyMaking = 0 { didSet { awake() } }

    private func heard(_ e: SplatEngine.Event) {
        switch e {
        case .sending(let label, let p, let left): sending?.label = label; sending?.progress = p; sending?.left = left
        case .film(let d): sending?.film.insert(d, at: 0); if (sending?.film.count ?? 0) > 8 { sending?.film.removeLast() }
        case .created(let o):
            guard let j = decode(o) else { return }
            deleteKeys[j.id] = j.deleteKey; defaults.set(deleteKeys, forKey: "deleteKeys"); defaults.set(j.id, forKey: "sendingID"); sending?.id = j.id
        case .sent(let o, let local, _, let whereTo):
            guard var j = decode(o) else { return }
            if whereTo == "queue" { j.renderQueue = true }
            jobs[j.id] = j; remember(j); keep(j.id)
            defaults.removeObject(forKey: "sendingName"); defaults.removeObject(forKey: "sendingID")
            if user != nil, keepVideos, remakeOf == nil { let id = j.id, name = j.name, type = defaults.string(forKey: "videoType.\(id)") == "mp4" ? "video/mp4" : "video/quicktime"; uploading[id] = 0; Task { _ = try? await engine.call("keep", ["job": id, "name": name, "type": type]) } }
            remakeOf = nil; sending = nil; sheet = nil
            if whereTo == "queue" { path = []; say("\(j.name) is in your render queue. Start it on a computer signed in to your account."); Task { await refreshQueue() } }
            else { path = [.splat(j.id)]; if local { j.status = "processing"; running = j } }
            awake()
        case .sendFailed(let m, let cancelled):
            if let id = sending?.id { forget(id) }
            defaults.removeObject(forKey: "sendingName"); defaults.removeObject(forKey: "sendingID"); remakeOf = nil
            if cancelled { sending = nil } else { sending?.error = m }
            awake()
        case .state(let id, let stage, let p, let eta, let detail, let live):
            if running?.id != id { running = jobs[id] ?? Job(id: id) }
            running?.status = "processing"; running?.stage = stage; running?.progress = p; running?.eta = eta; running?.detail = detail; liveUp = live
        case .done(let id, let name): ended(id); say("\(name) is ready"); try? FileManager.default.removeItem(at: video(of: id), unless: uploading[id] != nil)
        case .stopped(let id, let name, let error, let cancelled, let movedAway):
            tried.insert(id); ended(id)
            if !cancelled { say(error.isEmpty ? "\(name) stopped. It'll try again next time." : "\(name) didn't work") } else if movedAway { say("\(name) is being made on another device now") }
        case .upload(let id, let name, let part): uploading[id] = part; if part == nil { say("\(name): its video is saved to your account, for remakes"); Task { _ = try? await job(id) } }
        case .restarted:
            if let r = running { running = nil; say("\(r.name) stopped for a moment. Carrying on."); Task { await runPending() } }
            else if sending != nil { sending?.error = "This phone ran out of memory reading the video. Film at 1080p or trim it shorter, then try again." }
        default: break
        }
    }
    private func ended(_ id: String) {
        running = nil; liveUp = false; jobs[id] = nil; awake()
        Task {
            let j = try? await job(id)
            if !queueRun.isEmpty { if j?.status == "ready" { queueMade += 1 }; await nextInQueue() } else { await refreshQueue(); try? await Task.sleep(for: .seconds(1.5)); await runPending() }
        }
    }
    private func decode(_ o: [String: Any]) -> Job? { (try? JSONSerialization.data(withJSONObject: o)).flatMap { try? JSONDecoder().decode(Job.self, from: $0) } }

    /// The oldest of this phone's splats still waiting, including one a closed app left half done.
    private func runPending() async {
        guard here == true, running == nil, !claiming, sending == nil, queueRun.isEmpty else { return }
        claiming = true; defer { claiming = false }
        for s in splats.reversed() where s.status != "ready" && s.status != "failed" && !tried.contains(s.id) && s.saved != true {
            guard let j = try? await job(s.id), j.prefer != "mac", !waits(j.id), j.kind != "photos", j.status == "queued" || (j.status == "processing" && j.worker == "phone") else { continue }
            var t = try? await engine.call("token", ["id": s.id]) as? String
            if t == nil, j.status == "processing" { continue } // another of your devices is making it
            if t == nil, j.renderQueue == true { t = queue.first { $0.id == s.id }?.token }
            if await claim(j.id, t, quiet: true) { return }
        }
    }
    @discardableResult
    private func claim(_ id: String, _ token: String?, quiet: Bool = false) async -> Bool {
        do {
            let o = try await engine.call("claim", token.map { ["id": id, "token": $0] } ?? ["id": id]) as? [String: Any]
            guard let j = o.flatMap(decode) else { return false }
            remember(j); running = j; awake(); return true
        } catch { if !quiet { say(error.localizedDescription) } else { tried.insert(id) }; return false }
    }
    func makeHere(_ j: Job) {
        defaults.set((defaults.stringArray(forKey: "makeHere") ?? []).suffix(200) + [j.id], forKey: "makeHere"); claimNow.insert(j.id); tried.remove(j.id)
        say("Making \(j.name) on this phone"); Task { await runPending() }
    }
    func resume(_ j: Job) {
        guard running == nil, sending == nil else { return say("This device is busy with another splat.") }
        Task { await claim(j.id, queue.first { $0.id == j.id }?.token) }
    }
    /// The link that lets another device make this splat. nil: it can't move right now.
    func makeLink(_ j: Job) async -> URL? {
        guard let t = try? await engine.call("token", ["id": j.id]) as? String ?? queue.first(where: { $0.id == j.id })?.token else { say("This one can't move right now. Try again in a moment."); return nil }
        return URL(string: "\(Self.site)/#/make/\(j.id)/\(t)")
    }
    /// A handoff link opened here: this phone takes the splat over.
    func takeOver(_ id: String, _ token: String) async {
        path = [.splat(id)]
        guard here != false else { return say(Store.cant) }
        guard let j = try? await job(id), !j.final else { return say("That splat is already finished, or gone.") }
        remember(j, saved: false); claimNow.insert(id)
        if running == nil { await claim(id, token) } else { say("This device is busy with another splat.") }
    }

    // ── The render queue ──
    var queueLine: String {
        let waiting = queue.filter { $0.status == "queued" }.count
        return !queueRun.isEmpty ? "Making \(min(queueTotal - queueRun.count + 1, queueTotal)) of \(queueTotal). Keep splatify open."
            : queue.isEmpty ? "Nothing queued. When you send a video, choose Render queue under How it’s made, then make them all later on a computer signed in here."
            : here != true ? "Open splatify in Chrome or Edge on a computer to make these." : waiting > 0 ? "\(waiting) waiting. Each is made after the one before it." : "Nothing waiting."
    }
    var makingQueue: Bool { !queueRun.isEmpty }
    func refreshQueue() async {
        struct R: Codable { var jobs: [Job] }
        guard user != nil else { queue = []; return }
        guard let r: R = try? await get("queue") else { return }
        queue = r.jobs
        for j in queue where entry(j.id) == nil { remember(j) }
    }
    func runQueue(_ ids: [String]) {
        guard queueRun.isEmpty, here == true, !ids.isEmpty else { return }
        guard running == nil else { return say("This device is making another splat. The queue starts once it is done.") }
        queueRun = ids; queueTotal = ids.count; queueMade = 0
        Task { await startQueueItem() }
    }
    private func startQueueItem() async {
        while let id = queueRun.first {
            claimNow.insert(id)
            if await claim(id, queue.first { $0.id == id }?.token) { return }
            queueRun.removeFirst()
        }
        say("Render queue done: \(queueMade) of \(queueTotal) made. They're in your splats."); await refreshQueue()
    }
    private func nextInQueue() async { if !queueRun.isEmpty { queueRun.removeFirst() }; await refreshQueue(); await startQueueItem() }

    // ── Deleting ──
    /// Deleted with no signal: off the list at once, and off the server when it can be reached again. [id: its delete key]
    private func sendDeletes() async {
        for (id, key) in defaults.dictionary(forKey: "deletes") as? [String: String] ?? [:] {
            do { try await raw("jobs/\(id)", "DELETE", headers: key.isEmpty ? [:] : ["x-delete-key": key]) } catch let e as APIError where e.status < 500 && e.status != 429 {} catch { return }
            var left = defaults.dictionary(forKey: "deletes") as? [String: String] ?? [:]; left[id] = nil; defaults.set(left, forKey: "deletes")
        }
    }
    func delete(_ list: [Splat]) async {
        var failed = 0, later = false
        for s in list {
            if running?.id == s.id { _ = try? await engine.call("stop", ["id": s.id]) }
            if s.saved != true {
                do { try await raw("jobs/\(s.id)", "DELETE", headers: deleteKeys[s.id].map { ["x-delete-key": $0] } ?? [:]) }
                catch let e as APIError where e.status == 404 {}
                catch let e as APIError where e.status == 403 && list.count == 1 { if let i = splats.firstIndex(where: { $0.id == s.id }) { splats[i].saved = true }; return say("Only the device or account that made this can delete it. You can still take it off your list.") }
                catch is URLError { var d = defaults.dictionary(forKey: "deletes") as? [String: String] ?? [:]; d[s.id] = deleteKeys[s.id] ?? ""; defaults.set(d, forKey: "deletes"); later = true }
                catch { failed += 1; if list.count == 1 { return say(error.localizedDescription) }; continue }
            }
            try? FileManager.default.removeItem(at: video(of: s.id)); forget(s.id)
        }
        if later { say("Deleted. It goes from the server when you’re back online.") }
        else { say(list.count == 1 ? "Deleted" : failed > 0 ? "Deleted \(list.count - failed); \(failed) couldn't be deleted" : "Deleted \(list.count)") }
        if list.count == 1 { path = [] }
    }

    private var toastTask: Task<Void, Never>?
    func say(_ t: String) {
        toast = t; UIAccessibility.post(notification: .announcement, argument: t); toastTask?.cancel()
        toastTask = Task { try? await Task.sleep(for: .seconds(2.6)); if !Task.isCancelled { toast = nil } }
    }

    /// splatify.net/s/ID, /#/s/ID, /#/make/ID/TOKEN and splatify://s/ID
    func open(_ url: URL) {
        let s = url.absoluteString
        if let m = s.firstMatch(of: /make\/([\w-]{22})\/([\w-]+)/) { let id = String(m.1), t = String(m.2); Task { await takeOver(id, t) } }
        else if let m = s.firstMatch(of: /order\/([\w-]+)/) { path = [.figurines, .order(String(m.1))] }
        else if let m = s.firstMatch(of: /\/s\/([\w-]{22})(?:\/(model|pose|figurine))?/) {
            let id = String(m.1); path = [.splat(id)]
            switch m.2 { case "model": path.append(.model(id)); case "pose": path += [.model(id), .pose(id)]; case "figurine": path.append(.figurine(id)); default: break }
        } else if s.contains("figurine") { path = [.figurines] }
    }

    func keepOrder(_ o: Order) { orders = Array(([o] + orders.filter { $0.id != o.id }).prefix(50)); defaults.set(try? JSONEncoder().encode(orders), forKey: "orders") }

    // ── The account ──
    private(set) var token: String? { didSet { Self.keep(token) } }
    private struct Me: Codable { var user: User?; var providers: [String: Bool]? }

    private func refreshAccount() async {
        guard let me: Me = try? await get("auth/me") else { return } // offline says nothing about being signed in
        user = me.user; if let p = me.providers { providers = p }
        if user == nil, token != nil { token = nil; say("You were signed out. Sign in again to keep your splats in sync.") }
        await pull()
    }
    private func signedIn(_ t: String?) async {
        guard let t, !t.isEmpty else { return say("Signing in didn't work. Try again.") }
        token = t; await refreshAccount(); sheet = sheet == .account ? nil : sheet
        say("Signed in\(user?.email.map { " as \($0)" } ?? ""). Your splats are saved to your account."); await refreshQueue()
    }
    private static func words(_ e: Error) -> Error {
        let w = ["invalid_email": "That doesn't look like an email address.", "rate_limited": "Too many tries. Wait a while and try again.", "wrong_code": "That code isn't right.", "code_expired": "That code has run out. Ask for a new one.", "email_failed": "The email couldn't be sent. Try again in a minute."]
        return EngineError(message: (e as? APIError).flatMap { w[$0.message] } ?? "That didn't work. Try again.")
    }
    func emailCode(_ email: String) async throws { do { try await send("auth/email/start", "POST", ["email": email]) } catch { throw Self.words(error) } }
    private struct Signed: Codable { var token: String? }
    func verify(_ email: String, _ code: String) async throws {
        do { let d = try await send("auth/email/verify", "POST", ["email": email, "code": code]); await signedIn(try JSONDecoder().decode(Signed.self, from: d).token) } catch { throw Self.words(error) }
    }
    func apple(_ c: ASAuthorizationAppleIDCredential) async throws {
        var b = ["identityToken": c.identityToken.flatMap { String(data: $0, encoding: .utf8) } ?? ""]
        if let n = c.fullName, let g = n.givenName { b["name"] = [g, n.familyName ?? ""].joined(separator: " ").trimmingCharacters(in: .whitespaces) }
        do { let d = try await send("auth/apple", "POST", b); await signedIn(try JSONDecoder().decode(Signed.self, from: d).token) } catch { throw Self.words(error) }
    }
    func web(_ provider: String) async throws {
        let back: URL = try await withCheckedThrowingContinuation { c in
            let s = ASWebAuthenticationSession(url: Self.api("auth/\(provider)?native=1"), callbackURLScheme: "splatify") { u, e in if let u { c.resume(returning: u) } else { c.resume(throwing: e ?? URLError(.cancelled)) } }
            s.presentationContextProvider = Anchor.shared; s.start()
        }
        await signedIn(URLComponents(url: back, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "token" }?.value)
    }
    func signOut() async { _ = try? await raw("auth/logout", "POST", body: Data("{}".utf8)); token = nil; user = nil; queue = []; sheet = nil; say("Signed out. Your splats stay on this device too.") }
    func deleteAccount() async {
        do { try await raw("auth/delete", "POST", body: Data("{}".utf8)); token = nil; user = nil; queue = []; sheet = nil; say("Account deleted") } catch { say("That didn't work. Try again.") }
    }

    private static let item: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrService as String: "net.splatify.app", kSecAttrAccount as String: "session_token"]
    static func savedToken() -> String? {
        var out: AnyObject?
        guard SecItemCopyMatching(item.merging([kSecReturnData as String: true]) { $1 } as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return nil }
        return String(data: d, encoding: .utf8)
    }
    private static func keep(_ t: String?) {
        SecItemDelete(item as CFDictionary)
        if let t { SecItemAdd(item.merging([kSecValueData as String: Data(t.utf8), kSecAttrAccessible as String: kSecAttrAccessibleAfterFirstUnlock]) { $1 } as CFDictionary, nil) }
    }
}

/// How far a download is.
private final class Watch: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    private var task: URLSessionTask?
    var part: Double { task?.progress.fractionCompleted ?? 0 }
    func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) { self.task = task }
}

extension FileManager { func removeItem(at u: URL, unless: Bool) throws { if !unless { try removeItem(at: u) } } }

@MainActor
private final class Anchor: NSObject, ASWebAuthenticationPresentationContextProviding {
    static let shared = Anchor()
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first ?? ASPresentationAnchor()
    }
}
