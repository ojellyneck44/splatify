import SwiftUI

struct PosePage: View {
    let job: Job
    @EnvironmentObject var store: Store
    @State private var stage: Stage?
    @StateObject private var files = Files()
    @State private var pose: [String: [Double]] = [:]
    @State private var part = "shoulder_L"
    @State private var fixed: Set<String> = []
    @State private var kept: [String] = []
    @State private var up = false
    @State private var clip: String?
    @State private var problem: String?

    private static let parts: [(String, [(String, String)])] = [
        ("Body", [("hips", "Whole body"), ("spine", "Waist"), ("chest", "Chest"), ("neck", "Neck"), ("head", "Head")]),
        ("Left arm", [("shoulder_L", "Upper arm"), ("elbow_L", "Forearm"), ("wrist_L", "Hand")]), ("Right arm", [("shoulder_R", "Upper arm"), ("elbow_R", "Forearm"), ("wrist_R", "Hand")]),
        ("Left leg", [("hip_L", "Thigh"), ("knee_L", "Shin"), ("ankle_L", "Foot")]), ("Right leg", [("hip_R", "Thigh"), ("knee_R", "Shin"), ("ankle_R", "Foot")])]
    private let axes = [(0, "Bend", "forward and back"), (2, "Raise", "out to the side"), (1, "Twist", "round its own length")]
    private let clips = [("locking", "Locking", "hip hop dance"), ("wave-dance", "Wave dance", "hip hop arm wave"), ("samba", "Samba", "dance"), ("chicken", "Chicken dance", "flap and peck"), ("running", "Goofy run", "in place"), ("zombie", "Zombie walk", "in place"), ("jumping-jacks", "Jumping jacks", "exercise"), ("waving", "Waving", "hello")]
    private let formats = [("glb", "GLB", "3D apps, web"), ("usdz", "USDZ", "iPhone, iPad, Mac and AR"), ("zip", "OBJ", "3D apps"), ("rigged", "Rigged GLB", "bends at the joints in any 3D app"), ("3mf", "3MF", "colour print, 100 mm"), ("stl", "STL", "print, no colour, 100 mm")]
    private var groups: [(String, [(String, String)])] { Self.parts.map { ($0.0, $0.1.filter { !fixed.contains($0.0) }) }.filter { !$0.1.isEmpty } }
    private var heading: String { for (g, ps) in Self.parts { if let p = ps.first(where: { $0.0 == part }) { return g == "Body" ? p.1 : "\(g.split(separator: " ")[0]) \(p.1.lowercased())" } }; return part }
    private var key: String { "pose.\(job.id)" }

    var body: some View {
        VStack(spacing: 0) {
            // the figure stays in sight while its sliders are moved
            if let stage { PoseStage(stage: stage, up: up, problem: problem).padding(.horizontal, 16).padding(.top, 8) }
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Pose \(job.name)").title(); Text("Pick a part, then turn it, or set it dancing.").muted()
                    if up { panel; animate; save }
                }
                .padding(16)
            }
            .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
        }
        .onAppear { if stage == nil { let s = Stage(store); stage = s; s.picked = { b in if clip == nil { pick(b) } }; Task { await make(s) } } }
    }

    private func make(_ s: Stage) async {
        s.hold(true); defer { s.hold(false) }
        do {
            let o = try await s.engine.call("pose", ["id": job.id, "name": job.name]) as? [String: Any]
            guard (o?["ok"] as? NSNumber)?.boolValue == true else { let w = (o?["why"] as? [String]) ?? []; problem = "This one can’t be posed: \(w.isEmpty ? "no person found" : w.joined(separator: ", ")). Posing needs one person standing."; return }
            fixed = Set(o?["fixed"] as? [String] ?? []); kept = o?["kept"] as? [String] ?? []
            let known = Set(o?["joints"] as? [String] ?? []); pose = ((UserDefaults.standard.dictionary(forKey: key) as? [String: [Double]]) ?? [:]).filter { known.contains($0.key) && !fixed.contains($0.key) }
            if fixed.contains(part) { part = groups.first?.1.first?.0 ?? "head" }
            up = true; draw()
        } catch { problem = "The model couldn’t be made: \(error.localizedDescription)" }
    }
    private func draw() { let s = stage, p = pose, k = part; Task { _ = try? await s?.engine.call("setPose", ["pose": p, "pick": k]) }; UserDefaults.standard.set(pose.filter { $0.value.contains { $0 != 0 } }, forKey: key) }
    private func pick(_ b: String) { clip = nil; part = b; draw() }
    private func turn(_ a: Int) -> Binding<Double> { Binding { pose[part]?[a] ?? 0 } set: { v in clip = nil; var p = pose[part] ?? [0, 0, 0]; p[a] = v.rounded(); pose[part] = p; draw() } }

    private var panel: some View {
        CardBox {
            Text(heading).title(20)
            if !kept.isEmpty { let many = kept.count > 1 || kept[0] == "legs" || kept[0] == "arms"; Text("The \(kept.joined(separator: " and ")) \(many ? "move" : "moves") with the body: \(many ? "they were" : "it was") against it in the scan, so \(many ? "they" : "it") can't be posed on \(many ? "their" : "its") own.").fine() }
            ForEach(axes, id: \.0) { a, t, d in
                VStack(alignment: .leading, spacing: 2) {
                    HStack { Text(t).font(.geist(15, .semibold)).foregroundStyle(Ink.paper); Text(d).font(.geist(14)).foregroundStyle(Ink.paper2); Spacer(); Text("\(Int(turn(a).wrappedValue))°").font(.mono(13)).foregroundStyle(Ink.paper) }
                    Slider(value: turn(a), in: -180...180, step: 1).accessibilityLabel("\(t) \(d)")
                }
            }
            HStack { Button("Straighten this part") { pose[part] = nil; pick(part) }.buttonStyle(.small(.ghost)); Button("Back to the scan’s pose") { pose = [:]; pick(part) }.buttonStyle(.small(.ghost)) }
            ForEach(groups, id: \.0) { g, ps in
                Text(g).legend()
                Flow(spacing: 8) { ForEach(ps, id: \.0) { b, t in chip(t, b == part && clip == nil) { pick(b) } } }
            }
        }
    }
    private func chip(_ t: String, _ on: Bool, _ go: @escaping () -> Void) -> some View { Button(action: go) { Text(t).font(.geist(14, .medium)).foregroundStyle(on ? Ink.limeInk : Ink.paper).padding(.horizontal, 14).frame(minHeight: 44).background(on ? Ink.lime : Ink.raised, in: Capsule()) }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : []) }

    private var animate: some View {
        CardBox {
            Text("Animate").title(20)
            LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) {
                ForEach(clips, id: \.0) { c, t, d in OptionRow(title: t, note: d, on: clip == c) { clip = c; let s = stage; Task { do { try await s?.engine.call("play", ["clip": c]) } catch { clip = nil; store.say("The animation couldn’t be loaded: \(error.localizedDescription)") } } } }
            }
            HStack {
                Button("Stop") { pick(part) }.buttonStyle(.small(.ghost)).disabled(clip == nil)
                Button(files.writing == "anim" ? "Writing…" : "Save it dancing (animated GLB)") { if let stage, let clip { files.write("anim", stage, store, job, ["format": "posed", "out": "animated", "anim": clip], "\(job.name) \(clip).glb") } }.buttonStyle(.small()).disabled(clip == nil || files.writing != nil)
            }
        }
    }
    private var save: some View {
        CardBox {
            Text("Save it in this pose").title(20)
            ForEach(formats, id: \.0) { f, t, d in FileRow(name: t, note: d, status: files.writing == f ? "Writing…" : nil, on: files.writing == nil) { if let stage { files.write(f, stage, store, job, ["format": "posed", "pose": pose, "out": f], "\(job.name) posed\(f == "rigged" ? " rigged.glb" : ".\(f)")") } } }
        }
    }
}

private struct PoseStage: View {
    @ObservedObject var stage: Stage
    let up: Bool, problem: String?
    var body: some View {
        StageBox(stage: stage, label: "The 3D model. Drag to turn the view, tap a part to pick it, pinch to zoom.", canFull: false) {
            if let problem { Text(problem).font(.geist(15)).foregroundStyle(Ink.paper2).multilineTextAlignment(.center).padding(28) } else if !up { Making(text: "Making the model…", value: stage.making ?? 0) }
        }
        .frame(maxHeight: 380)
    }
}
