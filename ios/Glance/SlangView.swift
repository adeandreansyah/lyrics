import SwiftUI

struct SlangView: View {
    @Environment(GlanceModel.self) private var model
    @State private var leaving: Set<String> = []
    /// Cards stay in the list until they have melted away.
    @State private var shown: [Slang] = []

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Panel {
                    HStack(spacing: 8) {
                        Button { withAnimation(.easeInOut(duration: 0.2)) { model.showsSlang = false } } label: {
                            Image("back").foregroundStyle(Color.icon).frame(width: 44, height: 44).contentShape(.rect).padding(-14)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Back to the lyrics")
                        TitleText(text: "My slang")
                        Spacer()
                        if model.slangCount > 0 {
                            Text(model.slangCount == 1 ? "1 saved expression" : "\(model.slangCount) saved expressions")
                                .glance(14).foregroundStyle(Color.muted)
                        }
                    }
                    if shown.isEmpty {
                        Text("Nothing here yet. Save an expression with the bookmark next to its explanation.").glance(15)
                    }
                }
                LazyVStack(spacing: 12) {
                    ForEach(shown) { item in
                        SlangCard(item: item, isLeaving: leaving.contains(item.id)) { remove(item) }
                    }
                }
                .padding(.horizontal, 16)
            }
            .padding(4)
            .padding(.bottom, 48)
        }
        .scrollIndicators(.hidden)
        .clipShape(.rect(topLeadingRadius: 20, topTrailingRadius: 20))
        .onAppear { shown = model.slang }
        .onChange(of: model.slang) { _, slang in
            shown = shown.filter { item in slang.contains(item) || leaving.contains(item.id) }
        }
    }

    private func remove(_ item: Slang) {
        guard !leaving.contains(item.id) else { return }
        leaving.insert(item.id)
        model.remove(item.phrase)
        Task {
            try? await Task.sleep(for: .milliseconds(UIAccessibility.isReduceMotionEnabled ? 0 : 800))
            withAnimation(.easeInOut(duration: 0.26)) { shown.removeAll { $0.id == item.id } }
            leaving.remove(item.id)
        }
    }
}

private struct SlangCard: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    let item: Slang
    let isLeaving: Bool
    let remove: () -> Void

    var body: some View {
        let melts = isLeaving && !reduceMotion
        VStack(alignment: .leading, spacing: 14) {
            NoteText(note: Note(phrase: item.phrase, meaning: item.meaning))
            if !item.song.isEmpty { Text(item.song).glance(13).foregroundStyle(model.theme.accent.color) }
        }
        .modifier(NoteBox())
        .overlay(alignment: .topTrailing) { SaveButton(isSaved: !isLeaving, action: remove) }
        .scaleEffect(x: melts ? 0.3 : 1, y: melts ? 0.5 : 1)
        .blur(radius: melts ? 8 : 0)
        .opacity(isLeaving ? 0 : 1)
        .animation(.easeIn(duration: 0.38), value: isLeaving)
        .overlay {
            // There is no card to go back to here, so the light floats away.
            if melts { ForEach(0..<7, id: \.self) { FloatingDrop(index: $0) } }
        }
        .allowsHitTesting(!isLeaving)
    }
}

private struct FloatingDrop: View {
    @Environment(GlanceModel.self) private var model
    let index: Int
    @State private var isGone = false
    @State private var isBorn = false

    var body: some View {
        let x = CGFloat(index - 3) * 30
        Drop(theme: model.theme, size: 30 - CGFloat(index) * 3)
            .scaleEffect(isGone ? 0.2 : isBorn ? 1.1 : 0.01)
            .opacity(isGone ? 0 : isBorn ? 1 : 0)
            .offset(x: isGone ? x : x * 0.4, y: isGone ? -60 - CGFloat(index * 37 % 60) : 0)
            .onAppear {
                withAnimation(.easeOut(duration: 0.25)) { isBorn = true }
                withAnimation(.easeOut(duration: 0.5 + Double(index) * 0.03).delay(0.25)) { isGone = true }
            }
    }
}
