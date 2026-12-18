import SwiftUI
import SceneKit

public struct PoseView: View {
    public let entry: SplatEntry
    public let cloud: GaussianCloud
    public let viewJSON: ViewJSON
    @Environment(\.dismiss) private var dismiss

    @State private var baseMesh: GeneratedMesh?
    @State private var rig: NativeRig?
    @State private var building = true
    @State private var pose = PoseState.stand
    @State private var animation: RigAnimation = .none
    @State private var lightAngle: Double = 35
    @State private var autoSpin = false
    @State private var animPhase: Double = 0
    @State private var exportedURL: URL?

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)

    public init(entry: SplatEntry, cloud: GaussianCloud, viewJSON: ViewJSON) {
        self.entry = entry
        self.cloud = cloud
        self.viewJSON = viewJSON
    }

    private var activePose: PoseState {
        animation == .none ? pose : NativeRig.sampleAnimation(animation, time: animPhase, base: pose)
    }

    private var posedMesh: GeneratedMesh? {
        guard let baseMesh else { return nil }
        guard let rig else { return baseMesh }
        return rig.deform(mesh: baseMesh, pose: activePose)
    }

    public var body: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 14) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 20)
                                .fill(card)
                                .frame(height: 330)
                                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))

                            if let mesh = posedMesh, !mesh.positions.isEmpty {
                                PosedSceneCanvas(
                                    mesh: mesh,
                                    lightAngle: lightAngle,
                                    autoSpin: autoSpin
                                )
                                .frame(height: 330)
                                .clipShape(RoundedRectangle(cornerRadius: 20))
                            } else if building {
                                ProgressView().tint(lime)
                            }
                        }

                        // Pose presets
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Pose presets")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.55))
                            ScrollView(.horizontal, showsIndicators: false) {
                                HStack(spacing: 8) {
                                    ForEach([("Stand", PoseState.stand),
                                             ("Wave", PoseState.wave),
                                             ("Walk", PoseState.walk),
                                             ("Jump", PoseState.jump),
                                             ("Sit", PoseState.sit)], id: \.0) { title, preset in
                                        Button {
                                            animation = .none
                                            pose = preset
                                            refreshExport()
                                        } label: {
                                            Text(title)
                                                .font(.caption.weight(.semibold))
                                                .foregroundStyle(pose == preset && animation == .none ? bg : .white)
                                                .padding(.horizontal, 14)
                                                .padding(.vertical, 8)
                                                .background(pose == preset && animation == .none ? lime : Color.white.opacity(0.08), in: Capsule())
                                        }
                                    }
                                }
                            }
                        }
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        // Animation picker
                        VStack(alignment: .leading, spacing: 8) {
                            Text("Animation")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.55))
                            Picker("Animation", selection: $animation) {
                                ForEach(RigAnimation.allCases) { a in
                                    Text(a.rawValue).tag(a)
                                }
                            }
                            .pickerStyle(.segmented)
                        }
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        // Joint controls
                        VStack(spacing: 12) {
                            sliderRow("Head Turn", value: $pose.headTurnDeg, range: -55...55)
                            sliderRow("Head Nod", value: $pose.headNodDeg, range: -35...35)
                            sliderRow("Torso Lean", value: $pose.torsoLeanDeg, range: -30...35)
                            sliderRow("Left Arm", value: $pose.leftArmRaiseDeg, range: -40...150)
                            sliderRow("Right Arm", value: $pose.rightArmRaiseDeg, range: -40...150)
                            sliderRow("Left Leg", value: $pose.leftLegSwingDeg, range: -45...85)
                            sliderRow("Right Leg", value: $pose.rightLegSwingDeg, range: -45...85)
                            sliderRow("Key Light", value: $lightAngle, range: 0...360)
                            Toggle("Turntable spin", isOn: $autoSpin).tint(lime).foregroundStyle(.white)
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        if let exportedURL {
                            ActivityShareButton(items: [exportedURL]) {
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
                self.baseMesh = built
                self.rig = NativeRig(mesh: built)
                self.building = false
                refreshExport()
            }
            .onReceive(Timer.publish(every: 1.0 / 30.0, on: .main, in: .common).autoconnect()) { _ in
                if animation != .none {
                    animPhase += 1.0 / 30.0
                }
            }
            .onChange(of: pose) { _, _ in
                refreshExport()
            }
        }
        .preferredColorScheme(.dark)
    }

    private func refreshExport() {
        guard let mesh = posedMesh else { return }
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(entry.name)-posed.usdz")
        let scene = SCNScene()
        scene.rootNode.addChildNode(NativeMesher.toSCNNode(mesh))
        scene.write(to: url, options: nil, delegate: nil, progressHandler: nil)
        self.exportedURL = FileManager.default.fileExists(atPath: url.path) ? url : nil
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
    let lightAngle: Double
    let autoSpin: Bool

    final class Coordinator {
        var holderNode = SCNNode()
        var modelNode: SCNNode?
        var keyLightNode = SCNNode()
        var fillLightNode = SCNNode()
        var isSpinning = false
    }

    func makeCoordinator() -> Coordinator { Coordinator() }

    func makeUIView(context: Context) -> SCNView {
        let v = SCNView()
        v.backgroundColor = UIColor(red: 0.055, green: 0.051, blue: 0.047, alpha: 1)
        v.allowsCameraControl = true
        v.autoenablesDefaultLighting = false

        let scene = SCNScene()
        scene.rootNode.addChildNode(context.coordinator.holderNode)

        let amb = SCNNode()
        amb.light = SCNLight()
        amb.light?.type = .ambient
        amb.light?.intensity = 650
        scene.rootNode.addChildNode(amb)

        context.coordinator.keyLightNode.light = SCNLight()
        context.coordinator.keyLightNode.light?.type = .directional
        context.coordinator.keyLightNode.light?.intensity = 750
        scene.rootNode.addChildNode(context.coordinator.keyLightNode)

        context.coordinator.fillLightNode.light = SCNLight()
        context.coordinator.fillLightNode.light?.type = .directional
        context.coordinator.fillLightNode.light?.intensity = 450
        scene.rootNode.addChildNode(context.coordinator.fillLightNode)

        let cam = SCNNode()
        cam.camera = SCNCamera()
        cam.camera?.fieldOfView = 40
        cam.camera?.automaticallyAdjustsZRange = true
        cam.position = SCNVector3(0, 0, 0.19)
        scene.rootNode.addChildNode(cam)
        v.scene = scene
        v.pointOfView = cam
        return v
    }

    func updateUIView(_ v: SCNView, context: Context) {
        let coord = context.coordinator
        coord.modelNode?.removeFromParentNode()
        let nextNode = NativeMesher.toSCNNode(mesh)
        coord.holderNode.addChildNode(nextNode)
        coord.modelNode = nextNode

        let rad = Float(lightAngle * .pi / 180)
        coord.keyLightNode.position = SCNVector3(cos(rad) * 2, 1.5, sin(rad) * 2)
        coord.keyLightNode.look(at: SCNVector3Zero)
        coord.fillLightNode.position = SCNVector3(-cos(rad) * 2, 0.8, -sin(rad) * 2)
        coord.fillLightNode.look(at: SCNVector3Zero)

        if autoSpin != coord.isSpinning {
            coord.isSpinning = autoSpin
            coord.holderNode.removeAction(forKey: "turntable")
            if autoSpin {
                coord.holderNode.runAction(
                    SCNAction.repeatForever(SCNAction.rotateBy(x: 0, y: .pi * 2, z: 0, duration: 8)),
                    forKey: "turntable"
                )
            }
        }
    }
}
