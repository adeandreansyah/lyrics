import SwiftUI

/// A drop of light in the colours of the artwork.
struct Drop: View {
    let theme: Theme
    let size: CGFloat
    var body: some View {
        Circle()
            .fill(RadialGradient(stops: [.init(color: .white, location: 0), .init(color: theme.glowRight.color, location: 0.35),
                                         .init(color: theme.glowLeft.color, location: 0.65), .init(color: theme.glowLeft.color.opacity(0), location: 0.72 / 0.72)],
                                 center: .center, startRadius: 0, endRadius: size / 2))
            .shadow(color: theme.glowLeft.color, radius: 6)
            .frame(width: size, height: size)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// Moves along a curve that bends out to the left.
private struct AlongCurve: ViewModifier, Animatable {
    var progress: CGFloat
    let from: CGPoint
    let to: CGPoint
    let bend: CGFloat
    let scale: @Sendable (CGFloat) -> CGFloat

    nonisolated var animatableData: CGFloat {
        get { progress }
        set { progress = newValue }
    }

    func body(content: Content) -> some View {
        let t = progress, u = 1 - progress
        let via = CGPoint(x: (from.x + to.x) / 2 - bend, y: min(from.y, to.y) + abs(from.y - to.y) * 0.35)
        content.scaleEffect(scale(t))
            .position(x: u * u * from.x + 2 * u * t * via.x + t * t * to.x, y: u * u * from.y + 2 * u * t * via.y + t * t * to.y)
    }
}

/// Everything that is flying, above all other views.
struct FlightsView: View {
    @Environment(GlanceModel.self) private var model

    var body: some View {
        ZStack {
            ForEach(model.flights) { flight in
                FlightView(flight: flight) { model.flights.removeAll { $0.id == flight.id } }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .ignoresSafeArea()
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }
}

private struct FlightView: View {
    @Environment(GlanceModel.self) private var model
    let flight: GlanceModel.Flight
    let finish: () -> Void
    @State private var isMelted = false
    @State private var isBorn = false
    @State private var progress: [CGFloat] = [0, 0, 0, 0]
    @State private var opacity = 1.0

    var body: some View {
        let isSaving = flight.kind == .save
        // Going back, the light lands on the bookmark in the corner of the card.
        let end = isSaving ? CGPoint(x: flight.to.midX, y: flight.to.midY) : CGPoint(x: flight.to.maxX - 20, y: flight.to.minY + 20)
        ZStack {
            if isSaving {
                NoteText(note: flight.note).padding(12)
                    .frame(width: flight.from.width, height: flight.from.height, alignment: .topLeading)
                    .background(Color(white: 0.99), in: .rect(cornerRadius: isMelted ? 60 : 4))
                    .clipped()
                    .scaleEffect(x: isMelted ? 0.12 : 1, y: isMelted ? 0.3 : 1)
                    .blur(radius: isMelted ? 8 : 0)
                    .opacity(isMelted ? 0 : 1)
                    .position(x: flight.from.midX, y: flight.from.midY)
            }
            ForEach(0..<4, id: \.self) { i in
                let size = 1.25 - CGFloat(i) * 0.2
                Drop(theme: model.theme, size: 34)
                    .scaleEffect(isBorn ? 1 : 0.01)
                    .opacity(isBorn ? (1 - Double(i) * 0.22) * opacity : 0)
                    .modifier(AlongCurve(progress: progress[i], from: CGPoint(x: flight.from.midX, y: flight.from.midY), to: end, bend: 90,
                                         scale: { t in isSaving ? size * (1 - 0.55 * t) : size * (0.45 + 0.55 * t) }))
            }
        }
        .task { await fly(isSaving) }
    }

    private func fly(_ isSaving: Bool) async {
        if isSaving {
            withAnimation(.easeIn(duration: 0.36)) { isMelted = true }
            withAnimation(.easeOut(duration: 0.34)) { isBorn = true }
            try? await Task.sleep(for: .milliseconds(340))
        } else {
            withAnimation(.easeOut(duration: 0.12)) { isBorn = true }
        }
        for i in 0..<4 {
            withAnimation(.timingCurve(0.5, 0, 0.3, 1, duration: 0.58).delay(Double(i) * 0.045)) { progress[i] = 1 }
        }
        try? await Task.sleep(for: .milliseconds(560))
        if isSaving { model.landed() }
        try? await Task.sleep(for: .milliseconds(100)) // the last drops are still arriving
        withAnimation(.easeOut(duration: 0.2)) { opacity = 0 }
        try? await Task.sleep(for: .milliseconds(260))
        finish()
    }
}
