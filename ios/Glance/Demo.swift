#if DEBUG
import SwiftUI

/// A made-up song, to look at every screen in the Simulator, where Apple Music does not exist.
/// Run with the launch argument "-demo song" (or loading, saving, explain, slang, settings, access, key).
@MainActor
enum Demo {
    static var name: String? { UserDefaults.standard.string(forKey: "demo") }
    static var isOn: Bool { name != nil }

    static let lyrics = """
    [Verse 1]
    [00:01.00] Spinning all my secrets in a quarter machine
    [00:05.00] You said you'd call, then you left me on read
    [00:09.00] I've been playing it cool, but I'm green with envy
    [00:13.00] Wearing your sweater like it's all in my head

    [Chorus]
    [00:18.00] So long, but don't get it twisted
    [00:22.00] I'm over the moon, but I'm under your spell
    [00:26.00] Midnight laundromat, baby, I missed it
    [00:30.00] The part where you told me that you wished me well
    """

    private static let answers: [(String, [Note])] = [
        ("Semua rahasiaku berputar di mesin cuci koin", []),
        ("Katanya mau nelepon, eh chat-ku cuma dibaca", [Note(phrase: "left me on read", meaning: "Pesan sudah dibaca, tapi sengaja nggak dibalas.")]),
        ("Aku sok santai, padahal iri banget", [Note(phrase: "green with envy", meaning: "Iri setengah mati melihat orang lain.")]),
        ("Pakai sweatermu, seolah semua cuma khayalanku", []),
        ("Selamat tinggal, tapi jangan salah paham", [Note(phrase: "don't get it twisted", meaning: "Jangan salah mengerti maksudku.")]),
        ("Aku bahagia banget, tapi masih terpikat kamu", [Note(phrase: "over the moon", meaning: "Bahagia luar biasa, rasanya seperti melayang.")]),
        ("Laundry tengah malam, sayang, aku melewatkannya", []),
        ("Bagian saat kamu mendoakan yang terbaik untukku", []),
    ]

    static func start(_ model: GlanceModel) {
        let name = name ?? "song"
        if name == "access" { return model.showDemo(screen: .needsAccess) }
        let track = Track(id: "demo", title: "Midnight Laundromat", artist: "The Paper Lanterns", album: "", duration: 200)
        let song = Song(track: track, sections: LyricsParser.sections(from: lyrics))
        let count = name == "loading" ? 3 : answers.count
        let lines = Dictionary(uniqueKeysWithValues: answers.prefix(count).enumerated().map { ($0 + 1, Translation.Line(text: $1.0, notes: $1.1)) })
        let translation = Translation(
            overview: "Seseorang mencuci baju tengah malam sambil mencoba melupakan mantannya. Dia berlagak sudah baik-baik saja, padahal setiap hal kecil masih mengingatkannya pada orang itu.",
            lines: lines)
        let all = answers.flatMap(\.1)
        let saved = ["slang"].contains(name) ? all : []
        model.showDemo(track: track, artwork: artwork(), song: song, translation: translation, translating: name == "loading",
                       row: name == "loading" ? nil : 1,
                       slang: saved.map { Slang(phrase: $0.phrase, meaning: $0.meaning, song: track.name, date: .now) })
        switch name {
        case "slang": model.showsSlang = true
        case "settings": model.showsSettings = true
        case "saving":
            // Saves and removes the same note again and again.
            Task {
                let frame = CGRect(x: 28, y: 560, width: 345, height: 80)
                while !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(2))
                    model.save(all[0], from: frame)
                    try? await Task.sleep(for: .seconds(2))
                    model.remove(all[0].phrase, backTo: frame)
                }
            }
        case "key": model.showDemo(error: .noKey)
        case "explain":
            model.explain([song.rows[1]])
            let answer = Explanation(
                indonesian: "Pesannya sudah dibaca, tapi dia sengaja nggak membalas. Janji mau menelepon ternyata cuma omongan, dan itu yang bikin si penyanyi merasa diabaikan.",
                english: "The message was opened but never answered. The promised call was only words, and that silence is what makes the singer feel ignored.")
            Task {
                try? await Task.sleep(for: .seconds(3)) // like a real answer
                model.showDemo(answer: answer)
            }
        default: break
        }
    }

    private static func artwork() -> UIImage {
        let colors: [String: (UIColor, UIColor)] = [
            "blue": (UIColor(red: 0.16, green: 0.35, blue: 0.78, alpha: 1), UIColor(red: 0.62, green: 0.78, blue: 0.98, alpha: 1)),
            "black": (UIColor(white: 0.06, alpha: 1), UIColor(white: 0.3, alpha: 1)),
        ]
        let (main, second) = colors[UserDefaults.standard.string(forKey: "cover") ?? ""]
            ?? (UIColor(red: 0.89, green: 0.75, blue: 0.24, alpha: 1), UIColor(red: 0.78, green: 0.36, blue: 0.2, alpha: 1))
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: 300, height: 300), format: format).image { context in
            main.setFill()
            context.fill(CGRect(x: 0, y: 0, width: 300, height: 300))
            second.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 90, y: 90, width: 120, height: 120))
        }
    }
}
#endif
