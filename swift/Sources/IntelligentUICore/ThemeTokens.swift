import Foundation

/// Product-agnostic RGBA color tuple kept UI-framework-free in `IntelligentUICore`.
public struct SemanticRGBA: Sendable, Equatable, Codable {
    public let r: Double
    public let g: Double
    public let b: Double
    public let a: Double

    public init(r: Double, g: Double, b: Double, a: Double = 1.0) {
        self.r = r
        self.g = g
        self.b = b
        self.a = a
    }
}

/// Clean 5-step linear spacing ruler (`xs / sm / md / lg / xl`) plus reading line spacing,
/// aligned with Liquid Sphere / OpenUI's single-scale design (`4 / 8 / 12 / 16 / 24pt`).
public struct AutoSpacingTokens: Sendable, Equatable {
    /// Tight intra-group spacing (`4pt` standard): micro metadata, icon tracks, label-to-detail.
    public let xs: Double
    /// Compact element spacing (`8pt` standard): inline gaps, heading-to-body, card media inset.
    public let sm: Double
    /// Default vertical rhythm (`12pt` standard): block stack gap, list items, soft card inset.
    public let md: Double
    /// Container & paragraph breathing (`16pt` standard): paragraphs, dividers, default card padding.
    public let lg: Double
    /// Section separation (`24pt` standard): major visual blocks and headings.
    public let xl: Double
    /// Additional line spacing for body prose & Markdown (`6pt` standard, ~1.5× visual leading).
    public let bodyLineSpacing: Double
    /// Additional line spacing for captions & secondary metadata (`4pt` standard).
    public let captionLineSpacing: Double

    public init(
        xs: Double = 4,
        sm: Double = 8,
        md: Double = 12,
        lg: Double = 16,
        xl: Double = 24,
        bodyLineSpacing: Double = 6,
        captionLineSpacing: Double = 4
    ) {
        self.xs = xs
        self.sm = sm
        self.md = md
        self.lg = lg
        self.xl = xl
        self.bodyLineSpacing = bodyLineSpacing
        self.captionLineSpacing = captionLineSpacing
    }

    public static let compact = AutoSpacingTokens(
        xs: 4,
        sm: 6,
        md: 8,
        lg: 12,
        xl: 18,
        bodyLineSpacing: 4,
        captionLineSpacing: 3
    )

    public static let standard = AutoSpacingTokens()

    public static let relaxed = AutoSpacingTokens(
        xs: 6,
        sm: 10,
        md: 16,
        lg: 20,
        xl: 28,
        bodyLineSpacing: 8,
        captionLineSpacing: 6
    )

    // Semantic role projections derived deterministically from the 5-step ruler.
    public var unit: Double { xs }
    public var sectionGap: Double { xl }
    public var paragraphGap: Double { lg }
    public var headingToBodyGap: Double { sm }
    public var listItemGap: Double { md }

    public var verticalDefault: Double { md }
    public var beforeTitleDefault: Double { xl }
    public var afterTitleDefault: Double { md }
    public var afterTitleToText: Double { sm }
    public var beforeTextDefault: Double { md }
    public var textToText: Double { xs }
    public var beforeButtonDefault: Double { md }
    public var buttonToButton: Double { sm }
    public var afterMediaDefault: Double { lg }
    public var afterMediaInGridToTypography: Double { sm }
    public var aroundVerticalDivider: Double { lg }

    public var horizontalDefault: Double { sm }
    public var controlToControl: Double { max(xs, sm - 2) }
    public var ghostOrIconToSame: Double { max(2, xs / 2) }
    public var aroundHorizontalDivider: Double { md }

    public var cardDefaultPadding: Double { lg }
    public var cardSoftPadding: Double { md }
    public var cardClearPadding: Double { 0 }
}

public struct ThemeTokens: Sendable, Equatable {
    public let spacing: AutoSpacingTokens
    public let radiusSmall: Double
    public let radiusMedium: Double
    public let radiusLarge: Double
    public let radiusXL: Double
    public let radiusCard: Double
    public let radiusMedia: Double
    public let radiusTable: Double
    public let title1Size: Double
    public let title2Size: Double
    public let title3Size: Double
    public let bodySize: Double
    public let captionSize: Double
    public let microSize: Double
    public let numberSmSize: Double
    public let numberMdSize: Double
    public let numberLgSize: Double
    public let displayNumberFontFamily: String?
    public let bodyFontFamily: String?
    public let titleFontFamily: String?
    public let accentColor: SemanticRGBA
    public let onAccentColor: SemanticRGBA
    public let dangerColor: SemanticRGBA
    public let successColor: SemanticRGBA
    public let warningColor: SemanticRGBA
    public let infoColor: SemanticRGBA
    public let discoveryColor: SemanticRGBA
    public let highlightColor: SemanticRGBA
    public let cardSurface: SemanticRGBA
    public let cardSoftSurface: SemanticRGBA
    public let cardBorder: SemanticRGBA
    public let separatorColor: SemanticRGBA
    public let tableHeaderSurface: SemanticRGBA
    public let tableGridColor: SemanticRGBA
    public let cardShadowOpacity: Double
    public let textPrimary: SemanticRGBA?
    public let textSecondary: SemanticRGBA?
    public let textTertiary: SemanticRGBA?
    public let linkColor: SemanticRGBA?
    public let chartPalette: [SemanticRGBA]

    public init(
        spacing: AutoSpacingTokens = .standard,
        radiusSmall: Double = 6,
        radiusMedium: Double = 8,
        radiusLarge: Double = 10,
        radiusXL: Double = 12,
        radiusCard: Double = 20,
        radiusMedia: Double = 12,
        radiusTable: Double = 20,
        title1Size: Double = 22,
        title2Size: Double = 20,
        title3Size: Double = 17,
        bodySize: Double = 16,
        captionSize: Double = 14,
        microSize: Double = 11,
        numberSmSize: Double = 16,
        numberMdSize: Double = 21,
        numberLgSize: Double = 28,
        displayNumberFontFamily: String? = nil,
        bodyFontFamily: String? = nil,
        titleFontFamily: String? = nil,
        accentColor: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0),
        onAccentColor: SemanticRGBA = SemanticRGBA(r: 1.0, g: 1.0, b: 1.0),
        dangerColor: SemanticRGBA = SemanticRGBA(r: 1.0, g: 0.2000, b: 0.2000),
        successColor: SemanticRGBA = SemanticRGBA(r: 0.1020, g: 0.6784, b: 0.3647),
        warningColor: SemanticRGBA = SemanticRGBA(r: 0.8510, g: 0.4667, b: 0.0235),
        infoColor: SemanticRGBA = SemanticRGBA(r: 0.0157, g: 0.5059, b: 1.0),
        discoveryColor: SemanticRGBA = SemanticRGBA(r: 0.3608, g: 0.3725, b: 0.4000),
        highlightColor: SemanticRGBA = SemanticRGBA(r: 0.8510, g: 0.4667, b: 0.0235),
        cardSurface: SemanticRGBA = SemanticRGBA(r: 1.0, g: 1.0, b: 1.0),
        cardSoftSurface: SemanticRGBA = SemanticRGBA(r: 0.7843, g: 0.8039, b: 0.8196, a: 0.20),
        cardBorder: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.12),
        separatorColor: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.12),
        tableHeaderSurface: SemanticRGBA = SemanticRGBA(r: 0.9686, g: 0.9725, b: 0.9804),
        tableGridColor: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.09),
        cardShadowOpacity: Double = 0.025,
        textPrimary: SemanticRGBA? = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0),
        textSecondary: SemanticRGBA? = SemanticRGBA(r: 0.3451, g: 0.3725, b: 0.4039),
        textTertiary: SemanticRGBA? = SemanticRGBA(r: 0.4078, g: 0.4353, b: 0.4667),
        linkColor: SemanticRGBA? = SemanticRGBA(r: 0.0157, g: 0.5059, b: 1.0),
        chartPalette: [SemanticRGBA] = [
            SemanticRGBA(r: 0.9020, g: 0.7255, b: 0.2980),
            SemanticRGBA(r: 0.7608, g: 0.5451, b: 0.2157),
            SemanticRGBA(r: 0.4902, g: 0.6078, b: 0.5451),
            SemanticRGBA(r: 0.4118, g: 0.5098, b: 0.6275),
            SemanticRGBA(r: 0.7255, g: 0.4784, b: 0.4196),
            SemanticRGBA(r: 0.6039, g: 0.5647, b: 0.5098),
        ]
    ) {
        self.spacing = spacing
        self.radiusSmall = radiusSmall
        self.radiusMedium = radiusMedium
        self.radiusLarge = radiusLarge
        self.radiusXL = radiusXL
        self.radiusCard = radiusCard
        self.radiusMedia = radiusMedia
        self.radiusTable = radiusTable
        self.title1Size = title1Size
        self.title2Size = title2Size
        self.title3Size = title3Size
        self.bodySize = bodySize
        self.captionSize = captionSize
        self.microSize = microSize
        self.numberSmSize = numberSmSize
        self.numberMdSize = numberMdSize
        self.numberLgSize = numberLgSize
        self.displayNumberFontFamily = displayNumberFontFamily
        self.bodyFontFamily = bodyFontFamily
        self.titleFontFamily = titleFontFamily
        self.accentColor = accentColor
        self.onAccentColor = onAccentColor
        self.dangerColor = dangerColor
        self.successColor = successColor
        self.warningColor = warningColor
        self.infoColor = infoColor
        self.discoveryColor = discoveryColor
        self.highlightColor = highlightColor
        self.cardSurface = cardSurface
        self.cardSoftSurface = cardSoftSurface
        self.cardBorder = cardBorder
        self.separatorColor = separatorColor
        self.tableHeaderSurface = tableHeaderSurface
        self.tableGridColor = tableGridColor
        self.cardShadowOpacity = cardShadowOpacity
        self.textPrimary = textPrimary
        self.textSecondary = textSecondary
        self.textTertiary = textTertiary
        self.linkColor = linkColor
        self.chartPalette = chartPalette
    }

    public static let light = ThemeTokens()

    public static let dark = ThemeTokens(
        accentColor: SemanticRGBA(r: 0.9608, g: 0.9647, b: 0.9804),
        onAccentColor: SemanticRGBA(r: 0.0588, g: 0.0745, b: 0.1020),
        dangerColor: SemanticRGBA(r: 1.0, g: 0.4392, b: 0.4392),
        successColor: SemanticRGBA(r: 0.5255, g: 0.9373, b: 0.6745),
        warningColor: SemanticRGBA(r: 0.9843, g: 0.7490, b: 0.1412),
        infoColor: SemanticRGBA(r: 0.5765, g: 0.7725, b: 0.9922),
        discoveryColor: SemanticRGBA(r: 0.7608, g: 0.7686, b: 0.8000),
        highlightColor: SemanticRGBA(r: 0.9843, g: 0.7490, b: 0.1412),
        cardSurface: SemanticRGBA(r: 0.1412, g: 0.1451, b: 0.1647),
        cardSoftSurface: SemanticRGBA(r: 0.1843, g: 0.1922, b: 0.2196),
        cardBorder: SemanticRGBA(r: 0.2039, g: 0.2157, b: 0.2431),
        separatorColor: SemanticRGBA(r: 0.2039, g: 0.2157, b: 0.2431),
        tableHeaderSurface: SemanticRGBA(r: 0.2000, g: 0.2078, b: 0.2314),
        tableGridColor: SemanticRGBA(r: 0.2863, g: 0.2980, b: 0.3294),
        cardShadowOpacity: 0.16,
        textPrimary: SemanticRGBA(r: 0.9412, g: 0.9451, b: 0.9529),
        textSecondary: SemanticRGBA(r: 0.8000, g: 0.8157, b: 0.8353),
        textTertiary: SemanticRGBA(r: 0.6745, g: 0.6941, b: 0.7294),
        linkColor: SemanticRGBA(r: 0.3765, g: 0.6471, b: 0.9804),
        chartPalette: [
            SemanticRGBA(r: 0.9647, g: 0.8314, b: 0.4667),
            SemanticRGBA(r: 0.9020, g: 0.6980, b: 0.3765),
            SemanticRGBA(r: 0.5255, g: 0.7608, b: 0.6392),
            SemanticRGBA(r: 0.5412, g: 0.7059, b: 0.9098),
            SemanticRGBA(r: 0.8902, g: 0.6078, b: 0.5451),
            SemanticRGBA(r: 0.7451, g: 0.7098, b: 0.6588),
        ]
    )

    public static let `default` = ThemeTokens.light

    /// Returns a copy with all typography point sizes scaled for Dynamic Type.
    public func scaledTypography(by factor: Double) -> ThemeTokens {
        let clamped = min(max(factor, 0.85), 2.2)
        guard abs(clamped - 1.0) > 0.005 else { return self }
        return ThemeTokens(
            spacing: spacing,
            radiusSmall: radiusSmall,
            radiusMedium: radiusMedium,
            radiusLarge: radiusLarge,
            radiusXL: radiusXL,
            radiusCard: radiusCard,
            radiusMedia: radiusMedia,
            radiusTable: radiusTable,
            title1Size: (title1Size * clamped).rounded(),
            title2Size: (title2Size * clamped).rounded(),
            title3Size: (title3Size * clamped).rounded(),
            bodySize: (bodySize * clamped).rounded(),
            captionSize: (captionSize * clamped).rounded(),
            microSize: (microSize * clamped).rounded(),
            numberSmSize: (numberSmSize * clamped).rounded(),
            numberMdSize: (numberMdSize * clamped).rounded(),
            numberLgSize: (numberLgSize * clamped).rounded(),
            displayNumberFontFamily: displayNumberFontFamily,
            bodyFontFamily: bodyFontFamily,
            titleFontFamily: titleFontFamily,
            accentColor: accentColor,
            onAccentColor: onAccentColor,
            dangerColor: dangerColor,
            successColor: successColor,
            warningColor: warningColor,
            infoColor: infoColor,
            discoveryColor: discoveryColor,
            highlightColor: highlightColor,
            cardSurface: cardSurface,
            cardSoftSurface: cardSoftSurface,
            cardBorder: cardBorder,
            separatorColor: separatorColor,
            tableHeaderSurface: tableHeaderSurface,
            tableGridColor: tableGridColor,
            cardShadowOpacity: cardShadowOpacity,
            textPrimary: textPrimary,
            textSecondary: textSecondary,
            textTertiary: textTertiary,
            linkColor: linkColor,
            chartPalette: chartPalette
        )
    }

    /// Returns a copy with a different density preset (`AutoSpacingTokens.compact`, `.standard`, `.relaxed`, or custom).
    public func withSpacing(_ nextSpacing: AutoSpacingTokens) -> ThemeTokens {
        ThemeTokens(
            spacing: nextSpacing,
            radiusSmall: radiusSmall,
            radiusMedium: radiusMedium,
            radiusLarge: radiusLarge,
            radiusXL: radiusXL,
            radiusCard: radiusCard,
            radiusMedia: radiusMedia,
            radiusTable: radiusTable,
            title1Size: title1Size,
            title2Size: title2Size,
            title3Size: title3Size,
            bodySize: bodySize,
            captionSize: captionSize,
            microSize: microSize,
            numberSmSize: numberSmSize,
            numberMdSize: numberMdSize,
            numberLgSize: numberLgSize,
            displayNumberFontFamily: displayNumberFontFamily,
            bodyFontFamily: bodyFontFamily,
            titleFontFamily: titleFontFamily,
            accentColor: accentColor,
            onAccentColor: onAccentColor,
            dangerColor: dangerColor,
            successColor: successColor,
            warningColor: warningColor,
            infoColor: infoColor,
            discoveryColor: discoveryColor,
            highlightColor: highlightColor,
            cardSurface: cardSurface,
            cardSoftSurface: cardSoftSurface,
            cardBorder: cardBorder,
            separatorColor: separatorColor,
            tableHeaderSurface: tableHeaderSurface,
            tableGridColor: tableGridColor,
            cardShadowOpacity: cardShadowOpacity,
            textPrimary: textPrimary,
            textSecondary: textSecondary,
            textTertiary: textTertiary,
            linkColor: linkColor,
            chartPalette: chartPalette
        )
    }

    public func cornerRadius(for token: String?) -> Double {
        switch token {
        case "none": return 0
        case "sm": return radiusSmall
        case "md": return radiusMedium
        case "lg": return radiusLarge
        case "xl": return radiusXL
        case "full": return 999
        default: return radiusMedium
        }
    }

    public func cardPadding(for variant: String?) -> Double {
        switch variant {
        case "soft": return spacing.cardSoftPadding
        case "clear": return spacing.cardClearPadding
        default: return spacing.cardDefaultPadding
        }
    }
}

/// Adaptive light/dark theme pair resolved automatically from the host appearance.
public struct IntelligentUITheme: Sendable, Equatable {
    public let light: ThemeTokens
    public let dark: ThemeTokens

    public init(light: ThemeTokens = .light, dark: ThemeTokens = .dark) {
        self.light = light
        self.dark = dark
    }

    public static let standard = IntelligentUITheme(light: .light, dark: .dark)

    public static func fixed(_ tokens: ThemeTokens) -> IntelligentUITheme {
        IntelligentUITheme(light: tokens, dark: tokens)
    }

    public func resolve(isDark: Bool) -> ThemeTokens {
        isDark ? dark : light
    }

    public func withSpacing(_ spacing: AutoSpacingTokens) -> IntelligentUITheme {
        IntelligentUITheme(light: light.withSpacing(spacing), dark: dark.withSpacing(spacing))
    }
}

/// Deterministic contextual auto-spacing resolver owned 100% by the renderer.
public enum AutoSpacingResolver {
    private static let formControlTypes: Set<String> = [
        "button", "input", "textarea", "checkbox", "radio-group",
        "segmented-control", "select", "slider", "date-picker",
    ]

    public static let majorBlockTypes: Set<String> = [
        "card", "table", "chart", "map", "carousel",
    ]

    public static func verticalSpacing(
        previousType: String,
        nextType: String,
        inGrid: Bool = false,
        tokens: AutoSpacingTokens = .standard
    ) -> Double {
        if previousType == "divider" || nextType == "divider" {
            return tokens.lg
        }
        if nextType == "title" && previousType != "title" && previousType != "image" && previousType != "map" {
            return inGrid ? tokens.md : tokens.xl
        }
        if previousType == "title" {
            return nextType == "text" ? tokens.sm : tokens.md
        }
        if !inGrid && (majorBlockTypes.contains(previousType) || majorBlockTypes.contains(nextType)) {
            return tokens.xl
        }
        if previousType == "image" || previousType == "map" {
            return (inGrid && (nextType == "title" || nextType == "text")) ? tokens.sm : tokens.lg
        }
        if previousType == "text" && nextType == "text" {
            return tokens.xs
        }
        if nextType == "text" {
            return tokens.md
        }
        if nextType == "button" {
            return previousType == "button" ? tokens.sm : tokens.md
        }
        return tokens.md
    }

    public static func horizontalSpacing(
        previousType: String,
        nextType: String,
        previousIsGhostButton: Bool = false,
        nextIsGhostButton: Bool = false,
        tokens: AutoSpacingTokens = .standard
    ) -> Double {
        if previousType == "divider" || nextType == "divider" {
            return tokens.md
        }
        if (previousIsGhostButton && nextIsGhostButton) || (previousType == "icon" && nextType == "icon") {
            return tokens.ghostOrIconToSame
        }
        if formControlTypes.contains(previousType) && formControlTypes.contains(nextType) {
            return tokens.controlToControl
        }
        return tokens.sm
    }
}
