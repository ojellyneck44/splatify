import Foundation
import Metal
import MetalKit
import UIKit
import simd

public enum NativeTrainer {
    struct TrainParam {
        var pos: SIMD3<Float>
        var logitAlpha: Float
        var logScale: SIMD3<Float>
        var _p0: Float = 0
        var rot: SIMD4<Float>
        var color: SIMD3<Float>
        var _p1: Float = 0
    }

    struct AdamState {
        var mPos: SIMD3<Float> = .zero; var vPos: SIMD3<Float> = .zero
        var mAlpha: Float = 0; var vAlpha: Float = 0
        var mScale: SIMD3<Float> = .zero; var vScale: SIMD3<Float> = .zero
        var mColor: SIMD3<Float> = .zero; var vColor: SIMD3<Float> = .zero
    }

    struct TrainFrameUniforms {
        var viewMatrix: simd_float4x4
        var focal: SIMD4<Float>
        var imgSize: SIMD2<UInt32>
        var splatCount: UInt32
        var lr: Float
        var step: UInt32
    }

    /// Runs native Metal 3D Gaussian Splatting optimization on the device GPU.
    public static func train(
        solve: SolveResult,
        iterations: Int = 300,
        progress: @Sendable (Double, String) -> Void
    ) async throws -> GaussianCloud {
        guard let dev = MTLCreateSystemDefaultDevice(),
              let queue = dev.makeCommandQueue() else {
            throw NSError(domain: "Splatify", code: 20, userInfo: [NSLocalizedDescriptionKey: "Metal GPU is unavailable."])
        }

        let libURL = Bundle.module.url(forResource: "SplatShaders", withExtension: "txt")
        let lib: MTLLibrary
        if let url = libURL, let src = try? String(contentsOf: url, encoding: .utf8) {
            let opts = MTLCompileOptions()
            opts.languageVersion = .version3_0
            lib = try await dev.makeLibrary(source: src, options: opts)
        } else {
            lib = try dev.makeDefaultLibrary(bundle: Bundle.module)
        }
        let gradPipe = try await dev.makeComputePipelineState(function: lib.makeFunction(name: "trainAccumulateGrad")!)
        let adamPipe = try await dev.makeComputePipelineState(function: lib.makeFunction(name: "adamStep")!)

        let n = min(solve.points.count, 32000)
        var params: [TrainParam] = []
        params.reserveCapacity(n)
        for i in 0..<n {
            let p = solve.points[i]
            params.append(TrainParam(
                pos: p.xyz,
                logitAlpha: -1.1, // ~0.25 alpha init
                logScale: SIMD3<Float>(repeating: -3.4),
                rot: SIMD4<Float>(1, 0, 0, 0),
                color: p.rgb
            ))
        }

        let paramBuf = dev.makeBuffer(bytes: params, length: params.count * MemoryLayout<TrainParam>.stride, options: .storageModeShared)!
        let gradBuf = dev.makeBuffer(length: params.count * 10 * MemoryLayout<Float>.stride, options: .storageModeShared)!
        let adamBuf = dev.makeBuffer(length: params.count * MemoryLayout<AdamState>.stride, options: .storageModePrivate)!
        memset(gradBuf.contents(), 0, gradBuf.length)

        // Preload downscaled training textures (max 256px) for fast on-device GPU training
        let loader = MTKTextureLoader(device: dev)
        var textures: [(cam: SolvedCamera, tex: MTLTexture)] = []
        let stepCam = max(1, solve.cameras.count / 24)
        for idx in stride(from: 0, to: solve.cameras.count, by: stepCam) {
            let cam = solve.cameras[idx]
            if let ui = UIImage(contentsOfFile: cam.imageURL.path),
               let cg = downscale(ui.cgImage, maxSide: 224),
               let tex = try? await loader.newTexture(cgImage: cg, options: [.SRGB: false, .textureUsage: MTLTextureUsage.shaderRead.rawValue]) {
                textures.append((cam, tex))
            }
        }
        guard !textures.isEmpty else {
            throw NSError(domain: "Splatify", code: 21, userInfo: [NSLocalizedDescriptionKey: "No training textures could be loaded."])
        }

        for step in 1...iterations {
            let item = textures[(step - 1) % textures.count]
            let cam = item.cam, tex = item.tex
            let R = cam.R, t = cam.t
            let vm = simd_float4x4(
                SIMD4<Float>(Float(R[0]), Float(R[3]), Float(R[6]), 0),
                SIMD4<Float>(Float(R[1]), Float(R[4]), Float(R[7]), 0),
                SIMD4<Float>(Float(R[2]), Float(R[5]), Float(R[8]), 0),
                SIMD4<Float>(Float(t[0]), Float(t[1]), Float(t[2]), 1)
            )
            let sc = Float(tex.width) / Float(max(1, cam.w))
            var u = TrainFrameUniforms(
                viewMatrix: vm,
                focal: SIMD4<Float>(Float(cam.f) * sc, Float(cam.f) * sc, Float(tex.width) * 0.5, Float(tex.height) * 0.5),
                imgSize: SIMD2<UInt32>(UInt32(tex.width), UInt32(tex.height)),
                splatCount: UInt32(params.count),
                lr: 0.012 * (1.0 - 0.6 * Float(step) / Float(iterations)),
                step: UInt32(step)
            )

            if let cmd = queue.makeCommandBuffer(), let ce = cmd.makeComputeCommandEncoder() {
                ce.setComputePipelineState(gradPipe)
                ce.setBuffer(paramBuf, offset: 0, index: 0)
                ce.setBuffer(gradBuf, offset: 0, index: 1)
                ce.setTexture(tex, index: 0)
                ce.setBytes(&u, length: MemoryLayout<TrainFrameUniforms>.stride, index: 3)
                let tg2 = MTLSize(width: 8, height: 8, depth: 1)
                let g2 = MTLSize(width: tex.width, height: tex.height, depth: 1)
                ce.dispatchThreads(g2, threadsPerThreadgroup: tg2)

                ce.setComputePipelineState(adamPipe)
                ce.setBuffer(paramBuf, offset: 0, index: 0)
                ce.setBuffer(gradBuf, offset: 0, index: 1)
                ce.setBuffer(adamBuf, offset: 0, index: 2)
                ce.setBytes(&u, length: MemoryLayout<TrainFrameUniforms>.stride, index: 3)
                ce.dispatchThreads(MTLSize(width: params.count, height: 1, depth: 1), threadsPerThreadgroup: MTLSize(width: 128, height: 1, depth: 1))
                ce.endEncoding()
                cmd.commit()
                await cmd.completed()
            }

            if step % 20 == 0 || step == iterations {
                let p = 0.52 + 0.38 * Double(step) / Double(iterations)
                progress(p, "Training splats on GPU (\(step)/\(iterations))")
                // Respect thermal state on iPhone
                if ProcessInfo.processInfo.thermalState == .serious || ProcessInfo.processInfo.thermalState == .critical {
                    try await Task.sleep(nanoseconds: 50_000_000)
                }
            }
        }

        let ptr = paramBuf.contents().bindMemory(to: TrainParam.self, capacity: params.count)
        var cloud = GaussianCloud()
        cloud.positions.reserveCapacity(params.count)
        cloud.scales.reserveCapacity(params.count)
        cloud.rotations.reserveCapacity(params.count)
        cloud.colors.reserveCapacity(params.count)
        cloud.opacities.reserveCapacity(params.count)

        for i in 0..<params.count {
            let tp = ptr[i]
            let a = 1.0 / (1.0 + exp(-tp.logitAlpha))
            if a < 0.015 { continue }
            cloud.positions.append(tp.pos)
            cloud.scales.append(SIMD3<Float>(exp(tp.logScale.x), exp(tp.logScale.y), exp(tp.logScale.z)))
            cloud.rotations.append(simd_normalize(tp.rot))
            cloud.colors.append(simd_clamp(tp.color, SIMD3<Float>(repeating: 0), SIMD3<Float>(repeating: 1)))
            cloud.opacities.append(a)
        }
        return cloud
    }

    private static func downscale(_ cg: CGImage?, maxSide: Int) -> CGImage? {
        guard let cg else { return nil }
        let s = min(1.0, Double(maxSide) / Double(max(cg.width, cg.height)))
        let w = max(16, Int((Double(cg.width) * s).rounded()))
        let h = max(16, Int((Double(cg.height) * s).rounded()))
        guard let ctx = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
            space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        ctx.interpolationQuality = .medium
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        return ctx.makeImage()
    }
}
