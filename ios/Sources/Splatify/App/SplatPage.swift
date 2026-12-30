import SwiftUI

struct SplatPage: View {
    let id: String
    @EnvironmentObject var store: Store
    @State private var gone: String?
    @State private var offline = false
    @State private var left = 5
    private var job: Job? { store.running?.id == id ? merged : store.jobs[id] }
    private var merged: Job? { guard let r = store.running else { return nil }; var j = store.jobs[id] ?? r; j.status = "processing"; j.stage = r.stage; j.progress = r.progress; j.eta = r.eta; j.detail = r.detail; j.worker = "phone"; return j }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let gone { Text("Splat not found").title(); Text(gone).muted(); Button("Back to your splats") { store.path = [] }.buttonStyle(.big()) }
                else if let job { if job.status == "ready" { ReadySplat(job: job) } else { Unfinished(job: job) } }
                else if offline { Text("Can’t reach splatify").title(); Text("Your splat is safe. Trying again in \(left)…").muted(); Button("Try now") { left = 0 }.buttonStyle(.big()) }
                else if let s = store.entry(id) { // what the list already knows, at once: the page opens with its name and picture in place
                    HStack(spacing: 12) { Thumb(url: Store.api("jobs/\(id)/pic.jpg"), size: 64); Text(s.name).title(24) }
                    RoundedRectangle(cornerRadius: 22).fill(Ink.card).aspectRatio(4 / 5, contentMode: .fit)
                } else { Text("Loading…").muted() }
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
        .task(id: id) { await follow() }
    }
    private func follow() async {
        while !Task.isCancelled {
            do {
                guard let j = try await store.job(id) else { gone = "This splat was deleted, or the link is wrong."; return }
                offline = false; if j.final { return }
                try? await Task.sleep(for: .seconds(j.status == "processing" ? 4 : 10))
            } catch let e as APIError where e.status < 500 { gone = e.message; return }
            catch {
                if Task.isCancelled { return }
                offline = true; left = 5
                while left > 0, !Task.isCancelled { try? await Task.sleep(for: .seconds(1)); left -= 1 }
            }
        }
    }
}

private struct Head: View {
    let job: Job
    @EnvironmentObject var store: Store
    var body: some View {
        HStack(spacing: 12) {
            Thumb(url: Store.api("jobs/\(job.id)/pic.jpg"), size: 64)
            VStack(alignment: .leading, spacing: 4) {
                Text(job.name).title(24)
                Text(meta).font(.geist(13)).monospacedDigit().foregroundStyle(Ink.paper2)
            }
        }
    }
    private var meta: String {
        ([when(job.createdAt), "\(job.frames ?? 0) frames"] + [job.method, job.size.map { String(format: "%.1f MB", $0 / 1_048_576) }, job.score?.db.map { String(format: "%.1f dB", $0) }].compactMap { $0 }).joined(separator: " · ")
    }
}

private struct Own: View {
    let job: Job
    var label = "Delete"
    @EnvironmentObject var store: Store
    @State private var ask = false
    @State private var report = false
    var body: some View {
        let e = store.entry(job.id)
        Group {
            if let e, e.saved != true { Button { ask = true } label: { Label(label, systemImage: "trash") }.buttonStyle(.big(.ghost)) }
            else {
                if e != nil { Button { store.forget(job.id); store.say("Removed from your splats") } label: { Label("Remove from your splats", systemImage: "bookmark.slash") }.buttonStyle(.big(.ghost)) }
                else { Button { store.remember(job, saved: true); store.say("Saved to your splats") } label: { Label("Save to your splats", systemImage: "bookmark") }.buttonStyle(.big()) }
                // Someone else's scan: Apple asks for a way to report it and not see it again (guideline 1.2)
                HStack { Button("Report this splat") { report = true }.buttonStyle(.big(.ghost)); Button("Hide it") { store.hide(job.id); store.path = []; store.say("Hidden. You won't see it here again.") }.buttonStyle(.big(.ghost)) }
            }
        }
        .alert("Delete this splat?", isPresented: $ask) { Button("Delete", role: .destructive) { if let s = store.entry(job.id) { Task { await store.delete([s]) } } }; Button("Keep it", role: .cancel) {} } message: { Text("It's removed from the server, and the share link stops working. This can't be undone.") }
        .sheet(isPresented: $report) { ReportSheet(id: job.id) }
    }
}

struct ReportSheet: View {
    let id: String
    @EnvironmentObject var store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var why = ""
    @State private var note = ""
    @State private var busy = false
    @State private var problem = ""
    private let reasons = ["It's me, and I didn't agree to it", "It shows a child", "Nudity or sexual content", "Violence, hate or bullying", "Someone else's work", "Something else"]
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                SheetHead(title: "Report this splat") { dismiss() }
                Text("We look at every report within a day, and take down what shouldn't be here.").muted()
                ForEach(reasons, id: \.self) { r in OptionRow(title: r, on: why == r) { why = r } }
                TextField("Anything else we should know (optional)", text: $note, axis: .vertical).lineLimit(2...5).font(.geist(16)).padding(12).background(Ink.raised, in: RoundedRectangle(cornerRadius: 9))
                if !problem.isEmpty { Text(problem).font(.geist(14)).foregroundStyle(Ink.signal) }
                Button(busy ? "Sending…" : "Send the report") { send() }.buttonStyle(.big(.primary)).disabled(why.isEmpty || busy)
            }
            .padding(20)
        }
        .sheetLook()
    }
    private func send() {
        busy = true; problem = ""
        Task { defer { busy = false }; do { try await store.send("jobs/\(id)/report", "POST", ["reason": why, "note": String(note.prefix(1000))]); dismiss(); store.say("Thank you. We'll look at it.") } catch { problem = error.localizedDescription } }
    }
}

private struct ReadySplat: View {
    let job: Job
    @EnvironmentObject var store: Store
    @State private var stage: Stage?
    @State private var note = ""
    @State private var room = false
    @State private var getting: Double?
    @State private var ready = false
    @State private var touching = false

    var body: some View {
        Head(job: job)
        Group {
            if let stage { Shown(stage: stage, id: job.id, name: job.name) } else { RoundedRectangle(cornerRadius: 22).fill(Ink.card).aspectRatio(4 / 5, contentMode: .fit) }
        }
        .task {
            guard stage == nil else { return }
            let s = Stage(store); stage = s
            do { try await s.engine.call("splat", ["id": job.id, "name": job.name, "ext": job.ext]); ready = true } catch { s.failed = true }
            guard let c = try? await s.engine.call("coverage", ["id": job.id]) as? [String: Any] else { return }
            room = (c["room"] as? NSNumber)?.boolValue ?? false
            if !room, let hi = (c["top"] as? NSNumber)?.doubleValue, hi < 20 { note = "Nothing filmed the top from above (the highest view was \(max(0, Int(hi.rounded())))° over it), so seen from high up it looks thin, and a face can look doubled. Next time, on the second lap hold the phone above your head, tilted down at the top." }
        }
        Button { share([Store.site.appendingPathComponent("s/\(job.id)")]) } label: { Label("Share link", systemImage: "square.and.arrow.up") }.buttonStyle(.big(.primary))
        if job.ext == "ply", !room, !store.isRoom(job) { NavigationLink(value: Page.figurine(job.id)) { NavRow(icon: "figure.stand", title: "Get it as a figurine", detail: "See it first, then have it printed and mailed to you. From about $69, shipping included").opens(Page.figurine(job.id)) } }
        if job.ext == "ply" { NavigationLink(value: Page.model(job.id)) { NavRow(icon: "cube", title: room || store.isRoom(job) ? "Print this room" : "3D model and printing", detail: room || store.isRoom(job) ? "In pieces that fit your printer, with the furniture loose if you like. Files for 3D apps too" : "Print it in colour, or download files for 3D apps, AR and splat viewers").opens(Page.model(job.id)) } }
        if job.ext == "ply", let e = store.entry(job.id), e.saved != true { Button { touchUp() } label: { NavRow(icon: "bandage", title: "Touch up", detail: "Heal a blemish, or erase what shouldn’t be there") }.buttonStyle(.plain).disabled(!ready || touching) }
        if !note.isEmpty { Text(note).fine() }
        if store.user != nil, store.entry(job.id)?.saved != true {
            if let v = job.video, store.uploading[job.id] == nil {
                Button { remake(v) } label: { Label(getting.map { "Getting the video… \(Int($0 * 100))%" } ?? "Remake from the video", systemImage: "arrow.clockwise") }.buttonStyle(.big()).disabled(getting != nil)
                Text("Its video is kept with your account, so it can be made again with the latest version.").fine()
            } else if let p = store.uploading[job.id] { Text("Saving the video to your account… \(Int(p * 100))%").fine() }
        }
        Own(job: job)
    }

    private func touchUp() {
        guard let stage, !touching else { return }
        touching = true; stage.touching = true; stage.full = true // the card is too small for the tools and the splat
        Task { defer { touching = false; stage.touching = false; stage.full = false }; _ = try? await stage.engine.call("touch", ["id": job.id, "name": job.name, "ext": job.ext, "key": store.key(job.id)]) }
    }
    private func remake(_ v: String) {
        guard store.sending == nil else { return }
        getting = 0
        Task {
            defer { getting = nil }
            do {
                let to = try await store.fetchVideo(v) { getting = $0 }
                store.start(video: to, name: String("\(job.name) (remake)".prefix(60)), remake: v, room: store.isRoom(job)); store.sheet = .new
            } catch { store.say("The video couldn't be fetched: \(error.localizedDescription)") }
        }
    }
}

private struct Shown: View {
    @ObservedObject var stage: Stage
    let id: String, name: String
    var body: some View {
        StageBox(stage: stage, label: "3D view of \(name). Drag to turn it, pinch to zoom; the bar below has auto-orbit, Clear view and back to the start.") {
            if stage.failed { Text("This splat couldn't be shown here. Its file is on the next page: open it in another app instead.").font(.geist(14)).foregroundStyle(Ink.paper2).multilineTextAlignment(.center).padding(28) }
            else if !stage.shown { // its own picture at once, blurred, instead of an empty box
                Color.clear.overlay { AsyncImage(url: Store.api("jobs/\(id)/thumb.jpg")) { $0.resizable().scaledToFill() } placeholder: { Ink.card }.blur(radius: 22, opaque: true) }.clipped().accessibilityHidden(true)
                HStack(spacing: 10) { ProgressView().tint(Ink.paper); Text("Loading the splat…").font(.geist(14)).foregroundStyle(Ink.paper) }.padding(.horizontal, 16).padding(.vertical, 10).background(Ink.bg.opacity(0.72), in: Capsule())
            }
        }
    }
}

/// A splat that isn't finished: on its way here, waiting for another device, stopped, or failed.
private struct Unfinished: View {
    let job: Job
    @EnvironmentObject var store: Store
    @State private var details = false

    private var mine: Bool { store.running?.id == job.id }
    private var own: Bool { store.entry(job.id).map { $0.saved != true } ?? false }
    private var phoneMakes: Bool { store.here == true && job.prefer != "mac" && own }

    var body: some View {
        Head(job: job)
        top
        if job.status != "uploading" { steps }
        notes
        if job.status == "failed" {
            let kept = store.hasVideo(job.id)
            Button { again() } label: { Label(kept ? "Try again with the same video" : "Pick the video again", systemImage: "arrow.clockwise") }.buttonStyle(.big(.primary))
        }
        Own(job: job, label: job.status == "failed" || job.status == "uploading" ? "Delete" : "Cancel and delete")
    }

    private func eta(_ t: String, _ s: String) -> some View { VStack(alignment: .leading, spacing: 4) { Text(t).title(22); Text(s).font(.geist(14)).foregroundStyle(Ink.paper2) }.accessibilityElement(children: .combine) }
    private var stopped: Bool { job.status == "processing" && job.worker == "phone" && !mine && Date().timeIntervalSince1970 * 1000 - (job.updatedAt ?? 0) > 120_000 }

    @ViewBuilder private var top: some View {
        if job.status == "failed" {
            Callout(Text("This one didn't work.").bold() + Text(" " + (job.error ?? "Try again with a slower, steadier video.")), kind: .bad)
            if job.pick != nil || job.hasLog == true {
                DisclosureGroup("Details", isExpanded: $details) {
                    VStack(alignment: .leading, spacing: 10) {
                        if let p = job.pick { Text("Frames: \(p)").fine() }
                        if job.hasLog == true { Button("Copy the log") { Task { if let d = try? await store.raw("jobs/\(job.id)/log.txt") { UIPasteboard.general.string = String(data: d, encoding: .utf8); store.say("Log copied") } else { store.say("The log couldn't be fetched.") } } }.buttonStyle(.small()) }
                    }
                    .padding(.top, 8)
                }
                .font(.geist(14)).foregroundStyle(Ink.paper2)
            }
        } else if store.waits(job.id), job.renderQueue == true { eta("In your render queue", "Open splatify on a computer signed in to your account and start it from Render queue. You can close splatify here.") }
        else if store.waits(job.id) { eta("Waiting for your other device", "Open this splat's link on a computer with Chrome or Edge (or another phone). That device makes it, and it shows up here when it's done.") }
        else if job.status == "queued", phoneMakes { eta("Starting on this phone", store.running == nil ? "It begins in a moment." : "It begins as soon as the one before it is done.") }
        else if job.status == "queued" { eta("Waiting to start", "It starts when the device making it is ready.") }
        else if stopped { eta("Stopped partway", job.detail.flatMap { $0.isEmpty ? nil : $0 } ?? "The device stopped sending updates.") }
        else if job.status == "processing" {
            let s = job.eta ?? 240
            eta(s < 90 ? "Under 2 minutes" : "About \(Int((s / 60).rounded())) minutes", Store.stages[max(0, Store.stage(job.stage))] + (job.detail.map { $0.isEmpty ? "" : " · \($0)" } ?? ""))
            Meter(value: job.progress ?? 0)
        } else if job.status == "uploading" { Callout("This splat was never fully sent. Delete it and send the video again.") }
    }

    private var steps: some View {
        let now = Store.stage(job.stage), failed = job.status == "failed"
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(Store.stages.enumerated()), id: \.offset) { i, t in
                let done = i < now, at = i == now && !failed
                HStack(spacing: 12) {
                    ZStack { Circle().fill(done ? Ink.lime : at ? Ink.lamp.opacity(0.14) : .clear); Circle().stroke(done ? Ink.lime : at ? Ink.lamp : Ink.track, lineWidth: 1.5); if done { Image(systemName: "checkmark").font(.system(size: 10, weight: .bold)).foregroundStyle(Ink.limeInk) } else if at { Circle().fill(Ink.lamp).frame(width: 8, height: 8) } }.frame(width: 22, height: 22)
                    Text(i == 0 && (job.worker == "phone" || phoneMakes) ? "Sent" : t).font(.geist(14, at ? .semibold : .regular)).foregroundStyle(at ? Ink.paper : done ? Ink.paper2 : Ink.paper3)
                }
                .frame(minHeight: 40).accessibilityElement(children: .combine).accessibilityValue(done ? "Done" : at ? "Now" : "To come")
            }
        }
    }

    @ViewBuilder private var notes: some View {
        if store.waits(job.id), job.renderQueue == true { if store.here == true { Button("Make it on this phone instead") { store.makeHere(job) }.buttonStyle(.big(.ghost)) } }
        else if store.waits(job.id) {
            Button { link() } label: { Label("Send the link", systemImage: "square.and.arrow.up") }.buttonStyle(.big(.primary))
            if store.here == true { Button("Make it on this phone instead") { store.makeHere(job) }.buttonStyle(.big(.ghost)) }
            Text("Anyone with the link can make this one splat; it doesn't show them your others.").fine()
        } else if stopped { if store.here == true, own { Button("Resume on this phone") { store.resume(job) }.buttonStyle(.big(.primary)) } }
        else if mine {
            ZStack { Ink.card; if store.liveUp { WebHolder(engine: store.engine) } else { Text("You can watch it train here once the cameras are placed.").font(.geist(14)).foregroundStyle(Ink.paper2).multilineTextAlignment(.center).padding(28) } }
                .aspectRatio(4 / 5, contentMode: .fit).clipShape(RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Ink.line, lineWidth: 1)).accessibilityLabel("The splat as it trains. Drag to turn it.")
                .onChange(of: store.liveUp, initial: true) { _, up in store.liveShown = up }.onDisappear { store.liveShown = false }
            Text("Keep splatify open with the screen on: your phone is making this splat. If splatify gets closed, it carries on next time you open it. It gets warm; out of its case and off the charger it stays cooler, and a cooler phone trains faster.").fine()
            Button { link() } label: { Label("Make it on another device", systemImage: "square.and.arrow.up") }.buttonStyle(.big())
            Text("Send yourself the link and open it on a computer (Chrome or Edge) or another phone. That device takes over from the start and this phone stops; nobody else can use the link to see your other splats.").fine()
        } else if job.status == "processing", job.worker == "phone" { Text("Another device is making this one. It's here when it's done.").fine() }
        else if job.status == "queued" && !phoneMakes || job.status == "processing" { Text("You can close this page. It keeps going, and it's here when you come back.").fine() }
    }
    private func link() { Task { if let u = await store.makeLink(job) { share(["Open this on the device that should make “\(job.name)”", u]) } } }
    private func again() { guard let v = store.takeVideo(job.id) else { store.sheet = .new; return }; store.start(video: v, name: job.name, version: job.method, room: store.isRoom(job)); store.sheet = .new }
}
