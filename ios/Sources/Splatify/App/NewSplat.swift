import AVFoundation
import PhotosUI
import SwiftUI

/// New splat: a name, how to film, where and how it's made, then a video. While it sends, the same sheet shows how far it is.
struct NewSplatSheet: View {
    @EnvironmentObject var store: Store
    @AppStorage("toured") private var toured = false
    @State private var name = ""
    @State private var tips = false
    @State private var made = false
    @State private var item: PhotosPickerItem?
    @State private var film = false
    @State private var fetching = false
    @State private var askStop = false

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                SheetHead(title: "New splat") { close() }
                if let s = store.sending { sending(s) } else { pick }
            }
            .padding(20)
        }
        .safeAreaInset(edge: .bottom, spacing: 0) { if store.sending == nil { buttons } }
        .sheetLook().interactiveDismissDisabled(store.sending != nil)
        .onAppear { tips = store.shown.count < 3 && !toured }
        .onChange(of: item) { _, i in if let i { take(i) } }
        .fullScreenCover(isPresented: $film) { CaptureView { start($0) } }
        .alert("Stop sending? The frames sent so far are thrown away.", isPresented: $askStop) { Button("Stop", role: .destructive) { store.cancelSend(); store.sheet = nil }; Button("Keep sending", role: .cancel) {} }
    }
    private func close() { if store.sending != nil, store.sending?.error == nil { askStop = true } else { store.sending = nil; store.sheet = nil } }
    private func start(_ url: URL) { let n = name.trimmingCharacters(in: .whitespaces); store.start(video: url, name: n.isEmpty ? store.nextName : String(n.prefix(60)), room: store.filmsRoom) }
    private func take(_ i: PhotosPickerItem) {
        fetching = true
        Task {
            defer { fetching = false; item = nil }
            do { if let m = try await i.loadTransferable(type: Movie.self) { start(m.url) } else { store.say("That video couldn't be opened.") } } catch { store.say("That video couldn't be opened: \(error.localizedDescription)") }
        }
    }

    @ViewBuilder private var pick: some View {
        TextField(store.nextName, text: $name).font(.geist(20, .semibold)).foregroundStyle(Ink.paper).submitLabel(.done).accessibilityLabel("Splat name")
            .padding(.horizontal, 14).frame(minHeight: 50).background(Ink.raised, in: RoundedRectangle(cornerRadius: 9))
        Picker("What are you filming?", selection: Binding { store.filmsRoom } set: { v in withAnimation(.easeOut(duration: 0.2)) { store.filmsRoom = v; if v, store.rooms.isEmpty { tips = true } } }) { Text("A thing or a person").tag(false); Text("A room").tag(true) }.pickerStyle(.segmented)
        VStack(alignment: .leading, spacing: 14) {
            DropHead(title: "How to film it", open: tips, line: tips) { withAnimation(.spring(duration: 0.38, bounce: 0.08)) { tips.toggle() } }.background(Ink.raised).zIndex(1)
            if tips, store.filmsRoom {
                Tip("arrow.trianglehead.2.clockwise", "Back to the wall, facing across the room", "Walk slowly round the edge of the room, your back close to the walls and the phone pointing at the far side. Where furniture is in the way, go round it. Two laps: chest height, then knee height, the phone level both times. End each lap where it began. About a minute a room.").drops(0)
                RoomLap().drops(1)
                Tip("figure.walk", "Walk, don't spin", "Depth comes from seeing each thing from two places. Turning on the spot shows it from one, and those frames can't be placed.").drops(2)
                Tip("sofa", "Then the big things, the ceiling and the floor", "Show each couch, table and counter from two sides, feet and top in view: that's how the 3D model knows its size. For a close look, step in and back out again without stopping. Last, tilt slowly up along the ceiling, then down over the floor where you walked.").drops(3)
                Tip("door.left.hand.open", "A whole floor: one lap for each area", "One room comes out sharpest. For a whole floor in one video (up to 8 minutes), do the laps in each area, then walk slowly on to the next. Film hallways, doorways and stairs there and back. Keep something with detail in view, like a door frame or a shelf: where a blank wall fills the picture, the walk comes apart.").drops(4)
                Tip("hand.raised", "Keep it steady and bright", "Both hands, elbows against your sides, soft knees. Lights on, curtains open, nobody moving through it. Film at 60 fps if your phone can: a shake blurs each frame half as much. Settings, Camera, Record Video has that, and Lock White Balance, which keeps the colors from drifting. Mirrors, windows and screens come out blurry.").drops(5)
            } else if tips {
                Tip("arrow.trianglehead.2.clockwise", "Three slow laps around it", "First at eye level. Then with your arm up, the phone above your head (higher than the top of theirs), tilted down at it. Then low, near your waist, tilted up. Keep them head to toe in the picture the whole way round. Twice as slow as feels natural: the top of a head and under a chin only come out if a lap filmed them.").drops(0)
                Laps().drops(1)
                Tip("viewfinder", "Keep it in the middle", "Fill about half the frame, all of it in view the whole way round: a head cut off at the top stays missing. Don't zoom or switch lenses.").drops(2)
                Tip("figure.stand", "It stays still, you move", "The subject must not move or turn, even a person: they stand still while you walk around them. Even light helps; shiny and see-through things come out blurry.").drops(3)
                Tip("square.grid.3x3", "Something behind it", "Not a plain wall: a blank wall gives splatify nothing to line up, and it comes out as haze round the subject. Furniture, shelves or a busy room work best.").drops(4)
            }
        }
        .padding(.horizontal, 14).padding(.bottom, tips ? 14 : 0).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).clipShape(RoundedRectangle(cornerRadius: 10))

        let here = store.place == "here"
        VStack(alignment: .leading, spacing: 14) {
            DropHead(title: "How it’s made", side: here ? "On this phone, about \(min("phone", store.version))" : store.place == "link" ? "On another device" : "Render queue", open: made, line: made) { withAnimation(.spring(duration: 0.38, bounce: 0.08)) { made.toggle() } }.background(Ink.raised).zIndex(1)
            if made { VStack(alignment: .leading, spacing: 12) {
            Text("Make it on").legend()
            OptionRow(title: "This phone", side: min("phone", store.version), note: store.here == nil ? "Checking whether this phone can make splats…" : store.here == false ? Store.cant : "Nothing leaves your phone but the frames. The catch: less detail than a computer. Keep splatify open with the screen on while it works: it gets warm and uses battery.", on: store.place == "here", enabled: store.here != false) { store.place = "here" }
            OptionRow(title: "Another device", side: min("computer", store.version), note: "You get a link to open on a computer with Chrome or Edge: more detail, and sharper faces on people. This phone can close splatify once it's sent.", on: store.place == "link") { store.place = "link" }
            OptionRow(title: "Render queue", side: "later", note: store.user == nil ? "For accounts: queue up videos here, then make them all on a computer." : "Send it now and make it later on a computer signed in to your account. Queue up several, then start them all there.", on: store.place == "queue", enabled: store.user != nil) { store.place = "queue" }
            if store.user == nil { Button("Sign in to use the render queue") { store.sheet = .account }.font(.geist(14, .medium)).foregroundStyle(Ink.lime).frame(minHeight: 44) }

            HStack(alignment: .firstTextBaseline) { Text("Detail").legend(); Text(here ? "times on this phone" : "times on a recent computer").font(.geist(13)).foregroundStyle(Ink.paper3) }
            OptionRow(title: "Quick (stamp)", side: "About \(min(here ? "phone" : "computer", "stamp"))", note: here ? "Quickest, and the safest on older iPhones." : "Quickest.", on: store.version == "stamp") { store.version = "stamp" }
            OptionRow(title: "Finer (chisel)", side: "About \(min(here ? "phone" : "computer", "chisel"))", note: "Trained at a larger size: finer detail.", on: store.version == "chisel") { store.version = "chisel" }
            if !store.filmsRoom { SwitchRow(title: "Isolate the object", note: "Keeps only the thing you walked around: no floor, walls or things nearby. Best for one object on a floor or table.", on: Binding { store.isolate } set: { store.isolate = $0 }) }
            }.drops(0) }
        }
        .padding(.horizontal, 14).padding(.bottom, made ? 14 : 0).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).clipShape(RoundedRectangle(cornerRadius: 10))
        if here { VStack(alignment: .leading, spacing: 2) { Text(store.filmsRoom ? "On a phone you get a small version of the room, without the 3D model you can print." : "A computer makes it with more detail, and a sharper face.").font(.geist(14)).foregroundStyle(Ink.paper2); Button("Make it on a computer") { store.place = "link"; store.say("You’ll get a link to open on a computer") }.font(.geist(14, .medium)).foregroundStyle(Ink.lime).frame(minHeight: 44) } }

        Text("Use one video, filmed while walking around. Filming in the Camera app? Set Settings › Camera › Record Video to 1080p at 60 fps: indoors, each frame comes out sharper. Your frames are deleted from the server once the splat is made, except a few photos kept with it for its 3D model.").fine()
    }
    private var buttons: some View {
        let getting = fetching
        return VStack(spacing: 8) {
            if !store.filmsRoom { Button { film = true } label: { Label("Film with guidance", systemImage: "video") }.buttonStyle(.big(.primary)) }
            PhotosPicker(selection: $item, matching: .videos, preferredItemEncoding: .current) { Label(getting ? "Getting the video…" : "Choose a video", systemImage: "photo.on.rectangle") }.buttonStyle(.big(store.filmsRoom ? .primary : .plain)).disabled(fetching)
        }.padding(.horizontal, 20).padding(.vertical, 12).background(Ink.card)
    }
    private func min(_ on: String, _ v: String) -> String { store.minutes[v]?[store.filmsRoom ? on + "Room" : on].map { "\($0) min" } ?? (v == "stamp" ? "10 min" : "16 min") }

    @ViewBuilder private func sending(_ s: Store.Sending) -> some View {
        Text(s.name).font(.geist(20, .semibold)).foregroundStyle(Ink.paper)
        HStack(spacing: 6) { ForEach(Array(s.film.prefix(4).enumerated()), id: \.offset) { _, d in if let i = UIImage(data: d) { Image(uiImage: i).resizable().scaledToFill().frame(width: 70, height: 92).clipShape(RoundedRectangle(cornerRadius: 5)) } } }.frame(minHeight: 92).accessibilityHidden(true)
        if let e = s.error {
            Callout(e, kind: .bad)
            if store.canSendAgain { Button("Try again with the same video") { store.sendAgain() }.buttonStyle(.big(.primary)) }
            Button("Back") { store.sending = nil }.buttonStyle(.big())
        } else {
            Meter(value: s.progress)
            HStack { Text(s.label).font(.geist(16, .medium)).foregroundStyle(Ink.paper); Spacer(); if s.left > 5 { Text(s.left < 90 ? "\(Int(s.left)) s left" : "\(Int(s.left / 60)) min left").font(.mono(13)).foregroundStyle(Ink.paper2) } }
            Text("Keep this screen open until it's sent.").fine()
            Button("Cancel") { askStop = true }.buttonStyle(.big())
        }
    }
}

extension View { func legend() -> some View { font(.geist(14, .semibold)).foregroundStyle(Ink.paper2).accessibilityAddTraits(.isHeader) } }

/// A picked video, copied to a file of ours: iOS takes its own away as soon as it's handed over.
struct Movie: Transferable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { r in
            let to = FileManager.default.temporaryDirectory.appendingPathComponent("picked-\(UUID().uuidString).\(r.file.pathExtension)")
            try FileManager.default.copyItem(at: r.file, to: to); return Movie(url: to)
        }
    }
}

struct Tip: View {
    let icon: String, title: String, text: String
    init(_ i: String, _ t: String, _ d: String) { icon = i; title = t; text = d }
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: icon).font(.system(size: 16)).foregroundStyle(Ink.lime).frame(width: 22).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) { Text(title).font(.geist(15, .semibold)).foregroundStyle(Ink.paper); Text(text).font(.geist(14)).foregroundStyle(Ink.paper2) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// The three laps, drawn: a phone goes round each ring in turn, 3 s each (the site's .laps).
struct Laps: View {
    @Environment(\.accessibilityReduceMotion) private var still
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            TimelineView(.animation(paused: still)) { t in
                Canvas { c, size in
                    let k = Swift.min(size.width / 260, size.height / 162), s = still ? 0.75 : t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 9), lap = Int(s / 3), a = (s / 3 - Double(lap)) * 2 * .pi
                    c.scaleBy(x: k, y: k); c.translateBy(x: 0, y: 12)
                    let ys: [CGFloat] = [42, 6, 106], tilt: [Double] = [0, 35, -35]
                    func arc(_ y: CGFloat, front: Bool) -> Path { Path { p in for i in 0...40 { let b = Double(i) / 40 * .pi, q = CGPoint(x: 130 + 96 * cos(b), y: y + (front ? 12 : -12) * sin(b)); if i == 0 { p.move(to: q) } else { p.addLine(to: q) } } } }
                    for (i, y) in ys.enumerated() { c.stroke(arc(y, front: false), with: .color(i == lap ? Ink.lime.opacity(0.7) : Ink.lineStrong), style: StrokeStyle(lineWidth: 1.5, dash: [3, 4])) }
                    var man = Path(ellipseIn: CGRect(x: 120, y: 34, width: 20, height: 20)); man.addPath(Path(roundedRect: CGRect(x: 114, y: 57, width: 32, height: 47), cornerRadius: 6)); man.addRect(CGRect(x: 118, y: 104, width: 10, height: 36)); man.addRect(CGRect(x: 132, y: 104, width: 10, height: 36))
                    c.fill(man, with: .color(Ink.track)); c.stroke(man, with: .color(Ink.paper3), lineWidth: 1)
                    for (i, y) in ys.enumerated() {
                        c.stroke(arc(y, front: true), with: .color(i == lap ? Ink.lime : Ink.lineStrong), lineWidth: 1.5)
                        c.draw(Text("\(i + 1)").font(.mono(12, .semibold)).foregroundStyle(i == lap ? Ink.lime : Ink.paper3), at: CGPoint(x: 241, y: y))
                    }
                    var ph = c; ph.translateBy(x: 130 + 96 * cos(a), y: ys[lap] + 12 * sin(a)); ph.rotate(by: .degrees(tilt[lap]))
                    ph.fill(Path(roundedRect: CGRect(x: -4, y: -7, width: 8, height: 14), cornerRadius: 2), with: .color(Ink.lime))
                }
            }
            .aspectRatio(260 / 162, contentMode: .fit).frame(maxWidth: 300).frame(maxWidth: .infinity)
            .accessibilityElement().accessibilityLabel("A figure with three rings around it: lap 1 at eye level, lap 2 high with the phone tilted down, lap 3 low with the phone tilted up.")
            Flow(spacing: 14) { ForEach(Array(["Eye level", "Arm up, tilted down", "Low, tilted up"].enumerated()), id: \.offset) { i, t in Text("\(i + 1) ").font(.mono(12, .semibold)).foregroundStyle(Ink.lime) + Text(t).font(.geist(12)).foregroundStyle(Ink.paper2) } }
        }
    }
}

/// A room from above: someone walks round its edge, the phone's view reaching across it (the site's .room-walk).
struct RoomLap: View {
    @Environment(\.accessibilityReduceMotion) private var still
    private static let walk = Path { p in
        p.move(to: CGPoint(x: 130, y: 26)); p.addArc(tangent1End: CGPoint(x: 228, y: 26), tangent2End: CGPoint(x: 228, y: 124), radius: 14); p.addArc(tangent1End: CGPoint(x: 228, y: 124), tangent2End: CGPoint(x: 32, y: 124), radius: 14)
        p.addArc(tangent1End: CGPoint(x: 32, y: 124), tangent2End: CGPoint(x: 32, y: 43), radius: 14); p.addLine(to: CGPoint(x: 32, y: 60)); p.addCurve(to: CGPoint(x: 50, y: 43), control1: CGPoint(x: 32, y: 48), control2: CGPoint(x: 38, y: 43))
        p.addLine(to: CGPoint(x: 88, y: 43)); p.addCurve(to: CGPoint(x: 130, y: 26), control1: CGPoint(x: 106, y: 43), control2: CGPoint(x: 112, y: 26)); p.closeSubpath()
    }
    private static func at(_ f: Double) -> CGPoint { walk.trimmedPath(from: 0, to: min(max(f, 0.0005), 1)).currentPoint ?? .zero }
    var body: some View {
        TimelineView(.animation(paused: still)) { t in
            Canvas { c, size in
                let k = min(size.width / 260, size.height / 150), f = still ? 0.1 : t.date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: 12) / 12, a = Self.at(f - 0.004), b = Self.at(f + 0.004), room = Path(roundedRect: CGRect(x: 10, y: 6, width: 240, height: 138), cornerRadius: 4)
                c.scaleBy(x: k, y: k)
                for r in [CGRect(x: 26, y: 7, width: 66, height: 20), CGRect(x: 102, y: 60, width: 56, height: 30)] { let q = Path(roundedRect: r, cornerRadius: 3); c.fill(q, with: .color(Ink.track)); c.stroke(q, with: .color(Ink.lineStrong), lineWidth: 1) }
                c.stroke(Self.walk, with: .color(Ink.lineStrong), style: StrokeStyle(lineWidth: 1.5, dash: [3, 4])); c.stroke(room, with: .color(Ink.paper3), lineWidth: 1.5)
                var ph = c; ph.clip(to: room); let p = Self.at(f); ph.translateBy(x: p.x, y: p.y); ph.rotate(by: .radians(atan2(b.y - a.y, b.x - a.x)))
                let view = Path { q in q.move(to: CGPoint(x: -4, y: 3)); q.addLine(to: CGPoint(x: -36, y: 87)); q.addLine(to: CGPoint(x: 36, y: 87)); q.addLine(to: CGPoint(x: 4, y: 3)); q.closeSubpath() }
                ph.fill(view, with: .color(Ink.lime.opacity(0.16))); ph.stroke(view, with: .color(Ink.lime), lineWidth: 1.5)
                ph.fill(Path(CGRect(x: -5, y: -3, width: 10, height: 6)), with: .color(Ink.lime)); ph.fill(Path(ellipseIn: CGRect(x: -5, y: -15, width: 10, height: 10)), with: .color(Ink.paper2))
            }
        }
        .aspectRatio(260 / 150, contentMode: .fit).frame(maxWidth: 300).frame(maxWidth: .infinity)
        .accessibilityElement().accessibilityLabel("A room seen from above: someone walks round the edge with their back to the wall, the phone's view reaching across the room.")
    }
}
