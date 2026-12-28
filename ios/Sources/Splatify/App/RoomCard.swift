import SwiftUI

/// What a room's maker found (js/room-print.js): a piece of the cut-up room, and a thing standing in it.
struct RoomPiece: Decodable, Equatable { var name = "", check = Check() }
struct RoomThing: Codable, Equatable, Identifiable { var id = 0, wall = false, x = 0.0, z = 0.0, w = 0.0, d = 0.0, tall = 0.0, area = 0.0 }
/// The room from above as shapes to draw and tap, in metres (js/room-plan.js).
struct RoomPlan: Decodable, Equatable {
    struct Shape: Decodable, Equatable { var p: [[Double]] = [] }
    struct Thing: Decodable, Equatable, Identifiable { var id = 0, name = "", x = 0.0, z = 0.0, w = 0.0, d = 0.0, tall = 0.0, small = false, shapes: [Shape] = [] }
    var w = 1.0, h = 1.0, cells: [[[Double]]] = [], walls: [[Double]] = [], things: [Thing] = [], label = 0.3, labels: [Label] = []
    struct Label: Decodable, Equatable { var text = "", x = 0.0, y = 0.0 }
}
/// Its size: metres in the real one, millimetres in print, and the splat's own height between floor and ceiling.
struct RoomSize: Decodable, Equatable { struct Side: Decodable, Equatable, Identifiable { var id = 0, name = "" }; var mmPer = 1.0, sizeMm = 100.0, room: [Double] = [], print: [Double] = [], high = 1.0, sides: [Side] = [], bad = false; var plan: RoomPlan? }

/// Printing a room, as js/room-page.js does it: a picture to tap, a size, and its files. To scale, whole or in pieces that lock.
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
    @State private var scale = 48
    @State private var chosen: Int?
    @State private var exact = false
    @State private var extras = false
    @AppStorage("splatlet.room.printer") private var printer = 0
    @State private var fit = 0
    @AppStorage("splatlet.room.what") private var all = "apart"
    @State private var at: [[String: Any]] = []
    @State private var ceiling = false
    @State private var lines = true
    @State private var thicken = false
    @State private var made: [String: Any]?
    @State private var check: Check?
    @State private var pieces: [RoomPiece] = []
    @State private var things: [RoomThing] = []
    @State private var problem: String?
    @State private var working = false
    @State private var painting = false
    @State private var turn = 0
    @FocusState private var typing: Bool

    private let scales = [(87, "Small"), (48, "Medium"), (24, "Large"), (12, "Doll’s house")]
    /// As on the web page (js/room-page.js PRINTERS): the first fits on nearly every home printer
    private let printers: [(String, [Double]?, String)] = [("Most home printers (220 mm)", [220, 220, 250], "filament"), ("Bambu Lab A1 mini", [180, 180, 180], "filament"), ("Bambu Lab A1, P1 or X1", [256, 256, 256], "filament"), ("Creality Ender 3", [220, 220, 250], "filament"), ("Prusa MK4 or MK3", [250, 210, 220], "filament"), ("Large printers (300 mm)", [300, 300, 300], "filament"), ("Small resin printer", [143, 89, 165], "resin"), ("Medium resin printer", [218, 123, 220], "resin"), ("Large resin printer", [300, 165, 300], "resin"), ("A print service, in one piece", nil, "filament")]
    private let what = [("in", "Furnished", "Everything fixed in its place"), ("apart", "Furniture separate", "Every chair, table and counter loose, to arrange or paint"), ("out", "Empty rooms", "Just the walls and floor")]
    private let ways = [("in", "Fixed in place"), ("apart", "Loose"), ("out", "Left out")]
    private var bed: [Double]? { printers[min(printer, printers.count - 1)].1 }
    private var cut: Bool { !(size.map { fits($0.print) } ?? true) }
    private var about: Int { guard let p = size?.print, let b = bed else { return 1 }; let n = { (w: Double, d: Double) in Int((p[0] / (w - 12)).rounded(.up)) * Int((p[1] / (d - 12)).rounded(.up)) }; return min(n(b[0], b[1]), n(b[1], b[0])) * Int(((p[2] + 3) / b[2]).rounded(.up)) }
    private func fits(_ p: [Double]) -> Bool { guard let b = bed, p.count == 3 else { return true }; return max(p[0], p[1]) + 6 <= max(b[0], b[1]) && min(p[0], p[1]) + 6 <= min(b[0], b[1]) && p[2] + 3 <= b[2] }
    private var ok: Bool { guard let s = size, !s.bad else { return false }; return s.print[0] >= 40 && s.print[0] <= 1500 }

    var body: some View {
        if !walls { Callout("The walls of this room weren’t found, so it can’t be made for printing. Its files for 3D apps are below.") } else {
            CardBox {
                Text("Print it").title(20)
                if let p = size?.plan { picture(p) }
                Text("What to print").legend()
                VStack(spacing: 8) { ForEach(what, id: \.0) { v, t, d in card(t, d, all == v, leading: true) { all = v; at = []; chosen = nil } } }
                Text("How big").legend()
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 8), GridItem(.flexible())], spacing: 8) { ForEach(scales, id: \.0) { n, d in
                    card(d, size.map { "\(short($0.print[0] * Double(scale) / Double(n))) long" } ?? "1:\(n)", n == scale) { scale = n }
                } }
                Text("Your printer").legend()
                Menu { Picker("Your printer", selection: $printer) { ForEach(printers.indices, id: \.self) { Text(printers[$0].0).tag($0) } } } label: {
                    HStack { Text(printers[min(printer, printers.count - 1)].0).font(.geist(16)); Spacer(); Image(systemName: "chevron.up.chevron.down").font(.system(size: 13, weight: .semibold)).foregroundStyle(Ink.paper2) }.foregroundStyle(Ink.paper).padding(.horizontal, 14).frame(minHeight: 48).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.lineStrong, lineWidth: 1)).contentShape(Rectangle())
                }.accessibilityLabel("Your printer, \(printers[min(printer, printers.count - 1)].0)")
                if let s = size, !s.bad { Text(ok ? "\(short(s.print[0])) × \(short(s.print[1])), \(short(s.print[2])) high. \(cut ? "Too big for your printer in one go, so it comes in about \(about) pieces that lock together like a puzzle. No glue, and the joints don’t show." : bed == nil ? "In one piece." : "Fits your printer in one go.")" : s.print[0] < 40 ? "Too small to print at that size." : "Larger than 1.5 m: pick a smaller size.").font(.geist(15)).foregroundStyle(Ink.paper) }
                if working { Progress(stage: stage, text: cut ? "Finding where to cut…" : "Making the model…") } else { Button("Get the print files") { make() }.buttonStyle(.big(.primary)).disabled(!ok || files.writing != nil) }
                if let problem { Text("The model couldn’t be made: \(problem)").font(.geist(15)).foregroundStyle(Ink.signal) }
                if made != nil { result }
                drop("Exact scale", text.isEmpty ? "Estimated" : size?.bad == true ? "" : "Measured", $exact) {
                    Text("Measure one side of the real room with a tape, and the model is made to scale.").muted()
                    if let s = size, s.sides.count > 1 { row("Side") { Picker("Side", selection: $side) { ForEach(s.sides) { Text($0.name).tag($0.id) } } } }
                    HStack {
                        TextField(unit == "ft" ? "8′ 2″" : "2.45", text: $text).font(.geist(16)).foregroundStyle(Ink.paper).focused($typing).submitLabel(.done).padding(12).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(size?.bad == true ? Ink.signal : Ink.lineStrong, lineWidth: 1)).accessibilityLabel("Measured length")
                        Picker("Unit", selection: $unit) { Text("metres").tag("m"); Text("cm").tag("cm"); Text("feet").tag("ft"); Text("inches").tag("in") }.tint(Ink.paper)
                    }
                    if let s = size { Text(s.bad ? "That doesn’t read as a length. Try 2.45, or 8′ 2″." : "\(text.isEmpty ? "Not measured yet. Going by how high a phone is held, it’s roughly" : "So the room is") \(real(s.room[0])) × \(real(s.room[1])), \(real(s.room[2])) high.").muted() }
                }
                drop("Extras", [ceiling ? "Ceiling" : nil, thicken ? "Thickened" : nil].compactMap { $0 }.joined(separator: ", "), $extras) {
                    Tick(title: "Add a ceiling", note: "A flat lid to lay on top", on: ceiling) { ceiling.toggle() }
                    Tick(title: "Thicken thin parts", note: "Anything thinner than 1.5 mm is grown so it doesn’t snap", on: thicken) { thicken.toggle() }
                    Tick(title: "Engrave the floor’s lines", note: "Boards and tiles as fine grooves, on a model in pieces", on: lines) { lines.toggle() }
                }
                downloads
            }
            .toolbar { ToolbarItemGroup(placement: .keyboard) { Spacer(); Button("Done") { typing = false } } }
            .task(id: "\(side) \(text) \(unit) \(scale)") { await measure() }
            .onChange(of: "\(side) \(text) \(unit) \(scale) \(printer) \(all) \(ceiling) \(lines) \(thicken)") { _, _ in changed() }
        }
    }
    private func row(_ name: String, @ViewBuilder _ pick: () -> some View) -> some View { HStack { Text(name).font(.geist(15)).foregroundStyle(Ink.paper2); Spacer(); pick().tint(Ink.paper) }.frame(minHeight: 44) }
    private func real(_ m: Double) -> String { if unit == "ft" || unit == "in" { let n = Int((m / 0.0254).rounded()); return "\(n / 12)′ \(n % 12)″" }; return String(format: "%.1f m", m) }
    private func picture(_ name: String, _ label: String) -> some View { Group { if let i = (try? Data(contentsOf: stage.export(name))).flatMap(UIImage.init(data:)) { Image(uiImage: i).resizable().scaledToFit().clipShape(RoundedRectangle(cornerRadius: 10)).accessibilityLabel(label) } } }

    /// The model itself, in its colours, as soon as it's made
    private var look: some View {
        ZStack { WebHolder(engine: stage.engine, on: stage.making != nil || stage.shown); if painting { Making(text: "Painting it from your video…", value: stage.making ?? 0) } }
            .frame(height: 340).frame(maxWidth: .infinity).background(Ink.raised, in: RoundedRectangle(cornerRadius: 16)).clipShape(RoundedRectangle(cornerRadius: 16)).transition(.opacity)
            .accessibilityElement(children: .contain).accessibilityLabel("The model in 3D. Drag to turn it, pinch to zoom.")
    }
    @ViewBuilder private var result: some View {
        if pieces.isEmpty, painting || stage.shown { look }
        let bad = pieces.isEmpty ? check?.closed != true : pieces.contains { !$0.check.closed }
        if !pieces.isEmpty { picture("room-pieces.png", "The room from above, with its \(pieces.count) numbered pieces") }
        Label { Text(bad ? "Needs repair in your slicer" : pieces.isEmpty ? "Ready to print: one closed piece, no holes in its surface" : "\(pieces.count) pieces, each closed and ready to print").font(.geist(14)).foregroundStyle(Ink.paper) } icon: { Image(systemName: bad ? "exclamationmark.triangle" : "checkmark").foregroundStyle(bad ? Ink.lamp : Ink.lime) }
        VStack(alignment: .leading, spacing: 6) { ForEach(Array(steps.enumerated()), id: \.offset) { i, t in HStack(alignment: .firstTextBaseline, spacing: 8) { Text("\(i + 1).").foregroundStyle(Ink.paper2); Text(t).foregroundStyle(Ink.paper) }.font(.geist(14)) } }
        file("stl", "The print files again", "STL, for one colour"); file("3mf", "Print files in full colour", "3MF, for colour printers and print services")
        if !pieces.isEmpty {
            Text("Check the fit first").legend().padding(.top, 6)
            Text("Two small parts with the same joints. They should push together by hand and stay. If not, change the fit, then get the print files again.").muted()
            Picker("Fit", selection: Binding { fit } set: { fit = $0; made?["fit"] = $0 }) { Text("Tighter").tag(-1); Text("Usual").tag(0); Text("Looser").tag(1) }.pickerStyle(.segmented)
            file("fittest", "Fit test", "Two small parts, STL")
        }
    }
    private var steps: [String] { ["Print the files as they lie. They’re turned so nothing needs supports."] + (pieces.isEmpty ? [] : ["On a flat table, drop each piece straight down into place, in the order of its number."]) + (loose ? ["Set the furniture wherever you like."] : []) }
    /// What the button shared, again; in colour; and whole for 3D apps, whatever the printer.
    @ViewBuilder private var downloads: some View {
        Text("For 3D apps and AR").legend().padding(.top, 6)
        ForEach([("glb", "GLB", "Full colour, for 3D apps, games and the web"), ("usdz", "USDZ", "Full colour, for AR on iPhone, iPad and Mac"), ("obj", "OBJ", "The shape only, for older 3D apps")], id: \.0) { f, t, d in file(f, t, d) }
    }
    private func file(_ f: String, _ t: String, _ d: String) -> some View { FileRow(name: t, note: d, status: files.writing == f ? "Writing the file…" : nil, on: ok && files.writing == nil && !working && !painting) { write(f) } }
    private func write(_ f: String) {
        let p = made ?? asked, whole = ["glb", "usdz", "obj"].contains(f), zip = p["bed"] != nil || (p["ceiling"] as? Bool ?? false) || loose
        files.write(f, stage, store, job, ["format": f, "print": whole ? seen(p) : p], f == "fittest" ? "\(job.name) fit test.zip" : !whole && zip ? "\(job.name) 1-\(scale) \(f).zip" : "\(job.name) 1-\(scale).\(f)")
    }
    private var loose: Bool { (all == "apart" || at.contains { $0["how"] as? String == "apart" }) && size?.plan?.things.isEmpty == false }
    private func card(_ t: String, _ d: String, _ on: Bool, leading: Bool = false, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { VStack(alignment: leading ? .leading : .center, spacing: 2) { Text(t).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(d).font(.geist(13)).foregroundStyle(Ink.paper2) }.multilineTextAlignment(leading ? .leading : .center).padding(.vertical, 8).padding(.horizontal, leading ? 14 : 8).frame(maxWidth: .infinity, minHeight: 60, maxHeight: .infinity, alignment: leading ? .leading : .center).background(on ? Ink.lime.opacity(0.14) : Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Ink.lime : Ink.line, lineWidth: 1.5)).contentShape(Rectangle()) }.buttonStyle(.plain).accessibilityAddTraits(on ? .isSelected : [])
    }
    private func drop(_ title: String, _ side: String, _ open: Binding<Bool>, @ViewBuilder _ inside: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 14) { DropHead(title: title, side: side, open: open.wrappedValue) { withAnimation(.spring(duration: 0.38, bounce: 0.08)) { open.wrappedValue.toggle() } }.background(Ink.card).zIndex(1); if open.wrappedValue { VStack(alignment: .leading, spacing: 14) { inside() }.drops(0) } }.clipped()
    }
    private func short(_ mm: Double) -> String { unit == "ft" || unit == "in" ? "\(Int((mm / 25.4).rounded())) in" : "\(Int((mm / 10).rounded())) cm" }
    /// The room from above: tap a thing and say what to do with it.
    @ViewBuilder private func picture(_ p: RoomPlan) -> some View {
        let shown = p.things.filter { !$0.small }, t = shown.first { $0.id == chosen }, per = (size?.room[2] ?? 2.5) / 2.5, how = t.map(way) ?? all
        GeometryReader { g in
            let k = min(g.size.width / p.w, g.size.height / p.h), dx = (g.size.width - p.w * k) / 2, dy = (g.size.height - p.h * k) / 2
            ZStack {
                outline(p.cells, k, dx, dy).fill(Ink.track)
                ForEach(shown) { v in
                    let path = outline(v.shapes.map(\.p), k, dx, dy), w = way(v), on = v.id == chosen
                    ZStack { ForEach(v.shapes.indices, id: \.self) { i in
                            let q = outline([v.shapes[i].p], k, dx, dy)
                            q.fill(w == "out" ? .clear : w == "apart" ? Ink.lamp : Ink.paper3)
                            q.stroke(on ? Ink.lime : w == "out" ? Ink.paper3 : Ink.card, style: StrokeStyle(lineWidth: on ? 2.5 : 1, lineJoin: .round, dash: w == "out" && !on ? [4, 3] : []))
                        } }
                        .contentShape(path).onTapGesture { chosen = on ? nil : v.id }
                        .accessibilityElement().accessibilityLabel("\(v.name), \(ways.first { $0.0 == w }?.1 ?? "")").accessibilityAddTraits(on ? [.isButton, .isSelected] : .isButton)
                }
                Path { q in for e in p.walls where e.count == 4 { q.move(to: CGPoint(x: e[0] * k + dx, y: e[1] * k + dy)); q.addLine(to: CGPoint(x: e[2] * k + dx, y: e[3] * k + dy)) } }.stroke(Ink.paper, style: StrokeStyle(lineWidth: max(2, 0.12 * k), lineCap: .square)).allowsHitTesting(false).accessibilityHidden(true)
                ForEach(p.labels.indices, id: \.self) { i in let l = p.labels[i]; Text(l.text).font(.custom("Geist", fixedSize: max(8, p.label * k)).weight(.semibold)).foregroundStyle(Ink.paper).shadow(color: Ink.bg, radius: 1).shadow(color: Ink.bg, radius: 1).fixedSize().position(x: l.x * k + dx, y: l.y * k + dy) }.allowsHitTesting(false).accessibilityHidden(true)
            }
        }
        .aspectRatio(p.w / p.h, contentMode: .fit).frame(maxWidth: .infinity, maxHeight: 460)
        if let t {
            VStack(alignment: .leading, spacing: 2) { Text(t.name).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text("\(real(t.w * per)) × \(real(t.d * per)), \(real(t.tall * per)) high").font(.geist(14)).foregroundStyle(Ink.paper2) }.accessibilityElement(children: .combine)
            Picker("What to do with \(t.name)", selection: Binding { how } set: { v in at.removeAll { same($0, t) }; at.append(["x": t.x, "z": t.z, "how": v]); changed() }) { ForEach(ways, id: \.0) { Text($0.1).tag($0.0) } }.pickerStyle(.segmented)
        } else if !shown.isEmpty { Text("Tap something to choose for it alone").fine().frame(maxWidth: .infinity) }
    }
    private func outline(_ rings: [[[Double]]], _ k: Double, _ dx: Double, _ dy: Double) -> Path { Path { q in for r in rings where r.count > 2 { q.addLines(r.map { CGPoint(x: $0[0] * k + dx, y: $0[1] * k + dy) }); q.closeSubpath() } } }
    private func same(_ c: [String: Any], _ t: RoomPlan.Thing) -> Bool { hypot((c["x"] as! Double) - t.x, (c["z"] as! Double) - t.z) < 0.12 * (size?.high ?? 1) }
    private func way(_ t: RoomPlan.Thing) -> String { at.first { same($0, t) }?["how"] as? String ?? all }
    private func changed() { made = nil; turn += 1; if stage.shown { stage.shown = false; Task { _ = try? await stage.engine.call("hide") } }; if working || painting { working = false; painting = false; Task { await stage.stop() } } }
    private func measure() async {
        do { if !text.isEmpty { try await Task.sleep(for: .milliseconds(250)) }; let v = try await stage.engine.call("room", ["id": job.id, "side": side, "text": text, "unit": unit, "scale": scale, "things": (try? JSONSerialization.jsonObject(with: JSONEncoder().encode(things))) ?? []]); guard !Task.isCancelled else { return }
            if let s: RoomSize = stage.read(v) { size = s; if !s.sides.contains(where: { $0.id == side }), let f = s.sides.first { side = f.id } } else { walls = false }
        } catch { if !Task.isCancelled { problem = error.localizedDescription } }
    }
    /// Shown open at the top with its furniture in place, whatever is chosen for the files; without it they are there all the same.
    private func paint(_ print: [String: Any], _ mine: Int) async {
        let p = seen(print)
        working = false; painting = true; defer { if mine == turn { painting = false } }
        guard let _ = try? await stage.model(job, ["format": "glb", "print": p], keep: true), mine == turn else { return }
        _ = try? await stage.engine.call("show", ["front": 30, "tilt": 42]); if mine != turn { _ = try? await stage.engine.call("hide"); stage.shown = false }
    }
    private func seen(_ print: [String: Any]) -> [String: Any] {
        var p = print; ["bed", "plate", "material"].forEach { p[$0] = nil }; p["ceiling"] = false
        p["things"] = ["all": all == "apart" ? "in" : all, "at": at.map { $0["how"] as? String == "apart" ? $0.merging(["how": "in"]) { $1 } : $0 }] as [String: Any]; return p
    }
    private var asked: [String: Any] {
        guard let s = size else { return [:] }
        var p: [String: Any] = ["mmPer": s.mmPer, "sizeMm": s.sizeMm, "thicken": thicken, "floorPlan": false, "lines": lines, "ceiling": ceiling, "things": ["all": all, "at": at], "hollow": false, "stand": false]
        if let bed { p["plate"] = bed }; if cut, let bed { p["bed"] = bed; p["material"] = printers[min(printer, printers.count - 1)].2; p["fit"] = fit }
        return p
    }
    private func make() {
        guard size != nil else { return }; typing = false; problem = nil; working = true; turn += 1; let mine = turn
        let p = asked
        Task {
            defer { if mine == turn { working = false } }
            if stage.shown { stage.shown = false; _ = try? await stage.engine.call("hide") }
            do { let m = try await stage.model(job, ["format": "check", "print": p]); guard mine == turn else { return }; check = m.check; pieces = m.pieces ?? []; things = m.things ?? things; made = p; if size?.plan == nil { await measure() }; UIAccessibility.post(notification: .announcement, argument: "The room is ready to print"); working = false; write("stl"); while files.writing != nil { try? await Task.sleep(for: .milliseconds(200)) }; if mine == turn, pieces.isEmpty { await paint(p, mine) } }
            catch { if mine == turn, error.localizedDescription != "stopped" { problem = error.localizedDescription } }
        }
    }
}
