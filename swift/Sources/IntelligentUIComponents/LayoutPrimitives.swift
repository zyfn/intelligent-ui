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
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideRow) private var insideRow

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
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack(alignment: align, spacing: explicitGap ?? CGFloat(config.tokens.spacing.controlToControl)) {
                        ForEach(element.children, id: \.self) { childId in
                            PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        }
                    }
                    .fixedSize(horizontal: false, vertical: isStretch)
                    .padding(.vertical, CGFloat(config.tokens.spacing.unit))
                }
                .environment(\.iuiInsideScrollableRow, true)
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

        if isPureChecklist && distribution == nil {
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
            let resolvedPad = inset ?? (insideScrollableRow ? CGFloat(config.tokens.spacing.unit * 2) : 0)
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
            .padding(resolvedPad)
            .frame(
                minWidth: insideScrollableRow ? 62 : ((insideRow && grow) ? 0 : nil),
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

    private func mapHorizontalAlignment(_ value: String?) -> HorizontalAlignment {
        switch value {
        case "center": return .center
        case "end": return .trailing
        default: return .leading
        }
    }
}

struct StackPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let isBlock = element.props["block"]?.boolValue ?? false
        let baseChildIds = element.children.filter { childId in
            store.element(for: childId)?.type != "stack-item"
        }
        let overlayItems = element.children.compactMap { childId -> VirtualElementNode? in
            guard let el = store.element(for: childId), el.type == "stack-item" else {
                return nil
            }
            return el
        }
        let overlayInset = CGFloat(config.tokens.spacing.unit * 2)

        if baseChildIds.isEmpty {
            ZStack {
                ForEach(overlayItems, id: \.id) { item in
                    let decorative = item.props["decorative"]?.boolValue ?? false
                    StackItemPrimitiveView(store: store, element: item, config: config)
                        .allowsHitTesting(!decorative)
                }
            }
            .frame(maxWidth: isBlock ? .infinity : nil)
        } else {
            ZStack {
                ForEach(baseChildIds, id: \.self) { childId in
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                }
            }
            .frame(maxWidth: isBlock ? .infinity : nil)
            .overlay {
                if !overlayItems.isEmpty {
                    ZStack {
                        ForEach(overlayItems, id: \.id) { item in
                            let placement = item.props["placement"]?.stringValue
                            let alignment = StackItemPrimitiveView.mapPlacement(placement)
                            let decorative = item.props["decorative"]?.boolValue ?? false
                            StackItemPrimitiveView(store: store, element: item, config: config)
                                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: alignment)
                                .allowsHitTesting(!decorative)
                        }
                    }
                    .padding(overlayInset)
                }
            }
        }
    }
}

struct StackItemPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let placement = element.props["placement"]?.stringValue
        let decorative = element.props["decorative"]?.boolValue ?? false

        AutoSpacedVStack(
            store: store,
            childIds: element.children,
            alignment: Self.horizontalAlignment(for: placement),
            config: config
        )
        .accessibilityHidden(decorative)
    }

    static func mapPlacement(_ raw: String?) -> Alignment {
        switch raw {
        case "top-start": return .topLeading
        case "top-center": return .top
        case "top-end": return .topTrailing
        case "center-start": return .leading
        case "center-end": return .trailing
        case "bottom-start": return .bottomLeading
        case "bottom-center": return .bottom
        case "bottom-end": return .bottomTrailing
        default: return .center
        }
    }

    static func horizontalAlignment(for raw: String?) -> HorizontalAlignment {
        switch raw {
        case "top-start", "center-start", "bottom-start":
            return .leading
        case "top-end", "center-end", "bottom-end":
            return .trailing
        default:
            return .center
        }
    }
}

struct CardPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.iuiInsideCarousel) private var insideCarousel

    private enum ResolvedCardSurface {
        case clear
        case elevated
        case sunk
    }

    var body: some View {
        let variant = element.props["variant"]?.stringValue ?? "default"
        let redundantWrapper = variant != "clear" && Self.isRedundantWrapperCard(element: element, store: store)
        let surfaceMode: ResolvedCardSurface = {
            if variant == "clear" || redundantWrapper || cardDepth >= 2 { return .clear }
            if cardDepth == 0 { return .elevated }
            return .sunk
        }()
        let padding: CGFloat = switch surfaceMode {
        case .clear: 0
        case .elevated: CGFloat(config.tokens.cardPadding(for: "default"))
        case .sunk: CGFloat(config.tokens.cardPadding(for: "soft"))
        }
        let radius: CGFloat = switch surfaceMode {
        case .clear: 0
        case .elevated: CGFloat(config.tokens.radiusCard)
        case .sunk: CGFloat(config.tokens.radiusLarge)
        }
        let shape = RoundedRectangle(cornerRadius: radius, style: .continuous)
        let nextDepth = (surfaceMode == .clear) ? cardDepth : (cardDepth + 1)
        let mediaInset = CGFloat(config.tokens.spacing.unit * 2)
        let hasLeadingCoverMedia: Bool = {
            guard surfaceMode != .clear,
                  let firstId = element.children.first,
                  let firstEl = store.element(for: firstId) else {
                return false
            }
            guard firstEl.type == "image" else { return false }
            let size = firstEl.props["size"]?.stringValue?.lowercased()
            return size == nil || size == "full"
        }()
        let hasLeadingSideMedia: Bool = {
            guard surfaceMode != .clear,
                  !hasLeadingCoverMedia,
                  element.children.count == 1,
                  let rowEl = store.element(for: element.children[0]),
                  rowEl.type == "row",
                  rowEl.props["align"]?.stringValue == "stretch",
                  let firstRowChild = rowEl.children.first,
                  store.element(for: firstRowChild)?.type == "image" else {
                return false
            }
            return true
        }()
        let hasTicketStubSplit: Bool = {
            guard surfaceMode == .elevated,
                  element.children.count >= 3,
                  let dividerEl = store.element(for: element.children[element.children.count - 2]),
                  dividerEl.type == "divider",
                  dividerEl.props["variant"]?.stringValue == "dashed" else {
                return false
            }
            return true
        }()

        if hasTicketStubSplit {
            let ticketRadius = max(radius, 20)
            let notchRadius: CGFloat = 8
            let topIds = Array(element.children.dropLast(2))
            let footerId = element.children[element.children.count - 1]
            let topShape = TicketTopSectionShape(cornerRadius: ticketRadius)
            let stubShape = TicketStubBottomShape(cornerRadius: ticketRadius, notchRadius: notchRadius)
            let surfaceFill = config.tokens.cardSurface.swiftUIColor
            let borderColor = config.tokens.cardBorder.swiftUIColor

            VStack(alignment: .leading, spacing: 0) {
                VStack(alignment: .leading, spacing: 0) {
                    AutoSpacedVStack(
                        store: store,
                        childIds: topIds,
                        alignment: .leading,
                        config: config
                    )
                    .padding(.top, padding)
                    .padding(.horizontal, padding)
                    .padding(.bottom, CGFloat(config.tokens.spacing.sm))
                    if insideCarousel {
                        Spacer(minLength: 0)
                            .frame(maxWidth: .infinity)
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
                .background(surfaceFill, in: topShape)
                .clipShape(topShape)
                .overlay {
                    TicketTopBorderPath(cornerRadius: ticketRadius)
                        .stroke(borderColor, lineWidth: 0.5)
                        .allowsHitTesting(false)
                }

                PrimitiveNodeView(store: store, nodeId: footerId, config: config)
                    .padding(.top, 14)
                    .padding(.bottom, 12)
                    .padding(.horizontal, padding)
                    .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
                    .overlay(alignment: .top) {
                        DashedHorizontalLine()
                            .stroke(
                                config.tokens.semanticForegroundColor(for: "tertiary").opacity(0.30),
                                style: StrokeStyle(lineWidth: 1, dash: [3, 3])
                            )
                            .frame(height: 1)
                            .padding(.horizontal, padding)
                            .offset(y: notchRadius - 0.5)
                            .allowsHitTesting(false)
                    }
                    .background(surfaceFill, in: stubShape)
                    .clipShape(stubShape)
                    .overlay {
                        TicketStubBorderPath(cornerRadius: ticketRadius, notchRadius: notchRadius)
                            .stroke(borderColor, lineWidth: 0.5)
                            .allowsHitTesting(false)
                    }
            }
            .environment(\.iuiCardDepth, nextDepth)
            .frame(maxWidth: .infinity, maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
            .compositingGroup()
            .shadow(
                color: Color.black.opacity(config.tokens.cardShadowOpacity),
                radius: 6,
                x: 0,
                y: 1
            )
        } else {
            Group {
                if hasLeadingCoverMedia {
                    VStack(alignment: .leading, spacing: 0) {
                        PrimitiveNodeView(store: store, nodeId: element.children[0], config: config)
                            .padding(.top, mediaInset)
                            .padding(.horizontal, mediaInset)
                        if element.children.count > 1 {
                            AutoSpacedVStack(
                                store: store,
                                childIds: Array(element.children.dropFirst()),
                                alignment: .leading,
                                pinFooter: insideCarousel,
                                config: config
                            )
                            .frame(maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
                            .padding(.top, max(mediaInset, padding - CGFloat(config.tokens.spacing.unit)))
                            .padding(.horizontal, padding)
                            .padding(.bottom, padding)
                        }
                    }
                } else if hasLeadingSideMedia {
                    PrimitiveNodeView(store: store, nodeId: element.children[0], config: config)
                        .padding(.top, mediaInset)
                        .padding(.leading, mediaInset)
                        .padding(.bottom, mediaInset)
                        .padding(.trailing, padding)
                } else {
                    AutoSpacedVStack(
                        store: store,
                        childIds: element.children,
                        alignment: .leading,
                        config: config
                    )
                    .frame(maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
                    .padding(padding)
                }
            }
            .frame(maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
            .environment(\.iuiCardDepth, nextDepth)
            .frame(maxWidth: .infinity, maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
            .background {
                switch surfaceMode {
                case .elevated:
                    shape
                        .fill(config.tokens.cardSurface.swiftUIColor)
                        .shadow(
                            color: Color.black.opacity(config.tokens.cardShadowOpacity),
                            radius: 6,
                            x: 0,
                            y: 1
                        )
                case .sunk:
                    shape.fill(config.tokens.cardSoftSurface.swiftUIColor)
                case .clear:
                    EmptyView()
                }
            }
            .clipShape(shape)
            .overlay {
                if surfaceMode == .elevated {
                    shape
                        .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                        .allowsHitTesting(false)
                }
            }
        }
    }

    /// Collapses a `<Card>` whose sole child is another non-clear `<Card>`.
    static func isRedundantWrapperCard(element: VirtualElementNode, store: VirtualNodeStore) -> Bool {
        guard element.children.count == 1,
              let soleChild = store.element(for: element.children[0]),
              soleChild.type == "card" else {
            return false
        }
        return (soleChild.props["variant"]?.stringValue ?? "default") != "clear"
    }
}

struct GridPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let spacing = CGFloat(config.tokens.spacing.verticalDefault)
        let minWidth: CGFloat = switch element.props["columns"]?.stringValue ?? "md" {
        case "sm": 96
        case "lg": 220
        default: 148
        }
        let gridItems = [GridItem(.adaptive(minimum: minWidth), spacing: spacing, alignment: .top)]

        LazyVGrid(columns: gridItems, alignment: .leading, spacing: spacing) {
            ForEach(element.children, id: \.self) { childId in
                PrimitiveNodeView(store: store, nodeId: childId, config: config)
                    .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
            }
        }
        .environment(\.iuiInsideGrid, true)
    }
}

struct CarouselPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @State private var scrolledNodeId: Int?
    @State private var containerWidth: CGFloat = 0

    var body: some View {
        let spacing = CGFloat(max(10, config.tokens.spacing.horizontalDefault + 4))
        let onChangeCb = element.props["onChange"]?.callbackId
        let snapMode = element.props["snap"]?.stringValue ?? "mandatory"
        let snapAnchor: UnitPoint = switch element.props["snapAlign"]?.stringValue {
        case "center": .center
        case "end": .trailing
        default: .leading
        }
        let hasMultiple = element.children.count > 1
        let resolvedCardWidth: CGFloat = {
            guard containerWidth > 120 else { return 288 }
            let peek: CGFloat = hasMultiple ? 32 : 0
            return min(320, max(248, containerWidth - peek - (hasMultiple ? spacing : 0)))
        }()

        ScrollView(.horizontal, showsIndicators: false) {
            HStack(alignment: .top, spacing: spacing) {
                ForEach(element.children, id: \.self) { childId in
                    PrimitiveNodeView(store: store, nodeId: childId, config: config)
                        .environment(\.iuiInsideCarousel, true)
                        .frame(width: resolvedCardWidth, alignment: .topLeading)
                        .frame(maxHeight: .infinity, alignment: .topLeading)
                        .id(childId)
                }
            }
            .fixedSize(horizontal: false, vertical: true)
            .scrollTargetLayout()
            .padding(.vertical, 6)
        }
        .clipped()
        .modifier(CarouselSnapModifier(mandatory: snapMode != "proximity"))
        .scrollPosition(id: $scrolledNodeId, anchor: snapAnchor)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width in
            if width.isFinite && width > 40 && abs(width - containerWidth) > 0.5 {
                containerWidth = width
            }
        }
        .onAppear {
            let requested = element.props["activeIndex"]?.intValue ?? 0
            if element.children.indices.contains(requested) {
                scrolledNodeId = element.children[requested]
            } else {
                scrolledNodeId = element.children.first
            }
        }
        .onChange(of: element.props["activeIndex"]?.intValue) { _, nextIdx in
            if let nextIdx, element.children.indices.contains(nextIdx) {
                scrolledNodeId = element.children[nextIdx]
            }
        }
        .onChange(of: scrolledNodeId) { _, nextId in
            if let nextId, let idx = element.children.firstIndex(of: nextId), let onChangeCb {
                config.onCallback(onChangeCb, [.number(Double(idx))])
            }
        }
    }
}

private struct CarouselSnapModifier: ViewModifier {
    let mandatory: Bool

    func body(content: Content) -> some View {
        if mandatory {
            content.scrollTargetBehavior(.viewAligned(limitBehavior: .always))
        } else {
            content.scrollTargetBehavior(.viewAligned(limitBehavior: .automatic))
        }
    }
}

struct DividerPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiInsideRow) private var insideRow

    var body: some View {
        let orientation = element.props["orientation"]?.stringValue ?? "horizontal"
        let variant = element.props["variant"]?.stringValue ?? "solid"
        let strokeColor = insideRow
            ? config.tokens.semanticForegroundColor(for: "tertiary").opacity(0.45)
            : config.tokens.separatorColor.swiftUIColor

        if orientation == "vertical" {
            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(width: 1)
                .frame(minHeight: 16, maxHeight: .infinity)
        } else if variant == "dashed" {
            DashedHorizontalLine()
                .stroke(
                    strokeColor,
                    style: StrokeStyle(
                        lineWidth: insideRow ? 1.5 : 0.75,
                        dash: insideRow ? [4, 4] : [3, 3]
                    )
                )
                .frame(maxWidth: .infinity)
                .frame(height: insideRow ? 1.5 : 1)
        } else {
            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(maxWidth: .infinity)
                .frame(height: 0.5)
        }
    }
}

private struct DashedHorizontalLine: Shape {
    func path(in rect: CGRect) -> Path {
        Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.midY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.midY))
        }
    }
}

private struct TicketTopSectionShape: Shape {
    let cornerRadius: CGFloat

    func path(in rect: CGRect) -> Path {
        let r = min(cornerRadius, rect.width / 2, rect.height)
        return Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.maxY))
            path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + r))
            path.addRelativeArc(
                center: CGPoint(x: rect.minX + r, y: rect.minY + r),
                radius: r,
                startAngle: .degrees(180),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: rect.maxX - r, y: rect.minY))
            path.addRelativeArc(
                center: CGPoint(x: rect.maxX - r, y: rect.minY + r),
                radius: r,
                startAngle: .degrees(270),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY))
            path.closeSubpath()
        }
    }
}

private struct TicketTopBorderPath: Shape {
    let cornerRadius: CGFloat

    func path(in rect: CGRect) -> Path {
        let inset = rect.insetBy(dx: 0.25, dy: 0)
        let top = inset.minY + 0.25
        let r = min(cornerRadius, inset.width / 2, max(0, inset.maxY - top))
        return Path { path in
            path.move(to: CGPoint(x: inset.minX, y: inset.maxY))
            path.addLine(to: CGPoint(x: inset.minX, y: top + r))
            path.addRelativeArc(
                center: CGPoint(x: inset.minX + r, y: top + r),
                radius: r,
                startAngle: .degrees(180),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: inset.maxX - r, y: top))
            path.addRelativeArc(
                center: CGPoint(x: inset.maxX - r, y: top + r),
                radius: r,
                startAngle: .degrees(270),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: inset.maxX, y: inset.maxY))
        }
    }
}

private struct TicketStubBottomShape: Shape {
    let cornerRadius: CGFloat
    let notchRadius: CGFloat

    func path(in rect: CGRect) -> Path {
        let n = min(notchRadius, max(0, rect.height / 3))
        let r = min(cornerRadius, rect.width / 2, max(0, rect.height - 2 * n))
        return Path { path in
            path.move(to: CGPoint(x: rect.minX, y: rect.minY))
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.minY))
            path.addRelativeArc(
                center: CGPoint(x: rect.maxX, y: rect.minY + n),
                radius: n,
                startAngle: .degrees(270),
                delta: .degrees(-180)
            )
            path.addLine(to: CGPoint(x: rect.maxX, y: rect.maxY - r))
            path.addRelativeArc(
                center: CGPoint(x: rect.maxX - r, y: rect.maxY - r),
                radius: r,
                startAngle: .degrees(0),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: rect.minX + r, y: rect.maxY))
            path.addRelativeArc(
                center: CGPoint(x: rect.minX + r, y: rect.maxY - r),
                radius: r,
                startAngle: .degrees(90),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: rect.minX, y: rect.minY + 2 * n))
            path.addRelativeArc(
                center: CGPoint(x: rect.minX, y: rect.minY + n),
                radius: n,
                startAngle: .degrees(90),
                delta: .degrees(-180)
            )
            path.closeSubpath()
        }
    }
}

private struct TicketStubBorderPath: Shape {
    let cornerRadius: CGFloat
    let notchRadius: CGFloat

    func path(in rect: CGRect) -> Path {
        let inset = rect.insetBy(dx: 0.25, dy: 0)
        let bottom = inset.maxY - 0.25
        let n = min(notchRadius, max(0, (bottom - inset.minY) / 3))
        let r = min(cornerRadius, inset.width / 2, max(0, bottom - inset.minY - 2 * n))
        return Path { path in
            path.move(to: CGPoint(x: inset.maxX, y: inset.minY))
            path.addRelativeArc(
                center: CGPoint(x: inset.maxX, y: inset.minY + n),
                radius: n,
                startAngle: .degrees(270),
                delta: .degrees(-180)
            )
            path.addLine(to: CGPoint(x: inset.maxX, y: bottom - r))
            path.addRelativeArc(
                center: CGPoint(x: inset.maxX - r, y: bottom - r),
                radius: r,
                startAngle: .degrees(0),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: inset.minX + r, y: bottom))
            path.addRelativeArc(
                center: CGPoint(x: inset.minX + r, y: bottom - r),
                radius: r,
                startAngle: .degrees(90),
                delta: .degrees(90)
            )
            path.addLine(to: CGPoint(x: inset.minX, y: inset.minY + 2 * n))
            path.addRelativeArc(
                center: CGPoint(x: inset.minX, y: inset.minY + n),
                radius: n,
                startAngle: .degrees(90),
                delta: .degrees(-180)
            )
        }
    }
}
