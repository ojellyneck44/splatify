import AuthenticationServices
import SwiftUI

struct AccountSheet: View {
    @EnvironmentObject var store: Store
    @State private var email = ""
    @State private var code = ""
    @State private var sent = false
    @State private var busy = false
    @State private var problem = ""
    @State private var askDelete = false
    @State private var kept = ""

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                SheetHead(title: store.user == nil ? "Save your splats" : "Your account") { store.sheet = nil }
                if let u = store.user { signedIn(u) } else { signedOut }
            }
            .padding(20)
        }
        .sheetLook()
        .alert("Delete your account?", isPresented: $askDelete) { Button("Delete account", role: .destructive) { Task { await store.deleteAccount() } }; Button("Keep it", role: .cancel) {} } message: { Text("Your account, its list and its kept videos are deleted for good. Splats you made stay on this phone's list; delete those one by one, or first.") }
    }

    @ViewBuilder private var signedOut: some View {
        ForEach(["Your splats on every phone and computer", "Never lose them when you switch phones", "Free, and no password to remember"], id: \.self) { t in Label { Text(t).font(.geist(16)).foregroundStyle(Ink.paper) } icon: { Image(systemName: "checkmark").foregroundStyle(Ink.lime) } }
        SignInWithAppleButton(.continue) { $0.requestedScopes = [.fullName, .email] } onCompletion: { r in
            if case .success(let a) = r, let c = a.credential as? ASAuthorizationAppleIDCredential { run { try await store.apple(c) } }
        }
        .signInWithAppleButtonStyle(.white).frame(height: 54).clipShape(Capsule())
        if store.providers["google"] == true { Button("Continue with Google") { run { try await store.web("google") } }.buttonStyle(.big()) }
        if store.providers["github"] == true { Button("Continue with GitHub") { run { try await store.web("github") } }.buttonStyle(.big()) }
        if store.providers["email"] == true {
            Text("or").font(.geist(14)).foregroundStyle(Ink.paper2).frame(maxWidth: .infinity)
            if sent {
                Text("We sent a code to \(email). It works for a few minutes.").muted()
                Text("6-digit code").legend()
                TextField("000000", text: $code).keyboardType(.numberPad).textContentType(.oneTimeCode).field()
                Button("Sign in") { run { try await store.verify(email, code.filter(\.isNumber)) } }.buttonStyle(.big(.primary)).disabled(code.filter(\.isNumber).count < 6)
                Button("Use another email") { sent = false; code = ""; problem = "" }.buttonStyle(.big(.ghost))
            } else {
                Text("Email").legend()
                TextField("you@example.com", text: $email).keyboardType(.emailAddress).textContentType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().field()
                Button("Email me a code") { run { try await store.emailCode(email.trimmingCharacters(in: .whitespaces)); sent = true } }.buttonStyle(.big(.primary)).disabled(!email.contains("@"))
            }
        }
        if !problem.isEmpty { Text(problem).font(.geist(14)).foregroundStyle(Ink.signal).accessibilityAddTraits(.updatesFrequently) }
        Text("Optional. splatify works fully without an account.").fine()
    }

    @ViewBuilder private func signedIn(_ u: User) -> some View {
        Text("Signed in as \(Text(u.email ?? u.name ?? "you").bold().foregroundStyle(Ink.paper)). Your splats are saved to your account and show up wherever you sign in.").muted()
        SwitchRow(title: "Keep my videos for remakes", note: "Each video you send is saved to your account after its frames, so its splat can be made again later with a newer version. \(kept)", on: Binding { store.keepVideos } set: { store.keepVideos = $0 })
            .task {
                struct V: Codable { var status: String? }; struct R: Codable { var videos: [V]; var total: Double; var cap: Double }
                if let r: R = try? await store.get("videos") { kept = "\(r.videos.filter { $0.status == "kept" }.count) kept, \(String(format: "%.1f", r.total / 1e9)) of \(Int(r.cap / 1e9)) GB; the oldest go first when it's full. Each goes when its splats are deleted." }
            }
        Button("Sign out") { Task { await store.signOut() } }.buttonStyle(.big())
        Button("Delete account") { askDelete = true }.buttonStyle(.big(.ghost))
    }

    private func run(_ f: @escaping @MainActor () async throws -> Void) {
        guard !busy else { return }; busy = true; problem = ""
        Task { defer { busy = false }; do { try await f() } catch let e as ASWebAuthenticationSessionError where e.code == .canceledLogin {} catch { problem = error.localizedDescription } }
    }
}

extension View { func field() -> some View { font(.geist(17)).foregroundStyle(Ink.paper).padding(.horizontal, 14).frame(minHeight: 50).background(Ink.raised, in: RoundedRectangle(cornerRadius: 9)) } }
