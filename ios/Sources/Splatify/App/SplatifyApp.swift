import SwiftUI

@main
public struct SplatifyApp: App {
    public init() {}

    public var body: some Scene {
        WindowGroup {
            rootView
                .preferredColorScheme(.dark)
                .tint(Color(red: 0.773, green: 0.957, blue: 0.404))
        }
    }

    @ViewBuilder
    private var rootView: some View {
        #if targetEnvironment(simulator)
        if let idx = ProcessInfo.processInfo.arguments.firstIndex(of: "-testModel"),
           idx + 1 < ProcessInfo.processInfo.arguments.count {
            SimulatorModelHarness(splatID: ProcessInfo.processInfo.arguments[idx + 1])
        } else {
            DashboardView()
        }
        #else
        DashboardView()
        #endif
    }
}

#if targetEnvironment(simulator)
private struct SimulatorModelHarness: View {
    let splatID: String
    @State private var cloud: GaussianCloud?
    @State private var viewJSON: ViewJSON?
    @State private var error: String?

    var body: some View {
        Group {
            if let cloud, let viewJSON {
                let entry = SplatEntry(id: splatID, name: splatID, createdAt: 0, status: "done")
                ModelExportView(entry: entry, cloud: cloud, viewJSON: viewJSON)
            } else if let error {
                Text(error).foregroundStyle(.red).padding()
            } else {
                ProgressView("Loading \(splatID)…")
            }
        }
        .task {
            do {
                let vUrl = URL(string: "https://splatify.net/api/jobs/\(splatID)/view.json")!
                let pUrl = URL(string: "https://splatify.net/api/jobs/\(splatID)/splat.ply")!
                async let vData = URLSession.shared.data(from: vUrl)
                async let pData = URLSession.shared.data(from: pUrl)
                let (vd, _) = try await vData
                let (pd, _) = try await pData
                self.viewJSON = try JSONDecoder().decode(ViewJSON.self, from: vd)
                self.cloud = try PlyIO.read(data: pd)
            } catch {
                self.error = error.localizedDescription
            }
        }
    }
}
#endif
