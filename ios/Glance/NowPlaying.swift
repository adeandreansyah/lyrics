import MediaPlayer
import UIKit

struct Track: Equatable {
    var id: String
    var title: String
    var artist: String
    var album: String
    var duration: TimeInterval

    var name: String { artist.isEmpty ? title : "\(artist) – \(title)" }
}

/// Follows what the Music app is playing. It only reads; it never controls playback.
@MainActor
final class NowPlaying {
    enum State { case notAsked, denied, nothing, playing(Track, UIImage?) }

    var onChange: ((State) -> Void)?
    private var player: MPMusicPlayerController?
    private var lookup: Task<Void, Never>?
    private var currentID: String?

    var time: TimeInterval {
        let time = player?.currentPlaybackTime ?? 0
        return time.isFinite ? time : 0
    }

    var isPlaying: Bool { player?.playbackState == .playing }

    func start() {
        switch MPMediaLibrary.authorizationStatus() {
        case .authorized: follow()
        case .notDetermined: onChange?(.notAsked)
        default: onChange?(.denied)
        }
    }

    func askForAccess() async {
        let status = await MPMediaLibrary.requestAuthorization()
        if status == .authorized { follow() } else { onChange?(.denied) }
    }

    private func follow() {
        guard player == nil else { return refresh() }
        let player = MPMusicPlayerController.systemMusicPlayer
        self.player = player
        for name in [Notification.Name.MPMusicPlayerControllerNowPlayingItemDidChange,
                     .MPMusicPlayerControllerPlaybackStateDidChange] {
            NotificationCenter.default.addObserver(forName: name, object: player, queue: .main) { [weak self] _ in
                Task { @MainActor in self?.refresh() }
            }
        }
        player.beginGeneratingPlaybackNotifications()
        refresh()
    }

    func refresh() {
        guard let player else {
            // Access may have been switched on in the Settings app.
            if MPMediaLibrary.authorizationStatus() == .authorized, onChange != nil { follow() }
            return
        }
        guard let item = player.nowPlayingItem else {
            lookup?.cancel()
            currentID = nil
            onChange?(.nothing)
            return
        }
        let storeID = item.playbackStoreID
        let id = "\(item.persistentID)|\(storeID)|\(item.title ?? "")"
        guard id != currentID else { return }
        currentID = id
        lookup?.cancel()

        let artwork = item.artwork?.image(at: CGSize(width: 300, height: 300))
        if let title = item.title, !title.isEmpty {
            let track = Track(id: id, title: title, artist: item.artist ?? "", album: item.albumTitle ?? "",
                              duration: item.playbackDuration)
            onChange?(.playing(track, artwork))
            if artwork != nil { return }
        }
        // Streamed songs sometimes come without a title or artwork; Apple's catalogue has them.
        lookup = Task { [weak self] in
            let found = await Catalogue.song(id: storeID)
            guard let self, !Task.isCancelled, self.currentID == id else { return }
            if let title = item.title, !title.isEmpty {
                let track = Track(id: id, title: title, artist: item.artist ?? "", album: item.albumTitle ?? "",
                                  duration: item.playbackDuration)
                if let image = found?.image { self.onChange?(.playing(track, image)) }
            } else if let found {
                var track = found.track
                track.id = id
                self.onChange?(.playing(track, artwork ?? found.image))
            } else {
                self.currentID = nil // try again at the next change
                self.onChange?(.nothing)
            }
        }
    }
}

/// Apple's public song lookup.
enum Catalogue {
    private struct Reply: Decodable {
        struct Song: Decodable {
            var trackName: String?
            var artistName: String?
            var collectionName: String?
            var trackTimeMillis: Double?
            var artworkUrl100: URL?
        }
        var results: [Song]
    }

    static func song(id: String) async -> (track: Track, image: UIImage?)? {
        guard !id.isEmpty, id != "0" else { return nil }
        var url = URLComponents(string: "https://itunes.apple.com/lookup")!
        url.queryItems = [URLQueryItem(name: "id", value: id),
                          URLQueryItem(name: "country", value: Locale.current.region?.identifier ?? "US")]
        guard let (data, _) = try? await URLSession.shared.data(from: url.url!),
              let song = try? JSONDecoder().decode(Reply.self, from: data).results.first,
              let title = song.trackName else { return nil }
        var image: UIImage?
        if let small = song.artworkUrl100?.absoluteString,
           let large = URL(string: small.replacingOccurrences(of: "100x100", with: "300x300")),
           let (bytes, _) = try? await URLSession.shared.data(from: large) {
            image = UIImage(data: bytes)
        }
        let track = Track(id: id, title: title, artist: song.artistName ?? "", album: song.collectionName ?? "",
                          duration: (song.trackTimeMillis ?? 0) / 1000)
        return (track, image)
    }
}
