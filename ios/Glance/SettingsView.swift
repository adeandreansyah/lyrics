import SwiftUI

struct SettingsView: View {
    @Environment(GlanceModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var key = ""
    @State private var hasAgreed = false
    @State private var isChecking = false
    @State private var status: (text: String, isError: Bool)?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                HStack {
                    Text("Settings").glance(22, .bold)
                    Spacer()
                    Button("Done") { dismiss() }.glance(16, .semibold).foregroundStyle(model.theme.accent.color).frame(minHeight: 44)
                }
                .padding(.horizontal, 8)
                keyCard
                box {
                    TitleText(text: "Saved songs")
                    Text(model.songCount == 1 ? "1 song saved." : "\(model.songCount) songs saved.").glance(15)
                    Button("Clear saved songs") { model.clearSongs() }.glance(15, .semibold).foregroundStyle(model.theme.accent.color).disabled(model.songCount == 0).frame(minHeight: 32)
                    small("Songs you translated open instantly, also offline, and use no Gemini quota. Clearing them does not touch My slang.")
                }
                small("Lyrics come from LRCLIB, a community library. Glance is an independent project. It is not affiliated with or endorsed by Apple, Google or LRCLIB.")
                    .padding(.horizontal, 16)
            }
            .padding(16)
        }
        .foregroundStyle(Color.ink)
        .tint(model.theme.accent.color)
        .background(model.theme.paper.color)
        .onAppear { model.refreshSongCount() }
    }

    private var keyCard: some View {
        box {
            TitleText(text: "Gemini API key")
            Text("Glance uses your own key to translate lyrics. Create one in [Google AI Studio](https://aistudio.google.com/apikey), then paste it here.")
                .glance(15).lineSpacing(3)
            SecureField(model.hasKey ? "A key is saved. Paste a new one to replace it." : "Paste your key", text: $key)
                .glance(15)
                .textInputAutocapitalization(.never).autocorrectionDisabled()
                .padding(12)
                .background(.white, in: .rect(cornerRadius: 10))
                .overlay { RoundedRectangle(cornerRadius: 10).stroke(.black.opacity(0.15)) }
            VStack(alignment: .leading, spacing: 8) {
                Text("What Glance sends to Google").glance(15, .semibold)
                Text("To translate or explain a song, Glance sends its title, its lyrics and the lines you pick to Google's Gemini API, together with your key. On Gemini's free plan, Google may use this to improve its products, and people may review it.")
                    .glance(14).lineSpacing(2)
                Text("Nothing is sent to the makers of Glance.").glance(14)
                Toggle("I agree, and I am 18 or older", isOn: $hasAgreed).glance(15, .medium)
            }
            .padding(14)
            .background(model.theme.accent.color.opacity(0.07), in: .rect(cornerRadius: 12))
            HStack(spacing: 16) {
                ActionButton(title: isChecking ? "Checking…" : "Save key") { save() }
                    .disabled(!canSave).opacity(canSave ? 1 : 0.6)
                if model.hasKey {
                    Button("Remove key") {
                        model.removeKey()
                        status = ("Key removed.", false)
                    }
                    .glance(15, .semibold).foregroundStyle(model.theme.accent.color).frame(minHeight: 44)
                }
            }
            if let status { Text(status.text).glance(14).foregroundStyle(status.isError ? Color(red: 0.7, green: 0.15, blue: 0.12) : .ink) }
            small("The key is kept in this iPhone's Keychain and sent only to Google. Google bills usage beyond your free quota to your account.")
        }
    }

    private var trimmed: String { key.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canSave: Bool { hasAgreed && !trimmed.isEmpty && !isChecking }

    private func save() {
        isChecking = true
        status = nil
        Task {
            do {
                try await model.saveKey(trimmed)
                key = ""
                status = ("Key saved. Go back to your song to see the translation.", false)
            } catch {
                status = ((error as? GlanceError)?.message ?? "Something went wrong. Try again.", true)
            }
            isChecking = false
        }
    }

    private func small(_ text: String) -> some View { Text(text).glance(12).foregroundStyle(Color.muted).lineSpacing(2) }

    private func box(@ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 12, content: content)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(18)
            .background(.white.opacity(0.8), in: .rect(cornerRadius: 20))
    }
}
