import Foundation

struct LyricLine: Equatable {
    var text: String
    var time: TimeInterval?
}

struct LyricSection: Equatable {
    var header = ""
    var lines: [LyricLine] = []
    /// "Verse 1: Kendrick Lamar" is shown as "Verse 1".
    var title: String { header.split(separator: ":").first.map { $0.trimmingCharacters(in: .whitespaces) } ?? "" }
}

/// One line on screen. Identical sections share line numbers, so a chorus is translated once.
struct Row: Identifiable, Equatable {
    let id: Int
    let line: Int
    let text: String
    let time: TimeInterval?
}

struct Song: Equatable {
    struct Section: Identifiable, Equatable {
        let id: Int
        let title: String
        let rows: [Row]
    }
    struct PromptSection: Codable, Equatable {
        struct Line: Codable, Equatable { let id: Int; let text: String }
        let header: String
        let lines: [Line]
    }

    let track: Track
    let sections: [Section]
    let unique: [PromptSection]
    let rows: [Row]
    let isTimed: Bool

    init(track: Track, sections lyrics: [LyricSection]) {
        var seen: [[String]: PromptSection] = [:]
        var unique: [PromptSection] = []
        var sections: [Section] = []
        var nextLine = 1
        var nextRow = 0
        for (index, section) in lyrics.enumerated() {
            let key = section.lines.map(\.text)
            if seen[key] == nil {
                let prompt = PromptSection(header: section.header, lines: key.map { text in
                    defer { nextLine += 1 }
                    return PromptSection.Line(id: nextLine, text: text)
                })
                seen[key] = prompt
                unique.append(prompt)
            }
            let known = seen[key]!.lines
            sections.append(Section(id: index, title: section.title, rows: section.lines.enumerated().map { i, line in
                defer { nextRow += 1 }
                return Row(id: nextRow, line: known[i].id, text: line.text, time: line.time)
            }))
        }
        self.track = track
        self.sections = sections
        self.unique = unique
        rows = sections.flatMap(\.rows)
        isTimed = rows.contains { $0.time != nil }
    }

    /// The line being sung, for lyrics with times.
    func row(at time: TimeInterval) -> Row? {
        rows.last { ($0.time ?? .infinity) <= time + 0.2 }
    }
}

enum LyricsParser {
    /// Reads plain lyrics and LRC ("[01:02.30] text"). Empty lines and "[Chorus]" start a new section.
    static func sections(from text: String) -> [LyricSection] {
        var lines: [LyricLine] = []
        for raw in text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: .newlines) {
            var rest = Substring(raw.trimmingCharacters(in: .whitespaces))
            var times: [TimeInterval] = []
            while let match = rest.prefixMatch(of: /\[(\d+):(\d+(?:[.:]\d+)?)\]\s*/) {
                let seconds = Double(match.2.replacingOccurrences(of: ":", with: ".")) ?? 0
                times.append((Double(match.1) ?? 0) * 60 + seconds)
                rest = rest[match.range.upperBound...]
            }
            if times.isEmpty, rest.wholeMatch(of: /\[(ar|al|ti|au|by|offset|re|ve|length|la|id):.*\]/.ignoresCase()) != nil { continue }
            let clean = rest.split(whereSeparator: \.isWhitespace).joined(separator: " ")
            if times.isEmpty { lines.append(LyricLine(text: clean, time: nil)) }
            else { lines += times.map { LyricLine(text: clean, time: $0) } }
        }
        // Some files list one text with several times; put those in the order they are sung.
        if !lines.isEmpty, lines.allSatisfy({ $0.time != nil || $0.text.isEmpty }), lines.contains(where: { $0.time != nil }) {
            lines = lines.filter { $0.time != nil }.enumerated()
                .sorted { ($0.element.time!, $0.offset) < ($1.element.time!, $1.offset) }.map(\.element)
        }

        var sections: [LyricSection] = []
        var current = LyricSection()
        func close() {
            if !current.lines.isEmpty { sections.append(current) }
            current = LyricSection()
        }
        for line in lines {
            if line.text.isEmpty || line.text.allSatisfy({ "♪♫ ".contains($0) }) {
                if !current.lines.isEmpty { close() }
            } else if let header = line.text.wholeMatch(of: /\[(.+)\]/) {
                close()
                current.header = header.1.trimmingCharacters(in: .whitespaces)
            } else {
                current.lines.append(line)
            }
        }
        close()
        return sections
    }
}

struct FoundLyrics: Codable, Equatable {
    var text: String
}

enum LyricsError: Error { case none, instrumental, network }

/// Where lyrics come from. Replace this with a licensed source before publishing the app.
protocol LyricsSource: Sendable {
    func lyrics(for track: Track) async throws -> FoundLyrics
}

/// LRCLIB: a free, community-run lyrics library that needs no key.
struct LRCLIB: LyricsSource {
    struct Entry: Decodable {
        var trackName: String?
        var artistName: String?
        var duration: Double?
        var instrumental: Bool?
        var plainLyrics: String?
        var syncedLyrics: String?

        var best: String? {
            [syncedLyrics, plainLyrics].compactMap { $0 }.first { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        }
    }

    func lyrics(for track: Track) async throws -> FoundLyrics {
        var exact = [URLQueryItem(name: "track_name", value: track.title), URLQueryItem(name: "artist_name", value: track.artist)]
        if !track.album.isEmpty { exact.append(URLQueryItem(name: "album_name", value: track.album)) }
        if track.duration > 0 { exact.append(URLQueryItem(name: "duration", value: String(Int(track.duration.rounded())))) }
        var instrumental = false
        if let entry: Entry = try await get("get", exact) {
            if let text = entry.best { return FoundLyrics(text: text) }
            instrumental = entry.instrumental ?? false
        }
        // Titles differ between libraries ("feat.", "Remastered"), so look more widely too.
        let query = [URLQueryItem(name: "track_name", value: Self.simple(track.title)),
                     URLQueryItem(name: "artist_name", value: track.artist)]
        let entries: [Entry] = try await get("search", query) ?? []
        if let text = Self.closest(entries, to: track)?.best { return FoundLyrics(text: text) }
        throw instrumental ? LyricsError.instrumental : LyricsError.none
    }

    /// The version whose length fits the song, preferring lyrics with times.
    static func closest(_ entries: [Entry], to track: Track) -> Entry? {
        entries
            .filter { $0.best != nil && (track.duration <= 0 || abs(($0.duration ?? 0) - track.duration) <= 8) }
            .min { a, b in
                func score(_ e: Entry) -> Double {
                    (track.duration > 0 ? abs((e.duration ?? 0) - track.duration) : 0) + ((e.syncedLyrics ?? "").isEmpty ? 10 : 0)
                }
                return score(a) < score(b)
            }
    }

    static func simple(_ title: String) -> String {
        let short = title
            .replacing(/\s*[\(\[][^\)\]]*(feat|ft\.|with|remaster|version|deluxe|live|edit|mix)[^\)\]]*[\)\]]/.ignoresCase(), with: "")
            .replacing(/\s+-\s+.*(remaster|version|edit|mix|live).*$/.ignoresCase(), with: "")
            .trimmingCharacters(in: .whitespaces)
        return short.isEmpty ? title : short
    }

    private func get<T: Decodable>(_ path: String, _ query: [URLQueryItem]) async throws -> T? {
        var url = URLComponents(string: "https://lrclib.net/api/\(path)")!
        url.queryItems = query
        // URLComponents leaves "+" alone, but servers read it as a space.
        url.percentEncodedQuery = url.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
        var request = URLRequest(url: url.url!, timeoutInterval: 20)
        request.setValue("Glance-iOS/1.0", forHTTPHeaderField: "User-Agent")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 404 { return nil }
            guard status == 200 else { throw LyricsError.network }
            return try JSONDecoder().decode(T.self, from: data)
        } catch is CancellationError {
            throw CancellationError()
        } catch {
            if Task.isCancelled { throw CancellationError() }
            throw LyricsError.network
        }
    }
}
