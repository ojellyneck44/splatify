import SwiftUI
import SceneKit

public struct PoseView: View {
    public let entry: SplatEntry
    public let cloud: GaussianCloud
    public let viewJSON: ViewJSON
    @Environment(\.dismiss) private var dismiss

    @State private var mesh: GeneratedMesh?
    @State private var building = true
    @State private var yawDeg: Double = 0
    @State private var pitchDeg: Double = 0
    @State private var rollDeg: Double = 0
    @State private var lightAngle: Double = 35
    @State private var autoSpin = true
    @State private var exportedURL: URL?

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)

    public init(entry: SplatEntry, cloud: GaussianCloud, viewJSON: ViewJSON) {
        self.entry = entry
        self.cloud = cloud
        self.viewJSON = viewJSON
    }

    public var body: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 16) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 20)
                                .fill(card)
                                .frame(height: 340)
                                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))

                            if let mesh, !mesh.positions.isEmpty {
                                PosedSceneCanvas(
                                    mesh: mesh,
                                    yawDeg: yawDeg,
                                    pitchDeg: pitchDeg,
                                    rollDeg: rollDeg,
                                    lightAngle: lightAngle,
                                    autoSpin: autoSpin
                                )
                                .frame(height: 340)
                                .clipShape(RoundedRectangle(cornerRadius: 20))
                            } else if building {
                                ProgressView().tint(lime)
                            }
                        }

                        VStack(spacing: 12) {
                            sliderRow("Turn (Yaw)", value: $yawDeg, range: -180...180)
                            sliderRow("Lean (Pitch)", value: $pitchDeg, range: -45...45)
                            sliderRow("Tilt (Roll)", value: $rollDeg, range: -45...45)
                            sliderRow("Key Light", value: $lightAngle, range: 0...360)
                            Toggle("Turntable spin", isOn: $autoSpin).tint(lime).foregroundStyle(.white)
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        if let exportedURL {
                            ShareLink(item: exportedURL) {
                                Label("Export Posed USDZ", systemImage: "square.and.arrow.up")
                                    .font(.headline.weight(.bold))
                                    .foregroundStyle(bg)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 50)
                                    .background(lime, in: Capsule())
                            }
                        }
                    }
                    .padding(16)
                }
            }
            .navigationTitle("Pose & Animate")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.09), in: Circle())
                    }
                }
            }
            .task {
                let c = cloud, v = viewJSON, sid = entry.id
                let built = await Task.detached(priority: .userInitiated) {
                    await NativeMesher.extract(cloud: c, view: v, wholeScene: false, targetHeightMM: 120, thicken: false, splatID: sid)
                }.value
                self.mesh = built
                self.building = false
                let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(entry.name)-posed.usdz")
                let scene = SCNScene()
                scene.rootNode.addChildNode(NativeMesher.toSCNNode(built))
                scene.write(to: url, options: nil, delegate: nil, progressHandler: nil)
                self.exportedURL = FileManager.default.fileExists(atPath: url.path) ? url : nil
            }
        }
        .preferredColorScheme(.dark)
    }

    private func sliderRow(_ title: String, value: Binding<Double>, range: ClosedRange<Double>) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(title).font(.caption.weight(.semibold)).foregroundStyle(.white.opacity(0.75))
                Spacer()
                Text("\(Int(value.wrappedValue))°").font(.caption.monospaced()).foregroundStyle(lime)
            }
            Slider(value: value, in: range).tint(lime)
        }
    }
}

private struct PosedSceneCanvas: UIViewRepresentable {
    let mesh: GeneratedMesh
    let yawDeg: Double
    let pitchDeg: Double
    let rollDeg: Double
    let lightAngle: Double
    let autoSpin: Bool

    func makeUIView(context: Context) -> SCNView {
        let v = SCNView()
        v.backgroundColor = UIColor(red: 0.055, green: 0.051, blue: 0.047, alpha: 1)
        v.allowsCameraControl = true
        v.autoenablesDefaultLighting = true
        return v
    }

    func updateUIView(_ v: SCNView, context: Context) {
        let scene = SCNScene()
        let node = NativeMesher.toSCNNode(mesh)
        node.eulerAngles = SCNVector3(
            Float(pitchDeg * .pi / 180),
            Float(yawDeg * .pi / 180),
            Float(rollDeg * .pi / 180)
        )
        if autoSpin {
            node.runAction(SCNAction.repeatForever(SCNAction.rotateBy(x: 0, y: .pi * 2, z: 0, duration: 8)))
        }
        scene.rootNode.addChildNode(node)

        let amb = SCNNode()
        amb.light = SCNLight()
        amb.light?.type = .ambient
        amb.light?.intensity = 650
        scene.rootNode.addChildNode(amb)

        let light = SCNNode()
        light.light = SCNLight()
        light.light?.type = .directional
        light.light?.intensity = 750
        let rad = Float(lightAngle * .pi / 180)
        light.position = SCNVector3(cos(rad) * 2, 1.5, sin(rad) * 2)
        light.look(at: SCNVector3Zero)
        scene.rootNode.addChildNode(light)

        let fill = SCNNode()
        fill.light = SCNLight()
        fill.light?.type = .directional
        fill.light?.intensity = 450
        fill.position = SCNVector3(-cos(rad) * 2, 0.8, -sin(rad) * 2)
        fill.look(at: SCNVector3Zero)
        scene.rootNode.addChildNode(fill)

        let cam = SCNNode()
        cam.camera = SCNCamera()
        cam.camera?.fieldOfView = 40
        cam.camera?.automaticallyAdjustsZRange = true
        cam.position = SCNVector3(0, 0, 0.19)
        scene.rootNode.addChildNode(cam)
        v.scene = scene
        v.pointOfView = cam
    }
}
