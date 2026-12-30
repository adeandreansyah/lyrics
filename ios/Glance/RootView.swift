import SwiftUI

struct RootView: View {
    @Environment(GlanceModel.self) private var model

    var body: some View {
        @Bindable var model = model
        ZStack {
            model.theme.paper.color.ignoresSafeArea()
            Glow(theme: model.theme, isBreathing: model.isTranslating || model.screen == .looking).ignoresSafeArea()

            VStack(spacing: 0) {
                HeaderView()
                Group {
                    if model.showsSlang { SlangView() } else { MainCard() }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(alignment: .top) { CardBackground() }
                .padding(.horizontal, 8)
                .ignoresSafeArea(edges: .bottom)
            }
            .frame(maxWidth: 620)

            if model.explained != nil { ExplanationView() }
            FlightsView()
        }
        .foregroundStyle(Color.ink)
        .tint(model.theme.accent.color)
        .sheet(isPresented: $model.showsSettings) { SettingsView() }
    }
}

/// The white glass card that runs off the bottom of the screen.
private struct CardBackground: View {
    var body: some View {
        let shape = UnevenRoundedRectangle(topLeadingRadius: 20, topTrailingRadius: 20)
        shape.fill(LinearGradient(colors: [.white.opacity(0.76), .white.opacity(0.8), .white.opacity(0.84)], startPoint: .leading, endPoint: .trailing))
            .overlay { shape.strokeBorder(.white.opacity(0.9), lineWidth: 1) }
            .ignoresSafeArea(edges: .bottom)
    }
}

private struct HeaderView: View {
    @Environment(GlanceModel.self) private var model

    var body: some View {
        @Bindable var model = model
        VStack(spacing: 16) {
            HStack(spacing: 8) {
                HStack(spacing: 8) {
                    Image("logo").resizable().frame(width: 28, height: 28)
                    Image("wordmark").resizable().frame(width: 103, height: 18)
                }
                .foregroundStyle(model.theme.accent.color)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("Glance")
                Spacer()
                Menu {
                    if model.isComplete {
                        Button("Translate again", systemImage: "arrow.clockwise") { model.translate(fresh: true) }
                        Button("Copy translation", systemImage: "doc.on.doc") { UIPasteboard.general.string = model.copyText }
                    }
                    Button("Settings", systemImage: "gearshape") { model.showsSettings = true }
                } label: {
                    Image("menu").foregroundStyle(Color.icon).frame(width: 44, height: 44).contentShape(.rect)
                }
                .accessibilityLabel("More options")
                .padding(.trailing, -14)
            }
            .frame(height: 29)

            HStack(spacing: 8) {
                chip(model.language.label, "Language") {
                    Picker("Language", selection: $model.language) {
                        ForEach(Language.all) { Text($0.label).tag($0) }
                    }
                }
                chip(model.model.label.replacingOccurrences(of: "Gemini ", with: ""), "Gemini model") {
                    Picker("Gemini model", selection: $model.model) {
                        if !model.models.contains(model.model) { Text(model.model.label).tag(model.model) }
                        ForEach(model.models) { Text($0.label).tag($0) }
                    }
                }
                Spacer(minLength: 0)
                SlangChip()
            }
        }
        .padding(.horizontal, 24)
        .padding(.top, 12)
        .padding(.bottom, 20)
    }

    private func chip(_ label: String, _ name: String, @ViewBuilder items: @escaping () -> some View) -> some View {
        Menu(content: items) {
            HStack(spacing: 6) {
                Text(label).glance(14).lineLimit(1).foregroundStyle(Color.ink)
                Image("down")
            }
            .padding(.leading, 12).padding(.trailing, 8)
            .frame(minHeight: 36)
            .glass(radius: 8)
            .padding(.vertical, 4).contentShape(.rect).padding(.vertical, -4)
        }
        .accessibilityLabel(name)
        .accessibilityValue(label)
    }
}

private struct SlangChip: View {
    @Environment(GlanceModel.self) private var model
    @State private var isLit = false
    @State private var scale: CGFloat = 1

    var body: some View {
        Button {
            model.closeExplanation()
            withAnimation(.easeInOut(duration: 0.2)) { model.showsSlang.toggle() }
        } label: {
            HStack(spacing: 6) {
                Image("bookmark-filled").foregroundStyle(model.theme.accent.color)
                    .onGeometryChange(for: CGRect.self) { $0.frame(in: .global) } action: { model.chipFrame = $0 }
                if model.slangCount > 0 {
                    Text("\(model.slangCount)").glance(14, .medium).monospacedDigit().contentTransition(.numericText())
                }
            }
            .padding(.horizontal, 10)
            .frame(minHeight: 36)
            .glass(radius: 8, strength: model.showsSlang ? 1.6 : 1)
            .shadow(color: model.theme.glowLeft.color.opacity(isLit ? 0.9 : 0), radius: isLit ? 12 : 2)
            .scaleEffect(scale)
            .padding(4).contentShape(.rect).padding(-4)
        }
        .buttonStyle(.plain)
        .fixedSize()
        .accessibilityLabel("My slang, \(model.slangCount) saved")
        .onChange(of: model.slangCount) { old, new in
            guard new > old else { return }
            withAnimation(.easeOut(duration: 0.12)) { isLit = true; scale = 1.16 } completion: {
                withAnimation(.spring(duration: 0.4, bounce: 0.4)) { scale = 1 }
                withAnimation(.easeOut(duration: 0.6)) { isLit = false }
            }
        }
    }
}
