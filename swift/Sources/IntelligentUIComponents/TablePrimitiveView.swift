import IntelligentUICore
import SwiftUI

struct TablePrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme
    @State private var isExpanded = false

    private struct TableCol: Identifiable {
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

    var body: some View {
        let columns = parseColumns()
        let rawRows = element.props["rows"]?.arrayValue ?? []
        let rowItems = parseRows(rawRows, columns: columns)
        let dividers = element.props["dividers"]?.boolValue ?? true
        let stickyHeader = element.props["stickyHeader"]?.boolValue ?? false
        let emptyLabel = element.props["emptyLabel"]?.stringValue ?? "No rows"
        let fitsCompactFiveCol = columns.count == 5 && estimateCompactWidth(columns: columns, rows: rawRows) <= 340
        let fitsSixColInBubble = columns.count == 6 && estimateCompactWidth(columns: columns, rows: rawRows) <= 340
        let needsHorizontalScroll = columns.count >= 7
            || (columns.count == 6 && !fitsSixColInBubble)
            || (columns.count == 5 && !fitsCompactFiveCol)
        let isDenseMultiCol = fitsCompactFiveCol || fitsSixColInBubble
        let hPad: CGFloat = fitsSixColInBubble ? 6.5 : (isDenseMultiCol ? 8 : 11)
        let colSpacing: CGFloat = fitsSixColInBubble ? 4.5 : (isDenseMultiCol ? 6 : (columns.count == 4 ? 8 : 10))
        let weights = computeColumnWeights(columns: columns, rows: rawRows)
        let scrollWidths = needsHorizontalScroll ? computeScrollableWidths(columns: columns, rows: rawRows) : [:]

        let radius = CGFloat(config.tokens.radiusTable)
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)

        VStack(alignment: .leading, spacing: 0) {
            if needsHorizontalScroll {
                ZStack(alignment: .trailing) {
                    ScrollView(.horizontal, showsIndicators: true) {
                        scrollableTableContent(
                            columns: columns,
                            rows: rowItems,
                            dividers: dividers,
                            stickyHeader: stickyHeader,
                            emptyLabel: emptyLabel,
                            fixedWidths: scrollWidths,
                            colSpacing: colSpacing,
                            hPad: hPad
                        )
                    }
                    LinearGradient(
                        colors: [.clear, config.tokens.cardSurface.swiftUIColor.opacity(0.92)],
                        startPoint: .leading,
                        endPoint: .trailing
                    )
                    .frame(width: 16)
                    .allowsHitTesting(false)
                }
                Rectangle()
                    .fill(config.tokens.tableGridColor.swiftUIColor)
                    .frame(height: 0.5)
                HStack(spacing: 5) {
                    Image(systemName: "arrow.left.and.right")
                        .font(.system(size: 10, weight: .medium))
                    SwiftUI.Text(config.strings.tableScrollHint(columns: columns.count))
                        .font(.system(size: 11, weight: .regular))
                    Spacer(minLength: 0)
                }
                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(config.tokens.tableHeaderSurface.swiftUIColor.opacity(0.7))
            } else {
                proportionalTableContent(
                    columns: columns,
                    rows: rowItems,
                    dividers: dividers,
                    stickyHeader: stickyHeader,
                    emptyLabel: emptyLabel,
                    weights: weights,
                    colSpacing: colSpacing,
                    hPad: hPad,
                    compact: isDenseMultiCol
                )
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(config.tokens.cardSurface.swiftUIColor, in: shape)
        .clipShape(shape)
        .overlay {
            shape
                .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                .allowsHitTesting(false)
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
        var out: [String: CGFloat] = [:]
        for col in columns {
            let hUnits = max(3, displayUnits(col.label))
            var maxUnits = hUnits
            for row in rows {
                if let text = row.objectValue?[col.key]?.displayString {
                    maxUnits = max(maxUnits, displayUnits(text))
                }
            }
            let minHeader = max(72, CGFloat(min(hUnits, 14)) * 7.5 + 10)
            out[col.id] = min(220, max(minHeader, CGFloat(min(maxUnits, 32)) * 7.2 + 12))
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
        weights: [CGFloat],
        colSpacing: CGFloat,
        hPad: CGFloat,
        compact: Bool
    ) -> some View {
        let headerSize = CGFloat(compact ? config.tokens.captionSize - 1.2 : config.tokens.captionSize - 0.3)
        let bodySize = CGFloat(compact ? config.tokens.captionSize - 0.8 : config.tokens.captionSize + 0.3)
        let rowVPad: CGFloat = compact ? 7.5 : 8

        let headerView = VStack(spacing: 0) {
            if !columns.isEmpty {
                ProportionalTableRowLayout(weights: weights, spacing: colSpacing) {
                    ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                        formattedCellText(col.label, size: headerSize)
                            .font(.system(size: headerSize, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .multilineTextAlignment(col.textAlign)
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
                    ProportionalTableRowLayout(weights: weights, spacing: colSpacing) {
                        ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                            formattedCellText(row.values[col.key]?.displayString ?? "", size: bodySize)
                                .font(.system(size: bodySize))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                .monospacedDigit()
                                .multilineTextAlignment(col.textAlign)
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

        let headerView = VStack(alignment: .leading, spacing: 0) {
            if !columns.isEmpty {
                HStack(alignment: .top, spacing: colSpacing) {
                    ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                        formattedCellText(col.label, size: headerSize)
                            .font(.system(size: headerSize, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .multilineTextAlignment(col.textAlign)
                            .lineSpacing(2)
                            .fixedSize(horizontal: false, vertical: true)
                            .padding(.vertical, 8)
                            .frame(width: fixedWidths[col.id], alignment: col.align)
                            .frame(maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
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
                        ForEach(Array(columns.enumerated()), id: \.element.id) { _, col in
                            formattedCellText(row.values[col.key]?.displayString ?? "", size: bodySize)
                                .font(.system(size: bodySize))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                                .monospacedDigit()
                                .multilineTextAlignment(col.textAlign)
                                .lineSpacing(2.5)
                                .fixedSize(horizontal: false, vertical: true)
                                .padding(.vertical, 8)
                                .frame(width: fixedWidths[col.id], alignment: col.align)
                                .frame(maxHeight: .infinity, alignment: Alignment(horizontal: col.align.horizontal, vertical: .top))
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

    private func parseRows(_ rawRows: [PropValue], columns: [TableCol]) -> [TableRowItem] {
        rawRows.enumerated().map { idx, rowVal in
            let obj = rowVal.objectValue ?? [:]
            let explicitId = obj["id"]?.displayString ?? obj["key"]?.displayString
            let fallbackKey = columns.first.flatMap { obj[$0.key]?.displayString } ?? ""
            let rowId = (explicitId?.isEmpty == false ? explicitId! : "\(idx)-\(fallbackKey)")
            return TableRowItem(id: rowId, index: idx, values: obj)
        }
    }

    private func normalizeCellString(_ raw: String) -> String {
        raw
            .replacingOccurrences(of: #"<br\s*/?>"#, with: "\n", options: [.regularExpression, .caseInsensitive])
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
    }

    private func formattedCellText(_ raw: String, size: CGFloat) -> SwiftUI.Text {
        let cleaned = normalizeCellString(raw)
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

    private func computeColumnWeights(columns: [TableCol], rows: [PropValue]) -> [CGFloat] {
        guard !columns.isEmpty else { return [] }
        return columns.map { col in
            let hUnits = max(3, min(displayUnits(col.label), 14))
            var bodyMax = hUnits
            for row in rows {
                if let text = row.objectValue?[col.key]?.displayString {
                    bodyMax = max(bodyMax, min(displayUnits(text), 34))
                }
            }
            let contentScore = pow(Double(max(4, bodyMax)), 0.52)
            let headerFloor = Double(hUnits) * 0.42
            return CGFloat(max(headerFloor, contentScore))
        }
    }

    private func estimateCompactWidth(columns: [TableCol], rows: [PropValue]) -> CGFloat {
        var total: CGFloat = 13 + CGFloat(max(0, columns.count - 1)) * 4.5
        for col in columns {
            var maxUnits = max(2, displayUnits(col.label))
            for row in rows {
                if let text = row.objectValue?[col.key]?.displayString {
                    maxUnits = max(maxUnits, displayUnits(text))
                }
            }
            if maxUnits <= 4 {
                total += 36
            } else if maxUnits <= 9 {
                total += 48
            } else if maxUnits <= 16 {
                total += 58
            } else {
                total += 82
            }
        }
        return total
    }

    private func computeScrollableWidths(columns: [TableCol], rows: [PropValue]) -> [String: CGFloat] {
        var out: [String: CGFloat] = [:]
        for col in columns {
            let hUnits = max(2, displayUnits(col.label))
            var maxUnits = hUnits
            for row in rows {
                if let text = row.objectValue?[col.key]?.displayString {
                    maxUnits = max(maxUnits, displayUnits(text))
                }
            }
            let minHeader = max(44, CGFloat(min(hUnits, 10)) * 6.5 + 6)
            if maxUnits <= 8 {
                out[col.id] = max(minHeader, CGFloat(maxUnits) * 6.8 + 8)
            } else {
                out[col.id] = min(144, max(minHeader, CGFloat(min(maxUnits, 26)) * 5.5))
            }
        }
        return out
    }

    private func displayUnits(_ text: String) -> Int {
        let stripped = normalizeCellString(text)
            .replacingOccurrences(of: "**", with: "")
            .replacingOccurrences(of: "`", with: "")
        var best = 0
        for line in stripped.components(separatedBy: "\n") {
            var units = 0
            for scalar in line.unicodeScalars {
                units += scalar.value > 0x7F ? 2 : 1
            }
            best = max(best, units)
        }
        return best
    }
}

/// Synchronous frame-0 proportional multi-column row layout guaranteeing zero horizontal overflow
/// inside chat bubbles and nested cards without relying on async `GeometryReader` state updates.
private struct ProportionalTableRowLayout: Layout {
    let weights: [CGFloat]
    let spacing: CGFloat

    private func columnWidths(for totalWidth: CGFloat, count: Int) -> [CGFloat] {
        guard count > 0 else { return [] }
        let totalGaps = CGFloat(max(0, count - 1)) * spacing
        let available = max(CGFloat(count * 24), totalWidth - totalGaps)
        let activeWeights: [CGFloat] = (weights.count == count)
            ? weights.map { max(0.1, $0) }
            : Array(repeating: 1.0, count: count)
        let minShare: CGFloat = available * (count >= 6 ? 0.105 : (count == 5 ? 0.13 : (count == 4 ? 0.16 : 0.20)))
        let sumW = activeWeights.reduce(0, +)
        var raw = activeWeights.map { available * ($0 / max(0.001, sumW)) }

        var locked = Array(repeating: false, count: count)
        var remaining = available
        for idx in 0..<count {
            let floorWidth: CGFloat = (idx == 0 && count <= 4 && available >= 220)
                ? max(minShare, min(74, available * 0.32))
                : minShare
            if raw[idx] < floorWidth {
                raw[idx] = floorWidth
                locked[idx] = true
                remaining -= floorWidth
            }
        }
        let unlockedWeightSum = (0..<count).reduce(CGFloat(0)) { acc, idx in
            locked[idx] ? acc : acc + activeWeights[idx]
        }
        if unlockedWeightSum > 0 && remaining > 0 {
            for idx in 0..<count where !locked[idx] {
                raw[idx] = remaining * (activeWeights[idx] / unlockedWeightSum)
            }
        }
        return raw.map { max(16, floor($0)) }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let width = proposal.width.flatMap { ($0.isFinite && $0 > 40) ? $0 : nil } ?? 305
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
