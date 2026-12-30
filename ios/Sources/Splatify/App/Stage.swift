import SwiftUI

/// The 3D view on a screen, and the model maker behind it (Engine/stage.js). Made for its page and gone with it.
@MainActor
final class Stage: ObservableObject {
    @Published var shown = false
    @Published var failed = false
    @Published var making: Double?
    @Published var full = false
    @Published var touching = false // Touch up is open: its own Close is the way out, and asks about unsaved work
    let engine: SplatEngine
    var picked: (String) -> Void = { _ in }
    private weak var store: Store?
    private var held = false

    init(_ store: Store) {
        self.store = store
        engine = SplatEngine(page: "stage", web: Store.web, local: store.work, server: Store.site) { Store.savedToken() }
        engine.onLog = { print("stage:", $0) }
        engine.onEvent = { [weak self] e in
            switch e {
            case .shown(let ok): self?.shown = ok; self?.failed = !ok
            case .making(let p): self?.making = p
            case .picked(let b): self?.picked(b)
            case .toast(let t): self?.store?.say(t)
            case .restarted: self?.shown = false; self?.failed = true; self?.hold(false)
            default: break
            }
        }
    }
    /// The screen stays on while a model is made.
    func hold(_ on: Bool) { if on != held { held = on; store?.busyMaking += on ? 1 : -1 }; if !on { making = nil } }
    func stop() async { _ = try? await engine.call("stop"); hold(false) }

    struct Made { var check: Check?; var file: URL?; var pieces: [RoomPiece]?; var things: [RoomThing]? }
    /// A model from the site's worker: checked (and kept for its price or an order), written to a file, or both.
    func model(_ j: Job, _ msg: [String: Any], keep: Bool = false, file: String? = nil) async throws -> Made {
        hold(true); defer { hold(false) }
        var a: [String: Any] = ["id": j.id, "name": j.name, "msg": msg, "keep": keep]
        let safe = file?.replacingOccurrences(of: "/", with: "-"); if let safe { a["file"] = safe }
        let o = try await engine.call("model", a) as? [String: Any]
        return Made(check: read(o?["check"]), file: (o?["file"] as? String).map(export), pieces: read(o?["pieces"]), things: read(o?["things"]))
    }
    func export(_ name: String) -> URL { store!.work.appendingPathComponent("exports/\(name)") }
    func read<T: Decodable>(_ v: Any?) -> T? { guard let v, JSONSerialization.isValidJSONObject(v) else { return nil }; return (try? JSONSerialization.data(withJSONObject: v)).flatMap { try? JSONDecoder().decode(T.self, from: $0) } }
}

/// What the maker measured (js/print.js): whether it prints, how big it is, what was done to it.
struct Check: Decodable, Equatable {
    struct Hollow: Decodable, Equatable { var cells: Double?; var pockets: Int?; var holeMm: Double?; var holes: [String]? }
    struct Stand: Decodable, Equatable { var diameter: Double? }
    struct Prep: Decodable, Equatable { var hollow: Hollow?; var grownCells: Double?; var thinCells: Double?; var standMm: Stand? }
    struct Pose: Decodable, Equatable { var ok: Bool? }
    var pieces = 1, openEdges = 0, pinchedEdges = 0, size: [Double] = [], volume = 0.0, triangles = 0
    var estimateUsd: Double?, longestMm: Double? // not for a room's pieces and furniture
    var prep: Prep?, pose: Pose?, facePhoto: Bool?, seat: Bool?, front: Double?
    var closed: Bool { pieces == 1 && openEdges == 0 && pinchedEdges == 0 }
}

struct StageBox<Over: View>: View {
    @ObservedObject var stage: Stage
    let label: String
    var canFull = true
    var fits = false // as tall as leaves the rest of a waiting page on one screen, not 4 by 5
    @ViewBuilder var over: Over
    var body: some View {
        ZStack {
            Ink.card
            if !stage.full { WebHolder(engine: stage.engine) }
            over
        }
        .modifier(Shape(fits: fits)).clipShape(RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Ink.line, lineWidth: 1))
        .overlay(alignment: .topTrailing) { if canFull, stage.shown { corner("arrow.up.left.and.arrow.down.right", "Full screen") { stage.full = true } } }
        .accessibilityElement(children: .contain).accessibilityLabel(label)
        .fullScreenCover(isPresented: $stage.full) {
            ZStack(alignment: .topTrailing) { Ink.bg.ignoresSafeArea(); WebHolder(engine: stage.engine, on: stage.full).ignoresSafeArea(); if !stage.touching { corner("arrow.down.right.and.arrow.up.left", "Leave full screen") { stage.full = false } } }.preferredColorScheme(.dark)
        }
    }
    private func corner(_ icon: String, _ name: String, _ go: @escaping () -> Void) -> some View {
        Button(action: go) { Image(systemName: icon).font(.system(size: 15, weight: .semibold)).foregroundStyle(Ink.paper).frame(width: 44, height: 44).background(Ink.bg.opacity(0.78), in: Circle()).overlay(Circle().stroke(Ink.lineStrong, lineWidth: 1)) }.padding(12).accessibilityLabel(name)
    }
}

private struct Shape: ViewModifier {
    let fits: Bool
    func body(content: Content) -> some View { if fits { content.containerRelativeFrame(.vertical) { h, _ in max(280, min(h - 330, 560)) } } else { content.aspectRatio(4 / 5, contentMode: .fit) } }
}

/// "Making the model… 40%" under the figure filling up on the stage (js/ghost.js draws it).
struct Making: View {
    let text: String, value: Double
    var note: String?
    var body: some View {
        VStack(spacing: 4) {
            Spacer()
            (Text(text + " ").foregroundStyle(Ink.paper2) + Text("\(Int(value * 100))%").fontWeight(.semibold).foregroundStyle(Ink.lime)).font(.geist(15)).monospacedDigit().contentTransition(.numericText(value: value)).animation(.easeOut(duration: 0.3), value: Int(value * 100))
            if let note { Text(note).font(.geist(13)).foregroundStyle(Ink.paper3) }
        }
        .multilineTextAlignment(.center).padding(16).allowsHitTesting(false).accessibilityElement(children: .combine)
    }
}
