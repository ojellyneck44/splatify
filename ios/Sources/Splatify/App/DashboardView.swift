import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

public struct MovieTransferable: Transferable {
    public let url: URL
    public static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let ext = received.file.pathExtension.isEmpty ? "mov" : received.file.pathExtension
            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("pick-\(UUID().uuidString).\(ext)")
            try? FileManager.default.removeItem(at: dst)
            try FileManager.default.copyItem(at: received.file, to: dst)
            return Self(url: dst)
        }
        DataRepresentation(importedContentType: .mpeg4Movie) { data in
            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("pick-\(UUID().uuidString).mp4")
            try data.write(to: dst)
            return Self(url: dst)
        }
        DataRepresentation(importedContentType: .quickTimeMovie) { data in
            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("pick-\(UUID().uuidString).mov")
            try data.write(to: dst)
            return Self(url: dst)
        }
    }
}

public struct DashboardView: View {
    @StateObject private var store = SplatifyStore()
    @State private var query = ""
    @State private var selecting = false
    @State private var selectedIDs: Set<String> = []
    @State private var expandedDays: Set<String> = []
    @State private var showAccount = false
    @State private var showNewScan = false
    @State private var showQueue = false
    @State private var deepLinkEntry: SplatEntry?
    @State private var showCamera = false
    @State private var scanRoom = false
    @State private var scanModel = "chisel"
    @State private var showFilmingGuide = false
    @State private var loadingPickedVideo = false
    @State private var scanName = ""
    @State private var pickedMovie: PhotosPickerItem?

    private func nextSplatNumber() -> Int {
        let maxN = store.splats.compactMap { s -> Int? in
            let parts = s.name.split(separator: " ")
            guard parts.count == 2, parts[0].lowercased() == "splat", let n = Int(parts[1]) else { return nil }
            return n
        }.max() ?? 0
        return maxN + 1
    }

    private let bg = Color(red: 0.043, green: 0.039, blue: 0.035)      // #0b0a09
    private let card = Color(red: 0.082, green: 0.075, blue: 0.067)    // #151311
    private let fieldBg = Color(red: 0.063, green: 0.059, blue: 0.055)
    private let lime = Color(red: 0.773, green: 0.957, blue: 0.404)    // #c5f467

    private var filtered: [SplatEntry] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let list = store.splats.filter { !store.blockedIDs.contains($0.id) }
        return q.isEmpty ? list : list.filter { $0.name.lowercased().contains(q) }
    }

    private var groupedDays: [(key: String, label: String, items: [SplatEntry])] {
        let cal = Calendar.current
        var map: [String: (label: String, items: [SplatEntry], date: Date)] = [:]
        for item in filtered {
            let dt = Date(timeIntervalSince1970: item.createdAt / 1000)
            let start = cal.startOfDay(for: dt)
            let key = ISO8601DateFormatter().string(from: start)
            let label = cal.isDateInToday(dt) ? "Today" : cal.isDateInYesterday(dt) ? "Yesterday" : dt.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
            var bucket = map[key] ?? (label, [], start)
            bucket.items.append(item)
            map[key] = bucket
        }
        return map.sorted { $0.value.date > $1.value.date }.map { ($0.key, $0.value.label, $0.value.items) }
    }

    public init() {}

    public var body: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                RadialGradient(
                    colors: [lime.opacity(0.08), .clear],
                    center: .top,
                    startRadius: 10,
                    endRadius: 320
                )
                .ignoresSafeArea()

                ScrollView {
                    VStack(spacing: 14) {
                        topBar
                        queueBar
                        splatsHeader
                        searchBar

                        if filtered.isEmpty {
                            emptyCard
                        } else {
                            LazyVStack(spacing: 10) {
                                ForEach(groupedDays, id: \.key) { day in
                                    dayCard(day)
                                }
                            }
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.top, 8)
                    .padding(.bottom, 96)
                }
            }
            .toolbar(.hidden, for: .navigationBar)
            .safeAreaInset(edge: .bottom) {
                bottomBar
            }
            .onAppear {
                if let firstKey = groupedDays.first?.key, expandedDays.isEmpty {
                    expandedDays.insert(firstKey)
                }
                let args = ProcessInfo.processInfo.arguments
                if let idx = args.firstIndex(of: "--open-splat"), idx + 1 < args.count, deepLinkEntry == nil {
                    let id = args[idx + 1]
                    deepLinkEntry = store.splats.first(where: { $0.id == id })
                        ?? SplatEntry(id: id, name: "Shared splat", createdAt: Date().timeIntervalSince1970 * 1000, status: "ready")
                }
            }
            .onChange(of: groupedDays.first?.key) { _, firstKey in
                if let firstKey {
                    expandedDays.insert(firstKey)
                }
            }
            .sheet(isPresented: $showAccount) {
                AccountView(store: store)
            }
            .sheet(isPresented: $showNewScan) {
                newScanSheet
            }
            .sheet(isPresented: $showQueue) {
                renderQueueSheet
            }
            .navigationDestination(item: $deepLinkEntry) { item in
                SplatDetailView(store: store, entry: item)
            }
            .onOpenURL { url in
                let parts = url.pathComponents.filter { $0 != "/" }
                if url.host == "s", let id = parts.first, !id.isEmpty {
                    deepLinkEntry = store.splats.first(where: { $0.id == id })
                        ?? SplatEntry(id: id, name: "Shared splat", createdAt: Date().timeIntervalSince1970 * 1000, status: "ready")
                } else if let idx = parts.firstIndex(of: "s"), idx + 1 < parts.count {
                    let id = parts[idx + 1]
                    deepLinkEntry = store.splats.first(where: { $0.id == id })
                        ?? SplatEntry(id: id, name: "Shared splat", createdAt: Date().timeIntervalSince1970 * 1000, status: "ready")
                }
            }
            .fullScreenCover(isPresented: $showCamera) {
                CaptureView(room: scanRoom) { scan in
                    let nm = scanName.trimmingCharacters(in: .whitespacesAndNewlines)
                    Task {
                        await store.runNativeScan(
                            name: nm.isEmpty ? "Splat \(nextSplatNumber())" : nm,
                            videoURL: scan.videoURL,
                            recordedPoses: scan.recordedPoses,
                            room: scan.room
                        )
                    }
                }
            }
            .onChange(of: pickedMovie) { _, item in
                guard let item else { return }
                pickedMovie = nil
                loadingPickedVideo = true
                Task {
                    defer { loadingPickedVideo = false }
                    do {
                        let nm = scanName.trimmingCharacters(in: .whitespacesAndNewlines)
                        let finalName = nm.isEmpty ? "Splat \(nextSplatNumber())" : nm
                        if let movie = try await item.loadTransferable(type: MovieTransferable.self) {
                            showNewScan = false
                            await store.runNativeScan(
                                name: finalName,
                                videoURL: movie.url,
                                recordedPoses: nil,
                                room: scanRoom
                            )
                        } else if let data = try await item.loadTransferable(type: Data.self) {
                            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("pick-\(UUID().uuidString).mp4")
                            try data.write(to: dst)
                            showNewScan = false
                            await store.runNativeScan(
                                name: finalName,
                                videoURL: dst,
                                recordedPoses: nil,
                                room: scanRoom
                            )
                        } else {
                            store.statusMessage = "Could not load that video from Photos."
                        }
                    } catch {
                        store.statusMessage = "Could not load video: \(error.localizedDescription)"
                    }
                }
            }
            .alert("Notice", isPresented: Binding(get: { store.statusMessage != nil }, set: { if !$0 { store.statusMessage = nil } })) {
                Button("OK", role: .cancel) {}
            } message: {
                Text(store.statusMessage ?? "")
            }
        }
    }

    private var topBar: some View {
        HStack {
            HStack(spacing: 10) {
                ZStack {
                    RoundedRectangle(cornerRadius: 8)
                        .fill(Color.white.opacity(0.06))
                        .frame(width: 28, height: 28)
                        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color.white.opacity(0.1), lineWidth: 1))
                    Image(systemName: "cube.transparent")
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(lime)
                }
                Text("splatify")
                    .font(.title3.weight(.bold))
                    .foregroundStyle(.white)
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
                .background(
                    Capsule().fill(store.user != nil ? lime.opacity(0.12) : Color.white.opacity(0.07))
                )
                .overlay(
                    Capsule().stroke(store.user != nil ? lime.opacity(0.55) : Color.white.opacity(0.14), lineWidth: 1)
                )
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(card, in: Capsule())
        .overlay(Capsule().stroke(Color.white.opacity(0.08), lineWidth: 1))
    }

    private var queueBar: some View {
        Button {
            showQueue = true
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                if let active = store.activeProgress {
                    HStack {
                        Image(systemName: "sparkles")
                            .foregroundStyle(lime)
                        Text(active.name)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                        Spacer()
                        Text("\(Int(active.progress * 100))%")
                            .font(.caption.monospaced().weight(.bold))
                            .foregroundStyle(lime)
                    }
                    ProgressView(value: active.progress)
                        .tint(lime)
                    Text(active.detail)
                        .font(.caption)
                        .foregroundStyle(.white.opacity(0.6))
                } else {
                    HStack(spacing: 10) {
                        Image(systemName: "text.line.first.and.arrowtriangle.forward")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(lime)
                        Text("Render queue")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                        Spacer()
                        Text("Nothing queued")
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.48))
                        Image(systemName: "chevron.right")
                            .font(.caption2.weight(.bold))
                            .foregroundStyle(.white.opacity(0.35))
                    }
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .background(card, in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
        .buttonStyle(.plain)
    }

    private var renderQueueSheet: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                VStack(spacing: 16) {
                    if let active = store.activeProgress {
                        VStack(alignment: .leading, spacing: 8) {
                            HStack {
                                Text(active.name).font(.headline).foregroundStyle(.white)
                                Spacer()
                                Text("\(Int(active.progress * 100))%").font(.caption.monospaced().bold()).foregroundStyle(lime)
                            }
                            ProgressView(value: active.progress).tint(lime)
                            Text(active.detail).font(.caption).foregroundStyle(.white.opacity(0.6))
                        }
                        .padding(16)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))
                    } else {
                        VStack(spacing: 10) {
                            Image(systemName: "checkmark.circle").font(.largeTitle).foregroundStyle(lime)
                            Text("Nothing queued").font(.headline).foregroundStyle(.white)
                            Text("All scans run natively on your iPhone with Metal + ARKit.")
                                .font(.subheadline).foregroundStyle(.white.opacity(0.55)).multilineTextAlignment(.center)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(28)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))
                    }
                    Spacer()
                }
                .padding(20)
            }
            .navigationTitle("Render queue")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showQueue = false } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.09), in: Circle())
                    }
                }
            }
        }
        .presentationDetents([.medium])
        .preferredColorScheme(.dark)
    }

    private var splatsHeader: some View {
        HStack(alignment: .center) {
            Text("Your splats")
                .font(.title2.weight(.bold))
                .foregroundStyle(.white)
            Spacer()
            if !store.splats.isEmpty {
                if selecting && !selectedIDs.isEmpty {
                    Button {
                        store.removeSplats(ids: selectedIDs)
                        selectedIDs.removeAll()
                        withAnimation(.spring(duration: 0.25)) { selecting = false }
                    } label: {
                        Image(systemName: "trash")
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.red)
                            .padding(.trailing, 8)
                    }
                }
                Button {
                    withAnimation(.spring(duration: 0.25)) {
                        selecting.toggle()
                        if !selecting { selectedIDs.removeAll() }
                    }
                } label: {
                    Text(selecting ? "Done" : "Select")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(selecting ? lime : .white.opacity(0.75))
                }
            }
        }
        .padding(.top, 4)
    }

    private var searchBar: some View {
        HStack(spacing: 10) {
            Image(systemName: "magnifyingglass")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.4))
            TextField("Search by name", text: $query)
                .font(.subheadline)
                .foregroundStyle(.white)
                .autocorrectionDisabled()
                .textInputAutocapitalization(.never)
            if !query.isEmpty {
                Button { query = "" } label: {
                    Image(systemName: "xmark.circle.fill")
                        .foregroundStyle(.white.opacity(0.4))
                }
            }
        }
        .padding(.horizontal, 14)
        .frame(height: 44)
        .background(fieldBg, in: RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }

    private var emptyCard: some View {
        VStack(spacing: 12) {
            Image(systemName: "cube.transparent")
                .font(.system(size: 38))
                .foregroundStyle(lime)
            Text("No splats yet")
                .font(.headline).foregroundStyle(.white)
            Text("Film a walk-around video or pick one from Photos to build a 3D splat natively on your iPhone.")
                .font(.subheadline)
                .foregroundStyle(.white.opacity(0.55))
                .multilineTextAlignment(.center)
        }
        .frame(maxWidth: .infinity)
        .padding(28)
        .background(card, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }

    private func dayCard(_ day: (key: String, label: String, items: [SplatEntry])) -> some View {
        let isExpanded = expandedDays.contains(day.key) || !query.isEmpty
        return VStack(spacing: 0) {
            Button {
                withAnimation(.easeInOut(duration: 0.22)) {
                    if expandedDays.contains(day.key) { expandedDays.remove(day.key) }
                    else { expandedDays.insert(day.key) }
                }
            } label: {
                HStack(spacing: 8) {
                    Text(day.label)
                        .font(.subheadline.weight(.bold))
                        .foregroundStyle(.white)
                    Text("\(day.items.count)")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.white.opacity(0.45))
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.bold))
                        .foregroundStyle(.white.opacity(0.55))
                        .rotationEffect(.degrees(isExpanded ? 90 : 0))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if isExpanded {
                VStack(spacing: 0) {
                    ForEach(day.items) { item in
                        Divider().background(Color.white.opacity(0.06))
                        row(for: item)
                    }
                }
                .transition(.opacity)
            }
        }
        .background(card, in: RoundedRectangle(cornerRadius: 16))
        .clipShape(RoundedRectangle(cornerRadius: 16))
        .overlay(RoundedRectangle(cornerRadius: 16).stroke(Color.white.opacity(0.08), lineWidth: 1))
    }

    @ViewBuilder
    private func row(for item: SplatEntry) -> some View {
        let dt = Date(timeIntervalSince1970: item.createdAt / 1000)
        if selecting {
            Button {
                if selectedIDs.contains(item.id) { selectedIDs.remove(item.id) }
                else { selectedIDs.insert(item.id) }
            } label: {
                HStack(spacing: 12) {
                    Image(systemName: selectedIDs.contains(item.id) ? "checkmark.circle.fill" : "circle")
                        .font(.title3)
                        .foregroundStyle(selectedIDs.contains(item.id) ? lime : .white.opacity(0.35))
                        .transition(.move(edge: .leading).combined(with: .opacity))
                    thumbView(for: item)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(item.name)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                        Text(dt.formatted(date: .omitted, time: .shortened))
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.5))
                    }
                    Spacer()
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        } else {
            NavigationLink {
                SplatDetailView(store: store, entry: item)
            } label: {
                HStack(spacing: 12) {
                    thumbView(for: item)
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.name)
                            .font(.subheadline.weight(.semibold))
                            .foregroundStyle(.white)
                        Text("\(dt.formatted(date: .omitted, time: .shortened)) · \(item.isLocal == true ? "On-device" : "Synced")")
                            .font(.caption)
                            .foregroundStyle(.white.opacity(0.5))
                    }
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.caption.weight(.semibold))
                        .foregroundStyle(.white.opacity(0.35))
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 12)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    @ViewBuilder
    private func thumbView(for item: SplatEntry) -> some View {
        let localThumb = store.localThumbURL(id: item.id)
        if let localThumb, let uiImg = UIImage(contentsOfFile: localThumb.path) {
            Image(uiImage: uiImg)
                .resizable()
                .scaledToFill()
                .frame(width: 46, height: 46)
                .clipShape(RoundedRectangle(cornerRadius: 10))
                .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.white.opacity(0.08), lineWidth: 1))
        } else {
            AsyncImage(url: SplatifyStore.baseURL.appendingPathComponent("api/jobs/\(item.id)/thumb.jpg")) { phase in
                switch phase {
                case .success(let img):
                    img.resizable().scaledToFill()
                default:
                    ZStack {
                        Color.white.opacity(0.05)
                        Image(systemName: "cube.transparent")
                            .font(.system(size: 16))
                            .foregroundStyle(.white.opacity(0.28))
                    }
                }
            }
            .frame(width: 46, height: 46)
            .clipShape(RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(Color.white.opacity(0.08), lineWidth: 1))
        }
    }

    private var bottomBar: some View {
        Button {
            scanName = "Splat \(nextSplatNumber())"
            showNewScan = true
        } label: {
            Label("New splat", systemImage: "plus")
                .font(.headline.weight(.bold))
                .foregroundStyle(bg)
                .frame(maxWidth: .infinity)
                .frame(height: 54)
                .background(lime, in: Capsule())
                .shadow(color: .black.opacity(0.5), radius: 14, y: 6)
        }
        .padding(.horizontal, 18)
        .padding(.bottom, 10)
        .background(
            LinearGradient(colors: [bg.opacity(0), bg.opacity(0.92), bg], startPoint: .top, endPoint: .bottom)
                .ignoresSafeArea()
        )
    }

    private var newScanSheet: some View {
        NavigationStack {
            ZStack {
                bg.ignoresSafeArea()
                ScrollView {
                    VStack(spacing: 14) {
                        VStack(alignment: .leading, spacing: 6) {
                            TextField("Name your splat", text: $scanName)
                                .font(.title3.weight(.semibold))
                                .foregroundStyle(.white)
                                .padding(.vertical, 6)
                            Rectangle()
                                .fill(Color.white.opacity(0.18))
                                .frame(height: 1)
                        }

                        VStack(alignment: .leading, spacing: 10) {
                            Text("What are you filming?")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.55))
                            Picker("Subject", selection: $scanRoom) {
                                Text("Thing or Person").tag(false)
                                Text("A Room").tag(true)
                            }
                            .pickerStyle(.segmented)
                        }
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        DisclosureGroup(isExpanded: $showFilmingGuide) {
                            VStack(alignment: .leading, spacing: 8) {
                                Text(scanRoom
                                     ? "• Walk along the walls facing inward — don't spin in the center.\n• Film three laps: eye level, tilted up, and tilted down."
                                     : "• Walk three slow laps around them: eye level, high above head tilted down, and low tilted up.\n• Keep them centered head-to-toe in even light.")
                                    .font(.caption)
                                    .foregroundStyle(.white.opacity(0.7))
                            }
                            .padding(.top, 6)
                        } label: {
                            HStack {
                                Label("How to film it", systemImage: "film")
                                    .font(.subheadline.weight(.semibold))
                                    .foregroundStyle(.white)
                                Spacer()
                                Text("Guide")
                                    .font(.caption)
                                    .foregroundStyle(.white.opacity(0.45))
                            }
                        }
                        .tint(lime)
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        VStack(alignment: .leading, spacing: 10) {
                            Text("Splat model")
                                .font(.caption.weight(.semibold))
                                .foregroundStyle(.white.opacity(0.55))
                            HStack(spacing: 10) {
                                ForEach([("chisel", "Chisel", scanRoom ? "~15 min" : "~8 min", "Sharper details"),
                                         ("stamp", "Stamp", scanRoom ? "~7 min" : "~4 min", "Faster preview")], id: \.0) { id, title, eta, note in
                                    Button {
                                        scanModel = id
                                    } label: {
                                        VStack(alignment: .leading, spacing: 3) {
                                            HStack {
                                                Text(title).font(.subheadline.weight(.bold)).foregroundStyle(.white)
                                                Spacer()
                                                Text(eta).font(.caption2.monospaced()).foregroundStyle(scanModel == id ? lime : .white.opacity(0.5))
                                            }
                                            Text(note).font(.caption2).foregroundStyle(.white.opacity(0.55))
                                        }
                                        .padding(11)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                        .background(scanModel == id ? lime.opacity(0.14) : Color.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 12))
                                        .overlay(RoundedRectangle(cornerRadius: 12).stroke(scanModel == id ? lime : Color.white.opacity(0.08), lineWidth: 1))
                                    }
                                }
                            }
                        }
                        .padding(14)
                        .background(card, in: RoundedRectangle(cornerRadius: 18))
                        .overlay(RoundedRectangle(cornerRadius: 18).stroke(Color.white.opacity(0.08), lineWidth: 1))

                        VStack(spacing: 10) {
                            Button {
                                showNewScan = false
                                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                                    showCamera = true
                                }
                            } label: {
                                Label("Film with ARKit + Camera", systemImage: "camera.fill")
                                    .font(.subheadline.weight(.bold))
                                    .foregroundStyle(bg)
                                    .frame(maxWidth: .infinity)
                                    .frame(height: 50)
                                    .background(lime, in: Capsule())
                            }

                            PhotosPicker(selection: $pickedMovie, matching: .videos) {
                                HStack {
                                    if loadingPickedVideo {
                                        ProgressView().tint(.white)
                                    }
                                    Label(loadingPickedVideo ? "Loading video..." : "Pick video from Photos", systemImage: "photo.on.rectangle")
                                }
                                .font(.subheadline.weight(.semibold))
                                .foregroundStyle(.white)
                                .frame(maxWidth: .infinity)
                                .frame(height: 50)
                                .background(card, in: Capsule())
                                .overlay(Capsule().stroke(Color.white.opacity(0.14), lineWidth: 1))
                            }
                            .disabled(loadingPickedVideo)
                        }
                    }
                    .padding(20)
                }
            }
            .navigationTitle("New splat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showNewScan = false } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(.white.opacity(0.8))
                            .frame(width: 30, height: 30)
                            .background(Color.white.opacity(0.09), in: Circle())
                    }
                }
            }
        }
        .presentationDetents([.large])
        .preferredColorScheme(.dark)
    }
}
