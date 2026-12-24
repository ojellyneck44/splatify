import AVFoundation
import PhotosUI
import SwiftUI

/// New splat: a name, how to film, where and how it's made, then a video. While it sends, the same sheet shows how far it is.
struct NewSplatSheet: View {
    @EnvironmentObject var store: Store
    @AppStorage("toured") private var toured = false
    @State private var name = ""
    @State private var tips = false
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
        .sheetLook().interactiveDismissDisabled(store.sending != nil)
        .onAppear { tips = store.shown.count < 3 && !toured }
        .onChange(of: item) { _, i in if let i { take(i) } }
        .fullScreenCover(isPresented: $film) { CaptureView { start($0) } }
        .alert("Stop sending? The frames sent so far are thrown away.", isPresented: $askStop) { Button("Stop", role: .destructive) { store.cancelSend(); store.sheet = nil }; Button("Keep sending", role: .cancel) {} }
    }
    private func close() { if store.sending != nil, store.sending?.error == nil { askStop = true } else { store.sending = nil; store.sheet = nil } }
    private func start(_ url: URL) { let n = name.trimmingCharacters(in: .whitespaces); store.start(video: url, name: n.isEmpty ? store.nextName : String(n.prefix(60))) }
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
        VStack(alignment: .leading, spacing: 14) {
            Button { withAnimation(.easeOut(duration: 0.22)) { tips.toggle() } } label: {
                HStack { Text("How to film it").font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Spacer(); Text("Filming guide").font(.geist(13)).foregroundStyle(Ink.paper3); Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold)).foregroundStyle(Ink.paper2).rotationEffect(.degrees(tips ? 90 : 0)) }.frame(minHeight: 44).contentShape(Rectangle())
            }
            .buttonStyle(.plain).accessibilityValue(tips ? "Open" : "Folded")
            if tips {
                Tip("arrow.trianglehead.2.clockwise", "Three slow laps around it", "First at eye level. Then with your arm up, the phone above your head (higher than the top of theirs), tilted down at it. Then low, near your waist, tilted up. Keep them head to toe in the picture the whole way round. Twice as slow as feels natural: the top of a head and under a chin only come out if a lap filmed them.")
                Laps()
                Tip("viewfinder", "Keep it in the middle", "Fill about half the frame, all of it in view the whole way round: a head cut off at the top stays missing. Don't zoom or switch lenses.")
                Tip("figure.stand", "It stays still, you move", "The subject must not move or turn, even a person: they stand still while you walk around them. Even light helps; shiny and see-through things come out blurry.")
                Tip("square.grid.3x3", "Something behind it", "Not a plain wall: a blank wall gives splatify nothing to line up, and it comes out as haze round the subject. Furniture, shelves or a busy room work best.")
            }
        }
        .padding(.horizontal, 14).padding(.bottom, tips ? 14 : 0).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10))

        Text("Make it on").legend()
        OptionRow(title: "This phone", side: min("phone", store.version), note: store.here == nil ? "Checking whether this phone can make splats…" : store.here == false ? Store.cant : "Nothing leaves your phone but the frames. The catch: less detail than a computer. Keep splatify open with the screen on while it works: it gets warm and uses battery.", on: store.place == "here", enabled: store.here != false) { store.place = "here" }
        OptionRow(title: "Another device", side: min("computer", store.version), note: "You get a link to open on a computer with Chrome or Edge: more detail, and sharper faces on people. This phone can close splatify once it's sent.", on: store.place == "link") { store.place = "link" }
        OptionRow(title: "Render queue", side: "later", note: store.user == nil ? "For accounts: queue up videos here, then make them all on a computer." : "Send it now and make it later on a computer signed in to your account. Queue up several, then start them all there.", on: store.place == "queue", enabled: store.user != nil) { store.place = "queue" }
        if store.user == nil { Button("Sign in to use the render queue") { store.sheet = .account }.font(.geist(14, .medium)).foregroundStyle(Ink.lime).frame(minHeight: 44) }

        let here = store.place == "here"
        HStack(alignment: .firstTextBaseline) { Text("Splat model").legend(); Text(here ? "times on this phone" : "times on a recent computer").font(.geist(13)).foregroundStyle(Ink.paper3) }
        OptionRow(title: "stamp", side: "About \(min(here ? "phone" : "computer", "stamp"))", note: here ? "Quickest, and the safest on older iPhones." : "Quickest.", on: store.version == "stamp") { store.version = "stamp" }
        OptionRow(title: "chisel", side: "About \(min(here ? "phone" : "computer", "chisel"))", note: "Trained at a larger size: finer detail.", on: store.version == "chisel") { store.version = "chisel" }
        SwitchRow(title: "Isolate the object", note: "Keeps only the thing you walked around: no floor, walls or things nearby. Best for one object on a floor or table.", on: Binding { store.isolate } set: { store.isolate = $0 })
        if here { Callout(Text("Made on this phone:").bold().foregroundStyle(Ink.paper) + Text(" less detail than on a computer. For the sharpest face, choose Another device.")) }

        Button { film = true } label: { Label("Film with guidance", systemImage: "video") }.buttonStyle(.big(.primary))
        let getting = fetching
        PhotosPicker(selection: $item, matching: .videos, preferredItemEncoding: .current) { Label(getting ? "Getting the video…" : "Choose a video", systemImage: "photo.on.rectangle") }.buttonStyle(.big()).disabled(fetching)
        Text("Use one video, filmed while walking around. Filming in the Camera app? Set Settings › Camera › Record Video to 1080p at 60 fps: indoors, each frame comes out sharper. Your frames are deleted from the server once the splat is made, except a few photos kept with it for its 3D model.").fine()
    }
    private func min(_ on: String, _ v: String) -> String { store.minutes[v]?[on].map { "\($0) min" } ?? (v == "stamp" ? "10 min" : "16 min") }

    @ViewBuilder private func sending(_ s: Store.Sending) -> some View {
        Text(s.name).font(.geist(20, .semibold)).foregroundStyle(Ink.paper)
        HStack(spacing: 6) { ForEach(Array(s.film.prefix(4).enumerated()), id: \.offset) { _, d in if let i = UIImage(data: d) { Image(uiImage: i).resizable().scaledToFill().frame(width: 70, height: 92).clipShape(RoundedRectangle(cornerRadius: 5)) } } }.frame(minHeight: 92).accessibilityHidden(true)
        if let e = s.error {
            Callout(e, kind: .bad)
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
