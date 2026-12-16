import Foundation
import SceneKit
import simd

public struct GeneratedMesh: Sendable {
    public var positions: [SIMD3<Float>]
    public var normals: [SIMD3<Float>]
    public var colors: [SIMD3<Float>]
    public var indices: [UInt32]
}

public enum NativeMesher {
    /// 1:1 Swift port of public/js/mesh.js (splatMesh + blur3 + surfaceNets + largestPiece + taubin)
    public static func extract(
        cloud: GaussianCloud,
        view: ViewJSON,
        wholeScene: Bool,
        targetHeightMM: Float = 100,
        thicken: Bool = false,
        res: Int = 180
    ) -> GeneratedMesh {
        guard cloud.count > 0 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        // 1. Filter solid splats (alpha > 0.1) inside view.box when Subject only
        var solid: [Int] = []
        solid.reserveCapacity(cloud.count / 2)
        if !wholeScene, let box = view.box, box.c.count >= 3, box.up.count >= 3 {
            let c = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
            let up = simd_normalize(SIMD3<Float>(Float(box.up[0]), Float(box.up[1]), Float(box.up[2])))
            let r2 = Float(box.r * box.r)
            let floorH = box.floor.map { Float($0) }
            let topH = Float(box.top ?? 1e9)
            for i in 0..<cloud.count {
                if cloud.opacities[i] <= 0.1 { continue }
                let v = cloud.positions[i] - c
                let h = simd_dot(v, up)
                if h > topH { continue }
                if let floorH, h < floorH { continue }
                let rad = v - up * h
                if simd_length_squared(rad) <= r2 { solid.append(i) }
            }
        } else {
            for i in 0..<cloud.count where cloud.opacities[i] > 0.1 {
                solid.append(i)
            }
        }
        guard solid.count >= 50 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        // 2. 1%..99% percentile bounds on each axis + padding (matching mesh.js)
        func pct(_ axis: Int, _ q: Double) -> Float {
            var vals = [Float]()
            vals.reserveCapacity(solid.count)
            for idx in solid {
                let p = cloud.positions[idx]
                vals.append(axis == 0 ? p.x : (axis == 1 ? p.y : p.z))
            }
            vals.sort()
            let k = min(vals.count - 1, max(0, Int(floor(q * Double(vals.count)))))
            return vals[k]
        }

        var lo = SIMD3<Float>(pct(0, 0.01), pct(1, 0.01), pct(2, 0.01))
        var hi = SIMD3<Float>(pct(0, 0.99), pct(1, 0.99), pct(2, 0.99))
        let ext0 = max(hi.x - lo.x, max(hi.y - lo.y, hi.z - lo.z))
        let h = max(1e-5, 1.2 * ext0 / Float(res))
        let pad = 0.1 * ext0 + 3.0 * h
        lo -= SIMD3<Float>(repeating: pad)
        hi += SIMD3<Float>(repeating: pad)

        let NX = max(2, Int(ceil((hi.x - lo.x) / h)) + 1)
        let NY = max(2, Int(ceil((hi.y - lo.y) / h)) + 1)
        let NZ = max(2, Int(ceil((hi.z - lo.z) / h)) + 1)
        let NXY = NX * NY
        let total = NX * NY * NZ

        var dens = [Float](repeating: 0, count: total)
        var colR = [Float](repeating: 0, count: total)
        var colG = [Float](repeating: 0, count: total)
        var colB = [Float](repeating: 0, count: total)
        var wsum = [Float](repeating: 0, count: total)

        let maxR = 6
        let needle: Float = 4.0
        let minS = max(1e-6, h / 3.0)
        let invH = 1.0 / h

        // 3. Anisotropic Gaussian density splatting (exact M = R diag(1/s^2) R^T)
        for idx in solid {
            let a = cloud.opacities[idx]
            let sRaw = cloud.scales[idx]
            var sArr = [sRaw.x, sRaw.y, sRaw.z].sorted()
            let cap = needle * sArr[1]
            let sx = min(sRaw.x, cap)
            let sy = min(sRaw.y, cap)
            let sz = min(sRaw.z, cap)
            let reach = 3.0 * max(sx, max(sy, sz))
            if reach > Float(maxR) * h * 2.0 { continue }

            let q = cloud.rotations[idx] // (w, x, y, z)
            let w = q.x, x = q.y, y = q.z, z = q.w
            let r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - w * z), r02 = 2 * (x * z + w * y)
            let r10 = 2 * (x * y + w * z),     r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - w * x)
            let r20 = 2 * (x * z - w * y),     r21 = 2 * (y * z + w * x),     r22 = 1 - 2 * (x * x + y * y)

            let iv0 = 1.0 / pow(max(sx, minS), 2)
            let iv1 = 1.0 / pow(max(sy, minS), 2)
            let iv2 = 1.0 / pow(max(sz, minS), 2)

            let m00 = r00 * iv0 * r00 + r01 * iv1 * r01 + r02 * iv2 * r02
            let m01 = r00 * iv0 * r10 + r01 * iv1 * r11 + r02 * iv2 * r12
            let m02 = r00 * iv0 * r20 + r01 * iv1 * r21 + r02 * iv2 * r22
            let m11 = r10 * iv0 * r10 + r11 * iv1 * r11 + r12 * iv2 * r12
            let m12 = r10 * iv0 * r20 + r11 * iv1 * r21 + r12 * iv2 * r22
            let m22 = r20 * iv0 * r20 + r21 * iv1 * r21 + r22 * iv2 * r22

            let p = cloud.positions[idx]
            let cr = min(maxR, Int(ceil(max(reach, h) * invH)))
            let gx = Int(((p.x - lo.x) * invH).rounded())
            let gy = Int(((p.y - lo.y) * invH).rounded())
            let gz = Int(((p.z - lo.z) * invH).rounded())
            let c = cloud.colors[idx]

            let z0 = max(0, gz - cr), z1 = min(NZ - 1, gz + cr)
            let y0 = max(0, gy - cr), y1 = min(NY - 1, gy + cr)
            let x0 = max(0, gx - cr), x1 = min(NX - 1, gx + cr)
            if z0 > z1 || y0 > y1 || x0 > x1 { continue }

            for zz in z0...z1 {
                let dz = lo.z + Float(zz) * h - p.z
                let zOff = zz * NXY
                for yy in y0...y1 {
                    let dy = lo.y + Float(yy) * h - p.y
                    let yzOff = zOff + yy * NX
                    for xx in x0...x1 {
                        let dx = lo.x + Float(xx) * h - p.x
                        let qVal = dx * (m00 * dx + m01 * dy + m02 * dz)
                                 + dy * (m01 * dx + m11 * dy + m12 * dz)
                                 + dz * (m02 * dx + m12 * dy + m22 * dz)
                        if qVal > 9.0 { continue }
                        let g = a * exp(-0.5 * qVal)
                        let v = yzOff + xx
                        dens[v] += g
                        wsum[v] += g
                        colR[v] += g * c.x
                        colG[v] += g * c.y
                        colB[v] += g * c.z
                    }
                }
            }
        }

        // 4. Separable 3D Gaussian blur (sigma = 1.2 cells, matching blur3 in mesh.js)
        let blurSigma: Float = thicken ? 1.5 : 1.2
        blur3(&dens, NX: NX, NY: NY, NZ: NZ, sigma: blurSigma)
        blur3(&colR, NX: NX, NY: NY, NZ: NZ, sigma: blurSigma)
        blur3(&colG, NX: NX, NY: NY, NZ: NZ, sigma: blurSigma)
        blur3(&colB, NX: NX, NY: NY, NZ: NZ, sigma: blurSigma)
        blur3(&wsum, NX: NX, NY: NY, NZ: NZ, sigma: blurSigma)

        // 5. Surface Nets dual-contouring (iso = 0.3, or 0.22 when thickened)
        let iso: Float = thicken ? 0.22 : 0.30
        let nX1 = NX - 1, nY1 = NY - 1, nZ1 = NZ - 1
        var cellVert = [Int32](repeating: -1, count: total)
        var positions: [SIMD3<Float>] = []
        var colors: [SIMD3<Float>] = []

        let corners: [(Int, Int, Int)] = [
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
                        let v = dens[base + corners[c].0 + corners[c].1 * NX + corners[c].2 * NXY] - iso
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
                            let pa = SIMD3<Float>(Float(corners[ea].0), Float(corners[ea].1), Float(corners[ea].2))
                            let pb = SIMD3<Float>(Float(corners[eb].0), Float(corners[eb].1), Float(corners[eb].2))
                            sum += pa + (pb - pa) * t
                            hits += 1
                        }
                    }
                    guard hits > 0 else { continue }
                    let local = sum / hits
                    let worldP = lo + (SIMD3<Float>(Float(x), Float(y), Float(z)) + local) * h

                    // Color from 8 corners of the cell (matching mesh.js colorOf)
                    var crSum: Float = 0, cgSum: Float = 0, cbSum: Float = 0, ww: Float = 0
                    for c in 0..<8 {
                        let cv = base + corners[c].0 + corners[c].1 * NX + corners[c].2 * NXY
                        crSum += colR[cv]
                        cgSum += colG[cv]
                        cbSum += colB[cv]
                        ww += wsum[cv]
                    }
                    let col = ww > 1e-6 ? SIMD3<Float>(crSum / ww, cgSum / ww, cbSum / ww) : SIMD3<Float>(0.5, 0.5, 0.5)

                    cellVert[base] = Int32(positions.count)
                    positions.append(worldP)
                    colors.append(simd_clamp(col, SIMD3(repeating: 0), SIMD3(repeating: 1)))
                }
            }
        }

        var indices: [UInt32] = []
        func emitQuad(_ a: Int32, _ b: Int32, _ c: Int32, _ d: Int32, flip: Bool) {
            guard a >= 0, b >= 0, c >= 0, d >= 0 else { return }
            let ua = UInt32(a), ub = UInt32(b), uc = UInt32(c), ud = UInt32(d)
            if flip {
                indices.append(contentsOf: [ua, uc, ub, ua, ud, uc])
            } else {
                indices.append(contentsOf: [ua, ub, uc, ua, uc, ud])
            }
        }

        for z in 1..<nZ1 {
            for y in 1..<nY1 {
                for x in 1..<nX1 {
                    let base = z * NXY + y * NX + x
                    let v0 = dens[base] >= iso
                    if (dens[base + 1] >= iso) != v0 {
                        emitQuad(cellVert[base - NX - NXY], cellVert[base - NXY], cellVert[base], cellVert[base - NX], flip: !v0)
                    }
                    if (dens[base + NX] >= iso) != v0 {
                        emitQuad(cellVert[base - 1 - NXY], cellVert[base - 1], cellVert[base], cellVert[base - NXY], flip: !v0)
                    }
                    if (dens[base + NXY] >= iso) != v0 {
                        emitQuad(cellVert[base - 1 - NX], cellVert[base - NX], cellVert[base], cellVert[base - 1], flip: !v0)
                    }
                }
            }
        }

        guard !positions.isEmpty, !indices.isEmpty else {
            return GeneratedMesh(positions: [], normals: [], colors: [], indices: [])
        }

        // 6. Keep only the largest connected piece (matching largestPiece in mesh.js)
        (positions, colors, indices) = largestPiece(positions: positions, colors: colors, indices: indices)

        // 7. 8 passes of Taubin smoothing (matching taubin in mesh.js: lambda = 0.5, mu = -0.53)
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
                let avg = nbrSum[i] / Float(nbrCnt[i])
                positions[i] += (avg - positions[i]) * factor
            }
        }
        for _ in 0..<8 {
            smoothPass(0.5)
            smoothPass(-0.53)
        }

        // 8. Orient +Y up, center at origin, and scale to targetHeightMM
        var mLo = SIMD3<Float>(repeating: .infinity)
        var mHi = SIMD3<Float>(repeating: -.infinity)
        for p in positions {
            mLo = simd_min(mLo, p)
            mHi = simd_max(mHi, p)
        }
        let meshCenter = (mLo + mHi) * 0.5
        let height = max(1e-4, mHi.y - mLo.y)
        let scaleM = (targetHeightMM * 0.001) / height
        for i in 0..<positions.count {
            var p = (positions[i] - meshCenter) * scaleM
            p.y = -p.y
            positions[i] = p
        }
        for t in stride(from: 0, to: indices.count, by: 3) {
            indices.swapAt(t + 1, t + 2)
        }

        // 9. Smooth vertex normals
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

    private static func blur3(_ a: inout [Float], NX: Int, NY: Int, NZ: Int, sigma: Float) {
        let r = Int(ceil(2.5 * sigma))
        let k = (0..<(2 * r + 1)).map { i -> Float in
            let d = Float(i - r) / sigma
            return exp(-0.5 * d * d)
        }
        let ks = k.reduce(0, +)
        let w = k.map { $0 / ks }
        let NXY = NX * NY
        var tmp = [Float](repeating: 0, count: a.count)

        // X
        for z in 0..<NZ {
            for y in 0..<NY {
                let row = z * NXY + y * NX
                for x in 0..<NX {
                    var s: Float = 0
                    for i in 0..<w.count {
                        let xx = min(NX - 1, max(0, x + i - r))
                        s += w[i] * a[row + xx]
                    }
                    tmp[row + x] = s
                }
            }
        }
        // Y
        for z in 0..<NZ {
            for y in 0..<NY {
                for x in 0..<NX {
                    var s: Float = 0
                    for i in 0..<w.count {
                        let yy = min(NY - 1, max(0, y + i - r))
                        s += w[i] * tmp[z * NXY + yy * NX + x]
                    }
                    a[z * NXY + y * NX + x] = s
                }
            }
        }
        // Z
        tmp = a
        for z in 0..<NZ {
            for y in 0..<NY {
                let row = z * NXY + y * NX
                for x in 0..<NX {
                    var s: Float = 0
                    for i in 0..<w.count {
                        let zz = min(NZ - 1, max(0, z + i - r))
                        s += w[i] * tmp[zz * NXY + y * NX + x]
                    }
                    a[row + x] = s
                }
            }
        }
    }

    private static func largestPiece(
        positions: [SIMD3<Float>],
        colors: [SIMD3<Float>],
        indices: [UInt32]
    ) -> ([SIMD3<Float>], [SIMD3<Float>], [UInt32]) {
        let nV = positions.count
        var adj = [[Int]](repeating: [], count: nV)
        for t in stride(from: 0, to: indices.count, by: 3) {
            let a = Int(indices[t]), b = Int(indices[t + 1]), c = Int(indices[t + 2])
            adj[a].append(b); adj[a].append(c)
            adj[b].append(a); adj[b].append(c)
            adj[c].append(a); adj[c].append(b)
        }
        var seen = [Bool](repeating: false, count: nV)
        var bestVerts: [Int] = []
        var stack: [Int] = []
        for i in 0..<nV where !seen[i] {
            var comp: [Int] = []
            seen[i] = true
            stack.append(i)
            while let u = stack.popLast() {
                comp.append(u)
                for v in adj[u] where !seen[v] {
                    seen[v] = true
                    stack.append(v)
                }
            }
            if comp.count > bestVerts.count { bestVerts = comp }
        }
        var remap = [Int32](repeating: -1, count: nV)
        var outP: [SIMD3<Float>] = []
        var outC: [SIMD3<Float>] = []
        outP.reserveCapacity(bestVerts.count)
        outC.reserveCapacity(bestVerts.count)
        for (newIdx, oldIdx) in bestVerts.enumerated() {
            remap[oldIdx] = Int32(newIdx)
            outP.append(positions[oldIdx])
            outC.append(colors[oldIdx])
        }
        var outI: [UInt32] = []
        outI.reserveCapacity(indices.count)
        for t in stride(from: 0, to: indices.count, by: 3) {
            let a = remap[Int(indices[t])], b = remap[Int(indices[t + 1])], c = remap[Int(indices[t + 2])]
            if a >= 0, b >= 0, c >= 0 {
                outI.append(UInt32(a)); outI.append(UInt32(b)); outI.append(UInt32(c))
            }
        }
        return (outP, outC, outI)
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
