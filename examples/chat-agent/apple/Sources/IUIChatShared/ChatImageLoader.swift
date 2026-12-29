import CoreGraphics
import Foundation
import ImageIO
import IntelligentUIComponents
import UniformTypeIdentifiers

/// Cross-platform image loader for `IUIChat`:
/// - Renders crisp offline Retina PNG artwork for built-in demo media slugs (`gallery.intelligent-ui.local/media/*`
///   and local `/media/*.svg` demo routes) so Demo Mode cards look razor-sharp on iOS and macOS.
/// - Delegates all real external HTTPS and local HTTP images (e.g. Wikimedia Commons from `search_images`)
///   to `DefaultIntelligentUIImageLoader`.
public final class ChatImageLoader: IntelligentUIImageLoader, @unchecked Sendable {
    public static let shared = ChatImageLoader()

    private let cache: NSCache<NSString, NSData> = {
        let c = NSCache<NSString, NSData>()
        c.countLimit = 48
        return c
    }()

    public init() {}

    public func loadImageData(from url: URL) async throws -> Data {
        if let demoSlug = Self.demoArtworkSlug(for: url) {
            if ["lakeside", "courtyard", "brass-lamp", "day-lamp", "espresso", "headset", "cape", "noodle"].contains(demoSlug) {
                guard let file = Bundle.main.url(forResource: demoSlug, withExtension: "jpg", subdirectory: "Photography")
                else { throw URLError(.fileDoesNotExist) }
                return try Data(contentsOf: file, options: .mappedIfSafe)
            }
            return cachedArtworkPNG(for: demoSlug)
        }
        return try await DefaultIntelligentUIImageLoader.shared.loadImageData(from: url)
    }

    private static func demoArtworkSlug(for url: URL) -> String? {
        let host = url.host?.lowercased() ?? ""
        let path = url.path.lowercased()
        let isDemoHost = host == "gallery.intelligent-ui.local"
        let isLocalDemoSvg = (host == "127.0.0.1" || host == "localhost")
            && path.hasPrefix("/media/")
            && path.hasSuffix(".svg")
        guard isDemoHost || isLocalDemoSvg else { return nil }
        let raw = url.deletingPathExtension().lastPathComponent.lowercased()
        guard !raw.isEmpty, raw != "missing", raw != "broken", raw != "404" else { return nil }
        return raw
    }

    private func cachedArtworkPNG(for slug: String) -> Data {
        let key = slug as NSString
        if let existing = cache.object(forKey: key) {
            return existing as Data
        }
        let png = renderArtworkPNG(for: slug)
        cache.setObject(png as NSData, forKey: key, cost: png.count)
        return png
    }

    private func artworkSize(for slug: String) -> CGSize {
        switch slug {
        case "chair-portrait", "camera-portrait":
            return CGSize(width: 400, height: 600)
        case "studio-square":
            return CGSize(width: 480, height: 480)
        default:
            return CGSize(width: 640, height: 360)
        }
    }

    private func renderArtworkPNG(for slug: String) -> Data {
        let size = artworkSize(for: slug)
        let scale: CGFloat = 2.0
        let pxW = Int(size.width * scale)
        let pxH = Int(size.height * scale)
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let cg = CGContext(
            data: nil,
            width: pxW,
            height: pxH,
            bitsPerComponent: 8,
            bytesPerRow: 0,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else { return Data() }

        cg.translateBy(x: 0, y: CGFloat(pxH))
        cg.scaleBy(x: scale, y: -scale)
        cg.setAllowsAntialiasing(true)
        cg.setShouldAntialias(true)

        let rect = CGRect(origin: .zero, size: size)
        switch slug {
        case "lamp-top":
            drawLamp(cg: cg, rect: rect)
        case "espresso-top":
            drawEspresso(cg: cg, rect: rect)
        case "chair-portrait":
            drawChair(cg: cg, rect: rect)
        case "camera-portrait":
            drawCamera(cg: cg, rect: rect)
        default:
            drawMinimalStudio(cg: cg, rect: rect, seed: slug)
        }

        guard let cgImage = cg.makeImage() else { return Data() }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            out as CFMutableData,
            UTType.png.identifier as CFString,
            1,
            nil
        ) else { return Data() }
        CGImageDestinationAddImage(dest, cgImage, nil)
        CGImageDestinationFinalize(dest)
        return out as Data
    }

    private func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor {
        CGColor(colorSpace: CGColorSpaceCreateDeviceRGB(), components: [r, g, b, a])!
    }

    private func fillGradient(cg: CGContext, rect: CGRect, colors: [CGColor], start: CGPoint, end: CGPoint) {
        guard let grad = CGGradient(colorsSpace: CGColorSpaceCreateDeviceRGB(), colors: colors as CFArray, locations: nil) else { return }
        cg.saveGState()
        cg.addRect(rect)
        cg.clip()
        cg.drawLinearGradient(grad, start: start, end: end, options: [])
        cg.restoreGState()
    }

    private func fillRoundRect(cg: CGContext, rect: CGRect, radius: CGFloat, color: CGColor) {
        cg.saveGState()
        cg.setFillColor(color)
        cg.addPath(CGPath(roundedRect: rect, cornerWidth: radius, cornerHeight: radius, transform: nil))
        cg.fillPath()
        cg.restoreGState()
    }

    private func fillEllipse(cg: CGContext, rect: CGRect, color: CGColor) {
        cg.saveGState()
        cg.setFillColor(color)
        cg.fillEllipse(in: rect)
        cg.restoreGState()
    }

    private func drawLamp(cg: CGContext, rect: CGRect) {
        fillGradient(cg: cg, rect: rect, colors: [rgba(0.11, 0.12, 0.14), rgba(0.21, 0.21, 0.23)], start: .zero, end: CGPoint(x: rect.maxX, y: rect.maxY))
        fillGradient(cg: cg, rect: CGRect(x: 0, y: rect.height * 0.72, width: rect.width, height: rect.height * 0.28), colors: [rgba(0.17, 0.16, 0.16), rgba(0.10, 0.10, 0.11)], start: CGPoint(x: 0, y: rect.height * 0.72), end: CGPoint(x: 0, y: rect.maxY))
        let cx = rect.midX
        fillEllipse(cg: cg, rect: CGRect(x: cx - 120, y: rect.height * 0.16, width: 240, height: 190), color: rgba(0.98, 0.86, 0.62, 0.16))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 72, y: rect.height * 0.24, width: 144, height: 64), radius: 32, color: rgba(0.84, 0.72, 0.50))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 7, y: rect.height * 0.40, width: 14, height: 108), radius: 5, color: rgba(0.76, 0.74, 0.70))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 48, y: rect.height * 0.69, width: 96, height: 26), radius: 10, color: rgba(0.92, 0.91, 0.89))
    }

    private func drawEspresso(cg: CGContext, rect: CGRect) {
        fillGradient(cg: cg, rect: rect, colors: [rgba(0.94, 0.93, 0.90), rgba(0.87, 0.85, 0.80)], start: .zero, end: CGPoint(x: 0, y: rect.maxY))
        let cx = rect.midX
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 110, y: rect.height * 0.18, width: 220, height: 204), radius: 18, color: rgba(0.13, 0.14, 0.16))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 86, y: rect.height * 0.25, width: 172, height: 76), radius: 10, color: rgba(0.22, 0.23, 0.26))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 38, y: rect.height * 0.56, width: 76, height: 54), radius: 12, color: rgba(0.95, 0.94, 0.92))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 96, y: rect.height * 0.72, width: 192, height: 16), radius: 6, color: rgba(0.72, 0.72, 0.74))
    }

    private func drawChair(cg: CGContext, rect: CGRect) {
        fillGradient(cg: cg, rect: rect, colors: [rgba(0.95, 0.94, 0.92), rgba(0.88, 0.86, 0.82)], start: .zero, end: CGPoint(x: 0, y: rect.maxY))
        let cx = rect.midX
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 110, y: rect.height * 0.16, width: 220, height: 290), radius: 110, color: rgba(0.84, 0.81, 0.76))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 72, y: rect.height * 0.34, width: 144, height: 112), radius: 24, color: rgba(0.68, 0.53, 0.42))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 82, y: rect.height * 0.51, width: 164, height: 34), radius: 14, color: rgba(0.60, 0.45, 0.35))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 64, y: rect.height * 0.56, width: 14, height: 120), radius: 6, color: rgba(0.45, 0.34, 0.26))
        fillRoundRect(cg: cg, rect: CGRect(x: cx + 50, y: rect.height * 0.56, width: 14, height: 120), radius: 6, color: rgba(0.45, 0.34, 0.26))
    }

    private func drawCamera(cg: CGContext, rect: CGRect) {
        fillGradient(cg: cg, rect: rect, colors: [rgba(0.10, 0.11, 0.13), rgba(0.18, 0.19, 0.22)], start: .zero, end: CGPoint(x: rect.maxX, y: rect.maxY))
        let cx = rect.midX
        let cy = rect.midY
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 124, y: cy - 72, width: 248, height: 144), radius: 20, color: rgba(0.24, 0.25, 0.28))
        fillRoundRect(cg: cg, rect: CGRect(x: cx - 124, y: cy - 72, width: 248, height: 42), radius: 16, color: rgba(0.84, 0.84, 0.86))
        fillEllipse(cg: cg, rect: CGRect(x: cx - 54, y: cy - 42, width: 108, height: 108), color: rgba(0.12, 0.13, 0.15))
        fillEllipse(cg: cg, rect: CGRect(x: cx - 36, y: cy - 24, width: 72, height: 72), color: rgba(0.26, 0.30, 0.38))
        fillEllipse(cg: cg, rect: CGRect(x: cx - 18, y: cy - 6, width: 36, height: 36), color: rgba(0.08, 0.09, 0.12))
    }

    private func drawMinimalStudio(cg: CGContext, rect: CGRect, seed: String) {
        let hash = seed.utf8.reduce(0) { ($0 &* 31) &+ Int($1) }
        let shade = 0.14 + CGFloat(abs(hash) % 5) * 0.03
        fillGradient(cg: cg, rect: rect, colors: [rgba(shade, shade, shade + 0.02), rgba(shade + 0.08, shade + 0.08, shade + 0.10)], start: .zero, end: CGPoint(x: rect.maxX, y: rect.maxY))
        fillEllipse(cg: cg, rect: CGRect(x: rect.midX - 70, y: rect.midY - 70, width: 140, height: 140), color: rgba(1, 1, 1, 0.12))
    }
}
