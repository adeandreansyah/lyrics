# Glance for iPhone

Shows and translates the lyrics of the song playing in Apple Music. Glance never controls the music.

## Put it on your iPhone

You need a Mac with Xcode 16 or newer, an iPhone with iOS 18 or newer, a cable and an Apple Account. The free account is enough.

1. Open `ios/Glance.xcodeproj` in Xcode.
2. Select **Glance** on the left, then the **Glance** target, then **Signing & Capabilities**. Choose your name under **Team**. If Xcode says the identifier is taken, change the end of **Bundle Identifier**.
3. Connect your iPhone and choose it at the top of the window. If asked, turn on **Settings > Privacy & Security > Developer Mode** on the iPhone.
4. Press the ▶ button.
5. The first time, the iPhone may ask you to trust the app: **Settings > General > VPN & Device Management**.
6. In Glance, allow access to Apple Music, then open **••• > Settings** and add your Gemini key.

With a free Apple Account the app stops opening after 7 days. Press ▶ again to renew it.

## Good to know

- The Simulator has no Apple Music. To look around there, run with the launch argument `-demo song` (Product > Scheme > Edit Scheme > Arguments).
- Lyrics come from [LRCLIB](https://lrclib.net), a community library. Before publishing Glance in the App Store, replace it with a licensed source: `LyricsSource` in `Lyrics.swift` is the only place to change.
- iOS pauses apps in the background, so Glance catches up with the song when you open it.
