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

    private enum BlockItem {
        case heading(level: Int, text: String)
        case paragraph(String)
        case bulletList([String])
        case orderedList([(marker: String, text: String)])
        case quote(String)
        case codeBlock(language: String, code: String)
        case displayMath(String)
        case table(columns: [PropValue], rows: [PropValue])
        case rule
    }

    public var body: some View {
        let active = config.resolved(for: colorScheme, fontScale: Double(typeScale))
        let spacing = active.tokens.spacing
        let blocks = parseBlocks(raw)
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

    private func blockTopGap(previous: BlockItem, current: BlockItem, spacing: AutoSpacingTokens) -> CGFloat {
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
    private func renderBlock(_ block: BlockItem, config: IntelligentUIRenderConfig) -> some View {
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

    static func styledInlineText(
        _ raw: String,
        font: Font,
        baseSize: CGFloat,
        tokens: ThemeTokens,
        isDark: Bool = false
    ) -> SwiftUI.Text {
        let withCitations = transformInlineCitations(normalizeCjkBoldMarkdown(raw))
        if let parsed = try? AttributedString(
            markdown: withCitations,
            options: AttributedString.MarkdownParsingOptions(interpretedSyntax: .inlineOnlyPreservingWhitespace)
        ) {
            let styled = styleLinksAndCitations(in: parsed, baseSize: baseSize, tokens: tokens, isDark: isDark)
            if !String(styled.characters).contains("**") {
                return SwiftUI.Text(styled).font(font)
            }
            let repaired = applyRemainingBoldMarkers(in: styled, font: font)
            return SwiftUI.Text(repaired).font(font)
        }
        return fallbackBoldRunsText(raw, font: font)
    }

    /// Converts bare numbered references `[1]`, `[2]` (outside code spans and existing Markdown links)
    /// and bracketed citation links `[[1]](url)` into clickable inline citation links (`iui-citation://`).
    static func transformInlineCitations(_ source: String) -> String {
        guard source.contains("[") else { return source }
        let normalizedDoubleBracket = source.replacingOccurrences(
            of: #"\[\[(\d+(?:\s*,\s*\d+)*)\]\]\(([^)\s]+)\)"#,
            with: "[\u{2039}$1\u{203A}]($2)",
            options: .regularExpression
        )
        let chars = Array(normalizedDoubleBracket)
        var out = ""
        var i = 0
        while i < chars.count {
            if chars[i] == "\\", i + 1 < chars.count {
                out += String(chars[i...(i + 1)])
                i += 2
                continue
            }
            if chars[i] == "`" {
                var end = i + 1
                while end < chars.count && chars[end] != "`" { end += 1 }
                let limit = end < chars.count ? end + 1 : chars.count
                out += String(chars[i..<limit])
                i = limit
                continue
            }
            if chars[i] == "[" {
                var end = i + 1
                var depth = 1
                while end < chars.count && depth > 0 {
                    if chars[end] == "\\" { end = min(end + 2, chars.count); continue }
                    if chars[end] == "[" { depth += 1 }
                    if chars[end] == "]" { depth -= 1 }
                    end += 1
                }
                if depth == 0 {
                    if end < chars.count && (chars[end] == "(" || chars[end] == "[") {
                        let open = chars[end]
                        let close: Character = open == "(" ? ")" : "]"
                        var scan = end + 1
                        var nesting = 1
                        while scan < chars.count && nesting > 0 {
                            if chars[scan] == "\\" { scan = min(scan + 2, chars.count); continue }
                            if chars[scan] == open { nesting += 1 }
                            if chars[scan] == close { nesting -= 1 }
                            scan += 1
                        }
                        out += String(chars[i..<scan])
                        i = scan
                        continue
                    }
                    let label = String(chars[(i + 1)..<(end - 1)])
                    if !label.isEmpty, label.allSatisfy({ $0.isASCII && $0.isNumber }),
                       !(i > 0 && chars[i - 1] == "!"),
                       !(end < chars.count && chars[end] == ":") {
                        out += "[\u{2039}\(label)\u{203A}](iui-citation://\(label))"
                        i = end
                        continue
                    }
                }
            }
            out.append(chars[i])
            i += 1
        }
        return out
    }

    private static func styleLinksAndCitations(
        in input: AttributedString,
        baseSize: CGFloat,
        tokens: ThemeTokens,
        isDark: Bool
    ) -> AttributedString {
        var rebuilt = AttributedString()
        let linkInk = tokens.semanticForegroundColor(for: "link")
        let badgeInk = tokens.semanticForegroundColor(for: "secondary")
        let badgeBg = Color.primary.opacity(isDark ? 0.16 : 0.075)

        for run in input.runs {
            guard let url = run.link else {
                rebuilt.append(AttributedString(input[run.range]))
                continue
            }
            let rawText = String(input[run.range].characters).trimmingCharacters(in: .whitespacesAndNewlines)
            let isMarkedCitation = (rawText.hasPrefix("\u{2039}") && rawText.hasSuffix("\u{203A}"))
                || url.scheme == "iui-citation"
            let strippedDigits = rawText
                .trimmingCharacters(in: CharacterSet(charactersIn: "\u{2039}\u{203A}[]"))
                .trimmingCharacters(in: .whitespaces)
            let isNumericBadge = isMarkedCitation
                || (!strippedDigits.isEmpty && strippedDigits.count <= 4 && strippedDigits.allSatisfy { $0.isNumber || $0 == "," || $0 == " " })

            if isNumericBadge {
                let digits = strippedDigits.isEmpty ? rawText : strippedDigits
                // Non-breaking spaces keep the citation badge atomic so line wraps never split off a trailing gray sliver.
                let badgeLabel = "\u{00A0}\(digits)\u{00A0}"
                var badgeAttr = AttributedString(badgeLabel)
                badgeAttr.link = url
                badgeAttr.font = .system(size: max(10.5, min(11.5, baseSize * 0.72)), weight: .medium, design: .rounded).monospacedDigit()
                badgeAttr.foregroundColor = badgeInk
                badgeAttr.backgroundColor = badgeBg
                badgeAttr.baselineOffset = 1.5
                rebuilt.append(badgeAttr)
            } else {
                var styled = AttributedString(input[run.range])
                styled.foregroundColor = linkInk
                styled.underlineStyle = .single
                rebuilt.append(styled)
            }
        }
        return rebuilt
    }

    static func normalizeCjkBoldMarkdown(_ raw: String) -> String {
        // CommonMark flanking rules fail when `**` opens before full-width punctuation or closes
        // after full-width punctuation/percent signs directly before non-whitespace text.
        let ns = raw as NSString
        guard let regex = try? NSRegularExpression(pattern: #"\*\*([^*\n]+?)\*\*"#) else {
            return raw
        }
        let openPunct = CharacterSet(charactersIn: "\u{FF08}\u{3010}\u{201C}\u{300A}\u{300C}\u{300E}")
        let closePunct = CharacterSet(charactersIn: "\u{FF09}\u{3011}\u{201D}\u{300B}\u{300D}\u{300F}%\u{2030}\u{2103}\u{00B0}")
        let matches = regex.matches(in: raw, range: NSRange(location: 0, length: ns.length))
        var out = raw
        for m in matches.reversed() {
            let fullRange = m.range
            let innerRange = m.range(at: 1)
            let inner = ns.substring(with: innerRange)
            guard let firstScalar = inner.unicodeScalars.first,
                  let lastScalar = inner.unicodeScalars.last else { continue }
            var needSpaceBefore = false
            if openPunct.contains(firstScalar), fullRange.location > 0 {
                let prev = ns.substring(with: NSRange(location: fullRange.location - 1, length: 1))
                if let ps = prev.unicodeScalars.first, !CharacterSet.whitespacesAndNewlines.contains(ps) {
                    needSpaceBefore = true
                }
            }
            var needSpaceAfter = false
            let afterIdx = fullRange.location + fullRange.length
            if closePunct.contains(lastScalar), afterIdx < ns.length {
                let next = ns.substring(with: NSRange(location: afterIdx, length: 1))
                if let nsc = next.unicodeScalars.first, !CharacterSet.whitespacesAndNewlines.contains(nsc) {
                    needSpaceAfter = true
                }
            }
            if needSpaceBefore || needSpaceAfter, let swiftRange = Range(fullRange, in: out) {
                let replacement = (needSpaceBefore ? " " : "") + "**\(inner)**" + (needSpaceAfter ? " " : "")
                out.replaceSubrange(swiftRange, with: replacement)
            }
        }
        return out.replacingOccurrences(
            of: #"\$([A-Za-z][A-Za-z0-9_^{}]{0,12})\$"#,
            with: "*$1*",
            options: .regularExpression
        )
    }

    private static func applyRemainingBoldMarkers(in input: AttributedString, font: Font) -> AttributedString {
        var out = AttributedString()
        for run in input.runs {
            let chunk = AttributedString(input[run.range])
            let plain = String(chunk.characters)
            guard run.link == nil, plain.contains("**") else {
                out.append(chunk)
                continue
            }
            let parts = plain.components(separatedBy: "**")
            guard parts.count >= 3 else {
                out.append(chunk)
                continue
            }
            for (idx, piece) in parts.enumerated() where !piece.isEmpty {
                var attr = AttributedString(piece)
                attr.font = idx.isMultiple(of: 2) ? font : font.bold()
                out.append(attr)
            }
        }
        return out
    }

    static func fallbackBoldRunsText(_ raw: String, font: Font) -> SwiftUI.Text {
        let parts = raw.components(separatedBy: "**")
        guard parts.count >= 3 else { return SwiftUI.Text(raw).font(font) }
        var acc = SwiftUI.Text("")
        for (idx, chunk) in parts.enumerated() where !chunk.isEmpty {
            let piece = SwiftUI.Text(chunk).font(font)
            acc = acc + (idx.isMultiple(of: 2) ? piece : piece.bold())
        }
        return acc
    }

    private func parseBlocks(_ text: String) -> [BlockItem] {
        let rawLines = text.components(separatedBy: "\n")
        var out: [BlockItem] = []
        var idx = 0
        while idx < rawLines.count {
            let rawLine = rawLines[idx]
            let trimmed = rawLine.trimmingCharacters(in: .whitespaces)
            if trimmed.isEmpty {
                idx += 1
                continue
            }
            if trimmed.hasPrefix("```") {
                let lang = String(trimmed.dropFirst(3)).trimmingCharacters(in: .whitespaces)
                var codeLines: [String] = []
                idx += 1
                while idx < rawLines.count {
                    if rawLines[idx].trimmingCharacters(in: .whitespaces).hasPrefix("```") {
                        idx += 1
                        break
                    }
                    codeLines.append(rawLines[idx])
                    idx += 1
                }
                out.append(.codeBlock(language: lang, code: codeLines.joined(separator: "\n")))
                continue
            }
            if (trimmed.hasPrefix("$$") && trimmed.hasSuffix("$$") && trimmed.count > 4)
                || (trimmed.hasPrefix("\\[") && trimmed.hasSuffix("\\]") && trimmed.count > 4) {
                let inner = String(trimmed.dropFirst(2).dropLast(2)).trimmingCharacters(in: .whitespacesAndNewlines)
                if !inner.isEmpty { out.append(.displayMath(inner)) }
                idx += 1
                continue
            }
            if trimmed == "$$" || trimmed == "\\[" {
                let closer = trimmed == "$$" ? "$$" : "\\]"
                var mathLines: [String] = []
                idx += 1
                while idx < rawLines.count {
                    let cur = rawLines[idx].trimmingCharacters(in: .whitespaces)
                    if cur == closer {
                        idx += 1
                        break
                    }
                    mathLines.append(rawLines[idx])
                    idx += 1
                }
                let joined = mathLines.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
                if !joined.isEmpty { out.append(.displayMath(joined)) }
                continue
            }
            if trimmed == "---" || trimmed == "***" || trimmed == "___" {
                out.append(.rule)
                idx += 1
                continue
            }
            if idx + 1 < rawLines.count,
               let (cols, rows, nextIdx) = parseGfmPipeTable(lines: rawLines, start: idx) {
                out.append(.table(columns: cols, rows: rows))
                idx = nextIdx
                continue
            }
            if let (hLevel, hText) = parseHeading(trimmed) {
                out.append(.heading(level: hLevel, text: hText))
                idx += 1
            } else if stripBulletPrefix(trimmed) != nil {
                var items: [String] = []
                while idx < rawLines.count,
                      let item = stripBulletPrefix(rawLines[idx].trimmingCharacters(in: .whitespaces)) {
                    items.append(item)
                    idx += 1
                }
                out.append(.bulletList(items))
            } else if parseOrderedPrefix(trimmed) != nil {
                var items: [(marker: String, text: String)] = []
                while idx < rawLines.count,
                      let item = parseOrderedPrefix(rawLines[idx].trimmingCharacters(in: .whitespaces)) {
                    items.append(item)
                    idx += 1
                }
                out.append(.orderedList(items))
            } else if stripBlockquotePrefix(trimmed) != nil {
                var quoteLines: [String] = []
                while idx < rawLines.count,
                      let qLine = stripBlockquotePrefix(rawLines[idx].trimmingCharacters(in: .whitespaces)) {
                    if !qLine.isEmpty { quoteLines.append(qLine) }
                    idx += 1
                }
                if !quoteLines.isEmpty {
                    out.append(.quote(quoteLines.joined(separator: "\n")))
                }
            } else {
                out.append(.paragraph(trimmed))
                idx += 1
            }
        }
        return out
    }

    private func parseHeading(_ line: String) -> (Int, String)? {
        var hashes = 0
        for ch in line {
            if ch == "#" { hashes += 1 } else { break }
        }
        guard hashes >= 1, hashes <= 6 else { return nil }
        let rest = line.dropFirst(hashes)
        guard rest.first == " " else { return nil }
        let title = rest.trimmingCharacters(in: .whitespaces)
        return title.isEmpty ? nil : (hashes, title)
    }

    private func stripBulletPrefix(_ line: String) -> String? {
        for prefix in ["- ", "* ", "\u{2022} "] {
            if line.hasPrefix(prefix) {
                return String(line.dropFirst(prefix.count))
            }
        }
        return nil
    }

    private func parseOrderedPrefix(_ line: String) -> (String, String)? {
        var digits = ""
        var iter = line.makeIterator()
        while let ch = iter.next() {
            if ch.isASCII && ch.isNumber {
                digits.append(ch)
            } else if !digits.isEmpty && (ch == "." || ch == "\u{3001}") {
                let markerLen = digits.count + 1
                let rest = String(line.dropFirst(markerLen)).trimmingCharacters(in: .whitespaces)
                return rest.isEmpty ? nil : ("\(digits)\(ch)", rest)
            } else {
                return nil
            }
        }
        return nil
    }

    private func stripBlockquotePrefix(_ line: String) -> String? {
        if line == ">" { return "" }
        if line.hasPrefix("> ") { return String(line.dropFirst(2)) }
        if line.hasPrefix(">") { return String(line.dropFirst()).trimmingCharacters(in: .whitespaces) }
        return nil
    }

    private func splitGfmRow(_ line: String) -> [String]? {
        var trimmed = line.trimmingCharacters(in: .whitespaces)
        guard trimmed.contains("|") else { return nil }
        if trimmed.hasPrefix("|") { trimmed.removeFirst() }
        if trimmed.hasSuffix("|") && !trimmed.hasSuffix("\\|") { trimmed.removeLast() }
        var cells: [String] = []
        var buf = ""
        var escaped = false
        for ch in trimmed {
            if escaped {
                buf.append(ch)
                escaped = false
            } else if ch == "\\" {
                escaped = true
            } else if ch == "|" {
                cells.append(buf.trimmingCharacters(in: .whitespaces))
                buf = ""
            } else {
                buf.append(ch)
            }
        }
        cells.append(buf.trimmingCharacters(in: .whitespaces))
        return cells.count >= 2 ? cells : nil
    }

    private func parseGfmPipeTable(lines: [String], start: Int) -> ([PropValue], [PropValue], Int)? {
        guard let headers = splitGfmRow(lines[start]),
              let delims = splitGfmRow(lines[start + 1]),
              headers.count == delims.count else {
            return nil
        }
        var aligns: [String] = []
        for rawDelim in delims {
            let d = rawDelim.trimmingCharacters(in: .whitespaces)
            guard d.count >= 2 else { return nil }
            let leftColon = d.hasPrefix(":")
            let rightColon = d.hasSuffix(":")
            let core = d.trimmingCharacters(in: CharacterSet(charactersIn: ":"))
            guard !core.isEmpty, core.allSatisfy({ $0 == "-" }) else { return nil }
            if leftColon && rightColon {
                aligns.append("center")
            } else if rightColon {
                aligns.append("end")
            } else {
                aligns.append("start")
            }
        }
        let columns: [PropValue] = headers.enumerated().map { colIdx, label in
            .object([
                "key": .string("c\(colIdx)"),
                "label": .string(label),
                "align": .string(aligns[colIdx]),
            ])
        }
        var rows: [PropValue] = []
        var cur = start + 2
        while cur < lines.count {
            let lineTrim = lines[cur].trimmingCharacters(in: .whitespaces)
            if lineTrim.isEmpty || lineTrim.hasPrefix("```") || lineTrim.hasPrefix("#") {
                break
            }
            guard let rowCells = splitGfmRow(lineTrim) else { break }
            var rowObj: [String: PropValue] = [:]
            for colIdx in 0..<headers.count {
                let val = colIdx < rowCells.count ? rowCells[colIdx] : ""
                rowObj["c\(colIdx)"] = .string(val)
            }
            rows.append(.object(rowObj))
            cur += 1
        }
        return (columns, rows, cur)
    }
}
