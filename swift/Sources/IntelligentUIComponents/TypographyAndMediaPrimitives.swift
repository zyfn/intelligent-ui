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

        SwiftUI.Text(ReadingTypography.display(content))
            .font(config.tokens.fontForTitle(level: level))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .lineSpacing(CGFloat(max(2, config.tokens.spacing.captionLineSpacing * 0.5)))
            .lineLimit(truncate ? (maxLines ?? 1) : maxLines)
            .multilineTextAlignment(textAlign)
            .fixedSize(horizontal: false, vertical: true)
            .modifier(TabularNumsModifier(enabled: tabular))
            .frame(maxWidth: insideRow ? nil : .infinity, alignment: frameAlignment(textAlign))
            .accessibilityAddTraits(.isHeader)
    }
}

struct TextPrimitiveView: View {
    @Environment(\.iuiCompactDetails) private var compactDetails
    @Environment(\.iuiValueFooter) private var valueFooter
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.iuiInsideRow) private var insideRow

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
        let requestedAlignment = element.props["textAlign"]?.stringValue
        let textAlign = mapTextAlignment(requestedAlignment)
        let baseSize = resolvedPointSize(for: variant)
        let minHeight: CGFloat? = minLines.map { CGFloat(max(0, $0)) * (baseSize * 1.38) }
        let hasInlineElementChildren = element.children.contains { childId in
            store.element(for: childId) != nil
        }
        let hasDisplayNumber = variant.hasPrefix("number-") || element.children.contains { cid in
            (store.element(for: cid)?.props["variant"]?.stringValue ?? "").hasPrefix("number-")
        }

        let lineGap: CGFloat = switch variant {
        case "body": CGFloat(config.tokens.spacing.bodyLineSpacing)
        case "caption": CGFloat(config.tokens.spacing.captionLineSpacing)
        default: CGFloat(max(2, config.tokens.spacing.captionLineSpacing * 0.5))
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
        .lineSpacing(lineGap)
        .lineLimit(truncate ? (maxLines ?? 1) : (maxLines ?? (hasDisplayNumber || (valueFooter && isStrikethrough) ? 1 : nil)))
        .minimumScaleFactor(hasDisplayNumber ? (valueFooter ? 0.5 : 0.65) : 1.0)
        .padding(.vertical, compactDetails && !valueFooter && variant == "caption" ? 1 : 0)
        .multilineTextAlignment(textAlign)
        .fixedSize(horizontal: false, vertical: true)
        // Single-line text needs a bounded line box to align in. Unspecified
        // alignment continues to follow the parent, and rows size their own children.
        .frame(
            maxWidth: requestedAlignment != nil && !insideRow ? .infinity : nil,
            minHeight: minHeight,
            alignment: Alignment(horizontal: frameAlignment(textAlign).horizontal, vertical: .top)
        )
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
                let groupDigits = !valueFooter && v.hasPrefix("number-") && precededByCurrency(el)
                return styledLeafText(groupDigits ? ReadingTypography.groupedAmount(text) : text,
                                      variant: v, weight: w, color: c, italic: it, strikethrough: st, tabular: tab)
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

    private func precededByCurrency(_ leaf: VirtualElementNode) -> Bool {
        guard let parent = leaf.parentId.flatMap({ store.element(for: $0) }),
              let index = parent.children.firstIndex(of: leaf.id), index > 0 else { return false }
        let prefix = store.collectPlainText(nodeId: parent.children[index - 1])
        return prefix.unicodeScalars.last?.properties.generalCategory == .currencySymbol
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
        var font = resolvedFont(for: variant, weight: weight)
        // Tune the system face to the narrower display metrics without
        // stretching glyphs or overriding the host's own number face.
        if config.tokens.displayNumberFontFamily == nil {
            if compactDetails && variant == "number-lg" {
                font = font.width(.init(-0.14))
            } else if valueFooter && (variant.hasPrefix("number-") ||
                                      (variant == "micro" && (strikethrough || weight == .bold))) {
                let size = config.tokens.numberMdSize
                let ratio: Double = switch variant {
                case "number-md": 1
                case "number-sm": 0.67
                default: strikethrough ? 0.48 : 0.57
                }
                font = .system(size: CGFloat(max(10, (size * ratio).rounded())), weight: .semibold).width(.condensed)
            }
        }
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
        case "caption": return CGFloat(compactDetails || valueFooter ? (config.tokens.captionSize * 13 / 14).rounded() : config.tokens.captionSize)
        case "micro": return CGFloat(compactDetails && !valueFooter ? (config.tokens.microSize * 12 / 11).rounded() : config.tokens.microSize)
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
            return config.tokens.fontForDisplayNumber(
                size: config.tokens.numberSmSize,
                fallbackWeight: weight == .bold ? .bold : .semibold
            )
        case "caption":
            return config.tokens.fontForBody(size: Double(resolvedPointSize(for: variant)), weight: weight)
        case "micro":
            return config.tokens.fontForBody(size: Double(resolvedPointSize(for: variant)), weight: weight)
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
        return SwiftUI.Text(valueFooter ? raw : ReadingTypography.display(raw))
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
        MarkdownBlockContentView(raw: raw, config: config).equatable()
    }
}

private struct CachedRemoteImageView: View {
    let request: IUIImageCache.Request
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
    var fillsProposal = false

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var loaded: IUIPlatformImage?
    @State private var failed = false
    @State private var shimmerPhase: CGFloat = -1

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

        Group {
            if let image = loaded ?? IUIImageCache.shared.image(for: request) {
                if let onPreview {
                    loadedImageView(image: image, shape: shape)
                        .onTapGesture { onPreview() }
                        .accessibilityLabel(alt)
                        .transition(.opacity)
                } else {
                    loadedImageView(image: image, shape: shape)
                        .accessibilityLabel(alt)
                        .transition(.opacity)
                }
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
        .task(id: request) {
            if let cached = IUIImageCache.shared.image(for: request) {
                loaded = cached
                return
            }
            failed = false
            IUIImageLoadCoordinator.inFlightCount += 1
            defer { IUIImageLoadCoordinator.inFlightCount -= 1 }
            do {
                let bitmap = try await IUIImageCache.shared.load(request, from: imageLoader)
                try Task.checkCancellation()
                withAnimation(reduceMotion ? nil : .easeOut(duration: 0.16)) { loaded = bitmap }
            } catch {
                if !Task.isCancelled { failed = true }
            }
        }
    }

    @ViewBuilder
    private func loadedImageView(image: IUIPlatformImage, shape: RoundedRectangle) -> some View {
        if fillsProposal {
            Color.clear.overlay { fittedOverlayImage(image, shape: shape) }
                .clipShape(shape).contentShape(shape)
        } else if let constrainedSize {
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
            colors: [.clear, Color.primary.opacity(0.06), .clear],
            startPoint: .leading,
            endPoint: .trailing
        )
        .offset(x: shimmerPhase * 220)
        let placeholderIcon = Image(systemName: "photo")
            .font(.system(size: constrainedSize == nil ? 20 : 15, weight: .regular))
            .foregroundStyle(Color.primary.opacity(0.22))

        Group {
            if fillsProposal {
                Rectangle().fill(surfaceColor).overlay(shimmerOverlay).overlay(placeholderIcon)
            } else if let constrainedSize {
                Rectangle()
                    .fill(surfaceColor)
                    .overlay(shimmerOverlay)
                    .overlay(placeholderIcon)
                    .frame(width: constrainedSize.width, height: constrainedSize.height)
            } else if let validRatio {
                Color.clear
                    .frame(maxWidth: .infinity)
                    .aspectRatio(validRatio, contentMode: .fit)
                    .fixedSize(horizontal: false, vertical: true)
                    .overlay {
                        Rectangle().fill(surfaceColor).overlay(shimmerOverlay).overlay(placeholderIcon)
                    }
            } else {
                Rectangle()
                    .fill(surfaceColor)
                    .overlay(shimmerOverlay)
                    .overlay(placeholderIcon)
                    .frame(height: 148)
                    .frame(maxWidth: .infinity)
            }
        }
        .clipped()
        .clipShape(shape)
        .onAppear {
            guard !reduceMotion else { return }
            withAnimation(.linear(duration: 1.25).repeatForever(autoreverses: false)) { shimmerPhase = 1.4 }
        }
    }
}

struct ImagePrimitiveView: View {
    var fillsProposal = false
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize
    @Environment(\.iuiInsidePressable) private var insidePressable

    nonisolated static func makeLightboxAction(url: URL, alt: String) -> ActionEnvelope {
        var payload: [String: PropValue] = ["src": .string(url.absoluteString)]
        if !alt.isEmpty {
            payload["alt"] = .string(alt)
        }
        return ActionEnvelope(type: "open_image_lightbox", payload: payload)
    }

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
        let constrainedSize = fillsProposal ? nil : Self.resolvedSize(
            sizeToken: element.props["size"]?.stringValue,
            aspectRatio: validRatio,
            isAccessibilitySize: dynamicTypeSize.isAccessibilitySize
        )
        let resolvedURL = Self.resolveURL(src, baseURL: config.baseURL)

        if let url = resolvedURL, config.mediaUrlPolicy.isAllowed(url: url) {
            let request = IUIImageCache.shared.request(for: url, loader: config.imageLoader, scope: config.imageLoaderScope, size: constrainedSize)
            CachedRemoteImageView(
                request: request,
                alt: alt,
                validRatio: validRatio,
                useContain: useContain,
                constrainedSize: constrainedSize,
                radius: radius,
                hideOnFailure: hideOnFailure,
                fallbackText: fallbackText,
                surfaceColor: config.tokens.cardSoftSurface.swiftUIColor,
                imageLoader: config.imageLoader,
                onPreview: insidePressable ? nil : {
                    if let onImagePreview = config.onImagePreview {
                        onImagePreview(url, alt)
                    } else {
                        let action = Self.makeLightboxAction(url: url, alt: alt)
                        if (try? ActionValidator.validate(action, isUserInteraction: true)) != nil {
                            config.onAction(action)
                        }
                    }
                },
                fillsProposal: fillsProposal
            )
            .id(request)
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
            return isPortrait ? CGSize(width: 104, height: 156) : CGSize(width: 88, height: 88)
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

struct LoadingPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var shimmerPhase: CGFloat = -1

    private static let lineWidthRatios: [CGFloat] = [1.0, 0.72, 0.56, 0.84, 0.64, 0.44]

    static func resolvedLineCount(_ raw: Double?) -> Int {
        guard let raw, raw.isFinite else { return 2 }
        return Int(min(6, max(1, raw.rounded())))
    }

    static func resolvedAspectRatio(_ raw: Double?) -> CGFloat? {
        guard let raw, raw.isFinite, raw > 0 else { return nil }
        return CGFloat(min(3.5, max(0.4, raw)))
    }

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
        } else if Self.resolvedLineCount(element.props["lines"]?.numberValue) == 6 {
            LoadingSurface(
                mediaRatio: Self.resolvedAspectRatio(element.props["aspectRatio"]?.numberValue),
                label: label ?? config.strings.buttonLoading, tokens: config.tokens
            )
        } else {
            let lineCount = Self.resolvedLineCount(element.props["lines"]?.numberValue)
            let mediaRatio = Self.resolvedAspectRatio(element.props["aspectRatio"]?.numberValue)
            let baseFill = Color.primary.opacity(0.08)
            let shimmerHighlight = LinearGradient(
                colors: [.clear, Color.primary.opacity(0.06), .clear],
                startPoint: .leading,
                endPoint: .trailing
            )

            VStack(alignment: .leading, spacing: 10) {
                if let mediaRatio {
                    let mediaShape = RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusMedia), style: .continuous)
                    Color.clear
                        .frame(maxWidth: .infinity)
                        .aspectRatio(mediaRatio, contentMode: .fit)
                        .fixedSize(horizontal: false, vertical: true)
                        .overlay {
                            Rectangle()
                                .fill(baseFill)
                                .overlay {
                                    if !reduceMotion {
                                        shimmerHighlight.offset(x: shimmerPhase * 220)
                                    }
                                }
                        }
                        .clipped()
                        .clipShape(mediaShape)
                }

                VStack(alignment: .leading, spacing: 8) {
                    ForEach(0..<lineCount, id: \.self) { idx in
                        let ratio = Self.lineWidthRatios[idx % Self.lineWidthRatios.count]
                        let barHeight: CGFloat = idx == 0 ? 16 : 13
                        let barShape = RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusSmall), style: .continuous)
                        Color.clear
                            .frame(maxWidth: .infinity)
                            .frame(height: barHeight)
                            .overlay(alignment: .leading) {
                                GeometryReader { geo in
                                    Rectangle()
                                        .fill(baseFill.opacity(idx == 0 ? 1.15 : 0.85))
                                        .overlay {
                                            if !reduceMotion {
                                                shimmerHighlight.offset(x: shimmerPhase * 200)
                                            }
                                        }
                                        .frame(width: min(geo.size.width, max(28, geo.size.width * ratio)), height: barHeight)
                                        .clipped()
                                        .clipShape(barShape)
                                }
                            }
                    }
                }

                if let label, !label.isEmpty {
                    SwiftUI.Text(label)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .onAppear {
                guard !reduceMotion else { return }
                withAnimation(.linear(duration: 1.35).repeatForever(autoreverses: false)) {
                    shimmerPhase = 1.4
                }
            }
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
