import SwiftUI

/// What a room's maker found (js/room-print.js): a piece of the cut-up room, and a thing standing in it.
struct RoomPiece: Decodable, Equatable { var name = "", check = Check() }
struct RoomThing: Decodable, Equatable, Identifiable { var id = 0, wall = false, x = 0.0, z = 0.0, w = 0.0, d = 0.0, tall = 0.0, area = 0.0, how = "in"; var check: Check? }
/// Its size: metres in the real one, millimetres in print, and the splat's own height between floor and ceiling.
struct RoomSize: Decodable, Equatable { struct Side: Decodable, Equatable, Identifiable { var id = 0, name = "" }; var mmPer = 1.0, room: [Double] = [], print: [Double] = [], high = 1.0, sides: [Side] = [], bad = false }

/// Printing a room, as js/room-page.js does it: to scale, whole or in pieces that lock, its furniture kept, apart or left out.
struct RoomCard: View {
    let job: Job
    @ObservedObject var stage: Stage
    @ObservedObject var files: Files
    @EnvironmentObject var store: Store
    @State private var size: RoomSize?
    @State private var walls = true
    @State private var side = 0
    @State private var text = ""
    @State private var unit = Locale.current.measurementSystem == .us ? "ft" : "m"
    @State private var scale = 24
    @State private var printer = 0
    @State private var all = "in"
    @State private var at: [[String: Any]] = []
    @State private var ceiling = false
    @State private var lines = true
    @State private var made: [String: Any]?
    @State private var check: Check?
    @State private var pieces: [RoomPiece] = []
    @State private var things: [RoomThing] = []
    @State private var problem: String?
    @State private var working = false
    @State private var turn = 0
    @FocusState private var typing: Bool

    private let scales = [(12, "doll’s house"), (24, "half of that"), (48, "quarter inch"), (87, "model trains")]
    private let printers: [(String, [Double]?)] = [("In one piece", nil), ("180 × 180 × 180 mm", [180, 180, 180]), ("220 × 220 × 250 mm", [220, 220, 250]), ("256 × 256 × 256 mm", [256, 256, 256]), ("300 × 300 × 300 mm", [300, 300, 300])]
    private let ways = [("in", "In the room"), ("apart", "Its own piece"), ("out", "Left out")]
    private var bed: [Double]? { printers[printer].1 }
    private func fits(_ p: [Double]) -> Bool { guard let b = bed, p.count == 3 else { return true }; return max(p[0], p[1]) + 6 <= max(b[0], b[1]) && min(p[0], p[1]) + 6 <= min(b[0], b[1]) && p[2] + 3 <= b[2] }
    private var ok: Bool { guard let s = size, !s.bad else { return false }; return s.print[0] >= 40 && s.print[0] <= 1500 }

    var body: some View {
        if !walls { Callout("The walls of this room weren’t found, so it can’t be made for printing. Its files for 3D apps are below.") } else {
            CardBox {
                Text("Print it").title(20)
                Text("Your room like a doll’s house: solid walls and floor, open at the top.").muted()
                Text("The real room").legend()
                Text("Measure one side with a tape, and the model is made to scale.").muted()
                if let s = size, s.sides.count > 1 { row("Side") { Picker("Side", selection: $side) { ForEach(s.sides) { Text($0.name).tag($0.id) } } } }
                HStack {
                    TextField(unit == "ft" ? "8′ 2″" : "2.45", text: $text).font(.geist(16)).foregroundStyle(Ink.paper).focused($typing).submitLabel(.done).padding(12).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(size?.bad == true ? Ink.signal : Ink.lineStrong, lineWidth: 1)).accessibilityLabel("Measured length")
                    Picker("Unit", selection: $unit) { Text("metres").tag("m"); Text("cm").tag("cm"); Text("feet").tag("ft"); Text("inches").tag("in") }.tint(Ink.paper)
                }
                if let s = size { Text(s.bad ? "That doesn’t read as a length. Try 2.45, or 8′ 2″." : "\(text.isEmpty ? "Not measured yet. Going by how high a phone is held, it’s roughly" : "So the room is") \(real(s.room[0])) × \(real(s.room[1])), \(real(s.room[2])) high.").muted() }
                Text("Scale").legend()
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) { ForEach(scales, id: \.0) { n, d in
                    Button { scale = n } label: { VStack(spacing: 2) { Text("1:\(n)").font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(d).font(.geist(13)).foregroundStyle(Ink.paper2) }.frame(maxWidth: .infinity, minHeight: 56).background(n == scale ? Ink.lime.opacity(0.14) : Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(n == scale ? Ink.lime : Ink.line, lineWidth: 1.5)) }.buttonStyle(.plain).accessibilityAddTraits(n == scale ? .isSelected : [])
                } }
                row("Largest print") { Picker("Largest print", selection: $printer) { ForEach(printers.indices, id: \.self) { Text(printers[$0].0).tag($0) } } }
                row("Furniture") { Picker("Furniture", selection: Binding { all } set: { all = $0; at = [] }) { Text("In the room").tag("in"); Text("Each its own piece").tag("apart"); Text("Left out").tag("out") } }
                Tick(title: "Add a ceiling", note: "A flat lid, as a piece of its own, to lay on top. Left off, you can look in from above", on: ceiling) { ceiling.toggle() }
                Tick(title: "Engrave the floor’s lines", note: "Boards, tiles and rugs as fine grooves: they show in one colour", on: lines) { lines.toggle() }
                if let s = size, !s.bad { Text(ok ? "At 1:\(scale) the model is \(Int(s.print[0].rounded())) × \(Int(s.print[1].rounded())) mm, \(Int(s.print[2].rounded())) mm high.\(fits(s.print) ? "" : " Too large for that printer, so it’s cut into pieces that lock together without glue.")" : s.print[0] < 40 ? "Too small to print at that scale." : "Larger than 1.5 m: pick a smaller scale.").muted() }
                if working { Progress(stage: stage, text: "Making the model…") } else { Button(size.map { fits($0.print) } ?? true ? "Make the model" : "Cut it into pieces") { make() }.buttonStyle(.big(.primary)).disabled(!ok || files.writing != nil) }
                if let problem { Text("The model couldn’t be made: \(problem)").font(.geist(15)).foregroundStyle(Ink.signal) }
                if made != nil { result }
                if !things.isEmpty { list }
            }
            .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { typing = false } } }
            .task(id: "\(side) \(text) \(unit) \(scale)") { await measure() }
            .onChange(of: "\(side) \(text) \(unit) \(scale) \(printer) \(all) \(ceiling) \(lines)") { _, _ in made = nil; turn += 1; if working { working = false; Task { await stage.stop() } } }
        }
    }
    private func row(_ name: String, @ViewBuilder _ pick: () -> some View) -> some View { HStack { Text(name).font(.geist(15)).foregroundStyle(Ink.paper2); Spacer(); pick().tint(Ink.paper) }.frame(minHeight: 44) }
    private func real(_ m: Double) -> String { if unit == "ft" || unit == "in" { let n = Int((m / 0.0254).rounded()); return "\(n / 12)′ \(n % 12)″" }; return String(format: "%.1f m", m) }
    private func picture(_ name: String, _ label: String) -> some View { Group { if let i = (try? Data(contentsOf: stage.export(name))).flatMap(UIImage.init(data:)) { Image(uiImage: i).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 10)).accessibilityLabel(label) } } }

    @ViewBuilder private var result: some View {
        let bad = pieces.isEmpty ? check?.closed != true : pieces.contains { !$0.check.closed }
        if !pieces.isEmpty { picture("room-pieces.png", "The room from above, with its \(pieces.count) numbered pieces") }
        Label { Text(bad ? "Needs repair in your slicer" : pieces.isEmpty ? "Ready to print: one closed piece, no holes in its surface" : "\(pieces.count) pieces, each closed and ready to print").font(.geist(14)).foregroundStyle(Ink.paper) } icon: { Image(systemName: bad ? "exclamationmark.triangle" : "checkmark").foregroundStyle(bad ? Ink.lamp : Ink.lime) }
        ForEach([("3mf", "3MF", "Full colour, for colour printers and print services"), ("stl", "STL", "The shape only, for one-colour printers")], id: \.0) { f, t, d in
            FileRow(name: t, note: d, status: files.writing == f ? "Writing the file…" : nil, on: files.writing == nil && !working) { if let made { files.write(f, stage, store, job, ["format": f, "print": made], pieces.isEmpty ? "\(job.name) 1-\(scale).\(f)" : "\(job.name) 1-\(scale) pieces \(f).zip") } }
        }
    }
    @ViewBuilder private var list: some View {
        let per = (size?.room[2] ?? 2.5) / 2.5
        Text("What’s in the room").legend().padding(.top, 6)
        Text("Keep each thing in the room, print it as its own piece, or leave it out. Then make the model again.").muted()
        picture("room-things.png", "The room from above, with \(things.count) numbered things")
        ForEach(things.filter { $0.area >= 0.25 }) { t in
            HStack(spacing: 10) {
                Text("\(t.id)").font(.geist(15, .semibold)).foregroundStyle(Ink.paper).monospacedDigit().frame(width: 26)
                VStack(alignment: .leading, spacing: 2) { Text(t.wall ? "Wall or tall unit" : "Furniture").font(.geist(15)).foregroundStyle(Ink.paper); Text("\(real(t.w * per)) × \(real(t.d * per)), \(real(t.tall * per)) high").font(.geist(13)).foregroundStyle(Ink.paper2) }
                Spacer()
                Picker("What to do with number \(t.id)", selection: Binding { t.how } set: { choose(t, $0) }) { ForEach(ways, id: \.0) { Text($0.1).tag($0.0) } }.labelsHidden().tint(Ink.paper)
            }
            .padding(.horizontal, 10).frame(minHeight: 52).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10))
        }
    }
    private func choose(_ t: RoomThing, _ how: String) {
        let near = 0.12 * (size?.high ?? 1); at.removeAll { hypot(($0["x"] as! Double) - t.x, ($0["z"] as! Double) - t.z) <= near }; at.append(["x": t.x, "z": t.z, "how": how])
        if let i = things.firstIndex(where: { $0.id == t.id }) { things[i].how = how }; made = nil; turn += 1
    }
    private func measure() async {
        do { if !text.isEmpty { try await Task.sleep(for: .milliseconds(250)) }; let v = try await stage.engine.call("room", ["id": job.id, "side": side, "text": text, "unit": unit, "scale": scale]); guard !Task.isCancelled else { return }
            if let s: RoomSize = stage.read(v) { size = s; if !s.sides.contains(where: { $0.id == side }), let f = s.sides.first { side = f.id } } else { walls = false }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    private func make() {
        guard let s = size else { return }; typing = false; problem = nil; working = true; turn += 1; let mine = turn
        var p: [String: Any] = ["mmPer": s.mmPer, "sizeMm": s.print.max()!, "thicken": false, "floorPlan": false, "lines": lines, "ceiling": ceiling, "things": ["all": all, "at": at], "hollow": false, "stand": false]
        if !fits(s.print), let bed { p["bed"] = bed; p["material"] = "filament"; p["fit"] = 0 }
        Task {
            defer { if mine == turn { working = false } }
            do { let m = try await stage.model(job, ["format": "check", "print": p]); guard mine == turn else { return }; check = m.check; pieces = m.pieces ?? []; things = m.things ?? []; made = p; UIAccessibility.post(notification: .announcement, argument: "The room is ready to print") }
            catch { if mine == turn, error.localizedDescription != "stopped" { problem = error.localizedDescription } }
        }
    }
}
