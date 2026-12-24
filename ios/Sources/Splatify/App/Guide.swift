import SwiftUI

private struct Points: View {
    let items: [(String, String)]
    init(_ i: [(String, String)]) { items = i }
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            ForEach(items, id: \.0) { b, t in
                HStack(alignment: .firstTextBaseline, spacing: 10) { Circle().fill(Ink.lime).frame(width: 6, height: 6).offset(y: -2); (Text(b).fontWeight(.semibold).foregroundStyle(Ink.paper) + Text(" " + t).foregroundStyle(Ink.paper2)).font(.geist(16)) }.accessibilityElement(children: .combine)
            }
        }
    }
}

/// The short tour for someone new: five cards before their first scan (js/guide.js).
struct TourSheet: View {
    @EnvironmentObject var store: Store
    @AppStorage("toured") private var toured = false
    @State private var i = 0
    @State private var ahead = true
    private let titles = ["Film it, and it turns 3D", "Get ready to film", "Walk three slow laps", "Choose where it’s made", "Then let it work"]
    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            SheetHead(title: "\(i + 1) of 5", small: true) { toured = true; store.sheet = nil }
            ScrollView { VStack(alignment: .leading, spacing: 14) { Text(titles[i]).title(26); card }.frame(maxWidth: .infinity, alignment: .leading) }.id(i).transition(.push(from: ahead ? .trailing : .leading))
            HStack {
                Button(i == 0 ? "Skip the tour" : "Back") { if i == 0 { start() } else { turn(-1) } }.buttonStyle(.big())
                Button(i == 4 ? "Start a scan" : "Next") { if i == 4 { start() } else { turn(1) } }.buttonStyle(.big(.primary))
            }
        }
        .padding(20).sheetLook().interactiveDismissDisabled(false)
    }
    private func turn(_ d: Int) { ahead = d > 0; withAnimation(.spring(duration: 0.42, bounce: 0.08)) { i += d } }
    private func start() { toured = true; store.sheet = .new }
    @ViewBuilder private var card: some View {
        switch i {
        case 0:
            Text("You film someone or something for about a minute. splatify turns the video into a splat: a 3D picture you can spin, share and make a model from.").font(.geist(16)).foregroundStyle(Ink.paper)
            Text("It’s made on your own phone or computer. The first one takes some patience; this tour takes a minute.").muted()
        case 1:
            Points([("They stand still, you walk.", "Feet planted, looking straight ahead the whole time. If they turn to follow you, their face comes out blurred."), ("Arms a little away from the body.", "A hand’s width is enough."), ("Room to walk all the way round,", "about two big steps from them."), ("Even light, and a busy background.", "Outdoors in shade, or a room with furniture. Not a blank wall.")])
        case 2:
            Laps()
            Text("Keep all of them in the picture, head to toe, and walk about half as fast as feels natural.").font(.geist(16)).foregroundStyle(Ink.paper)
            Text("The high lap matters most for people: it’s the only one that sees the top of the head.").muted()
        case 3:
            Points([("On a computer: best for people.", "Faces come out sharper. Film on your phone, choose Another device, and open the link on a computer with Chrome or Edge."), ("On this phone: easiest.", "Good for things. Keep splatify open with the screen on until it’s done.")])
            Text("Not sure? Leave the choices as they are.").muted()
        default:
            Numbered(1, "It sends pictures from your video", "A minute or two.")
            Numbered(2, "It makes the splat", "Usually 10 to 30 minutes, depending on the device. You can watch.")
            Numbered(3, "Spin it round", "Check the face, the back and the top.")
            Numbered(4, "If you love it", "Order it as a figurine.")
            Text("Came out rough? Film again, slower: walking too fast is what blurs it.").muted()
        }
    }
}

struct FilmingGuide: View {
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                SheetHead(title: "Filming guide", small: true) { dismiss() }
                Text("How to film someone well").title(26)
                Laps()
                Points([("They stand still, you walk.", "Feet planted, looking straight ahead the whole time."), ("Arms a little away from the body", "so hands don’t blend into the jacket or waist."), ("Walk three slow laps:", "eye level, high above their head tilted down, and low tilted up."), ("Even light and a busy background.", "Shade outdoors or a furnished room, not a blank wall.")])
                Button("Got it") { dismiss() }.buttonStyle(.big(.primary))
            }
            .padding(20)
        }
        .sheetLook()
    }
}
