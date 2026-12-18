import SwiftUI
import AVFoundation
import ARKit
import CoreMotion
import UIKit

public struct CapturedScan: Sendable {
    public let videoURL: URL
    public let recordedPoses: [(timestamp: Double, R: [Double], t: [Double], f: Double)]
    public let room: Bool
}

public struct CaptureView: View {
    public let room: Bool
    public let onFinished: (CapturedScan) -> Void
    @Environment(\.dismiss) private var dismiss

    @StateObject private var model = CaptureModel()

    public init(room: Bool, onFinished: @escaping (CapturedScan) -> Void) {
        self.room = room
        self.onFinished = onFinished
    }

    public var body: some View {
        ZStack {
            ARCameraPreview(session: model.arSession)
                .ignoresSafeArea()

            VStack {
                HStack {
                    Button {
                        model.stopSession()
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(.white)
                            .frame(width: 40, height: 40)
                            .background(.black.opacity(0.65), in: Circle())
                    }
                    Spacer()
                    Text(formatTime(model.elapsed))
                        .font(.system(.callout, design: .monospaced).weight(.semibold))
                        .foregroundStyle(.white)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(.black.opacity(0.65), in: Capsule())
                    Spacer()
                    Text(room ? "Room" : "Lap \(model.lap)/3")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(Color(red: 0.78, green: 1.0, blue: 0.24))
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(.black.opacity(0.65), in: Capsule())
                }
                .padding(.horizontal, 16)
                .padding(.top, 12)

                Text(model.advice.text)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(model.advice.isAlert ? .black : .white)
                    .padding(.horizontal, 16)
                    .padding(.vertical, 9)
                    .background(
                        model.advice.isAlert
                            ? Color(red: 1.0, green: 0.76, blue: 0.22)
                            : Color.black.opacity(0.68),
                        in: Capsule()
                    )
                    .padding(.top, 12)

                Spacer()

                // 12-sector coverage ring + record button
                HStack(spacing: 24) {
                    CoverageRing(sectors: model.sectors)
                        .frame(width: 64, height: 64)

                    Button {
                        if model.isRecording {
                            Task {
                                if let scan = await model.finishRecording(room: room) {
                                    dismiss()
                                    onFinished(scan)
                                }
                            }
                        } else {
                            model.startRecording(room: room)
                        }
                    } label: {
                        ZStack {
                            Circle()
                                .stroke(.white, lineWidth: 4)
                                .frame(width: 74, height: 74)
                            if model.isRecording {
                                RoundedRectangle(cornerRadius: 8)
                                    .fill(Color(red: 0.95, green: 0.26, blue: 0.24))
                                    .frame(width: 30, height: 30)
                            } else {
                                Circle()
                                    .fill(Color(red: 0.78, green: 1.0, blue: 0.24))
                                    .frame(width: 58, height: 58)
                            }
                        }
                    }
                    .accessibilityLabel(model.isRecording ? "Stop recording" : "Start recording")

                    Color.clear.frame(width: 64, height: 64)
                }
                .padding(.bottom, 28)
            }
        }
        .onAppear { model.startSession(room: room) }
        .onDisappear { model.stopSession() }
    }

    private func formatTime(_ sec: Double) -> String {
        let s = Int(sec)
        return String(format: "%d:%02d", s / 60, s % 60)
    }
}

private struct CoverageRing: View {
    let sectors: [SectorQuality]

    var body: some View {
        Canvas { ctx, size in
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            let radius = min(size.width, size.height) / 2 - 4
            for i in 0..<12 {
                let start = Angle.degrees(Double(i) * 30 - 90 + 3)
                let end = Angle.degrees(Double(i + 1) * 30 - 90 - 3)
                var path = Path()
                path.addArc(center: center, radius: radius, startAngle: start, endAngle: end, clockwise: false)
                let col: Color = switch sectors[i] {
                case .good: Color(red: 0.78, green: 1.0, blue: 0.24)
                case .weak: Color(red: 1.0, green: 0.76, blue: 0.22)
                case .none: Color.white.opacity(0.28)
                }
                ctx.stroke(path, with: .color(col), style: StrokeStyle(lineWidth: 5, lineCap: .round))
            }
        }
    }
}

private struct ARCameraPreview: UIViewRepresentable {
    let session: ARSession
    func makeUIView(context: Context) -> ARSCNView {
        let v = ARSCNView()
        v.session = session
        v.automaticallyUpdatesLighting = false
        v.rendersContinuously = true
        return v
    }
    func updateUIView(_ uiView: ARSCNView, context: Context) {}
}

@MainActor
private final class CaptureModel: NSObject, ObservableObject, ARSessionDelegate {
    let arSession = ARSession()
    private let motion = CMMotionManager()
    private var judge = CaptureJudge()

    @Published var isRecording = false
    @Published var elapsed: Double = 0
    @Published var lap = 1
    @Published var sectors: [SectorQuality] = Array(repeating: .none, count: 12)
    @Published var advice = CaptureAdvice(key: "ready", text: "Tap to start filming and walk slowly around", isAlert: false)

    private var writer: AVAssetWriter?
    private var videoInput: AVAssetWriterInput?
    private var adaptor: AVAssetWriterInputPixelBufferAdaptor?
    private var outputURL: URL?
    private var startTime: Double?
    private var recordedPoses: [(timestamp: Double, R: [Double], t: [Double], f: Double)] = []
    private var lastSampleAt: Double = 0
    private var currentYawRate: Double = 0
    private let writerQueue = DispatchQueue(label: "splatify.capture.writer")
    private var pendingStartWidth = 1920
    private var pendingStartHeight = 1080
    private var writerStarted = false

    func startSession(room: Bool) {
        judge = CaptureJudge(room: room)
        arSession.delegate = self
        let cfg = ARWorldTrackingConfiguration()
        cfg.worldAlignment = .gravity
        if ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth) {
            cfg.frameSemantics.insert(.sceneDepth)
        }
        arSession.run(cfg)

        if motion.isDeviceMotionAvailable {
            motion.deviceMotionUpdateInterval = 1.0 / 30.0
            motion.startDeviceMotionUpdates(to: .main) { [weak self] dm, _ in
                guard let dm else { return }
                self?.currentYawRate = CaptureJudge.yawRate(attitude: dm.attitude, rotationRate: dm.rotationRate)
            }
        }
    }

    func stopSession() {
        arSession.pause()
        motion.stopDeviceMotionUpdates()
    }

    func startRecording(room: Bool) {
        judge = CaptureJudge(room: room)
        recordedPoses.removeAll()
        startTime = nil
        elapsed = 0
        writerStarted = false
        outputURL = FileManager.default.temporaryDirectory.appendingPathComponent("scan-\(UUID().uuidString).mov")
        isRecording = true
        UIImpactFeedbackGenerator(style: .medium).impactOccurred()
    }

    private func ensureWriter(width: Int, height: Int, startTS: Double) {
        guard !writerStarted, let url = outputURL else { return }
        writerStarted = true
        try? FileManager.default.removeItem(at: url)
        guard let w = try? AVAssetWriter(outputURL: url, fileType: .mov) else { return }
        let settings: [String: Any] = [
            AVVideoCodecKey: AVVideoCodecType.h264,
            AVVideoWidthKey: width,
            AVVideoHeightKey: height,
        ]
        let inp = AVAssetWriterInput(mediaType: .video, outputSettings: settings)
        inp.expectsMediaDataInRealTime = true
        inp.transform = CGAffineTransform(rotationAngle: .pi / 2)
        let adp = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: inp, sourcePixelBufferAttributes: nil)
        if w.canAdd(inp) { w.add(inp) }
        w.startWriting()
        w.startSession(atSourceTime: CMTime(seconds: startTS, preferredTimescale: 600))
        writer = w
        videoInput = inp
        adaptor = adp
    }

    func finishRecording(room: Bool) async -> CapturedScan? {
        isRecording = false
        guard let w = writer, let inp = videoInput, let url = outputURL else { return nil }
        inp.markAsFinished()
        await w.finishWriting()
        writer = nil
        videoInput = nil
        adaptor = nil
        writerStarted = false
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        return CapturedScan(videoURL: url, recordedPoses: recordedPoses, room: room)
    }

    nonisolated func session(_ session: ARSession, didUpdate frame: ARFrame) {
        let pb = frame.capturedImage
        let wPx = CVPixelBufferGetWidth(pb)
        let hPx = CVPixelBufferGetHeight(pb)
        let ts = frame.timestamp
        let cam = frame.camera
        let transform = cam.transform
        let intr = cam.intrinsics
        let imgRes = cam.imageResolution

        Task { @MainActor [weak self] in
            guard let self, self.isRecording else { return }
            if self.startTime == nil {
                self.startTime = ts
                self.ensureWriter(width: wPx, height: hPx, startTS: ts)
            }
            if let inp = self.videoInput, let adp = self.adaptor, inp.isReadyForMoreMediaData {
                adp.append(pb, withPresentationTime: CMTime(seconds: ts, preferredTimescale: 600))
            }
            let relT = ts - (self.startTime ?? ts)
            self.elapsed = relT

            if relT - self.lastSampleAt >= 0.15 {
                self.lastSampleAt = relT
                let c2w = transform
                let right = SIMD3<Double>(Double(c2w.columns.0.x), Double(c2w.columns.0.y), Double(c2w.columns.0.z))
                let down = SIMD3<Double>(-Double(c2w.columns.1.x), -Double(c2w.columns.1.y), -Double(c2w.columns.1.z))
                let fwd = SIMD3<Double>(-Double(c2w.columns.2.x), -Double(c2w.columns.2.y), -Double(c2w.columns.2.z))
                let C = SIMD3<Double>(Double(c2w.columns.3.x), Double(c2w.columns.3.y), Double(c2w.columns.3.z))
                let R: [Double] = [
                    right.x, -right.y, right.z,
                    down.x,  -down.y,  down.z,
                    fwd.x,   -fwd.y,   fwd.z,
                ]
                let Cw = SIMD3<Double>(C.x, -C.y, C.z)
                let t: [Double] = [-simd_dot(right, Cw), -simd_dot(down, Cw), -simd_dot(fwd, Cw)]
                let f = Double(intr.columns.0.x) * (960.0 / max(1.0, Double(imgRes.width)))
                self.recordedPoses.append((relT, R, t, f))

                let adv = self.judge.push(t: relT, luma: 120, sharp: 40, slide: 0.2, yawDegPerSec: self.currentYawRate)
                self.advice = adv
                self.lap = self.judge.lap
                self.sectors = self.judge.sectors
            }
        }
    }
}
