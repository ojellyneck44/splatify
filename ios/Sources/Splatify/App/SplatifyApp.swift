import SwiftUI

@main
public struct SplatifyApp: App {
    public init() {}

    public var body: some Scene {
        WindowGroup {
            DashboardView()
                .preferredColorScheme(.dark)
                .tint(Color(red: 0.773, green: 0.957, blue: 0.404))
        }
    }
}
