import SwiftUI
import UIKit

struct RGB: Equatable {
    var r: Double, g: Double, b: Double // 0...255

    static let white = RGB(r: 255, g: 255, b: 255)
    var color: Color { Color(.sRGB, red: r / 255, green: g / 255, blue: b / 255) }
    var highest: Double { max(r, g, b) }
    var lowest: Double { min(r, g, b) }

    func mixed(_ other: RGB, _ amount: Double) -> RGB {
        RGB(r: r + (other.r - r) * amount, g: g + (other.g - g) * amount, b: b + (other.b - b) * amount)
    }

    func distance(_ other: RGB) -> Double {
        (pow(r - other.r, 2) + pow(g - other.g, 2) + pow(b - other.b, 2)).squareRoot()
    }

    var luminance: Double {
        func linear(_ v: Double) -> Double { v / 255 <= 0.04045 ? v / 255 / 12.92 : pow((v / 255 + 0.055) / 1.055, 2.4) }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }

    func contrast(_ other: RGB) -> Double {
        (max(luminance, other.luminance) + 0.05) / (min(luminance, other.luminance) + 0.05)
    }

    var hue: Double? {
        let range = highest - lowest
        if range < 30 { return nil } // black, white and grey have no hue worth following
        let sector = highest == r ? ((g - b) / range + 6).truncatingRemainder(dividingBy: 6)
            : highest == g ? (b - r) / range + 2 : (r - g) / range + 4
        return sector * 60
    }
}

/// Every colour Glance uses, made from the album artwork the same way as in the Chrome extension.
struct Theme: Equatable {
    var accent = RGB(r: 70, g: 130, b: 11)
    var paper = RGB(r: 246, g: 245, b: 236)
    var glowLeft = RGB(r: 144, g: 224, b: 65)
    var glowRight = RGB(r: 195, g: 232, b: 56)
    var glowCenter = RGB(r: 217, g: 245, b: 155)
    var glowStrength = 0.45

    static let standard = Theme()

    init() {}

    init(main: RGB, last: RGB) {
        let second = main.distance(last) > 40 ? last : main.mixed(.white, 0.2)
        let darkness = 1 - (0.299 * main.r + 0.587 * main.g + 0.114 * main.b) / 255
        paper = Self.paper(for: main)
        glowLeft = main
        glowRight = second
        glowCenter = main.mixed(.white, 0.55)
        glowStrength = 0.45 + 0.15 * darkness
        // Titles sit on the white card, which is darkest where the glow is behind it.
        let cards = [main, second].map { paper.mixed($0, glowStrength).mixed(.white, 0.76) }
        accent = Self.readable(main, on: [paper] + cards)
    }

    init(artwork: UIImage?) {
        guard let colors = artwork.flatMap(Self.mainColors) else { self.init(); return }
        self.init(main: colors.0, last: colors.1)
    }

    /// Keeps the hue and darkens it until it reads on every given background.
    static func readable(_ color: RGB, on backgrounds: [RGB]) -> RGB {
        for shade in stride(from: 1.0, to: 0, by: -0.02) {
            let candidate = RGB(r: (color.r * shade).rounded(.down), g: (color.g * shade).rounded(.down), b: (color.b * shade).rounded(.down))
            if backgrounds.allSatisfy({ candidate.contrast($0) >= 4.6 }) { return candidate }
        }
        return RGB(r: 0, g: 0, b: 0)
    }

    /// A very light background a little warmer than the artwork.
    static func paper(for color: RGB) -> RGB {
        guard let base = color.hue else { return RGB(r: 244, g: 244, b: 244) }
        let h = (base < 70 || base > 335 ? 34 : base - 36) / 60
        let low = 236.0, high = 246.0
        let middle = (low + (high - low) * (1 - abs(h.truncatingRemainder(dividingBy: 2) - 1))).rounded()
        return [RGB(r: high, g: middle, b: low), RGB(r: middle, g: high, b: low), RGB(r: low, g: high, b: middle),
                RGB(r: low, g: middle, b: high), RGB(r: middle, g: low, b: high), RGB(r: high, g: low, b: middle)][min(5, Int(h))]
    }

    /// The colour that covers most of the artwork, favouring vivid ones, and a clearly different second.
    static func mainColors(of image: UIImage) -> (RGB, RGB)? {
        let side = 48
        var pixels = [UInt8](repeating: 0, count: side * side * 4)
        guard let cgImage = image.cgImage,
              let context = CGContext(data: &pixels, width: side, height: side, bitsPerComponent: 8, bytesPerRow: side * 4,
                                      space: CGColorSpace(name: CGColorSpace.sRGB)!,
                                      bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
        context.draw(cgImage, in: CGRect(x: 0, y: 0, width: side, height: side))
        return mainColors(pixels: pixels)
    }

    static func mainColors(pixels: [UInt8]) -> (RGB, RGB)? {
        struct Bin { var sum = RGB(r: 0, g: 0, b: 0); var count = 0.0 }
        var bins: [Int: Bin] = [:]
        for i in stride(from: 0, to: pixels.count - 3, by: 4) {
            let (r, g, b) = (Double(pixels[i]), Double(pixels[i + 1]), Double(pixels[i + 2]))
            if min(r, g, b) >= 235 { continue } // white borders say nothing about the cover
            let key = Int(r / 43) * 36 + Int(g / 43) * 6 + Int(b / 43)
            var bin = bins[key] ?? Bin()
            bin.sum = RGB(r: bin.sum.r + r, g: bin.sum.g + g, b: bin.sum.b + b)
            bin.count += 1
            bins[key] = bin
        }
        let ranked = bins.values.map { bin -> (RGB, Double) in
            let color = RGB(r: bin.sum.r / bin.count, g: bin.sum.g / bin.count, b: bin.sum.b / bin.count)
            let vividness = (color.highest - color.lowest) / 255
            return (color, bin.count * (0.35 + vividness))
        }.sorted { $0.1 > $1.1 }
        guard let main = ranked.first else { return nil }
        let second = ranked.first { $0.0.distance(main.0) > 80 && $0.1 > main.1 * 0.12 }
        return (main.0, second?.0 ?? main.0)
    }
}
