import SwiftUI

@main
public struct SplatifyApp: App {
    @StateObject private var store = Store()
    public init() { Font.registerGeist() }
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
                    .bar(store)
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
            switch s {
            case .new: NewSplatSheet()
            case .guide: TourSheet()
            case .film: FilmingGuide()
            case .account: AccountSheet()
            }
        }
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
    /// The site's header: the app's own mark and name, what this phone is making, and the account.
    func bar(_ store: Store) -> some View {
        background(Ink.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline).toolbarBackground(Ink.bg, for: .navigationBar)
            .toolbar {
                if #available(iOS 26.0, *) {
                    ToolbarItem(placement: .topBarLeading) { Brand() }.sharedBackgroundVisibility(.hidden)
                    ToolbarItemGroup(placement: .topBarTrailing) { Trailing() }.sharedBackgroundVisibility(.hidden)
                } else {
                    ToolbarItem(placement: .topBarLeading) { Brand() }
                    ToolbarItemGroup(placement: .topBarTrailing) { Trailing() }
                }
            }
    }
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
    @EnvironmentObject var store: Store
    var body: some View {
        HStack(spacing: 10) {
            if let r = store.running {
                Button { store.path = [.splat(r.id)] } label: { HStack(spacing: 6) { Circle().fill(Ink.lamp).frame(width: 8, height: 8); Text("Making one").font(.geist(13, .medium)).foregroundStyle(Ink.paper).fixedSize() } }
                    .accessibilityLabel("Making one on this phone. Show it.")
            }
            Button { store.sheet = .account } label: {
                HStack(spacing: 6) { Image(systemName: store.user == nil ? "person.crop.circle" : "person.crop.circle.badge.checkmark").font(.system(size: 17)); Text(store.user == nil ? "Sign in" : "Account").font(.geist(14, .medium)).fixedSize() }.foregroundStyle(Ink.paper)
            }
        }
    }
}

/// Where a web view shows: one view moves between places, so its work carries on.
struct WebHolder: UIViewRepresentable {
    let engine: SplatEngine
    var on = true
    func makeUIView(context: Context) -> UIView { let v = UIView(); v.clipsToBounds = true; return v }
    func updateUIView(_ v: UIView, context: Context) {
        guard on, engine.webView.superview !== v else { return }
        engine.webView.frame = v.bounds; engine.webView.autoresizingMask = [.flexibleWidth, .flexibleHeight]; v.addSubview(engine.webView)
    }
}
