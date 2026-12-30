import SwiftUI

/// The deeper explanation of the lines the reader picked.
struct ExplanationView: View {
    @Environment(GlanceModel.self) private var model
    @State private var frame = CGRect.zero
    @State private var last: GlanceModel.Explained?

    var body: some View {
        ZStack(alignment: .bottom) {
            Color.black.opacity(0.06).ignoresSafeArea().contentShape(.rect)
                .onTapGesture { model.closeExplanation() }
                .accessibilityHidden(true)
            if let explained = model.explained ?? last {
                ViewThatFits(in: .vertical) {
                    content(explained)
                    ScrollView { content(explained) }
                }
                .frame(maxHeight: 520, alignment: .bottom)
                .fixedSize(horizontal: false, vertical: false)
                .padding(.horizontal, 12)
                .padding(.bottom, 8)
            }
        }
        .transition(.opacity.combined(with: .offset(y: 24)))
        .onAppear { last = model.explained }
        .accessibilityAddTraits(.isModal)
        .accessibilityAction(.escape) { model.closeExplanation() }
    }

    private func content(_ explained: GlanceModel.Explained) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top, spacing: 0) {
                Text(explained.passage).glance(13, italic: true).foregroundStyle(Color.muted).lineLimit(6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                if let answer = explained.answer {
                    let phrase = explained.rows.map(\.text).joined(separator: " / ")
                    SaveButton(isSaved: model.isSaved(phrase)) {
                        if model.isSaved(phrase) { model.remove(phrase, backTo: frame) }
                        else { model.save(Note(phrase: phrase, meaning: answer.indonesian), from: frame) }
                    }
                    .padding(.vertical, -12)
                }
                Button { model.closeExplanation() } label: {
                    Image("close").foregroundStyle(Color.icon).frame(width: 44, height: 44).contentShape(.rect)
                }
                .buttonStyle(.plain)
                .padding(.vertical, -14).padding(.trailing, -14)
                .accessibilityLabel("Close")
            }
            if let answer = explained.answer {
                part("Bahasa Indonesia", answer.indonesian, "id")
                part("English", answer.english, "en")
                HStack {
                    Text("Explained by Gemini").glance(13).foregroundStyle(Color.muted)
                    Spacer()
                    if let next = model.nextRowToExplain {
                        Button("Include next line") { model.explain(explained.rows + [next]) }
                            .glance(14, .semibold).foregroundStyle(model.theme.accent.color)
                            .frame(minHeight: 44).padding(.vertical, -12)
                    }
                }
            } else if let error = explained.error {
                Text(error.message).glance(15)
                ActionButton(title: error.code == .noKey || error.code == .key ? "Open settings" : "Try again") {
                    if error.code == .noKey || error.code == .key {
                        model.closeExplanation()
                        model.showsSettings = true
                    } else { model.explain(explained.rows) }
                }
            } else {
                ForEach([1, 0.92, 0.75, 0.6], id: \.self) { Skeleton(fraction: $0) }
            }
        }
        .padding(18)
        .background(.white.opacity(0.95), in: .rect(cornerRadius: 18))
        .shadow(color: .black.opacity(0.16), radius: 24, y: 10)
        .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame = $0 }
    }

    private func part(_ title: String, _ text: String, _ language: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).glance(14, .bold).foregroundStyle(model.theme.accent.color)
            Text(text).glance(15).lineSpacing(3).environment(\.locale, Locale(identifier: language))
        }
    }
}
