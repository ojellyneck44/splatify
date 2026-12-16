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
    @State private var showPose = false
    @State private var showRename = false
    @State private var renameText = ""

    public var body: some View {
        ScrollView {
            VStack(spacing: 16) {
                HStack {
                    Button {
                        dismiss()
                    } label: {
                        HStack(spacing: 6) {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 13, weight: .bold))
                            Text("splatify")
                                .font(.subheadline.weight(.semibold))
                        }
                        .foregroundStyle(.white)
                        .padding(.horizontal, 14)
                        .padding(.vertical, 8)
                        .background(Color(red: 0.082, green: 0.075, blue: 0.067), in: Capsule())
                        .overlay(Capsule().stroke(Color.white.opacity(0.1), lineWidth: 1))
                    }
                    Spacer()
                }

                stageBox
                    .frame(height: 460)
                    .clipShape(RoundedRectangle(cornerRadius: 22))
                    .overlay(RoundedRectangle(cornerRadius: 22).stroke(Color.white.opacity(0.12), lineWidth: 1))

                VStack(alignment: .leading, spacing: 6) {
                    HStack {
                        Text(store.splats.first(where: { $0.id == entry.id })?.name ?? entry.name)
                            .font(.title2.bold())
                            .foregroundStyle(.white)
                        Button {
                            renameText = store.splats.first(where: { $0.id == entry.id })?.name ?? entry.name
                            showRename = true
                        } label: {
                            Image(systemName: "pencil")
                                .font(.caption.bold())
                                .foregroundStyle(.white.opacity(0.6))
                                .padding(6)
                                .background(Color.white.opacity(0.08), in: Circle())
                        }
                        Spacer()
                    }
                    Text("\(Date(timeIntervalSince1970: entry.createdAt / 1000).formatted(date: .abbreviated, time: .shortened))\(cloud != nil ? " · \(cloud!.count.formatted()) splats" : "")")
                        .font(.footnote.monospaced())
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity, alignment: .leading)

                if let cloud, let viewJSON {
                    HStack(spacing: 10) {
                        Button {
                            showModelExport = true
                        } label: {
                            Label("3D Model", systemImage: "cube.fill")
                                .font(.subheadline.weight(.bold))
                                .foregroundStyle(.black)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 14)
                                .background(Color(red: 0.773, green: 0.957, blue: 0.404), in: Capsule())
                        }
                        Button {
                            showPose = true
                        } label: {
                            Label("Pose", systemImage: "figure.walk")
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .padding(.vertical, 14)
                                .background(Color(red: 0.082, green: 0.075, blue: 0.067), in: Capsule())
                                .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                        }
                    }
                }

                HStack(spacing: 10) {
                    if let url = URL(string: "https://splatify.net/s/\(entry.id)"), entry.isLocal != true {
                        ShareLink(item: url) {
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
                        ShareLink(item: plyURL) {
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
        .task { await load() }
        .fullScreenCover(isPresented: $isFullscreen) {
            ZStack {
                Color(red: 0.043, green: 0.039, blue: 0.035).ignoresSafeArea()
                stageBox.ignoresSafeArea()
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
        .sheet(isPresented: $showPose) {
            if let cloud, let viewJSON {
                PoseView(entry: entry, cloud: cloud, viewJSON: viewJSON)
            }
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

                VStack {
                    HStack {
                        Spacer()
                        Button {
                            isFullscreen.toggle()
                        } label: {
                            Image(systemName: isFullscreen ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right")
                                .font(.system(size: 15, weight: .semibold))
                                .foregroundStyle(.white)
                                .frame(width: 40, height: 40)
                                .background(.black.opacity(0.72), in: Circle())
                        }
                    }
                    .padding(12)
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
