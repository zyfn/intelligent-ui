import IntelligentUICore
import SwiftUI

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
    @Environment(\.iuiInsideGrid) private var insideGrid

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
            if variant == "soft" { return .sunk }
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
        let alignedFooters = insideCarousel || (insideGrid && hasValueFooter)
        let pendingCover: Bool = {
            guard element.children.count == 1,
                  let loading = store.element(for: element.children[0]), loading.type == "loading",
                  loading.props["variant"]?.stringValue != "spinner",
                  LoadingPrimitiveView.resolvedLineCount(loading.props["lines"]?.numberValue) == 6 else { return false }
            return LoadingPrimitiveView.resolvedAspectRatio(loading.props["aspectRatio"]?.numberValue) != nil
        }()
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
                .frame(maxWidth: .infinity, maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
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
            .frame(maxWidth: .infinity, maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
            .compositingGroup()
            .shadow(
                color: Color.black.opacity(config.tokens.cardShadowOpacity),
                radius: 6,
                x: 0,
                y: 1
            )
        } else {
            Group {
                if pendingCover {
                    PrimitiveNodeView(store: store, nodeId: element.children[0], config: config)
                } else if hasLeadingCoverMedia {
                    let flush = store.element(for: element.children[0])?.props["radius"]?.stringValue == "none"
                    VStack(alignment: .leading, spacing: 0) {
                        PrimitiveNodeView(store: store, nodeId: element.children[0], config: config)
                            .padding(.top, flush ? 0 : mediaInset)
                            .padding(.horizontal, flush ? 0 : mediaInset)
                        if element.children.count > 1 {
                            AutoSpacedVStack(
                                store: store,
                                childIds: Array(element.children.dropFirst()),
                                alignment: .leading,
                                pinFooter: alignedFooters,
                                config: config
                            )
                            .frame(maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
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
                    .frame(maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
                    .padding(padding)
                }
            }
            .frame(maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
            .environment(\.iuiCardDepth, nextDepth)
            .frame(maxWidth: .infinity, maxHeight: alignedFooters ? .infinity : nil, alignment: .topLeading)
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

    private var hasValueFooter: Bool {
        guard let last = element.children.last, let item = store.element(for: last) else { return false }
        if item.type == "button" { return true }
        return item.type == "text" && (item.props["variant"]?.stringValue ?? "").hasPrefix("number-")
    }

    /// Flatten wrappers whose children already own their surfaces.
    static func isRedundantWrapperCard(element: VirtualElementNode, store: VirtualNodeStore) -> Bool {
        func ownsSurface(_ id: Int) -> Bool {
            guard let child = store.element(for: id) else { return false }
            switch child.type {
            case "card": return child.props["variant"]?.stringValue != "clear"
            case "table", "chart", "map", "carousel": return true
            default: return false
            }
        }
        return !element.children.isEmpty && element.children.allSatisfy { id in
            if ownsSurface(id) { return true }
            guard let wrapper = store.element(for: id),
                  ["row", "col", "grid"].contains(wrapper.type),
                  (wrapper.props["surface"]?.stringValue ?? "clear") == "clear",
                  !wrapper.children.isEmpty else { return false }
            return wrapper.children.allSatisfy(ownsSurface)
        }
    }
}

struct GridPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    var body: some View {
        let spacing = CGFloat(config.tokens.spacing.verticalDefault)
        let preset: CGFloat = switch element.props["columns"]?.stringValue ?? "md" {
        case "sm": 96
        case "lg": 220
        default: 148
        }
        let minWidth = minimumReadingWidth(preset: preset)
        Group {
            if element.children.count <= 16 {
                AdaptiveGrid(minimum: minWidth, spacing: spacing) { items }
            } else {
                // Preserve lazy loading for long result sets.
                LazyVGrid(columns: [GridItem(.adaptive(minimum: minWidth), spacing: spacing, alignment: .top)],
                          alignment: .leading, spacing: spacing) { items }
            }
        }
        .environment(\.iuiInsideGrid, true)
    }

    // A grid of two measurements should stay side by side. A paragraph
    // that would turn into a thin ribbon gets a wider reading column.
    func minimumReadingWidth(preset: CGFloat) -> CGFloat {
        guard element.children.count <= 16 else { return preset }
        var required = preset
        for id in element.children {
            guard let column = store.element(for: id), column.type == "col",
                  (column.props["surface"]?.stringValue ?? "clear") != "clear",
                  column.children.allSatisfy({ child in
                      guard let type = store.element(for: child)?.type else { return false }
                      return ["text", "title", "markdown", "badge"].contains(type)
                  }) else { continue }
            for childID in column.children {
                guard let child = store.element(for: childID), ["text","markdown"].contains(child.type),
                      (child.props["variant"]?.stringValue ?? "body") == "body",
                      child.props["maxLines"] == nil else { continue }
                let raw = child.props["children"]?.stringValue ?? store.collectPlainText(nodeId: childID)
                guard raw.count > 18 else { continue }
                let measure = TablePrimitiveView.measureTextWidth(String(raw.prefix(200)),
                    fontSize: CGFloat(config.tokens.bodySize), bold: false, monospacedDigits: false)
                let floor = ceil(measure / 3) + 2 * CGFloat(config.tokens.spacing.md)
                required = max(required, min(280, floor))
            }
        }
        return required
    }

    private var items: some View {
        ForEach(element.children, id: \.self) { childId in
            let child = store.element(for: childId)
            let painted = child?.type == "col" && (child?.props["surface"]?.stringValue ?? "clear") != "clear"
            PrimitiveNodeView(store: store, nodeId: childId, config: config)
                .environment(\.iuiInsideStretchRow, painted)
                .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
        }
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
