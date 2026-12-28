@preconcurrency import AVFoundation
import CoreMotion
import JavaScriptCore
import Photos
import SwiftUI

/// The camera with live advice (js/capture.js): too fast, too dark, too close, blurry, and how far round the walk is. What it advises is decided
/// by the site's own Judge (js/capture-analysis.js), run here in JavaScriptCore; only reading the picture and the gyroscope is Swift.
struct CaptureView: View {
    let use: (URL) -> Void
    @StateObject private var cam = Camera()
    @EnvironmentObject private var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var ask = false
    @State private var saved = false

    var body: some View {
        ZStack {
            Color.black.ignoresSafeArea()
            Preview(session: cam.session).ignoresSafeArea()
            VStack(spacing: 14) {
                HStack {
                    Button { if cam.recording || (cam.clip != nil && !saved) { ask = true } else { dismiss() } } label: { Image(systemName: "xmark").font(.system(size: 16, weight: .semibold)).foregroundStyle(Ink.paper).frame(width: 44, height: 44).background(.ultraThinMaterial, in: Circle()) }.accessibilityLabel("Close the camera")
                    Spacer()
                    if cam.recording { HStack(spacing: 6) { Circle().fill(Ink.signal).frame(width: 8, height: 8); Text(clock(cam.seconds)).font(.mono(15, .medium)).foregroundStyle(Ink.paper) }.padding(.horizontal, 14).frame(minHeight: 36).background(.ultraThinMaterial, in: Capsule()).accessibilityElement(children: .combine).accessibilityLabel("Recording") }
                }
                Text(cam.advice).font(.geist(16, .semibold)).multilineTextAlignment(.center)
                    .foregroundStyle(cam.level == "warn" ? Ink.lamp : cam.level == "bad" ? .white : Ink.paper)
                    .padding(.horizontal, 18).padding(.vertical, 12).background(cam.level == "bad" ? AnyShapeStyle(Ink.signal.opacity(0.9)) : AnyShapeStyle(.ultraThinMaterial), in: RoundedRectangle(cornerRadius: 22))
                    .accessibilityAddTraits(.updatesFrequently).onChange(of: cam.advice) { _, t in UIAccessibility.post(notification: .announcement, argument: t) }
                Spacer()
                if cam.clip == nil {
                    HStack {
                        Ring(coverage: cam.coverage, around: cam.around).frame(width: 84, height: 84).opacity(cam.recording && cam.gyro ? 1 : 0)
                        Spacer()
                        Button { cam.recording ? cam.stop() : cam.record() } label: {
                            ZStack { Circle().stroke(.white, lineWidth: 4); RoundedRectangle(cornerRadius: cam.recording ? 7 : 29).fill(Ink.signal).frame(width: cam.recording ? 28 : 58, height: cam.recording ? 28 : 58) }.frame(width: 76, height: 76).animation(.easeOut(duration: 0.2), value: cam.recording)
                        }
                        .disabled(!cam.ready).opacity(cam.ready ? 1 : 0.4).accessibilityLabel(cam.recording ? "Stop recording" : "Start recording")
                        Spacer(); Color.clear.frame(width: 84, height: 84)
                    }
                }
                if let clip = cam.clip { review(clip) }
            }
            .padding(16)
        }
        .preferredColorScheme(.dark).statusBarHidden()
        .task { await cam.open() }.onDisappear { cam.close(); store.awake() } // the video just filmed may be sending: the screen going off would stop it
        .alert(cam.recording ? "Stop filming and throw this video away?" : "Throw this video away?", isPresented: $ask) { Button("Throw it away", role: .destructive) { cam.discard(); dismiss() }; Button(cam.recording ? "Keep filming" : "Keep it", role: .cancel) {} }
    }

    private func review(_ clip: URL) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(cam.notes.isEmpty ? "Looks good" : "Usable, but…").title(22)
            ForEach(cam.notes.isEmpty ? ["\(clock(cam.seconds)) long\(cam.around > 0 ? ", \(Int(cam.around))° around" : "")."] : cam.notes, id: \.self) { Text("• \($0)").font(.geist(15)).foregroundStyle(Ink.paper) }
            Button("Use this video") { cam.clip = nil; dismiss(); use(clip) }.buttonStyle(.big(.primary))
            Button(saved ? "Saved to Photos" : "Save a copy") { save(clip) }.buttonStyle(.big()).disabled(saved)
            Button("Record again") { saved = false; cam.discard() }.buttonStyle(.big(.ghost))
        }
        .padding(18).background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 26))
    }
    private func save(_ u: URL) {
        Task { do { guard await PHPhotoLibrary.requestAuthorization(for: .addOnly) == .authorized else { throw URLError(.noPermissionsToReadFile) }; try await PHPhotoLibrary.shared().performChanges { PHAssetChangeRequest.creationRequestForAssetFromVideo(atFileURL: u) }; saved = true } catch { cam.level = "bad"; cam.advice = "It couldn't be saved. Allow splatify to add to Photos in Settings." } }
    }
}
private func clock(_ s: Double) -> String { String(format: "%d:%02d", Int(s) / 60, Int(s) % 60) }

/// The walk seen from above, an arc for each stretch: grey not filmed yet, green filmed well, amber shaky or blurry.
private struct Ring: View {
    let coverage: [String], around: Double
    var body: some View {
        Canvas { c, size in
            let r = size.width / 2 - 8, m = CGPoint(x: size.width / 2, y: size.height / 2), n = max(1, coverage.count)
            for (k, s) in coverage.enumerated() { let a = Double(k) * 360 / Double(n) - 90; c.stroke(Path { $0.addArc(center: m, radius: r, startAngle: .degrees(a + 1.5), endAngle: .degrees(a + 360 / Double(n) - 1.5), clockwise: false) }, with: .color(s == "good" ? Ink.lime : s == "weak" ? Ink.lamp : .white.opacity(0.3)), lineWidth: 6) }
            let a = (around.truncatingRemainder(dividingBy: 360) - 90) * .pi / 180; c.fill(Path(ellipseIn: CGRect(x: m.x + r * cos(a) - 5, y: m.y + r * sin(a) - 5, width: 10, height: 10)), with: .color(.white))
            c.draw(Text(around >= 690 ? "lap 3" : around >= 330 ? "lap 2" : "\(Int(around))°").font(.mono(14, .semibold)).foregroundStyle(.white), at: m)
        }
        .background(.black.opacity(0.35), in: Circle()).accessibilityElement().accessibilityLabel("\(Int(around)) degrees round")
    }
}

private struct Preview: UIViewRepresentable {
    let session: AVCaptureSession
    final class V: UIView { override class var layerClass: AnyClass { AVCaptureVideoPreviewLayer.self } }
    func makeUIView(context: Context) -> V { let v = V(); let l = v.layer as! AVCaptureVideoPreviewLayer; l.session = session; l.videoGravity = .resizeAspectFill; return v }
    func updateUIView(_ v: V, context: Context) {}
}

/// What the picture says, ten times a second, from a grey copy 96 across (capture-analysis.js toGray, sharpness, projections, shift1d).
struct Look: Sendable {
    let t: Double, lum: Double, sharp: Double, center: Double, edge: Double, slide: Double
    static let w = 96
    static func mean(_ g: [Float]) -> Double { Double(g.reduce(0, +)) / Double(max(1, g.count)) }
    static func sharpness(_ g: [Float], _ h: Int, _ x0: Double, _ y0: Double, _ x1: Double, _ y1: Double) -> Double {
        let xa = max(1, Int(x0)), ya = max(1, Int(y0)), xb = min(w - 1, Int(x1.rounded(.up))), yb = min(h - 1, Int(y1.rounded(.up)))
        var s = 0.0, s2 = 0.0, n = 0.0
        if ya < yb, xa < xb { for y in ya..<yb { for x in xa..<xb { let i = y * w + x, l = Double(4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w]); s += l; s2 += l * l; n += 1 } } }
        return n == 0 ? 0 : s2 / n - (s / n) * (s / n)
    }
    static func sums(_ g: [Float], _ h: Int) -> (cols: [Float], rows: [Float]) {
        var c = [Float](repeating: 0, count: w), r = [Float](repeating: 0, count: h)
        for y in 0..<h { for x in 0..<w { c[x] += g[y * w + x]; r[y] += g[y * w + x] } }
        return (c.map { $0 / Float(h) }, r.map { $0 / Float(w) })
    }
    static func shift(_ a: [Float], _ b: [Float], _ most: Int) -> Int {
        let ma = a.reduce(0, +) / Float(a.count), mb = b.reduce(0, +) / Float(b.count); var best = 0, bestErr = Float.infinity
        for s in -most...most {
            var e: Float = 0, n = 0
            for i in max(0, s)..<min(a.count, b.count + s) { let d = (b[i] - mb) - (a[i - s] - ma); e += d * d; n += 1 }
            if n > a.count / 2, e / Float(n) < bestErr { bestErr = e / Float(n); best = s }
        }
        return best
    }
    init(_ g: [Float], _ h: Int, t: Double, before: (t: Double, cols: [Float], rows: [Float])?, sums s: (cols: [Float], rows: [Float])) {
        let W = Double(Self.w), H = Double(h), qw = W * 0.25, qh = H * 0.2, f = { Self.sharpness(g, h, $0, $1, $2, $3) }
        self.t = t; lum = Self.mean(g); sharp = f(1, 1, W - 1, H - 1); center = f(W * 0.3, H * 0.3, W * 0.7, H * 0.7)
        edge = (f(0, 0, qw, qh) + f(W - qw, 0, W, qh) + f(0, H - qh, qw, H) + f(W - qw, H - qh, W, H)) / 4
        if let b = before, t > b.t { slide = hypot(Double(Self.shift(b.cols, s.cols, 12)) / W, Double(Self.shift(b.rows, s.rows, 12)) / H) / (t - b.t) } else { slide = 0 }
    }
}

@MainActor
final class Camera: NSObject, ObservableObject {
    @Published var advice = "Starting the camera…"
    @Published var level = ""
    @Published var ready = false
    @Published var recording = false
    @Published var seconds = 0.0
    @Published var coverage: [String] = []
    @Published var around = 0.0
    @Published var gyro = false
    @Published var clip: URL?
    @Published var notes: [String] = []
    let session = AVCaptureSession()
    private let out = AVCaptureMovieFileOutput(), eyes = Eyes(), motion = CMMotionManager()
    private let queue = DispatchQueue(label: "splatify.camera")
    private var js: JSContext?, judge: JSValue?, began = 0.0, thrown = false

    func open() async {
        guard await AVCaptureDevice.requestAccess(for: .video) else { level = "bad"; advice = "Camera access is off. Allow it in Settings › Apps › splatify › Camera."; return }
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back), let input = try? AVCaptureDeviceInput(device: device) else { level = "bad"; advice = "There's no camera here."; return }
        newJudge()
        session.beginConfiguration(); session.sessionPreset = .inputPriority; session.automaticallyConfiguresCaptureDeviceForWideColor = false
        if session.canAddInput(input) { session.addInput(input) }
        if session.canAddOutput(out) { session.addOutput(out) }
        // 1080p at 60 fps in plain colour: half the blur of 30 fps indoors, and no HDR for the frames to be converted from
        if let f = device.formats.first(where: { let d = CMVideoFormatDescriptionGetDimensions($0.formatDescription); return d.width == 1920 && d.height == 1080 && $0.videoSupportedFrameRateRanges.contains { $0.maxFrameRate >= 60 } && CMFormatDescriptionGetMediaSubType($0.formatDescription) == kCVPixelFormatType_420YpCbCr8BiPlanarFullRange }), (try? device.lockForConfiguration()) != nil {
            device.activeFormat = f; if f.supportedColorSpaces.contains(.sRGB) { device.activeColorSpace = .sRGB }
            device.activeVideoMinFrameDuration = CMTime(value: 1, timescale: 60); device.activeVideoMaxFrameDuration = CMTime(value: 1, timescale: 60); device.unlockForConfiguration()
        }
        let data = AVCaptureVideoDataOutput(); data.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarFullRange]; data.alwaysDiscardsLateVideoFrames = true
        eyes.saw = { [weak self] l in Task { @MainActor in self?.judged(l) } }
        data.setSampleBufferDelegate(eyes, queue: DispatchQueue(label: "splatify.look")); if session.canAddOutput(data) { session.addOutput(data) }
        session.commitConfiguration()
        // held upright; stabilisation bends the picture from frame to frame, which the camera solve can't undo
        if let c = out.connection(with: .video) { if c.isVideoRotationAngleSupported(90) { c.videoRotationAngle = 90 }; if c.isVideoStabilizationSupported { c.preferredVideoStabilizationMode = .off } }
        let s = session; queue.async { s.startRunning() }
        if motion.isDeviceMotionAvailable { motion.deviceMotionUpdateInterval = 0.05; motion.startDeviceMotionUpdates() }
        UIApplication.shared.isIdleTimerDisabled = true; ready = true
    }
    func close() { let s = session; queue.async { s.stopRunning() }; motion.stopDeviceMotionUpdates(); if recording { thrown = true; out.stopRecording() } }

    private func newJudge() {
        if js == nil, let src = try? String(contentsOf: Store.web.appendingPathComponent("js/capture-analysis.js"), encoding: .utf8) {
            js = JSContext(); js?.exceptionHandler = { _, e in print("judge:", e?.toString() ?? "") }
            js?.evaluateScript(src.replacingOccurrences(of: "export ", with: "") + "\nglobalThis.newJudge = () => new Judge({}); globalThis.ask = (j, s) => ({ ...j.push(s), around: j.around, coverage: j.coverage });")
        }
        judge = js?.objectForKeyedSubscript("newJudge")?.call(withArguments: [])
    }
    private func judged(_ l: Look) {
        guard clip == nil, let judge else { return }
        var s: [String: Any] = ["t": l.t, "lum": l.lum, "sharp": l.sharp, "sharpCenter": l.center, "sharpEdge": l.edge, "slide": l.slide]
        if let m = motion.deviceMotion {
            let r = m.rotationRate, g = m.gravity, k = 180 / Double.pi, gl = max(1e-6, sqrt(g.x * g.x + g.y * g.y + g.z * g.z))
            s["turn"] = sqrt(r.x * r.x + r.y * r.y + r.z * r.z) * k; s["yaw"] = recording ? (r.x * g.x + r.y * g.y + r.z * g.z) / gl * k : 0; gyro = true
        }
        guard let a = js?.objectForKeyedSubscript("ask")?.call(withArguments: [judge, s])?.toDictionary() as? [String: Any], let key = a["key"] as? String else { return }
        // Before recording only the light and the focus matter; while recording, everything
        if recording || ["dark", "close"].contains(key) { level = a["level"] as? String ?? ""; advice = a["text"] as? String ?? "" }
        else { level = "good"; advice = "Fit all of it in the frame, with space above a person's head. Then tap record and walk slowly around." }
        guard recording else { return }
        seconds = l.t - began; coverage = a["coverage"] as? [String] ?? []; around = (a["around"] as? NSNumber)?.doubleValue ?? 0
        if seconds >= 180 { stop() }
    }
    func record() {
        guard ready, !recording else { return }
        newJudge(); began = CACurrentMediaTime(); seconds = 0; around = 0; coverage = []; thrown = false; recording = true
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        out.startRecording(to: FileManager.default.temporaryDirectory.appendingPathComponent("splatify-\(Int(Date().timeIntervalSince1970)).mov"), recordingDelegate: self)
    }
    func stop() { if recording { recording = false; out.stopRecording() } }
    func discard() { if recording { thrown = true; stop() }; if let clip { try? FileManager.default.removeItem(at: clip) }; clip = nil; notes = []; newJudge() }
    fileprivate func ended(_ u: URL, _ ok: Bool) {
        recording = false
        if thrown || !ok { thrown = false; try? FileManager.default.removeItem(at: u); if !ok { level = "bad"; advice = "The video couldn't be saved. Is this phone out of space?" }; return }
        notes = judge?.invokeMethod("summary", withArguments: [seconds])?.toArray() as? [String] ?? []; clip = u
        UINotificationFeedbackGenerator().notificationOccurred(notes.isEmpty ? .success : .warning)
    }
}
extension Camera: AVCaptureFileOutputRecordingDelegate {
    nonisolated func fileOutput(_ o: AVCaptureFileOutput, didFinishRecordingTo u: URL, from c: [AVCaptureConnection], error: Error?) {
        let ok = error == nil || (error as NSError?)?.userInfo[AVErrorRecordingSuccessfullyFinishedKey] as? Bool == true
        Task { @MainActor in self.ended(u, ok) }
    }
}

/// Reads the camera's frames on its own queue: a small upright grey picture, ten times a second.
private final class Eyes: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate, @unchecked Sendable {
    var saw: @Sendable (Look) -> Void = { _ in }
    private var last: (t: Double, cols: [Float], rows: [Float])?
    func captureOutput(_ o: AVCaptureOutput, didOutput b: CMSampleBuffer, from c: AVCaptureConnection) {
        let t = CACurrentMediaTime(); guard t - (last?.t ?? 0) >= 0.1, let p = CMSampleBufferGetImageBuffer(b) else { return }
        CVPixelBufferLockBaseAddress(p, .readOnly); defer { CVPixelBufferUnlockBaseAddress(p, .readOnly) }
        guard let base = CVPixelBufferGetBaseAddressOfPlane(p, 0)?.assumingMemoryBound(to: UInt8.self) else { return }
        // the sensor's picture lies on its side: its rows are the upright picture's columns, from the right
        let W = CVPixelBufferGetWidthOfPlane(p, 0), H = CVPixelBufferGetHeightOfPlane(p, 0), row = CVPixelBufferGetBytesPerRowOfPlane(p, 0), w = Look.w, h = w * W / H, k = Double(H) / Double(w), box = max(1, Int(k) / 3)
        var g = [Float](repeating: 0, count: w * h)
        for y in 0..<h { let sx = min(W - 3 * box, Int(Double(y) * k)); for x in 0..<w {
            let sy = max(0, H - 3 * box - Int(Double(x) * k)); var s = 0 // nine samples to a cell: one alone would shimmer
            for j in 0..<3 { for i in 0..<3 { s += Int(base[(sy + j * box) * row + sx + i * box]) } }
            g[y * w + x] = Float(s) / 9
        } }
        let sums = Look.sums(g, h); let l = Look(g, h, t: t, before: last, sums: sums); last = (t, sums.cols, sums.rows); saw(l)
    }
}
