import IntelligentUICore
import SwiftUI

/// Host-customizable container for each non-empty `<MessageBreak />` segment.
/// The SDK partitions top-level nodes while keeping one shared `VirtualNodeStore` and sandbox;
/// the host controls bubble background, corner radius, padding, and inter-segment spacing.
public struct IntelligentUISegmentContainer {
    public let spacing: CGFloat
    private let builder: @MainActor (Int, AnyView) -> AnyView

    public init<Container: View>(
        spacing: CGFloat = 8,
        @ViewBuilder _ builder: @escaping @MainActor (_ index: Int, _ content: AnyView) -> Container
    ) {
        self.spacing = spacing
        self.builder = { index, content in
            AnyView(builder(index, content))
        }
    }

    @MainActor
    func makeView(index: Int, content: AnyView) -> AnyView {
        builder(index, content)
    }
}

/// Top-level SwiftUI renderer consuming ONLY `IntelligentUICore` (`VirtualNodeStore` + callbacks).
/// Completely decoupled from `JavaScriptCore` / `IntelligentUISandbox`.
public struct IntelligentUISurfaceView: View {
    public let store: VirtualNodeStore
    public let fallbackMarkdown: String
    public let config: IntelligentUIRenderConfig
    private var segmentContainerConfig: IntelligentUISegmentContainer?

    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .body) private var typeScale: CGFloat = 1.0

    public init(
        store: VirtualNodeStore,
        fallbackMarkdown: String,
        config: IntelligentUIRenderConfig = IntelligentUIRenderConfig(),
        segmentContainer: IntelligentUISegmentContainer? = nil
    ) {
        self.store = store
        self.fallbackMarkdown = fallbackMarkdown
        self.config = config
        self.segmentContainerConfig = segmentContainer
    }

    /// Wraps each non-empty `<MessageBreak />` segment (and single-segment / fallback views)
    /// in a host-defined SwiftUI container (e.g. chat bubble background, corner radius, spacing).
    public func segmentContainer<Container: View>(
        spacing: CGFloat = 8,
        @ViewBuilder _ builder: @escaping @MainActor (_ index: Int, _ content: AnyView) -> Container
    ) -> IntelligentUISurfaceView {
        var copy = self
        copy.segmentContainerConfig = IntelligentUISegmentContainer(spacing: spacing, builder)
        return copy
    }

    public var body: some View {
        let activeConfig = config.resolved(for: colorScheme, fontScale: Double(typeScale))
        Group {
            if store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) {
                let fallback = FallbackMarkdownView(markdown: fallbackMarkdown, config: activeConfig)
                if let container = segmentContainerConfig {
                    container.makeView(index: 0, content: AnyView(fallback))
                } else {
                    fallback
                }
            } else {
                let segments = store.messageSegments
                if let container = segmentContainerConfig {
                    if !segments.isEmpty {
                        VStack(alignment: .leading, spacing: container.spacing) {
                            ForEach(segments) { segment in
                                container.makeView(
                                    index: segment.index,
                                    content: AnyView(
                                        AutoSpacedVStack(
                                            store: store,
                                            childIds: segment.nodeIds,
                                            alignment: .leading,
                                            config: activeConfig
                                        )
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                    )
                                )
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                } else if segments.count > 1 {
                    VStack(alignment: .leading, spacing: CGFloat(activeConfig.tokens.spacing.sectionGap)) {
                        ForEach(segments) { segment in
                            AutoSpacedVStack(
                                store: store,
                                childIds: segment.nodeIds,
                                alignment: .leading,
                                config: activeConfig
                            )
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                } else if let single = segments.first {
                    AutoSpacedVStack(
                        store: store,
                        childIds: single.nodeIds,
                        alignment: .leading,
                        config: activeConfig
                    )
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .tint(activeConfig.tokens.semanticForegroundColor(for: "link"))
        .environment(\.openURL, OpenURLAction { url in
            if url.scheme == "iui-citation" {
                let ref = url.host ?? url.lastPathComponent
                let action = ActionEnvelope(type: "open_citation", payload: ["index": .string(ref)])
                activeConfig.onAction(action)
                return .handled
            }
            let resolved: URL = {
                if url.scheme == nil, let base = activeConfig.baseURL,
                   let abs = URL(string: url.relativeString, relativeTo: base)?.absoluteURL {
                    return abs
                }
                return url
            }()
            let envelope = ActionEnvelope(type: "open_url", payload: ["url": .string(resolved.absoluteString)])
            if (try? ActionValidator.validate(envelope, isUserInteraction: true)) != nil {
                activeConfig.onAction(envelope)
                return .handled
            }
            return .discarded
        })
    }
}

private struct FallbackMarkdownView: View {
    let markdown: String
    let config: IntelligentUIRenderConfig

    var body: some View {
        MarkdownBlockContentView(raw: markdown, config: config)
    }
}

struct PrimitiveNodeView: View {
    let store: VirtualNodeStore
    let nodeId: Int
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        switch store.node(for: nodeId) {
        case nil:
            EmptyView()
        case let .text(textNode):
            MarkdownBlockContentView.styledInlineText(
                textNode.text,
                font: config.tokens.fontForBody(size: config.tokens.bodySize, weight: .regular),
                baseSize: CGFloat(config.tokens.bodySize),
                tokens: config.tokens,
                isDark: colorScheme == .dark
            )
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .lineSpacing(CGFloat(config.tokens.spacing.bodyLineSpacing))
            .fixedSize(horizontal: false, vertical: true)
        case let .element(el):
            renderElement(el)
        }
    }

    @ViewBuilder
    private func renderElement(_ el: VirtualElementNode) -> some View {
        if let tag = PrimitiveTag(rawValue: el.type) {
            switch tag {
            // Core: Layout (10)
            case .row: // tag:row
                RowPrimitiveView(store: store, element: el, config: config)
            case .col: // tag:col
                ColPrimitiveView(store: store, element: el, config: config)
            case .stack: // tag:stack
                StackPrimitiveView(store: store, element: el, config: config)
            case .stackItem: // tag:stack-item
                StackItemPrimitiveView(store: store, element: el, config: config)
            case .spacer: // tag:spacer
                Spacer(minLength: 0)
            case .card: // tag:card
                CardPrimitiveView(store: store, element: el, config: config)
            case .grid: // tag:grid
                GridPrimitiveView(store: store, element: el, config: config)
            case .carousel: // tag:carousel
                CarouselPrimitiveView(store: store, element: el, config: config)
            case .table: // tag:table
                TablePrimitiveView(element: el, config: config)
            case .divider: // tag:divider
                DividerPrimitiveView(element: el, config: config)
            case .messageBreak: // tag:message-break
                EmptyView()

            // Core: Typography (4)
            case .title: // tag:title
                TitlePrimitiveView(store: store, element: el, config: config)
            case .text: // tag:text
                TextPrimitiveView(store: store, element: el, config: config)
            case .badge: // tag:badge
                BadgePrimitiveView(store: store, element: el, config: config)
            case .markdown: // tag:markdown
                MarkdownPrimitiveView(store: store, element: el, config: config)

            // Core: Interactive (10)
            case .button: // tag:button
                ButtonPrimitiveView(store: store, element: el, config: config)
            case .pressable: // tag:pressable
                PressablePrimitiveView(store: store, element: el, config: config)
            case .input: // tag:input
                InputPrimitiveView(element: el, config: config)
            case .textarea: // tag:textarea
                TextareaPrimitiveView(element: el, config: config)
            case .checkbox: // tag:checkbox
                CheckboxPrimitiveView(element: el, config: config)
            case .radioGroup: // tag:radio-group
                RadioGroupPrimitiveView(element: el, config: config)
            case .tabs: // tag:tabs
                TabsPrimitiveView(element: el, config: config)
            case .select: // tag:select
                SelectPrimitiveView(element: el, config: config)
            case .slider: // tag:slider
                SliderPrimitiveView(element: el, config: config)
            case .datePicker: // tag:date-picker
                DatePickerPrimitiveView(element: el, config: config)
            case .collapsible: // tag:collapsible
                CollapsiblePrimitiveView(store: store, element: el, config: config)

            // Core: Media & Overlay (6)
            case .image: // tag:image
                ImagePrimitiveView(element: el, config: config)
            case .icon: // tag:icon
                IconPrimitiveView(element: el, config: config)
            case .loading: // tag:loading
                LoadingPrimitiveView(element: el, config: config)
            case .popover: // tag:popover
                PopoverPrimitiveView(store: store, element: el, config: config)
            case .popoverTrigger: // tag:popover-trigger
                AutoSpacedHStack(store: store, childIds: el.children, alignment: .center, justify: nil, config: config)
                    .accessibilityLabel(el.props["ariaLabel"]?.stringValue ?? "")
            case .popoverContent: // tag:popover-content
                AutoSpacedVStack(store: store, childIds: el.children, alignment: .leading, config: config)

            // Extended (6)
            case .chart: // tag:chart
                ChartPrimitiveView(element: el, config: config)
            case .map: // tag:map
                MapPrimitiveView(element: el, config: config)
            case .svg: // tag:svg
                SvgPrimitiveView(store: store, element: el, config: config)
            case .math: // tag:math
                MathPrimitiveView(element: el, config: config)
            case .progress: // tag:progress
                ProgressPrimitiveView(element: el, config: config)
            case .timeline: // tag:timeline
                TimelinePrimitiveView(element: el, config: config)
            }
        } else {
            // Node-level isolation: unknown tags degrade safely to empty without crashing siblings.
            EmptyView()
        }
    }
}
