import IntelligentUICore
import SwiftUI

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
        let wrap = (element.props["wrap"]?.stringValue == "wrap") && !isStretch
        let surfaceName = element.props["surface"]?.stringValue
        let surface = config.tokens.surfaceColor(for: surfaceName)
        let radius = CGFloat(config.tokens.cornerRadius(for: element.props["radius"]?.stringValue))
        let clip = element.props["clip"]?.boolValue ?? false
        let expandsHorizontally = grow || wrap || isStretch || justify != nil || (surfaceName != nil && surfaceName != "clear")

        Group {
            if wrap {
                let isCompactInlineWrap = !childElements.isEmpty && childElements.allSatisfy {
                    $0.type == "text" || $0.type == "badge" || $0.type == "icon" || $0.type == "title"
                }
                WrappingFlowLayout(
                    horizontalSpacing: CGFloat(config.tokens.spacing.horizontalDefault),
                    verticalSpacing: isCompactInlineWrap ? 5 : 10,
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
                    config: config
                )
            }
        }
        .frame(
            minWidth: (insideRow && grow) ? 48 : nil,
            maxWidth: expandsHorizontally ? .infinity : nil,
            alignment: .leading
        )
        .fixedSize(horizontal: false, vertical: isStretch)
        .background(surface)
        .clipShape(RoundedRectangle(cornerRadius: clip || surface != .clear ? radius : 0, style: .continuous))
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

    var body: some View {
        let align = mapHorizontalAlignment(element.props["align"]?.stringValue)
        let justify = element.props["justify"]?.stringValue
        let grow = element.props["grow"]?.boolValue ?? false
        let surfaceName = element.props["surface"]?.stringValue
        let surface = config.tokens.surfaceColor(for: surfaceName)
        let radius = CGFloat(config.tokens.cornerRadius(for: element.props["radius"]?.stringValue))
        let clip = element.props["clip"]?.boolValue ?? false
        let expandsHorizontally = !insideRow || grow || (surfaceName != nil && surfaceName != "clear")
        let stretchBetween = justify == "between" && (insideCarousel || insideStretchRow)
        let stretchesVertically = stretchBetween || insideStretchRow
        let childElements = element.children.compactMap { store.element(for: $0) }
        let isPureChecklist = childElements.count >= 2
            && childElements.count == element.children.count
            && childElements.allSatisfy { $0.type == "checkbox" }

        if isPureChecklist {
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
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(surface)
            .clipShape(RoundedRectangle(cornerRadius: clip || surface != .clear ? radius : 0, style: .continuous))
        } else {
            AutoSpacedVStack(
                store: store,
                childIds: element.children,
                alignment: align,
                stretchBetween: stretchBetween,
                config: config
            )
            .environment(\.iuiInsideRow, false)
            .environment(\.iuiInsideStretchRow, false)
            .frame(
                minWidth: (insideRow && grow) ? 0 : nil,
                maxWidth: expandsHorizontally ? .infinity : nil,
                maxHeight: stretchesVertically ? .infinity : nil,
                alignment: Alignment(horizontal: align, vertical: .top)
            )
            .background(surface)
            .clipShape(RoundedRectangle(cornerRadius: clip || surface != .clear ? radius : 0, style: .continuous))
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

        AutoSpacedVStack(
            store: store,
            childIds: element.children,
            alignment: .leading,
            config: config
        )
        .frame(maxHeight: insideCarousel ? .infinity : nil, alignment: .topLeading)
        .padding(padding)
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
            ? config.tokens.semanticForegroundColor(for: "tertiary").opacity(0.65)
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
