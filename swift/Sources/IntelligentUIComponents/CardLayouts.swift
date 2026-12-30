import SwiftUI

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
        if views.count == 1 {
            let natural = views[0].sizeThatFits(.unspecified)
            let width = proposed.flatMap { $0.isFinite ? $0 : nil } ?? natural.width
            let fitted = natural.width <= width ? natural : views[0].sizeThatFits(.init(width: width, height: nil))
            return (width, CGRect(origin: .zero, size: fitted), .zero)
        }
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
