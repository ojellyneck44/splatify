import Foundation
import Metal
import SceneKit
import UIKit
import simd

public struct GeneratedMesh: Sendable {
    public var positions: [SIMD3<Float>]
    public var normals: [SIMD3<Float>]
    public var colors: [SIMD3<Float>]
    public var uvs: [SIMD2<Float>]
    public var indices: [UInt32]
    public var textureData: Data?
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
        res: Int = 180,
        splatID: String? = nil
    ) async -> GeneratedMesh {
        guard cloud.count > 0 else { return GeneratedMesh(positions: [], normals: [], colors: [], uvs: [], indices: [], textureData: nil) }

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

        // 2. modelBox (exact port of public/js/isolate.js: isolationBox + modelBox) + floor/feet isolation
        var feetBox: ViewBox? = wholeScene ? nil : view.box
        if var b = feetBox, b.c.count >= 3 {
            let bc = SIMD3<Float>(Float(b.c[0]), Float(b.c[1]), Float(b.c[2]))
            let bu = b.up.count >= 3 ? simd_normalize(SIMD3<Float>(Float(b.up[0]), Float(b.up[1]), Float(b.up[2]))) : upVec
            var solidPts: [SIMD3<Float>] = []
            var by: [Float] = []
            let step = max(1, cloud.count / 30000)
            for i in stride(from: 0, to: cloud.count, by: step) where cloud.opacities[i] > 0.3 {
                let p = cloud.positions[i]
                solidPts.append(p)
                let v = p - bc
                let h = simd_dot(v, bu)
                let r = simd_length(v - bu * h)
                if r < 1.6 * Float(b.r) { by.append(h) }
            }
            if by.count >= 50 && (solidPts.count - by.count) < Int(0.03 * Double(solidPts.count)) {
                by.sort()
                b.floor = Double(by[min(by.count - 1, max(0, Int(0.001 * Double(by.count))))])
                b.plane = nil
                feetBox = b
            } else if let own = computeIsolationBox(cams: cams, points: solidPts, fallbackC: bc, up: bu) {
                let shift = Double(simd_dot(own.c - bc, bu))
                let ownFloor = own.floor.map { $0 + shift }
                let ownPlane = own.plane.map { $0 + shift }
                if let bf = b.floor, let of = ownFloor {
                    b.floor = min(bf, of)
                } else {
                    b.floor = ownFloor ?? b.floor
                }
                b.plane = ownPlane ?? b.plane
                feetBox = b
            }
        }

        var floorCut: Float = -Float.infinity
        var nearFloor: Float = -Float.infinity
        var floorRGB: [SIMD3<Float>]? = nil
        var footCells: Set<SIMD2<Int32>>? = nil
        var footCellSize: Float = 0.02
        var footE1 = SIMD3<Float>(1, 0, 0)
        var footE2 = SIMD3<Float>(0, 0, 1)

        if let box = feetBox, box.c.count >= 3, let fl = box.floor, let tp = box.top {
            let bc = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
            let bu = box.up.count >= 3 ? simd_normalize(SIMD3<Float>(Float(box.up[0]), Float(box.up[1]), Float(box.up[2]))) : upVec
            if let plane = box.plane, tp > plane {
                let H = max(0.2, Float(tp - plane))
                floorCut = Float(plane) + 0.006 * H
                nearFloor = Float(plane) + 0.03 * H

                let ref = abs(bu.x) < 0.9 ? SIMD3<Float>(1, 0, 0) : SIMD3<Float>(0, 1, 0)
                footE1 = simd_normalize(simd_cross(ref, bu))
                footE2 = simd_cross(bu, footE1)
                footCellSize = 0.012 * H

                var rows: [Int] = []
                var cells = Set<SIMD2<Int32>>()
                for i in 0..<cloud.count where cloud.opacities[i] >= 0.3 {
                    let v = cloud.positions[i] - bc
                    let h = simd_dot(v, bu)
                    if h > Float(plane) + 0.03 * H && h < Float(plane) + 0.08 * H {
                        let gx = Int32(floor(simd_dot(v, footE1) / footCellSize))
                        let gy = Int32(floor(simd_dot(v, footE2) / footCellSize))
                        cells.insert(SIMD2(gx, gy))
                    }
                    if abs(h - Float(plane)) <= 0.02 * H {
                        let r = simd_length(v - bu * h)
                        if r > Float(box.r) && r < 2.0 * Float(box.r) { rows.append(i) }
                    }
                }
                if cells.count > 20 { footCells = cells }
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
            } else {
                // No floor plane (already isolated): keep down to pct(0.001) so soles/feet are never cut
                let H = max(0.2, Float(tp - fl))
                var expanded = box
                expanded.floor = fl - Double(0.01 * H)
                expanded.r = max(box.r, Double(0.5 * H))
                expanded.top = tp + Double(0.08 * H)
                feetBox = expanded
            }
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
            if nearFloor.isFinite {
                let v = p - boxCenter
                let h = simd_dot(v, boxUp)
                if h < nearFloor {
                    if let footCells {
                        let gx = Int32(floor(simd_dot(v, footE1) / footCellSize))
                        let gy = Int32(floor(simd_dot(v, footE2) / footCellSize))
                        let boxPlane = Float(feetBox?.plane ?? -1e9)
                        let veryNearPlane = h < boxPlane + 0.015 * max(0.3, (boxFloor ?? 0) - boxPlane + 1.0)
                        var under = false
                        if veryNearPlane {
                            under = footCells.contains(SIMD2(gx, gy))
                        } else {
                            for dx in Int32(-1)...1 where !under {
                                for dy in Int32(-1)...1 {
                                    if footCells.contains(SIMD2(gx + dx, gy + dy)) { under = true; break }
                                }
                            }
                        }
                        if !under { continue }
                    }
                    if let floorRGB {
                        let col = cloud.colors[i]
                        if floorRGB.contains(where: { simd_length($0 - col) < 0.15 }) { continue }
                    }
                }
            }
            ids.append(i)
        }
        guard ids.count >= 50 else { return GeneratedMesh(positions: [], normals: [], colors: [], uvs: [], indices: [], textureData: nil) }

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
        guard solid.count >= 50 else { return GeneratedMesh(positions: [], normals: [], colors: [], uvs: [], indices: [], textureData: nil) }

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

        let qLo = wholeScene ? 0.03 : 0.002
        let qHi = wholeScene ? 0.97 : 0.998
        var lo = SIMD3<Float>(pct(0, qLo), pct(1, qLo), pct(2, qLo))
        var hi = SIMD3<Float>(pct(0, qHi), pct(1, qHi), pct(2, qHi))

        // 3. Render depth + RGB maps from 40 windowed filming cameras at 512px on Metal GPU (exact tsdfMesh params)
        let imgW = 512
        let viewsCount = 40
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
            return GeneratedMesh(positions: [], normals: [], colors: [], uvs: [], indices: [], textureData: nil)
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

        // 5. Morphological close (close = 2) + seenThrough carving + optional thicken dilation
        let closeR = 2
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
        if thicken {
            let keepTop: Float = (view.faces?.isEmpty == false) ? 0.18 : 0.0
            var minU: Float = .infinity, maxU: Float = -.infinity
            for sx in [lo.x, hi.x] {
                for sy in [lo.y, hi.y] {
                    for sz in [lo.z, hi.z] {
                        let u = simd_dot(SIMD3<Float>(sx, sy, sz), upVec)
                        minU = min(minU, u); maxU = max(maxU, u)
                    }
                }
            }
            let hCut = maxU - (maxU - minU) * keepTop
            var thickField = field
            for k in 1..<(NZ - 1) {
                let vz = lo.z + (Float(k) + 0.5) * h
                for j in 1..<(NY - 1) {
                    let vy = lo.y + (Float(j) + 0.5) * h
                    let row = (k * NY + j) * NX
                    for i in 1..<(NX - 1) {
                        if keepTop > 0 {
                            let vx = lo.x + (Float(i) + 0.5) * h
                            if simd_dot(SIMD3<Float>(vx, vy, vz), upVec) > hCut { continue }
                        }
                        let c = row + i
                        if field[c] > 0 { continue }
                        let mx = max(
                            max(field[c - 1], field[c + 1]),
                            max(max(field[c - NX], field[c + NX]), max(field[c - NXY], field[c + NXY]))
                        )
                        if mx > 0 {
                            thickField[c] = max(field[c], mx * 0.65)
                        }
                    }
                }
            }
            field = thickField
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
            return GeneratedMesh(positions: [], normals: [], colors: [], uvs: [], indices: [], textureData: nil)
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

        // 8. Fetch high-res face + body photos (when available) and bake 2048x2048 UV texture atlas
        let photos = (!wholeScene && splatID != nil)
            ? await fetchHighResPhotos(splatID: splatID!, cloud: cloud, ids: ids, view: view, positions: positions, upVec: upVec)
            : []
        let baked = bakeTextureAtlas(positions: positions, indices: indices, maps: maps, photos: photos, h: h)
        positions = baked.positions
        indices = baked.indices
        let uvs = baked.uvs
        let colors = baked.colors
        let textureData = baked.textureData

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

        return GeneratedMesh(positions: positions, normals: normals, colors: colors, uvs: uvs, indices: indices, textureData: textureData)
    }

    private static func computeIsolationBox(
        cams: [ViewCam],
        points: [SIMD3<Float>],
        fallbackC: SIMD3<Float>,
        up: SIMD3<Float>
    ) -> (c: SIMD3<Float>, floor: Double?, plane: Double?)? {
        guard cams.count >= 6, points.count >= 50 else { return nil }
        let camCenters: [SIMD3<Float>] = cams.compactMap { k in
            guard k.R.count >= 9, k.t.count >= 3 else { return nil }
            return SIMD3<Float>(
                -Float(k.R[0] * k.t[0] + k.R[3] * k.t[1] + k.R[6] * k.t[2]),
                -Float(k.R[1] * k.t[0] + k.R[4] * k.t[1] + k.R[7] * k.t[2]),
                -Float(k.R[2] * k.t[0] + k.R[5] * k.t[1] + k.R[8] * k.t[2])
            )
        }
        guard !camCenters.isEmpty else { return nil }
        let c = fallbackC
        let reaches = camCenters.map { cc -> Float in
            let v = cc - c
            let h = simd_dot(v, up)
            return simd_length(v - up * h)
        }.sorted()
        let reach = max(0.3, reaches[reaches.count / 2])

        struct PtHR { let h: Float; let r: Float }
        var inner: [PtHR] = []
        var negCount = 0
        for p in points {
            let v = p - c
            let h = simd_dot(v, up)
            let r = simd_length(v - up * h)
            if r < 0.7 * reach {
                inner.append(PtHR(h: h, r: r))
                if h < 0 { negCount += 1 }
            }
        }
        let bin = 0.02 * reach
        var counts: [Int: Int] = [:]
        for p in inner where p.h < 0 {
            let k = Int(floor(p.h / bin))
            counts[k, default: 0] += 1
        }
        var best = 0, peak = 0
        for (k, n) in counts {
            let n3 = n + (counts[k - 1] ?? 0) + (counts[k + 1] ?? 0)
            if n3 > best { best = n3; peak = k }
        }
        guard best >= 15 && Float(best) >= 0.1 * Float(negCount) else {
            return (c, nil, nil)
        }
        let near = inner.filter { abs($0.h / bin - (Float(peak) + 0.5)) <= 1.5 }
        let ring = near.filter { $0.r > 0.25 * reach }
        let layer = (ring.count >= 15 ? ring : near).map(\.h).sorted()
        guard !layer.isEmpty else { return (c, nil, nil) }
        let p50 = layer[layer.count / 2]
        let p84 = layer[min(layer.count - 1, Int(0.84 * Double(layer.count)))]
        let plane = Double(p50)
        let floorVal = Double(p50 + 2.0 * max(p84 - p50, 0.1 * bin))
        return (c, floorVal, plane)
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

    private struct PhotoMap: Sendable {
        let R: [Float]
        let t: [Float]
        let fx: Float
        let fy: Float
        let cx: Float
        let cy: Float
        let w: Int
        let h: Int
        let rgba: [UInt8]
        let depth: [Float]
        let dw: Int
        let dh: Int
        let isFace: Bool
        let weight: Float
    }

    private static func decodeRGBA(_ data: Data) -> (w: Int, h: Int, rgba: [UInt8])? {
        guard let img = UIImage(data: data), let cg = img.cgImage else { return nil }
        let w = cg.width, h = cg.height
        guard w > 8, h > 8 else { return nil }
        var rgba = [UInt8](repeating: 0, count: w * h * 4)
        let cs = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: &rgba, width: w, height: h,
            bitsPerComponent: 8, bytesPerRow: w * 4, space: cs,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return nil }
        ctx.draw(cg, in: CGRect(x: 0, y: 0, width: w, height: h))
        return (w, h, rgba)
    }

    private static func blurLum(_ src: [Float], _ w: Int, _ h: Int, _ sigma: Float) -> [Float] {
        let r = max(1, Int(ceil(3 * sigma)))
        let k = (0..<(2 * r + 1)).map { i -> Float in
            let d = Float(i - r)
            return exp(-(d * d) / (2 * sigma * sigma))
        }
        let ks = k.reduce(0, +)
        var tmp = [Float](repeating: 0, count: w * h)
        var out = [Float](repeating: 0, count: w * h)
        for y in 0..<h {
            let row = y * w
            for x in 0..<w {
                var a: Float = 0
                for i in -r...r {
                    let xx = min(w - 1, max(0, x + i))
                    a += k[i + r] * src[row + xx]
                }
                tmp[row + x] = a / ks
            }
        }
        for y in 0..<h {
            for x in 0..<w {
                var a: Float = 0
                for i in -r...r {
                    let yy = min(h - 1, max(0, y + i))
                    a += k[i + r] * tmp[yy * w + x]
                }
                out[y * w + x] = a / ks
            }
        }
        return out
    }

    private static func alignAndSharpenFace(
        splatRGB: [SIMD3<Float>], sw: Int, sh: Int,
        rgba: inout [UInt8], w: Int, h: Int
    ) {
        // Resize splatRGB to w x h if needed (typically identical or 1:1)
        let n = w * h
        var lumS = [Float](repeating: 0, count: n)
        var lumQ = [Float](repeating: 0, count: n)
        let inv255: Float = 1.0 / 255.0
        for y in 0..<h {
            let sy = min(sh - 1, max(0, y * sh / h))
            for x in 0..<w {
                let sx = min(sw - 1, max(0, x * sw / w))
                let sc = splatRGB[sy * sw + sx]
                lumS[y * w + x] = 0.299 * sc.x + 0.587 * sc.y + 0.114 * sc.z
                let qi = (y * w + x) * 4
                lumQ[y * w + x] = (0.299 * Float(rgba[qi]) + 0.587 * Float(rgba[qi + 1]) + 0.114 * Float(rgba[qi + 2])) * inv255
            }
        }
        let bS1 = blurLum(lumS, w, h, 1.5), bS2 = blurLum(lumS, w, h, 6.0)
        let bQ1 = blurLum(lumQ, w, h, 1.5), bQ2 = blurLum(lumQ, w, h, 6.0)
        var A = [Float](repeating: 0, count: n)
        var B = [Float](repeating: 0, count: n)
        for i in 0..<n { A[i] = bS1[i] - bS2[i]; B[i] = bQ1[i] - bQ2[i] }

        let reach = min(14, max(4, min(w, h) / 24))
        var best: Float = -.infinity
        var bx = 0, by = 0
        for dy in -reach...reach {
            for dx in -reach...reach {
                var sab: Float = 0, saa: Float = 0, sbb: Float = 0
                for y in stride(from: reach, to: h - reach, by: 2) {
                    for x in stride(from: reach, to: w - reach, by: 2) {
                        let a = A[y * w + x]
                        let b = B[(y + dy) * w + (x + dx)]
                        sab += a * b; saa += a * a; sbb += b * b
                    }
                }
                let ncc = sab / sqrt(max(1e-8, saa * sbb))
                if ncc > best { best = ncc; bx = dx; by = dy }
            }
        }

        // Apply single rigid shift + luminance-only sharpenFace (amount=1, sigma=1.2, cap=0.12)
        if bx != 0 || by != 0 {
            let src = rgba
            for y in 0..<h {
                let sy = min(h - 1, max(0, y + by))
                for x in 0..<w {
                    let sx = min(w - 1, max(0, x + bx))
                    let dstI = (y * w + x) * 4
                    let srcI = (sy * w + sx) * 4
                    rgba[dstI] = src[srcI]; rgba[dstI + 1] = src[srcI + 1]; rgba[dstI + 2] = src[srcI + 2]; rgba[dstI + 3] = 255
                }
            }
        }
        var L = [Float](repeating: 0, count: n)
        for i in 0..<n {
            let qi = i * 4
            L[i] = (0.299 * Float(rgba[qi]) + 0.587 * Float(rgba[qi + 1]) + 0.114 * Float(rgba[qi + 2])) * inv255
        }
        let LB = blurLum(L, w, h, 1.2)
        for i in 0..<n {
            let d = min(Float(0.12), max(Float(-0.12), L[i] - LB[i])) * 255.0
            let qi = i * 4
            for c in 0..<3 {
                rgba[qi + c] = UInt8(min(255, max(0, Int((Float(rgba[qi + c]) + d).rounded()))))
            }
        }
    }

    private static func fetchHighResPhotos(
        splatID: String,
        cloud: GaussianCloud,
        ids: [Int],
        view: ViewJSON,
        positions: [SIMD3<Float>],
        upVec: SIMD3<Float>
    ) async -> [PhotoMap] {
        guard !positions.isEmpty else { return [] }
        let baseURL = "https://splatify.net/api/jobs/\(splatID)/"
        var rawItems: [(R: [Float], t: [Float], fx: Float, fy: Float, cx: Float, cy: Float, w: Int, h: Int, rgba: [UInt8], isFace: Bool, weight: Float)] = []

        // Estimate head center (top 15% of subject along upVec) & forward direction
        let heights = positions.map { simd_dot($0, upVec) }
        let hMin = heights.min() ?? 0, hMax = heights.max() ?? 1
        let headCut = hMax - 0.15 * max(0.1, hMax - hMin)
        var headSum = SIMD3<Float>.zero
        var headCnt = 0
        for (i, p) in positions.enumerated() where heights[i] >= headCut {
            headSum += p; headCnt += 1
        }
        let headCenter = headCnt > 0 ? headSum / Float(headCnt) : .zero
        let eye = view.eye.count >= 3 ? SIMD3<Float>(Float(view.eye[0]), Float(view.eye[1]), Float(view.eye[2])) : SIMD3<Float>(0, 0, 2.5)
        let tgt = view.target.count >= 3 ? SIMD3<Float>(Float(view.target[0]), Float(view.target[1]), Float(view.target[2])) : .zero
        var fwd = eye - tgt
        fwd -= upVec * simd_dot(fwd, upVec)
        if simd_length(fwd) < 1e-4 { fwd = SIMD3<Float>(0, 0, 1) } else { fwd = simd_normalize(fwd) }

        // 1. Best front-facing, sharpest face photo (matches web mesh-worker.js facePhoto)
        if let faces = view.faces, !faces.isEmpty {
            let scored: [(cam: PhotoCam, cos: Float)] = faces.compactMap { c in
                guard c.R.count >= 9, c.t.count >= 3 else { return nil }
                let R = c.R.map(Float.init), t = c.t.map(Float.init)
                let C = SIMD3<Float>(
                    -(R[0] * t[0] + R[3] * t[1] + R[6] * t[2]),
                    -(R[1] * t[0] + R[4] * t[1] + R[7] * t[2]),
                    -(R[2] * t[0] + R[5] * t[1] + R[8] * t[2])
                )
                let dir = simd_normalize(C - headCenter)
                return (c, simd_dot(dir, fwd))
            }
            if let bestCos = scored.map(\.cos).max(), bestCos >= 0.55 {
                let top4 = scored.filter { $0.cos > bestCos - 0.15 }
                    .sorted { $0.cos > $1.cos }
                    .prefix(4)
                var cands: [(cam: PhotoCam, cos: Float, sharp: Double, w: Int, h: Int, rgba: [UInt8])] = []
                for item in top4 {
                    guard let url = URL(string: baseURL + item.cam.file),
                          let (data, resp) = try? await URLSession.shared.data(from: url),
                          (resp as? HTTPURLResponse)?.statusCode == 200,
                          let img = decodeRGBA(data) else { continue }
                    let w = img.w, hPx = img.h, d = img.rgba
                    var e: Double = 0
                    for y in (hPx >> 2)..<((3 * hPx) >> 2) {
                        for x in (w >> 2)..<((3 * w) >> 2) {
                            let idx = 4 * (y * w + x)
                            let l = Int(d[idx + 1])
                            let dx = l - Int(d[idx + 5])
                            let dy = l - Int(d[idx + 4 * w + 1])
                            e += Double(dx * dx + dy * dy)
                        }
                    }
                    let sharp = e / Double(max(1, (w * hPx) / 4))
                    cands.append((item.cam, item.cos, sharp, img.w, img.h, img.rgba))
                }
                if let picked = cands.reduce(cands.first, { best, cur in
                    guard let best else { return cur }
                    return (cur.cos > best.cos - 0.035 && cur.sharp > best.sharp) ? cur : best
                }) {
                    let R = picked.cam.R.map(Float.init), t = picked.cam.t.map(Float.init)
                    let fx = Float(picked.cam.f), fy = Float(picked.cam.fy ?? picked.cam.f)
                    let cx = Float(picked.cam.cx ?? Double(picked.w) * 0.5)
                    let cy = Float(picked.cam.cy ?? Double(picked.h) * 0.5)
                    rawItems.append((R, t, fx, fy, cx, cy, picked.w, picked.h, picked.rgba, true, 1.0))
                }
            }
        }

        // 2. High-res body/clothing photos in parallel
        if let bodies = view.bodies, !bodies.isEmpty {
            let fetched: [(PhotoCam, Int, Int, [UInt8])] = await withTaskGroup(of: (PhotoCam, Int, Int, [UInt8])?.self) { group in
                for b in bodies.prefix(16) {
                    group.addTask {
                        guard let url = URL(string: baseURL + b.file),
                              let (data, resp) = try? await URLSession.shared.data(from: url),
                              (resp as? HTTPURLResponse)?.statusCode == 200,
                              let img = decodeRGBA(data) else { return nil }
                        return (b, img.w, img.h, img.rgba)
                    }
                }
                var arr: [(PhotoCam, Int, Int, [UInt8])] = []
                for await item in group {
                    if let item { arr.append(item) }
                }
                return arr
            }
            for (b, w, hPx, rgba) in fetched {
                let R = b.R.map(Float.init), t = b.t.map(Float.init)
                let fx = Float(b.f), fy = Float(b.fy ?? b.f)
                let cx = Float(b.cx ?? Double(w) * 0.5)
                let cy = Float(b.cy ?? Double(hPx) * 0.5)
                rawItems.append((R, t, fx, fy, cx, cy, w, hPx, rgba, false, 3.0))
            }
        }
        guard !rawItems.isEmpty else { return [] }

        // Render Metal splat depth (+ RGB for face alignment) for each photo camera
        let renderCams: [RenderMap] = rawItems.map { item in
            let s = min(1.0, 512.0 / Float(max(item.w, item.h)))
            return RenderMap(
                R: item.R, t: item.t,
                fx: item.fx * s, fy: item.fy * s,
                cx: item.cx * s, cy: item.cy * s,
                w: max(16, Int(round(Float(item.w) * s))),
                h: max(16, Int(round(Float(item.h) * s))),
                depth: [], rgb: []
            )
        }
        let rendered = renderMapsMetal(cloud: cloud, ids: ids, cams: renderCams)
        var out: [PhotoMap] = []
        for (idx, item) in rawItems.enumerated() {
            var rgba = item.rgba
            let rm = rendered?[idx]
            if item.isFace, let rm, !rm.rgb.isEmpty {
                alignAndSharpenFace(splatRGB: rm.rgb, sw: rm.w, sh: rm.h, rgba: &rgba, w: item.w, h: item.h)
            }
            out.append(PhotoMap(
                R: item.R, t: item.t,
                fx: item.fx, fy: item.fy, cx: item.cx, cy: item.cy,
                w: item.w, h: item.h, rgba: rgba,
                depth: rm?.depth ?? [], dw: rm?.w ?? 0, dh: rm?.h ?? 0,
                isFace: item.isFace, weight: item.weight
            ))
        }
        return out
    }

    private static func bakeTextureAtlas(
        positions: [SIMD3<Float>],
        indices: [UInt32],
        maps: [RenderMap],
        photos: [PhotoMap] = [],
        h: Float
    ) -> (positions: [SIMD3<Float>], indices: [UInt32], uvs: [SIMD2<Float>], colors: [SIMD3<Float>], textureData: Data?) {
        let nt = indices.count / 3
        guard nt > 0, !maps.isEmpty else {
            return (positions, indices, Array(repeating: .zero, count: positions.count), Array(repeating: SIMD3(0.5, 0.5, 0.5), count: positions.count), nil)
        }

        let atlasSize = 2048
        let cols = max(1, Int(ceil(sqrt(Double(nt)))))
        let cellPx = max(4, atlasSize / cols)
        let inner = max(2, cellPx - 2)
        let actualAtlas = cols * cellPx
        var rgba = [UInt8](repeating: 255, count: actualAtlas * actualAtlas * 4)

        // Precompute camera forward vectors for best-view selection
        let camDirs: [SIMD3<Float>] = maps.map { m in
            SIMD3<Float>(-m.R[6], -m.R[7], -m.R[8])
        }
        let photoDirs: [SIMD3<Float>] = photos.map { p in
            SIMD3<Float>(-p.R[6], -p.R[7], -p.R[8])
        }

        var outP = [SIMD3<Float>]()
        var outI = [UInt32]()
        var outUV = [SIMD2<Float>]()
        var outC = [SIMD3<Float>]()
        outP.reserveCapacity(nt * 3)
        outI.reserveCapacity(nt * 3)
        outUV.reserveCapacity(nt * 3)
        outC.reserveCapacity(nt * 3)

        let invA = 1.0 / Float(actualAtlas)
        let dTol = 2.5 * h

        @inline(__always)
        func sampleCam(_ P: SIMD3<Float>, _ mIdx: Int) -> (col: SIMD3<Float>, ok: Bool) {
            let m = maps[mIdx]
            let R = m.R, t = m.t
            let z = R[6] * P.x + R[7] * P.y + R[8] * P.z + t[2]
            if z < 1e-3 { return (.zero, false) }
            let uf = m.fx * (R[0] * P.x + R[1] * P.y + R[2] * P.z + t[0]) / z + m.cx
            let vf = m.fy * (R[3] * P.x + R[4] * P.y + R[5] * P.z + t[1]) / z + m.cy
            let u0 = Int(floor(uf)), v0 = Int(floor(vf))
            if u0 < 0 || v0 < 0 || u0 + 1 >= m.w || v0 + 1 >= m.h { return (.zero, false) }
            let d = m.depth[v0 * m.w + u0]
            if d == 0 || abs(d - z) > dTol { return (.zero, false) }
            let fx = uf - Float(u0), fy = vf - Float(v0)
            let q00 = v0 * m.w + u0, q10 = q00 + 1, q01 = q00 + m.w, q11 = q01 + 1
            let c0 = m.rgb[q00] * (1 - fx) + m.rgb[q10] * fx
            let c1 = m.rgb[q01] * (1 - fx) + m.rgb[q11] * fx
            return (c0 * (1 - fy) + c1 * fy, true)
        }

        @inline(__always)
        func samplePhoto(_ P: SIMD3<Float>, _ nrm: SIMD3<Float>, _ pIdx: Int) -> (col: SIMD3<Float>, w: Float, feather: Float)? {
            let ph = photos[pIdx]
            let cosA = simd_dot(nrm, photoDirs[pIdx])
            let minCos: Float = ph.isFace ? 0.22 : 0.15
            if cosA < minCos { return nil }
            let R = ph.R, t = ph.t
            let z = R[6] * P.x + R[7] * P.y + R[8] * P.z + t[2]
            if z < 0.05 { return nil }
            let uf = ph.fx * (R[0] * P.x + R[1] * P.y + R[2] * P.z + t[0]) / z + ph.cx
            let vf = ph.fy * (R[3] * P.x + R[4] * P.y + R[5] * P.z + t[1]) / z + ph.cy
            let u0 = Int(floor(uf)), v0 = Int(floor(vf))
            if u0 < 0 || v0 < 0 || u0 + 1 >= ph.w || v0 + 1 >= ph.h { return nil }

            // Check Metal splat depth occlusion
            if !ph.depth.isEmpty {
                let du = min(ph.dw - 1, max(0, Int(uf * Float(ph.dw) / Float(ph.w))))
                let dv = min(ph.dh - 1, max(0, Int(vf * Float(ph.dh) / Float(ph.h))))
                let zBuf = ph.depth[dv * ph.dw + du]
                let zTol = ph.isFace ? (4.0 * h) : dTol
                if zBuf == 0 || abs(zBuf - z) > zTol { return nil }
            }

            // Smooth border feathering so face/body photo edges never leave splotches
            let un = uf / Float(ph.w), vn = vf / Float(ph.h)
            let edge = min(min(un, 1.0 - un), min(vn, 1.0 - vn))
            let eLo: Float = ph.isFace ? 0.08 : 0.03
            let eHi: Float = ph.isFace ? 0.26 : 0.14
            if edge <= eLo { return nil }
            let tEdge = min(1.0, (edge - eLo) / (eHi - eLo))
            let feather = tEdge * tEdge * (3.0 - 2.0 * tEdge)

            let fx = uf - Float(u0), fy = vf - Float(v0)
            let q00 = (v0 * ph.w + u0) * 4
            let q10 = q00 + 4
            let q01 = q00 + ph.w * 4
            let q11 = q01 + 4
            let inv255: Float = 1.0 / 255.0
            let c00 = SIMD3<Float>(Float(ph.rgba[q00]), Float(ph.rgba[q00 + 1]), Float(ph.rgba[q00 + 2])) * inv255
            let c10 = SIMD3<Float>(Float(ph.rgba[q10]), Float(ph.rgba[q10 + 1]), Float(ph.rgba[q10 + 2])) * inv255
            let c01 = SIMD3<Float>(Float(ph.rgba[q01]), Float(ph.rgba[q01 + 1]), Float(ph.rgba[q01 + 2])) * inv255
            let c11 = SIMD3<Float>(Float(ph.rgba[q11]), Float(ph.rgba[q11 + 1]), Float(ph.rgba[q11 + 2])) * inv255
            let col = (c00 * (1 - fx) + c10 * fx) * (1 - fy) + (c01 * (1 - fx) + c11 * fx) * fy
            let w = ph.weight * feather * cosA * cosA * cosA
            return (col, w, feather)
        }

        func samplePoint(_ P: SIMD3<Float>, _ nrm: SIMD3<Float>) -> SIMD3<Float> {
            var faceCol: SIMD3<Float>? = nil
            var faceBlend: Float = 0
            var bestCol = SIMD3<Float>(0.5, 0.5, 0.5)
            var bestScore: Float = -2.0
            var avgCol = SIMD3<Float>.zero
            var avgW: Float = 0
            for pIdx in 0..<photos.count {
                if let sp = samplePhoto(P, nrm, pIdx) {
                    if photos[pIdx].isFace {
                        faceCol = sp.col
                        let cosA = simd_dot(nrm, photoDirs[pIdx])
                        let cBlend = min(1.0, max(0.0, (cosA - 0.22) / 0.28))
                        faceBlend = sp.feather * cBlend
                    } else {
                        avgCol += sp.col * sp.w
                        avgW += sp.w
                        if sp.w > bestScore {
                            bestScore = sp.w
                            bestCol = sp.col
                        }
                    }
                }
            }
            for mIdx in 0..<maps.count {
                let s = sampleCam(P, mIdx)
                if !s.ok { continue }
                let align = max(0.05, abs(simd_dot(nrm, camDirs[mIdx])))
                let w = align * align
                avgCol += s.col * w
                avgW += w
                if w > bestScore {
                    bestScore = w
                    bestCol = s.col
                }
            }
            var otherCol = bestCol
            if avgW > 0 {
                let smooth = avgCol / avgW
                otherCol = simd_clamp(smooth * 0.65 + bestCol * 0.35, SIMD3(repeating: 0), SIMD3(repeating: 1))
            }
            if let fc = faceCol, faceBlend > 0 {
                return simd_clamp(otherCol * (1.0 - faceBlend) + fc * faceBlend, SIMD3(repeating: 0), SIMD3(repeating: 1))
            }
            return otherCol
        }

        for f in 0..<nt {
            let pA = positions[Int(indices[3 * f])]
            let pB = positions[Int(indices[3 * f + 1])]
            let pC = positions[Int(indices[3 * f + 2])]
            let e1 = pB - pA, e2 = pC - pA
            let nLen = simd_length(simd_cross(e1, e2))
            let nrm = nLen > 1e-8 ? (simd_cross(e1, e2) / nLen) : SIMD3<Float>(0, 1, 0)

            let gx = f % cols
            let gy = f / cols
            let ox = gx * cellPx
            let oy = gy * cellPx

            let u0 = (Float(ox) + 1.0) * invA
            let v0 = (Float(oy) + 1.0) * invA
            let u1 = (Float(ox + 1 + inner)) * invA
            let v1 = (Float(oy + 1 + inner)) * invA

            let baseV = UInt32(outP.count)
            outP.append(pA); outP.append(pB); outP.append(pC)
            outI.append(baseV); outI.append(baseV + 1); outI.append(baseV + 2)
            outUV.append(SIMD2(u0, v0))
            outUV.append(SIMD2(u1, v0))
            outUV.append(SIMD2(u0, v1))
            outC.append(samplePoint(pA, nrm))
            outC.append(samplePoint(pB, nrm))
            outC.append(samplePoint(pC, nrm))

            for py in 0..<cellPx {
                for px in 0..<cellPx {
                    var s = min(1.0, max(0.0, (Float(px) - 0.5) / Float(inner)))
                    var t = min(1.0, max(0.0, (Float(py) - 0.5) / Float(inner)))
                    if s + t > 1.0 {
                        let inv = 1.0 / (s + t)
                        s *= inv
                        t *= inv
                    }
                    let P = pA + e1 * s + e2 * t
                    let col = samplePoint(P, nrm)
                    let pix = ((oy + py) * actualAtlas + (ox + px)) * 4
                    rgba[pix + 0] = UInt8(min(255, max(0, Int((col.x * 255.0).rounded()))))
                    rgba[pix + 1] = UInt8(min(255, max(0, Int((col.y * 255.0).rounded()))))
                    rgba[pix + 2] = UInt8(min(255, max(0, Int((col.z * 255.0).rounded()))))
                    rgba[pix + 3] = 255
                }
            }
        }

        var texData: Data? = nil
        let cs = CGColorSpaceCreateDeviceRGB()
        if let provider = CGDataProvider(data: Data(rgba) as CFData),
           let cgImg = CGImage(
            width: actualAtlas, height: actualAtlas,
            bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: actualAtlas * 4,
            space: cs, bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.premultipliedLast.rawValue),
            provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent
           ) {
            texData = UIImage(cgImage: cgImg).jpegData(compressionQuality: 0.92)
        }
        return (outP, outI, outUV, outC, texData)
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
        var sources = [posSrc, normSrc]
        if mesh.uvs.count == mesh.positions.count {
            let uvSrc = SCNGeometrySource(
                data: mesh.uvs.withUnsafeBufferPointer { Data(buffer: $0) },
                semantic: .texcoord,
                vectorCount: mesh.uvs.count,
                usesFloatComponents: true,
                componentsPerVector: 2,
                bytesPerComponent: 4,
                dataOffset: 0,
                dataStride: MemoryLayout<SIMD2<Float>>.stride
            )
            sources.append(uvSrc)
        } else {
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
            sources.append(colSrc)
        }
        let elem = SCNGeometryElement(
            data: mesh.indices.withUnsafeBufferPointer { Data(buffer: $0) },
            primitiveType: .triangles,
            primitiveCount: mesh.indices.count / 3,
            bytesPerIndex: 4
        )
        let geo = SCNGeometry(sources: sources, elements: [elem])
        let mat = SCNMaterial()
        mat.lightingModel = .physicallyBased
        mat.roughness.contents = 0.85
        mat.metalness.contents = 0.0
        if let texData = mesh.textureData, let img = UIImage(data: texData) {
            mat.diffuse.contents = img
        }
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

        let uvOff = bin.count
        let hasUV = mesh.uvs.count == mesh.positions.count && mesh.textureData != nil
        if hasUV {
            for uv in mesh.uvs {
                var f = (uv.x, uv.y)
                withUnsafeBytes(of: &f) { bin.append(contentsOf: $0) }
            }
        }
        let uvLen = hasUV ? mesh.uvs.count * 8 : 0

        let idxOff = bin.count
        for idx in mesh.indices {
            var u = idx.littleEndian
            withUnsafeBytes(of: &u) { bin.append(contentsOf: $0) }
        }
        let idxLen = mesh.indices.count * 4
        while bin.count % 4 != 0 { bin.append(0) }

        let texOff = bin.count
        let texLen = (hasUV ? mesh.textureData?.count : nil) ?? 0
        if hasUV, let texData = mesh.textureData {
            bin.append(texData)
            while bin.count % 4 != 0 { bin.append(0) }
        }

        var bufferViews: [[String: Any]] = [
            ["buffer": 0, "byteOffset": 0, "byteLength": posLen, "target": 34962],
            ["buffer": 0, "byteOffset": normOff, "byteLength": normLen, "target": 34962],
            ["buffer": 0, "byteOffset": colOff, "byteLength": colLen, "target": 34962],
            ["buffer": 0, "byteOffset": idxOff, "byteLength": idxLen, "target": 34963]
        ]
        var accessors: [[String: Any]] = [
            ["bufferView": 0, "componentType": 5126, "count": mesh.positions.count, "type": "VEC3",
             "min": [lo.x, lo.y, lo.z], "max": [hi.x, hi.y, hi.z]],
            ["bufferView": 1, "componentType": 5126, "count": mesh.normals.count, "type": "VEC3"],
            ["bufferView": 2, "componentType": 5126, "count": mesh.colors.count, "type": "VEC3"],
            ["bufferView": 3, "componentType": 5125, "count": mesh.indices.count, "type": "SCALAR"]
        ]
        var attrs: [String: Int] = ["POSITION": 0, "NORMAL": 1, "COLOR_0": 2]
        var prim: [String: Any] = ["attributes": attrs, "indices": 3]
        var jsonObj: [String: Any] = [
            "asset": ["version": "2.0", "generator": "splatify-ios"],
            "scene": 0,
            "scenes": [["nodes": [0]]],
            "nodes": [["mesh": 0]],
            "buffers": [["byteLength": bin.count]]
        ]
        if hasUV && texLen > 0 {
            let uvBV = bufferViews.count
            bufferViews.append(["buffer": 0, "byteOffset": uvOff, "byteLength": uvLen, "target": 34962])
            let imgBV = bufferViews.count
            bufferViews.append(["buffer": 0, "byteOffset": texOff, "byteLength": texLen])
            let uvAcc = accessors.count
            accessors.append(["bufferView": uvBV, "componentType": 5126, "count": mesh.uvs.count, "type": "VEC2"])
            attrs["TEXCOORD_0"] = uvAcc
            prim = ["attributes": attrs, "indices": 3, "material": 0]
            jsonObj["images"] = [["bufferView": imgBV, "mimeType": "image/jpeg"]]
            jsonObj["textures"] = [["source": 0]]
            jsonObj["materials"] = [["pbrMetallicRoughness": ["baseColorTexture": ["index": 0], "metallicFactor": 0.0, "roughnessFactor": 0.85]]]
        }
        jsonObj["meshes"] = [["primitives": [prim]]]
        jsonObj["bufferViews"] = bufferViews
        jsonObj["accessors"] = accessors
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
