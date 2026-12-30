import SwiftUI

private let lead = "Printing takes about two weeks, then it’s shipped."
func dollars(_ cents: Int) -> String { cents % 100 == 0 ? "$\(cents / 100)" : String(format: "$%.2f", Double(cents) / 100) }

extension Store {
    struct Shop: Codable { var open = false; var owner = false }
    func shop() async -> Shop { (try? await get("orders/config")) ?? Shop() }
}

/// What figurines are, what they take, and where to start.
struct FiguresPage: View {
    @EnvironmentObject var store: Store
    @AppStorage("toured") private var toured = false
    @State private var shop: Store.Shop?
    @State private var trio: Stage?
    private let words = ["paid": "Ordered", "printing": "Being printed", "shipped": "Shipped", "refunded": "Refunded"]
    var body: some View {
        let orders = store.orders.filter { words[$0.status] != nil }, scans = store.shown.filter { $0.status == "ready" }
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Real-life 3D figurines, from a quick video").title(30)
                Text("Walk round someone for a minute, turn their full-colour 3D model round from every angle, and get it printed and mailed to you.").muted()
                AsyncImage(url: Store.site.appendingPathComponent("media/figurines.jpg")) { $0.resizable().scaledToFit() } placeholder: { Ink.card.aspectRatio(1600 / 974, contentMode: .fit) }.overlay { if let trio { Trio(stage: trio) } }.clipShape(RoundedRectangle(cornerRadius: 22)).accessibilityLabel("Three full-colour 15 cm figurine models of real people without stands")
                if shop?.open == false { Callout(Text("Ordering isn’t open yet.").bold() + Text(" You can make the scan now and see how the figurine would look.")) }
                if !orders.isEmpty { CardBox { Text("Your orders").title(20); ForEach(orders) { o in NavigationLink(value: Page.order(o.id)) { NavRow(title: o.name, detail: words[o.status]) } } } }
                CardBox {
                    Text("How it works").title(20)
                    Numbered(1, "Film them", "About a minute, walking round them three times.")
                    Numbered(2, "Wait for the scan", "Usually 10 to 30 minutes, depending on the device: your own phone or computer. A computer gives a better face.")
                    Numbered(3, "See the figurine before you pay", "Turn it round on screen and pick a size. If it isn’t right, film again for free.")
                    Numbered(4, "It comes in the mail", "We check every one by eye before printing. \(lead) United States only for now.")
                    Button("See how to film them well") { store.sheet = .film }.buttonStyle(.small())
                }
                CardBox {
                    Text(scans.isEmpty ? "Start here" : "Start from a scan").title(20)
                    Button("Film someone new") { store.sheet = !toured && store.shown.isEmpty ? .guide : .new }.buttonStyle(.big(.primary))
                    if scans.isEmpty { Text("Your first step is the video. You don’t pay anything until you’ve seen the figurine.").muted() }
                    ForEach(scans.prefix(12)) { s in NavigationLink(value: Page.figurine(s.id)) { NavRow(picture: Store.api("jobs/\(s.id)/pic.jpg"), title: s.name) } }
                }
                if shop?.owner == true { NavigationLink(value: Page.orders) { NavRow(title: "Orders to make", detail: "Only you see this") } }
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).task { if trio == nil { trio = Stage(store) }; async let s = store.shop(); _ = try? await trio?.engine.call("trio"); shop = await s }
    }
}

/// One scan made into a figurine: look at it, pick a size, order.
struct FigurinePage: View {
    let job: Job
    @EnvironmentObject var store: Store
    @State private var stage: Stage?
    @State private var opts: [String: Bool] = ["hollow": true]
    @State private var step = 0
    @State private var mm = 100
    /// A size of their own instead of one of the three, in whole millimetres.
    @State private var own = false
    /// Each model made so far, by its options: the size it was made at and what was measured. The stage holds the last one's file.
    @State private var made: [String: (base: Int, check: Check)] = [:]
    @State private var held = ""
    @State private var problem: String?
    @State private var cover: (top: Double, sides: Int)?
    @State private var order: Order?
    @State private var agreed = false
    @State private var looked = false
    @State private var more = false
    @State private var ahead = true
    @State private var note = ""
    @State private var code = ""
    @State private var paying: URL?
    @State private var opening = false
    @State private var asking = false // someone sitting: whether to take the seat off, before a minute goes into making it

    private let sizes = [(75, "Small", "A little shorter than a credit card"), (100, "Medium", "A little shorter than a soda can"), (150, "Large", "As tall as a dollar bill is long")]
    private let choices = [seatOption, grassOption, costumeOption, Option(id: "hollow", title: "Hollow", note: "A 2 mm shell with a drain hole underneath: less resin, a lower price"), Option(id: "thicken", title: "Thicken thin parts", note: "Anything thinner than 1.5 mm (fingers, hair, straps) grown so it prints and doesn’t snap"), Option(id: "stand", title: "Stand", note: "A round base underneath, 3 mm thick. Without one, a figure on small feet may not stand up by itself")]
    private func on(_ k: String) -> Bool { opts[k] ?? false }
    private var tag: String { choices.map { on($0.id) ? "1" : "0" }.joined() }
    private var now: (base: Int, check: Check)? { held == tag ? made[tag] : nil }
    private var good: Bool { now.map { $0.check.closed && $0.check.facePhoto != false } ?? false }
    private var longest: Double { now.map { ($0.check.longestMm ?? 0) * Double(mm) / Double($0.base) } ?? 0 }
    /// The estimate with 15% on top, so the exact price comes in at or under it (js/figurine.js).
    private func guess(_ v: Int) -> String {
        guard let m = made[tag] else { return "" }
        let est = 1.15 * (15 + 0.97 * m.check.volume * pow(Double(v) / Double(m.base), 2.3) / 1000)
        return "about \(dollars(max(4900, Int(((est * 160 + 2500) / 1000).rounded(.up)) * 1000 - 100)))"
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if store.isRoom(job) {
                    Text(job.name).title(); Text("This is a scan of a room. Figurines are for people, pets and things.").muted()
                    NavigationLink(value: Page.model(job.id)) { Text("Its 3D files instead") }.buttonStyle(.big())
                } else {
                    Text("\(job.name) as a figurine").title()
                    steps
                    if let stage, !asking { FigureStage(stage: stage, waiting: now == nil, problem: problem) { show() } }
                    CardBox { VStack(alignment: .leading, spacing: 14) { panel }.id(step).transition(.push(from: ahead ? .trailing : .leading)) }.clipShape(RoundedRectangle(cornerRadius: 22))
                }
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize)
        .onAppear {
            guard stage == nil, !store.isRoom(job) else { return }
            if let s = UserDefaults.standard.dictionary(forKey: "figurine") as? [String: Bool] { opts.merge(s) { $1 } }
            let s = Stage(store); stage = s
            Task { guard let c = try? await s.engine.call("coverage", ["id": job.id]) as? [String: Any] else { show(); return }; if c["sat"] as? Bool == true { more = true; asking = true } else { show() }; if let t = (c["top"] as? NSNumber)?.doubleValue, let n = (c["sides"] as? NSNumber)?.intValue { cover = (t, n) } }
        }
        .sheet(item: Binding { paying.map(Web.init) } set: { if $0 == nil { paying = nil; if let o = order { store.path.append(.order(o.id)) } } }) { SafariView(url: $0.url).ignoresSafeArea() }
        .onChange(of: store.path) { _, _ in if paying != nil { paying = nil } }
    }
    private struct Web: Identifiable { let url: URL; var id: URL { url } }

    private var steps: some View {
        HStack(spacing: 14) {
            ForEach(Array(["Look at it", "Pick a size", "Order"].enumerated()), id: \.offset) { i, t in
                HStack(spacing: 6) {
                    Text(i < step ? "✓" : "\(i + 1)").font(.mono(12, .semibold)).foregroundStyle(i <= step ? Ink.limeInk : Ink.paper2).frame(width: 22, height: 22).background(i <= step ? Ink.lime : Ink.track, in: Circle())
                    Text(t).font(.geist(14, i == step ? .semibold : .regular)).foregroundStyle(i == step ? Ink.paper : Ink.paper2).lineLimit(1).minimumScaleFactor(0.8)
                }
                .accessibilityElement(children: .combine).accessibilityAddTraits(i == step ? .isSelected : [])
            }
        }.dynamicTypeSize(...DynamicTypeSize.xLarge) // three side by side: any bigger and they're cut off
    }

    private func show() {
        guard let stage else { return }
        problem = nil; order = nil; let want = tag, size = mm
        var p: [String: Any] = ["sizeMm": size]; for c in choices { p[c.id] = on(c.id) }
        if let s = job.size, s < 8e6 { p["fine"] = true } // a phone's splat is always made at High detail
        Task {
            await stage.stop(); _ = try? await stage.engine.call("hide"); stage.shown = false
            guard want == tag else { return }
            do {
                guard let c = try await stage.model(job, ["format": "glb", "print": p], keep: true).check else { throw EngineError(message: "the check couldn’t be read") }
                guard want == tag else { return }
                made[want] = (size, c); held = want
                try await stage.engine.call("show", ["front": c.front ?? 0])
            } catch { if want == tag, error.localizedDescription != "stopped" { problem = error.localizedDescription } }
        }
    }
    private var warnings: [String] {
        var w: [String] = []
        if let c = cover, c.sides < 10 { w.append("Only \(c.sides) of 12 sides were filmed, so part of it is guessed. Turn it all the way round and check.") }
        if let c = cover, c.top < 20 { w.append("Nobody filmed the head from above, so the top can look thin. Check it with the Top button.") }
        if now?.check.seat == false { w.append("No seat was found under them, so nothing was taken off. It works for a stool, a box or a post, not for a chair’s back or arms.") }
        if let c = now?.check { if c.facePhoto == false { w.append("The sharp photo of the face didn’t load, so this face is softer than it should be. Go back and open this page again.") } else if !c.closed { w.append("This one has a gap in its surface that the printer can’t take. Filming again, slower, usually fixes it.") } }
        return w
    }
    private func go(_ n: Int) { ahead = n > step; withAnimation(.spring(duration: 0.4, bounce: 0.1)) { step = n }; note = "" }

    @ViewBuilder private var panel: some View {
        if asking {
            Text("They’re sitting down. What about the seat?").title(20)
            Text("A stool, a box or a post can be taken off, so the figurine can sit on the edge of a shelf. A chair’s back or arms can’t.").muted()
            Button("Take the seat off") { opts["seat"] = true; asking = false; show() }.buttonStyle(.big(.primary))
            Button("Keep the seat") { opts["seat"] = false; asking = false; show() }.buttonStyle(.big(.ghost))
        } else if step == 0, now == nil {
            Text("First, we make the figurine").title(20)
            Text("In about two minutes you can turn it round and look at the face, the back and the top. You only pay if you like it.").muted()
        } else if step == 0 { look } else if step == 1 { size } else { pay }
    }
    @ViewBuilder private var look: some View {
        Text("Is this how you want it?").title(20)
        Text("What you see here is what gets printed.").muted()
        HStack(spacing: 8) { ForEach([("front", "Front"), ("face", "Face"), ("back", "Back"), ("top", "Top")], id: \.0) { k, t in Button { let s = stage; Task { _ = try? await s?.engine.call("look", ["where": k]) } } label: { Text(t).font(.geist(14, .semibold)).foregroundStyle(Ink.paper).frame(maxWidth: .infinity, minHeight: 44).background(Ink.raised, in: Capsule()) }.buttonStyle(.plain) } }
        VStack(alignment: .leading, spacing: 14) {
            DropHead(title: "How it’s made", side: choices.filter { on($0.id) }.map(\.title).joined(separator: ", "), open: more) { withAnimation(.spring(duration: 0.38, bounce: 0.08)) { more.toggle() } }.background(Ink.card).zIndex(1)
            if more { ForEach(Array(choices.enumerated()), id: \.element.id) { i, c in Tick(title: c.title, note: c.note, on: on(c.id)) { opts[c.id] = !on(c.id); UserDefaults.standard.set(["hollow": on("hollow"), "thicken": on("thicken"), "stand": on("stand")], forKey: "figurine"); show() }.drops(i) } }
        }.clipped()
        if !on("thicken"), (now?.check.prep?.thinCells ?? 0) > 0 { Callout("Some parts are thinner than the printer can make strong, so they may break. “Thicken thin parts” fixes that.", kind: .warn) }
        ForEach(warnings, id: \.self) { Callout($0, kind: .warn) }
        Button("It looks right") { go(1) }.buttonStyle(.big(.primary)).disabled(!good)
        Button("Not right? Film it again") { store.path = [.figurines] }.buttonStyle(.big(.ghost))
    }
    @ViewBuilder private var size: some View {
        Text("How big?").title(20)
        Text("Height\(on("stand") ? ", stand included" : "")").legend()
        sizeUp
        ForEach(sizes, id: \.0) { v, t, d in OptionRow(title: "\(t), \(cm(v))", side: guess(v), note: d, on: !own && v == mm) { withAnimation(.spring(duration: 0.45, bounce: 0.35)) { mm = v; own = false }; order = nil } }
        OptionRow(title: "Your own size", side: own ? guess(mm) : "", note: "To match a figurine you have, or to fit a space", on: own) { withAnimation { own = true } }
        if own {
            HStack { Text("Height, 50 to 200 mm"); Spacer(); TextField("100", value: Binding(get: { mm }, set: { mm = min(200, max(50, $0)); order = nil }), format: .number).keyboardType(.numberPad).multilineTextAlignment(.trailing).frame(width: 72).accessibilityLabel("Height in millimetres") }
            Text("Someone sitting is shorter than standing. To match a standing figurine, give the height they’d have sitting down.").muted()
        }
        if longest > 200 { Callout("At this height it’s wider than the 20 cm the printer can make. Pick a smaller size.", kind: .warn) }
        Text("Bigger keeps more of the face. Shipping in the US is included. The exact price comes next: to get it, your 3D model is sent to the company that prints it.").fine()
        Button("Go on") { go(2); Task { await quote() } }.buttonStyle(.big(.primary)).disabled(!good || longest > 200)
        Button("Back") { go(0) }.buttonStyle(.big(.ghost))
    }
    /// The three sizes side by side, true to each other: the one picked steps forward.
    private var sizeUp: some View {
        HStack(alignment: .bottom, spacing: 28) {
            ForEach(sizes, id: \.0) { v, _, _ in
                Image(systemName: "figure.stand").resizable().scaledToFit().frame(height: 0.62 * CGFloat(v)).foregroundStyle(v == mm ? Ink.lime : Ink.track).scaleEffect(v == mm ? 1.08 : 1, anchor: .bottom)
            }
        }
        .frame(maxWidth: .infinity, minHeight: 104, alignment: .bottom).accessibilityHidden(true)
    }
    private func cm(_ v: Int) -> String { "\((Double(v) / 10).formatted()) cm" }

    @ViewBuilder private var pay: some View {
        let ready = order?.status == "quoted", shut = order?.status == "closed", failed = order?.status == "failed"
        let extra = [("hollow", "hollow"), ("thicken", "thin parts thickened"), ("stand", "on a stand"), ("seat", "seat taken off"), ("grass", "shoes built for grass"), ("costume", "costume head as scanned")].filter { on($0.0) }.map(\.1)
        Text("Your order").title(20)
        line(job.name, ([own ? "Your own size" : sizes.first { $0.0 == mm }?.1 ?? "", cm(mm)] + extra).joined(separator: ", ")); line("Shipping in the US", "Included"); line("When", lead)
        line("Total", ready ? dollars(order?.price ?? 0) : shut ? guess(mm) : failed ? "Not available" : "Getting the exact price…", big: ready)
        if shut { Callout(Text("Ordering isn’t open yet.").bold() + Text(" Your scan is kept, so you can come back and order this one later.")) }
        else if failed { Callout(Text("The printer can’t take this one.").bold() + Text(" \(order?.reason ?? "")"), kind: .bad) }
        else {
            Numbered(1, "You pay", "And give the address, on Stripe’s secure page.")
            Numbered(2, "We check your model by eye", "If it won’t print well, you get your money back.")
            Numbered(3, "We print it and ship it", "And email you when it’s on its way.")
            Callout(Text("It’s made just for you, so it can’t be returned.").bold() + Text(" You can cancel for a full refund until we start printing. If it arrives broken, tell us within 7 days with photos of it and its box, and we reprint it. Details are in the terms."))
            WebLink(title: "Read the terms", path: "terms").font(.geist(14)).foregroundStyle(Ink.lime)
            Tick(title: "I’ve looked at it all round", note: "It’s printed as shown here. No refunds for a change of mind once printing starts.", on: looked) { looked.toggle(); note = "" }
            Tick(title: "I’m allowed to have this made", note: "It’s me, or the person in it said yes. For a child, I’m their parent or guardian, or have that person’s OK.", on: agreed) { agreed.toggle(); note = "" }
        }
        if ready, order?.atCost == true { Callout(Text("Beta price.").bold() + Text(" You pay only what the print, its shipping and the card fee cost.")) }
        else if ready { HStack(spacing: 10) { TextField("Discount code", text: $code).textInputAutocapitalization(.characters).autocorrectionDisabled().submitLabel(.done).onSubmit(apply).field(); Button("Apply", action: apply).buttonStyle(.big()).fixedSize().disabled(code.isEmpty || opening) } }
        if !note.isEmpty { Text(note).font(.geist(14)).foregroundStyle(Ink.signal) }
        if !shut, !failed { Button(opening ? "Opening the payment page…" : ready ? "Pay \(dollars(order?.price ?? 0))" : "Getting the price…") { checkout() }.buttonStyle(.big(.primary)).disabled(!ready || opening) }
        Button("Back to sizes") { go(1) }.buttonStyle(.big(.ghost))
    }
    private func line(_ a: String, _ b: String, big: Bool = false) -> some View { HStack(alignment: .top) { Text(a).foregroundStyle(Ink.paper2); Spacer(minLength: 16); Text(b).multilineTextAlignment(.trailing).foregroundStyle(Ink.paper).fontWeight(big ? .semibold : .regular) }.font(.geist(big ? 18 : 15)).accessibilityElement(children: .combine) }

    private func quote() async {
        if let o = order, o.mm == mm, o.status == "quoted" { return }
        order = nil; let size = mm, want = tag
        guard await store.shop().open else { order = Order(id: "", status: "closed", mm: size); return }
        do {
            let o = try await stage?.engine.call("quote", ["id": job.id, "mm": size, "longest": Int(max(Double(size), longest).rounded(.up))])
            guard size == mm, want == tag, let o, let d = try? JSONSerialization.data(withJSONObject: o) else { return }
            order = try JSONDecoder().decode(Order.self, from: d)
        } catch { if size == mm, want == tag { order = Order(id: "", status: "failed", mm: size, reason: error.localizedDescription) } }
    }
    private func apply() {
        guard let o = order, !code.isEmpty, !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            do { let d = try await store.send("orders/\(o.id)/code", "POST", ["code": code]); let n = try JSONDecoder().decode(Order.self, from: d); if order?.id == o.id { order = n; note = "" } } catch { note = error.localizedDescription }
        }
    }
    private func checkout() {
        guard agreed, looked else { note = "Please tick both boxes above first."; return }
        guard let o = order, !opening else { return }
        opening = true
        Task {
            defer { opening = false }
            struct R: Codable { var url: String }
            do { let d = try await store.send("orders/\(o.id)/checkout", "POST", ["agreed": true]); var k = o; k.name = job.name; k.job = job.id; store.keepOrder(k); paying = URL(string: try JSONDecoder().decode(R.self, from: d).url) } catch { note = error.localizedDescription }
        }
    }
}

private struct FigureStage: View {
    @ObservedObject var stage: Stage
    let waiting: Bool, problem: String?
    let again: () -> Void
    var body: some View {
        StageBox(stage: stage, label: "Your figurine in 3D. Drag to turn it, pinch to zoom, or use the buttons.", fits: true) {
            if let problem { VStack(spacing: 14) { Text("The figurine couldn’t be made: \(problem)").font(.geist(15)).foregroundStyle(Ink.signal).multilineTextAlignment(.center); Button("Try again", action: again).buttonStyle(.small()) }.padding(28) }
            else if waiting || !stage.shown { Making(text: "Making your figurine…", value: stage.making ?? (waiting ? 0 : 1), note: "Nothing is ordered yet.") }
        }
    }
}

/// Following an order.
struct OrderPage: View {
    let id: String
    @EnvironmentObject var store: Store
    @State private var order: Order?
    @State private var problem: String?
    @State private var tries = 0
    private let path = ["Ordered and paid", "We check your model by eye", "Being printed", "Shipped"], at = ["paid": 1, "printing": 2, "shipped": 4]
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                if let o = order { page(o) } else if let problem { Text("No order here").title(); Text(problem).muted(); NavigationLink(value: Page.figurines) { Text("Figurines") }.buttonStyle(.big()) } else { Text("Finding your order…").muted() }
            }
            .padding(.horizontal, 16).padding(.top, 8)
        }
        .task {
            while !Task.isCancelled {
                do {
                    let o: Order = try await store.get("orders/\(id)"); order = o; store.keepOrder(o)
                    if ["shipped", "refunded"].contains(o.status) { return }
                    let coming = unpaid(o) && tries < 20; tries += 1; try? await Task.sleep(for: .seconds(coming ? 3 : 60))
                } catch let e as APIError where e.status == 404 { problem = e.message; return } catch { if order == nil { problem = error.localizedDescription }; try? await Task.sleep(for: .seconds(10)) }
            }
        }
    }
    private func unpaid(_ o: Order) -> Bool { ["pricing", "quoted", "failed"].contains(o.status) }
    @ViewBuilder private func page(_ o: Order) -> some View {
        let coming = unpaid(o) && tries < 20
        Text(o.status == "refunded" ? "This order was refunded" : o.status == "shipped" ? "\(o.name) is on the way" : unpaid(o) ? (coming ? "Confirming your payment…" : "This order isn’t paid for yet") : "Thank you. It’s ordered.").title()
        Text("\(o.name), \((Double(o.mm ?? 0) / 10).formatted()) cm figurine\(o.price.map { ", \(dollars($0))" } ?? "")").muted()
        if unpaid(o) {
            if coming { Text("This takes a few seconds.").fine() } else { Text("If you did pay, your receipt is in your email and this page will catch up. Otherwise, nothing was charged.").fine(); if !o.job.isEmpty { NavigationLink(value: Page.figurine(o.job)) { Text("Back to the figurine") }.buttonStyle(.big(.primary)) } }
        } else if o.status == "refunded" { Text("The money goes back to the card you paid with, usually within 5 to 10 days.").muted() }
        else {
            ForEach(Array(path.enumerated()), id: \.offset) { i, t in let n = at[o.status] ?? 0; HStack(spacing: 12) { Image(systemName: i < n ? "checkmark.circle.fill" : i == n ? "circle.dotted" : "circle").foregroundStyle(i < n ? Ink.lime : i == n ? Ink.lamp : Ink.paper3); Text(t).font(.geist(15, i == n ? .semibold : .regular)).foregroundStyle(i <= n ? Ink.paper : Ink.paper3) }.frame(minHeight: 36).accessibilityElement(children: .combine).accessibilityValue(i < n ? "Done" : i == n ? "Now" : "To come") }
            if let t = o.tracking, let u = URL(string: t) { Link("Track the parcel", destination: u).buttonStyle(.big(.primary)) } else { Text("\(lead) We email you when it ships. This page is yours to keep: find it under Figurines on this phone.").fine() }
        }
    }
}

/// The owner's list: check the model, order the print, and say where each one has got to.
struct OwnerOrders: View {
    @EnvironmentObject var store: Store
    @State private var list: [Order]?
    @State private var problem = false
    @State private var paused: Bool?
    @State private var tracking: [String: String] = [:]
    @State private var busy = false
    private let words = ["paid": "Paid. The print isn’t ordered yet", "printing": "Being printed", "shipped": "Shipped", "refunded": "Refunded"]
    private struct P: Codable { var paused: Bool }
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text("Orders").title()
                if problem { Text("Sign in with the owner’s account to see these.").muted() }
                if let list {
                    Text("\(list.filter { $0.status == "paid" }.count) to order from the printer.").muted()
                    if list.isEmpty { Text("No orders yet.").muted() }
                    ForEach(list) { card($0) }
                }
                if let paused { CardBox { Text("Emergency stop").title(20); Tick(title: "Pause new scans for everyone", note: "Leave this off. Storing scans and videos costs you a little each time, so if someone ever floods the site, turn it on to stop new ones. Splats already made still open, and orders still work.", on: paused, enabled: !busy) { pause(!paused) } } }
            }
            .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 32)
        }
        .task { await load() }
    }
    private func load() async {
        struct R: Codable { var orders: [Order] }
        do { let r: R = try await store.get("orders"); list = r.orders } catch { problem = true; return }
        paused = (try? await store.get("pause") as P)?.paused
    }
    private func card(_ o: Order) -> some View {
        CardBox {
            HStack(spacing: 12) { Thumb(url: Store.api("jobs/\(o.job)/pic.jpg")); VStack(alignment: .leading) { Text("\(o.name), \((Double(o.mm ?? 0) / 10).formatted()) cm").title(18); Text("\(words[o.status] ?? o.status) · \(when(o.createdAt ?? 0)) · \(dollars(o.price ?? 0))").font(.geist(14)).foregroundStyle(Ink.paper2) } }
            HStack {
                Button("Download model") { model(o) }.buttonStyle(.small()).disabled(busy)
                NavigationLink(value: Page.splat(o.job)) { Text("See the Splat") }.buttonStyle(.small())
            }
            if let p = o.payment, let u = URL(string: "https://dashboard.stripe.com/payments/\(p)") { Link("Address and payment in Stripe", destination: u).buttonStyle(.small(.ghost)) }
            // paying orders nothing from the printer: each step is the owner's, and its button tells the buyer
            if o.status == "paid" {
                Numbered(1, "Look at the model all round", "Download it, or see the Splat.")
                Numbered(2, "Order the print on the printer’s site", "The model is already there, named “splatify order \(o.id)”. Send it to the address in Stripe.")
                Numbered(3, "Come back and tap the button", "So the buyer’s page says it’s being printed.")
                Button("Mark as being printed") { move(o, "printing") }.buttonStyle(.small(.primary)).disabled(busy)
            }
            if o.status == "printing" {
                Text("When the printer has sent it, add the tracking link if there is one and tap the button. The buyer gets an email.").fine()
                TextField("Tracking link (optional)", text: Binding { tracking[o.id] ?? "" } set: { tracking[o.id] = $0 }).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().field()
                Button("Mark as shipped") { move(o, "shipped") }.buttonStyle(.small(.primary)).disabled(busy)
            }
            if o.next?.contains("refunded") == true {
                DisclosureGroup("Cancel this order") {
                    VStack(alignment: .leading, spacing: 10) {
                        Text("Refund the payment in Stripe first. This button moves no money: it only makes the buyer’s page say the order was refunded.").fine()
                        Button("Mark as refunded") { move(o, "refunded") }.buttonStyle(.small()).disabled(busy)
                    }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 8)
                }.font(.geist(15)).tint(Ink.paper2)
            }
        }
    }
    private func act(_ f: @escaping @MainActor () async throws -> Void) { busy = true; Task { defer { busy = false }; do { try await f() } catch { store.say(error.localizedDescription) } } }
    private func model(_ o: Order) { act { let to = FileManager.default.temporaryDirectory.appendingPathComponent("\(o.name.replacingOccurrences(of: "/", with: "-")).glb"); try await store.raw("orders/\(o.id)/model").write(to: to); share([to]) } }
    private func move(_ o: Order, _ to: String) { act { try await store.send("orders/\(o.id)/status", "POST", ["status": to, "tracking": tracking[o.id] ?? ""]); store.say("Saved"); await load() } }
    private func pause(_ on: Bool) { act { let d = try await store.send("pause", "PUT", ["on": on]); paused = try JSONDecoder().decode(P.self, from: d).paused; store.say(paused == true ? "New scans are paused" : "New scans are open") } }
}

/// The three figurines turning over their picture, as on the site; the picture alone until they're loaded.
private struct Trio: View {
    @ObservedObject var stage: Stage
    var body: some View { WebHolder(engine: stage.engine).opacity(stage.shown ? 1 : 0).animation(.easeOut(duration: 0.4), value: stage.shown).allowsHitTesting(false).accessibilityHidden(true) }
}
