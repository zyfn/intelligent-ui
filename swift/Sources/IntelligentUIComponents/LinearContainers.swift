import IntelligentUICore
import SwiftUI

private func resolvedLayoutToken(_ raw: String?, spacing: AutoSpacingTokens) -> CGFloat? {
    switch raw {
    case "none": return 0
    case "xs": return CGFloat(spacing.xs)
    case "sm": return CGFloat(spacing.sm)
    case "md": return CGFloat(spacing.md)
    case "lg": return CGFloat(spacing.lg)
    case "xl": return CGFloat(spacing.xl)
    default: return nil
    }
}

private func containerInset(_ element: VirtualElementNode, store: VirtualNodeStore, spacing: AutoSpacingTokens) -> CGFloat? {
    if let padding = resolvedLayoutToken(element.props["padding"]?.stringValue, spacing: spacing) {
        return padding
    }
    let surface = element.props["surface"]?.stringValue
    guard surface == "subtle" || surface == "elevated" else { return nil }
    // Preserve full-bleed media, including a rounded image clipped by its parent.
    if element.children.count == 1, let id = element.children.first,
       let child = store.element(for: id), ["image", "svg", "map"].contains(child.type) {
        return nil
    }
    return CGFloat(spacing.md)
}

struct RowPrimitiveView: View {
    @Environment(\.iuiCompactDetails) private var compactDetails
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideRow) private var insideRow
    @Environment(\.iuiCardDepth) private var cardDepth
    @State private var viewport: CGFloat = 0
    @State private var advance = false
    @Environment(\.layoutDirection) private var direction

    var body: some View {
        let childElements = element.children.compactMap { store.element(for: $0) }
        let rawAlign = element.props["align"]?.stringValue
        let isStretch = rawAlign == "stretch"
        let justify = element.props["justify"]?.stringValue
        let grow = element.props["grow"]?.boolValue ?? false
        let align = resolveVerticalAlignment(explicit: rawAlign, children: childElements)
        let scrollable = element.props["scrollable"]?.boolValue ?? false
        let wrap = !scrollable && (element.props["wrap"]?.stringValue == "wrap") && !isStretch
        let explicitGap = resolvedLayoutToken(element.props["gap"]?.stringValue, spacing: config.tokens.spacing)
        let inset = containerInset(element, store: store, spacing: config.tokens.spacing)
        let hasSubtleBorder = element.props["border"]?.stringValue == "subtle"
        let surfaceName = element.props["surface"]?.stringValue
        let surface = config.tokens.surfaceColor(for: surfaceName)
        let radius = CGFloat(config.tokens.cornerRadius(for: element.props["radius"]?.stringValue))
        let clip = element.props["clip"]?.boolValue ?? false
        let effectiveRadius: CGFloat = (clip || surface != .clear || hasSubtleBorder) ? radius : 0
        let expandsHorizontally = scrollable || grow || wrap || isStretch || justify != nil || hasSubtleBorder || (surfaceName != nil && surfaceName != "clear")

        Group {
            if scrollable {
                let spacing = explicitGap ?? CGFloat(config.tokens.spacing.controlToControl)
                // Only passive, compact readings may share a denser strip.
                // Interactive targets retain their full accessible width.
                let readOnly = !childElements.isEmpty && childElements.count == element.children.count &&
                    childElements.allSatisfy { item in
                        item.type == "col" && !item.children.isEmpty && item.children.allSatisfy { id in
                            guard let child = store.element(for: id) else { return false }
                            return child.type == "icon" || (child.type == "text" &&
                                ["micro", "caption"].contains(child.props["variant"]?.stringValue))
                        }
                    }
                let rtl = direction == .rightToLeft
                let tileWidth = Self.stripWidth(viewport: viewport, count: element.children.count, spacing: spacing,
                                                minimum: readOnly ? 32 : 44)
                ScrollView(.horizontal, showsIndicators: true) {
                    HStack(alignment: align, spacing: spacing) {
                        ForEach(element.children, id: \.self) { childId in
                            PrimitiveNodeView(store: store, nodeId: childId, config: config)
                                .frame(minWidth: tileWidth)
                        }
                    }
                    .scrollTargetLayout()
                    .onGeometryChange(for: Bool.self) { [viewport] geo in
                        let rect = geo.frame(in: .scrollView(axis: .horizontal))
                        return rtl ? rect.minX < -1 : rect.maxX > viewport + 1
                    } action: { advance = $0 }
                    .fixedSize(horizontal: false, vertical: isStretch)
                    .padding(.vertical, CGFloat(config.tokens.spacing.unit))
                }
                .scrollTargetBehavior(.viewAligned)
                .overlay(alignment: .trailing) {
                    if advance {
                        Image(systemName: "chevron.forward")
                            .font(.system(size: 10, weight: .semibold))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .frame(width: 16, height: 32)
                            .background(.regularMaterial, in: Capsule())
                            .offset(x: rtl ? -5 : 5)
                            .allowsHitTesting(false)
                            .accessibilityHidden(true)
                    }
                }
                .environment(\.iuiInsideScrollableRow, true)
                .onGeometryChange(for: CGFloat.self) { $0.size.width.rounded(.down) } action: { width in
                    if width > 0, width.isFinite, viewport != width { viewport = width }
                }
            } else if wrap {
                let isCompactInlineWrap = !childElements.isEmpty && childElements.allSatisfy {
                    $0.type == "text" || $0.type == "badge" || $0.type == "icon" || $0.type == "title"
                }
                WrappingFlowLayout(
                    horizontalSpacing: explicitGap ?? CGFloat(config.tokens.spacing.horizontalDefault),
                    verticalSpacing: explicitGap ?? (isCompactInlineWrap
                        ? CGFloat(config.tokens.spacing.controlToControl)
                        : CGFloat(config.tokens.spacing.verticalDefault)),
                    rowVerticalAlignment: align
                ) {
                    ForEach(element.children, id: \.self) { childId in
                        PrimitiveNodeView(store: store, nodeId: childId, config: config)
                    }
                }
            } else if compactDetails, childElements.count == 3, element.children.count == 3,
                      let columns = balancedColumns(childElements, gap: explicitGap, align: align) {
                columns {
                    ForEach(element.children, id: \.self) { id in
                        PrimitiveNodeView(store: store, nodeId: id, config: config)
                    }
                }
            } else if cardDepth > 0, justify == "between", element.children.count == 1,
                      let value = childElements.first, value.type == "col" {
                PrimitiveNodeView(store: store, nodeId: value.id, config: config)
                    .environment(\.iuiValueFooter, true)
            } else if cardDepth > 0, justify == "between", element.children.count == 2, childElements.count == 2,
                      childElements[0].type == "col", childElements[1].type == "button",
                      childElements[1].props["pill"]?.boolValue == true, childElements[1].props["action"] != nil,
                      childElements[1].props["block"]?.boolValue != true {
                ValueActionLayout(gap: explicitGap ?? CGFloat(config.tokens.spacing.sm)) {
                    PrimitiveNodeView(store: store, nodeId: childElements[0].id, config: config)
                        .environment(\.iuiValueFooter, true)
                    PrimitiveNodeView(store: store, nodeId: childElements[1].id, config: config)
                }
            } else if justify == "between", element.children.count == 2, childElements.count == 2,
                      childElements[1].type == "button", childElements[1].props["block"]?.boolValue != true,
                      ["text", "col", "title"].contains(childElements[0].type) {
                // Natural-size the value and action as a pair. When they cannot
                // both fit, retain the value and give the action its own line.
                let label = PrimitiveNodeView(store: store, nodeId: childElements[0].id, config: config)
                let action = childElements[1]
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 0) {
                        label.fixedSize(horizontal: true, vertical: true)
                        Spacer(minLength: explicitGap ?? CGFloat(config.tokens.spacing.sm))
                        ButtonPrimitiveView(store: store, element: action, config: config)
                    }
                    VStack(alignment: .leading, spacing: CGFloat(config.tokens.spacing.sm)) {
                        label
                        ButtonPrimitiveView(store: store, element: action, config: config, forceBlock: true)
                    }
                    .environment(\.iuiInsideRow, false)
                }
            } else {
                AutoSpacedHStack(
                    store: store,
                    childIds: element.children,
                    alignment: align,
                    justify: justify,
                    explicitGap: explicitGap,
                    config: config
                )
            }
        }
        .padding(inset ?? 0)
        .frame(
            minWidth: (insideRow && grow) ? 48 : nil,
            maxWidth: expandsHorizontally ? .infinity : nil,
            alignment: .leading
        )
        .fixedSize(horizontal: false, vertical: isStretch)
        .background(surface)
        .clipShape(RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous))
        .overlay {
            if hasSubtleBorder {
                RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous)
                    .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    .allowsHitTesting(false)
            }
        }
        .environment(\.iuiInsideRow, true)
        .environment(\.iuiInsideStretchRow, isStretch)
    }

    // Fit whole columns whenever their contents allow. A longer strip
    // snaps by child, but a short strip still fills the available line.
    nonisolated static func stripWidth(viewport: CGFloat, count: Int, spacing: CGFloat, minimum: CGFloat = 44) -> CGFloat {
        guard count > 0, viewport.isFinite, viewport > 0 else { return 0 }
        let gap = max(0, spacing)
        let seats = min(CGFloat(count), max(1, floor((viewport + gap) / (minimum + gap))))
        return max(minimum, floor((viewport - (seats - 1) * gap) / seats))
    }

    private func balancedColumns(_ items: [VirtualElementNode], gap: CGFloat?, align: VerticalAlignment) -> BalancedColumns? {
        guard items[0].type == "col", items[2].type == "col",
              items[0].props["grow"]?.boolValue == true, items[2].props["grow"]?.boolValue == true,
              items[0].props["align"]?.stringValue == "start", items[2].props["align"]?.stringValue == "end"
        else { return nil }
        let middle = items[1]
        let minimum: CGFloat?
        if middle.type == "row", middle.props["grow"]?.boolValue == true {
            minimum = 64
        } else if middle.type == "col", middle.props["align"]?.stringValue == "center" {
            minimum = middle.props["grow"]?.boolValue == true ? 72 : nil
        } else { return nil }
        return BalancedColumns(gap: gap ?? CGFloat(config.tokens.spacing.sm), bottomAligned: align == .bottom,
                               connectorMinimum: minimum)
    }

    private func resolveVerticalAlignment(explicit: String?, children: [VirtualElementNode]) -> VerticalAlignment {
        let hasDisplayNumberText = children.contains { child in
            child.type == "text" && ((child.props["variant"]?.stringValue ?? "").hasPrefix("number-"))
        }
        let hasSupportingText = children.contains { child in
            child.type == "text" && !((child.props["variant"]?.stringValue ?? "").hasPrefix("number-"))
        }
        let allTextChildren = children.count >= 2 && children.allSatisfy { $0.type == "text" }
        if allTextChildren && hasDisplayNumberText && hasSupportingText && (explicit == nil || explicit == "center") {
            return .lastTextBaseline
        }
        switch explicit {
        case "start", "stretch": return .top
        case "end": return .bottom
        case "baseline": return .firstTextBaseline
        default: return .center
        }
    }
}

struct ColPrimitiveView: View {
    @Environment(\.dynamicTypeSize) private var typeSize
    @Environment(\.iuiCompactDetails) private var compactDetails
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideRow) private var insideRow
    @Environment(\.iuiInsideStretchRow) private var insideStretchRow
    @Environment(\.iuiInsideCarousel) private var insideCarousel
    @Environment(\.iuiInsideScrollableRow) private var insideScrollableRow

    var body: some View {
        let align = mapHorizontalAlignment(element.props["align"]?.stringValue)
        let justify = element.props["justify"]?.stringValue
        let grow = element.props["grow"]?.boolValue ?? false
        let explicitGap = resolvedLayoutToken(element.props["gap"]?.stringValue, spacing: config.tokens.spacing)
        let inset = containerInset(element, store: store, spacing: config.tokens.spacing)
        let hasSubtleBorder = element.props["border"]?.stringValue == "subtle"
        let surfaceName = element.props["surface"]?.stringValue
        let surface = config.tokens.surfaceColor(for: surfaceName)
        let radius = CGFloat(config.tokens.cornerRadius(for: element.props["radius"]?.stringValue))
        let clip = element.props["clip"]?.boolValue ?? false
        let effectiveRadius: CGFloat = (clip || surface != .clear || hasSubtleBorder) ? radius : 0
        let expandsHorizontally = !insideScrollableRow && (!insideRow || grow || hasSubtleBorder || (surfaceName != nil && surfaceName != "clear"))
        // In a regular message, a column should continue to hug its content.
        let distribution = (insideCarousel || insideStretchRow) && justify != "start" ? justify : nil
        let stretchesVertically = distribution != nil || insideStretchRow
        let childElements = element.children.compactMap { store.element(for: $0) }
        let isPureChecklist = childElements.count >= 2
            && childElements.count == element.children.count
            && childElements.allSatisfy { $0.type == "checkbox" }

        if compactDetails, typeSize.isAccessibilitySize, childElements.count == element.children.count,
           let details = PairedDetails(childElements, store: store) {
            VStack(alignment: .leading, spacing: CGFloat(config.tokens.spacing.sm)) {
                ForEach(details.groups, id: \.self) { group in
                    VStack(alignment: .leading, spacing: CGFloat(config.tokens.spacing.xs)) {
                        ForEach(group, id: \.self) { id in
                            if let text = store.element(for: id), text.type == "text" {
                                TextPrimitiveView(store: store, element: leading(text), config: config)
                            } else {
                                PrimitiveNodeView(store: store, nodeId: id, config: config)
                            }
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else if isPureChecklist && distribution == nil {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(Array(element.children.enumerated()), id: \.element) { idx, childId in
                    if idx > 0 {
                        Rectangle()
                            .fill(config.tokens.separatorColor.swiftUIColor)
                            .frame(maxWidth: .infinity)
                            .frame(height: 0.5)
                            .padding(.leading, 28)
                    }
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        .environment(\.iuiGroupedChoiceRow, true)
                }
            }
            .padding(inset ?? 0)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(surface)
            .clipShape(RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous))
            .overlay {
                if hasSubtleBorder {
                    RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous)
                        .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                        .allowsHitTesting(false)
                }
            }
        } else {
            let side = inset ?? (insideScrollableRow ? CGFloat(config.tokens.spacing.unit * 0.5) : 0)
            let top = inset ?? (insideScrollableRow ? CGFloat(config.tokens.spacing.unit * 2) : 0)
            AutoSpacedVStack(
                store: store,
                childIds: element.children,
                alignment: align,
                justify: distribution,
                explicitGap: explicitGap,
                config: config
            )
            .environment(\.iuiInsideRow, false)
            .environment(\.iuiInsideStretchRow, false)
            .padding(.horizontal, side)
            .padding(.vertical, top)
            .frame(
                minWidth: insideScrollableRow ? 32 : ((insideRow && grow) ? 0 : nil),
                maxWidth: expandsHorizontally ? .infinity : nil,
                maxHeight: stretchesVertically ? .infinity : nil,
                alignment: Alignment(horizontal: align, vertical: .top)
            )
            .background(surface)
            .clipShape(RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous))
            .overlay {
                if hasSubtleBorder {
                    RoundedRectangle(cornerRadius: effectiveRadius, style: .continuous)
                        .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                        .allowsHitTesting(false)
                }
            }
        }
    }

    private func leading(_ text: VirtualElementNode) -> VirtualElementNode {
        var copy = text
        copy.props["textAlign"] = .string("start")
        copy.props["maxLines"] = nil
        return copy
    }

    private func mapHorizontalAlignment(_ value: String?) -> HorizontalAlignment {
        switch value {
        case "center": return .center
        case "end": return .trailing
        default: return .leading
        }
    }
}
