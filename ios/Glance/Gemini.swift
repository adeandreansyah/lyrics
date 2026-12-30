import Foundation

struct GlanceError: Error, Equatable {
    enum Code { case noKey, key, quota, model, busy, request, network, blocked, length, format }
    let code: Code
    let message: String

    static let noKey = GlanceError(code: .noKey, message: "Add your Gemini API key to start translating.")
    static let format = GlanceError(code: .format, message: "Gemini sent an incomplete answer. Try again.")
    static let network = GlanceError(code: .network, message: "Could not reach Gemini. Check your connection and try again.")
}

struct Note: Codable, Equatable, Hashable {
    var phrase: String
    var meaning: String
}

struct Translation: Codable, Equatable {
    struct Line: Codable, Equatable {
        var text: String
        var notes: [Note]
    }
    var overview: String
    var lines: [Int: Line]
}

struct Explanation: Codable, Equatable {
    var indonesian: String
    var english: String
}

struct GeminiModel: Codable, Identifiable, Hashable {
    var id: String
    var label: String
    static let standard = GeminiModel(id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash Lite")
}

/// Reads unfinished JSON: everything up to the last finished value, with the open brackets closed.
enum PartialJSON {
    static func close(_ text: String) -> String? {
        let bytes = Array(text.utf8)
        var open: [UInt8] = []
        var inString = false
        var safe: (end: Int, closers: [UInt8])?
        var i = 0
        while i < bytes.count {
            let c = bytes[i]
            if inString {
                if c == UInt8(ascii: "\\") { i += 1 } else if c == UInt8(ascii: "\"") { inString = false }
            } else {
                switch c {
                case UInt8(ascii: "\""): inString = true
                case UInt8(ascii: "{"): open.append(UInt8(ascii: "}"))
                case UInt8(ascii: "["): open.append(UInt8(ascii: "]"))
                case UInt8(ascii: "}"), UInt8(ascii: "]"):
                    _ = open.popLast()
                    safe = (i + 1, open.reversed())
                case UInt8(ascii: ","): safe = (i, open.reversed())
                default: break
                }
            }
            i += 1
        }
        return safe.map { String(decoding: bytes[..<$0.end] + $0.closers, as: UTF8.self) }
    }
}

struct RawTranslation: Decodable {
    struct Expression: Decodable { var id: Int?; var phrase: String?; var meaning: String? }
    struct Line: Decodable { var id: Int?; var translation: String? }
    var overview: String?
    var expressions: [Expression]?
    var lines: [Line]?

    var arranged: Translation {
        var notes: [Int: [Note]] = [:]
        for expression in expressions ?? [] {
            guard let id = expression.id, let phrase = expression.phrase?.filled, let meaning = expression.meaning?.filled else { continue }
            notes[id, default: []].append(Note(phrase: phrase, meaning: meaning))
        }
        var result = Translation(overview: overview ?? "", lines: [:])
        for line in lines ?? [] {
            guard let id = line.id, let text = line.translation?.filled else { continue }
            result.lines[id] = Translation.Line(text: text, notes: notes[id] ?? [])
        }
        return result
    }
}

private extension String {
    var filled: String? {
        let clean = trimmingCharacters(in: .whitespacesAndNewlines)
        return clean.isEmpty ? nil : clean
    }
}

struct Gemini: Sendable {
    let key: String
    private static let api = "https://generativelanguage.googleapis.com/v1beta/"

    func translate(_ song: String, _ sections: [Song.PromptSection], into language: Language, model: String,
                   onPartial: @escaping @MainActor (Translation) -> Void) async throws -> Translation {
        let decoder = JSONDecoder()
        var last = ContinuousClock.now
        let text = try await generate(
            model: model, system: Prompts.translate(into: language), user: Prompts.song(song, sections), schema: Self.translationSchema
        ) { text in
            guard ContinuousClock.now - last > .milliseconds(120) else { return }
            last = .now
            if let json = PartialJSON.close(text), let raw = try? decoder.decode(RawTranslation.self, from: Data(json.utf8)) {
                await onPartial(raw.arranged)
            }
        }
        guard let raw = try? decoder.decode(RawTranslation.self, from: Data(text.utf8)) else { throw GlanceError.format }
        let result = raw.arranged
        let ids = sections.flatMap { $0.lines.map(\.id) }
        if Double(ids.filter { result.lines[$0] == nil }.count) > Double(ids.count) * 0.1 {
            throw GlanceError(code: .format, message: "Gemini skipped part of the song. Try again.")
        }
        return result
    }

    func explain(_ passage: String, song: String, _ sections: [Song.PromptSection], model: String) async throws -> Explanation {
        let text = try await generate(model: model, system: Prompts.explain,
                                      user: Prompts.song(song, sections) + Prompts.passage(passage), schema: Self.explanationSchema)
        guard let result = try? JSONDecoder().decode(Explanation.self, from: Data(text.utf8)),
              !result.indonesian.isEmpty, !result.english.isEmpty else { throw GlanceError.format }
        return result
    }

    func models() async throws -> [GeminiModel] {
        struct Reply: Decodable {
            struct Model: Decodable { var name: String; var displayName: String?; var supportedGenerationMethods: [String]? }
            var models: [Model]?
        }
        let (bytes, _) = try await send(request("models?pageSize=1000"))
        var data = Data()
        do { for try await byte in bytes { data.append(byte) } } catch { throw GlanceError.network }
        let reply = try? JSONDecoder().decode(Reply.self, from: data)
        return (reply?.models ?? []).compactMap { model in
            let id = model.name.replacingOccurrences(of: "models/", with: "")
            guard model.supportedGenerationMethods?.contains("generateContent") == true, id.hasPrefix("gemini-"),
                  id.firstMatch(of: /image|tts|audio|live|embedding|robotics|computer-use|customtools/) == nil,
                  id.firstMatch(of: /-(latest|\d{3})$/) == nil else { return nil }
            return GeminiModel(id: id, label: (model.displayName ?? id).replacingOccurrences(of: "Flash-Lite", with: "Flash Lite"))
        }
    }

    // MARK: - Requests

    private func request(_ path: String, body: [String: Any]? = nil) throws -> URLRequest {
        var request = URLRequest(url: URL(string: Self.api + path)!, timeoutInterval: 60)
        request.setValue(key, forHTTPHeaderField: "x-goog-api-key")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try JSONSerialization.data(withJSONObject: body)
        }
        return request
    }

    private func send(_ request: URLRequest) async throws -> (URLSession.AsyncBytes, HTTPURLResponse) {
        let bytes: URLSession.AsyncBytes
        let response: URLResponse
        do {
            (bytes, response) = try await URLSession.shared.bytes(for: request)
        } catch {
            if Task.isCancelled { throw CancellationError() }
            throw GlanceError.network
        }
        guard let http = response as? HTTPURLResponse else { throw GlanceError.network }
        if http.statusCode == 200 { return (bytes, http) }
        var data = Data()
        do { for try await byte in bytes.prefix(20_000) { data.append(byte) } } catch {}
        throw Self.error(status: http.statusCode, body: data)
    }

    static func error(status: Int, body: Data) -> GlanceError {
        struct Reply: Decodable { struct Detail: Decodable { var message: String? }; var error: Detail? }
        let detail = (try? JSONDecoder().decode(Reply.self, from: body))?.error?.message ?? ""
        if status == 401 || status == 403 || detail.localizedCaseInsensitiveContains("api key") {
            return GlanceError(code: .key, message: "Gemini rejected your API key. Check it in Settings.")
        }
        switch status {
        case 429: return GlanceError(code: .quota, message: "You have reached your Gemini usage limit. Wait a moment, or pick another model.")
        case 404: return GlanceError(code: .model, message: "This Gemini model is not available. Pick another model.")
        case 500...: return GlanceError(code: .busy, message: "Gemini is busy right now. Try again in a moment.")
        default: return GlanceError(code: .request, message: "Gemini could not handle the request (\(status)). \(detail)")
        }
    }

    private func generate(model: String, system: String, user: String, schema: [String: Any],
                          onText: ((String) async -> Void)? = nil) async throws -> String {
        func body(thinking: Bool) -> [String: Any] {
            var config: [String: Any] = ["responseMimeType": "application/json", "responseSchema": schema]
            // Flash-Lite barely thinks by default; a little reasoning helps it read the context.
            if thinking { config["thinkingConfig"] = ["thinkingLevel": "LOW"] }
            return [
                "systemInstruction": ["parts": [["text": system]]],
                "contents": [["role": "user", "parts": [["text": user]]]],
                "generationConfig": config,
                // Lyrics are often explicit; the listener asked for what the song really says.
                "safetySettings": ["HARASSMENT", "HATE_SPEECH", "SEXUALLY_EXPLICIT", "DANGEROUS_CONTENT"].map {
                    ["category": "HARM_CATEGORY_\($0)", "threshold": "BLOCK_NONE"]
                },
            ]
        }
        let path = "models/\(model):streamGenerateContent?alt=sse"
        let thinks = model.hasPrefix("gemini-3")
        let bytes: URLSession.AsyncBytes
        do {
            (bytes, _) = try await send(request(path, body: body(thinking: thinks)))
        } catch let error as GlanceError where error.code == .request && thinks && error.message.localizedCaseInsensitiveContains("think") {
            // Models differ in which thinking levels they take.
            (bytes, _) = try await send(request(path, body: body(thinking: false)))
        }

        struct Chunk: Decodable {
            struct Feedback: Decodable { var blockReason: String? }
            struct Candidate: Decodable {
                struct Content: Decodable {
                    struct Part: Decodable { var text: String?; var thought: Bool? }
                    var parts: [Part]?
                }
                var content: Content?
                var finishReason: String?
            }
            var promptFeedback: Feedback?
            var candidates: [Candidate]?
        }
        var text = ""
        var finish: String?
        var blocked = false
        do {
            for try await line in bytes.lines where line.hasPrefix("data:") {
                let chunk = try JSONDecoder().decode(Chunk.self, from: Data(line.dropFirst(5).utf8))
                if chunk.promptFeedback?.blockReason != nil { blocked = true }
                finish = chunk.candidates?.first?.finishReason ?? finish
                for part in chunk.candidates?.first?.content?.parts ?? [] where part.thought != true { text += part.text ?? "" }
                await onText?(text)
            }
        } catch {
            if Task.isCancelled { throw CancellationError() }
            throw GlanceError(code: .network, message: "The connection to Gemini was interrupted. Try again.")
        }
        try Task.checkCancellation()
        if finish == "MAX_TOKENS" {
            throw GlanceError(code: .length, message: "This song is too long for the selected model. Pick another model.")
        }
        if blocked || (finish != nil && finish != "STOP") {
            throw GlanceError(code: .blocked, message: "Gemini declined to translate these lyrics. Another model may accept them.")
        }
        return text
    }

    private static func object(_ order: [String], _ properties: [String: Any]) -> [String: Any] {
        ["type": "OBJECT", "properties": properties, "required": order, "propertyOrdering": order]
    }

    private static let string = ["type": "STRING"]
    private static let integer = ["type": "INTEGER"]

    // Expressions come before the lines, so the translation builds on what was understood there.
    private static var translationSchema: [String: Any] {
        object(["overview", "expressions", "lines"], [
            "overview": string,
            "expressions": ["type": "ARRAY", "items": object(["id", "phrase", "meaning"], ["id": integer, "phrase": string, "meaning": string])],
            "lines": ["type": "ARRAY", "items": object(["id", "translation"], ["id": integer, "translation": string])],
        ])
    }

    private static var explanationSchema: [String: Any] {
        object(["source", "indonesian", "english"], [
            "source": ["type": "STRING", "enum": ["annotation", "lyrics"]], "indonesian": string, "english": string,
        ])
    }
}
