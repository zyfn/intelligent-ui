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

public struct AutoSpacingTokens: Sendable, Equatable {
    public let unit: Double
    public let verticalDefault: Double
    public let beforeTitleDefault: Double
    public let afterTitleDefault: Double
    public let afterTitleToText: Double
    public let beforeTextDefault: Double
    public let textToText: Double
    public let beforeButtonDefault: Double
    public let buttonToButton: Double
    public let afterMediaDefault: Double
    public let afterMediaInGridToTypography: Double
    public let aroundVerticalDivider: Double

    public let horizontalDefault: Double
    public let controlToControl: Double
    public let ghostOrIconToSame: Double
    public let aroundHorizontalDivider: Double

    public let cardDefaultPadding: Double
    public let cardSoftPadding: Double
    public let cardClearPadding: Double

    public init(
        unit: Double = 4,
        verticalDefault: Double = 8,
        beforeTitleDefault: Double = 18,
        afterTitleDefault: Double = 16,
        afterTitleToText: Double = 8,
        beforeTextDefault: Double = 12,
        textToText: Double = 0,
        beforeButtonDefault: Double = 12,
        buttonToButton: Double = 8,
        afterMediaDefault: Double = 16,
        afterMediaInGridToTypography: Double = 8,
        aroundVerticalDivider: Double = 16,
        horizontalDefault: Double = 8,
        controlToControl: Double = 6,
        ghostOrIconToSame: Double = 2,
        aroundHorizontalDivider: Double = 12,
        cardDefaultPadding: Double = 16,
        cardSoftPadding: Double = 12,
        cardClearPadding: Double = 0
    ) {
        self.unit = unit
        self.verticalDefault = verticalDefault
        self.beforeTitleDefault = beforeTitleDefault
        self.afterTitleDefault = afterTitleDefault
        self.afterTitleToText = afterTitleToText
        self.beforeTextDefault = beforeTextDefault
        self.textToText = textToText
        self.beforeButtonDefault = beforeButtonDefault
        self.buttonToButton = buttonToButton
        self.afterMediaDefault = afterMediaDefault
        self.afterMediaInGridToTypography = afterMediaInGridToTypography
        self.aroundVerticalDivider = aroundVerticalDivider
        self.horizontalDefault = horizontalDefault
        self.controlToControl = controlToControl
        self.ghostOrIconToSame = ghostOrIconToSame
        self.aroundHorizontalDivider = aroundHorizontalDivider
        self.cardDefaultPadding = cardDefaultPadding
        self.cardSoftPadding = cardSoftPadding
        self.cardClearPadding = cardClearPadding
    }

    public static let standard = AutoSpacingTokens()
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
        radiusMedium: Double = 10,
        radiusLarge: Double = 14,
        radiusXL: Double = 16,
        radiusCard: Double = 20,
        radiusMedia: Double = 12,
        radiusTable: Double = 20,
        title1Size: Double = 20.5,
        title2Size: Double = 18.5,
        title3Size: Double = 16.5,
        bodySize: Double = 16,
        captionSize: Double = 13.5,
        microSize: Double = 12,
        numberSmSize: Double = 14,
        numberMdSize: Double = 21,
        numberLgSize: Double = 28,
        displayNumberFontFamily: String? = nil,
        bodyFontFamily: String? = nil,
        titleFontFamily: String? = nil,
        accentColor: SemanticRGBA = SemanticRGBA(r: 0.0510, g: 0.0510, b: 0.0510),
        onAccentColor: SemanticRGBA = SemanticRGBA(r: 1.0, g: 1.0, b: 1.0),
        dangerColor: SemanticRGBA = SemanticRGBA(r: 0.8510, g: 0.1765, b: 0.1255),
        successColor: SemanticRGBA = SemanticRGBA(r: 0.0000, g: 0.5020, b: 0.2510),
        warningColor: SemanticRGBA = SemanticRGBA(r: 0.6980, g: 0.3137, b: 0.0000),
        infoColor: SemanticRGBA = SemanticRGBA(r: 0.0078, g: 0.3961, b: 0.8627),
        discoveryColor: SemanticRGBA = SemanticRGBA(r: 0.4275, g: 0.1569, b: 0.8510),
        highlightColor: SemanticRGBA = SemanticRGBA(r: 0.7608, g: 0.2549, b: 0.0471),
        cardSurface: SemanticRGBA = SemanticRGBA(r: 1.0, g: 1.0, b: 1.0),
        cardSoftSurface: SemanticRGBA = SemanticRGBA(r: 0.9686, g: 0.9686, b: 0.9725),
        cardBorder: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.08),
        separatorColor: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.08),
        tableHeaderSurface: SemanticRGBA = SemanticRGBA(r: 0.9765, g: 0.9765, b: 0.9804),
        tableGridColor: SemanticRGBA = SemanticRGBA(r: 0.0, g: 0.0, b: 0.0, a: 0.07),
        cardShadowOpacity: Double = 0.016,
        textPrimary: SemanticRGBA? = SemanticRGBA(r: 0.0510, g: 0.0510, b: 0.0510),
        textSecondary: SemanticRGBA? = SemanticRGBA(r: 0.3647, g: 0.3647, b: 0.3647),
        textTertiary: SemanticRGBA? = SemanticRGBA(r: 0.5608, g: 0.5608, b: 0.5608),
        linkColor: SemanticRGBA? = SemanticRGBA(r: 0.0078, g: 0.3961, b: 0.8627),
        chartPalette: [SemanticRGBA] = [
            SemanticRGBA(r: 0.145, g: 0.388, b: 0.922),
            SemanticRGBA(r: 0.878, g: 0.424, b: 0.118),
            SemanticRGBA(r: 0.086, g: 0.588, b: 0.310),
            SemanticRGBA(r: 0.455, g: 0.278, b: 0.835),
            SemanticRGBA(r: 0.859, g: 0.153, b: 0.467),
            SemanticRGBA(r: 0.031, g: 0.569, b: 0.698),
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
        accentColor: SemanticRGBA(r: 0.9608, g: 0.9608, b: 0.9686),
        onAccentColor: SemanticRGBA(r: 0.0510, g: 0.0510, b: 0.0510),
        dangerColor: SemanticRGBA(r: 0.9725, g: 0.4431, b: 0.4431),
        successColor: SemanticRGBA(r: 0.2039, g: 0.8275, b: 0.6000),
        warningColor: SemanticRGBA(r: 0.9843, g: 0.7490, b: 0.1412),
        infoColor: SemanticRGBA(r: 0.3020, g: 0.6392, b: 1.0000),
        discoveryColor: SemanticRGBA(r: 0.6549, g: 0.5451, b: 0.9804),
        highlightColor: SemanticRGBA(r: 0.9843, g: 0.5725, b: 0.2353),
        cardSurface: SemanticRGBA(r: 0.1098, g: 0.1098, b: 0.1176),
        cardSoftSurface: SemanticRGBA(r: 0.1529, g: 0.1529, b: 0.1647),
        cardBorder: SemanticRGBA(r: 1.0, g: 1.0, b: 1.0, a: 0.10),
        separatorColor: SemanticRGBA(r: 1.0, g: 1.0, b: 1.0, a: 0.11),
        tableHeaderSurface: SemanticRGBA(r: 0.1373, g: 0.1373, b: 0.1490),
        tableGridColor: SemanticRGBA(r: 1.0, g: 1.0, b: 1.0, a: 0.09),
        cardShadowOpacity: 0.16,
        textPrimary: SemanticRGBA(r: 0.9569, g: 0.9569, b: 0.9608),
        textSecondary: SemanticRGBA(r: 0.6314, g: 0.6314, b: 0.6667),
        textTertiary: SemanticRGBA(r: 0.4431, g: 0.4431, b: 0.4784),
        linkColor: SemanticRGBA(r: 0.3765, g: 0.6471, b: 0.9804),
        chartPalette: [
            SemanticRGBA(r: 0.376, g: 0.647, b: 0.980),
            SemanticRGBA(r: 0.984, g: 0.573, b: 0.235),
            SemanticRGBA(r: 0.204, g: 0.827, b: 0.600),
            SemanticRGBA(r: 0.655, g: 0.545, b: 0.980),
            SemanticRGBA(r: 0.957, g: 0.447, b: 0.714),
            SemanticRGBA(r: 0.176, g: 0.831, b: 0.749),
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
}

/// Deterministic contextual auto-spacing resolver owned 100% by the renderer.
public enum AutoSpacingResolver {
    private static let formControlTypes: Set<String> = [
        "button", "input", "textarea", "checkbox", "radio-group",
        "tabs", "select", "slider", "date-picker",
    ]

    public static func verticalSpacing(
        previousType: String,
        nextType: String,
        inGrid: Bool = false,
        tokens: AutoSpacingTokens = .standard
    ) -> Double {
        if previousType == "divider" || nextType == "divider" {
            return tokens.aroundVerticalDivider
        }
        if nextType == "title" && previousType != "title" && previousType != "image" && previousType != "map" {
            return inGrid ? tokens.verticalDefault : tokens.beforeTitleDefault
        }
        if previousType == "title" {
            return nextType == "text" ? tokens.afterTitleToText : tokens.afterTitleDefault
        }
        if previousType == "image" || previousType == "map" {
            if inGrid && (nextType == "title" || nextType == "text") {
                return tokens.afterMediaInGridToTypography
            }
            return tokens.afterMediaDefault
        }
        if previousType == "text" && nextType == "text" {
            return tokens.textToText
        }
        if nextType == "text" {
            return tokens.beforeTextDefault
        }
        if nextType == "button" {
            return previousType == "button" ? tokens.buttonToButton : tokens.beforeButtonDefault
        }
        return tokens.verticalDefault
    }

    public static func horizontalSpacing(
        previousType: String,
        nextType: String,
        previousIsGhostButton: Bool = false,
        nextIsGhostButton: Bool = false,
        tokens: AutoSpacingTokens = .standard
    ) -> Double {
        if previousType == "divider" || nextType == "divider" {
            return tokens.aroundHorizontalDivider
        }
        if (previousIsGhostButton && nextIsGhostButton) || (previousType == "icon" && nextType == "icon") {
            return tokens.ghostOrIconToSame
        }
        if formControlTypes.contains(previousType) && formControlTypes.contains(nextType) {
            return tokens.controlToControl
        }
        return tokens.horizontalDefault
    }
}
