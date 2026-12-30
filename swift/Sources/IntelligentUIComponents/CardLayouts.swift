import IntelligentUICore
import SwiftUI

// Keep opposing labels symmetric even when one wraps. A connector takes a
// third of the row, while a summary only takes its measured width.
struct BalancedColumns: Layout {
    let gap: CGFloat
    let bottomAligned: Bool
    let connectorMinimum: CGFloat?

    func widths(_ width: CGFloat, ideal: CGFloat) -> [CGFloat] {
        let available = max(0, width - 2 * gap)
        let middle: CGFloat
        if let connectorMinimum {
            middle = min(available, 136, max(connectorMinimum, width * 0.33))
        } else {
            middle = min(available * 0.34, max(64, ideal))
        }
        let side = (available - middle) / 2
        return [side, middle, side]
    }

    private func measure(_ width: CGFloat, _ views: Subviews) -> [CGSize] {
        guard views.count == 3 else { return [] }
        let sizes = widths(width, ideal: connectorMinimum == nil ? views[1].sizeThatFits(.unspecified).width : 0)
        return zip(views, sizes).map { view, w in
            CGSize(width: w, height: view.sizeThatFits(.init(width: w, height: nil)).height)
        }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 320
        return CGSize(width: width, height: measure(width, subviews).map(\.height).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        for (index, size) in measure(bounds.width, subviews).enumerated() {
            let bottom = bottomAligned && index != 1
            subviews[index].place(at: CGPoint(x: x + size.width / 2, y: bottom ? bounds.maxY : bounds.midY),
                                  anchor: bottom ? .bottom : .center, proposal: .init(size))
            x += size.width + gap
        }
    }
}

// Measure the value at its natural width before SwiftUI compresses digits.
// Keep both children mounted when a larger font moves the action below.
struct ValueActionLayout: Layout {
    let gap: CGFloat

    func frames(width: CGFloat, value: CGSize, action: CGSize) -> (CGRect, CGRect) {
        let fits = value.width + gap + action.width <= width
        let height = max(value.height, action.height)
        return (CGRect(origin: CGPoint(x: 0, y: fits ? (height - value.height) / 2 : 0), size: value),
                CGRect(origin: CGPoint(x: max(0, width - action.width),
                                       y: fits ? (height - action.height) / 2 : value.height + gap), size: action))
    }

    private func plan(_ proposed: CGFloat?, _ views: Subviews) -> (CGFloat, CGRect, CGRect) {
        guard views.count == 2 else { return (0, .zero, .zero) }
        let value = views[0].sizeThatFits(.unspecified)
        let action = views[1].sizeThatFits(.unspecified)
        let width = proposed.flatMap { $0.isFinite ? $0 : nil } ?? value.width + gap + action.width
        func fit(_ index: Int, _ size: CGSize) -> CGSize {
            size.width <= width ? size : views[index].sizeThatFits(.init(width: width, height: nil))
        }
        let fittedAction = fit(1, action)
        var fittedValue = fit(0, value)
        // If multi-line supporting copy pushes the left column past the button,
        // let the left column wrap inside the remaining slot before stacking.
        let sideSlot = width - gap - fittedAction.width
        if fittedValue.width > sideSlot, sideSlot >= 100 {
            let wrapped = views[0].sizeThatFits(.init(width: sideSlot, height: nil))
            if wrapped.width <= sideSlot + 0.5 {
                fittedValue = wrapped
            }
        }
        let (first, last) = frames(width: width, value: fittedValue, action: fittedAction)
        return (width, first, last)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let (width, first, last) = plan(proposal.width, subviews)
        return CGSize(width: width, height: max(first.maxY, last.maxY))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let (_, first, last) = plan(bounds.width, subviews)
        for (view, frame) in zip(subviews, [first, last]) {
            view.place(at: CGPoint(x: bounds.minX + frame.minX, y: bounds.minY + frame.minY), proposal: .init(frame.size))
        }
    }
}

// A portrait thumbnail can sit beside its copy only if both have enough
// space. Switching to a cover retains the image loader and the action state.
struct AdaptiveMediaLayout: Layout {
    let margin: CGFloat
    let inset: CGFloat
    let gap: CGFloat
    let stacked: Bool

    func frames(width: CGFloat, measure: (CGFloat) -> CGFloat) -> (image: CGRect, copy: CGRect, height: CGFloat) {
        let usable = width - margin - inset - gap
        if !stacked, usable >= 104 + 144 {
            let w = min(144, max(104, usable / 3))
            let h = max(w * 1.5, measure(usable - w))
            return (CGRect(x: margin, y: margin, width: w, height: w * 1.5),
                    CGRect(x: margin + w + gap, y: margin, width: usable - w, height: h), h + 2 * margin)
        }
        let w = max(0, width - 2 * margin)
        let textWidth = max(0, width - 2 * inset)
        let image = CGRect(x: margin, y: margin, width: w, height: MediaFrame.height(width: w, ratio: 16.0 / 9))
        let copy = CGRect(x: inset, y: image.maxY + gap, width: textWidth, height: measure(textWidth))
        return (image, copy, copy.maxY + inset)
    }

    private func plan(_ width: CGFloat, _ views: Subviews) -> (image: CGRect, copy: CGRect, height: CGFloat) {
        guard views.count == 2 else { return (.zero, .zero, 0) }
        if views[0].sizeThatFits(.init(width: 104, height: 156)) == .zero {
            let w = max(0, width - 2 * inset)
            let h = views[1].sizeThatFits(.init(width: w, height: nil)).height
            return (.zero, CGRect(x: inset, y: inset, width: w, height: h), h + 2 * inset)
        }
        return frames(width: width) { views[1].sizeThatFits(.init(width: $0, height: nil)).height }
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let width = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? 348
        return CGSize(width: width, height: plan(width, subviews).height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let layout = plan(bounds.width, subviews)
        for (view, rect) in zip(subviews, [layout.image, layout.copy]) {
            view.place(at: CGPoint(x: bounds.minX + rect.minX, y: bounds.minY + rect.minY), proposal: .init(rect.size))
        }
    }
}

// A macro can request column-major reading at accessibility sizes.
// Every row contributes a leading/trailing cell and an optional middle
// cell. Keep arbitrary content intact, omitting only decorative tracks.
struct ColumnReadingOrder {
    let groups: [[Int]]

    init?(_ rows: [VirtualElementNode], store: VirtualNodeStore) {
        var columns = [[Int](), [Int](), [Int]()]
        for row in rows {
            guard row.type == "row", (2...3).contains(row.children.count) else { return nil }
            for (offset, id) in row.children.enumerated() {
                let index = offset == row.children.count - 1 ? 2 : offset
                let cell = store.element(for: id)
                let children = cell?.type == "col" ? cell?.children ?? [] : [id]
                for child in children {
                    let item = store.element(for: child)
                    let isRouteDividerTrack = item?.type == "row" && (item?.children.contains {
                        store.element(for: $0)?.type == "divider"
                    } == true)
                    if item?.type == "spacer" || isRouteDividerTrack { continue }
                    columns[index].append(child)
                }
            }
        }
        groups = columns.filter { !$0.isEmpty }
    }
}
