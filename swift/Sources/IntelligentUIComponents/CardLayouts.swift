import IntelligentUICore
import SwiftUI

extension EnvironmentValues {
    @Entry var iuiCompactDetails = false
    @Entry var iuiValueFooter = false
}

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
        let (first, last) = frames(width: width, value: fit(0, value), action: fit(1, action))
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
        let image = CGRect(x: margin, y: margin, width: w, height: w * 9 / 16)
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

// A group of opposed columns connected by an icon row reads down each
// side at accessibility sizes. Only transpose complete, passive groups.
struct PairedDetails {
    let groups: [[Int]]

    init?(_ rows: [VirtualElementNode], store: VirtualNodeStore) {
        guard (1...3).contains(rows.count), rows.allSatisfy({ $0.type == "row" }),
              let first = rows.first, first.children.count == 3 else { return nil }
        func node(_ id: Int) -> VirtualElementNode? { store.element(for: id) }
        func columns(_ row: VirtualElementNode) -> ([Int], [Int])? {
            guard let left = row.children.first.flatMap(node), let right = row.children.last.flatMap(node),
                  left.type == "col", right.type == "col",
                  left.props["align"]?.stringValue == "start", right.props["align"]?.stringValue == "end",
                  left.props["grow"]?.boolValue == true, right.props["grow"]?.boolValue == true else { return nil }
            return (left.children, right.children)
        }
        func connector(_ id: Int) -> Bool {
            guard let row = node(id), row.type == "row" else { return false }
            return row.children.map { node($0)?.type } == ["icon", "divider", "icon", "divider", "icon"]
        }
        guard var (left, right) = columns(first), let center = node(first.children[1]) else { return nil }
        var middle: [Int] = []
        if center.type == "col" {
            guard center.children.contains(where: connector) else { return nil }
            middle = center.children.filter { !connector($0) }
        } else if !connector(center.id) { return nil }
        for row in rows.dropFirst() {
            let ids = row.children
            if ids.count == 2, row.props["align"]?.stringValue == "baseline" {
                if node(ids[0])?.type != "spacer" { left.append(ids[0]) }
                if node(ids[1])?.type != "spacer" { right.append(ids[1]) }
            } else if (2...3).contains(ids.count), let (start, end) = columns(row) {
                left += start
                right += end
                if ids.count == 3 {
                    guard let summary = node(ids[1]), summary.type == "col" else { return nil }
                    middle += summary.children
                }
            } else { return nil }
        }
        guard (left + right).allSatisfy({ node($0)?.type == "text" }),
              middle.allSatisfy({ ["text", "badge"].contains(node($0)?.type) }) else { return nil }
        groups = [left, middle, right].filter { !$0.isEmpty }
    }
}
