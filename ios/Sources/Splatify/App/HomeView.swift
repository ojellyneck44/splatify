import SwiftUI

struct HomeView: View {
    @EnvironmentObject var store: Store
    @AppStorage("toured") private var toured = false
    @AppStorage("syncLater") private var later = 0.0
    @State private var find = ""
    @State private var selecting = false
    @State private var picked: Set<String> = []
    @State private var folds: [String: Bool] = [:]
    @State private var tapped: String? // only a drop-down opened by hand drops its rows; scrolling to one doesn't
    @State private var reading: Reading?
    @State private var ask = false
    @State private var queued: Set<String>?

    private var list: [Splat] { let q = find.trimmingCharacters(in: .whitespaces); return q.isEmpty ? store.shown : store.shown.filter { $0.name.localizedCaseInsensitiveContains(q) } }
    private var days: [(day: Date, items: [Splat])] {
        Dictionary(grouping: list) { Calendar.current.startOfDay(for: Date(timeIntervalSince1970: $0.createdAt / 1000)) }.map { ($0, $1.sorted { $0.createdAt > $1.createdAt }) }.sorted { $0.day > $1.day }
    }

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 16) {
                if store.shown.isEmpty { hero }
                if let n = store.notice { HStack(alignment: .top) { Text(n).font(.geist(14)).foregroundStyle(Ink.paper); Button("OK") { store.notice = nil }.buttonStyle(.small(.ghost)) }.padding(12).background(Ink.signal.opacity(0.14), in: RoundedRectangle(cornerRadius: 10)) }
                if store.user != nil { queueCard }
                if store.user == nil, !store.shown.isEmpty, Date().timeIntervalSince1970 - later > 30 * 86400 { syncCard }
                if !store.shown.isEmpty { head; rows }
                if store.shown.isEmpty { how }
                foot
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 100)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).scrollDismissesKeyboard(.interactively).refreshable { await store.refresh() }
        .overlay(alignment: .bottom) {
            if !selecting { Button { new() } label: { Label("New splat", systemImage: "plus") }.buttonStyle(.big(.primary)).opens(!toured && store.shown.isEmpty ? Store.Sheet.guide : .new).padding(6).background(.ultraThinMaterial, in: Capsule()).padding(.horizontal, 16).padding(.bottom, 4) }
        }
        .confirmationDialog("Delete \(picked.count) splat\(picked.count == 1 ? "" : "s")?", isPresented: $ask, titleVisibility: .visible) {
            Button("Delete", role: .destructive) { let l = store.splats.filter { picked.contains($0.id) }; Task { await store.delete(l) }; stopSelecting() }
            Button("Keep \(picked.count == 1 ? "it" : "them")", role: .cancel) {}
        } message: { Text(deleteWords) }
    }

    private var deleteWords: String {
        let l = store.splats.filter { picked.contains($0.id) }, n = l.count, theirs = l.filter { $0.saved == true }.count
        return "\(n > theirs ? "\(theirs == 0 ? "They're" : "\(n - theirs) of yours are") removed from the server, and their share links stop working. " : "")\(theirs > 0 ? "\(theirs) saved from someone else \(theirs == 1 ? "is" : "are") only taken off your list. " : "")This can't be undone."
    }
    /// The tour comes before a first scan, as on the site.
    private func new() { store.sheet = !toured && store.shown.isEmpty ? .guide : .new }
    private func stopSelecting() { withAnimation { selecting = false }; picked = [] }

    private var hero: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Turn a short video into a 3D scene you can spin.").title(34)
            Text("Walk slowly around someone or something and pick the video. This phone trains the 3D scan itself, a Gaussian splat, right in the app: not in the cloud.").font(.geist(16)).foregroundStyle(Ink.paper2)
            Button("New here? Take the one-minute tour") { store.sheet = .guide }.buttonStyle(.big(.ghost))
            NavigationLink(value: Page.figurines) { NavRow(icon: "figure.stand", title: "Figurines", detail: "Someone you film, printed in colour and mailed to you. From about $69, shipping included").opens(Page.figurines) }
        }
        .padding(.top, 8)
    }

    private var queueCard: some View {
        let waiting = store.queue.filter { $0.status == "queued" }.map(\.id), on = (queued ?? Set(waiting)).intersection(waiting)
        return CardBox {
            Text("Render queue").title(17)
            Text(store.queueLine).font(.geist(14)).foregroundStyle(Ink.paper2)
            ForEach(store.queue) { j in
                let can = j.status == "queued" && !store.makingQueue && store.here == true
                Button { var s = on; if s.contains(j.id) { s.remove(j.id) } else { s.insert(j.id) }; queued = s } label: {
                    HStack(alignment: .top, spacing: 10) {
                        Image(systemName: on.contains(j.id) ? "checkmark.square.fill" : "square").foregroundStyle(can ? Ink.lime : Ink.paper3)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(j.name).font(.geist(15, .medium)).foregroundStyle(Ink.paper)
                            Text("\(j.frames ?? 0) frames · \(when(j.createdAt)) · \(store.running?.id == j.id ? "Being made here" : j.status == "queued" ? "Waiting" : j.status == "processing" ? "Being made" : j.status == "ready" ? "Ready" : j.status == "failed" ? "Didn't work" : j.status)").font(.geist(13)).foregroundStyle(Ink.paper2)
                        }
                    }
                    .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading).contentShape(Rectangle())
                }
                .buttonStyle(.plain).disabled(!can).accessibilityAddTraits(on.contains(j.id) ? .isSelected : [])
            }
            if !store.queue.isEmpty {
                Button(store.makingQueue ? "Making…" : on.isEmpty ? "Make selected" : on.count == waiting.count && on.count > 1 ? "Make all \(on.count)" : "Make \(on.count)") { store.runQueue(waiting.filter(on.contains)) }
                    .buttonStyle(.small(.primary)).disabled(store.here != true || store.makingQueue || on.isEmpty)
            }
        }
    }

    private var syncCard: some View {
        CardBox {
            Text("Keep your splats on all your devices").title(17)
            Text("Your splats are only on this phone now: deleting the app or switching phones loses the list. Optional and free; no password.").font(.geist(14)).foregroundStyle(Ink.paper2)
            HStack { Button("Sign in") { store.sheet = .account }.buttonStyle(.small()); Button("Not now") { later = Date().timeIntervalSince1970 }.buttonStyle(.small(.ghost)) }
        }
    }

    @ViewBuilder private var head: some View {
        HStack {
            Text("Your splats").title(26); Spacer()
            if selecting {
                Button(picked.isEmpty ? "Delete" : "Delete \(picked.count)") { ask = true }.buttonStyle(.small(.danger)).disabled(picked.isEmpty)
                Button("Cancel") { stopSelecting() }.buttonStyle(.small(.ghost))
            } else if store.shown.count >= 6 { Button("Select") { withAnimation { selecting = true } }.buttonStyle(.small(.ghost)) }
        }
        if store.shown.count >= 6, !selecting {
            HStack { Image(systemName: "magnifyingglass").foregroundStyle(Ink.paper3); TextField("Search by name", text: $find).font(.geist(16)).submitLabel(.search).autocorrectionDisabled().accessibilityLabel("Search your splats by name")
                if !find.isEmpty { Button { find = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Ink.paper3) }.accessibilityLabel("Clear the search") } }
                .padding(.horizontal, 12).padding(.vertical, 6).frame(minHeight: 44).background(Ink.raised, in: RoundedRectangle(cornerRadius: 9))
        }
        if !find.isEmpty, list.isEmpty { Text("No splats called “\(find)”.").fine() }
    }

    private var rows: some View {
        ForEach(days, id: \.day) { d in
            let key = String(Int(d.day.timeIntervalSince1970)), open = !find.isEmpty || (folds[key] ?? Calendar.current.isDateInToday(d.day))
            VStack(spacing: 0) {
                DropHead(title: label(d.day), side: "\(d.items.count)", open: open) { tapped = key; withAnimation(.spring(duration: 0.38, bounce: 0.08)) { folds[key] = !open } }
                    .background(Ink.bg).zIndex(1).accessibilityLabel("\(label(d.day)), \(d.items.count) splat\(d.items.count == 1 ? "" : "s")").accessibilityAddTraits(.isHeader)
                if open {
                    VStack(spacing: 2) { ForEach(Array(d.items.enumerated()), id: \.element.id) { i, s in row(s).drops(i, tapped == key) } }
                        .clipShape(RoundedRectangle(cornerRadius: 16)).padding(.top, 8).transition(.asymmetric(insertion: .identity, removal: .offset(y: -40).combined(with: .opacity)))
                }
            }
        }
    }

    private func row(_ s: Splat) -> some View {
        let st = store.status(s)
        return Button { if selecting { if picked.contains(s.id) { picked.remove(s.id) } else { picked.insert(s.id) } } else { store.path.append(.splat(s.id)) } } label: {
            HStack(spacing: 12) {
                if selecting { Image(systemName: picked.contains(s.id) ? "checkmark.circle.fill" : "circle").font(.system(size: 22)).foregroundStyle(picked.contains(s.id) ? Ink.lime : Ink.paper3).transition(.move(edge: .leading).combined(with: .opacity)) }
                Thumb(url: Store.api("jobs/\(s.id)/pic.jpg"))
                VStack(alignment: .leading, spacing: 3) {
                    Text(s.name.isEmpty ? "Splat" : s.name).font(.geist(16, .semibold)).foregroundStyle(Ink.paper).lineLimit(2)
                    HStack(spacing: 6) { Circle().fill(st.color).frame(width: 7, height: 7); Text(st.text + (s.saved == true ? " · saved" : "") + (store.jobs[s.id]?.score?.db.map { String(format: " · %.1f dB", $0) } ?? "")).font(.geist(14)).foregroundStyle(Ink.paper2) }
                }
                .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
                if !selecting { Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Ink.paper3) }
            }
            .padding(12).frame(minHeight: 72).background(Ink.card).contentShape(Rectangle()).opens(Page.splat(s.id))
        }
        .buttonStyle(.plain).accessibilityElement(children: .combine).accessibilityAddTraits(selecting && picked.contains(s.id) ? .isSelected : [])
    }

    private var how: some View {
        VStack(alignment: .leading, spacing: 16) {
            Numbered(1, "Film", "Walk three slow laps around one thing: eye level, high, then low. About a minute.")
            Numbered(2, "Make", "Your own phone or computer builds it. No cloud service.")
            Numbered(3, "Spin", "Drag to turn it, pinch to zoom, share the link.")
        }
        .padding(.top, 8)
    }

    private struct Reading: Identifiable { let id: String }
    /// One line: what Apple and the law ask to be findable, and the rest in Help.
    private var foot: some View {
        HStack(spacing: 20) {
            Menu {
                Button("Figurines", systemImage: "figure.stand") { store.path.append(.figurines) }
                ForEach([("How it works", "on-device", "cpu"), ("How to film", "how-to-film", "video"), ("Rooms", "rooms", "house"), ("Guides", "guides", "book"), ("About", "about", "info.circle"), ("Contact", "contact", "envelope")], id: \.1) { t, p, i in Button(t, systemImage: i) { reading = Reading(id: p) } }
            } label: { HStack(spacing: 4) { Text("Help"); Image(systemName: "chevron.up.chevron.down").font(.system(size: 10, weight: .semibold)) }.frame(minHeight: 44).contentShape(Rectangle()) }
            Button { reading = Reading(id: "privacy") } label: { Text("Privacy").frame(minHeight: 44) }.accessibilityAddTraits(.isLink)
            Button { reading = Reading(id: "terms") } label: { Text("Terms").frame(minHeight: 44) }.accessibilityAddTraits(.isLink)
        }
        .font(.geist(14)).foregroundStyle(Ink.paper2).buttonStyle(.plain).frame(maxWidth: .infinity).padding(.top, 8)
        .sheet(item: $reading) { SafariView(url: Store.site.appendingPathComponent($0.id)).ignoresSafeArea() }
    }

    private func label(_ d: Date) -> String {
        let c = Calendar.current
        return c.isDateInToday(d) ? "Today" : c.isDateInYesterday(d) ? "Yesterday" : d.formatted(c.isDate(d, equalTo: Date(), toGranularity: .year) ? .dateTime.weekday().day().month() : .dateTime.weekday().day().month().year())
    }
}

func when(_ ms: Double) -> String { Date(timeIntervalSince1970: ms / 1000).formatted(.dateTime.month().day().hour().minute()) }

struct Numbered: View {
    let n: Int, title: String, text: String
    init(_ n: Int, _ t: String, _ d: String) { self.n = n; title = t; text = d }
    var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Text("\(n)").font(.mono(13, .semibold)).foregroundStyle(Ink.lime).frame(width: 28, height: 28).background(Ink.lime.opacity(0.14), in: Circle())
            VStack(alignment: .leading, spacing: 3) { Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(text).font(.geist(14)).foregroundStyle(Ink.paper2) }
        }
        .accessibilityElement(children: .combine)
    }
}

/// One of the site's reading pages (guides, privacy, terms), in Safari's own view over the app.
struct WebLink: View {
    let title: String, path: String
    @State private var open = false
    var body: some View {
        Button { open = true } label: { Text(title).frame(minHeight: 44).padding(.horizontal, 8) }.accessibilityAddTraits(.isLink)
            .sheet(isPresented: $open) { SafariView(url: Store.site.appendingPathComponent(path)).ignoresSafeArea() }
    }
}

struct Flow: Layout {
    var spacing: CGFloat = 8
    func sizeThatFits(proposal p: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize { place(p.width ?? 320, subviews).size }
    func placeSubviews(in r: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) { for (s, p) in zip(subviews, place(r.width, subviews).at) { s.place(at: CGPoint(x: r.minX + p.x, y: r.minY + p.y), proposal: .unspecified) } }
    private func place(_ w: CGFloat, _ subs: Subviews) -> (size: CGSize, at: [CGPoint]) {
        var x: CGFloat = 0, y: CGFloat = 0, h: CGFloat = 0, at: [CGPoint] = []
        for s in subs { let d = s.sizeThatFits(.unspecified); if x > 0, x + d.width > w { x = 0; y += h + spacing; h = 0 }; at.append(CGPoint(x: x, y: y)); x += d.width + spacing; h = max(h, d.height) }
        return (CGSize(width: w, height: y + h), at)
    }
}
