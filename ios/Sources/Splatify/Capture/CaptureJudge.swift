import Foundation
import CoreMotion

public enum SectorQuality: String, Sendable {
    case none, weak, good
}

public struct CaptureAdvice: Sendable, Equatable {
    public let key: String
    public let text: String
    public let isAlert: Bool
}

public final class CaptureJudge: @unchecked Sendable {
    public let room: Bool
    public private(set) var sectors: [SectorQuality] = Array(repeating: .none, count: 12)
    public private(set) var around: Double = 0
    public private(set) var lap: Int = 1

    private var prevYaw: Double?
    private var darkSince: Double?
    private var fastSince: Double?
    private var goodCount = 0

    public init(room: Bool = false) {
        self.room = room
    }

    public func push(t: Double, luma: Float, sharp: Float, slide: Float, yawDegPerSec: Double) -> CaptureAdvice {
        // Track cumulative orbit angle (in degrees)
        if let py = prevYaw {
            var dy = yawDegPerSec * 0.1
            if abs(dy) > 30 { dy = 0 }
            around += abs(dy)
            let _ = py
        }
        prevYaw = yawDegPerSec

        let sector = Int((around.truncatingRemainder(dividingBy: 360.0)) / 30.0) % 12
        if luma < 35 {
            darkSince = darkSince ?? t
            if t - (darkSince ?? t) > 0.8 {
                return CaptureAdvice(key: "dark", text: "Too dark — move somewhere brighter", isAlert: true)
            }
        } else {
            darkSince = nil
        }

        if slide > 0.7 || abs(yawDegPerSec) > 55 {
            fastSince = fastSince ?? t
            if t - (fastSince ?? t) > 0.5 {
                sectors[sector] = sectors[sector] == .good ? .good : .weak
                return CaptureAdvice(key: "fast", text: "Slow down — moving too fast", isAlert: true)
            }
        } else {
            fastSince = nil
        }

        if sharp >= 20 {
            sectors[sector] = .good
            goodCount += 1
        } else if sectors[sector] == .none {
            sectors[sector] = .weak
        }

        if around >= 690 {
            lap = 3
            return CaptureAdvice(key: "done", text: "All three laps covered — tap Stop when ready", isAlert: false)
        } else if around >= 330 {
            lap = 2
            let text = room
                ? "Lap 2: tilt slightly up toward the ceiling"
                : "Lap 2: hold the phone high, tilted down"
            return CaptureAdvice(key: "lap2", text: text, isAlert: false)
        } else if around >= 540 {
            lap = 3
            let text = room
                ? "Lap 3: tilt slightly down toward the floor"
                : "Lap 3: hold low, tilted up"
            return CaptureAdvice(key: "lap3", text: text, isAlert: false)
        }

        return CaptureAdvice(key: "good", text: "Keep walking steadily around", isAlert: false)
    }

    public static func yawRate(attitude: CMAttitude, rotationRate: CMRotationRate) -> Double {
        // Gravity vector in device coordinates projects rotationRate onto world vertical
        let gx = -sin(attitude.roll) * cos(attitude.pitch)
        let gy = sin(attitude.pitch)
        let gz = -cos(attitude.roll) * cos(attitude.pitch)
        let radPerSec = rotationRate.x * gx + rotationRate.y * gy + rotationRate.z * gz
        return radPerSec * 180.0 / .pi
    }
}
