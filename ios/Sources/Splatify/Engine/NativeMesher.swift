import Foundation
import Metal
import SceneKit
import simd

public struct GeneratedMesh: Sendable {
    public var positions: [SIMD3<Float>]
    public var normals: [SIMD3<Float>]
    public var colors: [SIMD3<Float>]
    public var indices: [UInt32]
}

public enum NativeMesher {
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

    struct RenderMap {
        let R: [Float] // 9
        let t: [Float] // 3
        let fx: Float
        let fy: Float
        let cx: Float
        let cy: Float
        let w: Int
        let h: Int
        var depth: [Float]
        var rgb: [SIMD3<Float>]
    }

    /// 1:1 Swift + Metal GPU port of public/js/mesh.js `tsdfMesh` + `placeMesh`.
    public static func extract(
        cloud: GaussianCloud,
        view: ViewJSON,
        wholeScene: Bool,
        targetHeightMM: Float = 100,
        thicken: Bool = false,
        res: Int = 180
    ) -> GeneratedMesh {
        guard cloud.count > 0 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        let upVec: SIMD3<Float> = {
            let u = view.up.count >= 3 ? SIMD3<Float>(Float(view.up[0]), Float(view.up[1]), Float(view.up[2])) : SIMD3<Float>(0, -1, 0)
            let l = simd_length(u)
            return l > 1e-5 ? (u / l) : SIMD3<Float>(0, -1, 0)
        }()

        // 1. Build camera list (view.cams, or ringCams fallback)
        var cams: [ViewCam] = view.cams ?? []
        if cams.count < 8 {
            cams = makeRingCams(view: view, up: upVec, count: 36)
        }

        // 2. Subject box + floor/feet isolation (matching tsdfMesh in mesh.js)
        var feetBox: ViewBox? = wholeScene ? nil : view.box
        var floorCut: Float = -Float.infinity
        var nearFloor: Float = -Float.infinity
        var floorRGB: [SIMD3<Float>]? = nil

        if let box = feetBox, box.c.count >= 3, let fl = box.floor, let tp = box.top, tp > fl {
            let H = Float(tp - fl)
            let bc = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
            let bu = box.up.count >= 3 ? simd_normalize(SIMD3<Float>(Float(box.up[0]), Float(box.up[1]), Float(box.up[2]))) : upVec
            floorCut = Float(fl) + 0.006 * H
            nearFloor = Float(fl) + 0.03 * H

            var rows: [Int] = []
            for i in 0..<cloud.count where cloud.opacities[i] >= 0.3 {
                let v = cloud.positions[i] - bc
                let h = simd_dot(v, bu)
                if abs(h - Float(fl)) > 0.02 * H { continue }
                let r = simd_length(v - bu * h)
                if r > Float(box.r) && r < 2.0 * Float(box.r) { rows.append(i) }
            }
            if rows.count >= 50 {
                let step = max(1, rows.count / 1500)
                let pick = stride(from: 0, to: rows.count, by: step).map { rows[$0] }
                var centers = (0..<6).map { k -> SIMD3<Float> in
                    let idx = pick[min(pick.count - 1, (k * pick.count) / 6)]
                    return cloud.colors[idx]
                }
                for _ in 0..<6 {
                    var sums = [SIMD3<Float>](repeating: .zero, count: 6)
                    var cnts = [Int](repeating: 0, count: 6)
                    for idx in pick {
                        let col = cloud.colors[idx]
                        var best = 0, bestD: Float = .infinity
                        for k in 0..<6 {
                            let d = simd_length_squared(col - centers[k])
                            if d < bestD { bestD = d; best = k }
                        }
                        sums[best] += col; cnts[best] += 1
                    }
                    for k in 0..<6 where cnts[k] > 0 { centers[k] = sums[k] / Float(cnts[k]) }
                }
                floorRGB = centers
            }

            var expanded = box
            expanded.floor = Double(floorCut)
            expanded.r = max(box.r, Double(0.5 * H))
            expanded.top = tp + Double(0.08 * H)
            feetBox = expanded
        } else if let box = feetBox, let tp = box.top {
            let H = Float(tp - (box.floor ?? (tp - 2 * box.r)))
            var expanded = box
            expanded.r = max(box.r, Double(0.5 * H))
            expanded.top = tp + Double(0.08 * H)
            feetBox = expanded
        }

        let boxCenter = feetBox.flatMap { $0.c.count >= 3 ? SIMD3<Float>(Float($0.c[0]), Float($0.c[1]), Float($0.c[2])) : nil } ?? .zero
        let boxUp = feetBox.flatMap { $0.up.count >= 3 ? simd_normalize(SIMD3<Float>(Float($0.up[0]), Float($0.up[1]), Float($0.up[2]))) : nil } ?? upVec
        let boxR2 = feetBox.map { Float($0.r * $0.r) } ?? Float.infinity
        let boxFloor = feetBox?.floor.map { Float($0) }
        let boxTop = feetBox?.top.map { Float($0) } ?? Float.infinity

        @inline(__always)
        func inside(_ p: SIMD3<Float>) -> Bool {
            guard feetBox != nil else { return true }
            let v = p - boxCenter
            let h = simd_dot(v, boxUp)
            if h > boxTop { return false }
            if let bf = boxFloor, h < bf { return false }
            return simd_length_squared(v - boxUp * h) <= boxR2
        }

        // Select splats (ids) & solid splats for bounds
        var ids: [Int] = []
        ids.reserveCapacity(cloud.count / 2)
        for i in 0..<cloud.count {
            if cloud.opacities[i] <= 0.02 { continue }
            let p = cloud.positions[i]
            if !inside(p) { continue }
            if let floorRGB, nearFloor.isFinite {
                let h = simd_dot(p - boxCenter, boxUp)
                if h < nearFloor {
                    let col = cloud.colors[i]
                    if floorRGB.contains(where: { simd_length($0 - col) < 0.1 }) { continue }
                }
            }
            ids.append(i)
        }
        guard ids.count >= 50 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        var sceneIds = ids
        if wholeScene && !cams.isEmpty {
            let cs: [SIMD3<Float>] = cams.compactMap { c in
                guard c.R.count >= 9, c.t.count >= 3 else { return nil }
                return SIMD3<Float>(
                    -Float(c.R[0]*c.t[0] + c.R[3]*c.t[1] + c.R[6]*c.t[2]),
                    -Float(c.R[1]*c.t[0] + c.R[4]*c.t[1] + c.R[7]*c.t[2]),
                    -Float(c.R[2]*c.t[0] + c.R[5]*c.t[1] + c.R[8]*c.t[2])
                )
            }
            if !cs.isEmpty {
                let cm = cs.reduce(.zero, +) / Float(cs.count)
                let dists = cs.map { simd_length($0 - cm) }.sorted()
                let cr = max(1e-3, dists[min(dists.count - 1, Int(0.9 * Double(dists.count)))])
                let near = ids.filter { simd_length(cloud.positions[$0] - cm) <= 2.5 * cr }
                if near.count >= 200 { sceneIds = near }
            }
        }

        let solid = sceneIds.filter { cloud.opacities[$0] > 0.3 }
        guard solid.count >= 50 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        func pct(_ axis: Int, _ q: Double) -> Float {
            var vals = [Float]()
            vals.reserveCapacity(solid.count)
            for idx in solid {
                let p = cloud.positions[idx]
                vals.append(axis == 0 ? p.x : (axis == 1 ? p.y : p.z))
            }
            vals.sort()
            return vals[min(vals.count - 1, max(0, Int(floor(q * Double(vals.count)))))]
        }

        let qLo = wholeScene ? 0.03 : 0.01
        let qHi = wholeScene ? 0.97 : 0.99
        var lo = SIMD3<Float>(pct(0, qLo), pct(1, qLo), pct(2, qLo))
        var hi = SIMD3<Float>(pct(0, qHi), pct(1, qHi), pct(2, qHi))

        // 3. Render depth + RGB maps from 32 windowed filming cameras on Metal GPU
        let imgW = 384
        let viewsCount = 32
        let corners = (0..<8).map { c in
            SIMD3<Float>((c & 1) != 0 ? hi.x : lo.x, (c & 2) != 0 ? hi.y : lo.y, (c & 4) != 0 ? hi.z : lo.z)
        }
        let windowedCams = cams.compactMap { c -> RenderMap? in
            if wholeScene {
                let k = Float(imgW) / Float(max(c.w, c.h))
                return RenderMap(
                    R: c.R.map(Float.init), t: c.t.map(Float.init),
                    fx: Float(c.f) * k, fy: Float(c.fy ?? c.f) * k,
                    cx: Float(c.cx ?? Double(c.w) * 0.5) * k, cy: Float(c.cy ?? Double(c.h) * 0.5) * k,
                    w: max(16, Int(ceil(Double(c.w) * Double(k)))),
                    h: max(16, Int(ceil(Double(c.h) * Double(k)))),
                    depth: [], rgb: []
                )
            }
            return windowCam(c, corners: corners, imgW: imgW)
        }
        let pick: [RenderMap]
        if windowedCams.count <= viewsCount {
            pick = windowedCams
        } else {
            pick = (0..<viewsCount).map { k in
                windowedCams[Int((Double(k) * Double(windowedCams.count - 1) / Double(viewsCount - 1)).rounded())]
            }
        }
        guard pick.count >= 4, var maps = renderMapsMetal(cloud: cloud, ids: sceneIds, cams: pick) else {
            return GeneratedMesh(positions: [], normals: [], colors: [], indices: [])
        }

        // Median filter depth maps (clean = 1 -> 3x3 median, matches mesh.js clean noise removal)
        for mIdx in 0..<maps.count {
            let w = maps[mIdx].w, h = maps[mIdx].h
            let d = maps[mIdx].depth
            var out = [Float](repeating: 0, count: w * h)
            var nb = [Float]()
            nb.reserveCapacity(9)
            for y in 0..<h {
                for x in 0..<w {
                    nb.removeAll(keepingCapacity: true)
                    for j in max(0, y - 1)...min(h - 1, y + 1) {
                        for i in max(0, x - 1)...min(w - 1, x + 1) {
                            let v = d[j * w + i]
                            if v > 0 { nb.append(v) }
                        }
                    }
                    if nb.count >= 5 {
                        nb.sort()
                        out[y * w + x] = nb[nb.count >> 1]
                    }
                }
            }
            maps[mIdx].depth = out
        }

        // 4. TSDF Integration (exact tsdfMesh in mesh.js)
        let ext0 = max(hi.x - lo.x, max(hi.y - lo.y, hi.z - lo.z))
        let h = max(1e-5, 1.2 * ext0 / Float(res))
        let tau = 3.0 * h
        let pad = 0.1 * ext0 + 3.0 * h
        lo -= SIMD3<Float>(repeating: pad)
        hi += SIMD3<Float>(repeating: pad)

        let NX = Int(ceil((hi.x - lo.x) / h)) + 1
        let NY = Int(ceil((hi.y - lo.y) / h)) + 1
        let NZ = Int(ceil((hi.z - lo.z) / h)) + 1
        let NXY = NX * NY
        let total = NX * NY * NZ

        var field = [Float](repeating: -tau, count: total)
        var seenThrough = [UInt8](repeating: 0, count: total)

        for zi in 0..<NZ {
            let Z = lo.z + Float(zi) * h
            for yi in 0..<NY {
                let Y = lo.y + Float(yi) * h
                let row = zi * NXY + yi * NX
                for xi in 0..<NX {
                    let X = lo.x + Float(xi) * h
                    let edge = wholeScene && (xi == 0 || yi == 0 || zi == 0 || xi == NX - 1 || yi == NY - 1 || zi == NZ - 1)
                    if edge { field[row + xi] = -tau; continue }

                    var sum: Float = 0
                    var wsum: Float = 0
                    var hidden = 0
                    var clear = 0

                    if wholeScene || inside(SIMD3<Float>(X, Y, Z)) {
                        for m in maps {
                            let R = m.R, t = m.t
                            let z = R[6] * X + R[7] * Y + R[8] * Z + t[2]
                            if z < 1e-3 { continue }
                            let u = Int(m.fx * (R[0] * X + R[1] * Y + R[2] * Z + t[0]) / z + m.cx)
                            let v = Int(m.fy * (R[3] * X + R[4] * Y + R[5] * Z + t[1]) / z + m.cy)
                            if u < 0 || v < 0 || u >= m.w || v >= m.h { continue }
                            let d = m.depth[v * m.w + u]
                            if d == 0 { sum += tau; wsum += 1; clear += 1; continue }
                            let sdf = d - z
                            if sdf < -tau { hidden += 1; continue }
                            sum += min(sdf, tau)
                            wsum += 1
                        }
                    }
                    field[row + xi] = wsum > 0 ? (-sum / wsum) : (hidden > 0 ? tau : -tau)
                    seenThrough[row + xi] = UInt8(min(255, clear))
                }
            }
        }

        // 5. Morphological close (close = 2, or 3 when thicken is on) + seenThrough carving
        let closeR = thicken ? 3 : 2
        var ball: [Int] = []
        for k in -closeR...closeR {
            for j in -closeR...closeR {
                for i in -closeR...closeR {
                    if Float(i * i + j * j + k * k) <= Float(closeR * closeR) + 0.5 {
                        ball.append(i + j * NX + k * NXY)
                    }
                }
            }
        }
        // Dilate (max), then Erode (min)
        for isMax in [true, false] {
            let src = field
            for zi in closeR..<(NZ - closeR) {
                for yi in closeR..<(NY - closeR) {
                    let row = zi * NXY + yi * NX
                    for xi in closeR..<(NX - closeR) {
                        let c = row + xi
                        var v = src[c]
                        if isMax {
                            for o in ball { v = max(v, src[c + o]) }
                        } else {
                            for o in ball { v = min(v, src[c + o]) }
                        }
                        field[c] = v
                    }
                }
            }
        }
        for c in 0..<field.count where seenThrough[c] >= 2 && field[c] > 0 {
            field[c] = -tau
        }

        // 6. Surface Nets at iso = 0
        let nX1 = NX - 1, nY1 = NY - 1, nZ1 = NZ - 1
        var cellVert = [Int32](repeating: -1, count: total)
        var positions: [SIMD3<Float>] = []
        let cornersIdx: [(Int, Int, Int)] = [
            (0,0,0), (1,0,0), (0,1,0), (1,1,0),
            (0,0,1), (1,0,1), (0,1,1), (1,1,1)
        ]
        let edges: [(Int, Int)] = [
            (0,1), (2,3), (4,5), (6,7),
            (0,2), (1,3), (4,6), (5,7),
            (0,4), (1,5), (2,6), (3,7)
        ]

        for z in 0..<nZ1 {
            for y in 0..<nY1 {
                for x in 0..<nX1 {
                    let base = z * NXY + y * NX + x
                    var mask = 0
                    var vals = [Float](repeating: 0, count: 8)
                    for c in 0..<8 {
                        let v = field[base + cornersIdx[c].0 + cornersIdx[c].1 * NX + cornersIdx[c].2 * NXY]
                        vals[c] = v
                        if v >= 0 { mask |= (1 << c) }
                    }
                    if mask == 0 || mask == 255 { continue }
                    var sum = SIMD3<Float>(0, 0, 0)
                    var hits: Float = 0
                    for (ea, eb) in edges {
                        let va = vals[ea], vb = vals[eb]
                        if (va >= 0) != (vb >= 0) {
                            let t = va / (va - vb)
                            let pa = SIMD3<Float>(Float(cornersIdx[ea].0), Float(cornersIdx[ea].1), Float(cornersIdx[ea].2))
                            let pb = SIMD3<Float>(Float(cornersIdx[eb].0), Float(cornersIdx[eb].1), Float(cornersIdx[eb].2))
                            sum += pa + (pb - pa) * t
                            hits += 1
                        }
                    }
                    guard hits > 0 else { continue }
                    cellVert[base] = Int32(positions.count)
                    positions.append(lo + (SIMD3<Float>(Float(x), Float(y), Float(z)) + sum / hits) * h)
                }
            }
        }

        var indices: [UInt32] = []
        func emitQuad(_ a: Int32, _ b: Int32, _ c: Int32, _ d: Int32, flip: Bool) {
            guard a >= 0, b >= 0, c >= 0, d >= 0 else { return }
            let ua = UInt32(a), ub = UInt32(b), uc = UInt32(c), ud = UInt32(d)
            if flip { indices.append(contentsOf: [ua, uc, ub, ua, ud, uc]) }
            else { indices.append(contentsOf: [ua, ub, uc, ua, uc, ud]) }
        }
        for z in 1..<nZ1 {
            for y in 1..<nY1 {
                for x in 1..<nX1 {
                    let base = z * NXY + y * NX + x
                    let v0 = field[base] >= 0
                    if (field[base + 1] >= 0) != v0 { emitQuad(cellVert[base - NX - NXY], cellVert[base - NXY], cellVert[base], cellVert[base - NX], flip: !v0) }
                    if (field[base + NX] >= 0) != v0 { emitQuad(cellVert[base - 1 - NXY], cellVert[base - 1], cellVert[base], cellVert[base - NXY], flip: !v0) }
                    if (field[base + NXY] >= 0) != v0 { emitQuad(cellVert[base - 1 - NX], cellVert[base - NX], cellVert[base], cellVert[base - 1], flip: !v0) }
                }
            }
        }

        guard !positions.isEmpty, !indices.isEmpty else {
            return GeneratedMesh(positions: [], normals: [], colors: [], indices: [])
        }

        // 7. Keep largest edge-manifold connected component + 10 passes of Taubin smoothing
        (positions, indices) = largestPieceManifold(positions: positions, indices: indices)
        var nbrSum = [SIMD3<Float>](repeating: .zero, count: positions.count)
        var nbrCnt = [Int](repeating: 0, count: positions.count)
        func smoothPass(_ factor: Float) {
            for i in 0..<positions.count { nbrSum[i] = .zero; nbrCnt[i] = 0 }
            for t in stride(from: 0, to: indices.count, by: 3) {
                let a = Int(indices[t]), b = Int(indices[t + 1]), c = Int(indices[t + 2])
                nbrSum[a] += positions[b] + positions[c]; nbrCnt[a] += 2
                nbrSum[b] += positions[a] + positions[c]; nbrCnt[b] += 2
                nbrSum[c] += positions[a] + positions[b]; nbrCnt[c] += 2
            }
            for i in 0..<positions.count where nbrCnt[i] > 0 {
                positions[i] += (nbrSum[i] / Float(nbrCnt[i]) - positions[i]) * factor
            }
        }
        for _ in 0..<10 { smoothPass(0.5); smoothPass(-0.53) }

        // 8. Projective vertex coloring from the rendered Metal RGB+depth maps (within 2 * h of surface)
        var colors = [SIMD3<Float>](repeating: SIMD3(0.5, 0.5, 0.5), count: positions.count)
        for i in 0..<positions.count {
            let P = positions[i]
            var cSum = SIMD3<Float>.zero
            var cnt: Float = 0
            for m in maps {
                let R = m.R, t = m.t
                let z = R[6] * P.x + R[7] * P.y + R[8] * P.z + t[2]
                if z < 1e-3 { continue }
                let u = Int(m.fx * (R[0] * P.x + R[1] * P.y + R[2] * P.z + t[0]) / z + m.cx)
                let v = Int(m.fy * (R[3] * P.x + R[4] * P.y + R[5] * P.z + t[1]) / z + m.cy)
                if u < 0 || v < 0 || u >= m.w || v >= m.h { continue }
                let q = v * m.w + u
                let d = m.depth[q]
                if d == 0 || abs(d - z) > 2.0 * h { continue }
                cSum += m.rgb[q]
                cnt += 1
            }
            if cnt > 0 { colors[i] = simd_clamp(cSum / cnt, SIMD3(repeating: 0), SIMD3(repeating: 1)) }
        }

        // 9. placeMesh: rotate `upVec` -> (0, 1, 0), center, and scale to targetHeightMM
        let targetUp = SIMD3<Float>(0, 1, 0)
        let rotQ = simd_quatf(from: upVec, to: targetUp)
        for i in 0..<positions.count { positions[i] = rotQ.act(positions[i]) }
        var mLo = SIMD3<Float>(repeating: .infinity), mHi = SIMD3<Float>(repeating: -.infinity)
        for p in positions { mLo = simd_min(mLo, p); mHi = simd_max(mHi, p) }
        let mCenter = (mLo + mHi) * 0.5
        let scaleM = (targetHeightMM * 0.001) / max(1e-4, mHi.y - mLo.y)
        for i in 0..<positions.count { positions[i] = (positions[i] - mCenter) * scaleM }

        // Ensure outward winding via signed volume
        var vol: Double = 0
        for t in stride(from: 0, to: indices.count, by: 3) {
            let a = positions[Int(indices[t])], b = positions[Int(indices[t + 1])], c = positions[Int(indices[t + 2])]
            vol += Double(simd_dot(a, simd_cross(b, c)))
        }
        if vol < 0 {
            for t in stride(from: 0, to: indices.count, by: 3) { indices.swapAt(t + 1, t + 2) }
        }

        var normals = [SIMD3<Float>](repeating: .zero, count: positions.count)
        for t in stride(from: 0, to: indices.count, by: 3) {
            let i0 = Int(indices[t]), i1 = Int(indices[t + 1]), i2 = Int(indices[t + 2])
            let n = simd_cross(positions[i1] - positions[i0], positions[i2] - positions[i0])
            normals[i0] += n; normals[i1] += n; normals[i2] += n
        }
        for i in 0..<normals.count {
            let len = simd_length(normals[i])
            normals[i] = len > 1e-8 ? (normals[i] / len) : SIMD3<Float>(0, 1, 0)
        }

        return GeneratedMesh(positions: positions, normals: normals, colors: colors, indices: indices)
    }

    private static func makeRingCams(view: ViewJSON, up: SIMD3<Float>, count: Int) -> [ViewCam] {
        let t = view.target.count >= 3 ? SIMD3<Float>(Float(view.target[0]), Float(view.target[1]), Float(view.target[2])) : .zero
        let e = view.eye.count >= 3 ? SIMD3<Float>(Float(view.eye[0]), Float(view.eye[1]), Float(view.eye[2])) : SIMD3<Float>(0, 0, 2.5)
        let toEye = e - t
        let dist = max(0.5, simd_length(toEye))
        let proj = toEye - up * simd_dot(toEye, up)
        let a = simd_length(proj) > 1e-5 ? simd_normalize(proj) : simd_normalize(simd_cross(up, SIMD3<Float>(1, 0, 0)))
        let b = simd_normalize(simd_cross(up, a))
        var out: [ViewCam] = []
        for k in 0..<count {
            let az = Float(k) / Float(count) * .pi * 2
            let pos = t + (a * cos(az) + b * sin(az)) * dist
            let fwd = simd_normalize(t - pos)
            let right = simd_normalize(simd_cross(fwd, up))
            let down = simd_cross(fwd, right)
            let R = [
                Double(right.x), Double(right.y), Double(right.z),
                Double(down.x),  Double(down.y),  Double(down.z),
                Double(fwd.x),   Double(fwd.y),   Double(fwd.z)
            ]
            let tv = [
                Double(-simd_dot(right, pos)),
                Double(-simd_dot(down, pos)),
                Double(-simd_dot(fwd, pos))
            ]
            out.append(ViewCam(R: R, t: tv, f: 420, fy: 420, cx: 192, cy: 192, w: 384, h: 384))
        }
        return out
    }

    private static func windowCam(_ c: ViewCam, corners: [SIMD3<Float>], imgW: Int) -> RenderMap? {
        guard c.R.count >= 9, c.t.count >= 3 else { return nil }
        let R = c.R.map(Float.init), t = c.t.map(Float.init)
        let fx = Float(c.f), fy = Float(c.fy ?? c.f)
        let cx = Float(c.cx ?? Double(c.w) * 0.5), cy = Float(c.cy ?? Double(c.h) * 0.5)
        var u0 = Float.infinity, u1 = -Float.infinity, v0 = Float.infinity, v1 = -Float.infinity
        for p in corners {
            let z = R[6] * p.x + R[7] * p.y + R[8] * p.z + t[2]
            if z < 0.05 { return nil }
            let u = fx * (R[0] * p.x + R[1] * p.y + R[2] * p.z + t[0]) / z + cx
            let v = fy * (R[3] * p.x + R[4] * p.y + R[5] * p.z + t[1]) / z + cy
            u0 = min(u0, u); u1 = max(u1, u); v0 = min(v0, v); v1 = max(v1, v)
        }
        let mu = (u1 - u0) * 0.12, mv = (v1 - v0) * 0.12
        let x0 = max(0, u0 - mu), x1 = min(Float(c.w), u1 + mu)
        let y0 = max(0, v0 - mv), y1 = min(Float(c.h), v1 + mv)
        let cw = x1 - x0, ch = y1 - y0
        if cw < 16 || ch < 16 { return nil }
        let s = Float(imgW) / max(cw, ch)
        return RenderMap(
            R: R, t: t,
            fx: fx * s, fy: fy * s,
            cx: (cx - x0) * s, cy: (cy - y0) * s,
            w: max(16, Int(ceil(cw * s))),
            h: max(16, Int(ceil(ch * s))),
            depth: [], rgb: []
        )
    }

    private static func renderMapsMetal(cloud: GaussianCloud, ids: [Int], cams: [RenderMap]) -> [RenderMap]? {
        guard let dev = MTLCreateSystemDefaultDevice(),
              let queue = dev.makeCommandQueue(),
              let url = Bundle.module.url(forResource: "ViewerShaders", withExtension: "txt"),
              let src = try? String(contentsOf: url, encoding: .utf8),
              let lib = try? dev.makeLibrary(source: src, options: nil),
              let keyFn = lib.makeFunction(name: "computeDepthKeys"),
              let histFn = lib.makeFunction(name: "radixHistogram"),
              let prefixFn = lib.makeFunction(name: "radixPrefixSum"),
              let scatterFn = lib.makeFunction(name: "radixScatter"),
              let vertFn = lib.makeFunction(name: "splatVertex"),
              let fragFn = lib.makeFunction(name: "tsdfFragment"),
              let keyPipe = try? dev.makeComputePipelineState(function: keyFn),
              let histPipe = try? dev.makeComputePipelineState(function: histFn),
              let prefixPipe = try? dev.makeComputePipelineState(function: prefixFn),
              let scatterPipe = try? dev.makeComputePipelineState(function: scatterFn) else {
            return nil
        }

        let rp = MTLRenderPipelineDescriptor()
        rp.vertexFunction = vertFn
        rp.fragmentFunction = fragFn
        for idx in 0..<2 {
            rp.colorAttachments[idx].pixelFormat = .rgba16Float
            rp.colorAttachments[idx].isBlendingEnabled = true
            rp.colorAttachments[idx].rgbBlendOperation = .add
            rp.colorAttachments[idx].alphaBlendOperation = .add
            rp.colorAttachments[idx].sourceRGBBlendFactor = .one
            rp.colorAttachments[idx].destinationRGBBlendFactor = .oneMinusSourceAlpha
            rp.colorAttachments[idx].sourceAlphaBlendFactor = .one
            rp.colorAttachments[idx].destinationAlphaBlendFactor = .oneMinusSourceAlpha
        }
        guard let renderPipe = try? dev.makeRenderPipelineState(descriptor: rp) else { return nil }

        let n = ids.count
        let maxGroups = max(1, (n + 255) / 256)
        var gpuSplats = [SplatGPU]()
        gpuSplats.reserveCapacity(n)
        for i in ids {
            let p = cloud.positions[i], s = cloud.scales[i], c = cloud.colors[i]
            gpuSplats.append(SplatGPU(pos: (p.x, p.y, p.z), alpha: cloud.opacities[i], scale: (s.x, s.y, s.z), rot: cloud.rotations[i], color: (c.x, c.y, c.z)))
        }
        guard let splatBuf = dev.makeBuffer(bytes: gpuSplats, length: n * MemoryLayout<SplatGPU>.stride, options: .storageModeShared),
              let sortBufA = dev.makeBuffer(length: n * MemoryLayout<SortEntry>.stride, options: .storageModePrivate),
              let sortBufB = dev.makeBuffer(length: n * MemoryLayout<SortEntry>.stride, options: .storageModePrivate),
              let histBuf = dev.makeBuffer(length: maxGroups * 16 * 4, options: .storageModePrivate),
              let visCountBuf = dev.makeBuffer(length: 4, options: .storageModePrivate),
              let indirectBuf = dev.makeBuffer(length: 16, options: .storageModePrivate) else {
            return nil
        }

        var results = cams
        for mIdx in 0..<cams.count {
            let m = cams[mIdx]
            let td = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: .rgba16Float, width: m.w, height: m.h, mipmapped: false)
            td.usage = [.renderTarget, .shaderRead]
            td.storageMode = .shared
            guard let colTex = dev.makeTexture(descriptor: td),
                  let depTex = dev.makeTexture(descriptor: td),
                  let cmd = queue.makeCommandBuffer() else { continue }

            let R = m.R, t = m.t
            let viewMat = simd_float4x4(
                SIMD4<Float>(R[0], R[3], R[6], 0),
                SIMD4<Float>(R[1], R[4], R[7], 0),
                SIMD4<Float>(R[2], R[5], R[8], 0),
                SIMD4<Float>(t[0], t[1], t[2], 1)
            )
            var uniforms = RenderUniforms(
                viewMatrix: viewMat,
                focal: SIMD4<Float>(m.fx, m.fy, m.cx, m.cy),
                viewport: SIMD2<Float>(Float(m.w), Float(m.h)),
                nearClip: 0.05,
                farClip: 100.0,
                splatCount: UInt32(n),
                padCount: UInt32(n),
                svSky: SIMD4<Float>(0, 1, 0, 1e9),
                svRing: SIMD4<Float>(0, 0, 0, 0),
                svEye: SIMD4<Float>(0, 0, 0, 1e9),
                svEyePlanar: SIMD4<Float>(0, 0, 0, -1e9)
            )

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

            let rpd = MTLRenderPassDescriptor()
            rpd.colorAttachments[0].texture = colTex
            rpd.colorAttachments[0].loadAction = .clear
            rpd.colorAttachments[0].storeAction = .store
            rpd.colorAttachments[0].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)
            rpd.colorAttachments[1].texture = depTex
            rpd.colorAttachments[1].loadAction = .clear
            rpd.colorAttachments[1].storeAction = .store
            rpd.colorAttachments[1].clearColor = MTLClearColor(red: 0, green: 0, blue: 0, alpha: 0)

            if let re = cmd.makeRenderCommandEncoder(descriptor: rpd) {
                re.setRenderPipelineState(renderPipe)
                re.setVertexBuffer(splatBuf, offset: 0, index: 0)
                re.setVertexBuffer(sortBufA, offset: 0, index: 1)
                re.setVertexBytes(&uniforms, length: MemoryLayout<RenderUniforms>.stride, index: 2)
                re.drawPrimitives(type: .triangle, indirectBuffer: indirectBuf, indirectBufferOffset: 0)
                re.endEncoding()
            }
            cmd.commit()
            cmd.waitUntilCompleted()

            let count = m.w * m.h
            var colRaw = [Float16](repeating: 0, count: count * 4)
            var depRaw = [Float16](repeating: 0, count: count * 4)
            colRaw.withUnsafeMutableBytes { ptr in
                colTex.getBytes(ptr.baseAddress!, bytesPerRow: m.w * 8, from: MTLRegionMake2D(0, 0, m.w, m.h), mipmapLevel: 0)
            }
            depRaw.withUnsafeMutableBytes { ptr in
                depTex.getBytes(ptr.baseAddress!, bytesPerRow: m.w * 8, from: MTLRegionMake2D(0, 0, m.w, m.h), mipmapLevel: 0)
            }

            var depths = [Float](repeating: 0, count: count)
            var rgbs = [SIMD3<Float>](repeating: .zero, count: count)
            for p in 0..<count {
                let a = Float(colRaw[p * 4 + 3])
                if a >= 0.7 {
                    depths[p] = Float(depRaw[p * 4]) / a
                    rgbs[p] = SIMD3<Float>(Float(colRaw[p * 4]) / a, Float(colRaw[p * 4 + 1]) / a, Float(colRaw[p * 4 + 2]) / a)
                }
            }
            results[mIdx].depth = depths
            results[mIdx].rgb = rgbs
        }
        return results
    }

    private static func largestPieceManifold(
        positions: [SIMD3<Float>],
        indices: [UInt32]
    ) -> ([SIMD3<Float>], [UInt32]) {
        let nv = positions.count
        let nt = indices.count / 3
        var parent = Array(0..<nt)
        func find(_ x0: Int) -> Int {
            var x = x0
            while parent[x] != x { parent[x] = parent[parent[x]]; x = parent[x] }
            return x
        }
        var edges: [Int64: [Int]] = [:]
        edges.reserveCapacity(nt * 2)
        for f in 0..<nt {
            for j in 0..<3 {
                let a = Int(indices[3 * f + j]), b = Int(indices[3 * f + (j + 1) % 3])
                let lo = min(a, b), hi = max(a, b)
                let k = Int64(lo) * Int64(nv) + Int64(hi)
                edges[k, default: []].append(f)
            }
        }
        for e in edges.values where e.count == 2 {
            let r0 = find(e[0]), r1 = find(e[1])
            if r0 != r1 { parent[r0] = r1 }
        }
        var counts: [Int: Int] = [:]
        for f in 0..<nt { counts[find(f), default: 0] += 1 }
        let best = counts.max(by: { $0.value < $1.value })?.key ?? -1

        var remap = [Int32](repeating: -1, count: nv)
        var outP: [SIMD3<Float>] = []
        var outI: [UInt32] = []
        for f in 0..<nt where find(f) == best {
            for k in 0..<3 {
                let v = Int(indices[3 * f + k])
                if remap[v] < 0 {
                    remap[v] = Int32(outP.count)
                    outP.append(positions[v])
                }
                outI.append(UInt32(remap[v]))
            }
        }
        return (outP, outI)
    }

    public static func toSCNNode(_ mesh: GeneratedMesh) -> SCNNode {
        let posSrc = SCNGeometrySource(
            data: mesh.positions.withUnsafeBufferPointer { Data(buffer: $0) },
            semantic: .vertex,
            vectorCount: mesh.positions.count,
            usesFloatComponents: true,
            componentsPerVector: 3,
            bytesPerComponent: 4,
            dataOffset: 0,
            dataStride: MemoryLayout<SIMD3<Float>>.stride
        )
        let normSrc = SCNGeometrySource(
            data: mesh.normals.withUnsafeBufferPointer { Data(buffer: $0) },
            semantic: .normal,
            vectorCount: mesh.normals.count,
            usesFloatComponents: true,
            componentsPerVector: 3,
            bytesPerComponent: 4,
            dataOffset: 0,
            dataStride: MemoryLayout<SIMD3<Float>>.stride
        )
        let colSrc = SCNGeometrySource(
            data: mesh.colors.withUnsafeBufferPointer { Data(buffer: $0) },
            semantic: .color,
            vectorCount: mesh.colors.count,
            usesFloatComponents: true,
            componentsPerVector: 3,
            bytesPerComponent: 4,
            dataOffset: 0,
            dataStride: MemoryLayout<SIMD3<Float>>.stride
        )
        let elem = SCNGeometryElement(
            data: mesh.indices.withUnsafeBufferPointer { Data(buffer: $0) },
            primitiveType: .triangles,
            primitiveCount: mesh.indices.count / 3,
            bytesPerIndex: 4
        )
        let geo = SCNGeometry(sources: [posSrc, normSrc, colSrc], elements: [elem])
        let mat = SCNMaterial()
        mat.lightingModel = .lambert
        mat.isDoubleSided = true
        geo.materials = [mat]
        return SCNNode(geometry: geo)
    }

    public static func exportOBJ(_ mesh: GeneratedMesh) -> Data {
        var out = "# splatify 3D model\n"
        out.reserveCapacity(mesh.positions.count * 48 + mesh.indices.count * 12)
        for i in 0..<mesh.positions.count {
            let p = mesh.positions[i] * 1000.0
            let c = mesh.colors[i]
            out += String(format: "v %.4f %.4f %.4f %.4f %.4f %.4f\n", p.x, p.y, p.z, c.x, c.y, c.z)
        }
        for n in mesh.normals {
            out += String(format: "vn %.4f %.4f %.4f\n", n.x, n.y, n.z)
        }
        for t in stride(from: 0, to: mesh.indices.count, by: 3) {
            let a = mesh.indices[t] + 1, b = mesh.indices[t + 1] + 1, c = mesh.indices[t + 2] + 1
            out += "f \(a)//\(a) \(b)//\(b) \(c)//\(c)\n"
        }
        return Data(out.utf8)
    }

    public static func exportSTL(_ mesh: GeneratedMesh) -> Data {
        let triCount = UInt32(mesh.indices.count / 3)
        var data = Data(count: 84 + Int(triCount) * 50)
        let header = Array("splatify binary STL".utf8)
        data.replaceSubrange(0..<min(80, header.count), with: header)
        data.withUnsafeMutableBytes { raw in
            raw.storeBytes(of: triCount.littleEndian, toByteOffset: 80, as: UInt32.self)
            var off = 84
            for t in stride(from: 0, to: mesh.indices.count, by: 3) {
                let p0 = mesh.positions[Int(mesh.indices[t])] * 1000.0
                let p1 = mesh.positions[Int(mesh.indices[t + 1])] * 1000.0
                let p2 = mesh.positions[Int(mesh.indices[t + 2])] * 1000.0
                let n = simd_normalize(simd_cross(p1 - p0, p2 - p0))
                let vals: [Float] = [
                    n.x.isFinite ? n.x : 0, n.y.isFinite ? n.y : 1, n.z.isFinite ? n.z : 0,
                    p0.x, -p0.z, p0.y,
                    p1.x, -p1.z, p1.y,
                    p2.x, -p2.z, p2.y
                ]
                for v in vals {
                    raw.storeBytes(of: v.bitPattern.littleEndian, toByteOffset: off, as: UInt32.self)
                    off += 4
                }
                raw.storeBytes(of: UInt16(0), toByteOffset: off, as: UInt16.self)
                off += 2
            }
        }
        return data
    }

    public static func exportGLB(_ mesh: GeneratedMesh) -> Data {
        var bin = Data()
        var lo = SIMD3<Float>(repeating: .infinity)
        var hi = SIMD3<Float>(repeating: -.infinity)
        for p in mesh.positions {
            lo = simd_min(lo, p)
            hi = simd_max(hi, p)
            var f = (p.x, p.y, p.z)
            withUnsafeBytes(of: &f) { bin.append(contentsOf: $0) }
        }
        let posLen = mesh.positions.count * 12

        let normOff = bin.count
        for n in mesh.normals {
            var f = (n.x, n.y, n.z)
            withUnsafeBytes(of: &f) { bin.append(contentsOf: $0) }
        }
        let normLen = mesh.normals.count * 12

        let colOff = bin.count
        for c in mesh.colors {
            var f = (c.x, c.y, c.z)
            withUnsafeBytes(of: &f) { bin.append(contentsOf: $0) }
        }
        let colLen = mesh.colors.count * 12

        let idxOff = bin.count
        for idx in mesh.indices {
            var u = idx.littleEndian
            withUnsafeBytes(of: &u) { bin.append(contentsOf: $0) }
        }
        let idxLen = mesh.indices.count * 4
        while bin.count % 4 != 0 { bin.append(0) }

        let jsonObj: [String: Any] = [
            "asset": ["version": "2.0", "generator": "splatify-ios"],
            "scene": 0,
            "scenes": [["nodes": [0]]],
            "nodes": [["mesh": 0]],
            "meshes": [[
                "primitives": [[
                    "attributes": ["POSITION": 0, "NORMAL": 1, "COLOR_0": 2],
                    "indices": 3
                ]]
            ]],
            "buffers": [["byteLength": bin.count]],
            "bufferViews": [
                ["buffer": 0, "byteOffset": 0, "byteLength": posLen, "target": 34962],
                ["buffer": 0, "byteOffset": normOff, "byteLength": normLen, "target": 34962],
                ["buffer": 0, "byteOffset": colOff, "byteLength": colLen, "target": 34962],
                ["buffer": 0, "byteOffset": idxOff, "byteLength": idxLen, "target": 34963]
            ],
            "accessors": [
                ["bufferView": 0, "componentType": 5126, "count": mesh.positions.count, "type": "VEC3",
                 "min": [lo.x, lo.y, lo.z], "max": [hi.x, hi.y, hi.z]],
                ["bufferView": 1, "componentType": 5126, "count": mesh.normals.count, "type": "VEC3"],
                ["bufferView": 2, "componentType": 5126, "count": mesh.colors.count, "type": "VEC3"],
                ["bufferView": 3, "componentType": 5125, "count": mesh.indices.count, "type": "SCALAR"]
            ]
        ]
        var jsonData = (try? JSONSerialization.data(withJSONObject: jsonObj)) ?? Data()
        while jsonData.count % 4 != 0 { jsonData.append(0x20) }

        let totalLen = UInt32(12 + 8 + jsonData.count + 8 + bin.count)
        var glb = Data()
        func appendU32(_ v: UInt32) {
            var le = v.littleEndian
            withUnsafeBytes(of: &le) { glb.append(contentsOf: $0) }
        }
        appendU32(0x46546C67)
        appendU32(2)
        appendU32(totalLen)
        appendU32(UInt32(jsonData.count))
        appendU32(0x4E4F534A)
        glb.append(jsonData)
        appendU32(UInt32(bin.count))
        appendU32(0x004E4942)
        glb.append(bin)
        return glb
    }
}
