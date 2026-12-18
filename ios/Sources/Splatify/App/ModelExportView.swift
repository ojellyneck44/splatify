import SwiftUI
import SceneKit

public enum ModelExportFormat: String, CaseIterable, Identifiable {
    case glb = "GLB"
    case stl = "STL"
    case obj = "OBJ"
    case usdz = "USDZ"

    public var id: String { rawValue }
    public var ext: String { rawValue.lowercased() }
}

public struct ModelPreviewScene: UIViewRepresentable {
    public let mesh: GeneratedMesh
    public let wireframe: Bool
    public let autoRotate: Bool

    public func makeUIView(context: Context) -> SCNView {
        let v = SCNView()
        v.backgroundColor = UIColor(red: 0.055, green: 0.051, blue: 0.047, alpha: 1)
        v.allowsCameraControl = true
        v.autoenablesDefaultLighting = true
        v.antialiasingMode = .multisampling4X
        updateScene(v)
        return v
    }

    public func updateUIView(_ v: SCNView, context: Context) {
        updateScene(v)
    }

    private func updateScene(_ v: SCNView) {
        let scene = SCNScene()
        let node = NativeMesher.toSCNNode(mesh)
        node.geometry?.firstMaterial?.fillMode = wireframe ? .lines : .fill
        if autoRotate {
            let spin = SCNAction.repeatForever(SCNAction.rotateBy(x: 0, y: .pi * 2, z: 0, duration: 10))
            node.runAction(spin)
        }
        scene.rootNode.addChildNode(node)

        let amb = SCNNode()
        amb.light = SCNLight()
        amb.light?.type = .ambient
        amb.light?.intensity = 650
        scene.rootNode.addChildNode(amb)

        for (pos, intensity) in [
            (SCNVector3(1.5, 2.0, 2.0), CGFloat(600)),
            (SCNVector3(-1.5, 1.0, 1.5), CGFloat(450)),
            (SCNVector3(0.0, 1.5, -2.0), CGFloat(450))
        ] {
            let l = SCNNode()
            l.light = SCNLight()
            l.light?.type = .directional
            l.light?.intensity = intensity
            l.position = pos
            l.look(at: SCNVector3Zero)
            scene.rootNode.addChildNode(l)
        }

        var lo = SIMD3<Float>(repeating: .infinity), hi = SIMD3<Float>(repeating: -.infinity)
        for p in mesh.positions { lo = simd_min(lo, p); hi = simd_max(hi, p) }
        let span = mesh.positions.isEmpty ? Float(0.1) : max(0.05, simd_length(hi - lo))
        let camDist = span * 1.45

        let cam = SCNNode()
        cam.camera = SCNCamera()
        cam.camera?.fieldOfView = 40
        cam.camera?.automaticallyAdjustsZRange = true
        cam.position = SCNVector3(0, 0, camDist)
        #if targetEnvironment(simulator)
        if let yIdx = ProcessInfo.processInfo.arguments.firstIndex(of: "-testYaw"),
           yIdx + 1 < ProcessInfo.processInfo.arguments.count,
           let yawDeg = Double(ProcessInfo.processInfo.arguments[yIdx + 1]) {
            let rad = Float(yawDeg * .pi / 180.0)
            node.removeAllActions()
            node.eulerAngles.y = rad
        }
        #endif
        scene.rootNode.addChildNode(cam)
        v.scene = scene
        v.pointOfView = cam
    }
}

public struct ModelExportView: View {
    public let entry: SplatEntry
    public let cloud: GaussianCloud
    public let viewJSON: ViewJSON
    @Environment(\.dismiss) private var dismiss

    @State private var wholeScene = false
    @State private var heightMM: Double = 100
    @State private var thicken = false // off by default per AGENTS.md
    @State private var wireframe = false
    @State private var autoRotate = true
    @State private var format: ModelExportFormat = .glb
    @State private var mesh: GeneratedMesh?
    @State private var building = true
    @State private var exportedURL: URL?
    @State private var exportedGLBData: Data?
    @State private var showPose = false
    @State private var showOrderSheet = false

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)

    public init(entry: SplatEntry, cloud: GaussianCloud, viewJSON: ViewJSON) {
        self.entry = entry
        self.cloud = cloud
        self.viewJSON = viewJSON
        #if targetEnvironment(simulator)
        let args = ProcessInfo.processInfo.arguments
        if args.contains("-testWholeScene") {
            _wholeScene = State(initialValue: true)
        }
        if args.contains("-testThicken") {
            _thicken = State(initialValue: true)
        }
        #endif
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
                                .frame(height: 320)
                                .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))

                            if let mesh, !mesh.positions.isEmpty {
                                ModelPreviewScene(mesh: mesh, wireframe: wireframe, autoRotate: autoRotate)
                                    .frame(height: 320)
                                    .clipShape(RoundedRectangle(cornerRadius: 20))
                            } else if building {
                                VStack(spacing: 10) {
                                    ProgressView().tint(lime)
                                    Text("Building 3D mesh on device…")
                                        .font(.caption)
                                        .foregroundStyle(.white.opacity(0.6))
                                }
                            } else {
                                Text("No solid surface found")
                                    .font(.caption)
                                    .foregroundStyle(.white.opacity(0.5))
                            }

                            VStack {
                                HStack {
                                    Spacer()
                                    Button {
                                        wireframe.toggle()
                                    } label: {
                                        Image(systemName: wireframe ? "square.grid.3x3.fill" : "square.grid.3x3")
                                            .font(.caption.bold())
                                            .foregroundStyle(wireframe ? bg : .white)
                                            .frame(width: 34, height: 34)
                                            .background(wireframe ? lime : .black.opacity(0.65), in: Circle())
                                    }
                                    Button {
                                        autoRotate.toggle()
                                    } label: {
                                        Image(systemName: autoRotate ? "pause.fill" : "play.fill")
                                            .font(.caption.bold())
                                            .foregroundStyle(bg)
                                            .frame(width: 34, height: 34)
                                            .background(lime, in: Circle())
                                    }
                                }
                                .padding(12)
                                Spacer()
                            }
                        }

                        if let mesh, !mesh.positions.isEmpty {
                            Text("\(mesh.positions.count.formatted()) vertices · \((mesh.indices.count / 3).formatted()) triangles")
                                .font(.caption.monospaced())
                                .foregroundStyle(.white.opacity(0.5))
                        }

                        VStack(spacing: 14) {
                            Picker("Scope", selection: $wholeScene) {
                                Text("Subject only").tag(false)
                                Text("Whole scene").tag(true)
                            }
                            .pickerStyle(.segmented)

                            VStack(alignment: .leading, spacing: 6) {
                                HStack {
                                    Text("Height")
                                        .font(.subheadline.weight(.medium))
                                        .foregroundStyle(.white)
                                    Spacer()
                                    Text("\(Int(heightMM)) mm")
                                        .font(.subheadline.monospaced().weight(.bold))
                                        .foregroundStyle(lime)
                                }
                                Slider(value: $heightMM, in: 40...220, step: 5)
                                    .tint(lime)
                            }

                            Toggle(isOn: $thicken) {
                                Text("Thicken thin parts")
                                    .font(.subheadline.weight(.medium))
                                    .foregroundStyle(.white)
                            }
                            .tint(lime)

                            Picker("Format", selection: $format) {
                                ForEach(ModelExportFormat.allCases) { f in
                                    Text(f.rawValue).tag(f)
                                }
                            }
                            .pickerStyle(.segmented)
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        if let exportedURL {
                            ActivityShareButton(items: [exportedURL]) {
                                Label("Save / Share \(format.rawValue)", systemImage: "square.and.arrow.up")
                                    .font(.headline.weight(.bold))
                                    .foregroundStyle(bg)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 50)
                                    .background(lime, in: Capsule())
                            }
                        }

                        if entry.isLocal != true, let mesh, let glbData = exportedGLBData {
                            Button {
                                showOrderSheet = true
                            } label: {
                                Label("Order 3D Print", systemImage: "shippingbox.fill")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 48)
                                    .background(card, in: Capsule())
                                    .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                            }
                        }

                        if viewJSON.room != true, mesh != nil {
                            Button {
                                showPose = true
                            } label: {
                                Label("Pose & Animate", systemImage: "figure.walk")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.white)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 48)
                                    .background(card, in: Capsule())
                                    .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                            }
                        }
                    }
                    .padding(16)
                }
            }
            .navigationTitle("3D Model")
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
            .task(id: "\(wholeScene)-\(thicken)") {
                await rebuildMesh()
            }
            .onChange(of: heightMM) { _, _ in
                Task { await prepareExportFile() }
            }
            .onChange(of: format) { _, _ in
                Task { await prepareExportFile() }
            }
            .sheet(isPresented: $showPose) {
                PoseView(entry: entry, cloud: cloud, viewJSON: viewJSON)
            }
            .sheet(isPresented: $showOrderSheet) {
                if let mesh, let glbData = exportedGLBData {
                    OrderFigurineView(store: SplatifyStore(), entry: entry, mesh: mesh, glbData: glbData)
                }
            }
        }
        .preferredColorScheme(.dark)
    }

    private func rebuildMesh() async {
        building = true
        mesh = nil
        exportedURL = nil
        let c = cloud, v = viewJSON, ws = wholeScene, th = thicken, sid = entry.id
        let built = await Task.detached(priority: .userInitiated) {
            await NativeMesher.extract(cloud: c, view: v, wholeScene: ws, targetHeightMM: 100, thicken: th, splatID: sid)
        }.value
        self.mesh = built
        self.building = false
        await prepareExportFile()
    }

    private func prepareExportFile() async {
        guard var exportMesh = mesh, !exportMesh.positions.isEmpty else { exportedURL = nil; return }
        let factor = Float(heightMM / 100.0)
        if abs(factor - 1.0) > 1e-4 {
            for i in 0..<exportMesh.positions.count {
                exportMesh.positions[i] *= factor
            }
        }
        let cleanName = entry.name.replacingOccurrences(of: "/", with: "-")
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(cleanName).\(format.ext)")
        try? FileManager.default.removeItem(at: url)

        let glb = NativeMesher.exportGLB(exportMesh)
        self.exportedGLBData = glb
        switch format {
        case .glb:
            try? glb.write(to: url)
        case .stl:
            try? NativeMesher.exportSTL(exportMesh).write(to: url)
        case .obj:
            try? NativeMesher.exportOBJ(exportMesh).write(to: url)
        case .usdz:
            let scene = SCNScene()
            scene.rootNode.addChildNode(NativeMesher.toSCNNode(exportMesh))
            scene.write(to: url, options: nil, delegate: nil, progressHandler: nil)
        }
        self.exportedURL = FileManager.default.fileExists(atPath: url.path) ? url : nil
    }
}
