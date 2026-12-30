import XCTest
@testable import Glance

final class GlanceTests: XCTestCase {
    private let track = Track(id: "1", title: "T", artist: "A", album: "", duration: 200)

    func testTimedLyrics() {
        let text = "[ar:Someone]\n[00:01.50] Hello  there\n[00:04.00]\n[01:02.25] Second\n[01:05:50] Third"
        let sections = LyricsParser.sections(from: text)
        XCTAssertEqual(sections.map { $0.lines.map(\.text) }, [["Hello there"], ["Second", "Third"]])
        XCTAssertEqual(sections.flatMap(\.lines).map(\.time), [1.5, 62.25, 65.5])
    }

    func testRepeatedTimesAreSungInOrder() {
        let lines = LyricsParser.sections(from: "[00:10.00][00:30.00]Chorus\n[00:20.00]Verse").flatMap(\.lines)
        XCTAssertEqual(lines.map(\.text), ["Chorus", "Verse", "Chorus"])
    }

    func testPlainLyricsWithHeaders() {
        let sections = LyricsParser.sections(from: "[Verse 1: Somebody]\r\nOne\r\nTwo\r\n\r\n[Chorus]\r\nThree")
        XCTAssertEqual(sections.map(\.title), ["Verse 1", "Chorus"])
        XCTAssertEqual(sections.map(\.lines.count), [2, 1])
        XCTAssertNil(sections[0].lines[0].time)
    }

    func testRepeatedSectionsAreSentOnce() {
        let song = Song(track: track, sections: LyricsParser.sections(from: "A\nB\n\nC\n\nA\nB"))
        XCTAssertEqual(song.unique.map { $0.lines.map(\.id) }, [[1, 2], [3]])
        XCTAssertEqual(song.rows.map(\.line), [1, 2, 3, 1, 2])
        XCTAssertEqual(song.rows.map(\.id), [0, 1, 2, 3, 4])
    }

    func testPlayingLine() {
        let song = Song(track: track, sections: LyricsParser.sections(from: "[00:01.00]A\n[00:05.00]B"))
        XCTAssertNil(song.row(at: 0))
        XCTAssertEqual(song.row(at: 3)?.text, "A")
        XCTAssertEqual(song.row(at: 100)?.text, "B")
    }

    func testEveryUnfinishedAnswerCanBeRead() throws {
        let full = #"{"overview":"Ini, \"lagu\" [sedih] é","expressions":[{"id":1,"phrase":"p","meaning":"m, {x}"}],"lines":[{"id":1,"translation":"Satu"},{"id":2,"translation":"Dua"}]}"#
        let decoder = JSONDecoder()
        for length in 0...full.count {
            if let json = PartialJSON.close(String(full.prefix(length))) {
                XCTAssertNoThrow(try decoder.decode(RawTranslation.self, from: Data(json.utf8)), json)
            }
        }
        let result = try decoder.decode(RawTranslation.self, from: Data(XCTUnwrap(PartialJSON.close(full)).utf8)).arranged
        XCTAssertEqual(result.lines[1], Translation.Line(text: "Satu", notes: [Note(phrase: "p", meaning: "m, {x}")]))
        XCTAssertEqual(result.lines[2]?.text, "Dua")
    }

    func testAccentIsReadableOnEveryCover() {
        for main in [(144, 224, 65), (229, 192, 43), (6, 7, 8), (200, 20, 30), (40, 90, 200), (120, 50, 180), (0, 160, 150), (250, 200, 210), (225, 225, 225)] {
            let color = RGB(r: Double(main.0), g: Double(main.1), b: Double(main.2))
            let theme = Theme(main: color, last: color)
            XCTAssertGreaterThanOrEqual(theme.accent.contrast(theme.paper), 4.5, "\(main)")
            XCTAssertGreaterThanOrEqual(theme.paper.lowest, 236)
        }
    }

    func testCoverColors() throws {
        let yellow: [UInt8] = [226, 190, 60, 255], red: [UInt8] = [200, 40, 40, 255], white: [UInt8] = [255, 255, 255, 255]
        let pixels = Array(repeating: white, count: 500).flatMap { $0 } + Array(repeating: yellow, count: 300).flatMap { $0 } + Array(repeating: red, count: 100).flatMap { $0 }
        let colors = try XCTUnwrap(Theme.mainColors(pixels: pixels))
        XCTAssertEqual(colors.0, RGB(r: 226, g: 190, b: 60))
        XCTAssertEqual(colors.1, RGB(r: 200, g: 40, b: 40))
        XCTAssertNil(Theme.mainColors(pixels: Array(repeating: white, count: 10).flatMap { $0 }))
    }

    func testLyricsMatchTheVersionThatIsPlaying() {
        func entry(_ duration: Double, synced: String?) -> LRCLIB.Entry {
            LRCLIB.Entry(duration: duration, plainLyrics: "x", syncedLyrics: synced)
        }
        let best = LRCLIB.closest([entry(200, synced: nil), entry(203, synced: "[00:01.00]x"), entry(300, synced: "[00:01.00]x")], to: track)
        XCTAssertEqual(best?.duration, 203)
        XCTAssertNil(LRCLIB.closest([entry(300, synced: nil)], to: track))
        XCTAssertEqual(LRCLIB.simple("Song (feat. Someone) - 2011 Remaster"), "Song")
        XCTAssertEqual(LRCLIB.simple("(Everything I Do) I Do It"), "(Everything I Do) I Do It")
    }

    func testStore() {
        let store = Store(folder: .temporaryDirectory.appending(path: UUID().uuidString))
        let value = Translation(overview: "o", lines: [1: .init(text: "t", notes: [])])
        store.save(value, .song, ["a", "b"])
        XCTAssertEqual(store.read(.song, ["a", "b"]), value)
        XCTAssertNil(store.read(.song, ["ab", ""]) as Translation?)
        XCTAssertEqual(store.songCount, 1)
        store.saveSlang([Slang(phrase: "P", meaning: "m", song: "s", date: .now)])
        store.clearSongs()
        XCTAssertEqual(store.songCount, 0)
        XCTAssertEqual(store.readSlang().count, 1)
    }

    func testErrorsAreExplained() {
        let bad = Data(#"{"error":{"message":"API key not valid."}}"#.utf8)
        XCTAssertEqual(Gemini.error(status: 400, body: bad).code, .key)
        XCTAssertEqual(Gemini.error(status: 429, body: Data()).code, .quota)
        XCTAssertEqual(Gemini.error(status: 503, body: Data()).code, .busy)
    }
}
