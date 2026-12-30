import IntelligentUICore
import SwiftUI

/// A table in the native sheet gives every mark a readable, selectable
/// counterpart, including rows that had no plottable value. Work is bounded
/// to one page and runs only while the sheet is visible.
struct ChartValuesTable: View {
    let model: ChartPrimitiveView.Dataset
    let prefix: String
    let suffix: String
    let config: IntelligentUIRenderConfig
    @State private var page = 0

    struct Page {
        let range: Range<Int>
        let element: VirtualElementNode
        let hasMissing: Bool
    }

    static let pageSize = 20

    static func format(_ raw: PropValue?, prefix: String, suffix: String) -> String? {
        guard let value = raw?.numberValue, value.isFinite else { return nil }
        let magnitude = abs(value)
        var number = PropValue.number(magnitude).displayString
        // Small currency fractions deserve their trailing zero. Keep more
        // precise source values and very large data unrounded, independent
        // of the safety clamping applied to the plotting domain.
        if prefix.count == 1, prefix.unicodeScalars.first?.properties.generalCategory == .currencySymbol,
           let dot = number.firstIndex(of: "."), number[dot...].count == 2 {
            number += "0"
        }
        return (value < 0 ? "−" : "") + prefix + number + suffix
    }

    static func makePage(_ model: ChartPrimitiveView.Dataset, page: Int,
                         strings: IntelligentUIStrings, prefix: String, suffix: String) -> Page {
        let total = model.rows.count
        let first = min(max(0, (total - 1) / pageSize), max(0, page)) * pageSize
        let range = first..<min(first + pageSize, total)
        var columns: [PropValue] = [.object(["key": .string("x"), "label": .string(strings.chartCategory)])]
        for (index, series) in model.series.enumerated() {
            columns.append(.object(["key": .string("y\(index)"), "label": .string(series.label), "align": .string("end")]))
        }
        var missing = false
        let rows: [PropValue] = range.map { index in
            let input = model.rows[index].objectValue ?? [:]
            let category = input[model.axis]?.displayString ?? String(index)
            var fields: [String: PropValue] = ["x": .string(category.isEmpty ? "—" : category)]
            for (offset, series) in model.series.enumerated() {
                let value = format(input[series.dataKey], prefix: prefix, suffix: suffix)
                missing = missing || value == nil
                fields["y\(offset)"] = .string(value ?? "—")
            }
            return .object(fields)
        }
        let table = VirtualElementNode(id: 1, type: "table", props: [
            // The sheet already owns vertical scrolling. Allow only horizontal overflow here.
            "columns": .array(columns), "rows": .array(rows),
        ])
        return Page(range: range, element: table, hasMissing: missing)
    }

    var body: some View {
        let snapshot = Self.makePage(model, page: page, strings: config.strings, prefix: prefix, suffix: suffix)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 4) {
                SwiftUI.Text(config.strings.chartDataHeading)
                    .font(.headline)
                    .accessibilityAddTraits(.isHeader)
                Spacer(minLength: 6)
                if model.rows.count > Self.pageSize {
                    pageButton(next: false, index: snapshot.range.lowerBound / Self.pageSize)
                    SwiftUI.Text("\(snapshot.range.lowerBound + 1)–\(snapshot.range.upperBound) / \(model.rows.count)")
                        .font(.caption.monospacedDigit())
                    pageButton(next: true, index: snapshot.range.lowerBound / Self.pageSize)
                }
            }
            TablePrimitiveView(element: snapshot.element, config: config)
                .equatable()
                .textSelection(.enabled)
            if snapshot.hasMissing {
                SwiftUI.Text(config.strings.chartMissing)
                    .font(.caption)
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
            }
        }
        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
        .onChange(of: ObjectIdentifier(model)) { _, _ in page = 0 }
    }

    private func pageButton(next: Bool, index: Int) -> some View {
        Button {
            page = index + (next ? 1 : -1)
        } label: {
            Image(systemName: next ? "chevron.forward" : "chevron.backward")
                .font(.subheadline.weight(.medium))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel(config.strings.chartPageLabel(next: next))
        .buttonStyle(.plain)
        .disabled(next ? (index + 1) * Self.pageSize >= model.rows.count : index == 0)
    }
}
