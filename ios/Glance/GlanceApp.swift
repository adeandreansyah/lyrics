import SwiftUI

@main
struct GlanceApp: App {
    @State private var model = GlanceModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(model)
                .preferredColorScheme(.light) // the design is light only
                .task { await model.start() }
        }
        .onChange(of: scenePhase) { _, phase in
            // Songs may have changed while Glance was in the background.
            if phase == .active { model.nowPlaying.refresh() }
        }
    }
}
