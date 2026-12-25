import SwiftUI

/// Files made for sharing or saving, one at a time: which is being written, and how far it is.
@MainActor
final class Files: ObservableObject {
    @Published var writing: String?
    func write(_ key: String, _ stage: Stage, _ store: Store, _ j: Job, _ msg: [String: Any], _ name: String) {
        guard writing == nil else { return }; writing = key
        Task { defer { writing = nil }; do { if let f = try await stage.model(j, msg, file: name).file { share([f]) } } catch { if error.localizedDescription != "stopped" { store.say("The file couldn’t be made: \(error.localizedDescription)") } } }
    }
}

struct FileRow: View {
    let name: String, note: String
    var status: String?
    let on: Bool
    let go: () -> Void
    var body: some View {
        Button(action: go) {
            VStack(alignment: .leading, spacing: 2) { Text(name).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(status ?? note).font(.geist(14)).foregroundStyle(Ink.paper2).multilineTextAlignment(.leading) }
                .frame(maxWidth: .infinity, alignment: .leading).padding(12).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(!on).opacity(on || status != nil ? 1 : 0.45)
    }
}

struct Tick: View {
    let title: String, note: String
    let on: Bool
    var enabled = true
    let flip: () -> Void
    var body: some View {
        Button(action: flip) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: on ? "checkmark.square.fill" : "square").font(.system(size: 20)).foregroundStyle(on ? Ink.lime : Ink.paper3)
                VStack(alignment: .leading, spacing: 3) { Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(note).font(.geist(14)).foregroundStyle(Ink.paper2) }.multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
            }
            .frame(minHeight: 44).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(!enabled).accessibilityElement(children: .combine).accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
    }
}

struct Option: Identifiable { let id: String, title: String, note: String }
let grassOption = Option(id: "grass", title: "Shoes in grass", note: "Filmed standing in grass? It hides the shoes, which come out thin. This builds them solid down to the ground. Leave it off if the feet look right")
let costumeOption = Option(id: "costume", title: "Costume or mask", note: "For a head that isn’t a bare human face: a mask, an animal head, a helmet. It’s made as scanned, with no human face fitted to it")

struct ModelPage: View {
    let job: Job
    @EnvironmentObject var store: Store
    @State private var stage: Stage?
    @StateObject private var files = Files()
    @State private var mm = 100
    @State private var opts: [String: Bool] = ["hollow": true]
    @State private var other = ""
    @State private var check: Check?
    @State private var usd: Double?
    @State private var problem: String?
    @State private var scene = false
    @State private var turn = 0
    @State private var more = false
    @FocusState private var typing: Bool

    private let sizes = [50, 75, 100, 150, 200], sold = [75, 100, 150]
    private let choices = [Option(id: "fine", title: "High detail", note: "A finer model: more shape in hair, eyes and folds, about twice the triangles. Takes longer to make and download"), Option(id: "relief", title: "Carve detail (experimental)", note: "Uses the photos’ shading to carve folds, seams and hair into the surface. Black and white patterns can get carved too"), grassOption, costumeOption, Option(id: "hollow", title: "Hollow", note: "A 2 mm shell with a drain hole underneath: less resin, a lower price"), Option(id: "thicken", title: "Thicken thin parts", note: "Anything thinner than 1.5 mm (fingers, hair, stems, handles, straps) grown so it prints and doesn’t snap"), Option(id: "stand", title: "Stand", note: "A round base underneath, 3 mm thick, so it stands up")]
    private var room: Bool { store.isRoom(job) }
    private var ready: Bool { (check != nil || room) && files.writing == nil }
    private func on(_ k: String) -> Bool { opts[k] ?? false }
    private var print: [String: Any] { var p: [String: Any] = ["sizeMm": mm]; for c in choices { p[c.id] = on(c.id) }; return p }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(job.name).title(); Text("3D model, printing and files").muted()
                if room { if let stage { RoomCard(job: job, stage: stage, files: files) } } else { printCard }
                download
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively)
        .background { if let stage { Hidden(stage: stage).frame(width: 2, height: 2).opacity(0.02).allowsHitTesting(false).accessibilityHidden(true) } }
        .onAppear {
            guard stage == nil else { return }
            if let s = UserDefaults.standard.dictionary(forKey: "print") { mm = s["sizeMm"] as? Int ?? 100; for k in ["hollow", "thicken", "stand", "fine"] { if let v = s[k] as? Bool { opts[k] = v } } }
            if !sizes.contains(mm) { other = "\(mm)" }
            scene = room; stage = Stage(store); if !room { prepare() }
        }
        .onDisappear { if check == nil { Task { await stage?.stop() } } }
    }

    private var printCard: some View {
        CardBox {
            Text("Print it").title(20)
            Text("A solid model in full colour, checked and made ready to print.").muted()
            if let problem { Text("The model couldn’t be made: \(problem)").font(.geist(15)).foregroundStyle(Ink.signal); Button("Try again") { prepare() }.buttonStyle(.small()) }
            else if let check { result(check) } else if let stage { Progress(stage: stage, text: "Making the model at \(mm) mm…") }
            Text("Height").legend()
            LazyVGrid(columns: Array(repeating: GridItem(.flexible(), spacing: 8), count: 3), spacing: 8) {
                ForEach(sizes, id: \.self) { v in
                    Button { typing = false; other = ""; pick(v) } label: { cell(Text("\(v) mm").font(.geist(16, .semibold)).lineLimit(1).minimumScaleFactor(0.6).foregroundStyle(Ink.paper), v == mm) }.buttonStyle(.plain).accessibilityAddTraits(v == mm ? .isSelected : [])
                }
                cell(TextField("Other", text: $other).keyboardType(.numberPad).multilineTextAlignment(.center).font(.geist(16, .semibold)).foregroundStyle(Ink.paper).focused($typing).accessibilityLabel("Other height in millimetres, 30 to 200"), !sizes.contains(mm))
            }
            .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { typing = false } } }
            .onChange(of: typing) { _, t in if !t { useOther() } }
            VStack(alignment: .leading, spacing: 14) {
                DropHead(title: "Options", side: choices.filter { on($0.id) }.map { $0.title.replacingOccurrences(of: " (experimental)", with: "") }.joined(separator: ", "), open: more) { withAnimation(.spring(duration: 0.38, bounce: 0.08)) { more.toggle() } }.background(Ink.card).zIndex(1)
                if more { ForEach(Array(choices.enumerated()), id: \.element.id) { i, c in Tick(title: c.title, note: c.note, on: on(c.id)) { opts[c.id] = !on(c.id); prepare() }.drops(i) } }
            }
            .clipped()
            if let s = job.size, s < 8e6 { Text(job.video != nil ? "Made on a phone. For the most detailed model, open this splat on a computer signed in to your account and press Remake from the video: a computer trains it with far more detail." : "Made on a phone. For the most detailed model, choose Another device when you make a splat, and let a computer train it.").fine() }
        }
    }
    private func cell(_ v: some View, _ on: Bool) -> some View { v.frame(maxWidth: .infinity, minHeight: 50).background(on ? Ink.lime.opacity(0.14) : Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Ink.lime : Ink.line, lineWidth: 1.5)).contentShape(Rectangle()) }

    @ViewBuilder private func result(_ c: Check) -> some View {
        if sold.contains(mm) {
            let ours = max(49, Int((((usd ?? c.estimateUsd ?? 0) * 1.6 + 25) / 10).rounded(.up)) * 10 - 1)
            VStack(alignment: .leading, spacing: 2) { Text("\(usd == nil ? "about " : "")$\(ours)").font(.geist(26, .semibold)).foregroundStyle(Ink.paper); Text("Printed in full colour and posted to you, US shipping included").font(.geist(14)).foregroundStyle(Ink.paper2) }.accessibilityElement(children: .combine)
            NavigationLink(value: Page.figurine(job.id)) { Text("Order it") }.buttonStyle(.big(.primary))
        } else { NavigationLink(value: Page.figurine(job.id)) { Text("Figurines come in 7.5, 10, 15 cm: order one.").font(.geist(14)).foregroundStyle(Ink.lime).frame(minHeight: 44) } }
        VStack(alignment: .leading, spacing: 8) {
            ForEach(lines(c), id: \.1) { good, t in Label { Text(t).font(.geist(14)).foregroundStyle(Ink.paper) } icon: { Image(systemName: good ? "checkmark" : "exclamationmark.triangle").foregroundStyle(good ? Ink.lime : Ink.lamp) } }
        }
    }
    private func lines(_ c: Check) -> [(Bool, String)] {
        let faults = [c.openEdges > 0 ? "has gaps in it" : nil, c.pieces > 1 ? "is in \(c.pieces) separate pieces" : nil, c.pinchedEdges > 0 ? "pinches to nothing in places" : nil].compactMap { $0 }
        var l = [(c.closed, c.closed ? "Ready to print: one closed piece, no holes in its surface" : "May not print: the surface \(faults.joined(separator: " and "))")]
        l.append((true, "\(c.size.map { String(Int($0.rounded())) }.joined(separator: " × ")) mm, \(String(format: "%.1f", c.volume / 1000)) cm³ of resin"))
        if let h = c.prep?.hollow, (h.cells ?? 0) > 0 {
            var at: [String] = []; for w in h.holes ?? [] { let t = w == "down" ? "underneath" : "at the \(w)"; if !at.contains(t) { at.append(t) } }
            let hole = (h.holeMm ?? 0).formatted(); l.append((true, "Hollow, with \((h.pockets ?? 1) > 1 ? "\(h.pockets!) \(hole) mm drain holes" : "a \(hole) mm drain hole") (\(at.joined(separator: ", ")))"))
        } else if on("hollow") { l.append((true, "Too slender to hollow: solid throughout")) }
        if on("thicken") { l.append((true, (c.prep?.grownCells ?? 0) > 0 ? "Thin parts thickened to 1.5 mm" : "No part thinner than 1.5 mm")) }
        else { let thin = (c.prep?.thinCells ?? 0) > 0; l.append((!thin, thin ? "Some parts are thinner than 1.5 mm and may break: Thicken thin parts fixes that" : "No part thinner than 1.5 mm")) }
        if let d = c.prep?.standMm?.diameter { l.append((true, "Stand \(d.formatted()) mm across")) }
        l.append((true, "\(c.triangles.formatted()) triangles")); return l
    }

    private var download: some View {
        CardBox {
            Text(room ? "The scan" : "Download").title(20)
            if !room { // a room's own files are in its card
                if !ready, files.writing == nil { Text("Ready once the model is made.").muted() }
                Text("To print it yourself").legend()
                file("3mf", "3MF", "Full colour, for colour printers and print services", ["format": "3mf", "print": print], "\(job.name) \(mm) mm.3mf")
                file("stl", "STL", "The shape only, for one-colour printers", ["format": "stl", "print": print], "\(job.name) \(mm) mm.stl")
                Text("For 3D apps and AR").legend().padding(.top, 6)
                Picker("What the file includes", selection: $scene) { Text("Just the subject").tag(false); Text("The whole scene").tag(true) }.pickerStyle(.segmented)
                app("glb", "GLB", "A solid model in full colour: Blender, games, the web")
                app("usdz", "USDZ", "A solid model for AR on iPhone, iPad and Mac")
                app("zip", "OBJ", "A solid model with its texture, for older 3D apps")
            }
            if !room { Text("The splat itself").legend().padding(.top, 6) }
            FileRow(name: "PLY", note: "The scan itself, for SuperSplat, Blender add-ons and other splat apps", status: files.writing == "ply" ? "Getting it…" : nil, on: files.writing == nil) { ply() }
            file("splatglb", "Splat GLB", "Not a solid model: the scan as you see it here, for Gaussian splat viewers", ["format": "splatglb", "scope": scene ? "scene" : "subject"], "\(job.name) splat.glb")
            if check?.pose?.ok == true { NavigationLink(value: Page.pose(job.id)) { NavRow(icon: "figure.arms.open", title: "Pose it", detail: "Move the arms, legs and head, then save it in that pose").opens(Page.pose(job.id)) } }
        }
    }
    private func file(_ k: String, _ t: String, _ d: String, _ msg: [String: Any], _ name: String) -> some View {
        FileRow(name: t, note: d, status: files.writing == k ? "Writing the file…" : nil, on: ready) { if let stage { files.write(k, stage, store, job, msg, name) } }
    }
    private func app(_ f: String, _ t: String, _ d: String) -> some View {
        file(f, t, d, ["format": f, "scope": scene ? "scene" : "subject", "fine": on("fine"), "grass": on("grass"), "costume": on("costume"), "relief": on("relief")], "\(job.name)\(scene ? " scene" : "").\(f)")
    }
    private func ply() {
        files.writing = "ply"
        Task {
            defer { files.writing = nil }
            do { let to = store.work.appendingPathComponent("exports/\(job.name.replacingOccurrences(of: "/", with: "-")).ply"), d = try await store.raw("jobs/\(job.id)/splat.ply?r=2"); try FileManager.default.createDirectory(at: to.deletingLastPathComponent(), withIntermediateDirectories: true); try d.write(to: to); share([to]) }
            catch { store.say("The file couldn't be fetched: \(error.localizedDescription)") }
        }
    }

    private func pick(_ v: Int) { if v != mm { mm = v; prepare() } }
    /// Any whole size from 30 to 200 mm, brought into range.
    private func useOther() { guard let v = Int(other) else { if !sizes.contains(mm) { other = "\(mm)" }; return }; let c = min(200, max(30, v)); other = sizes.contains(c) ? "" : "\(c)"; pick(c) }

    private func prepare() {
        guard let stage else { return }
        UserDefaults.standard.set(["sizeMm": mm, "hollow": on("hollow"), "thicken": on("thicken"), "stand": on("stand"), "fine": on("fine")], forKey: "print")
        turn += 1; let mine = turn, size = mm, p = print
        check = nil; usd = nil; problem = nil
        Task {
            await stage.stop()
            guard mine == turn else { return }
            do {
                let c = try await stage.model(job, ["format": "check", "print": p]).check
                guard mine == turn else { return }
                guard let c else { problem = "the check couldn’t be read"; return }
                check = c; UIAccessibility.post(notification: .announcement, argument: "\(job.name)’s 3D model is ready")
                guard sold.contains(size) else { return }
                let key = "\(size)-" + [("hollow", "h"), ("thicken", "t"), ("stand", "s"), ("fine", "f"), ("grass", "g"), ("costume", "c"), ("relief", "r")].map { on($0.0) ? $0.1 : "" }.joined()
                // the exact price, when it comes: what's shown until then is a guess
                let q = try? await stage.engine.call("price", ["id": job.id, "name": job.name, "opts": key, "mm": min(200, max(30, Int((c.longestMm ?? 0).rounded()))), "msg": ["format": "glb", "print": p]])
                if mine == turn { usd = (q as? NSNumber)?.doubleValue }
            } catch { if mine == turn, error.localizedDescription != "stopped" { problem = error.localizedDescription } }
        }
    }
}

struct Progress: View {
    @ObservedObject var stage: Stage
    let text: String
    var body: some View {
        ZStack { WebHolder(engine: stage.engine, on: stage.making != nil); Making(text: text, value: stage.making ?? 0) }
            .frame(height: 340).frame(maxWidth: .infinity).background(Ink.raised, in: RoundedRectangle(cornerRadius: 16)).clipShape(RoundedRectangle(cornerRadius: 16)).transition(.opacity)
    }
}
/// The model maker has to be on screen to run at full speed, so it waits here, unseen, when it has nothing to show.
private struct Hidden: View {
    @ObservedObject var stage: Stage
    var body: some View { WebHolder(engine: stage.engine, on: stage.making == nil && !stage.shown) }
}
