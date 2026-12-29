import Foundation
import SwiftUI

struct ParsedLucideIcon: Sendable {
    let strokePath: Path
    let fillPath: Path?
}

private struct RawLucideCatalog: Decodable {
    let version: String
    let aliases: [String: String]
    let icons: [String: [String]]
}

/// Thread-safe, lazy-loaded catalog of the full open-source Lucide icon library
/// bundled as compact normalized 24×24 vector paths (`Resources/lucide-icons.json`).
public final class LucideIconCatalog: @unchecked Sendable {
    public static let shared = LucideIconCatalog()

    private let lock = NSLock()
    private let versionString: String
    private let aliases: [String: String]
    private let rawIcons: [String: [String]]
    private let compactLookup: [String: String]
    private var parsedCache: [String: ParsedLucideIcon] = [:]

    private init() {
        guard let url = Bundle.module.url(forResource: "lucide-icons", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let decoded = try? JSONDecoder().decode(RawLucideCatalog.self, from: data) else {
            self.versionString = "0.0.0"
            self.aliases = [:]
            self.rawIcons = [:]
            self.compactLookup = [:]
            return
        }
        self.versionString = decoded.version
        self.aliases = decoded.aliases
        self.rawIcons = decoded.icons

        var compact: [String: String] = [:]
        compact.reserveCapacity(decoded.icons.count + decoded.aliases.count)
        for name in decoded.icons.keys.sorted() {
            let key = name.replacingOccurrences(of: "-", with: "")
            if compact[key] == nil {
                compact[key] = name
            }
        }
        for (alias, target) in decoded.aliases.sorted(by: { $0.key < $1.key }) {
            let key = alias.replacingOccurrences(of: "-", with: "")
            if compact[key] == nil {
                compact[key] = target
            }
        }
        self.compactLookup = compact
    }

    /// Bundled Lucide upstream version (e.g. `"1.96.0"`).
    public var version: String { versionString }

    /// Total number of canonical Lucide icons bundled.
    public var iconCount: Int { rawIcons.count }

    /// Resolve any Lucide kebab-case name (or official/legacy alias) to its canonical icon name.
    public func resolveCanonicalName(for rawName: String) -> String? {
        let normalized = rawName
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: "_", with: "-")
        guard !normalized.isEmpty else { return nil }
        if rawIcons[normalized] != nil {
            return normalized
        }
        if let target = aliases[normalized], rawIcons[target] != nil {
            return target
        }
        let compactKey = normalized.replacingOccurrences(of: "-", with: "")
        if let target = compactLookup[compactKey], rawIcons[target] != nil {
            return target
        }
        return nil
    }

    public func contains(_ rawName: String) -> Bool {
        resolveCanonicalName(for: rawName) != nil
    }

    func parsedIcon(named rawName: String) -> ParsedLucideIcon? {
        guard let canonical = resolveCanonicalName(for: rawName) else { return nil }
        lock.lock()
        if let cached = parsedCache[canonical] {
            lock.unlock()
            return cached
        }
        lock.unlock()

        guard let paths = rawIcons[canonical], let strokeString = paths.first else { return nil }
        let strokePath = Self.parseNormalizedPath(strokeString)
        let fillPath = paths.count > 1 ? Self.parseNormalizedPath(paths[1]) : nil
        let parsed = ParsedLucideIcon(strokePath: strokePath, fillPath: fillPath)

        lock.lock()
        parsedCache[canonical] = parsed
        lock.unlock()
        return parsed
    }

    /// Parses pre-normalized absolute SVG path commands (`M`, `L`, `C`, `Q`, `Z`) in 24×24 coordinates.
    static func parseNormalizedPath(_ source: String) -> Path {
        var path = Path()
        let bytes = Array(source.utf8)
        let count = bytes.count
        var index = 0

        @inline(__always)
        func skipSpaces() {
            while index < count && bytes[index] == 32 { // ' '
                index += 1
            }
        }

        @inline(__always)
        func readDouble() -> CGFloat {
            skipSpaces()
            let start = index
            if index < count && bytes[index] == 45 { // '-'
                index += 1
            }
            while index < count {
                let b = bytes[index]
                if (b >= 48 && b <= 57) || b == 46 { // '0'...'9' or '.'
                    index += 1
                } else {
                    break
                }
            }
            guard index > start else { return 0 }
            let slice = String(decoding: bytes[start..<index], as: UTF8.self)
            return CGFloat(Double(slice) ?? 0)
        }

        while index < count {
            skipSpaces()
            guard index < count else { break }
            let cmd = bytes[index]
            index += 1
            switch cmd {
            case 77: // 'M'
                let x = readDouble()
                let y = readDouble()
                path.move(to: CGPoint(x: x, y: y))
            case 76: // 'L'
                let x = readDouble()
                let y = readDouble()
                path.addLine(to: CGPoint(x: x, y: y))
            case 81: // 'Q'
                let cx = readDouble()
                let cy = readDouble()
                let x = readDouble()
                let y = readDouble()
                path.addQuadCurve(to: CGPoint(x: x, y: y), control: CGPoint(x: cx, y: cy))
            case 67: // 'C'
                let x1 = readDouble()
                let y1 = readDouble()
                let x2 = readDouble()
                let y2 = readDouble()
                let x = readDouble()
                let y = readDouble()
                path.addCurve(
                    to: CGPoint(x: x, y: y),
                    control1: CGPoint(x: x1, y: y1),
                    control2: CGPoint(x: x2, y: y2)
                )
            case 90: // 'Z'
                path.closeSubpath()
            default:
                break
            }
        }
        return path
    }
}

private struct LucideScaledShape: Shape {
    let basePath: Path

    func path(in rect: CGRect) -> Path {
        let scale = min(rect.width, rect.height) / 24.0
        guard scale > 0 else { return Path() }
        let dx = rect.minX + (rect.width - 24.0 * scale) * 0.5
        let dy = rect.minY + (rect.height - 24.0 * scale) * 0.5
        let transform = CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: dx, ty: dy)
        return basePath.applying(transform)
    }
}

struct LucideVectorIconView: View {
    let icon: ParsedLucideIcon
    let size: CGFloat
    var lineWidth: CGFloat? = nil

    var body: some View {
        let resolvedLineWidth = lineWidth ?? max(1.25, size * (2.0 / 24.0))
        ZStack {
            LucideScaledShape(basePath: icon.strokePath)
                .stroke(
                    style: StrokeStyle(
                        lineWidth: resolvedLineWidth,
                        lineCap: .round,
                        lineJoin: .round
                    )
                )
            if let fillPath = icon.fillPath {
                LucideScaledShape(basePath: fillPath)
                    .fill()
            }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
