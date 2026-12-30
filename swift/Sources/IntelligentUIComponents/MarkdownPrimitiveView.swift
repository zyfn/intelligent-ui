import IntelligentUICore
import SwiftUI

public struct MarkdownBlockContentView: View {
    public let raw: String
    public let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .body) private var typeScale: CGFloat = 1.0

    public init(raw: String, config: IntelligentUIRenderConfig = IntelligentUIRenderConfig()) {
        self.raw = raw
        self.config = config
    }

    private static let blocksCache = SourceArtifacts<[MarkdownBlockItem]>(count: 128, cost: 2_000_000)
    private static let inlineCache = SourceArtifacts<AttributedString?>(count: 512, cost: 3_000_000)

    public var body: some View {
        let active = config.resolved(for: colorScheme, fontScale: Double(typeScale))
        let spacing = active.tokens.spacing
        let blocks = Self.blocksCache.value(for: raw) { Self.parseBlocks(raw) }
        if blocks.count == 1, case let .paragraph(single) = blocks[0] {
            inlineMarkdownText(single, size: CGFloat(active.tokens.bodySize), config: active)
                .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(blocks.enumerated()), id: \.offset) { idx, block in
                    let topGap = idx == 0 ? 0 : blockTopGap(previous: blocks[idx - 1], current: block, spacing: spacing)
                    renderBlock(block, config: active)
                        .padding(.top, topGap)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    private func blockTopGap(previous: MarkdownBlockItem, current: MarkdownBlockItem, spacing: AutoSpacingTokens) -> CGFloat {
        switch current {
        case let .heading(level, _):
            return level <= 2
                ? CGFloat(spacing.sectionGap)
                : CGFloat(max(spacing.paragraphGap, spacing.sectionGap - spacing.unit))
        case .rule:
            return CGFloat(spacing.aroundVerticalDivider)
        case .table, .codeBlock, .displayMath, .quote:
            return CGFloat(max(spacing.paragraphGap, spacing.sectionGap - spacing.unit))
        default:
            if case .heading = previous {
                return CGFloat(spacing.headingToBodyGap)
            }
            if case .rule = previous {
                return CGFloat(spacing.aroundVerticalDivider)
            }
            return CGFloat(spacing.paragraphGap)
        }
    }

    @ViewBuilder
    private func renderBlock(_ block: MarkdownBlockItem, config: IntelligentUIRenderConfig) -> some View {
        let spacing = config.tokens.spacing
        switch block {
        case let .heading(level, text):
            let titleSize: CGFloat = switch min(max(level, 1), 4) {
            case 1: CGFloat(config.tokens.title1Size)
            case 2: CGFloat(config.tokens.title2Size)
            case 3: CGFloat(config.tokens.title3Size)
            default: CGFloat(config.tokens.bodySize)
            }
            inlineAttributedView(
                text,
                font: config.tokens.fontForTitle(level: min(max(level, 1), 3)),
                baseSize: titleSize,
                config: config
            )
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .lineSpacing(CGFloat(spacing.captionLineSpacing))
            .frame(maxWidth: .infinity, alignment: .leading)
            .accessibilityAddTraits(.isHeader)
        case let .paragraph(text):
            inlineMarkdownText(text, size: CGFloat(config.tokens.bodySize), config: config)
                .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                .frame(maxWidth: .infinity, alignment: .leading)
        case let .bulletList(items):
            VStack(alignment: .leading, spacing: CGFloat(spacing.listItemGap)) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, body in
                    HStack(alignment: .firstTextBaseline, spacing: CGFloat(spacing.horizontalDefault)) {
                        SwiftUI.Text("\u{2022}")
                            .font(.system(size: CGFloat(config.tokens.bodySize), weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default").opacity(0.75))
                            .frame(minWidth: 14, alignment: .center)
                        inlineMarkdownText(body, size: CGFloat(config.tokens.bodySize), config: config)
                            .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        case let .taskList(items):
            VStack(alignment: .leading, spacing: CGFloat(spacing.listItemGap)) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    let boxShape = RoundedRectangle(cornerRadius: 4, style: .continuous)
                    HStack(alignment: .top, spacing: CGFloat(spacing.horizontalDefault)) {
                        ZStack {
                            boxShape
                                .fill(item.checked ? config.tokens.accentColor.swiftUIColor : config.tokens.cardSurface.swiftUIColor)
                                .frame(width: 15, height: 15)
                                .overlay {
                                    if !item.checked {
                                        boxShape.strokeBorder(Color.primary.opacity(0.28), lineWidth: 1.2)
                                    }
                                }
                            if item.checked {
                                Image(systemName: "checkmark")
                                    .font(.system(size: 9, weight: .bold))
                                    .foregroundStyle(config.tokens.onAccentColor.swiftUIColor)
                            }
                        }
                        .padding(.top, 2.5)
                        .accessibilityHidden(true)
                        inlineMarkdownText(item.text, size: CGFloat(config.tokens.bodySize), config: config)
                            .strikethrough(item.checked)
                            .foregroundStyle(
                                item.checked
                                    ? config.tokens.semanticForegroundColor(for: "secondary")
                                    : config.tokens.semanticForegroundColor(for: "default")
                            )
                            .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .accessibilityElement(children: .combine)
                    .accessibilityValue(item.checked ? config.strings.checked : config.strings.unchecked)
                }
            }
        case let .orderedList(items):
            VStack(alignment: .leading, spacing: CGFloat(spacing.listItemGap)) {
                ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: CGFloat(spacing.horizontalDefault)) {
                        SwiftUI.Text(item.marker)
                            .font(.system(size: CGFloat(config.tokens.bodySize), weight: .medium))
                            .monospacedDigit()
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .frame(minWidth: 18, alignment: .trailing)
                        inlineMarkdownText(item.text, size: CGFloat(config.tokens.bodySize), config: config)
                            .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        case let .quote(body):
            HStack(alignment: .top, spacing: CGFloat(spacing.paragraphGap)) {
                Rectangle()
                    .fill(Color.primary.opacity(0.15))
                    .frame(width: 1)
                inlineAttributedView(
                    body,
                    font: config.tokens.fontForBody(size: config.tokens.bodySize - 0.5, weight: .regular),
                    baseSize: CGFloat(config.tokens.bodySize - 0.5),
                    config: config
                )
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                .lineSpacing(CGFloat(spacing.bodyLineSpacing))
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .fixedSize(horizontal: false, vertical: true)
        case let .codeBlock(language, code):
            let blockFill = cardDepth == 0
                ? config.tokens.cardSurface.swiftUIColor
                : config.tokens.cardSoftSurface.swiftUIColor
            VStack(alignment: .leading, spacing: CGFloat(spacing.controlToControl)) {
                if !language.isEmpty {
                    SwiftUI.Text(language)
                        .font(.system(size: CGFloat(config.tokens.microSize), weight: .semibold, design: .monospaced))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                }
                ScrollView(.horizontal, showsIndicators: false) {
                    SwiftUI.Text(code)
                        .font(.system(size: CGFloat(max(12, config.tokens.captionSize - 0.5)), design: .monospaced))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                        .fixedSize(horizontal: true, vertical: true)
                }
            }
            .padding(CGFloat(spacing.cardSoftPadding))
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(blockFill, in: RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusMedium), style: .continuous))
            .overlay {
                if cardDepth == 0 {
                    RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusMedium), style: .continuous)
                        .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                }
            }
        case let .displayMath(latex):
            let parsed = MathParser.parse(latex)
            let size = CGFloat(config.tokens.bodySize + 1)
            let fg = config.tokens.semanticForegroundColor(for: "default")
            let blockFill = cardDepth == 0
                ? config.tokens.cardSurface.swiftUIColor
                : config.tokens.cardSoftSurface.swiftUIColor
            ViewThatFits(in: .horizontal) {
                MathNodeView(node: parsed, baseSize: size, color: fg)
                    .fixedSize(horizontal: true, vertical: true)
                MathNodeView(node: parsed, baseSize: max(11.5, size * 0.84), color: fg)
                    .fixedSize(horizontal: true, vertical: true)
                ScrollView(.horizontal, showsIndicators: false) {
                    MathNodeView(node: parsed, baseSize: max(11.5, size * 0.84), color: fg)
                        .fixedSize(horizontal: true, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .center)
            .padding(.horizontal, CGFloat(spacing.cardSoftPadding))
            .padding(.vertical, CGFloat(max(spacing.unit * 2, spacing.cardSoftPadding - 2)))
            .background(blockFill, in: RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusMedium), style: .continuous))
            .overlay {
                if cardDepth == 0 {
                    RoundedRectangle(cornerRadius: CGFloat(config.tokens.radiusMedium), style: .continuous)
                        .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                }
            }
        case let .table(columns, rows):
            TablePrimitiveView(
                element: VirtualElementNode(
                    id: -1,
                    type: "table",
                    props: [
                        "columns": .array(columns),
                        "rows": .array(rows),
                        "dividers": .bool(true),
                    ]
                ),
                config: config
            )
        case .rule:
            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(maxWidth: .infinity)
                .frame(height: 0.5)
                .padding(.vertical, CGFloat(spacing.unit))
        }
    }

    private func inlineMarkdownText(_ line: String, size: CGFloat, config: IntelligentUIRenderConfig) -> some View {
        inlineAttributedView(
            line,
            font: config.tokens.fontForBody(size: Double(size), weight: .regular),
            baseSize: size,
            config: config
        )
        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
    }

    private func inlineAttributedView(
        _ line: String,
        font: Font,
        baseSize: CGFloat,
        config: IntelligentUIRenderConfig
    ) -> some View {
        Self.styledInlineText(line, font: font, baseSize: baseSize, tokens: config.tokens, isDark: colorScheme == .dark)
            .fixedSize(horizontal: false, vertical: true)
    }

    static func styledInlineAttributed(
        _ raw: String,
        font: Font,
        baseSize: CGFloat,
        tokens: ThemeTokens,
        isDark: Bool = false
    ) -> AttributedString? {
        let result = inlineCache.value(for: raw) {
            let sanitized = sanitizeMalformedHtmlInline(ReadingTypography.display(raw))
            let withCitations = transformInlineCitations(normalizeCjkBoldMarkdown(sanitized))
            return try? AttributedString(
                markdown: withCitations,
                options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
            )
        }
        guard let parsed = result else { return nil }
        let styled = styleLinksAndCitations(in: parsed, font: font, baseSize: baseSize, tokens: tokens, isDark: isDark)
        return applyRemainingBoldMarkers(in: styled, font: font)
    }

    static func styledInlineText(
        _ raw: String,
        font: Font,
        baseSize: CGFloat,
        tokens: ThemeTokens,
        isDark: Bool = false
    ) -> SwiftUI.Text {
        if let repaired = styledInlineAttributed(raw, font: font, baseSize: baseSize, tokens: tokens, isDark: isDark) {
            return SwiftUI.Text(repaired).font(font)
        }
        return fallbackBoldRunsText(sanitizeMalformedHtmlInline(raw), font: font)
    }
}
