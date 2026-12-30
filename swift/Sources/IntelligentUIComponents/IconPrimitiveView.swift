import IntelligentUICore
import SwiftUI

private final class BundledWeatherIconCache: @unchecked Sendable {
    static let shared = BundledWeatherIconCache()
    private let lock = NSLock()
    private var cache: [String: IUIPlatformImage] = [:]

    func image(named name: String) -> IUIPlatformImage? {
        lock.lock()
        if let hit = cache[name] {
            lock.unlock()
            return hit
        }
        lock.unlock()
        guard let url = Bundle.module.url(forResource: name, withExtension: "png", subdirectory: "WeatherIcons")
                ?? Bundle.module.url(forResource: name, withExtension: "png"),
              let data = try? Data(contentsOf: url),
              let decoded = IUIImageCache.decode(from: data) else {
            return nil
        }
        lock.lock()
        cache[name] = decoded
        lock.unlock()
        return decoded
    }
}

struct IconPrimitiveView: View {
    @Environment(\.iuiCompactDetails) private var compactDetails
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideTextFlow) private var insideTextFlow
    @Environment(\.colorScheme) private var colorScheme

    /// Weather icons overridden by bundled 3D PNG artwork on top of the Lucide library.
    static let weatherIconNames: Set<String> = [
        "sun", "cloud", "cloud-sun", "cloud-rain", "cloud-snow", "cloud-bolt", "cloud-lightning", "wind", "droplets",
    ]

    var body: some View {
        let rawName = element.props["name"]?.stringValue ?? ""
        let name = rawName.trimmingCharacters(in: .whitespacesAndNewlines).lowercased().replacingOccurrences(of: "_", with: "-")
        let sizeToken = element.props["size"]?.stringValue
        let ptSize = Self.pointSize(for: sizeToken)
        let color = config.tokens.semanticForegroundColor(for: element.props["color"]?.stringValue)

        if !rawName.isEmpty, let custom = config.iconResolver?(rawName) ?? config.iconResolver?(name) {
            let artSize = insideTextFlow ? CGFloat(config.tokens.bodySize + 2) : Self.artworkSize(for: sizeToken)
            custom
                .renderingMode(.original)
                .resizable()
                .scaledToFit()
                .frame(width: artSize, height: artSize)
        } else if compactDetails, let symbol = Self.compactSymbol(named: name) {
            Image(systemName: symbol).resizable().scaledToFit()
                .frame(width: ptSize, height: ptSize)
                .foregroundStyle(color)
        } else if Self.weatherIconNames.contains(name), let artwork = Self.bundledWeatherImage(for: name) {
            let artSize = insideTextFlow ? CGFloat(config.tokens.bodySize + 2) : Self.artworkSize(for: sizeToken)
            IUIImageCache.swiftUIImage(artwork)
                .renderingMode(.original)
                .resizable()
                .scaledToFit()
                .frame(width: artSize, height: artSize)
                .shadow(color: Color.black.opacity(colorScheme == .dark ? 0.28 : 0.10), radius: 2.5, x: 0, y: 1)
        } else if name == "circle" {
            Circle()
                .strokeBorder(color, lineWidth: sizeToken == "xs" ? 1.5 : 2)
                .frame(width: ptSize, height: ptSize)
        } else if let lucideIcon = LucideIconCatalog.shared.parsedIcon(named: name) {
            let glyphSize = insideTextFlow ? CGFloat(config.tokens.bodySize) : ptSize
            LucideVectorIconView(icon: lucideIcon, size: glyphSize)
                .foregroundStyle(color)
                .offset(y: insideTextFlow ? 1 : 0)
        } else {
            // Unknown icon safely returns empty view without error (L11).
            EmptyView()
        }
    }

    private static func compactSymbol(named name: String) -> String? {
        switch name {
        case "train": "tram.fill"
        case "plane": "airplane"
        case "bus": "bus.fill"
        case "car": "car.fill"
        case "ship": "ferry.fill"
        default: nil
        }
    }

    static func bundledWeatherImage(for iconName: String) -> IUIPlatformImage? {
        let key = iconName == "cloud-lightning" ? "cloud-bolt" : iconName
        guard weatherIconNames.contains(iconName) else { return nil }
        return BundledWeatherIconCache.shared.image(named: key)
    }

    static func artworkSize(for sizeToken: String?) -> CGFloat {
        switch sizeToken?.lowercased() {
        case "xs": return 14
        case "sm": return 20
        case "lg": return 42
        default: return 24
        }
    }

    static func pointSize(for sizeToken: String?) -> CGFloat {
        switch sizeToken?.lowercased() {
        case "xs": return 6
        case "sm": return 12
        case "lg": return 22
        default: return 18
        }
    }

    static func canRenderGlyph(named rawName: String, config: IntelligentUIRenderConfig) -> Bool {
        let trimmed = rawName.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        if config.iconResolver?(trimmed) != nil {
            return true
        }
        return LucideIconCatalog.shared.contains(trimmed)
    }
}

struct ButtonIconGlyphView: View {
    let name: String
    let size: CGFloat
    let lineWidth: CGFloat
    let config: IntelligentUIRenderConfig

    var body: some View {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if let custom = config.iconResolver?(trimmed) {
            custom
                .renderingMode(.template)
                .resizable()
                .scaledToFit()
                .frame(width: size, height: size)
        } else if let lucideIcon = LucideIconCatalog.shared.parsedIcon(named: trimmed) {
            LucideVectorIconView(icon: lucideIcon, size: size, lineWidth: lineWidth)
        }
    }
}
