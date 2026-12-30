import SwiftUI

extension Color {
    static let ink = Color(.sRGB, red: 0.2, green: 0.2, blue: 0.2)
    static let muted = Color(.sRGB, red: 0.4, green: 0.4, blue: 0.4)
    static let icon = Color(.sRGB, red: 45 / 255, green: 38 / 255, blue: 75 / 255)
}

/// System font (SF Pro, as in Figma) that grows with the reader's text size.
struct GlanceFont: ViewModifier {
    @ScaledMetric(relativeTo: .body) private var scale = 1.0
    let size: CGFloat
    let weight: Font.Weight
    let italic: Bool

    func body(content: Content) -> some View {
        let font = Font.system(size: size * scale, weight: weight)
        content.font(italic ? font.italic() : font)
    }
}

extension View {
    func glance(_ size: CGFloat, _ weight: Font.Weight = .regular, italic: Bool = false) -> some View {
        modifier(GlanceFont(size: size, weight: weight, italic: italic))
    }

    /// Figma "Glass": a see-through fill with a bright one-point rim.
    func glass(radius: CGFloat, strength: Double = 1) -> some View {
        let shape = RoundedRectangle(cornerRadius: radius)
        return background {
            shape.fill(LinearGradient(colors: [.white.opacity(0.32 * strength), .white.opacity(0.52 * strength), .white.opacity(0.68 * strength)],
                                      startPoint: .topLeading, endPoint: .bottomTrailing))
                .overlay { shape.strokeBorder(.white.opacity(0.9), lineWidth: 1) }
        }
    }
}

struct TitleText: View {
    @Environment(GlanceModel.self) private var model
    let text: String
    var body: some View {
        Text(text).glance(17, .bold).foregroundStyle(model.theme.accent.color).accessibilityAddTraits(.isHeader)
    }
}

struct ActionButton: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.isEnabled) private var isEnabled
    let title: String
    let action: () -> Void
    var body: some View {
        Button(action: action) {
            Text(title).glance(15, .semibold).foregroundStyle(isEnabled ? .white : Color.muted)
                .padding(.horizontal, 18).padding(.vertical, 12)
                .background(model.theme.accent.color.opacity(isEnabled ? 1 : 0.14), in: .rect(cornerRadius: 10))
        }
        .buttonStyle(.plain)
    }
}

/// The soft light at the bottom ("green-glow-4-soft-mist" in Figma, 486 × 1418).
struct Glow: View {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let theme: Theme
    let isBreathing: Bool
    @State private var height: CGFloat = 1

    var body: some View {
        GeometryReader { space in
            let s = space.size.width / 486
            ZStack {
                swatch(theme.glowCenter, x: -185...671, y: 1148...1814, s, space.size)
                swatch(theme.glowLeft, x: -185...235, y: 1281...1781, s, space.size)
                swatch(theme.glowRight, x: 297...680, y: 1281...1781, s, space.size)
            }
            .blur(radius: 50 * s)
            .opacity(theme.glowStrength)
        }
        .scaleEffect(y: height, anchor: .bottom)
        // Tied to this one value: an endless animation must never reach other views.
        .animation(height == 2 ? .easeInOut(duration: 2.4).repeatForever(autoreverses: true) : .easeOut(duration: 1.2), value: height)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
        .onAppear { breathe(isBreathing) }
        .onChange(of: isBreathing) { _, breathing in breathe(breathing) }
    }

    // While Gemini works, the glow rises and sinks like slow breathing.
    private func breathe(_ breathing: Bool) {
        height = breathing && !reduceMotion ? 2 : 1
    }

    private func swatch(_ color: RGB, x: ClosedRange<CGFloat>, y: ClosedRange<CGFloat>, _ s: CGFloat, _ size: CGSize) -> some View {
        Rectangle().fill(color.color)
            .frame(width: (x.upperBound - x.lowerBound) * s, height: (y.upperBound - y.lowerBound) * s)
            .position(x: (x.lowerBound + x.upperBound) / 2 * s, y: size.height - (1418 - (y.lowerBound + y.upperBound) / 2) * s)
    }
}

struct Skeleton: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let fraction: CGFloat

    var body: some View {
        GeometryReader { space in
            RoundedRectangle(cornerRadius: 6)
                .fill(model.theme.accent.color)
                .frame(width: space.size.width * fraction)
                .phaseAnimator(reduceMotion ? [0.1] : [0.07, 0.16]) { bar, opacity in
                    bar.opacity(opacity)
                } animation: { _ in .easeInOut(duration: 0.9) }
        }
        .frame(height: 18)
        .accessibilityHidden(true)
    }
}
