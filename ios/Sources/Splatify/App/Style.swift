import CoreText
import SwiftUI

/// The site's look (public/css/app.css): the same colours, type and shapes.
enum Ink {
    static let bg = Color(hex: 0x0b0a09), card = Color(hex: 0x141210), raised = Color(hex: 0x1c1916), track = Color(hex: 0x27231f)
    static let paper = Color(hex: 0xf3ece2), paper2 = Color(hex: 0xbdb4a7), paper3 = Color(hex: 0x8e867b)
    static let lime = Color(hex: 0xc6f24e), limeInk = Color(hex: 0x1e2a00), lamp = Color(hex: 0xf5a524), signal = Color(hex: 0xff7558)
    static let line = paper.opacity(0.09), lineStrong = paper.opacity(0.16)
}

extension Color {
    init(hex: UInt32) { self.init(red: Double(hex >> 16 & 255) / 255, green: Double(hex >> 8 & 255) / 255, blue: Double(hex & 255) / 255) }
}

extension Font {
    static func geist(_ size: CGFloat, _ weight: Font.Weight = .regular, relativeTo style: Font.TextStyle = .body) -> Font { .custom("Geist", size: size, relativeTo: style).weight(weight) }
    static func mono(_ size: CGFloat, _ weight: Font.Weight = .regular) -> Font { .custom("Geist Mono", size: size, relativeTo: .caption).weight(weight) }
    static func registerGeist() {
        for f in ["geist", "geistmono"] { if let u = Bundle.app.url(forResource: f, withExtension: "ttf") { CTFontManagerRegisterFontsForURL(u as CFURL, .process, nil) } }
    }
}

struct BigButton: ButtonStyle {
    enum Kind { case primary, plain, ghost, danger }
    var kind: Kind = .plain
    var tall = true
    @Environment(\.isEnabled) private var enabled
    func makeBody(configuration c: Configuration) -> some View {
        c.label.font(.geist(tall ? 16 : 15, .semibold)).multilineTextAlignment(.center)
            .foregroundStyle(kind == .primary ? Ink.limeInk : kind == .danger ? Ink.signal : kind == .ghost ? Ink.paper2 : Ink.paper)
            .padding(.horizontal, 18).padding(.vertical, 8)
            .frame(maxWidth: tall ? .infinity : nil, minHeight: tall ? 54 : 44)
            .background(kind == .primary ? Ink.lime : kind == .danger ? Ink.signal.opacity(0.14) : kind == .ghost ? .clear : Ink.raised, in: Capsule())
            .overlay(Capsule().stroke(kind == .plain ? Ink.lineStrong : .clear, lineWidth: 1))
            .contentShape(Capsule())
            .opacity(enabled ? 1 : 0.45).scaleEffect(c.isPressed ? 0.97 : 1).animation(.easeOut(duration: 0.15), value: c.isPressed)
    }
}
extension ButtonStyle where Self == BigButton {
    static func big(_ k: BigButton.Kind = .plain) -> BigButton { .init(kind: k) }
    static func small(_ k: BigButton.Kind = .plain) -> BigButton { .init(kind: k, tall: false) }
}

struct CardBox<C: View>: View {
    @ViewBuilder var content: C
    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .frame(maxWidth: .infinity, alignment: .leading).padding(16)
            .background(Ink.card, in: RoundedRectangle(cornerRadius: 22)).overlay(RoundedRectangle(cornerRadius: 22).stroke(Ink.line, lineWidth: 1))
    }
}

struct Callout: View {
    enum Kind { case plain, warn, bad }
    let text: Text
    var kind: Kind = .plain
    init(_ t: Text, kind: Kind = .plain) { text = t; self.kind = kind }
    init(_ s: String, kind: Kind = .plain) { text = Text(s); self.kind = kind }
    var body: some View {
        text.font(.geist(14)).foregroundStyle(kind == .plain ? Ink.paper2 : Ink.paper).frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 16).padding(.vertical, 12)
            .background(kind == .bad ? Ink.signal.opacity(0.14) : kind == .warn ? Ink.lamp.opacity(0.14) : Ink.raised, in: RoundedRectangle(cornerRadius: 10))
    }
}

struct Meter: View {
    let value: Double
    var body: some View {
        GeometryReader { g in
            Capsule().fill(Ink.track).overlay(alignment: .leading) { Capsule().fill(Ink.lime).frame(width: max(0, min(1, value)) * g.size.width).animation(.easeOut(duration: 0.6), value: value) }
        }
        .frame(height: 8).accessibilityElement().accessibilityLabel("Progress").accessibilityValue("\(Int(value * 100)) percent")
    }
}

/// A row that leads somewhere: icon, a bold line and a plain one, and an arrow.
struct NavRow: View {
    var icon: String?
    var picture: URL?
    let title: String
    var detail: String?
    var body: some View {
        HStack(spacing: 12) {
            if let icon { Image(systemName: icon).font(.system(size: 18, weight: .medium)).foregroundStyle(Ink.lime).frame(width: 40, height: 40).background(Ink.lime.opacity(0.14), in: RoundedRectangle(cornerRadius: 10)) }
            if let picture { Thumb(url: picture) }
            VStack(alignment: .leading, spacing: 3) {
                Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper)
                if let detail { Text(detail).font(.geist(14)).foregroundStyle(Ink.paper2) }
            }
            .multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
            Image(systemName: "chevron.right").font(.system(size: 13, weight: .semibold)).foregroundStyle(Ink.paper3)
        }
        .padding(12).background(Ink.card, in: RoundedRectangle(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Ink.line, lineWidth: 1)).contentShape(Rectangle())
    }
}

struct Thumb: View {
    let url: URL?
    var size: CGFloat = 52
    var body: some View {
        AsyncImage(url: url) { $0.resizable().scaledToFill() } placeholder: { Ink.track }
            .frame(width: size, height: size).clipShape(RoundedRectangle(cornerRadius: 5)).accessibilityHidden(true)
    }
}

/// A choice from a few, each with its time and a note (the site's .method-opt).
struct OptionRow: View {
    let title: String
    var side = ""
    var note = ""
    let on: Bool
    var enabled = true
    let pick: () -> Void
    var body: some View {
        Button(action: pick) {
            VStack(alignment: .leading, spacing: 4) {
                HStack { Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Spacer(); Text(side).font(.mono(12)).foregroundStyle(Ink.paper2) }
                if !note.isEmpty { Text(note).font(.geist(14)).foregroundStyle(Ink.paper2).multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading) }
            }
            .padding(12).background(on ? Ink.lime.opacity(0.14) : Ink.raised, in: RoundedRectangle(cornerRadius: 10))
            .overlay(RoundedRectangle(cornerRadius: 10).stroke(on ? Ink.lime : Ink.line, lineWidth: 1.5)).contentShape(Rectangle())
        }
        .buttonStyle(.plain).disabled(!enabled).opacity(enabled ? 1 : 0.7).accessibilityAddTraits(on ? .isSelected : [])
    }
}

struct SwitchRow: View {
    let title: String
    let note: String
    @Binding var on: Bool
    var body: some View {
        Toggle(isOn: $on) {
            VStack(alignment: .leading, spacing: 4) { Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper); Text(note).font(.geist(14)).foregroundStyle(Ink.paper2) }
        }
        .tint(Ink.lime).padding(12).background(Ink.raised, in: RoundedRectangle(cornerRadius: 10)).overlay(RoundedRectangle(cornerRadius: 10).stroke(Ink.line, lineWidth: 1))
    }
}

extension View {
    func fine() -> some View { font(.geist(13)).foregroundStyle(Ink.paper3).frame(maxWidth: .infinity, alignment: .leading) }
    func muted() -> some View { font(.geist(15)).foregroundStyle(Ink.paper2).frame(maxWidth: .infinity, alignment: .leading) }
    func title(_ size: CGFloat = 26) -> some View { font(.geist(size, .semibold, relativeTo: .title)).tracking(-0.03 * size).foregroundStyle(Ink.paper).accessibilityAddTraits(.isHeader) }
    /// A bottom sheet as on the site: a heading, a round close button, and what's in it.
    func sheetLook() -> some View { scrollIndicators(.hidden).scrollBounceBehavior(.basedOnSize).background(Ink.card.ignoresSafeArea()).presentationBackground(Ink.card).presentationCornerRadius(26).preferredColorScheme(.dark) }
}

struct SheetHead: View {
    let title: String
    var small = false
    let close: () -> Void
    var body: some View {
        HStack {
            Text(title).title(small ? 14 : 22).foregroundStyle(small ? Ink.paper2 : Ink.paper); Spacer()
            Button(action: close) { Image(systemName: "xmark").font(.system(size: 14, weight: .semibold)).foregroundStyle(Ink.paper).frame(width: 44, height: 44).background(Ink.raised, in: Circle()) }.accessibilityLabel("Close")
        }
    }
}

/// Screens open out of what was tapped, and fold back into it (iOS 18's zoom; a plain push or slide before that).
private struct GrowthKey: EnvironmentKey { static let defaultValue: Namespace.ID? = nil }
extension EnvironmentValues { var growth: Namespace.ID? { get { self[GrowthKey.self] } set { self[GrowthKey.self] = newValue } } }
private struct Growth<ID: Hashable>: ViewModifier {
    let id: ID
    @Environment(\.growth) private var space
    func body(content: Content) -> some View {
        if #available(iOS 18.0, *), let space {
            content.matchedTransitionSource(id: id, in: space)
        } else { content }
    }
}
extension View {
    func opens(_ id: some Hashable) -> some View { modifier(Growth(id: id)) }
    @ViewBuilder func opened(by id: some Hashable, in space: Namespace.ID) -> some View { if #available(iOS 18.0, *) { navigationTransition(.zoom(sourceID: id, in: space)) } else { self } }
    /// The nth thing in a drop-down: it drops out from under the heading, each a moment after the one above.
    func drops(_ n: Int, _ on: Bool = true) -> some View { modifier(Drop(n: n, on: on)) }
}
private struct Drop: ViewModifier {
    let n: Int, on: Bool
    @State private var down = false
    @Environment(\.accessibilityReduceMotion) private var still
    func body(content: Content) -> some View {
        let up = on && !down
        content.offset(y: up && !still ? -min(96, 40 + 14 * CGFloat(n)) : 0).opacity(up ? 0 : 1).zIndex(Double(-n))
            .onAppear { withAnimation(.spring(duration: 0.42, bounce: 0.16).delay(0.03 * Double(min(n, 12)))) { down = true } }
    }
}

/// A drop-down's heading: its name, what's in it, an arrow at the far edge that turns over, and a line its contents come out from under.
struct DropHead: View {
    let title: String
    var side = ""
    let open: Bool
    var line = true
    let flip: () -> Void
    var body: some View {
        Button(action: flip) {
            HStack(spacing: 8) {
                Text(title).font(.geist(16, .semibold)).foregroundStyle(Ink.paper)
                Text(side).font(.geist(14)).monospacedDigit().foregroundStyle(Ink.paper3).lineLimit(1)
                Spacer(); Image(systemName: "chevron.down").font(.system(size: 14, weight: .semibold)).foregroundStyle(Ink.paper2).rotationEffect(.degrees(open ? -180 : 0))
            }
            .padding(.horizontal, 4).frame(minHeight: 52).overlay(alignment: .bottom) { Rectangle().fill(line ? Ink.lineStrong : .clear).frame(height: 1) }.contentShape(Rectangle())
        }
        .buttonStyle(.plain).accessibilityValue(open ? "Open" : "Folded")
    }
}

extension Bundle {
    /// Where the fonts, the icon and the engine are: xtool builds a package, Xcode (project.yml) an app.
    static var app: Bundle {
        #if SWIFT_PACKAGE
        .module
        #else
        .main
        #endif
    }
}
