import IntelligentUICore
import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

struct TitlePrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideRow) private var insideRow

    var body: some View {
        let level = element.props["level"]?.intValue ?? 2
        let maxLines = element.props["maxLines"]?.intValue
        let truncate = element.props["truncate"]?.boolValue ?? false
        let tabular = element.props["tabularNums"]?.boolValue ?? false
        let textAlign = mapTextAlignment(element.props["textAlign"]?.stringValue)
        let content = store.collectPlainText(nodeId: element.id)

        SwiftUI.Text(content)
            .font(config.tokens.fontForTitle(level: level))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .lineSpacing(2)
            .lineLimit(truncate ? (maxLines ?? 1) : maxLines)
            .multilineTextAlignment(textAlign)
            .fixedSize(horizontal: false, vertical: !truncate && maxLines == nil)
            .modifier(TabularNumsModifier(enabled: tabular))
            .frame(maxWidth: insideRow ? nil : .infinity, alignment: frameAlignment(textAlign))
            .accessibilityAddTraits(.isHeader)
    }
}

struct TextPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let variant = element.props["variant"]?.stringValue ?? "body"
        let colorName = element.props["color"]?.stringValue
        let color = config.tokens.semanticForegroundColor(for: colorName)
        let weight = mapFontWeight(
            weight: element.props["weight"]?.stringValue,
            strong: element.props["strong"]?.boolValue ?? false
        )
        let isItalic = element.props["italic"]?.boolValue ?? false
        let isStrikethrough = element.props["strikethrough"]?.boolValue ?? false
        let maxLines = element.props["maxLines"]?.intValue
        let minLines = element.props["minLines"]?.intValue
        let truncate = element.props["truncate"]?.boolValue ?? false
        let tabular = (element.props["tabularNums"]?.boolValue ?? false) || variant.hasPrefix("number-")
        let textAlign = mapTextAlignment(element.props["textAlign"]?.stringValue)
        let baseSize = resolvedPointSize(for: variant)
        let minHeight: CGFloat? = minLines.map { CGFloat(max(0, $0)) * (baseSize * 1.38) }
        let hasInlineElementChildren = element.children.contains { childId in
            store.element(for: childId) != nil
        }
        let hasDisplayNumber = variant.hasPrefix("number-") || element.children.contains { cid in
            (store.element(for: cid)?.props["variant"]?.stringValue ?? "").hasPrefix("number-")
        }

        Group {
            if hasInlineElementChildren {
                buildInlineText(
                    nodeId: element.id,
                    inheritedColor: colorName,
                    inheritedVariant: variant,
                    inheritedWeight: weight,
                    inheritedTabular: tabular
                )
            } else {
                let content = store.collectPlainText(nodeId: element.id)
                styledLeafText(
                    content,
                    variant: variant,
                    weight: weight,
                    color: color,
                    italic: isItalic,
                    strikethrough: isStrikethrough,
                    tabular: tabular
                )
            }
        }
        .lineSpacing(variant == "body" ? 4.5 : (variant == "caption" ? 3.0 : 2))
        .lineLimit(truncate ? (maxLines ?? 1) : (maxLines ?? (hasDisplayNumber ? 1 : nil)))
        .minimumScaleFactor(hasDisplayNumber ? 0.65 : 1.0)
        .multilineTextAlignment(textAlign)
        .fixedSize(horizontal: false, vertical: true)
        .frame(minHeight: minHeight, alignment: .topLeading)
    }

    private func buildInlineText(
        nodeId: Int,
        inheritedColor: String?,
        inheritedVariant: String,
        inheritedWeight: Font.Weight,
        inheritedTabular: Bool
    ) -> SwiftUI.Text {
        guard let node = store.node(for: nodeId) else { return SwiftUI.Text("") }
        switch node {
        case let .text(leaf):
            return styledLeafText(
                leaf.text,
                variant: inheritedVariant,
                weight: inheritedWeight,
                color: config.tokens.semanticForegroundColor(for: inheritedColor),
                italic: false,
                strikethrough: false,
                tabular: inheritedTabular
            )
        case let .element(el):
            if el.type == "math" {
                let rawLatex = el.props["value"]?.stringValue ?? ""
                let mathColor = config.tokens.semanticForegroundColor(for: inheritedColor)
                let size = resolvedPointSize(for: inheritedVariant)
                return MathParser.parse(rawLatex).inlineSwiftUIText(baseSize: size, color: mathColor)
            }
            if el.type == "badge" {
                let badgeText = store.collectPlainText(nodeId: el.id)
                let badgeColor = config.tokens.semanticForegroundColor(for: el.props["color"]?.stringValue ?? inheritedColor)
                return styledLeafText(
                    "[\(badgeText)]",
                    variant: "caption",
                    weight: .medium,
                    color: badgeColor,
                    italic: false,
                    strikethrough: false,
                    tabular: inheritedTabular
                )
            }
            let v = el.props["variant"]?.stringValue ?? inheritedVariant
            let cName = el.props["color"]?.stringValue ?? inheritedColor
            let c = config.tokens.semanticForegroundColor(for: cName)
            let w: Font.Weight = (el.props["weight"] != nil || el.props["strong"] != nil)
                ? mapFontWeight(weight: el.props["weight"]?.stringValue, strong: el.props["strong"]?.boolValue ?? false)
                : inheritedWeight
            let it = el.props["italic"]?.boolValue ?? false
            let st = el.props["strikethrough"]?.boolValue ?? false
            let tab = (el.props["tabularNums"]?.boolValue ?? false) || inheritedTabular || v.hasPrefix("number-")
            let hasNestedElement = el.children.contains { store.element(for: $0) != nil }
            if !hasNestedElement {
                let text = store.collectPlainText(nodeId: el.id)
                return styledLeafText(text, variant: v, weight: w, color: c, italic: it, strikethrough: st, tabular: tab)
            }
            var combined = SwiftUI.Text("")
            for childId in el.children {
                combined = combined + buildInlineText(
                    nodeId: childId,
                    inheritedColor: cName,
                    inheritedVariant: v,
                    inheritedWeight: w,
                    inheritedTabular: tab
                )
            }
            return combined
        }
    }

    private func styledLeafText(
        _ raw: String,
        variant: String,
        weight: Font.Weight,
        color: Color,
        italic: Bool,
        strikethrough: Bool,
        tabular: Bool
    ) -> SwiftUI.Text {
        let size = resolvedPointSize(for: variant)
        let font = resolvedFont(for: variant, weight: weight)
        var text = renderedText(raw, font: font, baseSize: size)
            .font(font)
            .foregroundStyle(color)
        if italic { text = text.italic() }
        if strikethrough { text = text.strikethrough() }
        if tabular { text = text.monospacedDigit() }
        return text
    }

    private func resolvedPointSize(for variant: String) -> CGFloat {
        switch variant {
        case "caption": return CGFloat(config.tokens.captionSize)
        case "micro": return CGFloat(config.tokens.microSize)
        case "number-sm": return CGFloat(config.tokens.numberSmSize)
        case "number-md": return CGFloat(config.tokens.numberMdSize)
        case "number-lg": return CGFloat(config.tokens.numberLgSize)
        default: return CGFloat(config.tokens.bodySize)
        }
    }

    private func resolvedFont(for variant: String, weight: Font.Weight) -> Font {
        switch variant {
        case "number-lg":
            return config.tokens.fontForDisplayNumber(size: config.tokens.numberLgSize, fallbackWeight: .bold)
        case "number-md":
            return config.tokens.fontForDisplayNumber(size: config.tokens.numberMdSize, fallbackWeight: .bold)
        case "number-sm":
            return config.tokens.fontForDisplayNumber(size: config.tokens.numberSmSize, fallbackWeight: .semibold)
        case "caption":
            return config.tokens.fontForBody(size: config.tokens.captionSize, weight: weight)
        case "micro":
            return config.tokens.fontForBody(size: config.tokens.microSize, weight: weight)
        default:
            return config.tokens.fontForBody(size: config.tokens.bodySize, weight: weight)
        }
    }

    private func renderedText(_ raw: String, font: Font, baseSize: CGFloat) -> SwiftUI.Text {
        if raw.contains("[") || raw.contains("**") || raw.contains("*") || raw.contains("`") || raw.contains("https://") {
            return MarkdownBlockContentView.styledInlineText(
                raw,
                font: font,
                baseSize: baseSize,
                tokens: config.tokens,
                isDark: colorScheme == .dark
            )
        }
        return SwiftUI.Text(raw)
    }

    private func mapFontWeight(weight: String?, strong: Bool) -> Font.Weight {
        if strong { return .semibold }
        switch weight {
        case "medium": return .medium
        case "semibold": return .semibold
        case "bold": return .bold
        default: return .regular
        }
    }
}

struct BadgePrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideGrid) private var insideGrid
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let colorName = element.props["color"]?.stringValue ?? "secondary"
        let variant = element.props["variant"]?.stringValue ?? "soft"
        let pill = element.props["pill"]?.boolValue ?? false
        let isNeutral = colorName == "secondary" || colorName == "default"
        let isDark = colorScheme == .dark
        let base = config.tokens.semanticForegroundColor(for: colorName)
        let content = store.collectPlainText(nodeId: element.id)
        let primaryInk = config.tokens.semanticForegroundColor(for: "default")
        let fg: Color = variant == "solid"
            ? config.tokens.onAccentColor.swiftUIColor
            : (isNeutral ? primaryInk.opacity(isDark ? 0.86 : 0.76) : base)
        let bg: Color = variant == "solid"
            ? (isNeutral ? primaryInk.opacity(0.84) : base)
            : (isNeutral
                ? Color.primary.opacity(isDark ? 0.13 : 0.058)
                : base.opacity(isDark ? 0.18 : 0.09))

        SwiftUI.Text(content)
            .font(.system(size: CGFloat(max(11, config.tokens.captionSize - 1)), weight: .medium))
            .monospacedDigit()
            .lineLimit(1)
            .fixedSize(horizontal: !insideGrid, vertical: false)
            .foregroundStyle(fg)
            .padding(.horizontal, 8.5)
            .padding(.vertical, 3.5)
            .background(bg)
            .clipShape(RoundedRectangle(cornerRadius: pill ? 999 : CGFloat(config.tokens.radiusSmall), style: .continuous))
    }
}

struct MarkdownPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let raw = element.props["children"]?.stringValue ?? store.collectPlainText(nodeId: element.id)
        MarkdownBlockContentView(raw: raw, config: config)
    }
}

#if canImport(UIKit)
typealias IUIPlatformImage = UIImage
#elseif canImport(AppKit)
typealias IUIPlatformImage = NSImage
#endif

@MainActor
public enum IUIImageLoadCoordinator {
    public internal(set) static var inFlightCount: Int = 0
}

final class IUIImageCache: @unchecked Sendable {
    static let shared = IUIImageCache()
    private let cache: NSCache<NSURL, IUIPlatformImage> = {
        let c = NSCache<NSURL, IUIPlatformImage>()
        c.countLimit = 96
        c.totalCostLimit = 48 * 1024 * 1024
        return c
    }()

    func image(for url: URL) -> IUIPlatformImage? {
        cache.object(forKey: url as NSURL)
    }

    func store(_ image: IUIPlatformImage, for url: URL, byteCount: Int) {
        cache.setObject(image, forKey: url as NSURL, cost: byteCount)
    }

    static func decode(from data: Data) -> IUIPlatformImage? {
        #if canImport(UIKit)
        UIImage(data: data)
        #elseif canImport(AppKit)
        NSImage(data: data)
        #endif
    }

    static func swiftUIImage(_ image: IUIPlatformImage) -> SwiftUI.Image {
        #if canImport(UIKit)
        SwiftUI.Image(uiImage: image)
        #elseif canImport(AppKit)
        SwiftUI.Image(nsImage: image)
        #endif
    }
}

private struct CachedRemoteImageView: View {
    let url: URL
    let alt: String
    let validRatio: CGFloat?
    let useContain: Bool
    let constrainedSize: CGSize?
    let radius: CGFloat
    let hideOnFailure: Bool
    let fallbackText: String
    let surfaceColor: Color
    let imageLoader: any IntelligentUIImageLoader
    let onPreview: (() -> Void)?

    @State private var loaded: IUIPlatformImage?
    @State private var failed = false
    @State private var shimmerPhase: CGFloat = -1

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

        Group {
            if let image = loaded ?? IUIImageCache.shared.image(for: url) {
                loadedImageView(image: image, shape: shape)
                    .onTapGesture { onPreview?() }
                    .accessibilityLabel(alt)
            } else if failed {
                if !hideOnFailure {
                    VStack(spacing: 4) {
                        Image(systemName: "photo")
                            .foregroundStyle(.secondary)
                        if constrainedSize == nil && !fallbackText.isEmpty {
                            SwiftUI.Text(fallbackText)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                                .lineLimit(2)
                                .multilineTextAlignment(.center)
                        }
                    }
                    .padding(constrainedSize == nil ? 12 : 8)
                    .frame(width: constrainedSize?.width, height: constrainedSize?.height)
                    .frame(
                        maxWidth: constrainedSize == nil ? .infinity : nil,
                        minHeight: constrainedSize?.height ?? 96
                    )
                    .background(surfaceColor)
                    .clipShape(shape)
                    .accessibilityLabel(alt)
                }
            } else {
                shimmerView(shape: shape)
            }
        }
        .task(id: url) {
            if let cached = IUIImageCache.shared.image(for: url) {
                loaded = cached
                failed = false
                return
            }
            failed = false
            IUIImageLoadCoordinator.inFlightCount += 1
            defer { IUIImageLoadCoordinator.inFlightCount = max(0, IUIImageLoadCoordinator.inFlightCount - 1) }
            do {
                let data = try await imageLoader.loadImageData(from: url)
                if let decoded = IUIImageCache.decode(from: data) {
                    IUIImageCache.shared.store(decoded, for: url, byteCount: data.count)
                    loaded = decoded
                } else {
                    failed = true
                }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }

    @ViewBuilder
    private func loadedImageView(image: IUIPlatformImage, shape: RoundedRectangle) -> some View {
        if let constrainedSize {
            Color.clear
                .frame(width: constrainedSize.width, height: constrainedSize.height)
                .overlay { fittedOverlayImage(image, shape: shape) }
                .clipped()
                .clipShape(shape)
                .contentShape(shape)
        } else if let validRatio {
            Color.clear
                .frame(maxWidth: .infinity)
                .aspectRatio(validRatio, contentMode: .fit)
                .fixedSize(horizontal: false, vertical: true)
                .overlay { fittedOverlayImage(image, shape: shape) }
                .clipped()
                .clipShape(shape)
                .contentShape(shape)
        } else {
            IUIImageCache.swiftUIImage(image)
                .resizable()
                .scaledToFit()
                .clipShape(shape)
                .contentShape(shape)
                .frame(height: 160)
                .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder
    private func fittedOverlayImage(_ image: IUIPlatformImage, shape: RoundedRectangle) -> some View {
        if useContain {
            IUIImageCache.swiftUIImage(image)
                .resizable()
                .scaledToFit()
                .clipShape(shape)
        } else {
            IUIImageCache.swiftUIImage(image)
                .resizable()
                .scaledToFill()
        }
    }

    @ViewBuilder
    private func shimmerView(shape: RoundedRectangle) -> some View {
        let shimmerOverlay = LinearGradient(
            colors: [.clear, Color.white.opacity(0.28), .clear],
            startPoint: .leading,
            endPoint: .trailing
        )
        .offset(x: shimmerPhase * 220)

        Group {
            if let constrainedSize {
                Rectangle()
                    .fill(surfaceColor)
                    .overlay(shimmerOverlay)
                    .frame(width: constrainedSize.width, height: constrainedSize.height)
            } else if let validRatio {
                Color.clear
                    .frame(maxWidth: .infinity)
                    .aspectRatio(validRatio, contentMode: .fit)
                    .fixedSize(horizontal: false, vertical: true)
                    .overlay {
                        Rectangle()
                            .fill(surfaceColor)
                            .overlay(shimmerOverlay)
                    }
            } else {
                Rectangle()
                    .fill(surfaceColor)
                    .overlay(shimmerOverlay)
                    .frame(height: 148)
                    .frame(maxWidth: .infinity)
            }
        }
        .clipped()
        .clipShape(shape)
        .onAppear {
            withAnimation(.linear(duration: 1.25).repeatForever(autoreverses: false)) {
                shimmerPhase = 1.4
            }
        }
    }
}

struct ImagePrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        let src = element.props["src"]?.stringValue ?? ""
        let alt = element.props["alt"]?.stringValue ?? ""
        let fallbackText = element.props["fallback"]?.stringValue ?? alt
        let hideOnFailure = element.props["hideOnFailure"]?.boolValue ?? false
        let rawRatio = element.props["aspectRatio"]?.numberValue
        let validRatio: CGFloat? = rawRatio.flatMap { ($0.isFinite && $0 > 0) ? CGFloat($0) : nil }
        // Extreme aspect-ratio protection (L11): force `.fit` (`contain`) so content isn't cropped away.
        let isExtremeRatio = validRatio.map { $0 > 3.0 || $0 < 0.33 } ?? false
        let requestedFit = element.props["fit"]?.stringValue ?? "cover"
        let useContain = isExtremeRatio || requestedFit == "contain"
        let radius: CGFloat = CGFloat(
            element.props["radius"]?.stringValue != nil
                ? config.tokens.cornerRadius(for: element.props["radius"]?.stringValue)
                : config.tokens.radiusMedia
        )
        let constrainedSize = Self.resolvedSize(
            sizeToken: element.props["size"]?.stringValue,
            aspectRatio: validRatio,
            isAccessibilitySize: dynamicTypeSize.isAccessibilitySize
        )
        let resolvedURL = Self.resolveURL(src, baseURL: config.baseURL)

        if let url = resolvedURL, config.mediaUrlPolicy.isAllowed(url: url) {
            CachedRemoteImageView(
                url: url,
                alt: alt,
                validRatio: validRatio,
                useContain: useContain,
                constrainedSize: constrainedSize,
                radius: radius,
                hideOnFailure: hideOnFailure,
                fallbackText: fallbackText,
                surfaceColor: config.tokens.cardSoftSurface.swiftUIColor,
                imageLoader: config.imageLoader,
                onPreview: { config.onImagePreview?(url, alt) }
            )
        } else if !hideOnFailure {
            placeholderView(
                label: fallbackText.isEmpty ? config.strings.imageUnavailable : fallbackText,
                constrainedSize: constrainedSize
            )
            .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
        }
    }

    static func resolvedSize(
        sizeToken: String?,
        aspectRatio: CGFloat?,
        isAccessibilitySize: Bool
    ) -> CGSize? {
        guard let token = sizeToken?.lowercased(), token != "full" else { return nil }
        switch token {
        case "thumb":
            guard !isAccessibilitySize else { return nil }
            let isPortrait = aspectRatio.map { $0 < 0.85 } ?? false
            return isPortrait ? CGSize(width: 96, height: 128) : CGSize(width: 88, height: 88)
        case "sm":
            let w: CGFloat = 120
            let h = aspectRatio.map { max(48, min(240, w / $0)) } ?? 120
            return CGSize(width: w, height: h)
        case "md":
            let w: CGFloat = 180
            let h = aspectRatio.map { max(64, min(320, w / $0)) } ?? 135
            return CGSize(width: w, height: h)
        case "lg":
            let w: CGFloat = 260
            let h = aspectRatio.map { max(80, min(400, w / $0)) } ?? 180
            return CGSize(width: w, height: h)
        default:
            return nil
        }
    }

    private static func resolveURL(_ src: String, baseURL: URL?) -> URL? {
        let trimmed = src.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasPrefix("//") {
            return URL(string: "https:" + trimmed)
        }
        if trimmed.lowercased().hasPrefix("http://"),
           let candidate = URL(string: trimmed),
           let host = candidate.host?.lowercased(),
           host != "127.0.0.1", host != "localhost", host != "::1" {
            var comps = URLComponents(url: candidate, resolvingAgainstBaseURL: false)
            comps?.scheme = "https"
            if let upgraded = comps?.url { return upgraded }
        }
        if let base = baseURL, trimmed.hasPrefix("/"),
           let rel = URL(string: trimmed, relativeTo: base)?.absoluteURL {
            return rel
        }
        return URL(string: trimmed)
    }

    private func placeholderView(label: String, constrainedSize: CGSize?) -> some View {
        VStack(spacing: 4) {
            Image(systemName: "photo")
                .foregroundStyle(.secondary)
            if constrainedSize == nil && !label.isEmpty {
                SwiftUI.Text(label)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
                    .multilineTextAlignment(.center)
            }
        }
        .padding(constrainedSize == nil ? 12 : 8)
        .frame(width: constrainedSize?.width, height: constrainedSize?.height)
        .frame(
            maxWidth: constrainedSize == nil ? .infinity : nil,
            minHeight: constrainedSize?.height ?? 96
        )
        .background(Color.secondary.opacity(0.08))
    }
}

struct IconPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideTextFlow) private var insideTextFlow

    var body: some View {
        let name = element.props["name"]?.stringValue ?? ""
        let sizeToken = element.props["size"]?.stringValue
        let ptSize = Self.pointSize(for: sizeToken)
        if PrimitiveRegistry.iconAllowlist.contains(name), let sfSymbol = Self.sfSymbolName(for: name) {
            let color = config.tokens.semanticForegroundColor(for: element.props["color"]?.stringValue)
            if name == "circle", sizeToken == "xs" {
                Circle()
                    .fill(color)
                    .frame(width: 6, height: 6)
                    .frame(width: 12, height: max(12, CGFloat(config.tokens.bodySize) * 1.15))
            } else if name == "circle" {
                let ring = Circle().strokeBorder(color, lineWidth: 2).frame(width: ptSize, height: ptSize)
                if sizeToken == "sm" {
                    ring.frame(width: max(14, ptSize), height: max(14, CGFloat(config.tokens.bodySize) * 1.25))
                } else {
                    ring
                }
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

    static func pointSize(for sizeToken: String?) -> CGFloat {
        switch sizeToken?.lowercased() {
        case "xs": return 6
        case "sm": return 12
        case "lg": return 22
        default: return 16
        }
    }

    static func sfSymbolName(for iconName: String) -> String? {
        switch iconName {
        case "arrow-right": return "arrow.right"
        case "arrow-left": return "arrow.left"
        case "arrow-up": return "arrow.up"
        case "arrow-down": return "arrow.down"
        case "bus": return "bus.fill"
        case "calendar": return "calendar"
        case "car": return "car.fill"
        case "check": return "checkmark"
        case "check-circle": return "checkmark.circle.fill"
        case "chevron-down": return "chevron.down"
        case "chevron-left": return "chevron.left"
        case "chevron-right": return "chevron.right"
        case "chevron-up": return "chevron.up"
        case "circle": return "circle"
        case "clock": return "clock"
        case "close": return "xmark"
        case "copy": return "doc.on.doc"
        case "external-link": return "arrow.up.right.square"
        case "filter": return "line.3.horizontal.decrease.circle"
        case "flame": return "flame.fill"
        case "globe": return "globe"
        case "heart": return "heart"
        case "info": return "info.circle"
        case "link": return "link"
        case "list": return "list.bullet"
        case "location": return "location"
        case "mail": return "envelope"
        case "map-pin": return "mappin.and.ellipse"
        case "menu": return "line.3.horizontal"
        case "minus": return "minus"
        case "more": return "ellipsis"
        case "phone": return "phone"
        case "plane": return "airplane"
        case "plus": return "plus"
        case "refresh": return "arrow.clockwise"
        case "search": return "magnifyingglass"
        case "settings": return "gearshape"
        case "share": return "square.and.arrow.up"
        case "ship": return "ferry.fill"
        case "sparkles": return "sparkles"
        case "star": return "star.fill"
        case "tag": return "tag"
        case "train": return "tram.fill"
        case "trash": return "trash"
        case "trending-up": return "chart.line.uptrend.xyaxis"
        case "user": return "person"
        case "warning": return "exclamationmark.triangle.fill"
        default: return nil
        }
    }
}

struct LoadingPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let variant = element.props["variant"]?.stringValue ?? "skeleton"
        let label = element.props["label"]?.stringValue

        if variant == "spinner" {
            HStack(spacing: 8) {
                ProgressView()
                if let label, !label.isEmpty {
                    SwiftUI.Text(label)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 8) {
                RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusSmall))
                    .fill(Color.secondary.opacity(0.14))
                    .frame(height: 16)
                RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusSmall))
                    .fill(Color.secondary.opacity(0.10))
                    .frame(height: 16)
                    .frame(maxWidth: 220, alignment: .leading)
                if let label, !label.isEmpty {
                    SwiftUI.Text(label)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

struct PopoverPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @State private var isPresented: Bool = false

    var body: some View {
        let triggerId = element.children.first { store.element(for: $0)?.type == "popover-trigger" }
        let contentId = element.children.first { store.element(for: $0)?.type == "popover-content" }
        let triggerAria = triggerId.flatMap { store.element(for: $0)?.props["ariaLabel"]?.stringValue }
        let sideRaw = contentId.flatMap { store.element(for: $0)?.props["side"]?.stringValue }
        let arrowEdge: Edge = switch sideRaw {
        case "top": .bottom
        case "bottom": .top
        case "left": .trailing
        case "right": .leading
        default: .top
        }
        let controlledOpen = element.props["open"]?.boolValue
        let onOpenChange = element.props["onOpenChange"]?.callbackId

        let binding = Binding<Bool>(
            get: { controlledOpen ?? isPresented },
            set: { next in
                isPresented = next
                if let onOpenChange {
                    config.onCallback(onOpenChange, [.bool(next)])
                }
            }
        )

        Group {
            if let triggerId {
                Button {
                    binding.wrappedValue.toggle()
                } label: {
                    PrimitiveNodeView(store: store, nodeId: triggerId, config: config)
                }
                .buttonStyle(.plain)
                .modifier(OptionalAccessibilityLabelModifier(label: triggerAria))
            }
        }
        .popover(isPresented: binding, arrowEdge: arrowEdge) {
            if let contentId {
                PrimitiveNodeView(store: store, nodeId: contentId, config: config)
                    .padding(CGFloat(config.tokens.spacing.cardSoftPadding))
            }
        }
    }
}

private struct OptionalAccessibilityLabelModifier: ViewModifier {
    let label: String?
    func body(content: Content) -> some View {
        if let label, !label.isEmpty {
            content.accessibilityLabel(label)
        } else {
            content
        }
    }
}

private struct TabularNumsModifier: ViewModifier {
    let enabled: Bool
    func body(content: Content) -> some View {
        if enabled {
            content.monospacedDigit()
        } else {
            content
        }
    }
}

private func mapTextAlignment(_ raw: String?) -> TextAlignment {
    switch raw {
    case "center": return .center
    case "end": return .trailing
    default: return .leading
    }
}

private func frameAlignment(_ align: TextAlignment) -> Alignment {
    switch align {
    case .center: return .center
    case .trailing: return .trailing
    default: return .leading
    }
}
