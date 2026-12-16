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
    /// Extracts a watertight, colored triangle mesh from a GaussianCloud using dual Surface Nets on a 3D density grid.
    public static func extract(
        cloud: GaussianCloud,
        view: ViewJSON,
        wholeScene: Bool,
        targetHeightMM: Float = 100,
        thicken: Bool = false,
        gridRes: Int = 88
    ) -> GeneratedMesh {
        guard cloud.count > 0 else { return GeneratedMesh(positions: [], normals: [], colors: [], indices: []) }

        // 1. Select splats (subject box vs whole scene)
        var center = SIMD3<Float>(0, 0, 0)
        var radius: Float = 1.5
        if let box = view.box, box.c.count >= 3 {
            center = SIMD3<Float>(Float(box.c[0]), Float(box.c[1]), Float(box.c[2]))
            radius = max(0.3, Float(box.r) * (wholeScene ? 2.4 : 1.15))
        } else {
            var lo = SIMD3<Float>(repeating: .infinity)
            var hi = SIMD3<Float>(repeating: -.infinity)
            let step = max(1, cloud.count / 10000)
            for i in stride(from: 0, to: cloud.count, by: step) {
                lo = simd_min(lo, cloud.positions[i])
                hi = simd_max(hi, cloud.positions[i])
            }
            center = (lo + hi) * 0.5
            radius = max(0.3, simd_length(hi - lo) * 0.55)
        }

        let minB = center - SIMD3<Float>(repeating: radius)
        let maxB = center + SIMD3<Float>(repeating: radius)
        let span = maxB - minB
        let voxelSize = (span.x) / Float(gridRes - 1)
        let invVoxel = 1.0 / max(1e-5, voxelSize)

        var density = [Float](repeating: 0, count: gridRes * gridRes * gridRes)
        var colAccum = [SIMD3<Float>](repeating: .zero, count: gridRes * gridRes * gridRes)
        var colWeight = [Float](repeating: 0, count: gridRes * gridRes * gridRes)

        let r2Max = radius * radius * 1.25
        let minAlpha: Float = 0.03
        let splatStride = cloud.count > 250_000 ? max(1, cloud.count / 250_000) : 1

        for i in stride(from: 0, to: cloud.count, by: splatStride) {
            let a = cloud.opacities[i]
            if a < minAlpha { continue }
            let p = cloud.positions[i]
            if simd_length_squared(p - center) > r2Max { continue }

            let gx = (p.x - minB.x) * invVoxel
            let gy = (p.y - minB.y) * invVoxel
            let gz = (p.z - minB.z) * invVoxel
            if gx < 1 || gx >= Float(gridRes - 2) || gy < 1 || gy >= Float(gridRes - 2) || gz < 1 || gz >= Float(gridRes - 2) {
                continue
            }

            let s = cloud.scales[i]
            let sMax = max(s.x, max(s.y, s.z))
            let radVox = min(3.5, max(thicken ? 1.5 : 1.0, (sMax * 1.8) * invVoxel))
            let rCeil = Int(ceil(radVox))
            let ix0 = max(0, Int(floor(gx)) - rCeil)
            let ix1 = min(gridRes - 1, Int(ceil(gx)) + rCeil)
            let iy0 = max(0, Int(floor(gy)) - rCeil)
            let iy1 = min(gridRes - 1, Int(ceil(gy)) + rCeil)
            let iz0 = max(0, Int(floor(gz)) - rCeil)
            let iz1 = min(gridRes - 1, Int(ceil(gz)) + rCeil)
            let invSig2 = 1.0 / max(0.35, radVox * radVox * 0.45)
            let col = cloud.colors[i]

            for z in iz0...iz1 {
                let dz = Float(z) - gz
                let zOff = z * gridRes * gridRes
                for y in iy0...iy1 {
                    let dy = Float(y) - gy
                    let yzOff = zOff + y * gridRes
                    for x in ix0...ix1 {
                        let dx = Float(x) - gx
                        let d2 = dx * dx + dy * dy + dz * dz
                        if d2 > radVox * radVox { continue }
                        let w = a * exp(-d2 * invSig2)
                        let idx = yzOff + x
                        density[idx] += w
                        colAccum[idx] += col * w
                        colWeight[idx] += w
                    }
                }
            }
        }

        // 2. Surface Nets dual-contouring over active cells
        let iso: Float = thicken ? 0.22 : 0.34
        let n1 = gridRes - 1
        var cellVert = [Int32](repeating: -1, count: n1 * n1 * n1)
        var positions: [SIMD3<Float>] = []
        var colors: [SIMD3<Float>] = []

        @inline(__always)
        func dAt(_ x: Int, _ y: Int, _ z: Int) -> Float {
            density[(z * gridRes + y) * gridRes + x] - iso
        }

        let corners: [(Int, Int, Int)] = [
            (0,0,0), (1,0,0), (0,1,0), (1,1,0),
            (0,0,1), (1,0,1), (0,1,1), (1,1,1)
        ]
        let edges: [(Int, Int)] = [
            (0,1), (2,3), (4,5), (6,7),
            (0,2), (1,3), (4,6), (5,7),
            (0,4), (1,5), (2,6), (3,7)
        ]

        for z in 0..<n1 {
            for y in 0..<n1 {
                for x in 0..<n1 {
                    var mask = 0
                    var vals = [Float](repeating: 0, count: 8)
                    for c in 0..<8 {
                        let v = dAt(x + corners[c].0, y + corners[c].1, z + corners[c].2)
                        vals[c] = v
                        if v >= 0 { mask |= (1 << c) }
                    }
                    if mask == 0 || mask == 255 { continue }

                    var sum = SIMD3<Float>(0, 0, 0)
                    var hits: Float = 0
                    for (a, b) in edges {
                        let va = vals[a], vb = vals[b]
                        if (va >= 0) != (vb >= 0) {
                            let t = va / (va - vb)
                            let pa = SIMD3<Float>(Float(corners[a].0), Float(corners[a].1), Float(corners[a].2))
                            let pb = SIMD3<Float>(Float(corners[b].0), Float(corners[b].1), Float(corners[b].2))
                            sum += pa + (pb - pa) * t
                            hits += 1
                        }
                    }
                    guard hits > 0 else { continue }
                    let local = sum / hits
                    let worldP = minB + (SIMD3<Float>(Float(x), Float(y), Float(z)) + local) * voxelSize

                    // Sample color from surrounding grid nodes
                    let cx = min(gridRes - 1, max(0, x + Int(local.x.rounded())))
                    let cy = min(gridRes - 1, max(0, y + Int(local.y.rounded())))
                    let cz = min(gridRes - 1, max(0, z + Int(local.z.rounded())))
                    let cIdx = (cz * gridRes + cy) * gridRes + cx
                    let cw = colWeight[cIdx]
                    let col = cw > 1e-5 ? (colAccum[cIdx] / cw) : SIMD3<Float>(0.7, 0.7, 0.7)

                    cellVert[(z * n1 + y) * n1 + x] = Int32(positions.count)
                    positions.append(worldP)
                    colors.append(simd_clamp(col, SIMD3(repeating: 0), SIMD3(repeating: 1)))
                }
            }
        }

        // 3. Emit quads (split into 2 triangles) across sign-changing grid edges
        var indices: [UInt32] = []
        @inline(__always)
        func cv(_ x: Int, _ y: Int, _ z: Int) -> Int32 {
            guard x >= 0, x < n1, y >= 0, y < n1, z >= 0, z < n1 else { return -1 }
            return cellVert[(z * n1 + y) * n1 + x]
        }

        func emitQuad(_ a: Int32, _ b: Int32, _ c: Int32, _ d: Int32, flip: Bool) {
            guard a >= 0, b >= 0, c >= 0, d >= 0 else { return }
            let ua = UInt32(a), ub = UInt32(b), uc = UInt32(c), ud = UInt32(d)
            if flip {
                indices.append(contentsOf: [ua, uc, ub, ua, ud, uc])
            } else {
                indices.append(contentsOf: [ua, ub, uc, ua, uc, ud])
            }
        }

        for z in 1..<n1 {
            for y in 1..<n1 {
                for x in 1..<n1 {
                    let v0 = dAt(x, y, z) >= 0
                    if (dAt(x + 1, y, z) >= 0) != v0 {
                        emitQuad(cv(x, y - 1, z - 1), cv(x, y, z - 1), cv(x, y, z), cv(x, y - 1, z), flip: !v0)
                    }
                    if (dAt(x, y + 1, z) >= 0) != v0 {
                        emitQuad(cv(x - 1, y, z - 1), cv(x - 1, y, z), cv(x, y, z), cv(x, y, z - 1), flip: !v0)
                    }
                    if (dAt(x, y, z + 1) >= 0) != v0 {
                        emitQuad(cv(x - 1, y - 1, z), cv(x, y - 1, z), cv(x, y, z), cv(x - 1, y, z), flip: !v0)
                    }
                }
            }
        }

        guard !positions.isEmpty, !indices.isEmpty else {
            return GeneratedMesh(positions: [], normals: [], colors: [], indices: [])
        }

        // 4. Orient +Y up, center at origin, and scale to targetHeightMM (meters for GLB/USDZ, mm for STL)
        var lo = SIMD3<Float>(repeating: .infinity)
        var hi = SIMD3<Float>(repeating: -.infinity)
        for p in positions {
            lo = simd_min(lo, p)
            hi = simd_max(hi, p)
        }
        let meshCenter = (lo + hi) * 0.5
        let height = max(1e-4, hi.y - lo.y)
        let scaleM = (targetHeightMM * 0.001) / height
        for i in 0..<positions.count {
            var p = (positions[i] - meshCenter) * scaleM
            p.y = -p.y // OpenCV Y-down -> standard Y-up
            positions[i] = p
        }

        // Reverse triangle winding after Y-flip so normals point outward
        for t in stride(from: 0, to: indices.count, by: 3) {
            indices.swapAt(t + 1, t + 2)
        }

        // 5. Compute smooth vertex normals
        var normals = [SIMD3<Float>](repeating: .zero, count: positions.count)
        for t in stride(from: 0, to: indices.count, by: 3) {
            let i0 = Int(indices[t]), i1 = Int(indices[t + 1]), i2 = Int(indices[t + 2])
            let e1 = positions[i1] - positions[i0]
            let e2 = positions[i2] - positions[i0]
            let n = simd_cross(e1, e2)
            normals[i0] += n
            normals[i1] += n
            normals[i2] += n
        }
        for i in 0..<normals.count {
            let len = simd_length(normals[i])
            normals[i] = len > 1e-8 ? (normals[i] / len) : SIMD3<Float>(0, 1, 0)
        }

        return GeneratedMesh(positions: positions, normals: normals, colors: colors, indices: indices)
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
        mat.lightingModel = .physicallyBased
        mat.roughness.contents = 0.65
        mat.metalness.contents = 0.05
        mat.isDoubleSided = true
        geo.materials = [mat]
        return SCNNode(geometry: geo)
    }

    public static func exportOBJ(_ mesh: GeneratedMesh) -> Data {
        var out = "# splatify 3D model\n"
        out.reserveCapacity(mesh.positions.count * 48 + mesh.indices.count * 12)
        for i in 0..<mesh.positions.count {
            let p = mesh.positions[i] * 1000.0 // mm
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
        appendU32(0x46546C67) // "glTF"
        appendU32(2)
        appendU32(totalLen)
        appendU32(UInt32(jsonData.count))
        appendU32(0x4E4F534A) // "JSON"
        glb.append(jsonData)
        appendU32(UInt32(bin.count))
        appendU32(0x004E4942) // "BIN\0"
        glb.append(bin)
        return glb
    }
}
