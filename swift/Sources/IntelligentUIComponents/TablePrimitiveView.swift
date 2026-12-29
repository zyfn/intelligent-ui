import CoreText
import IntelligentUICore
import SwiftUI
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

struct TablePrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.layoutDirection) private var direction
    @Namespace private var viewport
    @State private var moreColumns = true
    @State private var isExpanded = false
    @State private var measuredContainerWidth: CGFloat = 0

    struct TableCol: Identifiable {
        let id: String
        let key: String
        let label: String
        let align: Alignment
        let textAlign: TextAlignment
    }

    private struct TableRowItem: Identifiable {
        let id: String
        let index: Int
        let values: [String: PropValue]
    }

    struct ColumnLayoutPlan: Equatable {
        let minWidths: [CGFloat]
        let flexWeights: [CGFloat]
        let scrollWidths: [String: CGFloat]
        let needsHorizontalScroll: Bool
        let colSpacing: CGFloat
        let horizontalPadding: CGFloat
        let compact: Bool
    }

    var body: some View {
        let rtl = direction == .rightToLeft
        let columns = parseColumns()
        let rawRows = element.props["rows"]?.arrayValue ?? []
        let rowItems = parseRows(rawRows, columns: columns)
        let dividers = element.props["dividers"]?.boolValue ?? true
        let stickyHeader = element.props["stickyHeader"]?.boolValue ?? false
        let emptyLabel = element.props["emptyLabel"]?.stringValue ?? "No rows"
        let effectiveWidth = measuredContainerWidth > 80 ? measuredContainerWidth : 320
        let plan = Self.computeLayoutPlan(
            columns: columns,
            rows: rawRows,
            containerWidth: effectiveWidth,
            captionSize: CGFloat(config.tokens.captionSize)
        )

        let radius: CGFloat = cardDepth == 0 ? CGFloat(config.tokens.radiusTable) : 0
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

        VStack(alignment: .leading, spacing: 0) {
            if plan.needsHorizontalScroll {
                ScrollView(.horizontal, showsIndicators: true) {
                    scrollableTableContent(
                        columns: columns,
                        rows: rowItems,
                        dividers: dividers,
                        stickyHeader: stickyHeader,
                        emptyLabel: emptyLabel,
                        fixedWidths: plan.scrollWidths,
                        colSpacing: plan.colSpacing,
                        hPad: plan.horizontalPadding
                    )
                    .onGeometryChange(for: Bool.self) { [viewport] geometry in
                        let frame = geometry.frame(in: .named(viewport))
                        let width = geometry.bounds(of: .named(viewport))?.width ?? effectiveWidth
                        return rtl ? frame.minX < -1 : frame.maxX > width + 1
                    } action: { moreColumns = $0 }
                }
                .coordinateSpace(name: viewport)
                .overlay(alignment: .trailing) {
                    if moreColumns {
                        LinearGradient(colors: [.clear, config.tokens.cardSurface.swiftUIColor],
                                       startPoint: .leading, endPoint: .trailing)
                            .frame(width: 18)
                            .allowsHitTesting(false)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                Rectangle()
                    .fill(config.tokens.tableGridColor.swiftUIColor)
                    .frame(height: 0.5)
                Button {
                    isExpanded = true
                } label: {
                    HStack(spacing: 6) {
                        Image(systemName: "arrow.left.and.right")
                        SwiftUI.Text(config.strings.tableScrollHint(columns: columns.count))
                            .multilineTextAlignment(.leading)
                        Spacer(minLength: 0)
                        Image(systemName: "arrow.up.left.and.arrow.down.right")
                    }
                    .font(.system(size: max(11.5, CGFloat(config.tokens.microSize)), weight: .medium))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    .padding(.horizontal, 12)
                    .padding(.vertical, 4)
                    .frame(minHeight: 44)
                    .contentShape(Rectangle())
                }
                .accessibilityLabel(config.strings.tableExpand)
                .accessibilityHint(config.strings.tableScrollHint(columns: columns.count))
                .buttonStyle(.plain)
                .background(config.tokens.tableHeaderSurface.swiftUIColor.opacity(0.7))
            } else {
                proportionalTableContent(
                    columns: columns,
                    rows: rowItems,
                    dividers: dividers,
                    stickyHeader: stickyHeader,
                    emptyLabel: emptyLabel,
                    minWidths: plan.minWidths,
                    flexWeights: plan.flexWeights,
                    colSpacing: plan.colSpacing,
                    hPad: plan.horizontalPadding,
                    compact: plan.compact
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(config.tokens.cardSurface.swiftUIColor, in: shape)
        .clipShape(shape)
        .overlay {
            shape
                .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: cardDepth == 0 ? 0.5 : 0)
                .allowsHitTesting(false)
        }
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width in
            if width.isFinite && width > 80 && abs(width - measuredContainerWidth) > 0.5 {
                measuredContainerWidth = width
            }
        }
        .contextMenu {
            if !columns.isEmpty && !rowItems.isEmpty {
                Button {
                    isExpanded = true
                } label: {
                    Label(config.strings.tableExpand, systemImage: "arrow.up.left.and.arrow.down.right")
                }
            }
        }
        .sheet(isPresented: $isExpanded) {
            fullscreenTableSheet(
                columns: columns,
                rows: rowItems,
                dividers: dividers,
                emptyLabel: emptyLabel,
                rawRows: rawRows
            )
        }
    }

    @ViewBuilder
    private func fullscreenTableSheet(
        columns: [TableCol],
        rows: [TableRowItem],
        dividers: Bool,
        emptyLabel: String,
        rawRows: [PropValue]
    ) -> some View {
        let wideWidths = computeFullscreenWidths(columns: columns, rows: rawRows)

        VStack(spacing: 0) {
            HStack(spacing: 10) {
                SwiftUI.Text(columns.prefix(3).map(\.label).joined(separator: " · "))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                    .lineLimit(1)
                Spacer(minLength: 8)
                Button {
                    isExpanded = false
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .frame(width: 30, height: 30)
                        .background(config.tokens.cardSoftSurface.swiftUIColor, in: Circle())
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.tableClose)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 14)

            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(height: 0.5)

            ScrollView([.horizontal, .vertical], showsIndicators: true) {
                scrollableTableContent(
                    columns: columns,
                    rows: rows,
                    dividers: dividers,
                    stickyHeader: false,
                    emptyLabel: emptyLabel,
                    fixedWidths: wideWidths,
                    colSpacing: 14,
                    hPad: 16
                )
                .padding(.vertical, 8)
            }
            .coordinateSpace(name: viewport)
        }
        .background(config.tokens.cardSurface.swiftUIColor.ignoresSafeArea())
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        #else
        .frame(minWidth: 620, minHeight: 440)
        #endif
    }

    private func computeFullscreenWidths(columns: [TableCol], rows: [PropValue]) -> [String: CGFloat] {
        let bodySize = CGFloat(config.tokens.captionSize)
        let headerSize = CGFloat(config.tokens.captionSize - 0.5)
        var out: [String: CGFloat] = [:]
        for col in columns {
            let hWidth = Self.measureTextWidth(Self.plainDisplayText(col.label), fontSize: headerSize, bold: true, monospacedDigits: false) + 12
            var maxW = max(72, hWidth)
            for row in rows {
                if let raw = row.objectValue?[col.key]?.displayString {
                    let measured = Self.measureMultiLineMaxWidth(Self.plainDisplayText(raw), fontSize: bodySize, bold: false, monospacedDigits: true) + 14
                    maxW = max(maxW, measured)
                }
            }
            out[col.id] = min(240, maxW)
        }
        return out
    }

    @ViewBuilder
    private func proportionalTableContent(
        columns: [TableCol],
        rows: [TableRowItem],
        dividers: Bool,
        stickyHeader: Bool,
        emptyLabel: String,
        minWidths: [CGFloat],
        flexWeights: [CGFloat],
        colSpacing: CGFloat,
        hPad: CGFloat,
        compact: Bool
    ) -> some View {
        let headerSize = CGFloat(compact ? config.tokens.captionSize - 1.2 : config.tokens.captionSize - 0.5)
        let bodySize = CGFloat(compact ? config.tokens.captionSize - 0.8 : config.tokens.captionSize)
        let rowVPad: CGFloat = compact ? 7.5 : 8.5

        let headerView = VStack(spacing: 0) {
            if !columns.isEmpty {
                ProportionalTableRowLayout(minWidths: minWidths, flexWeights: flexWeights, spacing: colSpacing) {
                    ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                        let plainHeader = Self.plainDisplayText(col.label)
                        formattedCellText(col.label, size: headerSize)
                            .font(.system(size: headerSize, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .multilineTextAlignment(col.textAlign)
                            .accessibilityAddTraits(.isHeader)
                            .lineLimit(Self.displayUnits(plainHeader) <= 8 ? 1 : nil)
                            .lineSpacing(2)
                            .padding(.vertical, rowVPad)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
                    }
                }
                .padding(.horizontal, hPad)
                .background(config.tokens.tableHeaderSurface.swiftUIColor)

                if dividers {
                    Rectangle()
                        .fill(config.tokens.tableGridColor.swiftUIColor)
                        .frame(height: 0.5)
                }
            }
        }

        let bodyRows = VStack(alignment: .leading, spacing: 0) {
            if rows.isEmpty {
                SwiftUI.Text(emptyLabel)
                    .font(.system(size: CGFloat(config.tokens.captionSize)))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    .padding(.horizontal, hPad)
                    .padding(.vertical, 12)
            } else {
                ForEach(rows) { row in
                    ProportionalTableRowLayout(minWidths: minWidths, flexWeights: flexWeights, spacing: colSpacing) {
                        ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                            let rawCell = row.values[col.key]?.displayString ?? ""
                            let atomic = Self.isAtomicCell(Self.plainDisplayText(rawCell))
                            formattedCellText(rawCell, size: bodySize)
                                .font(.system(size: bodySize))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                .monospacedDigit()
                                .multilineTextAlignment(col.textAlign)
                                .lineLimit(atomic ? 1 : nil)
                                .minimumScaleFactor(atomic ? 0.88 : 1)
                                .lineSpacing(2.5)
                                .padding(.vertical, rowVPad)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
                        }
                    }
                    .padding(.horizontal, hPad)
                    if dividers && row.index < rows.count - 1 {
                        Rectangle()
                            .fill(config.tokens.tableGridColor.swiftUIColor)
                            .frame(height: 0.5)
                    }
                }
            }
        }

        if stickyHeader && rows.count > 6 {
            VStack(alignment: .leading, spacing: 0) {
                headerView
                ScrollView(.vertical, showsIndicators: true) {
                    bodyRows
                }
                .frame(maxHeight: 320)
            }
        } else {
            VStack(alignment: .leading, spacing: 0) {
                headerView
                bodyRows
            }
        }
    }

    @ViewBuilder
    private func scrollableTableContent(
        columns: [TableCol],
        rows: [TableRowItem],
        dividers: Bool,
        stickyHeader: Bool,
        emptyLabel: String,
        fixedWidths: [String: CGFloat],
        colSpacing: CGFloat,
        hPad: CGFloat
    ) -> some View {
        let headerSize = CGFloat(config.tokens.captionSize - 0.5)
        let bodySize = CGFloat(config.tokens.captionSize)

        let pin = Self.shouldPinFirstColumn(
            columnCount: columns.count,
            width: columns.first.flatMap { fixedWidths[$0.id] } ?? 0,
            inset: hPad + colSpacing / 2,
            container: measuredContainerWidth
        )
        let headerView = VStack(alignment: .leading, spacing: 0) {
            if !columns.isEmpty {
                HStack(alignment: .top, spacing: colSpacing) {
                    ForEach(Array(columns.enumerated()), id: \.element.id) { index, col in
                        let plainHeader = Self.plainDisplayText(col.label)
                        formattedCellText(col.label, size: headerSize)
                            .font(.system(size: headerSize, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .multilineTextAlignment(col.textAlign)
                            .accessibilityAddTraits(.isHeader)
                            .lineLimit(Self.displayUnits(plainHeader) <= 8 ? 1 : nil)
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.vertical, 8.5)
                            .frame(width: fixedWidths[col.id], alignment: col.align)
                            .frame(maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
                            .modifier(RowHeading(enabled: pin && index == 0, viewport: viewport,
                                inset: hPad, gap: colSpacing, surface: config.tokens.tableHeaderSurface.swiftUIColor,
                                separator: config.tokens.tableGridColor.swiftUIColor))
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, hPad)
                .background(config.tokens.tableHeaderSurface.swiftUIColor)

                if dividers {
                    Rectangle()
                        .fill(config.tokens.tableGridColor.swiftUIColor)
                        .frame(height: 0.5)
                }
            }
        }

        let bodyRows = VStack(alignment: .leading, spacing: 0) {
            if rows.isEmpty {
                SwiftUI.Text(emptyLabel)
                    .font(.system(size: CGFloat(config.tokens.captionSize)))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    .padding(.horizontal, hPad)
                    .padding(.vertical, 12)
            } else {
                ForEach(rows) { row in
                    HStack(alignment: .top, spacing: colSpacing) {
                        ForEach(Array(columns.enumerated()), id: \.element.id) { index, col in
                            let rawCell = row.values[col.key]?.displayString ?? ""
                            let atomic = Self.isAtomicCell(Self.plainDisplayText(rawCell))
                            formattedCellText(rawCell, size: bodySize)
                                .font(.system(size: bodySize))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                .monospacedDigit()
                                .multilineTextAlignment(col.textAlign)
                                .lineLimit(atomic ? 1 : nil)
                                .minimumScaleFactor(atomic ? 0.88 : 1)
                                .lineSpacing(2.5)
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.vertical, 8.5)
                                .frame(width: fixedWidths[col.id], alignment: col.align)
                                .frame(maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
                                .modifier(RowHeading(enabled: pin && index == 0, viewport: viewport,
                                    inset: hPad, gap: colSpacing, surface: config.tokens.cardSurface.swiftUIColor,
                                    separator: config.tokens.tableGridColor.swiftUIColor))
                        }
                    }
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, hPad)
                    if dividers && row.index < rows.count - 1 {
                        Rectangle()
                            .fill(config.tokens.tableGridColor.swiftUIColor)
                            .frame(height: 0.5)
                    }
                }
            }
        }

        if stickyHeader && rows.count > 6 {
            VStack(alignment: .leading, spacing: 0) {
                headerView
                ScrollView(.vertical, showsIndicators: true) {
                    bodyRows
                }
                .frame(maxHeight: 320)
            }
        } else {
            VStack(alignment: .leading, spacing: 0) {
                headerView
                bodyRows
            }
        }
    }

    static func shouldPinFirstColumn(columnCount: Int, width: CGFloat, inset: CGFloat, container: CGFloat) -> Bool {
        // Never obscure the remaining data with a long title column.
        columnCount >= 3 && width > 0 && width + inset <= container * 0.43
    }

    private func parseRows(_ rawRows: [PropValue], columns: [TableCol]) -> [TableRowItem] {
        rawRows.enumerated().map { idx, rowVal in
            let obj = rowVal.objectValue ?? [:]
            let explicitId = obj["id"]?.displayString ?? obj["key"]?.displayString
            let fallbackKey = columns.first.flatMap { obj[$0.key]?.displayString } ?? ""
            let rowId = "\(idx)-\(explicitId ?? fallbackKey)"
            return TableRowItem(id: rowId, index: idx, values: obj)
        }
    }

    private func formattedCellText(_ raw: String, size: CGFloat) -> SwiftUI.Text {
        let cleaned = Self.normalizeCellString(raw)
        return MarkdownBlockContentView.styledInlineText(
            cleaned,
            font: .system(size: size),
            baseSize: size,
            tokens: config.tokens,
            isDark: colorScheme == .dark
        )
    }

    private func parseColumns() -> [TableCol] {
        guard let rawCols = element.props["columns"]?.arrayValue else { return [] }
        return rawCols.compactMap { item in
            guard let obj = item.objectValue, let key = obj["key"]?.stringValue else { return nil }
            let label = obj["label"]?.stringValue ?? key
            let (align, textAlign): (Alignment, TextAlignment) = switch obj["align"]?.stringValue {
            case "center": (.center, .center)
            case "end": (.trailing, .trailing)
            default: (.leading, .leading)
            }
            return TableCol(id: key, key: key, label: label, align: align, textAlign: textAlign)
        }
    }

    static func normalizeCellString(_ raw: String) -> String {
        raw
            .replacingOccurrences(of: #"<br\s*/?>"#, with: "\n", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
    }

    /// Strips Markdown links (`[label](url)` -> `label`), emphasis markers, and malformed HTML so width
    /// measurement reflects only the visible glyphs rendered on screen.
    static func plainDisplayText(_ raw: String) -> String {
        var text = MarkdownBlockContentView.sanitizeMalformedHtmlInline(normalizeCellString(raw))
        text = text.replacingOccurrences(of: #"\[([^\]\n]+)\]\([^)\n]+\)"#, with: "$1", options: .regularExpression)
        text = text
            .replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: "~~", with: "")
            .replacingOccurrences(of: "`", with: "")
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static let atomicCellPatterns: [NSRegularExpression] = [
        // Currency & prices (e.g. ¥74.50, $1,280.00, CNY 662, 120/night)
        #"^(?:\u7EA6\s*)?(?:[\u00A5$\u20AC\u00A3\uFFE5]|HK\$|NT\$|US\$|CNY|RMB|USD|EUR|GBP|JPY)\s*\d[\d,]*(?:\.\d+)?(?:\s*(?:[\u2013\u2014~-]\s*(?:[\u00A5$\u20AC\u00A3\uFFE5])?\d[\d,]*(?:\.\d+)?))?(?:\u8D77|\u5143|\/[\u4EBA\u665A\u5929\u6B21\u6708\u5E74\u5EA7]|\/night|\/mo|\/seat)?$"#,
        #"^(?:\u7EA6\s*)?\d[\d,]*(?:\.\d+)?(?:\u5143|\u5757|\u4E07|\u4EBF|\u516C\u91CC|\u7C73|\u5206\u949F|\u5C0F\u65F6|\u5929|\u665A|\u5206|\u2605|\u2606|%|\u2030|km|m|kg|g|h|min)(?:\u8D77|\u5DE6\u53F3|\/[\u4EBA\u665A\u5929\u6B21])?$"#,
        // Times & durations (e.g. 06:08, 13:30-16:00, 1h 30m)
        #"^\d{1,2}:\d{2}(?:\s*[\u2192\u2013\u2014~-]\s*\d{1,2}:\d{2})?(?:\s*\+\d+[d\u5929])?$"#,
        #"^\d+\s*(?:\u5C0F\u65F6|h)\s*\d+\s*(?:\u5206|\u5206\u949F|m)$"#,
        // Dates (e.g. 2026-12-29, 12/29)
        #"^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$"#,
        #"^\d{1,2}[/-]\d{1,2}$"#,
        #"^\d{1,2}\u6708\d{1,2}\u65E5$"#,
        // Signed deltas, percentages, scores, transport codes (+12.6%, 98.4%, G1450, MU5101)
        #"^[+\u2212-]?\d[\d,]*(?:\.\d+)?(?:\s*[\u2013\u2014~-]\s*[+\u2212-]?\d[\d,]*(?:\.\d+)?)?[%\u2030\u00B0\u2103\u2109]?$"#,
        #"^[A-Z]{1,3}\s?\d{1,5}(?:\/[A-Z]?\d{1,5})?$"#,
    ].compactMap { try? NSRegularExpression(pattern: $0, options: [.caseInsensitive]) }

    private static let atomicTokenRegex: NSRegularExpression? = try? NSRegularExpression(
        pattern: #"(?:[\u00A5$\u20AC\u00A3\uFFE5]|HK\$|NT\$|CNY|USD|EUR|GBP|JPY)\s*\d[\d,]*(?:\.\d+)?(?:\u8D77|\u5143)?|\d{1,2}:\d{2}(?:\s*[\u2192\u2013\u2014~-]\s*\d{1,2}:\d{2})?|\d{4}[-/.]\d{1,2}[-/.]\d{1,2}|[+\u2212-]?\d[\d,]*(?:\.\d+)?[%\u2030]|[A-Z]{1,3}\d{2,5}"#,
        options: [.caseInsensitive]
    )

    static func isAtomicCell(_ plain: String) -> Bool {
        let trimmed = plain.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains("\n"), trimmed.count <= 18 else { return false }
        if trimmed == "-" || trimmed == "--" || trimmed == "—" || trimmed == "N/A" { return true }
        let range = NSRange(location: 0, length: (trimmed as NSString).length)
        return atomicCellPatterns.contains { $0.firstMatch(in: trimmed, range: range) != nil }
    }

    private static let advanceCache = SourceArtifacts<CGFloat>(count: 1_024, cost: 1_000_000, maxEntryBytes: 1_024)

    static func measureTextWidth(_ text: String, fontSize: CGFloat, bold: Bool, monospacedDigits: Bool) -> CGFloat {
        let clean = text.trimmingCharacters(in: .whitespaces)
        guard !clean.isEmpty else { return 0 }
        let key = "\(fontSize)-\(bold)-\(monospacedDigits):" + clean
        return advanceCache.value(for: key) {
            glyphAdvance(clean, fontSize: fontSize, bold: bold, monospacedDigits: monospacedDigits)
        }
    }

    private static func glyphAdvance(_ clean: String, fontSize: CGFloat, bold: Bool, monospacedDigits: Bool) -> CGFloat {
        #if canImport(UIKit)
        let font: UIFont = monospacedDigits
            ? .monospacedDigitSystemFont(ofSize: fontSize, weight: bold ? .semibold : .regular)
            : .systemFont(ofSize: fontSize, weight: bold ? .semibold : .regular)
        #elseif canImport(AppKit)
        let font: NSFont = monospacedDigits
            ? .monospacedDigitSystemFont(ofSize: fontSize, weight: bold ? .semibold : .regular)
            : .systemFont(ofSize: fontSize, weight: bold ? .semibold : .regular)
        #endif
        let attr = NSAttributedString(string: clean, attributes: [.font: font])
        let line = CTLineCreateWithAttributedString(attr)
        let width = CGFloat(CTLineGetTypographicBounds(line, nil, nil, nil))
        return width.isFinite ? ceil(width) : 0
    }

    private static func measureMultiLineMaxWidth(_ text: String, fontSize: CGFloat, bold: Bool, monospacedDigits: Bool) -> CGFloat {
        var best: CGFloat = 0
        for line in text.components(separatedBy: "\n") {
            best = max(best, measureTextWidth(line, fontSize: fontSize, bold: bold, monospacedDigits: monospacedDigits))
        }
        return best
    }

    private static func maxAtomicTokenWidth(in text: String, fontSize: CGFloat) -> CGFloat {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return 0 }
        if isAtomicCell(trimmed) {
            return measureTextWidth(trimmed, fontSize: fontSize, bold: false, monospacedDigits: true)
        }
        guard let regex = atomicTokenRegex else { return 0 }
        let ns = trimmed as NSString
        let matches = regex.matches(in: trimmed, range: NSRange(location: 0, length: ns.length))
        var widest: CGFloat = 0
        for match in matches {
            let token = ns.substring(with: match.range)
            widest = max(widest, measureTextWidth(token, fontSize: fontSize, bold: false, monospacedDigits: true))
        }
        return widest
    }

    /// Computes exact per-column non-breakable minimums, flexible weights, and auto-scroll decision
    /// from real glyph measurement against `containerWidth` (280–350pt phone bubbles through wide desktop).
    static func computeLayoutPlan(
        columns: [TableCol],
        rows: [PropValue],
        containerWidth: CGFloat,
        captionSize: CGFloat
    ) -> ColumnLayoutPlan {
        guard !columns.isEmpty else {
            return ColumnLayoutPlan(
                minWidths: [],
                flexWeights: [],
                scrollWidths: [:],
                needsHorizontalScroll: false,
                colSpacing: 10,
                horizontalPadding: 11,
                compact: false
            )
        }
        let colCount = columns.count
        let compact = colCount >= 5
        let hPad: CGFloat = colCount >= 5 ? 9 : 11
        let colSpacing: CGFloat = colCount >= 5 ? 8 : (colCount == 4 ? 8 : 10)
        let headerSize = compact ? captionSize - 1.2 : captionSize - 0.5
        let bodySize = compact ? captionSize - 0.8 : captionSize

        var minWidths: [CGFloat] = []
        var flexWeights: [CGFloat] = []
        var scrollWidths: [String: CGFloat] = [:]

        for col in columns {
            let plainHeader = plainDisplayText(col.label)
            let headerWidth = measureTextWidth(plainHeader, fontSize: headerSize, bold: true, monospacedDigits: false)
            let headerUnits = displayUnits(plainHeader)
            // Keep short headers (<= 4 CJK chars / <= 8 ASCII units) strictly single-line; allow 2-line wrap on long headers.
            let headerFloor: CGFloat = headerUnits <= 8
                ? (headerWidth + 4)
                : min(headerWidth + 4, max(54, ceil(headerWidth * 0.56) + 6))

            var maxCellW: CGFloat = 0
            var maxAtomicW: CGFloat = 0
            var allAtomicOrEmpty = true

            for row in rows {
                guard let raw = row.objectValue?[col.key]?.displayString else { continue }
                let plain = plainDisplayText(raw)
                guard !plain.isEmpty else { continue }
                let cellW = measureMultiLineMaxWidth(plain, fontSize: bodySize, bold: false, monospacedDigits: true)
                maxCellW = max(maxCellW, cellW)
                let atomicW = maxAtomicTokenWidth(in: plain, fontSize: bodySize)
                maxAtomicW = max(maxAtomicW, atomicW)
                if !isAtomicCell(plain) {
                    allAtomicOrEmpty = false
                }
            }

            let atomicFloor: CGFloat = maxAtomicW > 0 ? min(280, maxAtomicW + 6) : 0
            let proseFloor: CGFloat = (!allAtomicOrEmpty && maxCellW > 64)
                ? min(maxCellW + 6, colCount >= 4 ? 64 : 78)
                : 0
            let colMin = max(38, ceil(max(headerFloor, atomicFloor, proseFloor)))
            minWidths.append(colMin)

            // Give flexible prose columns priority for surplus width so atomic price/time columns stay crisp and tight.
            let surplusDemand = max(0, maxCellW + 6 - colMin)
            let weight: CGFloat = allAtomicOrEmpty
                ? 0.08
                : max(0.35, CGFloat(pow(Double(max(12, surplusDemand + 16)), 0.58)))
            flexWeights.append(weight)

            // Scrolling rows use the full-size type even when a fitted
            // version would have used the compact font.
            let bodyRatio = max(1, captionSize / max(bodySize, 1))
            let readingWidth = ceil(min(176, max(headerWidth + 6, min(maxCellW + 10, 168)) * bodyRatio))
            let preferredScroll = max(ceil(colMin * bodyRatio), readingWidth)
            if col.id == columns.first?.id, colCount >= 3, !allAtomicOrEmpty {
                // Let a verbose row heading wrap before it consumes half
                // the viewport. An atomic heading never loses its floor.
                let budget = floor(containerWidth * 0.43 - hPad - colSpacing / 2)
                scrollWidths[col.id] = max(ceil(colMin * bodyRatio), min(preferredScroll, budget))
            } else {
                scrollWidths[col.id] = preferredScroll
            }
        }

        let totalMinWidth = minWidths.reduce(0, +)
            + CGFloat(max(0, colCount - 1)) * colSpacing
            + 2 * hPad
        let needsScroll = totalMinWidth > (containerWidth + 0.5)
        if needsScroll, colCount >= 4, let first = columns.first, let anchor = scrollWidths[first.id],
           shouldPinFirstColumn(columnCount: colCount, width: anchor,
                                inset: hPad + colSpacing / 2, container: containerWidth) {
            let full = max(1, captionSize / max(bodySize, 1))
            let keys = columns.dropFirst().map(\.id)
            let floors = minWidths.dropFirst().map { ceil($0 * full) }
            let widths = Self.alignedEdges(
                preferred: keys.enumerated().map { scrollWidths[$1] ?? floors[$0] }, floors: floors,
                span: floor(containerWidth - anchor - hPad * 2), spacing: colSpacing
            )
            for (key, width) in zip(keys, widths) { scrollWidths[key] = width }
        }

        return ColumnLayoutPlan(
            minWidths: minWidths,
            flexWeights: flexWeights,
            scrollWidths: scrollWidths,
            needsHorizontalScroll: needsScroll,
            colSpacing: colSpacing,
            horizontalPadding: hPad,
            compact: compact && !needsScroll
        )
    }

    static func displayUnits(_ text: String) -> Int {
        var best = 0
        for line in text.components(separatedBy: "\n") {
            var units = 0
            for scalar in line.unicodeScalars {
                units += scalar.value > 0x7F ? 2 : 1
            }
            best = max(best, units)
        }
        return best
    }
}

/// Synchronous proportional multi-column row layout enforcing hard per-column atomic minimums
/// (`¥74.50`, `13:30–16:00`, `+12.6%`) before distributing surplus width to flexible prose columns.
private struct ProportionalTableRowLayout: Layout {
    let minWidths: [CGFloat]
    let flexWeights: [CGFloat]
    let spacing: CGFloat

    private func columnWidths(for totalWidth: CGFloat, count: Int) -> [CGFloat] {
        guard count > 0 else { return [] }
        let totalGaps = CGFloat(max(0, count - 1)) * spacing
        let available = max(CGFloat(count * 24), totalWidth - totalGaps)
        let floors: [CGFloat] = (minWidths.count == count)
            ? minWidths
            : Array(repeating: available / CGFloat(count), count: count)
        let floorSum = floors.reduce(0, +)
        if floorSum >= available {
            let ratio = available / max(1, floorSum)
            return floors.map { max(16, floor($0 * ratio)) }
        }
        let surplus = available - floorSum
        let activeWeights: [CGFloat] = (flexWeights.count == count)
            ? flexWeights.map { max(0.05, $0) }
            : Array(repeating: 1.0, count: count)
        let weightSum = activeWeights.reduce(0, +)
        return (0..<count).map { idx in
            floor(floors[idx] + surplus * (activeWeights[idx] / max(0.001, weightSum)))
        }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let width = proposal.width.flatMap { ($0.isFinite && $0 > 40) ? $0 : nil } ?? 320
        let widths = columnWidths(for: width, count: subviews.count)
        var maxH: CGFloat = 0
        for (idx, sub) in subviews.enumerated() {
            let sz = sub.sizeThatFits(ProposedViewSize(width: widths[idx], height: nil))
            if sz.height.isFinite {
                maxH = max(maxH, sz.height)
            }
        }
        return CGSize(width: width, height: maxH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard !subviews.isEmpty else { return }
        let widths = columnWidths(for: bounds.width, count: subviews.count)
        var x = bounds.minX
        for (idx, sub) in subviews.enumerated() {
            let w = widths[idx]
            sub.place(
                at: CGPoint(x: x, y: bounds.minY),
                anchor: .topLeading,
                proposal: ProposedViewSize(width: w, height: bounds.height)
            )
            x += w + spacing
        }
    }
}

/// Move the cell inside its own row, without observing scroll offsets as
/// state. The real cell participates in row sizing and remains the single
/// accessibility element, even when its label wraps to several lines.
private struct RowHeading: ViewModifier {
    let enabled: Bool
    let viewport: Namespace.ID
    let inset: CGFloat
    let gap: CGFloat
    let surface: Color
    let separator: Color
    @Environment(\.layoutDirection) private var direction

    func body(content: Content) -> some View {
        if enabled {
            let rtl = direction == .rightToLeft
            content
                .background {
                    surface
                        .overlay(alignment: .trailing) { separator.frame(width: 0.5) }
                        .padding(.leading, -inset)
                        .padding(.trailing, -gap / 2)
                }
                .visualEffect { effect, proxy in
                    let frame = proxy.frame(in: .named(viewport))
                    let width = proxy.bounds(of: .named(viewport))?.width ?? frame.maxX + inset
                    let shift = rtl ? min(0, width - inset - frame.maxX) : max(0, inset - frame.minX)
                    return effect.offset(x: shift)
                }
                .zIndex(1)
        } else {
            content
        }
    }
}
