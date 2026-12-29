import SwiftUI

/// A small comparison grid should spend every track on actual content.
/// Measure once against the proposed width. No first-frame guess, geometry
/// state, or extra hidden views for alternative column counts are needed.
struct AdaptiveGrid: Layout {
    let minimum: CGFloat
    let spacing: CGFloat

    struct Plan {
        let columns: Int
        let itemWidth: CGFloat
        let rows: [CGFloat]
        let size: CGSize
    }

    nonisolated static func columns(count: Int, width: CGFloat, minimum: CGFloat, spacing: CGFloat) -> Int {
        guard count > 0 else { return 0 }
        guard width.isFinite, width > 0, minimum > 0, spacing >= 0 else { return 1 }
        return Int(min(CGFloat(count), max(1, floor((width + spacing) / (minimum + spacing)))))
    }

    func makeCache(subviews: Subviews) -> Plan? { nil }

    func updateCache(_ cache: inout Plan?, subviews: Subviews) { cache = nil }

    private func plan(width: CGFloat, subviews: Subviews) -> Plan {
        let cols = Self.columns(count: subviews.count, width: width, minimum: minimum, spacing: spacing)
        guard cols > 0 else { return Plan(columns: 0, itemWidth: 0, rows: [], size: .zero) }
        let cell = max(0, width - CGFloat(cols - 1) * spacing) / CGFloat(cols)
        var heights = [CGFloat](repeating: 0, count: (subviews.count + cols - 1) / cols)
        for (index, subview) in subviews.enumerated() {
            let height = subview.sizeThatFits(ProposedViewSize(width: cell, height: nil)).height
            if height.isFinite { heights[index / cols] = max(heights[index / cols], height) }
        }
        let height = heights.reduce(0,+) + CGFloat(heights.count - 1) * spacing
        return Plan(columns: cols, itemWidth: cell, rows: heights, size: CGSize(width: width, height: height))
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout Plan?) -> CGSize {
        let width = proposal.width.flatMap { $0.isFinite ? max(0, $0) : nil } ?? max(320, minimum)
        let result = plan(width: width, subviews: subviews)
        cache = result
        return result.size
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout Plan?) {
        let result: Plan
        if let cache, cache.size.width == bounds.width { result = cache }
        else { result = plan(width: bounds.width, subviews: subviews) }
        guard result.columns > 0 else { return }
        var y = bounds.minY
        for (index, subview) in subviews.enumerated() {
            let col = index % result.columns
            let height = result.rows[index / result.columns]
            let x = bounds.minX + CGFloat(col) * (result.itemWidth + spacing)
            subview.place(at: CGPoint(x: x, y: y), anchor: .topLeading,
                          proposal: ProposedViewSize(width: result.itemWidth, height: height))
            if col == result.columns - 1 { y += height + spacing }
        }
    }
}
