import SwiftUI
import UIKit

@MainActor
public func presentActivityShareSheet(items: [Any]) {
    guard let scene = UIApplication.shared.connectedScenes.first(where: { $0.activationState == .foregroundActive }) as? UIWindowScene,
          let root = scene.windows.first(where: { $0.isKeyWindow })?.rootViewController else { return }
    var top = root
    while let presented = top.presentedViewController {
        top = presented
    }
    let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
    if let pop = vc.popoverPresentationController {
        pop.sourceView = top.view
        pop.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 80, width: 1, height: 1)
        pop.permittedArrowDirections = .down
    }
    top.present(vc, animated: true)
}

public struct ActivityShareButton<Label: View>: View {
    public let items: [Any]
    @ViewBuilder public let label: () -> Label

    public init(items: [Any], @ViewBuilder label: @escaping () -> Label) {
        self.items = items
        self.label = label
    }

    public var body: some View {
        Button {
            presentActivityShareSheet(items: items)
        } label: {
            label()
        }
    }
}
