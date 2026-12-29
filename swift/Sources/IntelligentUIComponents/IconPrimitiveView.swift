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
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideTextFlow) private var insideTextFlow
    @Environment(\.colorScheme) private var colorScheme

    private static let weatherIconNames: Set<String> = [
        "sun", "cloud", "cloud-sun", "cloud-rain", "cloud-snow", "cloud-bolt", "wind", "droplets",
    ]

    var body: some View {
        let name = element.props["name"]?.stringValue ?? ""
        let sizeToken = element.props["size"]?.stringValue
        let ptSize = Self.pointSize(for: sizeToken)
        if PrimitiveRegistry.iconAllowlist.contains(name), let sfSymbol = Self.sfSymbolName(for: name) {
            let color = config.tokens.semanticForegroundColor(for: element.props["color"]?.stringValue)
            if let custom = config.iconResolver?(name) {
                let artSize = insideTextFlow ? CGFloat(config.tokens.bodySize + 2) : Self.artworkSize(for: sizeToken)
                custom
                    .renderingMode(.original)
                    .resizable()
                    .scaledToFit()
                    .frame(width: artSize, height: artSize)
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
            } else {
                Image(systemName: sfSymbol)
                    .foregroundStyle(color)
                    .font(.system(size: insideTextFlow ? CGFloat(config.tokens.bodySize) : ptSize))
                    .baselineOffset(insideTextFlow ? -1 : 0)
            }
        } else {
            // Unknown icon safely returns empty view without error (L11).
            EmptyView()
        }
    }

    static func bundledWeatherImage(for iconName: String) -> IUIPlatformImage? {
        guard weatherIconNames.contains(iconName) else { return nil }
        return BundledWeatherIconCache.shared.image(named: iconName)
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

    private static let symbolMap: [String: String] = [
        "arrow-right": "arrow.right", "arrow-left": "arrow.left", "arrow-up": "arrow.up", "arrow-down": "arrow.down",
        "bus": "bus.fill", "calendar": "calendar", "car": "car.fill", "check": "checkmark",
        "check-circle": "checkmark.circle.fill", "chevron-down": "chevron.down", "chevron-left": "chevron.left",
        "chevron-right": "chevron.right", "chevron-up": "chevron.up", "circle": "circle", "clock": "clock",
        "close": "xmark", "cloud": "cloud", "cloud-bolt": "cloud.bolt", "cloud-rain": "cloud.rain",
        "cloud-snow": "cloud.snow", "cloud-sun": "cloud.sun", "copy": "doc.on.doc", "droplets": "drop",
        "external-link": "arrow.up.right.square", "filter": "line.3.horizontal.decrease.circle", "flame": "flame.fill",
        "globe": "globe", "heart": "heart", "info": "info.circle", "link": "link", "list": "list.bullet",
        "location": "location", "mail": "envelope", "map-pin": "mappin.and.ellipse", "menu": "line.3.horizontal",
        "minus": "minus", "more": "ellipsis", "phone": "phone", "plane": "airplane", "plus": "plus",
        "refresh": "arrow.clockwise", "search": "magnifyingglass", "settings": "gearshape",
        "share": "square.and.arrow.up", "ship": "ferry.fill", "sparkles": "sparkles", "star": "star.fill",
        "sun": "sun.max", "tag": "tag", "train": "tram.fill", "trash": "trash",
        "trending-up": "chart.line.uptrend.xyaxis", "user": "person", "warning": "exclamationmark.triangle.fill",
        "wind": "wind",
    ]

    static func sfSymbolName(for iconName: String) -> String? {
        symbolMap[iconName]
    }
}
