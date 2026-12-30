import SwiftUI

struct MainCard: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.openURL) private var openURL

    var body: some View {
        switch model.screen {
        case .song: SongView()
        case .needsAccess:
            message("Connect Apple Music",
                    "Glance checks which song is playing in the Music app, then shows its lyrics here. To find them, it sends the song's name to LRCLIB, a free lyrics library.",
                    "Continue") { Task { await model.nowPlaying.askForAccess() } }
        case .denied:
            message("Glance can't see your music",
                    "Allow access to Media & Apple Music in the Settings app, then come back.",
                    "Open Settings") { openURL(URL(string: UIApplication.openSettingsURLString)!) }
        case .nothing:
            message("Nothing is playing", "Play a song in Apple Music, and its lyrics will appear here.", "Open Apple Music") {
                openURL(URL(string: "music://")!)
            }
        case .looking:
            VStack(alignment: .leading, spacing: 0) {
                Panel { SongTitle(); Text("Looking for the lyrics…").glance(15).foregroundStyle(Color.muted) }
                Spacer()
            }
            .padding(4)
        case let .noLyrics(text):
            VStack(spacing: 0) {
                Panel { SongTitle(); Text(text).glance(15); ActionButton(title: "Try again") { model.loadLyrics() } }
                Spacer()
            }
            .padding(4)
        }
    }

    private func message(_ title: String, _ text: String, _ button: String, _ action: @escaping () -> Void) -> some View {
        VStack(spacing: 0) {
            Panel {
                TitleText(text: title)
                Text(text).glance(15).lineSpacing(3)
                ActionButton(title: button, action: action).padding(.top, 4)
            }
            Spacer()
        }
        .padding(4)
    }
}

/// The tinted box at the top of the card ("Overview" in Figma).
struct Panel<Content: View>: View {
    @Environment(GlanceModel.self) private var model
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(16)
            .background(LinearGradient(colors: [model.theme.paper.color.opacity(0.8), .white.opacity(0.8)], startPoint: .top, endPoint: .bottom),
                        in: .rect(cornerRadius: 16))
    }
}

struct SongTitle: View {
    @Environment(GlanceModel.self) private var model

    var body: some View {
        if let track = model.track {
            HStack(spacing: 12) {
                if let artwork = model.artwork {
                    Image(uiImage: artwork).resizable().scaledToFill().frame(width: 44, height: 44).clipShape(.rect(cornerRadius: 6))
                        .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(track.title).glance(16, .semibold).lineLimit(2)
                    Text(track.artist).glance(13).foregroundStyle(Color.muted).lineLimit(1)
                }
            }
            .accessibilityElement(children: .combine)
        }
    }
}

struct SongView: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var isFollowing = true

    var body: some View {
        ScrollViewReader { scroll in
            ScrollView {
                VStack(alignment: .leading, spacing: 24) {
                    Panel {
                        SongTitle()
                        overview
                    }
                    if let song = model.song {
                        VStack(alignment: .leading, spacing: 36) {
                            ForEach(song.sections) { section in
                                VStack(alignment: .leading, spacing: 16) {
                                    if !section.title.isEmpty { TitleText(text: section.title) }
                                    ForEach(section.rows) { LineView(row: $0).id($0.id) }
                                }
                            }
                            Text("Lyrics from LRCLIB").glance(12).foregroundStyle(Color.muted)
                        }
                        .padding(.horizontal, 16)
                    }
                }
                .padding(4)
                .padding(.bottom, 96)
            }
            .scrollIndicators(.hidden)
            .clipShape(.rect(topLeadingRadius: 20, topTrailingRadius: 20))
            // The song leads until the reader scrolls; then the reader does.
            .onScrollPhaseChange { _, phase in if phase == .interacting { isFollowing = false } }
            .onChange(of: model.currentRow) { _, row in if isFollowing { show(row, scroll) } }
            .onChange(of: model.track) { isFollowing = true }
            .overlay(alignment: .bottom) {
                if !isFollowing, model.currentRow != nil {
                    Button {
                        isFollowing = true
                        show(model.currentRow, scroll)
                    } label: {
                        Label("Back to the song", systemImage: "arrow.down").glance(14, .semibold)
                            .foregroundStyle(model.theme.accent.color)
                            .padding(.horizontal, 18).frame(minHeight: 44)
                            .background(.white.opacity(0.92), in: .capsule)
                            .shadow(color: .black.opacity(0.14), radius: 12, y: 4)
                    }
                    .buttonStyle(.plain)
                    .padding(.bottom, 32)
                    .transition(.opacity)
                }
            }
            .animation(.easeInOut(duration: 0.2), value: isFollowing)
        }
    }

    private func show(_ row: Int?, _ scroll: ScrollViewProxy) {
        guard let row, model.explained == nil else { return }
        withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.5)) { scroll.scrollTo(row, anchor: UnitPoint(x: 0.5, y: 0.4)) }
    }

    @ViewBuilder private var overview: some View {
        if let error = model.error {
            let needsKey = error.code == .noKey || error.code == .key
            TitleText(text: error.code == .noKey ? "Connect Gemini" : "Translation failed")
            Text(error.message).glance(15)
            ActionButton(title: needsKey ? "Open settings" : "Try again") {
                if needsKey { model.showsSettings = true } else { model.translate() }
            }
        } else {
            TitleText(text: "Overview")
            if let text = model.translation?.overview, !text.isEmpty {
                Text(text).glance(15).lineSpacing(4).transition(.opacity)
            } else if model.isTranslating {
                Skeleton(fraction: 1)
                Skeleton(fraction: 0.92)
                Skeleton(fraction: 0.6)
            }
        }
    }
}

private struct LineView: View {
    @Environment(GlanceModel.self) private var model
    let row: Row

    var body: some View {
        let line = model.translation?.lines[row.line]
        let isSame = line?.text.lowercased() == row.text.lowercased()
        let isActive = model.currentRow == row.id || model.explained?.rows.contains(row) == true
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 5) {
                if !isSame { Text(row.text).glance(13).foregroundStyle(Color.muted) }
                if let line {
                    Text(line.text).glance(16, .medium).transition(.opacity)
                } else if model.isTranslating {
                    Skeleton(fraction: min(0.95, 0.3 + CGFloat(row.text.count) / 100))
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .contentShape(.rect)
            .onLongPressGesture(minimumDuration: 0.35) {
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                model.explain([row])
            }
            .accessibilityElement(children: .combine)
            .accessibilityHint("Touch and hold to explain this line")
            .accessibilityAction(named: "Explain") { model.explain([row]) }

            ForEach(line?.notes ?? [], id: \.self) { NoteCard(note: $0) }
        }
        .animation(.easeOut(duration: 0.35), value: line)
        .background {
            RoundedRectangle(cornerRadius: 10).fill(model.theme.accent.color.opacity(isActive ? 0.09 : 0)).padding(.vertical, -8).padding(.horizontal, -10)
        }
        .animation(.easeOut(duration: 0.2), value: isActive)
    }
}

struct NoteText: View {
    let note: Note
    var body: some View {
        VStack(alignment: .leading, spacing: 5) {
            Text(note.phrase).glance(13, italic: true).foregroundStyle(Color.muted).padding(.trailing, 28)
            Text(note.meaning).glance(16, .medium)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The Figma annotation box: a hairline stroke and almost no fill.
struct NoteBox: ViewModifier {
    @Environment(\.displayScale) private var displayScale
    func body(content: Content) -> some View {
        content.padding(12).background {
            RoundedRectangle(cornerRadius: 4).fill(.black.opacity(0.01))
                .overlay { RoundedRectangle(cornerRadius: 4).stroke(Color(white: 0.1).opacity(0.13), lineWidth: 0.5) }
        }
    }
}

struct NoteCard: View {
    @Environment(GlanceModel.self) private var model
    let note: Note
    @State private var frame = CGRect.zero
    @State private var opacity = 1.0
    @State private var isLit = false

    var body: some View {
        NoteText(note: note)
            .modifier(NoteBox())
            .overlay(alignment: .topTrailing) {
                SaveButton(isSaved: model.isSaved(note.phrase)) {
                    if model.isSaved(note.phrase) {
                        model.remove(note.phrase, backTo: frame)
                        Task {
                            try? await Task.sleep(for: .milliseconds(700)) // when the light is back
                            withAnimation(.easeOut(duration: 0.1)) { isLit = true } completion: {
                                withAnimation(.easeOut(duration: 0.6)) { isLit = false }
                            }
                        }
                    } else {
                        model.save(note, from: frame)
                        opacity = 0.25
                        withAnimation(.easeIn(duration: 0.9)) { opacity = 1 }
                    }
                }
            }
            .opacity(opacity)
            .shadow(color: model.theme.glowLeft.color.opacity(isLit ? 0.8 : 0), radius: isLit ? 10 : 1)
            .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { frame = $0 }
    }
}

struct SaveButton: View {
    @Environment(GlanceModel.self) private var model
    let isSaved: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Image(isSaved ? "bookmark-filled" : "bookmark")
                .foregroundStyle(isSaved ? model.theme.accent.color : Color.icon.opacity(0.45))
                .frame(width: 44, height: 44)
                .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .offset(x: 2, y: -2)
        .accessibilityLabel(isSaved ? "Remove from My slang" : "Save to My slang")
    }
}
