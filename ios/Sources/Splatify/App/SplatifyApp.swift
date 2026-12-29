import SwiftUI

@main
public struct SplatifyApp: App {
    @StateObject private var store = Store()
    public init() {
        Font.registerGeist()
        for (s, c) in [(UIControl.State.normal, UIColor(Ink.paper2)), (.selected, UIColor(Ink.paper))] { UISegmentedControl.appearance().setTitleTextAttributes([.font: UIFont(name: "Geist", size: 14) ?? .systemFont(ofSize: 14), .foregroundColor: c], for: s) }
    }
    public var body: some Scene {
        WindowGroup {
            RootView().environmentObject(store).preferredColorScheme(.dark).tint(Ink.lime)
                .onOpenURL { store.open($0) }
                .onContinueUserActivity(NSUserActivityTypeBrowsingWeb) { if let u = $0.webpageURL { store.open(u) } }
        }
    }
}

struct RootView: View {
    @EnvironmentObject var store: Store
    @Environment(\.scenePhase) private var phase
    @AppStorage("toured") private var toured = false
    @Namespace private var growth
    /// A splat's page says its name
    private func title(_ p: Page) -> String {
        let of: String? = switch p { case .splat(let id), .model(let id), .pose(let id): id; default: nil }
        if let of, let n = store.splats.first(where: { $0.id == of })?.name ?? store.jobs[of]?.name, !n.isEmpty { if case .splat = p { return n }; return "\(n) · \(p.title)" } // the scan's name: "3D model" told nobody which
        return p.title
    }
    var body: some View {
        ZStack {
            Ink.bg.ignoresSafeArea()
            // The engine has to be on screen to run at full speed: it works behind the pages, and moves to a splat's page to be watched
            WebHolder(engine: store.engine, on: !store.liveShown).frame(width: 390, height: 520).allowsHitTesting(false).accessibilityHidden(true)
            NavigationStack(path: $store.path) {
                HomeView().bar(store).navigationDestination(for: Page.self) { page in
                    Group {
                        switch page {
                        case .splat(let id): SplatPage(id: id).id(id)
                        case .model(let id): Ready(id: id, wait: "A 3D model can be made once the splat is ready.") { ModelPage(job: $0) }
                        case .pose(let id): Ready(id: id, wait: "It can be posed once the splat is ready.") { PosePage(job: $0) }
                        case .figurine(let id): Ready(id: id, wait: "A figurine can be made once the splat is ready.") { FigurinePage(job: $0) }
                        case .figurines: FiguresPage()
                        case .order(let id): OrderPage(id: id)
                        case .orders: OwnerOrders()
                        }
                    }
                    .opened(by: page, in: growth).bar(store, title(page))
                }
            }
            if let t = store.toast {
                Text(t).font(.geist(14, .medium)).foregroundStyle(Ink.paper).multilineTextAlignment(.center).padding(.horizontal, 18).padding(.vertical, 12)
                    .background(.ultraThinMaterial, in: RoundedRectangle(cornerRadius: 22)).padding(.horizontal, 24).padding(.top, 60)
                    .frame(maxHeight: .infinity, alignment: .top).transition(.move(edge: .top).combined(with: .opacity)).allowsHitTesting(false).accessibilityHidden(true)
            }
        }
        .animation(.easeOut(duration: 0.2), value: store.toast)
        .overlay { if let u = store.update { UpdateScreen(url: u) } }
        .sheet(item: $store.sheet) { s in
            Group {
                switch s {
                case .new: NewSplatSheet()
                case .guide: TourSheet()
                case .film: FilmingGuide()
                case .account: AccountSheet()
                }
            }
            .opened(by: s, in: growth)
        }
        .environment(\.growth, growth)
        .onChange(of: phase) { _, p in if p == .active { Task { await store.refresh() } } }
        .onAppear { if let i = ProcessInfo.processInfo.arguments.firstIndex(of: "-open"), let u = URL(string: ProcessInfo.processInfo.arguments[i + 1]) { store.open(u) } }
    }
}

/// This version is too old for the server: nothing else works, so nothing else shows.
private struct UpdateScreen: View {
    let url: URL
    @Environment(\.openURL) private var open
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Update splatify").title()
            Text("This version is too old to work with splatify any more. Your splats are safe: they’ll be here after the update.").muted()
            Button("Get the update") { open(url) }.buttonStyle(.big(.primary))
        }
        .padding(24).frame(maxWidth: .infinity, maxHeight: .infinity).background(Ink.bg.ignoresSafeArea()).accessibilityAddTraits(.isModal)
    }
}

/// A page that needs a finished splat: loads it first.
struct Ready<C: View>: View {
    let id: String, wait: String
    @ViewBuilder var page: (Job) -> C
    @EnvironmentObject var store: Store
    @State private var job: Job?
    @State private var why: String?
    var body: some View {
        if let job { page(job) } else {
            Text(why ?? "Loading…").muted().padding(20).frame(maxHeight: .infinity, alignment: .top).task {
                do { guard let j = try await store.job(id) else { why = "That splat is gone."; return }; if j.status == "ready", j.ext == "ply" { job = j } else { why = wait } } catch { why = error.localizedDescription }
            }
        }
    }
}

extension View {
    /// The header. At home: the app's mark and name, and the account. Inside: the way back, where you are, and the account.
    func bar(_ store: Store, _ title: String? = nil) -> some View {
        background(Ink.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline).toolbarBackground(Ink.bg, for: .navigationBar)
            .navigationTitle(title ?? "").toolbarRole(title == nil ? .automatic : .editor) // editor: the arrow alone, without the word Back
            .toolbar {
                if #available(iOS 26.0, *) {
                    if title == nil { ToolbarItem(placement: .topBarLeading) { Brand() }.sharedBackgroundVisibility(.hidden) } else { ToolbarItem(placement: .principal) { Where(title: title!) } }
                    ToolbarItemGroup(placement: .topBarTrailing) { Trailing(home: title == nil) }.sharedBackgroundVisibility(.hidden)
                } else {
                    if title == nil { ToolbarItem(placement: .topBarLeading) { Brand() } } else { ToolbarItem(placement: .principal) { Where(title: title!) } }
                    ToolbarItemGroup(placement: .topBarTrailing) { Trailing(home: title == nil) }
                }
            }
    }
}

private struct Where: View {
    let title: String
    var body: some View { Text(title).font(.geist(17, .semibold)).foregroundStyle(Ink.paper).lineLimit(1).accessibilityAddTraits(.isHeader) }
}
extension Page {
    var title: String { switch self { case .splat: "Splat"; case .model: "3D model"; case .pose: "Pose"; case .figurine: "Figurine"; case .figurines: "Figurines"; case .order: "Order"; case .orders: "Orders" } }
}

private struct Brand: View {
    private static let mark = Bundle.app.url(forResource: "mark", withExtension: "png").flatMap { UIImage(contentsOfFile: $0.path) } ?? UIImage()
    @EnvironmentObject var store: Store
    var body: some View {
        Button { store.path = [] } label: {
            HStack(spacing: 8) {
                Image(uiImage: Self.mark).resizable().frame(width: 28, height: 28).clipShape(RoundedRectangle(cornerRadius: 7))
                Text("splatify").font(.geist(17, .semibold)).foregroundStyle(Ink.paper).fixedSize()
            }
        }
        .accessibilityLabel("splatify home")
    }
}

private struct Trailing: View {
    let home: Bool
    @EnvironmentObject var store: Store
    var body: some View {
        HStack(spacing: 10) {
            if let r = store.running {
                Button { store.path = [.splat(r.id)] } label: { HStack(spacing: 6) { Circle().fill(Ink.lamp).frame(width: 8, height: 8); Text("Making one").font(.geist(13, .medium)).foregroundStyle(Ink.paper).fixedSize() } }
                    .accessibilityLabel("Making one on this phone. Show it.")
            }
            Button { store.sheet = .account } label: {
                HStack(spacing: 6) {
                    Image(systemName: store.user == nil ? "person.crop.circle" : "person.crop.circle.badge.checkmark").font(.system(size: 20)).symbolRenderingMode(store.user == nil ? .monochrome : .palette).foregroundStyle(store.user == nil ? Ink.paper : Ink.lime, Ink.paper).contentTransition(.symbolEffect(.replace))
                    if home, store.user == nil { Text("Sign in").font(.geist(14, .medium)).foregroundStyle(Ink.paper).fixedSize() }
                }
                .frame(minWidth: 44, minHeight: 44).contentShape(Rectangle()).opens(Store.Sheet.account)
            }
            .accessibilityLabel(store.user == nil ? "Sign in to save your splats" : "Your account, signed in")
        }
    }
}

/// Where a web view shows: one view moves between places, so its work carries on.
struct WebHolder: UIViewRepresentable {
    let engine: SplatEngine
    var on = true
    func makeUIView(context: Context) -> UIView { let v = UIView(); v.clipsToBounds = true; v.addGestureRecognizer(Gate()); return v }
    func updateUIView(_ v: UIView, context: Context) {
        guard on, engine.webView.superview !== v else { return }
        engine.webView.frame = v.bounds; engine.webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]; v.addSubview(engine.webView)
    }
}

/// A finger on a 3D view moves that view and nothing else: while it's down, the page behind can't scroll, swipe back, or be pulled or pinched away.
/// Every gesture above it is held, whatever its kind: the pinch that closes a page opened with a zoom is one of iOS's own, not a UIPinchGestureRecognizer.
/// (A swipe in from the screen's very edge still goes back.) It only watches: it never takes a touch from the web view.
private final class Gate: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private var held: [UIGestureRecognizer] = []
    init() { super.init(target: nil, action: nil); cancelsTouchesInView = false; delaysTouchesEnded = false; delegate = self }
    override func touchesBegan(_ t: Set<UITouch>, with e: UIEvent) {
        guard held.isEmpty else { return }
        var v = view?.superview
        while let at = v, !(at is UIWindow) { for g in at.gestureRecognizers ?? [] where !(g is UIScreenEdgePanGestureRecognizer) && g.isEnabled { g.isEnabled = false; held.append(g) }; v = at.superview }
    }
    override func touchesEnded(_ t: Set<UITouch>, with e: UIEvent) { if e.touches(for: self)?.allSatisfy({ $0.phase == .ended || $0.phase == .cancelled }) ?? true { state = .failed } }
    override func touchesCancelled(_ t: Set<UITouch>, with e: UIEvent) { touchesEnded(t, with: e) }
    override func reset() { for g in held { g.isEnabled = true }; held = [] }
    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith o: UIGestureRecognizer) -> Bool { true }
}
