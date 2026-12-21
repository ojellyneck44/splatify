import SwiftUI
import SafariServices

public struct OrderFigurineView: View {
    @ObservedObject public var store: SplatifyStore
    public let entry: SplatEntry
    public let mesh: GeneratedMesh
    public let glbData: Data
    @Environment(\.dismiss) private var dismiss

    @State private var sizeMM: Int = 100
    @State private var agreedOwned = false
    @State private var agreedInspected = false
    @State private var loadingQuote = false
    @State private var quoteOrderID: String?
    @State private var quotePriceCents: Int?
    @State private var quoteError: String?
    @State private var shopOpen = true
    @State private var checkoutURL: URL?

    private let sizes: [(mm: Int, title: String, subtitle: String)] = [
        (75, "Small · 7.5 cm", "A little shorter than a credit card"),
        (100, "Medium · 10 cm", "A little shorter than a soda can"),
        (150, "Large · 15 cm", "As tall as a dollar bill is long"),
    ]

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)

    public init(store: SplatifyStore, entry: SplatEntry, mesh: GeneratedMesh, glbData: Data) {
        self.store = store
        self.entry = entry
        self.mesh = mesh
        self.glbData = glbData
    }

    public var body: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 16) {
                        VStack(alignment: .leading, spacing: 10) {
                            Text(entry.name)
                                .font(.title3.weight(.bold))
                                .foregroundStyle(.white)
                            Text("What you see in the 3D preview is the model that gets printed and mailed to you. US shipping is included.")
                                .font(.caption)
                                .foregroundStyle(.white.opacity(0.6))
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        VStack(alignment: .leading, spacing: 10) {
                            Text("Pick a size")
                                .font(.subheadline.weight(.bold))
                                .foregroundStyle(.white)
                            ForEach(sizes, id: \.mm) { item in
                                Button {
                                    sizeMM = item.mm
                                    Task { await fetchQuote() }
                                } label: {
                                    HStack {
                                        VStack(alignment: .leading, spacing: 2) {
                                            Text(item.title)
                                                .font(.subheadline.weight(.semibold))
                                                .foregroundStyle(.white)
                                            Text(item.subtitle)
                                                .font(.caption)
                                                .foregroundStyle(.white.opacity(0.55))
                                        }
                                        Spacer()
                                        Image(systemName: sizeMM == item.mm ? "checkmark.circle.fill" : "circle")
                                            .foregroundStyle(sizeMM == item.mm ? lime : .white.opacity(0.35))
                                    }
                                    .padding(12)
                                    .background(sizeMM == item.mm ? lime.opacity(0.12) : Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 12))
                                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(sizeMM == item.mm ? lime : Color.white.opacity(0.08), lineWidth: 1))
                                }
                            }
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        VStack(alignment: .leading, spacing: 10) {
                            Toggle(isOn: $agreedInspected) {
                                Text("I've looked at the 3D model from all sides")
                                    .font(.caption)
                                    .foregroundStyle(.white)
                            }
                            .tint(lime)
                            Toggle(isOn: $agreedOwned) {
                                Text("It's me, or I have permission from the person shown")
                                    .font(.caption)
                                    .foregroundStyle(.white)
                            }
                            .tint(lime)
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        if let quoteError {
                            Text(quoteError)
                                .font(.caption)
                                .foregroundStyle(.orange)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        } else if !shopOpen {
                            Text("Ordering isn't open yet. Your scan and 3D model are saved so you can order once the shop opens.")
                                .font(.caption)
                                .foregroundStyle(.white.opacity(0.65))
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }

                        Button {
                            Task { await startCheckout() }
                        } label: {
                            HStack {
                                if loadingQuote {
                                    ProgressView().tint(bg)
                                }
                                Text(buttonLabel)
                                    .font(.headline.weight(.bold))
                            }
                            .foregroundStyle(bg)
                            .frame(maxWidth: .infinity)
                            .frame(height: 52)
                            .background(canPay ? lime : lime.opacity(0.35), in: Capsule())
                        }
                        .disabled(!canPay)
                    }
                    .padding(16)
                }
            }
            .navigationTitle("Order 3D Print")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { dismiss() } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.09), in: Circle())
                    }
                }
            }
            .task { await fetchQuote() }
            .sheet(item: $checkoutURL) { url in
                InAppSafariView(url: url)
            }
        }
        .preferredColorScheme(.dark)
    }

    private var canPay: Bool {
        shopOpen && !loadingQuote && quoteOrderID != nil && agreedOwned && agreedInspected
    }

    private var buttonLabel: String {
        if loadingQuote { return "Getting exact price..." }
        if !shopOpen { return "Ordering opens soon" }
        if let cents = quotePriceCents {
            return String(format: "Pay $%.2f", Double(cents) / 100.0)
        }
        return "Continue to checkout"
    }

    private func fetchQuote() async {
        loadingQuote = true
        quoteError = nil
        quoteOrderID = nil
        quotePriceCents = nil
        defer { loadingQuote = false }
        do {
            let cfgURL = SplatifyStore.baseURL.appendingPathComponent("api/orders/config")
            let (cfgData, _) = try await URLSession.shared.data(from: cfgURL)
            if let cfg = try? JSONSerialization.jsonObject(with: cfgData) as? [String: Any],
               let open = cfg["open"] as? Bool, !open {
                shopOpen = false
                return
            }
            shopOpen = true

            let orderURL = URL(string: "\(SplatifyStore.baseURL.absoluteString)/api/orders?job=\(entry.id)&mm=\(sizeMM)&longest=\(sizeMM)")!
            var req = URLRequest(url: orderURL)
            req.httpMethod = "POST"
            req.setValue("model/gltf-binary", forHTTPHeaderField: "Content-Type")
            req.httpBody = glbData
            let (data, resp) = try await URLSession.shared.data(for: req)
            if let http = resp as? HTTPURLResponse, http.statusCode >= 400 {
                let msg = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
                quoteError = msg ?? "Could not price this model right now."
                return
            }
            guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let id = obj["id"] as? String else {
                quoteError = "Invalid quote response."
                return
            }
            var cur = obj
            for _ in 0..<25 {
                if (cur["status"] as? String) != "pricing" { break }
                try? await Task.sleep(nanoseconds: 2_000_000_000)
                let (pollData, _) = try await URLSession.shared.data(from: SplatifyStore.baseURL.appendingPathComponent("api/orders/\(id)"))
                if let next = try? JSONSerialization.jsonObject(with: pollData) as? [String: Any] {
                    cur = next
                }
            }
            if (cur["status"] as? String) == "quoted", let cents = cur["price"] as? Int {
                quoteOrderID = id
                quotePriceCents = cents
            } else {
                quoteError = (cur["reason"] as? String) ?? "Could not price this model."
            }
        } catch {
            quoteError = error.localizedDescription
        }
    }

    private func startCheckout() async {
        guard let id = quoteOrderID else { return }
        loadingQuote = true
        defer { loadingQuote = false }
        var req = URLRequest(url: SplatifyStore.baseURL.appendingPathComponent("api/orders/\(id)/checkout"))
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try? JSONSerialization.data(withJSONObject: ["agreed": true])
        do {
            let (data, _) = try await URLSession.shared.data(for: req)
            if let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
               let urlStr = obj["url"] as? String,
               let url = URL(string: urlStr) {
                checkoutURL = url
            } else {
                quoteError = "Could not open checkout."
            }
        } catch {
            quoteError = error.localizedDescription
        }
    }
}

extension URL: @retroactive Identifiable {
    public var id: String { absoluteString }
}

private struct InAppSafariView: UIViewControllerRepresentable {
    let url: URL
    func makeUIViewController(context: Context) -> SFSafariViewController {
        SFSafariViewController(url: url)
    }
    func updateUIViewController(_ uiViewController: SFSafariViewController, context: Context) {}
}
