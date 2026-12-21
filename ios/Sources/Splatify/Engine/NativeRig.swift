import Foundation
import simd

public struct PoseState: Equatable, Sendable {
    public var headNodDeg: Double = 0
    public var headTurnDeg: Double = 0
    public var torsoLeanDeg: Double = 0
    public var leftArmRaiseDeg: Double = 0
    public var rightArmRaiseDeg: Double = 0
    public var leftLegSwingDeg: Double = 0
    public var rightLegSwingDeg: Double = 0

    public static let stand = PoseState()
    public static let wave = PoseState(headNodDeg: -5, headTurnDeg: 10, leftArmRaiseDeg: -10, rightArmRaiseDeg: 125)
    public static let walk = PoseState(torsoLeanDeg: 6, leftArmRaiseDeg: 28, rightArmRaiseDeg: -26, leftLegSwingDeg: -24, rightLegSwingDeg: 24)
    public static let jump = PoseState(headNodDeg: -10, torsoLeanDeg: -6, leftArmRaiseDeg: 115, rightArmRaiseDeg: 115, leftLegSwingDeg: -20, rightLegSwingDeg: -20)
    public static let sit = PoseState(torsoLeanDeg: -6, leftArmRaiseDeg: 22, rightArmRaiseDeg: 22, leftLegSwingDeg: 78, rightLegSwingDeg: 78)
}

public enum RigAnimation: String, CaseIterable, Identifiable, Sendable {
    case none = "Static"
    case idle = "Idle"
    case wave = "Wave"
    case walk = "Walk"
    public var id: String { rawValue }
}

/// Auto-rigs an upright human mesh (`NativeMesher` output, Y-up centered) and applies smooth
/// linear blend skinning so arms, legs, torso, and head bend as one continuous skin.
public struct NativeRig: Sendable {
    private let basePositions: [SIMD3<Float>]
    private let minY: Float
    private let height: Float
    private let shoulderY: Float
    private let hipY: Float
    private let neckY: Float
    private let halfShoulderX: Float
    private let hipOffsetX: Float
    private let weights: [VertexWeights]

    private struct VertexWeights: Sendable {
        var torso: Float = 0
        var head: Float = 0
        var leftArm: Float = 0
        var rightArm: Float = 0
        var leftLeg: Float = 0
        var rightLeg: Float = 0
    }

    public init(mesh: GeneratedMesh) {
        self.basePositions = mesh.positions
        var loY: Float = .greatestFiniteMagnitude
        var hiY: Float = -.greatestFiniteMagnitude
        var loX: Float = .greatestFiniteMagnitude
        var hiX: Float = -.greatestFiniteMagnitude
        for p in mesh.positions {
            loY = min(loY, p.y); hiY = max(hiY, p.y)
            loX = min(loX, p.x); hiX = max(hiX, p.x)
        }
        let h = max(0.01, hiY - loY)
        self.minY = loY
        self.height = h
        self.neckY = loY + 0.83 * h
        self.shoulderY = loY + 0.77 * h
        self.hipY = loY + 0.48 * h
        let width = max(0.01, hiX - loX)
        self.halfShoulderX = min(width * 0.22, h * 0.14)
        self.hipOffsetX = min(width * 0.11, h * 0.065)

        var wList = [VertexWeights]()
        wList.reserveCapacity(mesh.positions.count)
        let armSigma = h * 0.07
        let legSigma = h * 0.06
        let neckSigma = h * 0.045

        for p in mesh.positions {
            var vw = VertexWeights()
            if p.y >= neckY - neckSigma {
                let t = max(0, min(1, (p.y - (neckY - neckSigma)) / (2 * neckSigma)))
                vw.head = t * t * (3 - 2 * t)
            }
            if p.y <= hipY + legSigma && p.y >= minY {
                let legBlend = max(0, min(1, ((hipY + legSigma) - p.y) / (2 * legSigma)))
                let smoothLeg = legBlend * legBlend * (3 - 2 * legBlend)
                if p.x < 0 {
                    vw.leftLeg = smoothLeg
                } else {
                    vw.rightLeg = smoothLeg
                }
            }
            if p.y > hipY + h * 0.05 && p.y < neckY + h * 0.02 {
                if p.x < -halfShoulderX {
                    let dist = (-halfShoulderX - p.x) / max(0.005, armSigma)
                    vw.leftArm = min(1, dist)
                } else if p.x > halfShoulderX {
                    let dist = (p.x - halfShoulderX) / max(0.005, armSigma)
                    vw.rightArm = min(1, dist)
                }
            }
            let used = vw.head + vw.leftArm + vw.rightArm + vw.leftLeg + vw.rightLeg
            if used > 1 {
                let inv = 1 / used
                vw.head *= inv; vw.leftArm *= inv; vw.rightArm *= inv; vw.leftLeg *= inv; vw.rightLeg *= inv
                vw.torso = 0
            } else {
                vw.torso = 1 - used
            }
            wList.append(vw)
        }
        self.weights = wList
    }

    public func deform(mesh: GeneratedMesh, pose: PoseState) -> GeneratedMesh {
        var out = basePositions
        let hipPivot = SIMD3<Float>(0, hipY, 0)
        let neckPivot = SIMD3<Float>(0, neckY, 0)
        let lShoulder = SIMD3<Float>(-halfShoulderX, shoulderY, 0)
        let rShoulder = SIMD3<Float>(halfShoulderX, shoulderY, 0)
        let lHip = SIMD3<Float>(-hipOffsetX, hipY, 0)
        let rHip = SIMD3<Float>(hipOffsetX, hipY, 0)

        let torsoQ = simd_quatf(angle: Float(pose.torsoLeanDeg * .pi / 180), axis: SIMD3<Float>(1, 0, 0))
        let headQ = torsoQ * simd_quatf(angle: Float(pose.headTurnDeg * .pi / 180), axis: SIMD3<Float>(0, 1, 0))
            * simd_quatf(angle: Float(pose.headNodDeg * .pi / 180), axis: SIMD3<Float>(1, 0, 0))
        let lArmQ = torsoQ * simd_quatf(angle: Float(-pose.leftArmRaiseDeg * .pi / 180), axis: SIMD3<Float>(0, 0, 1))
        let rArmQ = torsoQ * simd_quatf(angle: Float(pose.rightArmRaiseDeg * .pi / 180), axis: SIMD3<Float>(0, 0, 1))
        let lLegQ = simd_quatf(angle: Float(-pose.leftLegSwingDeg * .pi / 180), axis: SIMD3<Float>(1, 0, 0))
        let rLegQ = simd_quatf(angle: Float(-pose.rightLegSwingDeg * .pi / 180), axis: SIMD3<Float>(1, 0, 0))

        for i in 0..<basePositions.count {
            let p = basePositions[i]
            let w = weights[i]
            var acc = SIMD3<Float>.zero
            if w.torso > 0.0001 {
                acc += w.torso * (hipPivot + torsoQ.act(p - hipPivot))
            }
            if w.head > 0.0001 {
                let neckWorld = hipPivot + torsoQ.act(neckPivot - hipPivot)
                acc += w.head * (neckWorld + headQ.act(p - neckPivot))
            }
            if w.leftArm > 0.0001 {
                let shWorld = hipPivot + torsoQ.act(lShoulder - hipPivot)
                acc += w.leftArm * (shWorld + lArmQ.act(p - lShoulder))
            }
            if w.rightArm > 0.0001 {
                let shWorld = hipPivot + torsoQ.act(rShoulder - hipPivot)
                acc += w.rightArm * (shWorld + rArmQ.act(p - rShoulder))
            }
            if w.leftLeg > 0.0001 {
                acc += w.leftLeg * (lHip + lLegQ.act(p - lHip))
            }
            if w.rightLeg > 0.0001 {
                acc += w.rightLeg * (rHip + rLegQ.act(p - rHip))
            }
            out[i] = acc
        }

        return GeneratedMesh(positions: out, normals: mesh.normals, colors: mesh.colors, uvs: mesh.uvs, indices: mesh.indices, textureData: mesh.textureData)
    }

    public static func sampleAnimation(_ anim: RigAnimation, time t: Double, base: PoseState) -> PoseState {
        var p = base
        switch anim {
        case .none:
            return base
        case .idle:
            p.torsoLeanDeg += sin(t * 1.6) * 2.5
            p.headNodDeg += sin(t * 1.6 - 0.5) * 3.0
            p.leftArmRaiseDeg += sin(t * 1.6) * 3.5
            p.rightArmRaiseDeg += sin(t * 1.6) * 3.5
            return p
        case .wave:
            p.rightArmRaiseDeg = 120 + sin(t * 5.0) * 22
            p.headTurnDeg = 8 + sin(t * 2.5) * 4
            p.torsoLeanDeg = -3 + sin(t * 2.5) * 2
            return p
        case .walk:
            let s = sin(t * 4.5)
            p.leftLegSwingDeg = s * 28
            p.rightLegSwingDeg = -s * 28
            p.leftArmRaiseDeg = -s * 24
            p.rightArmRaiseDeg = s * 24
            p.torsoLeanDeg = 5 + abs(s) * 2
            return p
        }
    }
}
