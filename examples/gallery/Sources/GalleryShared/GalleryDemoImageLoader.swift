import CoreGraphics
import Foundation
import ImageIO
import IntelligentUIComponents
import SwiftUI
import UniformTypeIdentifiers
#if SWIFT_PACKAGE
import ExampleMedia
#endif

#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

/// Cross-platform (macOS + iOS) zero-network `IntelligentUIImageLoader`.
///
/// Renders studio-lit editorial CoreGraphics artwork at exact target aspect ratios into PNG `Data`
/// using pure `CoreGraphics` + `ImageIO` (no UIKit/AppKit drawing drift and 100% thread-safe).
/// Slugs `missing`, `broken`, `404`, `error`, or unknown hosts fail deterministically offline.
public final class GalleryDemoImageLoader: IntelligentUIImageLoader, @unchecked Sendable {
    public static let shared = GalleryDemoImageLoader()

    private let cache: NSCache<NSString, NSData> = {
        let c = NSCache<NSString, NSData>()
        c.countLimit = 64
        return c
    }()

    public init() {}

    public func loadImageData(from url: URL) async throws -> Data {
        guard url.host?.lowercased() == "gallery.intelligent-ui.local" else {
            throw URLError(.cannotFindHost)
        }
        let slug = url.lastPathComponent.lowercased()
        if slug.isEmpty || slug == "missing" || slug == "broken" || slug == "404" || slug == "error" {
            throw URLError(.fileDoesNotExist)
        }
        return try artworkData(for: slug)
    }

    public func swiftUIImage(for url: URL) -> SwiftUI.Image? {
        guard url.host?.lowercased() == "gallery.intelligent-ui.local" else { return nil }
        let slug = url.lastPathComponent.lowercased()
        guard !slug.isEmpty, slug != "missing", slug != "broken", slug != "404", slug != "error" else {
            return nil
        }
        guard let data = try? artworkData(for: slug) else { return nil }
        #if canImport(UIKit)
        return UIImage(data: data).map { SwiftUI.Image(uiImage: $0) }
        #elseif canImport(AppKit)
        return NSImage(data: data).map { SwiftUI.Image(nsImage: $0) }
        #else
        return nil
        #endif
    }

    private func artworkData(for slug: String) throws -> Data {
        let key = slug as NSString
        if let cached = cache.object(forKey: key) {
            return cached as Data
        }
        let data: Data
        #if SWIFT_PACKAGE
        let photos = ExampleMedia.bundle
        #else
        let photos = GalleryResourceBundle.bundle
        #endif
        if slug.range(of: "^[a-z0-9-]+$", options: .regularExpression) != nil,
           let file = photos.url(forResource: slug, withExtension: "jpg", subdirectory: "Photography") {
            data = try Data(contentsOf: file, options: .mappedIfSafe)
        } else {
            data = renderArtworkPNG(for: slug)
        }
        cache.setObject(data as NSData, forKey: key, cost: data.count)
        return data
    }

    private func targetSize(for slug: String) -> CGSize {
        switch slug {
        case "chair-portrait", "camera-portrait":
            return CGSize(width: 400, height: 600) // 2:3
        case "studio-square":
            return CGSize(width: 480, height: 480) // 1:1
        case "coastal-wide":
            return CGSize(width: 720, height: 340) // panorama
        default:
            return CGSize(width: 640, height: 360) // 16:9
        }
    }

    private func renderArtworkPNG(for slug: String) -> Data {
        let size = targetSize(for: slug)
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
        ) else {
            return Data()
        }

        // Flip to top-left origin so drawing matches UIKit/SwiftUI coordinates identically on macOS & iOS.
        cg.translateBy(x: 0, y: CGFloat(pxH))
        cg.scaleBy(x: scale, y: -scale)
        cg.setAllowsAntialiasing(true)
        cg.setShouldAntialias(true)

        let rect = CGRect(origin: .zero, size: size)
        switch slug {
        case "lamp-top":
            drawLampArtwork(cg: cg, rect: rect)
        case "espresso-top":
            drawEspressoArtwork(cg: cg, rect: rect)
        case "headphones-top":
            drawHeadphonesArtwork(cg: cg, rect: rect)
        case "chair-portrait":
            drawChairArtwork(cg: cg, rect: rect)
        case "camera-portrait":
            drawCameraArtwork(cg: cg, rect: rect)
        case "studio-square":
            drawStudioArtwork(cg: cg, rect: rect)
        case "coastal-wide":
            drawCoastalArtwork(cg: cg, rect: rect)
        default:
            drawFallbackStudioArtwork(cg: cg, rect: rect, seed: slug)
        }

        guard let cgImage = cg.makeImage() else { return Data() }
        let out = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            out as CFMutableData,
            UTType.png.identifier as CFString,
            1,
            nil
        ) else {
            return Data()
        }
        CGImageDestinationAddImage(dest, cgImage, nil)
        CGImageDestinationFinalize(dest)
        return out as Data
    }

    // MARK: - CoreGraphics Helpers

    private func rgba(_ r: CGFloat, _ g: CGFloat, _ b: CGFloat, _ a: CGFloat = 1) -> CGColor {
        CGColor(colorSpace: CGColorSpaceCreateDeviceRGB(), components: [r, g, b, a])!
    }

    private func fillLinearGradient(
        cg: CGContext,
        rect: CGRect,
        colors: [CGColor],
        start: CGPoint,
        end: CGPoint
    ) {
        guard let gradient = CGGradient(
            colorsSpace: CGColorSpaceCreateDeviceRGB(),
            colors: colors as CFArray,
            locations: nil
        ) else { return }
        cg.saveGState()
        cg.addRect(rect)
        cg.clip()
        cg.drawLinearGradient(gradient, start: start, end: end, options: [])
        cg.restoreGState()
    }

    private func drawRadialGlow(
        cg: CGContext,
        center: CGPoint,
        radius: CGFloat,
        inner: CGColor,
        outer: CGColor
    ) {
        guard let gradient = CGGradient(
            colorsSpace: CGColorSpaceCreateDeviceRGB(),
            colors: [inner, outer] as CFArray,
            locations: [0, 1]
        ) else { return }
        cg.saveGState()
        cg.drawRadialGradient(
            gradient,
            startCenter: center,
            startRadius: 2,
            endCenter: center,
            endRadius: radius,
            options: [.drawsAfterEndLocation]
        )
        cg.restoreGState()
    }

    private func fillRoundedRect(cg: CGContext, rect: CGRect, radius: CGFloat, color: CGColor) {
        let r = min(radius, min(rect.width, rect.height) / 2)
        let path = CGPath(roundedRect: rect, cornerWidth: r, cornerHeight: r, transform: nil)
        cg.saveGState()
        cg.setFillColor(color)
        cg.addPath(path)
        cg.fillPath()
        cg.restoreGState()
    }

    private func fillOval(cg: CGContext, rect: CGRect, color: CGColor) {
        cg.saveGState()
        cg.setFillColor(color)
        cg.fillEllipse(in: rect)
        cg.restoreGState()
    }

    // MARK: - Studio Editorial Artworks

    private func drawLampArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.16, 0.17, 0.21), rgba(0.24, 0.22, 0.22), rgba(0.13, 0.12, 0.14)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )

        // Wall seam
        cg.saveGState()
        cg.setStrokeColor(rgba(1, 1, 1, 0.06))
        cg.setLineWidth(1)
        cg.move(to: CGPoint(x: rect.width * 0.22, y: 0))
        cg.addLine(to: CGPoint(x: rect.width * 0.22, y: rect.height * 0.78))
        cg.strokePath()
        cg.restoreGState()

        let tableY = rect.height * 0.77
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: tableY, width: rect.width, height: rect.height - tableY),
            colors: [rgba(0.29, 0.26, 0.24), rgba(0.18, 0.16, 0.16)],
            start: CGPoint(x: 0, y: tableY),
            end: CGPoint(x: 0, y: rect.maxY)
        )

        let cx = rect.midX
        drawRadialGlow(
            cg: cg,
            center: CGPoint(x: cx, y: rect.height * 0.56),
            radius: rect.width * 0.34,
            inner: rgba(1.0, 0.84, 0.52, 0.55),
            outer: rgba(1.0, 0.74, 0.38, 0.0)
        )

        fillOval(cg: cg, rect: CGRect(x: cx - 76, y: tableY + 6, width: 152, height: 18), color: rgba(0, 0, 0, 0.35))
        fillRoundedRect(cg: cg, rect: CGRect(x: cx - 54, y: tableY - 22, width: 108, height: 32), radius: 12, color: rgba(0.87, 0.84, 0.78))
        fillRoundedRect(cg: cg, rect: CGRect(x: cx - 5, y: rect.height * 0.42, width: 10, height: tableY - rect.height * 0.42 - 18), radius: 4, color: rgba(0.82, 0.65, 0.37))
        fillOval(cg: cg, rect: CGRect(x: cx - 78, y: rect.height * 0.40, width: 156, height: 26), color: rgba(1.0, 0.92, 0.72, 0.95))

        // Brass dome shade
        let dome = CGMutablePath()
        dome.move(to: CGPoint(x: cx - 94, y: rect.height * 0.45))
        dome.addCurve(
            to: CGPoint(x: cx + 94, y: rect.height * 0.45),
            control1: CGPoint(x: cx - 90, y: rect.height * 0.14),
            control2: CGPoint(x: cx + 90, y: rect.height * 0.14)
        )
        dome.closeSubpath()
        cg.saveGState()
        cg.addPath(dome)
        cg.clip()
        fillLinearGradient(
            cg: cg,
            rect: dome.boundingBox,
            colors: [rgba(0.94, 0.80, 0.54), rgba(0.74, 0.55, 0.28), rgba(0.52, 0.37, 0.18)],
            start: CGPoint(x: cx - 70, y: dome.boundingBox.minY),
            end: CGPoint(x: cx + 80, y: dome.boundingBox.maxY)
        )
        cg.restoreGState()

        // Specular highlight
        cg.saveGState()
        cg.setStrokeColor(rgba(1, 1, 1, 0.32))
        cg.setLineWidth(4)
        cg.setLineCap(.round)
        cg.move(to: CGPoint(x: cx - 58, y: rect.height * 0.34))
        cg.addQuadCurve(to: CGPoint(x: cx - 6, y: rect.height * 0.22), control: CGPoint(x: cx - 44, y: rect.height * 0.23))
        cg.strokePath()
        cg.restoreGState()
    }

    private func drawEspressoArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.94, 0.91, 0.86), rgba(0.85, 0.80, 0.73)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )

        let counterY = rect.height * 0.76
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: counterY, width: rect.width, height: rect.height - counterY),
            colors: [rgba(0.62, 0.47, 0.33), rgba(0.45, 0.32, 0.21)],
            start: CGPoint(x: 0, y: counterY),
            end: CGPoint(x: 0, y: rect.maxY)
        )

        drawRadialGlow(
            cg: cg,
            center: CGPoint(x: rect.width * 0.75, y: rect.height * 0.22),
            radius: rect.width * 0.42,
            inner: rgba(1.0, 0.96, 0.88, 0.65),
            outer: rgba(1.0, 0.96, 0.88, 0.0)
        )

        let bodyRect = CGRect(x: rect.width * 0.24, y: rect.height * 0.16, width: 176, height: counterY - rect.height * 0.16 + 10)
        fillRoundedRect(cg: cg, rect: bodyRect.offsetBy(dx: 14, dy: 8), radius: 18, color: rgba(0, 0, 0, 0.18))

        cg.saveGState()
        cg.addPath(CGPath(roundedRect: bodyRect, cornerWidth: 16, cornerHeight: 16, transform: nil))
        cg.clip()
        fillLinearGradient(
            cg: cg,
            rect: bodyRect,
            colors: [rgba(0.19, 0.20, 0.22), rgba(0.10, 0.11, 0.13)],
            start: CGPoint(x: bodyRect.minX, y: bodyRect.minY),
            end: CGPoint(x: bodyRect.maxX, y: bodyRect.maxY)
        )
        cg.restoreGState()

        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.minX + 38, y: bodyRect.minY + 26, width: 100, height: 42), radius: 10, color: rgba(0.84, 0.86, 0.89))
        let gaugeRect = CGRect(x: bodyRect.midX - 18, y: bodyRect.minY + 30, width: 36, height: 36)
        fillOval(cg: cg, rect: gaugeRect, color: rgba(0.96, 0.95, 0.92))
        cg.saveGState()
        cg.setStrokeColor(rgba(0.78, 0.34, 0.16))
        cg.setLineWidth(2.5)
        cg.move(to: CGPoint(x: gaugeRect.midX, y: gaugeRect.midY))
        cg.addLine(to: CGPoint(x: gaugeRect.midX + 10, y: gaugeRect.midY - 8))
        cg.strokePath()
        cg.restoreGState()

        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.minX + 18, y: bodyRect.minY + 86, width: 140, height: 112), radius: 10, color: rgba(0.26, 0.26, 0.28))
        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.midX - 3, y: bodyRect.minY + 96, width: 6, height: 48), radius: 3, color: rgba(0.65, 0.35, 0.15))
        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.midX - 24, y: bodyRect.minY + 138, width: 48, height: 44), radius: 12, color: rgba(0.96, 0.95, 0.92))

        let cupX = rect.width * 0.66
        fillOval(cg: cg, rect: CGRect(x: cupX - 42, y: counterY + 2, width: 108, height: 18), color: rgba(0, 0, 0, 0.16))
        fillRoundedRect(cg: cg, rect: CGRect(x: cupX - 36, y: counterY - 64, width: 92, height: 70), radius: 22, color: rgba(0.97, 0.96, 0.94))
        cg.saveGState()
        cg.setStrokeColor(rgba(0.97, 0.96, 0.94))
        cg.setLineWidth(7)
        cg.strokeEllipse(in: CGRect(x: cupX + 46, y: counterY - 50, width: 28, height: 34))
        cg.restoreGState()
        fillOval(cg: cg, rect: CGRect(x: cupX - 26, y: counterY - 60, width: 72, height: 14), color: rgba(0.72, 0.44, 0.24))
    }

    private func drawHeadphonesArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.09, 0.11, 0.19), rgba(0.15, 0.19, 0.32), rgba(0.08, 0.10, 0.16)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )

        let cx = rect.midX
        let cy = rect.midY + 6

        for i in 1...4 {
            let r = CGFloat(i) * 58
            cg.saveGState()
            cg.setStrokeColor(rgba(0.45, 0.65, 1.0, 0.16 - CGFloat(i) * 0.025))
            cg.setLineWidth(1.5)
            cg.strokeEllipse(in: CGRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2))
            cg.restoreGState()
        }

        drawRadialGlow(
            cg: cg,
            center: CGPoint(x: cx, y: cy - 20),
            radius: 170,
            inner: rgba(0.38, 0.62, 0.98, 0.28),
            outer: rgba(0.38, 0.62, 0.98, 0.0)
        )

        // Top arch (in flipped Y-down coordinates, clockwise: false draws upper semicircle from pi to 0)
        cg.saveGState()
        cg.setStrokeColor(rgba(0.82, 0.85, 0.90))
        cg.setLineWidth(16)
        cg.setLineCap(.round)
        cg.addArc(center: CGPoint(x: cx, y: cy + 8), radius: 92, startAngle: .pi, endAngle: 0, clockwise: false)
        cg.strokePath()

        cg.setStrokeColor(rgba(0.22, 0.25, 0.34))
        cg.setLineWidth(7)
        cg.addArc(center: CGPoint(x: cx, y: cy + 12), radius: 82, startAngle: .pi * 1.04, endAngle: -.pi * 0.04, clockwise: false)
        cg.strokePath()
        cg.restoreGState()

        for dir: CGFloat in [-1, 1] {
            let cupX = cx + dir * 92
            fillRoundedRect(cg: cg, rect: CGRect(x: cupX - 24, y: cy + 4, width: 48, height: 92), radius: 22, color: rgba(0.78, 0.82, 0.88))
            let cushionX = dir < 0 ? cupX + 8 : cupX - 30
            fillRoundedRect(cg: cg, rect: CGRect(x: cushionX, y: cy + 12, width: 22, height: 76), radius: 11, color: rgba(0.14, 0.16, 0.22))
            let accentX = dir < 0 ? cupX - 10 : cupX + 2
            fillRoundedRect(cg: cg, rect: CGRect(x: accentX, y: cy + 30, width: 8, height: 40), radius: 4, color: rgba(0.38, 0.65, 0.98, 0.85))
        }
    }

    private func drawChairArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.96, 0.94, 0.90), rgba(0.88, 0.84, 0.78)],
            start: .zero,
            end: CGPoint(x: 0, y: rect.maxY)
        )

        let archRect = CGRect(x: rect.width * 0.14, y: rect.height * 0.10, width: rect.width * 0.72, height: rect.height * 0.68)
        let arch = CGMutablePath()
        arch.move(to: CGPoint(x: archRect.minX, y: archRect.maxY))
        arch.addLine(to: CGPoint(x: archRect.minX, y: archRect.minY + archRect.width / 2))
        arch.addArc(
            center: CGPoint(x: archRect.midX, y: archRect.minY + archRect.width / 2),
            radius: archRect.width / 2,
            startAngle: .pi,
            endAngle: 0,
            clockwise: false
        )
        arch.addLine(to: CGPoint(x: archRect.maxX, y: archRect.maxY))
        arch.closeSubpath()
        cg.saveGState()
        cg.setFillColor(rgba(0.82, 0.77, 0.70, 0.78))
        cg.addPath(arch)
        cg.fillPath()
        cg.restoreGState()

        let floorY = rect.height * 0.76
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: floorY, width: rect.width, height: rect.height - floorY),
            colors: [rgba(0.86, 0.82, 0.76), rgba(0.78, 0.73, 0.66)],
            start: CGPoint(x: 0, y: floorY),
            end: CGPoint(x: 0, y: rect.maxY)
        )

        let cx = rect.midX
        fillOval(cg: cg, rect: CGRect(x: cx - 102, y: floorY + 26, width: 204, height: 26), color: rgba(0, 0, 0, 0.14))

        cg.saveGState()
        cg.setStrokeColor(rgba(0.36, 0.24, 0.16))
        cg.setLineWidth(11)
        cg.setLineCap(.round)
        cg.move(to: CGPoint(x: cx - 64, y: floorY - 38))
        cg.addLine(to: CGPoint(x: cx - 80, y: floorY + 34))
        cg.move(to: CGPoint(x: cx + 64, y: floorY - 38))
        cg.addLine(to: CGPoint(x: cx + 80, y: floorY + 34))
        cg.strokePath()
        cg.restoreGState()

        fillRoundedRect(cg: cg, rect: CGRect(x: cx - 88, y: rect.height * 0.40, width: 176, height: 152), radius: 56, color: rgba(0.76, 0.49, 0.36))
        fillRoundedRect(cg: cg, rect: CGRect(x: cx - 102, y: floorY - 82, width: 204, height: 64), radius: 30, color: rgba(0.84, 0.58, 0.44))
        fillRoundedRect(cg: cg, rect: CGRect(x: cx - 72, y: floorY - 72, width: 144, height: 14), radius: 7, color: rgba(1, 1, 1, 0.22))
    }

    private func drawCameraArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.14, 0.16, 0.20), rgba(0.08, 0.09, 0.12)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )

        let cx = rect.midX
        let cy = rect.midY + 12

        drawRadialGlow(
            cg: cg,
            center: CGPoint(x: cx, y: cy - 30),
            radius: 210,
            inner: rgba(0.22, 0.65, 0.62, 0.22),
            outer: rgba(0.22, 0.65, 0.62, 0.0)
        )

        let bodyRect = CGRect(x: cx - 134, y: cy - 82, width: 268, height: 168)
        fillRoundedRect(cg: cg, rect: bodyRect, radius: 24, color: rgba(0.13, 0.14, 0.17))

        let topPlate = CGRect(x: bodyRect.minX, y: bodyRect.minY, width: bodyRect.width, height: 48)
        cg.saveGState()
        cg.addPath(CGPath(roundedRect: bodyRect, cornerWidth: 24, cornerHeight: 24, transform: nil))
        cg.clip()
        fillLinearGradient(
            cg: cg,
            rect: topPlate,
            colors: [rgba(0.88, 0.89, 0.91), rgba(0.68, 0.70, 0.74)],
            start: CGPoint(x: topPlate.minX, y: topPlate.minY),
            end: CGPoint(x: topPlate.maxX, y: topPlate.maxY)
        )
        cg.restoreGState()

        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.maxX - 66, y: bodyRect.minY - 14, width: 34, height: 18), radius: 5, color: rgba(0.78, 0.80, 0.84))
        fillRoundedRect(cg: cg, rect: CGRect(x: bodyRect.minX + 26, y: bodyRect.minY + 13, width: 38, height: 22), radius: 6, color: rgba(0.18, 0.22, 0.29))
        fillOval(cg: cg, rect: CGRect(x: bodyRect.minX + 78, y: bodyRect.minY + 18, width: 12, height: 12), color: rgba(0.86, 0.24, 0.22))

        let lensCenter = CGPoint(x: cx + 12, y: cy + 16)
        let rings: [(CGFloat, CGColor)] = [
            (74, rgba(0.76, 0.78, 0.82)),
            (66, rgba(0.16, 0.17, 0.20)),
            (52, rgba(0.08, 0.11, 0.18)),
            (38, rgba(0.10, 0.30, 0.38)),
            (22, rgba(0.05, 0.08, 0.14)),
        ]
        for (radius, color) in rings {
            fillOval(cg: cg, rect: CGRect(x: lensCenter.x - radius, y: lensCenter.y - radius, width: radius * 2, height: radius * 2), color: color)
        }
        fillOval(cg: cg, rect: CGRect(x: lensCenter.x - 24, y: lensCenter.y - 24, width: 18, height: 14), color: rgba(0.36, 0.88, 0.76, 0.65))
        fillOval(cg: cg, rect: CGRect(x: lensCenter.x + 12, y: lensCenter.y + 10, width: 9, height: 9), color: rgba(1, 1, 1, 0.7))
    }

    private func drawStudioArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.95, 0.95, 0.93), rgba(0.87, 0.88, 0.85)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )

        let sun = CGMutablePath()
        sun.move(to: CGPoint(x: rect.width * 0.46, y: 0))
        sun.addLine(to: CGPoint(x: rect.maxX, y: 0))
        sun.addLine(to: CGPoint(x: rect.maxX, y: rect.height * 0.56))
        sun.addLine(to: CGPoint(x: rect.width * 0.18, y: rect.height * 0.38))
        sun.closeSubpath()
        cg.saveGState()
        cg.setFillColor(rgba(1.0, 0.97, 0.88, 0.55))
        cg.addPath(sun)
        cg.fillPath()
        cg.restoreGState()

        let frameRect = CGRect(x: rect.width * 0.14, y: rect.height * 0.13, width: 150, height: 196)
        fillRoundedRect(cg: cg, rect: frameRect, radius: 4, color: rgba(0.98, 0.97, 0.95))
        cg.saveGState()
        cg.setStrokeColor(rgba(0.22, 0.23, 0.25))
        cg.setLineWidth(6)
        cg.addPath(CGPath(roundedRect: frameRect, cornerWidth: 4, cornerHeight: 4, transform: nil))
        cg.strokePath()
        cg.restoreGState()

        fillOval(cg: cg, rect: CGRect(x: frameRect.minX + 34, y: frameRect.minY + 34, width: 82, height: 82), color: rgba(0.18, 0.42, 0.72, 0.85))
        fillRoundedRect(cg: cg, rect: CGRect(x: frameRect.minX + 46, y: frameRect.minY + 106, width: 68, height: 54), radius: 8, color: rgba(0.88, 0.49, 0.25, 0.85))

        let deskY = rect.height * 0.68
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: deskY, width: rect.width, height: 34),
            colors: [rgba(0.74, 0.59, 0.42), rgba(0.60, 0.46, 0.31)],
            start: CGPoint(x: 0, y: deskY),
            end: CGPoint(x: 0, y: deskY + 34)
        )

        let vaseX = rect.width * 0.67
        fillRoundedRect(cg: cg, rect: CGRect(x: vaseX - 34, y: deskY - 94, width: 68, height: 94), radius: 30, color: rgba(0.27, 0.38, 0.36))
        fillRoundedRect(cg: cg, rect: CGRect(x: vaseX - 18, y: deskY - 120, width: 36, height: 34), radius: 10, color: rgba(0.27, 0.38, 0.36))

        cg.saveGState()
        cg.setStrokeColor(rgba(0.18, 0.44, 0.30))
        cg.setLineWidth(4)
        cg.move(to: CGPoint(x: vaseX, y: deskY - 118))
        cg.addQuadCurve(to: CGPoint(x: vaseX + 38, y: deskY - 196), control: CGPoint(x: vaseX + 8, y: deskY - 164))
        cg.strokePath()
        cg.restoreGState()
        fillOval(cg: cg, rect: CGRect(x: vaseX + 20, y: deskY - 210, width: 38, height: 22), color: rgba(0.24, 0.54, 0.38))
    }

    private func drawCoastalArtwork(cg: CGContext, rect: CGRect) {
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: 0, width: rect.width, height: rect.height * 0.62),
            colors: [rgba(0.18, 0.29, 0.48), rgba(0.55, 0.56, 0.68), rgba(0.94, 0.72, 0.58)],
            start: .zero,
            end: CGPoint(x: 0, y: rect.height * 0.62)
        )

        let sunCenter = CGPoint(x: rect.width * 0.34, y: rect.height * 0.54)
        drawRadialGlow(
            cg: cg,
            center: sunCenter,
            radius: 140,
            inner: rgba(1.0, 0.92, 0.76, 0.85),
            outer: rgba(1.0, 0.92, 0.76, 0.0)
        )
        fillOval(cg: cg, rect: CGRect(x: sunCenter.x - 28, y: sunCenter.y - 28, width: 56, height: 56), color: rgba(1.0, 0.95, 0.84, 0.95))

        let seaY = rect.height * 0.58
        fillLinearGradient(
            cg: cg,
            rect: CGRect(x: 0, y: seaY, width: rect.width, height: rect.height - seaY),
            colors: [rgba(0.28, 0.40, 0.54), rgba(0.13, 0.22, 0.34)],
            start: CGPoint(x: 0, y: seaY),
            end: CGPoint(x: 0, y: rect.maxY)
        )

        for idx in 0..<5 {
            let w = CGFloat(92 - idx * 14)
            let y = seaY + 12 + CGFloat(idx) * 16
            fillRoundedRect(cg: cg, rect: CGRect(x: sunCenter.x - w / 2, y: y, width: w, height: 4), radius: 2, color: rgba(1.0, 0.88, 0.72, 0.38))
        }

        let cliff = CGMutablePath()
        cliff.move(to: CGPoint(x: rect.width * 0.52, y: seaY + 6))
        cliff.addQuadCurve(to: CGPoint(x: rect.width * 0.76, y: rect.height * 0.42), control: CGPoint(x: rect.width * 0.64, y: rect.height * 0.44))
        cliff.addLine(to: CGPoint(x: rect.maxX, y: rect.height * 0.46))
        cliff.addLine(to: CGPoint(x: rect.maxX, y: seaY + 18))
        cliff.closeSubpath()
        cg.saveGState()
        cg.setFillColor(rgba(0.11, 0.16, 0.24))
        cg.addPath(cliff)
        cg.fillPath()
        cg.restoreGState()

        let towerX = rect.width * 0.75
        let towerBaseY = rect.height * 0.44
        fillRoundedRect(cg: cg, rect: CGRect(x: towerX - 7, y: towerBaseY - 46, width: 14, height: 48), radius: 3, color: rgba(0.95, 0.95, 0.94))
        fillRoundedRect(cg: cg, rect: CGRect(x: towerX - 9, y: towerBaseY - 54, width: 18, height: 10), radius: 3, color: rgba(0.85, 0.28, 0.22))
    }

    private func drawFallbackStudioArtwork(cg: CGContext, rect: CGRect, seed: String) {
        let hash = seed.utf8.reduce(0) { ($0 &* 31) &+ Int($1) }
        let step = CGFloat(abs(hash) % 6) / 6.0
        fillLinearGradient(
            cg: cg,
            rect: rect,
            colors: [rgba(0.16 + step * 0.2, 0.20 + (1 - step) * 0.15, 0.32), rgba(0.10, 0.12, 0.19)],
            start: .zero,
            end: CGPoint(x: rect.maxX, y: rect.maxY)
        )
        fillOval(cg: cg, rect: CGRect(x: rect.midX - 72, y: rect.midY - 72, width: 144, height: 144), color: rgba(1, 1, 1, 0.14))
    }
}
