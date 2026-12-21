import Foundation
import simd

public struct GaussianCloud: Sendable {
    public var positions: [SIMD3<Float>]
    public var scales: [SIMD3<Float>]      // linear scale
    public var rotations: [SIMD4<Float>]   // (w, x, y, z) unit quaternion
    public var colors: [SIMD3<Float>]      // 0..1 RGB (DC)
    public var opacities: [Float]          // 0..1 linear alpha

    public var count: Int { positions.count }

    public init(
        positions: [SIMD3<Float>] = [],
        scales: [SIMD3<Float>] = [],
        rotations: [SIMD4<Float>] = [],
        colors: [SIMD3<Float>] = [],
        opacities: [Float] = []
    ) {
        self.positions = positions
        self.scales = scales
        self.rotations = rotations
        self.colors = colors
        self.opacities = opacities
    }
}

public struct ViewCam: Codable, Sendable {
    public var R: [Double]
    public var t: [Double]
    public var f: Double
    public var fy: Double?
    public var cx: Double?
    public var cy: Double?
    public var w: Int
    public var h: Int
}

public struct ViewBox: Codable, Sendable {
    public var c: [Double]
    public var up: [Double]
    public var floor: Double?
    public var plane: Double?
    public var r: Double
    public var top: Double?
}

public struct PhotoCam: Codable, Sendable {
    public var R: [Double]
    public var t: [Double]
    public var f: Double
    public var fy: Double?
    public var cx: Double?
    public var cy: Double?
    public var w: Int
    public var h: Int
    public var file: String
    public var hR: [Double]?
    public var ht: [Double]?
}

public struct ViewJSON: Codable, Sendable {
    public var registered: Int?
    public var target: [Double]
    public var eye: [Double]
    public var up: [Double]
    public var room: Bool?
    public var sky: Double?
    public var box: ViewBox?
    public var cams: [ViewCam]?
    public var faces: [PhotoCam]?
    public var bodies: [PhotoCam]?
}

public enum PlyError: Error, LocalizedError {
    case invalidHeader
    case unsupportedFormat(String)

    public var errorDescription: String? {
        switch self {
        case .invalidHeader: return "Invalid .ply header"
        case .unsupportedFormat(let m): return "Unsupported .ply format: \(m)"
        }
    }
}

public enum PlyIO {
    private static let shC0: Float = 0.28209479177387814
    private static let chunkSize = 256

    public static func read(data: Data) throws -> GaussianCloud {
        let scanLen = min(data.count, 65536)
        let prefix = data.prefix(scanLen)
        let lfMarker = Data("end_header\n".utf8)
        let crlfMarker = Data("end_header\r\n".utf8)
        let endRange = prefix.range(of: lfMarker) ?? prefix.range(of: crlfMarker)
        guard let endRange,
              let headerText = String(data: prefix[..<endRange.lowerBound], encoding: .utf8) else {
            throw PlyError.invalidHeader
        }
        let bodyOffset = endRange.upperBound
        let lines = headerText.split(whereSeparator: \.isNewline).map(String.init)
        guard lines.first?.hasPrefix("ply") == true else { throw PlyError.invalidHeader }

        struct Prop { let type: String; let name: String }
        struct Elem { let name: String; let count: Int; var props: [Prop] = [] }
        var elements: [Elem] = []
        for line in lines {
            let parts = line.split(whereSeparator: \.isWhitespace).map(String.init)
            if parts.count >= 3 && parts[0] == "element" {
                elements.append(Elem(name: parts[1], count: Int(parts[2]) ?? 0))
            } else if parts.count >= 3 && parts[0] == "property" && !elements.isEmpty {
                elements[elements.count - 1].props.append(Prop(type: parts[1], name: parts[2]))
            }
        }

        guard let vert = elements.first(where: { $0.name == "vertex" }) else {
            throw PlyError.unsupportedFormat("missing vertex element")
        }
        let n = vert.count
        let isCompressed = vert.props.contains { $0.name == "packed_position" }

        if isCompressed {
            guard let chunkElem = elements.first(where: { $0.name == "chunk" }) else {
                throw PlyError.unsupportedFormat("missing chunk element")
            }
            let chunkBytes = chunkElem.count * 18 * 4
            let vertOffset = bodyOffset + chunkBytes
            guard data.count >= vertOffset + n * 16 else { throw PlyError.invalidHeader }

            var cloud = GaussianCloud()
            cloud.positions.reserveCapacity(n)
            cloud.scales.reserveCapacity(n)
            cloud.rotations.reserveCapacity(n)
            cloud.colors.reserveCapacity(n)
            cloud.opacities.reserveCapacity(n)

            data.withUnsafeBytes { raw in
                let base = raw.baseAddress!
                let chunksRaw = base.advanced(by: bodyOffset)
                let verts = base.advanced(by: vertOffset)
                let cf: (Int) -> Float = { idx in chunksRaw.loadUnaligned(fromByteOffset: idx * 4, as: Float.self) }

                let unorm: (UInt32, Int) -> Float = { v, bits in
                    let mask = UInt32((1 << bits) - 1)
                    return Float(v & mask) / Float(mask)
                }
                let lerp: (Float, Float, Float) -> Float = { a, b, t in a + (b - a) * t }

                for i in 0..<n {
                    let c = (i / chunkSize) * 18
                    let p0 = verts.loadUnaligned(fromByteOffset: i * 16, as: UInt32.self)
                    let p1 = verts.loadUnaligned(fromByteOffset: i * 16 + 4, as: UInt32.self)
                    let p2 = verts.loadUnaligned(fromByteOffset: i * 16 + 8, as: UInt32.self)
                    let p3 = verts.loadUnaligned(fromByteOffset: i * 16 + 12, as: UInt32.self)

                    let x = lerp(cf(c + 0), cf(c + 3), unorm(p0 >> 21, 11))
                    let y = lerp(cf(c + 1), cf(c + 4), unorm(p0 >> 11, 10))
                    let z = lerp(cf(c + 2), cf(c + 5), unorm(p0, 11))
                    cloud.positions.append(SIMD3(x, y, z))

                    let sx = exp(lerp(cf(c + 6), cf(c + 9), unorm(p2 >> 21, 11)))
                    let sy = exp(lerp(cf(c + 7), cf(c + 10), unorm(p2 >> 11, 10)))
                    let sz = exp(lerp(cf(c + 8), cf(c + 11), unorm(p2, 11)))
                    cloud.scales.append(SIMD3(sx, sy, sz))

                    let big = Int((p1 >> 30) & 3)
                    let invSqrt2: Float = 0.70710678
                    var q = [Float](repeating: 0, count: 4)
                    var shift = 20
                    var sumSq: Float = 0
                    for j in 0..<4 where j != big {
                        let v = (unorm(p1 >> shift, 10) - 0.5) / invSqrt2
                        q[j] = v
                        sumSq += v * v
                        shift -= 10
                    }
                    q[big] = sqrt(max(0, 1 - sumSq))
                    cloud.rotations.append(simd_normalize(SIMD4(q[0], q[1], q[2], q[3])))

                    let cr = lerp(cf(c + 12), cf(c + 15), unorm(p3 >> 24, 8))
                    let cg = lerp(cf(c + 13), cf(c + 16), unorm(p3 >> 16, 8))
                    let cb = lerp(cf(c + 14), cf(c + 17), unorm(p3 >> 8, 8))
                    let ca = unorm(p3, 8)
                    cloud.colors.append(SIMD3(min(1, max(0, cr)), min(1, max(0, cg)), min(1, max(0, cb))))
                    cloud.opacities.append(ca)
                }
            }
            return cloud
        }

        // Standard float 3DGS .ply
        let names = vert.props.map(\.name)
        let stride = names.count
        guard vert.props.allSatisfy({ $0.type == "float" }),
              data.count >= bodyOffset + n * stride * 4 else {
            throw PlyError.unsupportedFormat("expected float properties")
        }
        func idx(_ name: String) -> Int? { names.firstIndex(of: name) }
        guard let ix = idx("x"), let iy = idx("y"), let iz = idx("z"),
              let is0 = idx("scale_0"), let is1 = idx("scale_1"), let is2 = idx("scale_2"),
              let ir0 = idx("rot_0"), let ir1 = idx("rot_1"), let ir2 = idx("rot_2"), let ir3 = idx("rot_3"),
              let idc0 = idx("f_dc_0"), let idc1 = idx("f_dc_1"), let idc2 = idx("f_dc_2"),
              let iop = idx("opacity") else {
            throw PlyError.unsupportedFormat("missing standard 3DGS properties")
        }

        var cloud = GaussianCloud()
        cloud.positions.reserveCapacity(n)
        cloud.scales.reserveCapacity(n)
        cloud.rotations.reserveCapacity(n)
        cloud.colors.reserveCapacity(n)
        cloud.opacities.reserveCapacity(n)

        data.withUnsafeBytes { raw in
            let base = raw.baseAddress!.advanced(by: bodyOffset)
            for i in 0..<n {
                let row = i * stride
                let f: (Int) -> Float = { k in base.loadUnaligned(fromByteOffset: (row + k) * 4, as: Float.self) }
                cloud.positions.append(SIMD3(f(ix), f(iy), f(iz)))
                cloud.scales.append(SIMD3(exp(f(is0)), exp(f(is1)), exp(f(is2))))
                cloud.rotations.append(simd_normalize(SIMD4(f(ir0), f(ir1), f(ir2), f(ir3))))
                let c = SIMD3(f(idc0), f(idc1), f(idc2)) * shC0 + SIMD3(repeating: 0.5)
                cloud.colors.append(simd_clamp(c, SIMD3(repeating: 0), SIMD3(repeating: 1)))
                cloud.opacities.append(1 / (1 + exp(-f(iop))))
            }
        }
        return cloud
    }

    public static func writeCompressed(cloud: GaussianCloud) -> Data {
        let n = cloud.count
        guard n > 0 else { return Data() }

        var lo = SIMD3<Float>(repeating: .infinity)
        var hi = SIMD3<Float>(repeating: -.infinity)
        for p in cloud.positions {
            lo = simd_min(lo, p)
            hi = simd_max(hi, p)
        }
        let frac: (Float, Float, Float) -> Float = { v, a, b in
            b > a ? min(1, max(0, (v - a) / (b - a))) : 0.5
        }
        let spread10: (UInt32) -> UInt32 = { v0 in
            var v = v0 & 0x3ff
            v = (v | (v << 16)) & 0x030000ff
            v = (v | (v << 8)) & 0x0300f00f
            v = (v | (v << 4)) & 0x030c30c3
            v = (v | (v << 2)) & 0x09249249
            return v
        }
        var codes = [(UInt32, Int)]()
        codes.reserveCapacity(n)
        for i in 0..<n {
            let p = cloud.positions[i]
            let qx = min(1023, UInt32(1024 * frac(p.x, lo.x, hi.x)))
            let qy = min(1023, UInt32(1024 * frac(p.y, lo.y, hi.y)))
            let qz = min(1023, UInt32(1024 * frac(p.z, lo.z, hi.z)))
            let code = (spread10(qx) << 2) | (spread10(qy) << 1) | spread10(qz)
            codes.append((code, i))
        }
        codes.sort { $0.0 < $1.0 }
        let order = codes.map(\.1)

        let chunks = (n + chunkSize - 1) / chunkSize
        var chunkData = [Float](repeating: 0, count: chunks * 18)
        var verts = [UInt32](repeating: 0, count: n * 4)

        let unorm: (Float, Int) -> UInt32 = { v, bits in
            let maxV = Float((1 << bits) - 1)
            return UInt32(min(maxV, max(0, (v * maxV + 0.5).rounded(.down))))
        }

        for c in 0..<chunks {
            let from = c * chunkSize
            let to = min(n, from + chunkSize)
            var mnPos = SIMD3<Float>(repeating: .infinity)
            var mxPos = SIMD3<Float>(repeating: -.infinity)
            var mnSc = SIMD3<Float>(repeating: .infinity)
            var mxSc = SIMD3<Float>(repeating: -.infinity)
            var mnCol = SIMD3<Float>(repeating: .infinity)
            var mxCol = SIMD3<Float>(repeating: -.infinity)

            for k in from..<to {
                let idx = order[k]
                let p = cloud.positions[idx]
                let ls = simd_clamp(SIMD3(log(max(1e-7, cloud.scales[idx].x)), log(max(1e-7, cloud.scales[idx].y)), log(max(1e-7, cloud.scales[idx].z))), SIMD3(repeating: -20), SIMD3(repeating: 20))
                let col = cloud.colors[idx]
                mnPos = simd_min(mnPos, p); mxPos = simd_max(mxPos, p)
                mnSc = simd_min(mnSc, ls); mxSc = simd_max(mxSc, ls)
                mnCol = simd_min(mnCol, col); mxCol = simd_max(mxCol, col)
            }
            let cb = c * 18
            chunkData[cb + 0] = mnPos.x; chunkData[cb + 1] = mnPos.y; chunkData[cb + 2] = mnPos.z
            chunkData[cb + 3] = mxPos.x; chunkData[cb + 4] = mxPos.y; chunkData[cb + 5] = mxPos.z
            chunkData[cb + 6] = mnSc.x;  chunkData[cb + 7] = mnSc.y;  chunkData[cb + 8] = mnSc.z
            chunkData[cb + 9] = mxSc.x;  chunkData[cb + 10] = mxSc.y; chunkData[cb + 11] = mxSc.z
            chunkData[cb + 12] = mnCol.x; chunkData[cb + 13] = mnCol.y; chunkData[cb + 14] = mnCol.z
            chunkData[cb + 15] = mxCol.x; chunkData[cb + 16] = mxCol.y; chunkData[cb + 17] = mxCol.z

            for k in from..<to {
                let idx = order[k]
                let o = k * 4
                let p = cloud.positions[idx]
                verts[o + 0] = (unorm(frac(p.x, mnPos.x, mxPos.x), 11) << 21)
                    | (unorm(frac(p.y, mnPos.y, mxPos.y), 10) << 11)
                    | unorm(frac(p.z, mnPos.z, mxPos.z), 11)

                var q = simd_normalize(cloud.rotations[idx])
                var big = 0
                for j in 1..<4 where abs(q[j]) > abs(q[big]) { big = j }
                if q[big] < 0 { q = -q }
                var rq = UInt32(big)
                let invSqrt2: Float = 0.70710678
                for j in 0..<4 where j != big {
                    rq = (rq << 10) | unorm(q[j] * invSqrt2 + 0.5, 10)
                }
                verts[o + 1] = rq

                let ls = simd_clamp(SIMD3(log(max(1e-7, cloud.scales[idx].x)), log(max(1e-7, cloud.scales[idx].y)), log(max(1e-7, cloud.scales[idx].z))), SIMD3(repeating: -20), SIMD3(repeating: 20))
                verts[o + 2] = (unorm(frac(ls.x, mnSc.x, mxSc.x), 11) << 21)
                    | (unorm(frac(ls.y, mnSc.y, mxSc.y), 10) << 11)
                    | unorm(frac(ls.z, mnSc.z, mxSc.z), 11)

                let col = cloud.colors[idx]
                let alpha = min(1, max(0, cloud.opacities[idx]))
                verts[o + 3] = (unorm(frac(col.x, mnCol.x, mxCol.x), 8) << 24)
                    | (unorm(frac(col.y, mnCol.y, mxCol.y), 8) << 16)
                    | (unorm(frac(col.z, mnCol.z, mxCol.z), 8) << 8)
                    | unorm(alpha, 8)
            }
        }

        let chunkProps = ["min_x", "min_y", "min_z", "max_x", "max_y", "max_z",
                          "min_scale_x", "min_scale_y", "min_scale_z", "max_scale_x", "max_scale_y", "max_scale_z",
                          "min_r", "min_g", "min_b", "max_r", "max_g", "max_b"]
            .map { "property float \($0)\n" }.joined()
        let vertProps = ["packed_position", "packed_rotation", "packed_scale", "packed_color"]
            .map { "property uint \($0)\n" }.joined()
        let header = "ply\nformat binary_little_endian 1.0\nelement chunk \(chunks)\n\(chunkProps)element vertex \(n)\n\(vertProps)end_header\n"

        var out = Data(header.utf8)
        chunkData.withUnsafeBytes { out.append(contentsOf: $0) }
        verts.withUnsafeBytes { out.append(contentsOf: $0) }
        return out
    }
}
