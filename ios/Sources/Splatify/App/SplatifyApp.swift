import SwiftUI

@main
public struct SplatifyApp: App {
    public init() {}

    public var body: some Scene {
        WindowGroup {
            DashboardView()
                .preferredColorScheme(.dark)
        }
    }
}
