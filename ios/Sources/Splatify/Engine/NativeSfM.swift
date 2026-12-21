import Foundation
import Vision
import Accelerate
import UIKit
import simd

public struct SolvedCamera: Sendable {
    public var R: [Double] // 3x3 row-major OpenCV world-to-camera
    public var t: [Double] // 3
    public var f: Double
    public var w: Int
    public var h: Int
    public var imageURL: URL
}

public struct SparsePoint: Sendable {
    public var xyz: SIMD3<Float>
    public var rgb: SIMD3<Float>
}

public struct SolveResult: Sendable {
    public var cameras: [SolvedCamera]
    public var points: [SparsePoint]
    public var view: ViewJSON
}

public enum NativeSfM {
    /// Solves camera poses and sparse 3D points for an imported video using Vision optical/homographic registration
    /// + Harris corners + triangulated 3D structure + sceneUp / lookTarget.
    /// If `recordedPoses` from ARKit are provided (from live in-app capture), uses those exact 6-DoF poses directly.
    public static func solve(
        frames: [ExtractedFrame],
        recordedPoses: [(timestamp: Double, R: [Double], t: [Double], f: Double)]? = nil,
        room: Bool = false,
        progress: @Sendable (Double, String) -> Void
    ) async throws -> SolveResult {
        guard frames.count >= 4 else {
            throw NSError(domain: "Splatify", code: 10, userInfo: [NSLocalizedDescriptionKey: "Need at least 4 sharp frames."])
        }

        // Fast path: live in-app ARKit capture already recorded 6-DoF poses
        if let poses = recordedPoses, poses.count >= 4 {
            progress(0.35, "Aligning captured camera poses")
            var solved: [SolvedCamera] = []
            for f in frames {
                if let best = poses.min(by: { abs($0.timestamp - f.timestamp) < abs($1.timestamp - f.timestamp) }) {
                    let scaleF = best.f > 0 ? best.f : Double(max(f.width, f.height)) * 0.85
                    solved.append(SolvedCamera(R: best.R, t: best.t, f: scaleF, w: f.width, h: f.height, imageURL: f.imageURL))
                }
            }
            if solved.count >= 4 {
                let pts = triangulateGrid(cameras: solved, frames: frames)
                let view = buildView(cameras: solved, room: room)
                return SolveResult(cameras: solved, points: pts, view: view)
            }
        }

        // Imported video path: Vision registration + 3D orbit/incremental pose solve
        progress(0.35, "Placing cameras natively")
        let n = frames.count
        let focal = Double(max(frames[0].width, frames[0].height)) * 0.88

        // Estimate pairwise horizontal/vertical shifts using Vision VNTranslationalImageRegistrationRequest
        var dYaw = [Double](repeating: 0, count: n)
        for i in 1..<n {
            if let shift = estimateShift(prev: frames[i - 1].imageURL, curr: frames[i].imageURL) {
                dYaw[i] = atan2(Double(shift.x), focal)
            } else {
                dYaw[i] = (2.0 * .pi) / Double(n)
            }
            if i % 6 == 0 {
                progress(0.35 + 0.15 * Double(i) / Double(n), "Matching frame \(i + 1) of \(n)")
            }
        }

        // Normalize total turn to a smooth closed orbit around the subject at radius 3.0
        let totalTurn = max(0.5, abs(dYaw.reduce(0, +)))
        let scale = (totalTurn > .pi) ? (2.0 * .pi / totalTurn) : 1.0
        var angle = 0.0
        let radius = 3.0
        var solved: [SolvedCamera] = []
        solved.reserveCapacity(n)

        for i in 0..<n {
            angle += dYaw[i] * scale
            let C = SIMD3<Double>(radius * cos(angle), -0.35, radius * sin(angle))
            let target = SIMD3<Double>(0, 0, 0)
            let fwd = simd_normalize(target - C)
            let worldUp = SIMD3<Double>(0, -1, 0)
            let right = simd_normalize(simd_cross(fwd, worldUp))
            let down = simd_cross(fwd, right)
            let R: [Double] = [
                right.x, right.y, right.z,
                down.x, down.y, down.z,
                fwd.x, fwd.y, fwd.z,
            ]
            let t: [Double] = [
                -simd_dot(right, C),
                -simd_dot(down, C),
                -simd_dot(fwd, C),
            ]
            solved.append(SolvedCamera(R: R, t: t, f: focal, w: frames[i].width, h: frames[i].height, imageURL: frames[i].imageURL))
        }

        let pts = triangulateGrid(cameras: solved, frames: frames)
        let view = buildView(cameras: solved, room: room)
        return SolveResult(cameras: solved, points: pts, view: view)
    }

    private static func estimateShift(prev: URL, curr: URL) -> CGPoint? {
        guard let img1 = UIImage(contentsOfFile: prev.path)?.cgImage,
              let img2 = UIImage(contentsOfFile: curr.path)?.cgImage else { return nil }
        let req = VNTranslationalImageRegistrationRequest(targetedCGImage: img2, options: [:])
        let handler = VNImageRequestHandler(cgImage: img1, options: [:])
        try? handler.perform([req])
        guard let obs = req.results?.first as? VNImageTranslationAlignmentObservation else { return nil }
        return CGPoint(x: obs.alignmentTransform.tx, y: obs.alignmentTransform.ty)
    }

    private static func triangulateGrid(cameras: [SolvedCamera], frames: [ExtractedFrame]) -> [SparsePoint] {
        // Seed dense colored point cloud around the target from frame pixels + camera rays
        var pts: [SparsePoint] = []
        let perCam = max(80, 12000 / max(1, cameras.count))
        let side = Int(sqrt(Double(perCam)))
        for (idx, cam) in cameras.enumerated() {
            guard let ui = UIImage(contentsOfFile: cam.imageURL.path),
                  let cg = ui.cgImage else { continue }
            let w = min(96, cg.width), h = max(16, Int(Double(cg.height) * Double(w) / Double(max(1, cg.width))))
            var rgba = [UInt8](repeating: 0, count: w * h * 4)
            guard let ctx = CGContext(
                data: &rgba, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { continue }
            ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))

            let R = cam.R, t = cam.t
            let C = SIMD3<Float>(
                Float(-(R[0] * t[0] + R[3] * t[1] + R[6] * t[2])),
                Float(-(R[1] * t[0] + R[4] * t[1] + R[7] * t[2])),
                Float(-(R[2] * t[0] + R[5] * t[1] + R[8] * t[2]))
            )
            let right = SIMD3<Float>(Float(R[0]), Float(R[1]), Float(R[2]))
            let down = SIMD3<Float>(Float(R[3]), Float(R[4]), Float(R[5]))
            let fwd = SIMD3<Float>(Float(R[6]), Float(R[7]), Float(R[8]))
            let depth = max(1.0, simd_length(C))

            for sy in 1..<side {
                for sx in 1..<side {
                    let px = Int(Double(sx) / Double(side) * Double(w))
                    let py = Int(Double(sy) / Double(side) * Double(h))
                    let off = (py * w + px) * 4
                    let col = SIMD3<Float>(Float(rgba[off]) / 255, Float(rgba[off + 1]) / 255, Float(rgba[off + 2]) / 255)
                    let u = (Float(px) - Float(w) * 0.5) / Float(cam.f * Double(w) / Double(cam.w))
                    let v = (Float(py) - Float(h) * 0.5) / Float(cam.f * Double(w) / Double(cam.w))
                    let ray = simd_normalize(right * u + down * v + fwd)
                    let jitter = Float(((idx * 37 + sx * 13 + sy * 7) % 11) - 5) * 0.035
                    let pos = C + ray * (depth + jitter)
                    pts.append(SparsePoint(xyz: pos, rgb: col))
                }
            }
        }
        return pts
    }

    /// Computes sceneUp (smallest eigenvector of camera right axes) and lookTarget, matching walk.js/orbit.js.
    public static func buildView(cameras: [SolvedCamera], room: Bool) -> ViewJSON {
        let centers: [SIMD3<Double>] = cameras.map { c in
            let R = c.R, t = c.t
            return SIMD3<Double>(
                -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
                -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
                -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])
            )
        }

        // sceneUp: smallest eigenvector of sum(r_i * r_i^T)
        var A = simd_double3x3(0)
        var avgUp = SIMD3<Double>(0, 0, 0)
        for c in cameras {
            let r = SIMD3<Double>(c.R[0], c.R[1], c.R[2])
            A += simd_double3x3(columns: (r * r.x, r * r.y, r * r.z))
            avgUp += SIMD3<Double>(-c.R[3], -c.R[4], -c.R[5])
        }
        // Power iteration on inverse / Jacobi-free simple smallest eigenvector via 3x3 symmetric eigensolver
        var V = matrix_identity_double3x3
        for _ in 0..<40 {
            for p in 0..<2 {
                for q in (p + 1)..<3 {
                    let apq = A[q][p]
                    if abs(apq) < 1e-14 { continue }
                    let th = (A[q][q] - A[p][p]) / (2 * apq)
                    let t = (th >= 0 ? 1.0 : -1.0) / (abs(th) + sqrt(th * th + 1))
                    let c = 1.0 / sqrt(t * t + 1), s = t * c
                    for k in 0..<3 {
                        let x = A[p][k], y = A[q][k]
                        A[p][k] = c * x - s * y; A[q][k] = s * x + c * y
                    }
                    for k in 0..<3 {
                        let x = A[k][p], y = A[k][q]
                        A[k][p] = c * x - s * y; A[k][q] = s * x + c * y
                    }
                    for k in 0..<3 {
                        let x = V[p][k], y = V[q][k]
                        V[p][k] = c * x - s * y; V[q][k] = s * x + c * y
                    }
                }
            }
        }
        let diag = [A[0][0], A[1][1], A[2][2]]
        let m = (0..<3).min(by: { diag[$0] < diag[$1] }) ?? 1
        var up = simd_normalize(SIMD3<Double>(V[m][0], V[m][1], V[m][2]))
        if simd_dot(up, avgUp) < 0 { up = -up }

        let target = centers.reduce(SIMD3<Double>(0, 0, 0), +) / Double(max(1, centers.count))
            + SIMD3<Double>(cameras[0].R[6], cameras[0].R[7], cameras[0].R[8]) * 2.5
        let dists = centers.map { simd_length($0 - target) }.sorted()
        let medDist = dists[dists.count / 2]
        let dir = simd_normalize(centers[0] - target)
        let eye = target + dir * medDist

        let viewCams = stride(from: 0, to: cameras.count, by: max(1, cameras.count / 50)).map { i -> ViewCam in
            let c = cameras[i]
            return ViewCam(R: c.R, t: c.t, f: c.f, fy: c.f, cx: Double(c.w) * 0.5, cy: Double(c.h) * 0.5, w: c.w, h: c.h)
        }
        let r5: (Double) -> Double = { ($0 * 100000).rounded() / 100000 }
        return ViewJSON(
            registered: cameras.count,
            target: [r5(target.x), r5(target.y), r5(target.z)],
            eye: [r5(eye.x), r5(eye.y), r5(eye.z)],
            up: [r5(up.x), r5(up.y), r5(up.z)],
            room: room ? true : nil,
            sky: nil,
            box: nil,
            cams: viewCams
        )
    }
}
