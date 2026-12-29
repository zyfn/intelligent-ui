import CoreGraphics
import IntelligentUICore
import SwiftUI

extension TablePrimitiveView {
    /// Use complete columns at the two resting positions. During a drag the
    /// content moves freely. Only the measured slack above each floor can be
    /// taken back. This keeps both money and time ranges indivisible.
    static func alignedEdges(preferred: [CGFloat], floors: [CGFloat], span: CGFloat, spacing: CGFloat) -> [CGFloat] {
        guard preferred.count == floors.count, !preferred.isEmpty, span.isFinite, span > 0 else {
            return preferred
        }
        var widths = preferred
        var reserved = Set<Int>()

        func align(_ range: [Int]) {
            var group = [Int]()
            var available = span
            for i in range {
                if reserved.contains(i) { break }
                let minimum = floors[i] + spacing
                guard minimum <= available else { break }
                // Preserve prose measure. A single line may wrap, but a long
                // paragraph must not be squeezed down to a two-glyph column.
                let demand = (group + [i]).reduce(CGFloat(0)) { $0 + preferred[$1] + spacing }
                if !group.isEmpty && demand > span * 1.22 { break }
                group.append(i)
                available -= minimum
            }
            guard !group.isEmpty else { return }
            let slack = group.reduce(CGFloat(0)) { $0 + max(0, preferred[$1] - floors[$1]) }
            guard available - slack <= min(52, span * 0.27) else { return }
            var left = available
            for (offset, i) in group.enumerated() {
                let extra: CGFloat
                if offset == group.count - 1 { extra = left }
                else if available < slack && slack > 0 {
                    extra = floor(available * max(0, preferred[i] - floors[i]) / slack)
                } else {
                    extra = floor(max(0, preferred[i] - floors[i]) + (available - slack) / CGFloat(group.count))
                }
                widths[i] = floors[i] + extra
                left -= extra
                reserved.insert(i)
            }
        }
        align(Array(widths.indices.reversed()))
        align(Array(widths.indices))
        return widths
    }
}


struct TableWindow: Sendable, Equatable {
    let first: Int
    let last: Int
    let pinned: Bool
    let preceding: Bool
    let following: Bool

    var systemImage: String {
        if !preceding { return "arrow.forward" }
        return following ? "arrow.left.and.right" : "arrow.backward"
    }

    var label: String {
        let range = first == last ? String(first) : "\(first)–\(last)"
        if pinned && first > 2 { return "1, \(range)" }
        return first == 2 && pinned ? "1–\(last)" : range
    }

    static func visible(widths: [CGFloat], gap: CGFloat, inset: CGFloat, viewport: CGFloat,
                        offset: CGFloat, pinned: Bool) -> Self {
        let left = offset + (pinned ? inset + (widths.first ?? 0) + gap / 2 : 0)
        let right = offset + viewport
        var x = inset
        var first: Int?
        var last = 1
        for (i,width) in widths.enumerated() {
            let amount = min(x + width, right) - max(x, left)
            if amount >= min(width * 0.5, 24) {
                if first == nil { first = i + 1 }
                last = i + 1
            }
            x += width + gap
        }
        return Self(first: first ?? 1, last: last, pinned: pinned, preceding: offset > 1,
                    following: x - gap + inset > right + 1)
    }
}

// Only the hint and the fade observe page changes. Horizontal dragging must
// not remeasure all Core Text glyphs on every tick.
@MainActor
final class TableNavigation: ObservableObject {
    @Published var page: TableWindow?
}

struct TableEdgeFade: View {
    @ObservedObject var navigation: TableNavigation
    let surface: Color

    var body: some View {
        if navigation.page?.following != false {
            LinearGradient(colors: [.clear,surface], startPoint: .leading, endPoint: .trailing)
                .frame(width: 16)
                .allowsHitTesting(false)
        }
    }
}

struct TableNavigator: View {
    @ObservedObject var navigation: TableNavigation
    let count: Int
    let config: IntelligentUIRenderConfig
    let expand: () -> Void

    var body: some View {
        let page = navigation.page
        let label = "\(page?.label ?? "1") / \(count)"
        Button(action: expand) {
            HStack(spacing: 6) {
                Image(systemName: page?.systemImage ?? "arrow.forward")
                SwiftUI.Text(label).monospacedDigit()
                Spacer(minLength: 6)
                SwiftUI.Text(config.strings.tableExpand)
                Image(systemName: "arrow.up.left.and.arrow.down.right")
            }
            .font(.system(size: max(12, CGFloat(config.tokens.microSize)), weight: .medium))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
            .padding(.horizontal, 12)
            .padding(.vertical, 4)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityLabel(config.strings.tableExpand)
        .accessibilityValue(label)
        .accessibilityHint(config.strings.tableScrollHint(columns: count))
        .buttonStyle(.plain)
        .background(config.tokens.tableHeaderSurface.swiftUIColor.opacity(0.7))
    }
}
