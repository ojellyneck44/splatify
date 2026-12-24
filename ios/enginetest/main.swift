// The app's own engine (Engine/SplatEngine.swift and the bundled site code) on this Mac, taking the iPhone's settings, since the Simulator has no
// GPU for web content: ios/enginetest/run.sh VIDEO "Name" [stamp|chisel]. Prints the job, every step, and how it ended.
import AppKit
import WebKit

setvbuf(stdout, nil, _IOLBF, 0)
let a = CommandLine.arguments, video = URL(fileURLWithPath: a[1]), name = a[2], version = a.count > 3 ? a[3] : "chisel"
let server = URL(string: ProcessInfo.processInfo.environment["SERVER"] ?? "http://localhost:8797")!
let local = FileManager.default.temporaryDirectory.appendingPathComponent("enginetest-\(getpid())")
try! FileManager.default.createDirectory(at: local, withIntermediateDirectories: true)
let copy = local.appendingPathComponent("video.\(video.pathExtension.lowercased())")
try! FileManager.default.copyItem(at: video, to: copy)
let t0 = Date(), stamp = { String(format: "%5.0fs", Date().timeIntervalSince(t0)) }

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let engine = SplatEngine(web: URL(fileURLWithPath: a[0]).deletingLastPathComponent().appendingPathComponent("Web"), local: local, server: server, setup: "localStorage.setItem('splatlet.asios', '1');" + (ProcessInfo.processInfo.environment["SETUP"] ?? "")) /* SETUP: more JavaScript first, e.g. localStorage.setItem('splatlet.session', …) */ { nil }
let win = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 390, height: 520), styleMask: [.titled], backing: .buffered, defer: false)
win.contentView = engine.webView
win.orderFrontRegardless()
// a window behind another counts as the app being in the background, which pauses a run
engine.webView.perform(Selector(("_setWindowOcclusionDetectionEnabled:")), with: nil)
let awake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleSystemSleepDisabled], reason: "making a splat")
@MainActor func end(_ code: Int32) -> Never { try? FileManager.default.removeItem(at: local); exit(code) }
var last = ""
engine.onLog = { print(stamp(), $0.prefix(400)) }
engine.onEvent = { e in
    switch e {
    case .sending(let label, _, _): let w = label.filter { !$0.isNumber }; if w != last { last = w; print(stamp(), label) }
    case .created(let j): print(stamp(), "job", j["id"] ?? "")
    case .state(_, let stage, let p, _, let detail, _): let w = "\(stage) \(detail.filter { !$0.isNumber })"; if w != last { last = w; print(stamp(), stage, "\(Int(p * 100))%", detail) }
    case .sendFailed(let m, _): print(stamp(), "send failed:", m); end(1)
    case .stopped(_, _, let err, _, _): print(stamp(), "stopped:", err); DispatchQueue.main.asyncAfter(deadline: .now() + 2) { end(1) }
    case .done(let id, _): print(stamp(), "READY", id); end(0)
    default: break
    }
}
Task { @MainActor in
    do {
        print(stamp(), "caps", try await engine.call("caps") ?? "")
        try await engine.call("scan", ["video": "/local/\(copy.lastPathComponent)", "type": copy.pathExtension == "mov" ? "video/quicktime" : "video/mp4", "name": name, "version": version, "where": "here", "isolate": false, "room": false])
    } catch { print(stamp(), "failed:", error.localizedDescription); end(1) }
}
app.run()
