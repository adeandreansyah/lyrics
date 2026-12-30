import CryptoKit
import Foundation
import Security

struct Slang: Codable, Equatable, Identifiable {
    var phrase: String
    var meaning: String
    var song: String
    var date: Date
    var id: String { phrase.lowercased() }
}

/// What Glance keeps on this iPhone: lyrics and answers, so a song opened again is instant
/// and works offline, and the expressions the user collected.
struct Store {
    enum Kind: String { case lyrics, song, explanation }

    private static let limit = 600
    private static let version = 1 // raise when prompts change, so old answers are not reused
    private let answers: URL
    private let slangFile: URL

    init(folder: URL = .applicationSupportDirectory.appending(path: "Glance")) {
        answers = folder.appending(path: "answers")
        slangFile = folder.appending(path: "slang.json")
        try? FileManager.default.createDirectory(at: answers, withIntermediateDirectories: true)
    }

    private func file(_ kind: Kind, _ parts: [String]) -> URL {
        let text = parts.map { "\($0.utf8.count):\($0)" }.joined()
        let digest = SHA256.hash(data: Data("\(Self.version)\(text)".utf8)).map { String(format: "%02x", $0) }.joined()
        return answers.appending(path: "\(kind.rawValue)-\(digest).json")
    }

    func read<T: Decodable>(_ kind: Kind, _ parts: [String]) -> T? {
        (try? Data(contentsOf: file(kind, parts))).flatMap { try? JSONDecoder().decode(T.self, from: $0) }
    }

    func save(_ value: some Encodable, _ kind: Kind, _ parts: [String]) {
        try? JSONEncoder().encode(value).write(to: file(kind, parts), options: .atomic)
        let files = savedFiles()
        guard files.count > Self.limit else { return }
        func date(_ url: URL) -> Date {
            (try? url.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate ?? .distantPast
        }
        for url in files.sorted(by: { date($0) < date($1) }).prefix(files.count - Self.limit) {
            try? FileManager.default.removeItem(at: url)
        }
    }

    private func savedFiles() -> [URL] {
        (try? FileManager.default.contentsOfDirectory(at: answers, includingPropertiesForKeys: [.contentModificationDateKey])) ?? []
    }

    var songCount: Int { savedFiles().filter { $0.lastPathComponent.hasPrefix(Kind.song.rawValue) }.count }

    func clearSongs() {
        savedFiles().forEach { try? FileManager.default.removeItem(at: $0) }
    }

    func readSlang() -> [Slang] {
        (try? Data(contentsOf: slangFile)).flatMap { try? JSONDecoder().decode([Slang].self, from: $0) } ?? []
    }

    func saveSlang(_ slang: [Slang]) {
        try? JSONEncoder().encode(slang).write(to: slangFile, options: .atomic)
    }
}

/// The Gemini key lives in the Keychain, only on this device.
enum Keychain {
    private static let query: [CFString: Any] = [
        kSecClass: kSecClassGenericPassword, kSecAttrService: "Glance", kSecAttrAccount: "gemini-api-key",
    ]

    static func read() -> String? {
        var result: CFTypeRef?
        let status = SecItemCopyMatching(query.merging([kSecReturnData: true]) { $1 } as CFDictionary, &result)
        guard status == errSecSuccess, let data = result as? Data else { return nil }
        return String(data: data, encoding: .utf8)
    }

    @discardableResult
    static func save(_ key: String) -> Bool {
        remove()
        let item = query.merging([kSecValueData: Data(key.utf8), kSecAttrAccessible: kSecAttrAccessibleWhenUnlockedThisDeviceOnly]) { $1 }
        return SecItemAdd(item as CFDictionary, nil) == errSecSuccess
    }

    static func remove() { SecItemDelete(query as CFDictionary) }
}
