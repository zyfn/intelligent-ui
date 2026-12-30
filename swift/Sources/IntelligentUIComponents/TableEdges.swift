import CoreGraphics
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

// Only the fade observes changes at the boundary. Scrolling does not need
// column counting or a new measurement pass over the table's contents.
@MainActor
final class TableScrollEdge: ObservableObject {
    @Published var hasMore = true

    nonisolated static func hasMore(frame: CGRect, viewport: CGFloat, rtl: Bool) -> Bool {
        rtl ? frame.minX < -1 : frame.maxX > viewport + 1
    }
}

struct TableEdgeFade: View {
    @ObservedObject var edge: TableScrollEdge
    let surface: Color

    var body: some View {
        if edge.hasMore {
            LinearGradient(colors: [.clear, surface], startPoint: .leading, endPoint: .trailing)
                .frame(width: 16)
                .allowsHitTesting(false)
                .accessibilityHidden(true)
        }
    }
}
