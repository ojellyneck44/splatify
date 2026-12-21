import SwiftUI

public struct SplatDetailView: View {
    @ObservedObject var store: SplatifyStore
    public let entry: SplatEntry
    @Environment(\.dismiss) private var dismiss

    @State private var cloud: GaussianCloud?
    @State private var viewJSON: ViewJSON?
    @State private var loadError: String?
    @State private var isAutoOrbit = true
    @State private var clearView: Float = 0.35
    @State private var orbitSpeed: Float = 0.25
    @State private var resetTrigger = 0
    @State private var isFullscreen = false
    @State private var confirmDelete = false
    @State private var reportSent = false
    @State private var showModelExport = false
    @State private var showRename = false
    @State private var renameText = ""
    @State private var showAccount = false

    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)

    public var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                HStack {
                    Button {
                        dismiss()
                    } label: {
                        Image(systemName: "chevron.left")
                            .font(.system(size: 14, weight: .bold))
                            .foregroundStyle(.white)
                            .frame(width: 34, height: 34)
                            .background(Color.white.opacity(0.06), in: Circle())
                    }
                    ZStack {
                        RoundedRectangle(cornerRadius: 8)
                            .fill(Color.white.opacity(0.06))
                            .frame(width: 28, height: 28)
                            .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.1), lineWidth: 1))
                        Image(systemName: "cube.transparent")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(lime)
                    }
                    Spacer()
                    Button {
                        showAccount = true
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "person")
                                .font(.system(size: 13, weight: .semibold))
                            Text(store.user != nil ? "Signed in" : "Sign in")
                                .font(.subheadline.weight(.semibold))
                        }
                        .foregroundStyle(store.user != nil ? lime : .white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Capsule().fill(store.user != nil ? lime.opacity(0.12) : Color.white.opacity(0.07)))
                        .overlay(Capsule().stroke(store.user != nil ? lime.opacity(0.55) : Color.white.opacity(0.14), lineWidth: 1))
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(card, in: Capsule())
                .overlay(Capsule().stroke(Color.white.opacity(0.08), lineWidth: 1))

                HStack(spacing: 12) {
                    AsyncImage(url: SplatifyStore.baseURL.appendingPathComponent("api/jobs/\(entry.id)/thumb.jpg")) { phase in
                        switch phase {
                        case .success(let img): img.resizable().scaledToFill()
                        default:
                            ZStack {
                                Color.white.opacity(0.05)
                                Image(systemName: "cube.transparent").foregroundStyle(.white.opacity(0.3))
                            }
                        }
                    }
                    .frame(width: 50, height: 50)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Color.white.opacity(0.08), lineWidth: 1))

                    VStack(alignment: .leading, spacing: 4) {
                        HStack(spacing: 8) {
                            Text(store.splats.first(where: { $0.id == entry.id })?.name ?? entry.name)
                                .font(.title3.bold())
                                .foregroundStyle(.white)
                                .lineLimit(1)
                            Button {
                                renameText = store.splats.first(where: { $0.id == entry.id })?.name ?? entry.name
                                showRename = true
                            } label: {
                                Image(systemName: "pencil")
                                    .font(.caption2.bold())
                                    .foregroundStyle(.white.opacity(0.6))
                                    .padding(5)
                                    .background(Color.white.opacity(0.08), in: Circle())
                            }
                        }
                        Text("\(Date(timeIntervalSince1970: entry.createdAt / 1000).formatted(date: .abbreviated, time: .shortened))\(cloud != nil ? " · \(cloud!.count.formatted()) splats" : "")")
                            .font(.caption.monospaced())
                            .foregroundStyle(.white.opacity(0.55))
                    }
                    Spacer()
                }
                .padding(14)
                .background(card, in: RoundedRectangle(cornerRadius: 18))
                .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                stageBox
                    .frame(height: 460)
                    .clipShape(RoundedRectangle(cornerRadius: 22))
                    .overlay(RoundedRectangle(cornerRadius: 22).stroke(Color.white.opacity(0.12), lineWidth: 1))

                if cloud != nil, viewJSON != nil {
                    Button {
                        showModelExport = true
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "cube.fill")
                                .font(.title3)
                                .foregroundStyle(lime)
                                .frame(width: 36, height: 36)
                                .background(lime.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                            VStack(alignment: .leading, spacing: 2) {
                                Text("3D model and printing")
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(.white)
                                Text("Print it in colour, or files for 3D apps and AR")
                                    .font(.caption)
                                    .foregroundStyle(.white.opacity(0.55))
                            }
                            Spacer()
                            Image(systemName: "chevron.right")
                                .font(.caption.weight(.bold))
                                .foregroundStyle(.white.opacity(0.45))
                        }
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))
                    }
                    .buttonStyle(.plain)

                    if viewJSON?.room != true, entry.isLocal != true,
                       let figURL = URL(string: "https://splatify.net/#/s/\(entry.id)/figurine") {
                        Link(destination: figURL) {
                            HStack(spacing: 12) {
                                Image(systemName: "figure.stand")
                                    .font(.title3)
                                    .foregroundStyle(lime)
                                    .frame(width: 36, height: 36)
                                    .background(lime.opacity(0.12), in: RoundedRectangle(cornerRadius: 10))
                                VStack(alignment: .leading, spacing: 2) {
                                    Text("Get it as a figurine")
                                        .font(.subheadline.weight(.bold))
                                        .foregroundStyle(.white)
                                    Text("See it first, then have it printed and mailed to you")
                                        .font(.caption)
                                        .foregroundStyle(.white.opacity(0.55))
                                        .multilineTextAlignment(.leading)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                Spacer()
                                Image(systemName: "chevron.right")
                                    .font(.caption.weight(.bold))
                                    .foregroundStyle(.white.opacity(0.45))
                            }
                            .padding(14)
                            .background(card, in: RoundedRectangle(cornerRadius: 18))
                            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))
                        }
                    }
                }

                HStack(spacing: 10) {
                    if let url = URL(string: "https://splatify.net/s/\(entry.id)"), entry.isLocal != true {
                        ActivityShareButton(items: [url]) {
                            Label("Share link", systemImage: "square.and.arrow.up")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 13)
                                .background(Color(red: 0.082, green: 0.075, blue: 0.067), in: Capsule())
                                .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                        }
                    }
                    if let plyURL = store.localPlyURL(id: entry.id) {
                        ActivityShareButton(items: [plyURL]) {
                            Label("Download .ply", systemImage: "arrow.down.doc")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 13)
                                .background(Color(red: 0.082, green: 0.075, blue: 0.067), in: Capsule())
                                .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                        }
                    }
                }

                HStack(spacing: 10) {
                    if entry.isLocal != true {
                        Menu {
                            Button("Report inappropriate content", role: .destructive) {
                                reportSent = true
                            }
                            Button("Hide from my list", role: .destructive) {
                                store.hideSharedSplat(id: entry.id)
                                dismiss()
                            }
                        } label: {
                            Label("Report / Hide", systemImage: "flag")
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 12)
                                .background(Color.white.opacity(0.08), in: Capsule())
                        }
                    }

                    Button(role: .destructive) {
                        confirmDelete = true
                    } label: {
                        Label("Delete", systemImage: "trash")
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 12)
                            .background(Color.red.opacity(0.16), in: Capsule())
                    }
                }
                .foregroundStyle(.white)
            }
            .padding(16)
        }
        .background(Color(red: 0.043, green: 0.039, blue: 0.035).ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        .task {
            await load()
            if ProcessInfo.processInfo.arguments.contains("--open-model"), cloud != nil, viewJSON != nil {
                showModelExport = true
            }
        }
        .overlay {
            if isFullscreen {
                ZStack {
                    Color(red: 0.043, green: 0.039, blue: 0.035).ignoresSafeArea()
                    stageBox
                }
                .transition(.opacity)
            }
        }
        .alert("Delete this splat?", isPresented: $confirmDelete) {
            Button("Delete", role: .destructive) {
                store.removeSplats(ids: [entry.id])
                dismiss()
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("Report received", isPresented: $reportSent) {
            Button("Hide splat", role: .destructive) {
                store.hideSharedSplat(id: entry.id)
                dismiss()
            }
            Button("OK", role: .cancel) {}
        } message: {
            Text("Thank you. Our team reviews reports within 24 hours.")
        }
        .alert("Rename splat", isPresented: $showRename) {
            TextField("Name", text: $renameText)
            Button("Save") { store.renameSplat(id: entry.id, name: renameText) }
            Button("Cancel", role: .cancel) {}
        }
        .sheet(isPresented: $showModelExport) {
            if let cloud, let viewJSON {
                ModelExportView(entry: entry, cloud: cloud, viewJSON: viewJSON)
            }
        }
        .sheet(isPresented: $showAccount) {
            AccountView(store: store)
        }
    }

    @ViewBuilder
    private var stageBox: some View {
        ZStack {
            Color(red: 0.08, green: 0.075, blue: 0.07)
            if let cloud, let viewJSON {
                MetalSplatViewer(
                    cloud: cloud,
                    view: viewJSON,
                    isAutoOrbit: $isAutoOrbit,
                    clearView: $clearView,
                    orbitSpeed: $orbitSpeed,
                    resetTrigger: $resetTrigger
                )
                .ignoresSafeArea(edges: isFullscreen ? .all : [])

                VStack {
                    HStack {
                        Spacer()
                        Button {
                            withAnimation(.easeInOut(duration: 0.18)) {
                                isFullscreen.toggle()
                            }
                        } label: {
                            Image(systemName: isFullscreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 40, height: 40)
                                .background(.black.opacity(0.72), in: Circle())
                        }
                    }
                    .padding(.top, isFullscreen ? 8 : 12)
                    .padding(.horizontal, 12)
                    Spacer()
                    HStack(spacing: 10) {
                        Button {
                            isAutoOrbit.toggle()
                        } label: {
                            Image(systemName: isAutoOrbit ? "pause.fill" : "play.fill")
                                .font(.system(size: 13, weight: .bold))
                                .foregroundStyle(.black)
                                .frame(width: 32, height: 32)
                                .background(Color(red: 0.773, green: 0.957, blue: 0.404), in: Circle())
                        }
                        HStack(spacing: 4) {
                            Image(systemName: "gauge.with.needle")
                                .font(.caption)
                                .foregroundStyle(.white.opacity(0.65))
                            Slider(value: $orbitSpeed, in: 0.05...1.2)
                                .tint(Color(red: 0.773, green: 0.957, blue: 0.404))
                        }
                        HStack(spacing: 4) {
                            Image(systemName: "eye")
                                .font(.caption)
                                .foregroundStyle(.white.opacity(0.65))
                            Slider(value: $clearView, in: 0...0.65)
                                .tint(Color(red: 0.773, green: 0.957, blue: 0.404))
                        }
                        Button {
                            resetTrigger += 1
                        } label: {
                            Image(systemName: "arrow.counterclockwise")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 30, height: 30)
                        }
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 8)
                    .background(.black.opacity(0.72), in: Capsule())
                    .padding(.horizontal, 12)
                    .padding(.bottom, 12)
                }
            } else if let loadError {
                Text(loadError)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .padding()
            } else {
                ProgressView("Loading 3D splat...")
                    .tint(Color(red: 0.78, green: 1.0, blue: 0.24))
                    .foregroundStyle(.white)
            }
        }
    }

    private func load() async {
        do {
            let (c, v) = try await store.loadSplat(id: entry.id)
            self.cloud = c
            self.viewJSON = v
            if v.room == true { self.clearView = 0.05 }
        } catch {
            self.loadError = error.localizedDescription
        }
    }
}
