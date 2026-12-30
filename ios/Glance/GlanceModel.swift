import SwiftUI

@MainActor
@Observable
final class GlanceModel {
    enum Screen: Equatable { case needsAccess, denied, nothing, looking, noLyrics(String), song }

    struct Explained: Equatable {
        var rows: [Row]
        var answer: Explanation?
        var error: GlanceError?
        var passage: String { rows.map(\.text).joined(separator: "\n") }
    }

    /// A saved or removed expression on its way between its card and the My slang button.
    struct Flight: Identifiable {
        enum Kind { case save, back }
        let id = UUID()
        let kind: Kind
        let note: Note
        let from: CGRect
        let to: CGRect
    }

    private(set) var screen = Screen.nothing
    private(set) var track: Track?
    private(set) var artwork: UIImage?
    private(set) var theme = Theme.standard
    private(set) var song: Song?
    private(set) var translation: Translation?
    private(set) var isTranslating = false
    private(set) var isComplete = false
    private(set) var error: GlanceError?
    private(set) var currentRow: Int?
    private(set) var explained: Explained?
    private(set) var slang: [Slang] = []
    private(set) var slangCount = 0
    private(set) var models: [GeminiModel] = [.standard]
    private(set) var hasKey = false
    private(set) var songCount = 0
    var flights: [Flight] = []
    var chipFrame = CGRect.zero
    var showsSlang = false
    var showsSettings = false

    var language: Language {
        didSet {
            guard language != oldValue else { return }
            defaults.set(language.id, forKey: "language")
            translate()
        }
    }
    var model: GeminiModel {
        didSet {
            guard model != oldValue else { return }
            defaults.set(model.id, forKey: "model")
            defaults.set(model.label, forKey: "modelLabel")
            translate()
        }
    }

    @ObservationIgnored let nowPlaying = NowPlaying()
    @ObservationIgnored private let store: Store
    @ObservationIgnored private let lyrics: any LyricsSource
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private var lyricsTask: Task<Void, Never>?
    @ObservationIgnored private var translateTask: Task<Void, Never>?
    @ObservationIgnored private var explainTask: Task<Void, Never>?
    @ObservationIgnored var isDemo = false

    init(store: Store = Store(), lyrics: any LyricsSource = LRCLIB(), defaults: UserDefaults = .standard) {
        self.store = store
        self.lyrics = lyrics
        self.defaults = defaults
        language = Language.all.first { $0.id == defaults.string(forKey: "language") } ?? Language.all[0]
        model = defaults.string(forKey: "model").map { GeminiModel(id: $0, label: defaults.string(forKey: "modelLabel") ?? $0) } ?? .standard
        slang = store.readSlang()
        slangCount = slang.count
    }

    func start() async {
        #if DEBUG
        if Demo.isOn { return Demo.start(self) }
        #endif
        hasKey = Keychain.read() != nil
        nowPlaying.onChange = { [weak self] in self?.playingChanged($0) }
        nowPlaying.start()
        Task { await loadModels() }
        await followTime()
    }

    // MARK: - The song that is playing

    private func playingChanged(_ state: NowPlaying.State) {
        switch state {
        case .notAsked: screen = .needsAccess
        case .denied: screen = .denied
        case .nothing:
            leaveSong()
            screen = .nothing
        case let .playing(track, artwork):
            if track == self.track { // the same song, now with its artwork
                if let artwork { show(artwork) }
                return
            }
            leaveSong()
            self.track = track
            self.artwork = artwork
            withAnimation(.easeInOut(duration: 0.6)) { theme = Theme(artwork: artwork) }
            loadLyrics()
        }
    }

    private func show(_ artwork: UIImage) {
        self.artwork = artwork
        withAnimation(.easeInOut(duration: 0.6)) { theme = Theme(artwork: artwork) }
    }

    private func leaveSong() {
        [lyricsTask, translateTask, explainTask].forEach { $0?.cancel() }
        track = nil
        artwork = nil
        song = nil
        translation = nil
        isTranslating = false
        isComplete = false
        error = nil
        currentRow = nil
        explained = nil
    }

    func loadLyrics() {
        guard let track else { return }
        screen = .looking
        lyricsTask?.cancel()
        lyricsTask = Task {
            let key = [track.title, track.artist, track.album]
            do {
                let found: FoundLyrics
                if let saved: FoundLyrics = store.read(.lyrics, key) {
                    found = saved
                } else {
                    try await Task.sleep(for: .milliseconds(500)) // skipping through songs should not ask for each one
                    found = try await lyrics.lyrics(for: track)
                    store.save(found, .lyrics, key)
                }
                try Task.checkCancellation()
                let song = Song(track: track, sections: LyricsParser.sections(from: found.text))
                guard !song.rows.isEmpty else { throw LyricsError.none }
                self.song = song
                screen = .song
                translate()
            } catch is CancellationError {
            } catch LyricsError.instrumental {
                screen = .noLyrics("This one is instrumental. Just enjoy the music.")
            } catch LyricsError.network {
                screen = .noLyrics("Could not look up the lyrics. Check your connection and try again.")
            } catch {
                screen = .noLyrics("No lyrics found for this song yet.")
            }
        }
    }

    /// Keeps the line being sung up to date, for lyrics with times.
    private func followTime() async {
        while !Task.isCancelled {
            let isFollowing = song?.isTimed == true && nowPlaying.isPlaying
            if isFollowing {
                let row = song?.row(at: nowPlaying.time)?.id
                if row != currentRow { currentRow = row }
            }
            // Reading along should not end with a dark screen.
            if UIApplication.shared.isIdleTimerDisabled != isFollowing { UIApplication.shared.isIdleTimerDisabled = isFollowing }
            try? await Task.sleep(for: .milliseconds(200))
        }
    }

    // MARK: - Translation

    private func promptText(_ song: Song) -> String { Prompts.song(song.track.name, song.unique) }

    func translate(fresh: Bool = false) {
        guard let song, !isDemo else { return }
        translateTask?.cancel()
        translation = nil
        error = nil
        isComplete = false
        let parts = [model.id, language.id, promptText(song)]
        if !fresh, let saved: Translation = store.read(.song, parts) {
            translation = saved
            isTranslating = false
            isComplete = true
            return
        }
        guard let key = Keychain.read() else {
            hasKey = false
            isTranslating = false
            error = .noKey
            return
        }
        isTranslating = true
        translateTask = Task {
            do {
                let result = try await Gemini(key: key).translate(song.track.name, song.unique, into: language, model: model.id) { [weak self] partial in
                    guard let self, self.song == song, self.isTranslating, !Task.isCancelled else { return }
                    self.translation = partial
                }
                try Task.checkCancellation()
                translation = result
                isTranslating = false
                isComplete = true
                store.save(result, .song, parts)
            } catch {
                guard !Task.isCancelled else { return }
                isTranslating = false
                translation = nil
                self.error = error as? GlanceError ?? .format
            }
        }
    }

    var copyText: String {
        guard let song else { return "" }
        return song.sections.map { section in
            ([section.title].filter { !$0.isEmpty } + section.rows.map { translation?.lines[$0.line]?.text ?? $0.text }).joined(separator: "\n")
        }.joined(separator: "\n\n")
    }

    // MARK: - Explanations

    func explain(_ rows: [Row]) {
        guard let song else { return }
        explainTask?.cancel()
        var request = Explained(rows: rows)
        let parts = [model.id, promptText(song), request.passage]
        let key = Keychain.read()
        if !isDemo {
            request.answer = store.read(.explanation, parts)
            if request.answer == nil, key == nil { request.error = .noKey }
        }
        withAnimation(.spring(duration: 0.35)) { explained = request }
        guard !isDemo, request.answer == nil, let key else { return }
        explainTask = Task {
            do {
                let answer = try await Gemini(key: key).explain(request.passage, song: song.track.name, song.unique, model: model.id)
                store.save(answer, .explanation, parts)
                try Task.checkCancellation()
                withAnimation { explained?.answer = answer }
            } catch {
                if !Task.isCancelled { explained?.error = error as? GlanceError ?? .format }
            }
        }
    }

    var nextRowToExplain: Row? {
        guard let song, let last = explained?.rows.last, last.id + 1 < song.rows.count, (explained?.rows.count ?? 0) < 6 else { return nil }
        return song.rows[last.id + 1]
    }

    func closeExplanation() {
        explainTask?.cancel()
        withAnimation(.easeOut(duration: 0.2)) { explained = nil }
    }

    // MARK: - My slang

    func isSaved(_ phrase: String) -> Bool { slang.contains { $0.id == phrase.lowercased() } }

    func save(_ note: Note, from frame: CGRect) {
        guard !isSaved(note.phrase) else { return }
        slang.insert(Slang(phrase: note.phrase, meaning: note.meaning, song: track?.name ?? "", date: .now), at: 0)
        if !isDemo { store.saveSlang(slang) }
        if UIAccessibility.isReduceMotionEnabled || frame == .zero { landed() } else {
            flights.append(Flight(kind: .save, note: note, from: frame, to: chipFrame)) // the number goes up when the light arrives
        }
    }

    func landed() {
        withAnimation(.snappy) { slangCount = slang.count }
        UIImpactFeedbackGenerator(style: .soft).impactOccurred()
    }

    func remove(_ phrase: String, backTo frame: CGRect? = nil) {
        guard let item = slang.first(where: { $0.id == phrase.lowercased() }) else { return }
        slang.removeAll { $0.id == item.id }
        if !isDemo { store.saveSlang(slang) }
        withAnimation(.snappy) { slangCount = slang.count }
        if let frame, frame != .zero, !UIAccessibility.isReduceMotionEnabled {
            flights.append(Flight(kind: .back, note: Note(phrase: item.phrase, meaning: item.meaning), from: chipFrame, to: frame))
        }
    }

    // MARK: - Settings

    func saveKey(_ key: String) async throws {
        let list = try await Gemini(key: key).models()
        guard Keychain.save(key) else {
            throw GlanceError(code: .key, message: "The key could not be saved on this iPhone. Try again.")
        }
        hasKey = true
        if !list.isEmpty { models = list }
        if song != nil, translation == nil { translate() }
    }

    func removeKey() {
        Keychain.remove()
        hasKey = false
        models = [.standard]
    }

    private func loadModels() async {
        guard let key = Keychain.read(), let list = try? await Gemini(key: key).models(), !list.isEmpty else { return }
        models = list
    }

    func refreshSongCount() { songCount = store.songCount }

    func clearSongs() {
        store.clearSongs()
        refreshSongCount()
    }

    #if DEBUG
    func showDemo(track: Track, artwork: UIImage?, song: Song, translation: Translation?, translating: Bool, row: Int?, slang: [Slang]) {
        isDemo = true
        self.track = track
        self.artwork = artwork
        self.song = song
        self.translation = translation
        self.slang = slang
        theme = Theme(artwork: artwork)
        slangCount = slang.count
        isTranslating = translating
        isComplete = !translating
        currentRow = row
        hasKey = true
        screen = .song
    }

    func showDemo(answer: Explanation) { withAnimation { explained?.answer = answer } }
    func showDemo(screen: Screen) { isDemo = true; self.screen = screen }
    func showDemo(error: GlanceError) { translation = nil; self.error = error }
    #endif
}
