import SwiftUI
import PhotosUI
import UniformTypeIdentifiers

public struct MovieTransferable: Transferable {
    public let url: URL
    public static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { movie in
            SentTransferredFile(movie.url)
        } importing: { received in
            let dst = FileManager.default.temporaryDirectory.appendingPathComponent("pick-\(UUID().uuidString).mov")
            try? FileManager.default.removeItem(at: dst)
            try FileManager.default.copyItem(at: received.file, to: dst)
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
    @State private var showCamera = false
    @State private var scanRoom = false
    @State private var scanName = ""
    @State private var pickedMovie: PhotosPickerItem?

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
                Color(red: 0.043, green: 0.039, blue: 0.035).ignoresSafeArea()

                List {
                    if let active = store.activeProgress {
                        Section {
                            VStack(alignment: .leading, spacing: 8) {
                                HStack {
                                    Text(active.name).font(.headline).foregroundStyle(.white)
                                    Spacer()
                                    Text("\(Int(active.progress * 100))%")
                                        .font(.caption.monospaced())
                                        .foregroundStyle(Color(red: 0.78, green: 1.0, blue: 0.24))
                                }
                                ProgressView(value: active.progress)
                                    .tint(Color(red: 0.78, green: 1.0, blue: 0.24))
                                Text(active.detail)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            .padding(.vertical, 4)
                        }
                        .listRowBackground(Color(red: 0.09, green: 0.085, blue: 0.08))
                    }

                    if filtered.isEmpty {
                        Section {
                            VStack(spacing: 12) {
                                Image(systemName: "cube.transparent")
                                    .font(.system(size: 40))
                                    .foregroundStyle(Color(red: 0.78, green: 1.0, blue: 0.24))
                                Text("No splats yet")
                                    .font(.headline).foregroundStyle(.white)
                                Text("Film a walk-around video or pick one from Photos to build a 3D splat natively on your iPhone.")
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                                    .multilineTextAlignment(.center)
                            }
                            .frame(maxWidth: .infinity)
                            .padding(.vertical, 28)
                        }
                        .listRowBackground(Color.clear)
                    } else {
                        ForEach(groupedDays, id: \.key) { day in
                            let isExpanded = expandedDays.contains(day.key) || !query.isEmpty
                            Section {
                                if isExpanded {
                                    ForEach(day.items) { item in
                                        row(for: item)
                                    }
                                }
                            } header: {
                                Button {
                                    withAnimation(.easeInOut(duration: 0.2)) {
                                        if expandedDays.contains(day.key) { expandedDays.remove(day.key) }
                                        else { expandedDays.insert(day.key) }
                                    }
                                } label: {
                                    HStack {
                                        Text("\(day.label) (\(day.items.count))")
                                            .font(.caption.weight(.semibold))
                                            .foregroundStyle(.secondary)
                                        Spacer()
                                        Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                                            .font(.caption2.weight(.bold))
                                            .foregroundStyle(.secondary)
                                    }
                                }
                            }
                        }
                    }
                }
                .listStyle(.insetGrouped)
                .scrollContentBackground(.hidden)
                .searchable(text: $query, prompt: "Search splats")
                .refreshable { await store.refreshAuthAndSync() }
            }
            .navigationTitle("splatify")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    if !store.splats.isEmpty {
                        Button(selecting ? "Done" : "Select") {
                            selecting.toggle()
                            if !selecting { selectedIDs.removeAll() }
                        }
                    }
                }
                ToolbarItemGroup(placement: .topBarTrailing) {
                    if selecting && !selectedIDs.isEmpty {
                        Button(role: .destructive) {
                            store.removeSplats(ids: selectedIDs)
                            selectedIDs.removeAll()
                            selecting = false
                        } label: {
                            Image(systemName: "trash")
                        }
                    }
                    Button {
                        showAccount = true
                    } label: {
                        Image(systemName: store.user != nil ? "person.crop.circle.fill" : "person.crop.circle")
                            .foregroundStyle(store.user != nil ? Color(red: 0.78, green: 1.0, blue: 0.24) : .white)
                    }
                    .accessibilityLabel(store.user != nil ? "Account" : "Sign in")
                }
            }
            .safeAreaInset(edge: .bottom) {
                Button {
                    scanName = "Splat \(store.splats.count + 1)"
                    showNewScan = true
                } label: {
                    Label("New Splat", systemImage: "plus")
                        .font(.headline)
                        .foregroundStyle(.black)
                        .padding(.horizontal, 26)
                        .padding(.vertical, 14)
                        .background(Color(red: 0.78, green: 1.0, blue: 0.24), in: Capsule())
                        .shadow(color: .black.opacity(0.45), radius: 12, y: 4)
                }
                .padding(.bottom, 10)
            }
            .onChange(of: groupedDays.first?.key) { _, firstKey in
                if let firstKey, expandedDays.isEmpty { expandedDays.insert(firstKey) }
            }
            .sheet(isPresented: $showAccount) {
                AccountView(store: store)
            }
            .sheet(isPresented: $showNewScan) {
                newScanSheet
            }
            .fullScreenCover(isPresented: $showCamera) {
                CaptureView(room: scanRoom) { scan in
                    let nm = scanName.trimmingCharacters(in: .whitespacesAndNewlines)
                    Task {
                        await store.runNativeScan(
                            name: nm.isEmpty ? "Splat \(store.splats.count + 1)" : nm,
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
                showNewScan = false
                Task {
                    if let movie = try? await item.loadTransferable(type: MovieTransferable.self) {
                        let nm = scanName.trimmingCharacters(in: .whitespacesAndNewlines)
                        await store.runNativeScan(
                            name: nm.isEmpty ? "Splat \(store.splats.count + 1)" : nm,
                            videoURL: movie.url,
                            recordedPoses: nil,
                            room: scanRoom
                        )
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

    @ViewBuilder
    private func row(for item: SplatEntry) -> some View {
        let dt = Date(timeIntervalSince1970: item.createdAt / 1000)
        if selecting {
            Button {
                if selectedIDs.contains(item.id) { selectedIDs.remove(item.id) }
                else { selectedIDs.insert(item.id) }
            } label: {
                HStack {
                    Image(systemName: selectedIDs.contains(item.id) ? "checkmark.circle.fill" : "circle")
                        .foregroundStyle(selectedIDs.contains(item.id) ? Color(red: 0.78, green: 1.0, blue: 0.24) : .secondary)
                    VStack(alignment: .leading) {
                        Text(item.name).foregroundStyle(.white)
                        Text(dt.formatted(date: .omitted, time: .shortened)).font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
            .listRowBackground(Color(red: 0.09, green: 0.085, blue: 0.08))
        } else {
            NavigationLink {
                SplatDetailView(store: store, entry: item)
            } label: {
                HStack {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(item.name).font(.body.weight(.medium)).foregroundStyle(.white)
                        Text("\(dt.formatted(date: .omitted, time: .shortened)) · \(item.isLocal == true ? "On-device" : "Synced")")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                    Spacer()
                }
            }
            .listRowBackground(Color(red: 0.09, green: 0.085, blue: 0.08))
        }
    }

    private var newScanSheet: some View {
        NavigationStack {
            Form {
                Section("Details") {
                    TextField("Splat name", text: $scanName)
                    Toggle("Open room scan", isOn: $scanRoom)
                }
                Section("Capture or Import") {
                    Button {
                        showNewScan = false
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                            showCamera = true
                        }
                    } label: {
                        Label("Film with ARKit + Camera", systemImage: "camera.fill")
                    }
                    PhotosPicker(selection: $pickedMovie, matching: .videos) {
                        Label("Pick video from Photos", systemImage: "photo.on.rectangle")
                    }
                }
            }
            .navigationTitle("New Splat")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Cancel") { showNewScan = false }
                }
            }
        }
        .presentationDetents([.medium])
    }
}
