import Foundation
import AVFoundation
import CoreImage
import Accelerate
import UIKit

public struct ExtractedFrame: Sendable {
    public let index: Int
    public let timestamp: Double
    public let width: Int
    public let height: Int
    public let sharpness: Float
    public let imageURL: URL
}

public enum FrameExtractor {
    private static let ciContext = CIContext(options: [.useSoftwareRenderer: false])

    /// Extracts sharp, evenly-spaced frames from a local video, cropping static black borders (e.g. VHS overscan)
    /// and tone-mapping HDR/HLG to SDR.
    public static func extract(
        videoURL: URL,
        targetCount: Int = 80,
        maxDimension: Int = 960,
        outputDir: URL,
        progress: @Sendable (Double, String) -> Void
    ) async throws -> [ExtractedFrame] {
        try FileManager.default.createDirectory(at: outputDir, withIntermediateDirectories: true)
        let asset = AVURLAsset(url: videoURL)
        let duration = try await asset.load(.duration).seconds
        guard duration > 0.2 else { throw NSError(domain: "Splatify", code: 1, userInfo: [NSLocalizedDescriptionKey: "Video is too short."]) }

        let gen = AVAssetImageGenerator(asset: asset)
        gen.appliesPreferredTrackTransform = true
        gen.requestedTimeToleranceBefore = CMTime(seconds: 0.08, preferredTimescale: 600)
        gen.requestedTimeToleranceAfter = CMTime(seconds: 0.08, preferredTimescale: 600)
        gen.maximumSize = CGSize(width: maxDimension, height: maxDimension)

        let sampleCount = min(max(targetCount * 2, 48), 220)
        var rawFrames: [(idx: Int, t: Double, cg: CGImage, sharp: Float)] = []
        rawFrames.reserveCapacity(sampleCount)

        for i in 0..<sampleCount {
            let t = (Double(i) + 0.5) / Double(sampleCount) * duration
            let cm = CMTime(seconds: t, preferredTimescale: 600)
            if let (cg, _) = try? await gen.image(at: cm) {
                let s = laplacianSharpness(cg)
                rawFrames.append((i, t, cg, s))
            }
            if i % 8 == 0 {
                progress(0.05 + 0.25 * Double(i) / Double(sampleCount), "Reading frames \(i + 1) of \(sampleCount)")
            }
        }
        guard rawFrames.count >= 8 else {
            throw NSError(domain: "Splatify", code: 2, userInfo: [NSLocalizedDescriptionKey: "Could not read enough frames from this video."])
        }

        // Pick sharpest frame in each window so we skip motion-blurred frames
        var picked: [(idx: Int, t: Double, cg: CGImage, sharp: Float)] = []
        let step = max(1, rawFrames.count / targetCount)
        var i = 0
        while i < rawFrames.count {
            let end = min(rawFrames.count, i + step)
            if let best = rawFrames[i..<end].max(by: { $0.sharp < $1.sharp }) {
                picked.append(best)
            }
            i = end
        }

        // Static black-border detection across 8 evenly spaced frames
        let probe = stride(from: 0, to: picked.count, by: max(1, picked.count / 8)).map { picked[$0].cg }
        let border = detectBlackBorders(probe)

        var out: [ExtractedFrame] = []
        for (k, item) in picked.enumerated() {
            var cg = item.cg
            if let b = border, let cropped = cg.cropping(to: b) { cg = cropped }
            let url = outputDir.appendingPathComponent(String(format: "frame_%04d.jpg", k))
            let ui = UIImage(cgImage: cg)
            if let jpeg = ui.jpegData(compressionQuality: 0.94) {
                try jpeg.write(to: url)
                out.append(ExtractedFrame(index: k, timestamp: item.t, width: cg.width, height: cg.height, sharpness: item.sharp, imageURL: url))
            }
        }
        return out
    }

    public static func laplacianSharpness(_ cg: CGImage) -> Float {
        let w = min(160, cg.width)
        let h = max(16, Int(Float(cg.height) * Float(w) / Float(max(1, cg.width))))
        var buf = [UInt8](repeating: 0, count: w * h)
        guard let ctx = CGContext(
            data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
            space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
        ) else { return 0 }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        var sumSq: Float = 0
        var count: Float = 0
        for y in 1..<(h - 1) {
            for x in 1..<(w - 1) {
                let c = Float(buf[y * w + x])
                let lap = Float(buf[(y - 1) * w + x]) + Float(buf[(y + 1) * w + x]) + Float(buf[y * w + x - 1]) + Float(buf[y * w + x + 1]) - 4 * c
                sumSq += lap * lap
                count += 1
            }
        }
        return count > 0 ? sumSq / count : 0
    }

    private static func detectBlackBorders(_ images: [CGImage]) -> CGRect? {
        guard let first = images.first else { return nil }
        let w = first.width, h = first.height
        guard w >= 64, h >= 64 else { return nil }
        var grays: [[UInt8]] = []
        for img in images {
            guard img.width == w, img.height == h else { return nil }
            var buf = [UInt8](repeating: 0, count: w * h)
            guard let ctx = CGContext(
                data: &buf, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w,
                space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
            ) else { return nil }
            ctx.draw(img, in: CGRect(x: 0, y: 0, width: w, height: h))
            grays.append(buf)
        }
        let maxX = Int(Double(w) * 0.14), maxY = Int(Double(h) * 0.14)
        func darkCol(_ x: Int) -> Bool {
            grays.allSatisfy { g in
                var sum = 0, mx = 0, cnt = 0
                for y in stride(from: 0, to: h, by: 2) {
                    let v = Int(g[y * w + x]); sum += v; if v > mx { mx = v }; cnt += 1
                }
                return (sum / max(1, cnt)) < 20 && mx < 48
            }
        }
        func darkRow(_ y: Int) -> Bool {
            grays.allSatisfy { g in
                var sum = 0, mx = 0, cnt = 0
                for x in stride(from: 0, to: w, by: 2) {
                    let v = Int(g[y * w + x]); sum += v; if v > mx { mx = v }; cnt += 1
                }
                return (sum / max(1, cnt)) < 20 && mx < 48
            }
        }
        var l = 0, r = 0, t = 0, b = 0
        while l < maxX && darkCol(l) { l += 1 }
        while r < maxX && darkCol(w - 1 - r) { r += 1 }
        while t < maxY && darkRow(t) { t += 1 }
        while b < maxY && darkRow(h - 1 - b) { b += 1 }
        if l < 2 && r < 2 && t < 2 && b < 2 { return nil }
        let cw = (w - l - r) & ~1, ch = (h - t - b) & ~1
        if Double(cw) < 0.72 * Double(w) || Double(ch) < 0.72 * Double(h) { return nil }
        return CGRect(x: l, y: t, width: cw, height: ch)
    }
}
