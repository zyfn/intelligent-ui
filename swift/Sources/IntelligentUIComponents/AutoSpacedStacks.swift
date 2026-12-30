import IntelligentUICore
import SwiftUI

struct AutoSpacedVStack: View {
    let store: VirtualNodeStore
    let childIds: [Int]
    let alignment: HorizontalAlignment
    var justify: String? = nil
    var pinFooter: Bool = false
    var explicitGap: CGFloat? = nil
    var stretchChildren: Bool = false
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideGrid) private var insideGrid
    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.iuiInsideScrollableRow) private var insideScrollableRow
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        let hasFooter = pinFooter && childIds.count >= 2
        let distributed = justify == "between" || justify == "around" || justify == "evenly"
        let edgeSpace = justify == "center" || justify == "around" || justify == "evenly"

        VStack(alignment: alignment, spacing: 0) {
            if edgeSpace || justify == "end" { Spacer(minLength: 0) }
            ForEach(Array(childIds.enumerated()), id: \.element) { idx, childId in
                let prevType: String = idx == 0 ? "text" : nodeType(childIds[idx - 1])
                let nextType: String = nodeType(childId)
                let topGap: CGFloat = idx == 0 ? 0 : (explicitGap ?? resolvedVerticalGap(
                    prevId: childIds[idx - 1],
                    currId: childId,
                    prevType: prevType,
                    nextType: nextType
                ))
                if hasFooter && idx == childIds.count - 1 {
                    Spacer(minLength: max(8, topGap))
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        .frame(maxWidth: stretchChildren ? .infinity : nil, alignment: Alignment(horizontal: alignment, vertical: .center))
                        .transition(.opacity)
                } else {
                    // Keep contextual gaps as a minimum and distribute only
                    // surplus height. Around uses two shares between neighbors.
                    if distributed && idx > 0 {
                        Spacer(minLength: 0)
                        if justify == "around" { Spacer(minLength: 0) }
                    }
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        .frame(maxWidth: stretchChildren ? .infinity : nil, alignment: Alignment(horizontal: alignment, vertical: .center))
                        .padding(.top, topGap)
                        .transition(.opacity)
                }
            }
            if edgeSpace { Spacer(minLength: 0) }
        }
        .animation(reduceMotion ? nil : .easeOut(duration: 0.18), value: childIds)
        .frame(maxHeight: hasFooter || justify != nil ? .infinity : nil, alignment: Alignment(horizontal: alignment, vertical: .top))
    }

    private func resolvedVerticalGap(
        prevId: Int,
        currId: Int,
        prevType: String,
        nextType: String
    ) -> CGFloat {
        let spacing = config.tokens.spacing
        if (isGhostLinkRow(prevId) && (nextType == "divider" || isGhostLinkRow(currId)))
            || (isGhostLinkRow(currId) && prevType == "divider") {
            return 0
        }
        if insideScrollableRow {
            return (prevType == "text" && nextType == "text")
                ? CGFloat(spacing.unit * 0.5)
                : CGFloat(spacing.unit * 1.25)
        }
        let base = CGFloat(
            AutoSpacingResolver.verticalSpacing(
                previousType: prevType,
                nextType: nextType,
                inGrid: insideGrid,
                tokens: spacing
            )
        )
        guard cardDepth >= 1 else { return base }
        let currVariant = store.element(for: currId)?.props["variant"]?.stringValue
        if nextType == "text", currVariant == "micro" {
            return CGFloat(spacing.unit)
        }
        if (prevType == "title" || prevType == "row"), nextType == "text" {
            return CGFloat(min(spacing.headingToBodyGap, spacing.unit * 1.5))
        }
        if prevType == "row", nextType == "row" {
            return CGFloat(spacing.unit * 1.5)
        }
        if prevType == "text", nextType == "text" {
            return CGFloat(spacing.textToText)
        }
        if prevType == "divider" || nextType == "divider"
            || AutoSpacingResolver.majorBlockTypes.contains(prevType)
            || AutoSpacingResolver.majorBlockTypes.contains(nextType) {
            return min(base, CGFloat(spacing.paragraphGap))
        }
        return min(base, CGFloat(spacing.verticalDefault))
    }

    private func isGhostLinkRow(_ id: Int) -> Bool {
        guard let el = store.element(for: id), el.type == "button" else { return false }
        return el.props["variant"]?.stringValue == "ghost"
            && el.props["block"]?.boolValue == true
            && el.props["iconEnd"]?.stringValue != nil
    }

    private func nodeType(_ id: Int) -> String {
        switch store.node(for: id) {
        case let .element(el)?: return el.type
        case .text?: return "text"
        case nil: return "text"
        }
    }
}

struct AutoSpacedHStack: View {
    let store: VirtualNodeStore
    let childIds: [Int]
    let alignment: VerticalAlignment
    let justify: String?
    var explicitGap: CGFloat? = nil
    let config: IntelligentUIRenderConfig

    var body: some View {
        let gaps = computeLeadingGaps()
        let isSpaceDistributed = justify == "between" || justify == "around" || justify == "evenly"
        let hasGrowingChild = childIds.contains { cid in
            store.element(for: cid)?.props["grow"]?.boolValue == true
        }
        let useSpacers = isSpaceDistributed && !hasGrowingChild
        let uniformLeadingGap: CGFloat? = {
            guard !useSpacers else { return nil }
            guard gaps.count > 1 else { return CGFloat(config.tokens.spacing.horizontalDefault) }
            let tail = Array(gaps.dropFirst())
            guard let first = tail.first, tail.allSatisfy({ abs($0 - first) < 0.1 }) else { return nil }
            return first
        }()

        if let uniformGap = uniformLeadingGap {
            HStack(alignment: alignment, spacing: uniformGap) {
                if justify == "center" || justify == "end" {
                    Spacer(minLength: 0)
                }
                ForEach(childIds, id: \.self) { childId in
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                }
                if justify == "center" || justify == "start" {
                    Spacer(minLength: 0)
                }
            }
        } else {
            HStack(alignment: alignment, spacing: 0) {
                if justify == "center" || justify == "end" || justify == "around" || justify == "evenly" {
                    Spacer(minLength: 0)
                }
                ForEach(Array(childIds.enumerated()), id: \.element) { idx, childId in
                    let leadingGap = gaps[idx]
                    if idx > 0 && useSpacers {
                        Spacer(minLength: leadingGap)
                        if justify == "around" { Spacer(minLength: 0) }
                    }
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        .padding(.leading, useSpacers ? 0 : leadingGap)
                }
                if justify == "center" || justify == "start" || justify == "around" || justify == "evenly" {
                    Spacer(minLength: 0)
                }
            }
        }
    }

    private func computeLeadingGaps() -> [CGFloat] {
        childIds.enumerated().map { idx, childId in
            guard idx > 0 else { return 0 }
            if let explicitGap { return explicitGap }
            let prevId = childIds[idx - 1]
            if isHorizontalConnectorDivider(prevId) || isHorizontalConnectorDivider(childId) {
                return CGFloat(config.tokens.spacing.unit)
            }
            let prevType = nodeType(prevId)
            let nextType = nodeType(childId)
            if prevType == "image" && nextType == "col" {
                return CGFloat(config.tokens.spacing.verticalDefault)
            }
            return CGFloat(
                AutoSpacingResolver.horizontalSpacing(
                    previousType: prevType,
                    nextType: nextType,
                    previousIsGhostButton: isGhostButton(prevId),
                    nextIsGhostButton: isGhostButton(childId),
                    tokens: config.tokens.spacing
                )
            )
        }
    }

    private func nodeType(_ id: Int) -> String {
        switch store.node(for: id) {
        case let .element(el)?: return el.type
        case .text?: return "text"
        case nil: return "text"
        }
    }

    private func isGhostButton(_ id: Int) -> Bool {
        guard let el = store.element(for: id), el.type == "button" else { return false }
        return el.props["variant"]?.stringValue == "ghost"
    }

    private func isHorizontalConnectorDivider(_ id: Int?) -> Bool {
        guard let id, let el = store.element(for: id), el.type == "divider" else { return false }
        return (el.props["orientation"]?.stringValue ?? "horizontal") == "horizontal"
    }
}

/// Native SwiftUI wrapping flow layout backing `<Row wrap="wrap">`.
struct WrappingFlowLayout: Layout {
    var horizontalSpacing: CGFloat = 8
    var verticalSpacing: CGFloat = 8
    var rowVerticalAlignment: VerticalAlignment = .center

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxWidth = proposal.width.flatMap { $0.isFinite ? $0 : nil } ?? .infinity
        var currentX: CGFloat = 0
        var currentY: CGFloat = 0
        var rowHeight: CGFloat = 0
        var usedWidth: CGFloat = 0

        for subview in subviews {
            let ideal = subview.sizeThatFits(.unspecified)
            let size: CGSize
            if maxWidth.isFinite && ideal.width > maxWidth {
                let wrapped = subview.sizeThatFits(ProposedViewSize(width: maxWidth, height: nil))
                size = CGSize(width: min(wrapped.width, maxWidth), height: wrapped.height)
            } else {
                size = CGSize(width: min(ideal.width, maxWidth), height: ideal.height)
            }
            if currentX > 0 && currentX + horizontalSpacing + size.width > maxWidth {
                currentY += rowHeight + verticalSpacing
                currentX = 0
                rowHeight = 0
            }
            if currentX > 0 { currentX += horizontalSpacing }
            currentX += size.width
            usedWidth = max(usedWidth, currentX)
            rowHeight = max(rowHeight, size.height)
        }
        return CGSize(width: min(usedWidth, maxWidth), height: currentY + rowHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        struct PlacedItem {
            let index: Int
            let x: CGFloat
            let size: CGSize
            let firstBaseline: CGFloat
            let lastBaseline: CGFloat
        }
        var lines: [(y: CGFloat, height: CGFloat, maxFirstBaseline: CGFloat, maxLastBaseline: CGFloat, items: [PlacedItem])] = []
        var currentX = bounds.minX
        var currentY = bounds.minY
        var rowHeight: CGFloat = 0
        var lineMaxFirstBaseline: CGFloat = 0
        var lineMaxLastBaseline: CGFloat = 0
        var currentItems: [PlacedItem] = []

        for (idx, subview) in subviews.enumerated() {
            let ideal = subview.sizeThatFits(.unspecified)
            let itemWidth = min(ideal.width, bounds.width)
            let itemProposal = ProposedViewSize(width: itemWidth, height: nil)
            let dims = subview.dimensions(in: itemProposal)
            let size = CGSize(width: min(dims.width, bounds.width), height: dims.height)
            let firstB = dims[.firstTextBaseline].isFinite ? dims[.firstTextBaseline] : size.height
            let lastB = dims[.lastTextBaseline].isFinite ? dims[.lastTextBaseline] : size.height
            if currentX > bounds.minX && currentX + horizontalSpacing + size.width > bounds.maxX {
                lines.append((y: currentY, height: rowHeight, maxFirstBaseline: lineMaxFirstBaseline, maxLastBaseline: lineMaxLastBaseline, items: currentItems))
                currentY += rowHeight + verticalSpacing
                currentX = bounds.minX
                rowHeight = 0
                lineMaxFirstBaseline = 0
                lineMaxLastBaseline = 0
                currentItems = []
            }
            if currentX > bounds.minX { currentX += horizontalSpacing }
            currentItems.append(PlacedItem(index: idx, x: currentX, size: size, firstBaseline: firstB, lastBaseline: lastB))
            currentX += size.width
            rowHeight = max(rowHeight, size.height)
            lineMaxFirstBaseline = max(lineMaxFirstBaseline, firstB)
            lineMaxLastBaseline = max(lineMaxLastBaseline, lastB)
        }
        if !currentItems.isEmpty {
            lines.append((y: currentY, height: rowHeight, maxFirstBaseline: lineMaxFirstBaseline, maxLastBaseline: lineMaxLastBaseline, items: currentItems))
        }

        for line in lines {
            for item in line.items {
                let yOffset: CGFloat = switch rowVerticalAlignment {
                case .top:
                    0
                case .firstTextBaseline:
                    min(max(0, line.maxFirstBaseline - item.firstBaseline), max(0, line.height - item.size.height))
                case .lastTextBaseline:
                    min(max(0, line.maxLastBaseline - item.lastBaseline), max(0, line.height - item.size.height))
                case .bottom:
                    max(0, line.height - item.size.height)
                default:
                    max(0, (line.height - item.size.height) / 2.0)
                }
                subviews[item.index].place(
                    at: CGPoint(x: item.x, y: line.y + yOffset),
                    proposal: ProposedViewSize(width: item.size.width, height: item.size.height)
                )
            }
        }
    }
}
