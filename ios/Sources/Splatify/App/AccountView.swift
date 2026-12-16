import SwiftUI
import AuthenticationServices

public struct AccountView: View {
    @ObservedObject var store: SplatifyStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    @State private var email = ""
    @State private var code = ""
    @State private var codeSent = false
    @State private var busy = false
    @State private var err: String?
    @State private var confirmDelete = false

    public var body: some View {
        NavigationStack {
            List {
                if let user = store.user {
                    Section("Signed in") {
                        if let name = user.name, !name.isEmpty {
                            LabeledContent("Name", value: name)
                        }
                        if let em = user.email, !em.isEmpty {
                            LabeledContent("Email", value: em)
                        }
                        Button("Sign out") {
                            Task { await store.signOut() }
                        }
                    }

                    Section("Account & Privacy") {
                        Button(role: .destructive) {
                            confirmDelete = true
                        } label: {
                            Label("Delete Account", systemImage: "trash")
                        }
                    }
                } else {
                    Section {
                        // Guideline 4.8: Sign in with Apple alongside third-party OAuth
                        SignInWithAppleButton(.signIn) { req in
                            req.requestedScopes = [.fullName, .email]
                        } onCompletion: { result in
                            handleApple(result)
                        }
                        .signInWithAppleButtonStyle(.white)
                        .frame(height: 46)
                        .listRowInsets(EdgeInsets(top: 6, leading: 16, bottom: 6, trailing: 16))
                    } header: {
                        Text("Sync splats across devices")
                    }

                    Section("Email sign in") {
                        TextField("Email address", text: $email)
                            .keyboardType(.emailAddress)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        if codeSent {
                            TextField("6-digit code", text: $code)
                                .keyboardType(.numberPad)
                            Button("Verify & Sign in") {
                                Task { await verifyCode() }
                            }
                            .disabled(busy || code.count < 6)
                        } else {
                            Button("Send 6-digit code") {
                                Task { await sendCode() }
                            }
                            .disabled(busy || !email.contains("@"))
                        }
                    }

                    if store.providers.google == true || store.providers.github == true {
                        Section("Other sign-in options") {
                            if store.providers.google == true {
                                Button("Continue with Google") {
                                    openURL(SplatifyStore.baseURL.appendingPathComponent("api/auth/google"))
                                }
                            }
                            if store.providers.github == true {
                                Button("Continue with GitHub") {
                                    openURL(SplatifyStore.baseURL.appendingPathComponent("api/auth/github"))
                                }
                            }
                        }
                    }
                }

                if let err {
                    Section {
                        Text(err).foregroundStyle(.red).font(.footnote)
                    }
                }

                Section("Legal") {
                    Link("Privacy Policy", destination: SplatifyStore.baseURL.appendingPathComponent("privacy"))
                    Link("Terms of Service", destination: SplatifyStore.baseURL.appendingPathComponent("terms"))
                }
            }
            .navigationTitle("Account")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { dismiss() }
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
            Task {
                do {
                    try await store.signInWithApple(identityToken: token, fullName: name, email: cred.email)
                    dismiss()
                } catch {
                    err = error.localizedDescription
                }
            }
        case .failure(let error):
            err = error.localizedDescription
        }
    }
}
