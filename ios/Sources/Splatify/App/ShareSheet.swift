import SafariServices
import SwiftUI

/// Hands a file or a link to iOS's own share sheet: Save to Files, AirDrop, other apps.
@MainActor
func share(_ items: [Any]) {
    guard let w = UIApplication.shared.connectedScenes.compactMap({ ($0 as? UIWindowScene)?.keyWindow }).first, var top = w.rootViewController else { return }
    while let p = top.presentedViewController { top = p }
    let vc = UIActivityViewController(activityItems: items, applicationActivities: nil)
    vc.popoverPresentationController?.sourceView = top.view
    vc.popoverPresentationController?.sourceRect = CGRect(x: top.view.bounds.midX, y: top.view.bounds.maxY - 80, width: 1, height: 1)
    top.present(vc, animated: true)
}

struct SafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController { let v = SFSafariViewController(url: url); v.preferredBarTintColor = UIColor(Ink.bg); v.preferredControlTintColor = UIColor(Ink.lime); return v }
    func updateUIViewController(_ v: SFSafariViewController, context: Context) {}
}
