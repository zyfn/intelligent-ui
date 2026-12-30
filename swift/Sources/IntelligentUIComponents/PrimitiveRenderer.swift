import IntelligentUICore
import SwiftUI

/// Top-level SwiftUI renderer consuming ONLY `IntelligentUICore` (`VirtualNodeStore` + callbacks).
/// Completely decoupled from `JavaScriptCore` / `IntelligentUISandbox`.
public struct IntelligentUISurfaceView: View {
    public let store: VirtualNodeStore
    public let fallbackMarkdown: String
    public let config: IntelligentUIRenderConfig
    /// Optional explicit subset of node IDs to render (e.g. one `MessageSegment.nodeIds` from `store.messageSegments`).
    public let nodeIds: [Int]?

    @Environment(\.colorScheme) private var colorScheme
    @ScaledMetric(relativeTo: .body) private var typeScale: CGFloat = 1.0
    @State private var surfaceImageScope = UUID()

    public init(
        store: VirtualNodeStore,
        fallbackMarkdown: String,
        config: IntelligentUIRenderConfig = IntelligentUIRenderConfig(),
        nodeIds: [Int]? = nil
    ) {
        self.store = store
        self.fallbackMarkdown = fallbackMarkdown
        self.config = config
        self.nodeIds = nodeIds
    }

    public var body: some View {
        let activeConfig = config.resolved(
            for: colorScheme,
            fontScale: Double(typeScale),
            valueLoaderScope: surfaceImageScope
        )
        Group {
            if store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) {
                FallbackMarkdownView(markdown: fallbackMarkdown, config: activeConfig)
            } else if let explicitNodeIds = nodeIds {
                AutoSpacedVStack(
                    store: store,
                    childIds: explicitNodeIds,
                    alignment: .leading,
                    config: activeConfig
                )
                .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                let segments = store.messageSegments
                // Keep the same SwiftUI identity when another segment appears.
                VStack(alignment: .leading, spacing: CGFloat(activeConfig.tokens.spacing.sectionGap)) {
                    ForEach(segments) { segment in
                        AutoSpacedVStack(
                            store: store,
                            childIds: visibleRoots(segment.nodeIds),
                            alignment: .leading,
                            config: activeConfig
                        )
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .overlay(alignment: .top) {
            if store.hasValidTree, store.surfaceState.lastError?.code == "CONTROL_REFRESHED" {
                RefreshNotice(message: activeConfig.strings.controlRefreshed, nonce: store.refreshNonce)
            }
        }
        .tint(activeConfig.tokens.semanticForegroundColor(for: "link"))
        .environment(\.openURL, OpenURLAction { url in
            if url.scheme == "iui-citation" {
                let ref = (url.host ?? url.lastPathComponent).trimmingCharacters(in: .whitespacesAndNewlines)
                guard !ref.isEmpty, ref.allSatisfy({ $0.isASCII && ($0.isNumber || $0 == ",") }) else {
                    return .discarded
                }
                let action = ActionEnvelope(type: "open_citation", payload: ["ref": .string(ref), "index": .string(ref)])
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

    private func visibleRoots(_ ids: [Int]) -> [Int] {
        if ids.count == 1, let id = ids.first, let root = store.element(for: id),
           root.type == "card", root.props["variant"]?.stringValue == "clear" {
            return root.children
        }
        return ids
    }
}

private struct RefreshNotice: View {
    let message: String
    let nonce: UInt64
    @State private var visible = true

    var body: some View {
        ZStack {
            if visible {
                Label(message, systemImage: "arrow.clockwise")
                    .font(.callout.weight(.medium))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 9)
                    .background(.regularMaterial, in: Capsule())
                    .allowsHitTesting(false)
            }
        }
        .task(id: nonce) {
            visible = true
            AccessibilityNotification.Announcement(message).post()
            do { try await Task.sleep(for: .seconds(3)) } catch { return }
            visible = false
        }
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
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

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
                    .animation(reduceMotion ? nil : .easeOut(duration: 0.18),
                               value: el.children.first.flatMap { store.element(for: $0)?.type } == "loading")
            case .grid: // tag:grid
                GridPrimitiveView(store: store, element: el, config: config)
            case .carousel: // tag:carousel
                CarouselPrimitiveView(store: store, element: el, config: config)
            case .table: // tag:table
                TablePrimitiveView(element: el, config: config).equatable()
            case .divider: // tag:divider
                DividerPrimitiveView(element: el, config: config)
            case .messageBreak: // tag:message-break
                EmptyView()

            // Core: Typography (4)
            case .title: // tag:title
                TitlePrimitiveView(store: store, element: el, config: config).equatable()
            case .text: // tag:text
                TextPrimitiveView(store: store, element: el, config: config).equatable()
            case .badge: // tag:badge
                BadgePrimitiveView(store: store, element: el, config: config).equatable()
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
            case .segmentedControl: // tag:segmented-control
                SegmentedControlPrimitiveView(element: el, config: config)
            case .select: // tag:select
                SelectPrimitiveView(element: el, config: config)
            case .slider: // tag:slider
                SliderPrimitiveView(element: el, config: config)
            case .datePicker: // tag:date-picker
                DatePickerPrimitiveView(element: el, config: config)

            // Core: Media (3)
            case .image: // tag:image
                ImagePrimitiveView(element: el, config: config)
            case .icon: // tag:icon
                IconPrimitiveView(element: el, config: config)
            case .loading: // tag:loading
                LoadingPrimitiveView(element: el, config: config)

            // Extended (4)
            case .chart: // tag:chart
                ChartPrimitiveView(element: el, config: config).equatable()
            case .map: // tag:map
                MapPrimitiveView(element: el, config: config)
            case .svg: // tag:svg
                SvgPrimitiveView(store: store, element: el, config: config).equatable()
            case .math: // tag:math
                MathPrimitiveView(element: el, config: config).equatable()
            }
        } else {
            // Node-level isolation: unknown tags degrade safely to empty without crashing siblings.
            EmptyView()
        }
    }
}
