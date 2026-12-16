import SwiftUI
import AuthenticationServices

public struct AccountView: View {
    @ObservedObject var store: SplatifyStore
    @Environment(\.dismiss) private var dismiss

    @State private var email = ""
    @State private var code = ""
    @State private var codeSent = false
    @State private var busy = false
    @State private var err: String?
    @State private var confirmDelete = false

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)          // #0b0a09
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)        // #151311
    private let fieldBg = Color(red: 0.055, green: 0.051, blue: 0.047)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)        // #c5f467

    public var body: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                RadialGradient(
                    colors: [lime.opacity(0.08), .clear],
                    center: .top,
                    startRadius: 10,
                    endRadius: 340
                )
                .ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 20) {
                        headerCard

                        if let user = store.user {
                            signedInCard(user)
                        } else {
                            signInCard
                        }

                        if let err {
                            HStack(spacing: 8) {
                                Image(systemName: "exclamationmark.triangle.fill")
                                    .foregroundStyle(.red)
                                Text(err)
                                    .font(.footnote)
                                    .foregroundStyle(.red.opacity(0.95))
                                Spacer()
                            }
                            .padding(14)
                            .background(Color.red.opacity(0.12), in: RoundedRectangle(cornerRadius: 14))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.red.opacity(0.28), lineWidth: 1))
                        }

                        legalFooter
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 16)
                }
            }
            .navigationBarTitleDisplayMode(.inline)
            .toolbarBackground(bg, for: .navigationBar)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.09), in: Circle())
                    }
                }
            }
            .alert("Delete your account?", isPresented: $confirmDelete) {
                Button("Delete Account", role: .destructive) {
                    Task {
                        do {
                            try await store.deleteAccount()
                            dismiss()
                        } catch {
                            err = error.localizedDescription
                        }
                    }
                }
                Button("Cancel", role: .cancel) {}
            } message: {
                Text("This permanently deletes your account, synced splat list, and kept videos from splatify.net.")
            }
        }
        .preferredColorScheme(.dark)
    }

    private var headerCard: some View {
        VStack(spacing: 10) {
            ZStack {
                Circle()
                    .fill(lime.opacity(0.14))
                    .frame(width: 58, height: 58)
                    .overlay(Circle().stroke(lime.opacity(0.35), lineWidth: 1))
                Image(systemName: store.user == nil ? "person.crop.circle.badge.plus" : "checkmark.seal.fill")
                    .font(.system(size: 26, weight: .semibold))
                    .foregroundStyle(lime)
            }
            Text(store.user == nil ? "Sign in to splatify" : "Your splatify account")
                .font(.title2.weight(.bold))
                .foregroundStyle(.white)
            Text(store.user == nil
                 ? "Sync your splats and renders across iPhone and the web."
                 : "Synced with splatify.net across all your devices.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.6))
                .multilineTextAlignment(.center)
        }
        .padding(.top, 8)
        .padding(.bottom, 4)
    }

    private func signedInCard(_ user: UserInfo) -> some View {
        VStack(spacing: 16) {
            VStack(spacing: 12) {
                if let name = user.name, !name.isEmpty {
                    infoRow(label: "Name", value: name)
                }
                if let em = user.email, !em.isEmpty {
                    infoRow(label: "Email", value: em)
                }
            }
            .padding(16)
            .background(card, in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

            Button {
                Task {
                    await store.signOut()
                    dismiss()
                }
            } label: {
                Text("Sign out")
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
                    .frame(maxWidth: .infinity)
                    .frame(height: 48)
                    .background(card, in: Capsule())
                    .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
            }

            Button(role: .destructive) {
                confirmDelete = true
            } label: {
                Label("Delete Account", systemImage: "trash")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.red.opacity(0.9))
                    .frame(maxWidth: .infinity)
                    .frame(height: 46)
                    .background(Color.red.opacity(0.08), in: Capsule())
                    .overlay(Capsule().stroke(Color.red.opacity(0.22), lineWidth: 1))
            }
            .padding(.top, 4)
        }
    }

    private func infoRow(label: String, value: String) -> some View {
        HStack {
            Text(label)
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.55))
            Spacer()
            Text(value)
                .font(.subheadline.weight(.medium))
                .foregroundStyle(.white)
                .lineLimit(1)
        }
    }

    private var signInCard: some View {
        VStack(spacing: 14) {
            // Guideline 4.8: Sign in with Apple alongside third-party OAuth
            SignInWithAppleButton(.continue) { req in
                req.requestedScopes = [.fullName, .email]
            } onCompletion: { result in
                handleApple(result)
            }
            .signInWithAppleButtonStyle(.white)
            .frame(height: 50)
            .clipShape(Capsule())

            if store.providers.google == true {
                oauthButton(title: "Continue with Google", icon: "globe") {
                    await oauth("google")
                }
            }
            if store.providers.github == true {
                oauthButton(title: "Continue with GitHub", icon: "chevron.left.forwardslash.chevron.right") {
                    await oauth("github")
                }
            }

            HStack(spacing: 12) {
                Rectangle().fill(Color.white.opacity(0.1)).frame(height: 1)
                Text("or with email")
                    .font(.caption.weight(.medium))
                    .foregroundStyle(.white.opacity(0.45))
                Rectangle().fill(Color.white.opacity(0.1)).frame(height: 1)
            }
            .padding(.vertical, 6)

            VStack(spacing: 12) {
                TextField("you@example.com", text: $email)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .padding(.horizontal, 16)
                    .frame(height: 48)
                    .background(fieldBg, in: RoundedRectangle(cornerRadius: 14))
                    .overlay(RoundedRectangle(cornerRadius: 14).stroke(Color.white.opacity(0.1), lineWidth: 1))
                    .foregroundStyle(.white)

                if codeSent {
                    TextField("6-digit code", text: $code)
                        .keyboardType(.numberPad)
                        .padding(.horizontal, 16)
                        .frame(height: 48)
                        .background(fieldBg, in: RoundedRectangle(cornerRadius: 14))
                        .overlay(RoundedRectangle(cornerRadius: 14).stroke(lime.opacity(0.45), lineWidth: 1))
                        .foregroundStyle(.white)

                    Button {
                        Task { await verifyCode() }
                    } label: {
                        Group {
                            if busy { ProgressView().tint(bg) }
                            else { Text("Verify & Sign in").font(.subheadline.weight(.bold)) }
                        }
                        .foregroundStyle(bg)
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(lime, in: Capsule())
                    }
                    .disabled(busy || code.count < 6)
                    .opacity(busy || code.count < 6 ? 0.5 : 1)
                } else {
                    Button {
                        Task { await sendCode() }
                    } label: {
                        Group {
                            if busy { ProgressView().tint(bg) }
                            else { Text("Send 6-digit code").font(.subheadline.weight(.bold)) }
                        }
                        .foregroundStyle(bg)
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .background(lime, in: Capsule())
                    }
                    .disabled(busy || !email.contains("@"))
                    .opacity(busy || !email.contains("@") ? 0.5 : 1)
                }
            }
            .padding(16)
            .background(card, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
    }

    private func oauthButton(title: String, icon: String, action: @escaping () async -> Void) -> some View {
        Button {
            Task { await action() }
        } label: {
            HStack(spacing: 10) {
                Image(systemName: icon)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(lime)
                Text(title)
                    .font(.subheadline.weight(.semibold))
                    .foregroundStyle(.white)
            }
            .frame(maxWidth: .infinity)
            .frame(height: 50)
            .background(card, in: Capsule())
            .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
        }
        .disabled(busy)
    }

    private var legalFooter: some View {
        HStack(spacing: 14) {
            Link("Privacy Policy", destination: SplatifyStore.baseURL.appendingPathComponent("privacy"))
            Text("·").foregroundStyle(.white.opacity(0.25))
            Link("Terms of Service", destination: SplatifyStore.baseURL.appendingPathComponent("terms"))
        }
        .font(.caption)
        .foregroundStyle(.white.opacity(0.45))
        .tint(.white.opacity(0.65))
        .padding(.top, 8)
    }

    private func oauth(_ provider: String) async {
        busy = true; err = nil
        defer { busy = false }
        do {
            try await store.signInWithOAuth(provider: provider)
            dismiss()
        } catch {
            if (error as NSError).code != ASWebAuthenticationSessionError.canceledLogin.rawValue {
                err = error.localizedDescription
            }
        }
    }

    private func sendCode() async {
        busy = true; err = nil
        defer { busy = false }
        do {
            try await store.startEmailCode(email: email.trimmingCharacters(in: .whitespaces))
            codeSent = true
        } catch {
            err = error.localizedDescription
        }
    }

    private func verifyCode() async {
        busy = true; err = nil
        defer { busy = false }
        do {
            try await store.verifyEmailCode(email: email.trimmingCharacters(in: .whitespaces), code: code.trimmingCharacters(in: .whitespaces))
            dismiss()
        } catch {
            err = error.localizedDescription
        }
    }

    private func handleApple(_ result: Result<ASAuthorization, Error>) {
        switch result {
        case .success(let auth):
            guard let cred = auth.credential as? ASAuthorizationAppleIDCredential,
                  let tokenData = cred.identityToken,
                  let token = String(data: tokenData, encoding: .utf8) else {
                err = "Could not read Apple ID credential."
                return
            }
            let name = [cred.fullName?.givenName, cred.fullName?.familyName].compactMap { $0 }.joined(separator: " ")
            busy = true; err = nil
            Task {
                defer { busy = false }
                do {
                    try await store.signInWithApple(identityToken: token, fullName: name, email: cred.email)
                    dismiss()
                } catch {
                    err = error.localizedDescription
                }
            }
        case .failure(let error):
            if (error as NSError).code != ASAuthorizationError.canceled.rawValue {
                err = error.localizedDescription
            }
        }
    }
}
