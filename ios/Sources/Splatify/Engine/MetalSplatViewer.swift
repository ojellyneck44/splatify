import SwiftUI
import MetalKit
import simd

public struct MetalSplatViewer: UIViewRepresentable {
    public let cloud: GaussianCloud
    public let view: ViewJSON
    @Binding public var isAutoOrbit: Bool
    @Binding public var clearView: Float
    @Binding public var orbitSpeed: Float
    @Binding public var resetTrigger: Int

    public init(
        cloud: GaussianCloud,
        view: ViewJSON,
        isAutoOrbit: Binding<Bool>,
        clearView: Binding<Float>,
        orbitSpeed: Binding<Float>,
        resetTrigger: Binding<Int>
    ) {
        self.cloud = cloud
        self.view = view
        self._isAutoOrbit = isAutoOrbit
        self._clearView = clearView
        self._orbitSpeed = orbitSpeed
        self._resetTrigger = resetTrigger
    }

    public func makeCoordinator() -> Coordinator {
        Coordinator(cloud: cloud, view: view, parent: self)
    }

    public func makeUIView(context: Context) -> MTKView {
        let mtk = MTKView()
        mtk.device = MTLCreateSystemDefaultDevice()
        mtk.colorPixelFormat = .bgra8Unorm
        mtk.contentScaleFactor = min(UIScreen.main.scale, 2.0)
        mtk.clearColor = MTLClearColor(red: 0.043, green: 0.039, blue: 0.035, alpha: 1) // #0b0a09
        mtk.isPaused = false
        mtk.enableSetNeedsDisplay = false
        mtk.preferredFramesPerSecond = 60
        mtk.delegate = context.coordinator
        context.coordinator.setup(mtk: mtk)

        let pan = UIPanGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.onPan(_:)))
        pan.minimumNumberOfTouches = 1
        pan.maximumNumberOfTouches = 2
        mtk.addGestureRecognizer(pan)

        let pinch = UIPinchGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.onPinch(_:)))
        mtk.addGestureRecognizer(pinch)

        let dbl = UITapGestureRecognizer(target: context.coordinator, action: #selector(Coordinator.onDoubleTap))
        dbl.numberOfTapsRequired = 2
        mtk.addGestureRecognizer(dbl)

        return mtk
    }

    public func updateUIView(_ uiView: MTKView, context: Context) {
        context.coordinator.parent = self
        if context.coordinator.lastReset != resetTrigger {
            context.coordinator.lastReset = resetTrigger
            context.coordinator.resetOrbit()
        }
        context.coordinator.markDirty()
    }

    @MainActor
    public final class Coordinator: NSObject, MTKViewDelegate {
        struct SplatGPU {
            var pos: (Float, Float, Float)
            var alpha: Float
            var scale: (Float, Float, Float)
            var pad0: Float = 0
            var rot: SIMD4<Float>
            var color: (Float, Float, Float)
            var pad1: Float = 0
        }

        struct SortEntry {
            var key: UInt32
            var index: UInt32
        }

        struct RenderUniforms {
            var viewMatrix: simd_float4x4
            var focal: SIMD4<Float>
            var viewport: SIMD2<Float>
            var nearClip: Float
            var farClip: Float
            var splatCount: UInt32
            var padCount: UInt32
            var svSky: SIMD4<Float>
            var svRing: SIMD4<Float>
            var svEye: SIMD4<Float>
            var svEyePlanar: SIMD4<Float>
        }

        var parent: MetalSplatViewer
        private let cloud: GaussianCloud
        private let view: ViewJSON

        private var device: MTLDevice!
        private var queue: MTLCommandQueue!
        private var keyPipe: MTLComputePipelineState!
        private var histPipe: MTLComputePipelineState!
        private var prefixPipe: MTLComputePipelineState!
        private var scatterPipe: MTLComputePipelineState!
        private var renderPipe: MTLRenderPipelineState!
        private var splatBuf: MTLBuffer?
        private var sortBufA: MTLBuffer?
        private var sortBufB: MTLBuffer?
        private var histBuf: MTLBuffer?
        private var visCountBuf: MTLBuffer?
        private var indirectBuf: MTLBuffer?
        private var maxGroups: Int = 1
        private let inFlight = DispatchSemaphore(value: 2)
        private var lastSortAz: Float = .nan
        private var lastSortEl: Float = .nan
        private var lastSortDist: Float = .nan
        private var lastSortTarget: SIMD3<Float> = .zero
        private var lastSortNear: Float = .nan
        private var skyH: Float = 1e9
        private var ringCenter: SIMD3<Float> = .zero
        private var ringRadius: Float = 0
        private var floorCut: Float = -1e9
        private var lastMoveTime: CFAbsoluteTime = 0
        private var isSharpScale = true
        private var isTouching = false
        private var wasAutoOrbit = false

        // Orbit state (matches viewer-controls.js)
        private var target0: SIMD3<Float>
        private var target: SIMD3<Float>
        private var up: SIMD3<Float>
        private var basisA: SIMD3<Float>
        private var basisB: SIMD3<Float>
        private var dist0: Float
        private var dist: Float
        private var el0: Float
        private var el: Float
        private var az: Float = 0
        private var vaz: Float = 0
        private var vel: Float = 0
        private var lastPanPt: CGPoint = .zero
        private var lastTouchCount: Int = 0
        private var lastPinchScale: CGFloat = 1
        private var dirty = true
        var lastReset = 0

        init(cloud: GaussianCloud, view: ViewJSON, parent: MetalSplatViewer) {
            self.cloud = cloud
            self.view = view
            self.parent = parent

            let t = view.target.count >= 3 ? SIMD3<Float>(Float(view.target[0]), Float(view.target[1]), Float(view.target[2])) : .zero
            let e = view.eye.count >= 3 ? SIMD3<Float>(Float(view.eye[0]), Float(view.eye[1]), Float(view.eye[2])) : SIMD3<Float>(0, 0, 2)
            let rawU = view.up.count >= 3 ? SIMD3<Float>(Float(view.up[0]), Float(view.up[1]), Float(view.up[2])) : SIMD3<Float>(0, 1, 0)
            let u = simd_length(rawU) > 1e-5 ? simd_normalize(rawU) : SIMD3<Float>(0, 1, 0)
            let toEye = e - t
            let d = max(0.3, simd_length(toEye))
            let proj = toEye - u * simd_dot(toEye, u)
            let a = simd_length(proj) > 1e-5 ? simd_normalize(proj) : simd_normalize(simd_cross(u, SIMD3<Float>(1, 0, 0)))
            let b = simd_normalize(simd_cross(u, a))
            let elevation = asin(min(1, max(-1, simd_dot(toEye, u) / d)))

            self.target0 = t
            self.target = t
            self.up = u
            self.basisA = a
            self.basisB = b
            self.dist0 = d
            self.dist = d
            self.el0 = elevation
            self.el = elevation

            // Exact skyHeight, walkRing, and svFloor from public/js/viewer-controls.js
            let camCenters: [SIMD3<Float>] = (view.cams ?? []).compactMap { cam in
                guard cam.R.count >= 9, cam.t.count >= 3 else { return nil }
                let rx = -(Float(cam.R[0] * cam.t[0] + cam.R[3] * cam.t[1] + cam.R[6] * cam.t[2]))
                let ry = -(Float(cam.R[1] * cam.t[0] + cam.R[4] * cam.t[1] + cam.R[7] * cam.t[2]))
                let rz = -(Float(cam.R[2] * cam.t[0] + cam.R[5] * cam.t[1] + cam.R[8] * cam.t[2]))
                return SIMD3<Float>(rx, ry, rz)
            }
            if let explicitSky = view.sky {
                self.skyH = Float(explicitSky)
            } else if let box = view.box, box.c.count >= 3, let top = box.top {
                let bc = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
                let camHs = camCenters.map { simd_dot($0, u) }.sorted()
                let q75 = camHs.isEmpty ? -Float.infinity : camHs[Int((0.75 * Double(camHs.count - 1)).rounded())]
                self.skyH = max(simd_dot(bc, u) + Float(top), q75)
            } else if !camCenters.isEmpty {
                self.skyH = camCenters.map { simd_dot($0, u) }.max() ?? 1e9
            }
            if camCenters.count >= 4 {
                let rc = camCenters.reduce(.zero, +) / Float(camCenters.count)
                var rr: Float = 0
                for p in camCenters {
                    let dp = p - rc
                    let hp = simd_dot(dp, u)
                    rr = max(rr, simd_length(dp - u * hp))
                }
                self.ringCenter = rc
                self.ringRadius = rr
            }
            if view.room != true, let box = view.box, box.c.count >= 3, let fl = box.floor, let tp = box.top {
                let bc = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
                self.floorCut = simd_dot(bc, u) + Float(fl + 0.1 * (tp - fl))
            }
        }

        func markDirty() { dirty = true }

        func resetOrbit() {
            target = target0
            az = 0
            el = el0
            dist = dist0
            vaz = 0
            vel = 0
            dirty = true
        }

        func setup(mtk: MTKView) {
            guard let dev = mtk.device, let q = dev.makeCommandQueue() else { return }
            self.device = dev
            self.queue = q

            do {
                let lib: MTLLibrary
                if let url = Bundle.module.url(forResource: "ViewerShaders", withExtension: "txt"),
                   let src = try? String(contentsOf: url, encoding: .utf8) {
                    lib = try dev.makeLibrary(source: src, options: nil)
                } else {
                    lib = try dev.makeDefaultLibrary(bundle: Bundle.module)
                }

                guard let keyFn = lib.makeFunction(name: "computeDepthKeys"),
                      let histFn = lib.makeFunction(name: "radixHistogram"),
                      let prefixFn = lib.makeFunction(name: "radixPrefixSum"),
                      let scatterFn = lib.makeFunction(name: "radixScatter"),
                      let vertFn = lib.makeFunction(name: "splatVertex"),
                      let fragFn = lib.makeFunction(name: "splatFragment") else {
                    return
                }

                keyPipe = try dev.makeComputePipelineState(function: keyFn)
                histPipe = try dev.makeComputePipelineState(function: histFn)
                prefixPipe = try dev.makeComputePipelineState(function: prefixFn)
                scatterPipe = try dev.makeComputePipelineState(function: scatterFn)

                let rp = MTLRenderPipelineDescriptor()
                rp.vertexFunction = vertFn
                rp.fragmentFunction = fragFn
                rp.colorAttachments[0].pixelFormat = mtk.colorPixelFormat
                rp.colorAttachments[0].isBlendingEnabled = true
                rp.colorAttachments[0].rgbBlendOperation = .add
                rp.colorAttachments[0].alphaBlendOperation = .add
                rp.colorAttachments[0].sourceRGBBlendFactor = .one
                rp.colorAttachments[0].destinationRGBBlendFactor = .oneMinusSourceAlpha
                rp.colorAttachments[0].sourceAlphaBlendFactor = .one
                rp.colorAttachments[0].destinationAlphaBlendFactor = .oneMinusSourceAlpha
                renderPipe = try dev.makeRenderPipelineState(descriptor: rp)
            } catch {
                print("MetalSplatViewer setup error:", error)
                return
            }

            let n = cloud.count
            guard n > 0 else { return }
            maxGroups = max(1, (n + 255) / 256)

            var gpuSplats = [SplatGPU]()
            gpuSplats.reserveCapacity(n)
            for i in 0..<n {
                let p = cloud.positions[i]
                let s = cloud.scales[i]
                let c = cloud.colors[i]
                gpuSplats.append(SplatGPU(
                    pos: (p.x, p.y, p.z),
                    alpha: cloud.opacities[i],
                    scale: (s.x, s.y, s.z),
                    rot: cloud.rotations[i],
                    color: (c.x, c.y, c.z)
                ))
            }
            splatBuf = dev.makeBuffer(bytes: gpuSplats, length: gpuSplats.count * MemoryLayout<SplatGPU>.stride, options: .storageModeShared)
            sortBufA = dev.makeBuffer(length: n * MemoryLayout<SortEntry>.stride, options: .storageModePrivate)
            sortBufB = dev.makeBuffer(length: n * MemoryLayout<SortEntry>.stride, options: .storageModePrivate)
            histBuf = dev.makeBuffer(length: maxGroups * 16 * MemoryLayout<UInt32>.stride, options: .storageModePrivate)
            visCountBuf = dev.makeBuffer(length: 4, options: .storageModePrivate)
            indirectBuf = dev.makeBuffer(length: 16, options: .storageModePrivate)
        }

        @objc func onPan(_ g: UIPanGestureRecognizer) {
            let pt = g.location(in: g.view)
            let touches = g.numberOfTouches
            if g.state == .began || touches != lastTouchCount {
                if g.state == .began {
                    isTouching = true
                    wasAutoOrbit = parent.isAutoOrbit
                    if parent.isAutoOrbit { parent.isAutoOrbit = false }
                }
                lastPanPt = pt
                lastTouchCount = touches
                vaz = 0; vel = 0
                return
            }
            if g.state == .ended || g.state == .cancelled {
                lastTouchCount = 0
                isTouching = false
                if wasAutoOrbit { parent.isAutoOrbit = true }
                wasAutoOrbit = false
                return
            }
            let dx = Float(pt.x - lastPanPt.x)
            let dy = Float(pt.y - lastPanPt.y)
            lastPanPt = pt
            if touches >= 2 {
                let scale = dist * 0.0022
                let cam = currentCamera()
                target -= cam.right * (dx * scale) + cam.down * (dy * scale)
            } else {
                vaz = -dx * 0.006
                vel = dy * 0.006
                az += vaz
                el = min(1.55, max(-1.55, el + vel))
                vaz *= 0.5; vel *= 0.5
            }
            dirty = true
            lastMoveTime = CFAbsoluteTimeGetCurrent()
        }

        @objc func onPinch(_ g: UIPinchGestureRecognizer) {
            if g.state == .began {
                isTouching = true
                if !wasAutoOrbit { wasAutoOrbit = parent.isAutoOrbit }
                if parent.isAutoOrbit { parent.isAutoOrbit = false }
                lastPinchScale = g.scale
                return
            }
            if g.state == .ended || g.state == .cancelled {
                isTouching = false
                if wasAutoOrbit { parent.isAutoOrbit = true }
                wasAutoOrbit = false
                return
            }
            let ratio = Float(lastPinchScale / max(0.01, g.scale))
            lastPinchScale = g.scale
            dist = min(dist0 * 6, max(dist0 * 0.04, dist * ratio))
            dirty = true
            lastMoveTime = CFAbsoluteTimeGetCurrent()
        }

        @objc func onDoubleTap() {
            resetOrbit()
        }

        private func currentCamera() -> (pos: SIMD3<Float>, right: SIMD3<Float>, down: SIMD3<Float>, fwd: SIMD3<Float>, viewMatrix: simd_float4x4) {
            let ce = cos(el)
            let pos = target
                + basisA * (cos(az) * ce * dist)
                + basisB * (sin(az) * ce * dist)
                + up * (sin(el) * dist)
            let fwd = simd_normalize(target - pos)
            let right = simd_normalize(simd_cross(fwd, up))
            let down = simd_cross(fwd, right)
            let col0 = SIMD4<Float>(right.x, down.x, fwd.x, 0)
            let col1 = SIMD4<Float>(right.y, down.y, fwd.y, 0)
            let col2 = SIMD4<Float>(right.z, down.z, fwd.z, 0)
            let col3 = SIMD4<Float>(-simd_dot(right, pos), -simd_dot(down, pos), -simd_dot(fwd, pos), 1)
            return (pos, right, down, fwd, simd_float4x4(col0, col1, col2, col3))
        }

        public func mtkView(_ view: MTKView, drawableSizeWillChange size: CGSize) {
            dirty = true
        }

        public func draw(in mtk: MTKView) {
            if !isTouching && parent.isAutoOrbit {
                az += parent.orbitSpeed * 0.016
                dirty = true
                lastMoveTime = CFAbsoluteTimeGetCurrent()
            } else if !isTouching && (abs(vaz) > 1e-4 || abs(vel) > 1e-4) {
                az += vaz
                el = min(1.55, max(-1.55, el + vel))
                vaz *= 0.88
                vel *= 0.88
                dirty = true
                lastMoveTime = CFAbsoluteTimeGetCurrent()
            }

            // Adaptive scale (matches viewer.js: lower pixel ratio while moving, crisp 2x when still)
            let moving = isTouching || (CFAbsoluteTimeGetCurrent() - lastMoveTime) < 0.25
            let targetScale: CGFloat = moving ? 1.0 : min(UIScreen.main.scale, 2.0)
            if abs(mtk.contentScaleFactor - targetScale) > 0.05 {
                mtk.contentScaleFactor = targetScale
                isSharpScale = !moving
                dirty = true
            } else if !moving && !isSharpScale {
                isSharpScale = true
                dirty = true
            }

            guard dirty,
                  let keyPipe, let histPipe, let prefixPipe, let scatterPipe, let renderPipe,
                  let splatBuf, let sortBufA, let sortBufB, let histBuf, let visCountBuf, let indirectBuf,
                  inFlight.wait(timeout: .now()) == .success else { return }

            guard let drawable = mtk.currentDrawable,
                  let rpd = mtk.currentRenderPassDescriptor,
                  let cmd = queue.makeCommandBuffer() else {
                inFlight.signal()
                return
            }
            dirty = false

            let w = Float(mtk.drawableSize.width)
            let h = Float(mtk.drawableSize.height)
            guard w > 0, h > 0 else {
                inFlight.signal()
                return
            }
            let cam = currentCamera()
            let fovY: Float = 52 * .pi / 180
            let fy = (h * 0.5) / tan(fovY * 0.5)
            let near = max(dist0 / 300, dist * (view.room == true ? min(parent.clearView, 0.12) : parent.clearView))
            let eyeH = simd_dot(cam.pos, up)
            let eyeOff = cam.pos - ringCenter
            let eyePlanar = eyeOff - up * simd_dot(eyeOff, up)
            var uniforms = RenderUniforms(
                viewMatrix: cam.viewMatrix,
                focal: SIMD4<Float>(fy, fy, w * 0.5, h * 0.5),
                viewport: SIMD2<Float>(w, h),
                nearClip: near,
                farClip: dist0 * 80,
                splatCount: UInt32(cloud.count),
                padCount: UInt32(cloud.count),
                svSky: SIMD4<Float>(up.x, up.y, up.z, skyH),
                svRing: SIMD4<Float>(ringCenter.x, ringCenter.y, ringCenter.z, ringRadius),
                svEye: SIMD4<Float>(cam.pos.x, cam.pos.y, cam.pos.z, eyeH),
                svEyePlanar: SIMD4<Float>(eyePlanar.x, eyePlanar.y, eyePlanar.z, floorCut)
            )

            let needSort = lastSortAz.isNaN
                || abs(az - lastSortAz) > 0.045
                || abs(el - lastSortEl) > 0.045
                || abs(dist - lastSortDist) > dist * 0.05
                || simd_distance(target, lastSortTarget) > dist * 0.04
                || abs(near - lastSortNear) > 0.025

            // 1. Frustum cull + 4-pass 4-bit GPU Radix Sort (only when camera moved meaningfully)
            if needSort {
                lastSortAz = az
                lastSortEl = el
                lastSortDist = dist
                lastSortTarget = target
                lastSortNear = near

                if let blit = cmd.makeBlitCommandEncoder() {
                    blit.fill(buffer: visCountBuf, range: 0..<4, value: 0)
                    blit.endEncoding()
                }
                if let ce = cmd.makeComputeCommandEncoder() {
                    let tg = MTLSize(width: 256, height: 1, depth: 1)
                    let groups = MTLSize(width: maxGroups, height: 1, depth: 1)

                    ce.setComputePipelineState(keyPipe)
                    ce.setBuffer(splatBuf, offset: 0, index: 0)
                    ce.setBuffer(sortBufA, offset: 0, index: 1)
                    ce.setBuffer(visCountBuf, offset: 0, index: 2)
                    ce.setBytes(&uniforms, length: MemoryLayout<RenderUniforms>.stride, index: 3)
                    ce.dispatchThreadgroups(groups, threadsPerThreadgroup: tg)

                    for pass in 0..<4 {
                        var shift = UInt32(pass * 4)
                        let src = (pass % 2 == 0) ? sortBufA : sortBufB
                        let dst = (pass % 2 == 0) ? sortBufB : sortBufA

                        ce.setComputePipelineState(histPipe)
                        ce.setBuffer(src, offset: 0, index: 0)
                        ce.setBuffer(histBuf, offset: 0, index: 1)
                        ce.setBuffer(visCountBuf, offset: 0, index: 2)
                        ce.setBytes(&shift, length: 4, index: 3)
                        ce.dispatchThreadgroups(groups, threadsPerThreadgroup: tg)

                        ce.setComputePipelineState(prefixPipe)
                        ce.setBuffer(histBuf, offset: 0, index: 0)
                        ce.setBuffer(visCountBuf, offset: 0, index: 1)
                        ce.setBuffer(indirectBuf, offset: 0, index: 2)
                        ce.dispatchThreadgroups(MTLSize(width: 1, height: 1, depth: 1), threadsPerThreadgroup: MTLSize(width: 16, height: 1, depth: 1))

                        ce.setComputePipelineState(scatterPipe)
                        ce.setBuffer(src, offset: 0, index: 0)
                        ce.setBuffer(dst, offset: 0, index: 1)
                        ce.setBuffer(histBuf, offset: 0, index: 2)
                        ce.setBuffer(visCountBuf, offset: 0, index: 3)
                        ce.setBytes(&shift, length: 4, index: 4)
                        ce.dispatchThreadgroups(groups, threadsPerThreadgroup: tg)
                    }
                    ce.endEncoding()
                }
            }

            // 2. Alpha-blended Gaussian quad pass (indirect draw of visible splats only)
            if let re = cmd.makeRenderCommandEncoder(descriptor: rpd) {
                re.setRenderPipelineState(renderPipe)
                re.setVertexBuffer(splatBuf, offset: 0, index: 0)
                re.setVertexBuffer(sortBufA, offset: 0, index: 1)
                re.setVertexBytes(&uniforms, length: MemoryLayout<RenderUniforms>.stride, index: 2)
                re.drawPrimitives(type: .triangle, indirectBuffer: indirectBuf, indirectBufferOffset: 0)
                re.endEncoding()
            }

            let sem = inFlight
            cmd.addCompletedHandler { _ in sem.signal() }
            cmd.present(drawable)
            cmd.commit()
        }
    }
}
