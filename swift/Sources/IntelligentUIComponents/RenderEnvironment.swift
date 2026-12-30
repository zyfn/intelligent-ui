import CoreText
import Foundation
import IntelligentUICore
import SwiftUI

/// Host-injectable image loader protocol allowing authenticated CDNs, custom headers, or external caches.
public protocol IntelligentUIImageLoader: Sendable {
    /// Value loaders recreated in body can return the stable identity of
    /// their content scope. Rotate it on an account or credential change.
    var imageCacheScope: UUID? { get }
    func loadImageData(from url: URL) async throws -> Data
}

public extension IntelligentUIImageLoader {
    var imageCacheScope: UUID? { nil }
}

/// Default `URLSession`-backed image loader with in-memory data caching.
public final class DefaultIntelligentUIImageLoader: IntelligentUIImageLoader, @unchecked Sendable {
    public static let shared = DefaultIntelligentUIImageLoader()

    private let session: URLSession
    private let timeoutInterval: TimeInterval
    private let dataCache: NSCache<NSURL, NSData> = {
        let c = NSCache<NSURL, NSData>()
        c.countLimit = 96
        c.totalCostLimit = 32 * 1024 * 1024
        return c
    }()

    public init(session: URLSession = .shared, timeoutInterval: TimeInterval = 5.5) {
        self.session = session
        self.timeoutInterval = timeoutInterval
    }

    public func loadImageData(from url: URL) async throws -> Data {
        if let cached = dataCache.object(forKey: url as NSURL) {
            return cached as Data
        }
        let request = URLRequest(url: url, cachePolicy: .returnCacheDataElseLoad, timeoutInterval: timeoutInterval)
        let (data, response) = try await session.data(for: request)
        if let http = response as? HTTPURLResponse, !(200...299).contains(http.statusCode) {
            throw URLError(.badServerResponse)
        }
        dataCache.setObject(data as NSData, forKey: url as NSURL, cost: data.count)
        return data
    }
}

public struct IntelligentUIRenderConfig: Sendable {
    public let theme: IntelligentUITheme
    public let tokens: ThemeTokens
    public let strings: IntelligentUIStrings
    public let imageLoader: any IntelligentUIImageLoader
    // Value-type loaders have no stable object identity. Their cache scope
    // follows this configuration across theme and dynamic type resolution.
    let imageLoaderScope: UUID?
    public let mediaUrlPolicy: any MediaUrlPolicy
    public let baseURL: URL?
    public let enabledExtendedPrimitives: Set<PrimitiveTag>
    public let onCallback: @Sendable (Int, [PropValue]) -> Void
    public let onAction: @Sendable (ActionEnvelope) -> Void
    public let onImagePreview: (@Sendable (URL, String) -> Void)?
    public let iconResolver: (@Sendable (String) -> Image?)?

    public init(
        theme: IntelligentUITheme = .standard,
        tokens: ThemeTokens? = nil,
        strings: IntelligentUIStrings = .default,
        imageLoader: any IntelligentUIImageLoader = DefaultIntelligentUIImageLoader.shared,
        mediaUrlPolicy: any MediaUrlPolicy = DefaultMediaUrlPolicy(),
        baseURL: URL? = nil,
        enabledExtendedPrimitives: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        onCallback: @escaping @Sendable (Int, [PropValue]) -> Void = { _, _ in },
        onAction: @escaping @Sendable (ActionEnvelope) -> Void = { _ in },
        onImagePreview: (@Sendable (URL, String) -> Void)? = nil,
        iconResolver: (@Sendable (String) -> Image?)? = nil
    ) {
        if let tokens {
            self.theme = .fixed(tokens)
            self.tokens = tokens
        } else {
            self.theme = theme
            self.tokens = theme.light
        }
        self.strings = strings
        self.imageLoader = imageLoader
        self.imageLoaderScope = imageLoader.imageCacheScope ?? (type(of: imageLoader) is AnyClass ? nil : UUID())
        self.mediaUrlPolicy = mediaUrlPolicy
        self.baseURL = baseURL
        self.enabledExtendedPrimitives = enabledExtendedPrimitives
        self.onCallback = onCallback
        self.onAction = onAction
        self.onImagePreview = onImagePreview
        self.iconResolver = iconResolver
    }

    func resolved(
        for colorScheme: ColorScheme,
        fontScale: Double = 1.0,
        valueLoaderScope: UUID? = nil
    ) -> IntelligentUIRenderConfig {
        let resolvedTokens = theme.resolve(isDark: colorScheme == .dark).scaledTypography(by: fontScale)
        let effectiveScope: UUID?
        if let explicit = imageLoader.imageCacheScope {
            effectiveScope = explicit
        } else if type(of: imageLoader) is AnyClass {
            effectiveScope = nil
        } else {
            effectiveScope = valueLoaderScope ?? imageLoaderScope
        }
        return IntelligentUIRenderConfig(
            theme: theme,
            resolvedTokens: resolvedTokens,
            strings: strings,
            imageLoader: imageLoader,
            imageLoaderScope: effectiveScope,
            mediaUrlPolicy: mediaUrlPolicy,
            baseURL: baseURL,
            enabledExtendedPrimitives: enabledExtendedPrimitives,
            onCallback: onCallback,
            onAction: onAction,
            onImagePreview: onImagePreview,
            iconResolver: iconResolver
        )
    }

    private init(
        theme: IntelligentUITheme,
        resolvedTokens: ThemeTokens,
        strings: IntelligentUIStrings,
        imageLoader: any IntelligentUIImageLoader,
        imageLoaderScope: UUID?,
        mediaUrlPolicy: any MediaUrlPolicy,
        baseURL: URL?,
        enabledExtendedPrimitives: Set<PrimitiveTag>,
        onCallback: @escaping @Sendable (Int, [PropValue]) -> Void,
        onAction: @escaping @Sendable (ActionEnvelope) -> Void,
        onImagePreview: (@Sendable (URL, String) -> Void)?,
        iconResolver: (@Sendable (String) -> Image?)?
    ) {
        self.theme = theme
        self.tokens = resolvedTokens
        self.strings = strings
        self.imageLoader = imageLoader
        self.imageLoaderScope = imageLoaderScope
        self.mediaUrlPolicy = mediaUrlPolicy
        self.baseURL = baseURL
        self.enabledExtendedPrimitives = enabledExtendedPrimitives
        self.onCallback = onCallback
        self.onAction = onAction
        self.onImagePreview = onImagePreview
        self.iconResolver = iconResolver
    }
}

private struct InsidePressableKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct InsideGridKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct InsideRowKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct InsideStretchRowKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct CardDepthKey: EnvironmentKey {
    static let defaultValue: Int = 0
}

private struct InsideCarouselKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct GroupedChoiceRowKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

private struct InsideScrollableRowKey: EnvironmentKey {
    static let defaultValue: Bool = false
}

public extension EnvironmentValues {
    var iuiInsidePressable: Bool {
        get { self[InsidePressableKey.self] }
        set { self[InsidePressableKey.self] = newValue }
    }

    var iuiInsideGrid: Bool {
        get { self[InsideGridKey.self] }
        set { self[InsideGridKey.self] = newValue }
    }

    var iuiInsideRow: Bool {
        get { self[InsideRowKey.self] }
        set { self[InsideRowKey.self] = newValue }
    }

    var iuiInsideStretchRow: Bool {
        get { self[InsideStretchRowKey.self] }
        set { self[InsideStretchRowKey.self] = newValue }
    }

    var iuiCardDepth: Int {
        get { self[CardDepthKey.self] }
        set { self[CardDepthKey.self] = newValue }
    }

    var iuiInsideCarousel: Bool {
        get { self[InsideCarouselKey.self] }
        set { self[InsideCarouselKey.self] = newValue }
    }

    var iuiGroupedChoiceRow: Bool {
        get { self[GroupedChoiceRowKey.self] }
        set { self[GroupedChoiceRowKey.self] = newValue }
    }

    var iuiInsideScrollableRow: Bool {
        get { self[InsideScrollableRowKey.self] }
        set { self[InsideScrollableRowKey.self] = newValue }
    }
}

struct IUIElevatedCardChrome: ViewModifier {
    let tokens: ThemeTokens
    var cornerRadius: CGFloat? = nil
    var padding: CGFloat? = nil

    func body(content: Content) -> some View {
        let resolvedRadius = cornerRadius ?? CGFloat(tokens.radiusCard)
        let resolvedPadding = padding ?? CGFloat(tokens.cardPadding(for: "default"))
        let shape = RoundedRectangle(cornerRadius: resolvedRadius, style: .continuous)
        content
            .padding(resolvedPadding)
            .frame(maxWidth: .infinity, alignment: .leading)
            .clipShape(shape)
            .background {
                shape
                    .fill(tokens.cardSurface.swiftUIColor)
                    .shadow(
                        color: Color.black.opacity(tokens.cardShadowOpacity),
                        radius: 6,
                        x: 0,
                        y: 1
                    )
            }
            .overlay {
                shape
                    .strokeBorder(tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    .allowsHitTesting(false)
            }
    }
}

/// Optimistic local input state machine (`hasPendingEvent` gate) preventing
/// slider snap-back and text cursor jump across asynchronous sandbox callbacks.
public struct OptimisticControlState<Value: Equatable>: Equatable, Sendable where Value: Sendable {
    public private(set) var value: Value
    public private(set) var hasPendingEvent: Bool = false
    public private(set) var pendingGeneration: Int = 0

    public init(initialValue: Value) {
        self.value = initialValue
    }

    public mutating func applyLocalEdit(_ next: Value) {
        value = next
        hasPendingEvent = true
        pendingGeneration &+= 1
    }

    /// Reconciles an incoming controlled prop value from the sandbox.
    /// While `hasPendingEvent` is true, ignores stale pre-edit values until
    /// the sandbox echoes back our optimistic value (or interaction finishes).
    public mutating func syncFromSandbox(_ controlledValue: Value?) {
        guard let controlledValue else { return }
        if hasPendingEvent {
            if controlledValue == value {
                hasPendingEvent = false
            }
            return
        }
        value = controlledValue
    }

    public mutating func commitInteractionFinished(remoteValue: Value?) {
        hasPendingEvent = false
        if let remoteValue {
            value = remoteValue
        }
    }
}

extension SemanticRGBA {
    var swiftUIColor: Color {
        Color(red: r, green: g, blue: b, opacity: a)
    }
}

extension ThemeTokens {
    func semanticForegroundColor(for name: String?) -> Color {
        switch name {
        case "secondary":
            return textSecondary?.swiftUIColor ?? .secondary
        case "tertiary":
            return textTertiary?.swiftUIColor ?? Color.secondary.opacity(0.72)
        case "success":
            return successColor.readableInk(on: cardSurface).swiftUIColor
        case "warning":
            return warningColor.readableInk(on: cardSurface).swiftUIColor
        case "danger":
            return dangerColor.readableInk(on: cardSurface).swiftUIColor
        case "info":
            return infoColor.readableInk(on: cardSurface).swiftUIColor
        case "discovery":
            return discoveryColor.readableInk(on: cardSurface).swiftUIColor
        case "highlight":
            return highlightColor.readableInk(on: cardSurface).swiftUIColor
        case "link":
            return (linkColor ?? infoColor).readableInk(on: cardSurface).swiftUIColor
        default:
            return textPrimary?.swiftUIColor ?? .primary
        }
    }

    func surfaceColor(for name: String?) -> Color {
        switch name {
        case "subtle": return cardSoftSurface.swiftUIColor
        case "elevated": return cardSurface.swiftUIColor
        default: return .clear
        }
    }

    func fontForBody(size: Double, weight: Font.Weight) -> Font {
        if let family = bodyFontFamily, !family.isEmpty, weight == .regular, Self.isFontAvailable(family) {
            return .custom(family, fixedSize: CGFloat(size))
        }
        if let family = titleFontFamily, !family.isEmpty, weight != .regular, Self.isFontAvailable(family) {
            return .custom(family, fixedSize: CGFloat(size))
        }
        return .system(size: CGFloat(size), weight: weight)
    }

    func fontForTitle(level: Int) -> Font {
        let size: Double = switch level {
        case 1: title1Size
        case 3: title3Size
        default: title2Size
        }
        if let family = titleFontFamily, !family.isEmpty, Self.isFontAvailable(family) {
            return .custom(family, fixedSize: CGFloat(size))
        }
        return .system(size: CGFloat(size), weight: .semibold)
    }

    func fontForDisplayNumber(size: Double, fallbackWeight: Font.Weight = .bold) -> Font {
        if let family = displayNumberFontFamily, !family.isEmpty, Self.isFontAvailable(family) {
            return .custom(family, fixedSize: CGFloat(size))
        }
        return .system(size: CGFloat(size), weight: fallbackWeight)
    }

    private static let fontAvailabilityCache = FontAvailabilityCache()

    private static func isFontAvailable(_ postScriptName: String) -> Bool {
        fontAvailabilityCache.isAvailable(postScriptName)
    }
}

private final class FontAvailabilityCache: @unchecked Sendable {
    private let lock = NSLock()
    private var cache: [String: Bool] = [:]

    func isAvailable(_ postScriptName: String) -> Bool {
        lock.lock()
        if let hit = cache[postScriptName] {
            lock.unlock()
            return hit
        }
        lock.unlock()
        let ctFont = CTFontCreateWithName(postScriptName as CFString, 16, nil)
        let resolved = CTFontCopyPostScriptName(ctFont) as String
        let available = resolved.caseInsensitiveCompare(postScriptName) == .orderedSame
        lock.lock()
        cache[postScriptName] = available
        lock.unlock()
        return available
    }
}
