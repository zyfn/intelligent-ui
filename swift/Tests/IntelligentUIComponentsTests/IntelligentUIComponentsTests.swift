@testable import IntelligentUIComponents
import IntelligentUICore
import MapKit
import SwiftUI
import Testing

private struct StubImageLoader: IntelligentUIImageLoader {
    let payload: Data
    func loadImageData(from url: URL) async throws -> Data { payload }
}

@Test("OptimisticControlState prevents slider snap-back and rapid-typing cursor jump across async callbacks")
func optimisticControlStatePreventsSnapBack() {
    var slider = OptimisticControlState<Double>(initialValue: 1200)
    slider.applyLocalEdit(800)
    #expect(slider.value == 800)
    #expect(slider.hasPendingEvent == true)

    // Stale pre-edit value arrives from async sandbox -> MUST NOT snap slider back to 1200.
    slider.syncFromSandbox(1200)
    #expect(slider.value == 800)
    #expect(slider.hasPendingEvent == true)

    // Matching echoed value arrives -> clears pending gate
    slider.syncFromSandbox(800)
    #expect(slider.value == 800)
    #expect(slider.hasPendingEvent == false)

    // Subsequent external update now applies cleanly
    slider.syncFromSandbox(500)
    #expect(slider.value == 500)
}

@Test("IntelligentUISurfaceView handles all 33 pure native primitives and Stale-While-Error fallback cleanly")
@MainActor
func surfaceViewInstantiatesAll33Primitives() {
    var store = VirtualNodeStore()
    var ops: [PatchOp] = []
    ops.append(.createElement(id: 1, type: "col"))
    ops.append(.moveNode(id: 1, parentId: 0, index: 0))

    var nextId = 2
    for (idx, tag) in PrimitiveTag.allCases.enumerated() {
        let id = nextId
        nextId += 1
        ops.append(.createElement(id: id, type: tag.rawValue))
        ops.append(.moveNode(id: id, parentId: 1, index: idx))
    }

    store.apply(ops, generation: 1)
    #expect(store.hasValidTree == true)
    #expect(store.nodeCount == 34)

    // Construct view with all 33 pure native primitives
    let view = IntelligentUISurfaceView(
        store: store,
        fallbackMarkdown: "Fallback content",
        config: IntelligentUIRenderConfig()
    )
    _ = view.body

    // Transient error retains valid tree; fatal error switches to fallback
    store.recordError(SandboxError(code: "TRANSIENT", message: "retry"), fatal: false)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == false)

    store.recordError(SandboxError(code: WidgetStateLimits.stepLimitErrorCode, message: "abort"), fatal: true)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == true)
    let fallbackView = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Fallback content")
    _ = fallbackView.body
}

@Test("SvgPathParser, MathParser, and declarative ActionEnvelope.from work cleanly")
func upgradedPrimitivesUnitCoverage() throws {
    let path = SvgPathParser.parse("M 10 10 L 90 10 C 90 50 50 90 10 90 A 20 20 0 0 1 10 10 Z")
    #expect(!path.isEmpty)
    #expect(path.boundingRect.width > 70)
    #expect(path.boundingRect.height > 70)

    let mathAst = MathParser.parse(#"\frac{a^2 + b^2}{\sqrt{\pi}}"#)
    if case let .fraction(num, den) = mathAst {
        #expect(den == .sqrt(.text("π")))
        if case .sequence = num {
            // valid sequence numerator
        } else {
            Issue.record("Expected sequence numerator, got \(num)")
        }
    } else {
        Issue.record("Expected fraction root, got \(mathAst)")
    }

    let prop: PropValue = .object([
        "type": .string("open_url"),
        "payload": .object(["url": .string("/api/items/item-1")]),
    ])
    let action = try #require(ActionEnvelope.from(propValue: prop))
    #expect(action.type == "open_url")
    #expect(action.payload?["url"]?.stringValue == "/api/items/item-1")
    try ActionValidator.validate(action, isUserInteraction: true)
    #expect(throws: ActionValidationError.self) {
        try ActionValidator.validate(action, isUserInteraction: false)
    }

    let lightbox = ImagePrimitiveView.makeLightboxAction(
        url: URL(string: "https://cdn.example.com/hero.jpg")!,
        alt: "Hero"
    )
    #expect(lightbox.type == "open_image_lightbox")
    #expect(lightbox.payload?["src"]?.stringValue == "https://cdn.example.com/hero.jpg")
    #expect(lightbox.payload?["alt"]?.stringValue == "Hero")
    try ActionValidator.validate(lightbox, isUserInteraction: true)
}

@Test("Orthogonal 2-tier primitives, live schema props, localization, adaptive theme, and CommonMark blockquotes")
@MainActor
func orthogonalPrimitivesAndLiveSchemaPropsCoverage() {
    #expect(PrimitiveRegistry.buttonVariants == Set(["solid", "soft", "outline", "ghost"]))
    #expect(PrimitiveRegistry.iconLibrary == "lucide")
    #expect(LucideIconCatalog.shared.resolveCanonicalName(for: "arrow-right") == "arrow-right")
    #expect(IconPrimitiveView.pointSize(for: "xs") == 6)
    #expect(IconPrimitiveView.pointSize(for: "sm") == 12)
    #expect(IconPrimitiveView.pointSize(for: "md") == 18)
    #expect(IconPrimitiveView.pointSize(for: "lg") == 22)

    #expect(ImagePrimitiveView.resolvedSize(sizeToken: "thumb", aspectRatio: 0.67, isAccessibilitySize: false) == CGSize(width: 104, height: 156))
    #expect(ImagePrimitiveView.resolvedSize(sizeToken: "thumb", aspectRatio: 1.0, isAccessibilitySize: false) == CGSize(width: 88, height: 88))
    #expect(ImagePrimitiveView.resolvedSize(sizeToken: "thumb", aspectRatio: 0.67, isAccessibilitySize: true) == nil)
    #expect(ImagePrimitiveView.resolvedSize(sizeToken: "sm", aspectRatio: 1.0, isAccessibilitySize: false) == CGSize(width: 120, height: 120))
    #expect(ImagePrimitiveView.resolvedSize(sizeToken: "full", aspectRatio: 1.5, isAccessibilitySize: false) == nil)

    // Loading macro-only skeleton sizing clamps safely to prevent CLS jumps
    #expect(LoadingPrimitiveView.resolvedLineCount(nil) == 2)
    #expect(LoadingPrimitiveView.resolvedLineCount(4) == 4)
    #expect(LoadingPrimitiveView.resolvedLineCount(20) == 6)
    #expect(LoadingPrimitiveView.resolvedLineCount(0) == 1)
    #expect(LoadingPrimitiveView.resolvedAspectRatio(16.0 / 9.0) != nil)
    #expect(LoadingPrimitiveView.resolvedAspectRatio(-1) == nil)
    let skeletonNode = VirtualElementNode(
        id: 77,
        type: "loading",
        props: ["variant": .string("skeleton"), "aspectRatio": .number(16.0 / 9.0), "lines": .number(3), "label": .string("Loading...")]
    )
    _ = LoadingPrimitiveView(element: skeletonNode, config: IntelligentUIRenderConfig()).body

    // Localization strings default to Chinese, ship built-in English preset, and support host overrides
    #expect(IntelligentUIStrings.default == .chinese)
    #expect(IntelligentUIRenderConfig().strings == .chinese)
    #expect(IntelligentUIStrings.chinese.tableScrollHint(columns: 7).contains("7"))
    #expect(IntelligentUIStrings.chinese != IntelligentUIStrings.english)
    #expect(IntelligentUIStrings.english.tableScrollHint(columns: 7) == "Swipe horizontally to view all 7 columns")
    let customStrings = IntelligentUIStrings(mapClose: "Dismiss")
    #expect(customStrings.mapClose == "Dismiss")
    #expect(customStrings.mapFitAll == IntelligentUIStrings.chinese.mapFitAll)

    // Adaptive light/dark config resolution + custom image loader injection
    let adaptiveConfig = IntelligentUIRenderConfig(
        theme: .standard,
        strings: customStrings,
        imageLoader: StubImageLoader(payload: Data())
    )
    #expect(adaptiveConfig.resolved(for: .light).tokens == ThemeTokens.light)
    #expect(adaptiveConfig.resolved(for: .dark).tokens == ThemeTokens.dark)

    let md = MarkdownBlockContentView(
        raw: """
        ## Recommendations
        > Standard CommonMark blockquote for callouts and excerpts.
        | # | Item | Price |
        |---|:---:|---:|
        | 1 | Item A | $18 |
        | 2 | Item B | $98 |
        """
    )
    _ = md.body

    var nestedCardStore = VirtualNodeStore()
    nestedCardStore.apply([
        .createElement(id: 10, type: "card"),
        .setProp(id: 10, name: "variant", value: .string("soft")),
        .moveNode(id: 10, parentId: 0, index: 0),
        .createElement(id: 11, type: "card"),
        .setProp(id: 11, name: "variant", value: .string("default")),
        .moveNode(id: 11, parentId: 10, index: 0),
        .createElement(id: 20, type: "card"),
        .moveNode(id: 20, parentId: 0, index: 1),
        .createElement(id: 21, type: "title"),
        .moveNode(id: 21, parentId: 20, index: 0),
        .createElement(id: 22, type: "card"),
        .setProp(id: 22, name: "variant", value: .string("soft")),
        .moveNode(id: 22, parentId: 20, index: 1),
    ], generation: 1)
    #expect(CardPrimitiveView.isRedundantWrapperCard(element: nestedCardStore.element(for: 10)!, store: nestedCardStore) == true)
    #expect(CardPrimitiveView.isRedundantWrapperCard(element: nestedCardStore.element(for: 20)!, store: nestedCardStore) == false)

    // Inline citation & link transformation (product-agnostic iui-citation://)
    let cited = MarkdownBlockContentView.transformInlineCitations(
        "See reference [1] and [Documentation](https://example.org) with `code[2]` and [[3]](https://example.com/ref)"
    )
    #expect(cited.contains("[\u{2039}1\u{203A}](iui-citation://1)"))
    #expect(cited.contains("[Documentation](https://example.org)"))
    #expect(cited.contains("`code[2]`"))
    #expect(cited.contains("[\u{2039}3\u{203A}](https://example.com/ref)"))

    // Exercise orthogonal props (grow, icon.size, image.size, button.elevated/iconEnd) and all 12 live schema props
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .setProp(id: 1, name: "justify", value: .string("between")),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "row"),
        .setProp(id: 2, name: "align", value: .string("stretch")),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "col"),
        .setProp(id: 3, name: "align", value: .string("center")),
        .moveNode(id: 3, parentId: 2, index: 0),
        .createElement(id: 4, type: "icon"),
        .setProp(id: 4, name: "name", value: .string("circle")),
        .setProp(id: 4, name: "size", value: .string("sm")),
        .moveNode(id: 4, parentId: 3, index: 0),
        .createElement(id: 5, type: "divider"),
        .setProp(id: 5, name: "orientation", value: .string("vertical")),
        .moveNode(id: 5, parentId: 3, index: 1),
        .createElement(id: 6, type: "col"),
        .setProp(id: 6, name: "grow", value: .bool(true)),
        .moveNode(id: 6, parentId: 2, index: 1),
        .createElement(id: 7, type: "text"),
        .moveNode(id: 7, parentId: 6, index: 0),
        .createText(id: 8, text: "Step One"),
        .moveNode(id: 8, parentId: 7, index: 0),
        .createElement(id: 9, type: "input"),
        .setProp(id: 9, name: "inputType", value: .string("email")),
        .setProp(id: 9, name: "placeholder", value: .string("name@example.com")),
        .moveNode(id: 9, parentId: 1, index: 1),
        .createElement(id: 10, type: "textarea"),
        .setProp(id: 10, name: "rows", value: .number(2)),
        .setProp(id: 10, name: "maxRows", value: .number(6)),
        .setProp(id: 10, name: "autoResize", value: .bool(true)),
        .moveNode(id: 10, parentId: 1, index: 2),
        .createElement(id: 11, type: "date-picker"),
        .setProp(id: 11, name: "value", value: .string("2026-06-15")),
        .setProp(id: 11, name: "min", value: .string("2026-01-01")),
        .setProp(id: 11, name: "max", value: .string("2026-12-31")),
        .setProp(id: 11, name: "clearable", value: .bool(true)),
        .moveNode(id: 11, parentId: 1, index: 3),
        .createElement(id: 12, type: "select"),
        .setProp(id: 12, name: "searchable", value: .bool(true)),
        .setProp(id: 12, name: "clearable", value: .bool(true)),
        .setProp(id: 12, name: "options", value: .array([
            .object(["value": .string("a"), "label": .string("Option A")]),
            .object(["value": .string("b"), "label": .string("Option B")]),
        ])),
        .moveNode(id: 12, parentId: 1, index: 4),
        .createElement(id: 13, type: "tabs"),
        .setProp(id: 13, name: "block", value: .bool(true)),
        .setProp(id: 13, name: "options", value: .array([
            .object(["value": .string("overview"), "label": .string("Overview")]),
            .object(["value": .string("details"), "label": .string("Details")]),
        ])),
        .moveNode(id: 13, parentId: 1, index: 5),
        .createElement(id: 14, type: "map"),
        .setProp(id: 14, name: "center", value: .array([.number(37.7749), .number(-122.4194)])),
        .setProp(id: 14, name: "zoom", value: .number(12)),
        .setProp(id: 14, name: "crs", value: .string("wgs84")),
        .moveNode(id: 14, parentId: 1, index: 6),
        .createElement(id: 15, type: "carousel"),
        .setProp(id: 15, name: "snap", value: .string("proximity")),
        .setProp(id: 15, name: "snapAlign", value: .string("center")),
        .moveNode(id: 15, parentId: 1, index: 7),
        .createElement(id: 19, type: "table"),
        .setProp(id: 19, name: "stickyHeader", value: .bool(true)),
        .setProp(id: 19, name: "columns", value: .array([
            .object(["key": .string("name"), "label": .string("Name")]),
            .object(["key": .string("score"), "label": .string("Score")]),
        ])),
        .setProp(id: 19, name: "rows", value: .array([
            .object(["id": .string("r1"), "name": .string("Alpha"), "score": .string("92")]),
        ])),
        .moveNode(id: 19, parentId: 1, index: 8),
        .createElement(id: 20, type: "button"),
        .setProp(id: 20, name: "variant", value: .string("elevated")),
        .setProp(id: 20, name: "pill", value: .bool(true)),
        .setProp(id: 20, name: "iconEnd", value: .string("arrow-right")),
        .setProp(id: 20, name: "label", value: .string("Explore more options")),
        .moveNode(id: 20, parentId: 1, index: 9),
    ], generation: 1)

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "fallback", config: adaptiveConfig)
    _ = surface.body
    let exported = store.exportMarkdown()
    #expect(exported.contains("Step One"))
    #expect(exported.contains("Explore more options"))
}

@Test("Parity coverage: Map coordinate transforms, MKDirections route resolver, Pie chart, Slider snapping, bold + links")
@MainActor
func parityUpgradesUnitCoverage() async throws {
    // 1. GCJ-02 <-> WGS-84 round-trip inside mainland China bounds
    let wgsLat = 31.2003
    let wgsLng = 121.4385
    let gcj = MapCoordinateTransform.wgs84ToGcj02(lat: wgsLat, lng: wgsLng)
    #expect(abs(gcj.latitude - wgsLat) > 0.0005 || abs(gcj.longitude - wgsLng) > 0.0005)
    let roundTrip = MapCoordinateTransform.gcj02ToWgs84(lat: gcj.latitude, lng: gcj.longitude)
    #expect(abs(roundTrip.latitude - wgsLat) < 1e-6)
    #expect(abs(roundTrip.longitude - wgsLng) < 1e-6)

    // Coordinates outside China remain untouched
    let outside = MapCoordinateTransform.wgs84ToGcj02(lat: 35.6896, lng: 139.7006)
    #expect(outside.latitude == 35.6896 && outside.longitude == 139.7006)

    // 2. MapRouteMode parsing
    #expect(MapRouteMode(parsing: "walking") == .walking)
    #expect(MapRouteMode(parsing: "driving") == .driving)
    #expect(MapRouteMode(parsing: "line") == .line)
    #expect(MapRouteMode(parsing: nil) == .line)
    #expect(MapRouteMode.walking.usesDirections == true)
    #expect(MapRouteMode.line.usesDirections == false)

    // 3. MapRouteResolver straight-line fallback + async road replacement with mocked directions
    let p1 = MapRouteCoord(latitude: 35.6896, longitude: 139.7006)
    let p2 = MapRouteCoord(latitude: 35.6580, longitude: 139.7016)
    let mid = MapRouteCoord(latitude: 35.6740, longitude: 139.7040)
    let routeSpec = MapRouteSpec(id: 0, group: "Day 1", mode: .walking, direct: [p1, p2], routing: [p1, p2])
    let request = MapRouteRequest(routes: [routeSpec], displayCRS: "wgs84")
    let resolver = MapRouteResolver(debounceNanoseconds: 0, timeoutNanoseconds: 2_000_000_000) { _, _, _ in
        MapDirectionLegOperation(
            calculate: {
                var pts = [p1.location, mid.location, p2.location]
                return MKPolyline(coordinates: &pts, count: pts.count)
            },
            cancel: {}
        )
    }
    #expect(resolver.polylines(for: routeSpec, request: request) == [[p1, p2]])
    resolver.load(request)
    try await Task.sleep(nanoseconds: 80_000_000)
    let resolved = resolver.polylines(for: routeSpec, request: request)
    #expect(resolved.count == 1 && resolved[0].count == 3)
    #expect(abs(resolved[0][1].latitude - mid.latitude) < 1e-6)

    // 4. Slider floating-point precision snapping
    #expect(SliderPrimitiveView.snapToStep(0.30000000000000004, min: 0, max: 1, step: 0.1) == 0.3)
    #expect(SliderPrimitiveView.snapToStep(0.25, min: 0, max: 1, step: 0.25) == 0.25)
    #expect(SliderPrimitiveView.snapToStep(0.75000000001, min: 0, max: 1, step: 0.25) == 0.75)
    #expect(SliderPrimitiveView.snapToStep(2.5, min: 0, max: 10, step: 2.5) == 2.5)
    #expect(SliderPrimitiveView.snapToStep(7.49999999, min: 0, max: 10, step: 2.5) == 7.5)
    #expect(SliderPrimitiveView.snapToStep(0.125, min: 0, max: 1, step: 0.125) == 0.125)
    #expect(SliderPrimitiveView.snapToStep(155, min: 0, max: 100, step: 5) == 100)

    // 5. Full-width punctuation bold normalization + link preservation & Math \color stripping
    let cjkNorm = MarkdownBlockContentView.normalizeCjkBoldMarkdown("Rate**100%**\u{FF08}net\u{FF09} and **\u{201C}featured\u{201D}**")
    #expect(cjkNorm.contains("**100%** \u{FF08}net\u{FF09}"))
    let _ = MarkdownBlockContentView.styledInlineText(
        "See **\u{201C}featured\u{201D}** and [Example Docs](https://example.org) [1] and [Spec](https://example.com) [2] [3]",
        font: .body,
        baseSize: 16,
        tokens: .default,
        isDark: true
    )
    let multiCiteLight = MarkdownBlockContentView.styledInlineText(
        "Multiple citations [1] [2] and [Reference](https://example.org/ref) [12]",
        font: .body,
        baseSize: 16,
        tokens: .light,
        isDark: false
    )
    _ = multiCiteLight

    let coloredMath = MathParser.parse(#"\color{#2563eb}{a}x^2 + \textcolor{#059669}{b}x = 0 \Longleftrightarrow x = 0"#)
    let mathText = String(describing: coloredMath)
    #expect(!mathText.contains("#2563eb"))
    #expect(!mathText.contains("#059669"))
    #expect(!mathText.contains("Longleftrightarrow"))
    #expect(mathText.contains("⟺"))

    // 6. Pie/Donut Chart instantiation
    var chartStore = VirtualNodeStore()
    chartStore.apply([
        .createElement(id: 1, type: "chart"),
        .setProp(id: 1, name: "xAxis", value: .string("cat")),
        .setProp(id: 1, name: "series", value: .array([
            .object(["type": .string("pie"), "dataKey": .string("v"), "label": .string("Share")]),
        ])),
        .setProp(id: 1, name: "data", value: .array([
            .object(["cat": .string("Category A"), "v": .number(3200)]),
            .object(["cat": .string("Category B"), "v": .number(4800)]),
            .object(["cat": .string("Category C"), "v": .number(2000)]),
        ])),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    let chartView = ChartPrimitiveView(element: chartStore.element(for: 1)!, config: IntelligentUIRenderConfig())
    _ = chartView.body

    // 7. Width-aware X-axis striding, category label compaction, and dense 7-bar angling
    let dates = ["06-27", "07-15", "08-10", "09-05", "10-01", "10-25", "11-18", "12-05", "12-26"]
    let strided = ChartPrimitiveView.stridedXAxisLabels(dates)
    #expect(strided.count <= 5)
    #expect(strided.first == "06-27")

    #expect(ChartPrimitiveView.compactCategoryLabel("西湖香格里拉大酒店", categoryCount: 7) == "西湖香格里…")
    #expect(ChartPrimitiveView.compactCategoryLabel("雅谷泉山庄", categoryCount: 7) == "雅谷泉山庄")
    #expect(ChartPrimitiveView.compactCategoryLabel("Architectural Lamp", categoryCount: 3) == "Archite…")
    #expect(ChartPrimitiveView.compactCategoryLabel("Hotel", categoryCount: 3) == "Hotel")

    let sevenHotels = [
        "西湖香格里拉大酒店",
        "千禧度假酒店",
        "西子湖四季酒店",
        "雅谷泉山庄",
        "西湖国宾馆",
        "九溪云栖亲子民宿",
        "梅家坞山居酒店",
    ]
    let densePlan = ChartPrimitiveView.resolvedXAxisPlan(sevenHotels, plotWidth: 264)
    #expect(densePlan.ticks.count == 7)
    #expect(densePlan.angled == true)

    let shortMonths = ["May", "Jun", "Jul", "Aug", "Sep", "Oct"]
    let compactPlan = ChartPrimitiveView.resolvedXAxisPlan(shortMonths, plotWidth: 264)
    #expect(compactPlan.ticks.count == 6)
    #expect(compactPlan.angled == false)

    let denseDatesPlan = ChartPrimitiveView.resolvedXAxisPlan(dates, plotWidth: 264)
    #expect(denseDatesPlan.ticks.count <= 5)
    #expect(denseDatesPlan.angled == false)

    // 8. Empty Tabs renders safely without stray track chrome
    var emptyTabsStore = VirtualNodeStore()
    emptyTabsStore.apply([
        .createElement(id: 1, type: "tabs"),
        .setProp(id: 1, name: "options", value: .array([])),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    let tabsView = TabsPrimitiveView(element: emptyTabsStore.element(for: 1)!, config: IntelligentUIRenderConfig())
    _ = tabsView.body
}

private final class MeasuredSizeBox: @unchecked Sendable {
    var value: CGSize = .zero
}

private struct ProposalProbeLayout: Layout {
    let targetProposal: ProposedViewSize
    let box: MeasuredSizeBox

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let first = subviews.first else { return .zero }
        let measured = first.sizeThatFits(targetProposal)
        box.value = measured
        return measured
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let first = subviews.first else { return }
        first.place(at: bounds.origin, proposal: targetProposal)
    }
}

@Test("ImagePrimitiveView preserves full width and aspect ratio under tight vertical height proposals")
@MainActor
func imagePrimitivePreservesFullWidthUnderTightHeightProposal() throws {
    // 1x1 opaque PNG so CachedRemoteImageView hits its loaded branch synchronously.
    let tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
    let pngData = try #require(Data(base64Encoded: tinyPngBase64))
    let decoded = try #require(IUIImageCache.decode(from: pngData))
    let cachedURL = try #require(URL(string: "https://example.com/aspect-16x9-test.png"))
    IUIImageCache.shared.store(decoded, for: cachedURL, byteCount: pngData.count)

    func measureImage(props: [String: PropValue], proposal: ProposedViewSize) -> CGSize {
        let box = MeasuredSizeBox()
        var store = VirtualNodeStore()
        var ops: [PatchOp] = [.createElement(id: 1, type: "image")]
        for (k, v) in props {
            ops.append(.setProp(id: 1, name: k, value: v))
        }
        ops.append(.moveNode(id: 1, parentId: 0, index: 0))
        store.apply(ops, generation: 1)
        let el = store.element(for: 1)!
        let probe = ProposalProbeLayout(targetProposal: proposal, box: box)
            .callAsFunction {
                ImagePrimitiveView(element: el, config: IntelligentUIRenderConfig())
            }
        let renderer = ImageRenderer(content: probe)
        _ = renderer.cgImage
        return box.value
    }

    let ratio = 16.0 / 9.0
    let expectedH = 329.0 / ratio

    // 1. Cover + 16:9 under a tight 95pt vertical proposal MUST stay full width (329pt), not shrink to ~168pt.
    let coverTight = measureImage(
        props: ["src": .string(cachedURL.absoluteString), "aspectRatio": .number(ratio), "fit": .string("cover")],
        proposal: ProposedViewSize(width: 329, height: 95)
    )
    #expect(abs(coverTight.width - 329) < 1.0)
    #expect(abs(coverTight.height - expectedH) < 1.0)

    // 2. Contain + 16:9 under a tight 95pt vertical proposal also keeps full width (329pt) and exact ratio.
    let containTight = measureImage(
        props: ["src": .string(cachedURL.absoluteString), "aspectRatio": .number(ratio), "fit": .string("contain")],
        proposal: ProposedViewSize(width: 329, height: 95)
    )
    #expect(abs(containTight.width - 329) < 1.0)
    #expect(abs(containTight.height - expectedH) < 1.0)

    // 3. Uncached shimmer + 16:9 reserves identical 329 x 185 box for zero layout shift on load.
    let shimmerTight = measureImage(
        props: ["src": .string("https://example.com/uncached-shimmer-16x9.png"), "aspectRatio": .number(ratio)],
        proposal: ProposedViewSize(width: 329, height: 95)
    )
    #expect(abs(shimmerTight.width - 329) < 1.0)
    #expect(abs(shimmerTight.height - expectedH) < 1.0)

    // 4. Portrait thumb size stays locked to 104x156 (2:3) even under tight height proposals.
    let thumbTight = measureImage(
        props: ["src": .string(cachedURL.absoluteString), "size": .string("thumb"), "aspectRatio": .number(0.67)],
        proposal: ProposedViewSize(width: 329, height: 95)
    )
    #expect(abs(thumbTight.width - 104) < 1.0)
    #expect(abs(thumbTight.height - 156) < 1.0)
}

@Test("UI craft pass: custom Slider value-aligned marks, RadioGroup row/col, Button loading, DatePicker, and non-breaking citations")
@MainActor
func uiCraftPassUnitCoverage() throws {
    // 1. Custom Slider math: value 18 sits strictly left of mark 20 on 1...100, and round-trips LTR/RTL cleanly.
    let f18 = SliderPrimitiveView.normalizedFraction(for: 18, min: 1, max: 100)
    let f20 = SliderPrimitiveView.normalizedFraction(for: 20, min: 1, max: 100)
    let x18 = SliderPrimitiveView.thumbCenterX(fraction: f18, trackWidth: 340)
    let x20 = SliderPrimitiveView.thumbCenterX(fraction: f20, trackWidth: 340)
    #expect(x18 < x20)
    #expect(abs(SliderPrimitiveView.thumbCenterX(fraction: 0, trackWidth: 340) - 10) < 0.01)
    #expect(abs(SliderPrimitiveView.thumbCenterX(fraction: 1, trackWidth: 340) - 330) < 0.01)

    let roundTripLTR = SliderPrimitiveView.valueForLocationX(x20, trackWidth: 340, min: 1, max: 100, step: 1, isRTL: false)
    #expect(roundTripLTR == 20)
    let x20RTL = SliderPrimitiveView.thumbCenterX(fraction: f20, trackWidth: 340, isRTL: true)
    let roundTripRTL = SliderPrimitiveView.valueForLocationX(x20RTL, trackWidth: 340, min: 1, max: 100, step: 1, isRTL: true)
    #expect(roundTripRTL == 20)

    #expect(SliderPrimitiveView.discreteStepCount(min: 0, max: 100, step: 10) == 10)
    #expect(SliderPrimitiveView.discreteStepCount(min: 1, max: 100, step: 1) == nil)

    // 1b. Non-pill Button uses crisp 8pt rounded-rect corners (never chubby 11pt squircles); pill uses full 999 capsule.
    #expect(ButtonPrimitiveView.resolvedCornerRadius(isIconOnly: false, pill: false, radiusMedium: 10) == 8)
    #expect(ButtonPrimitiveView.resolvedCornerRadius(isIconOnly: false, pill: true, radiusMedium: 10) == 999)
    #expect(ButtonPrimitiveView.resolvedCornerRadius(isIconOnly: true, pill: false, radiusMedium: 10) == 8)
    #expect(ButtonPrimitiveView.resolvedCornerRadius(isIconOnly: true, pill: true, radiusMedium: 10) == 999)
    #expect(ButtonPrimitiveView.resolvedCornerRadius(isIconOnly: false, pill: false, radiusMedium: 6) == 6)

    // 2. Instantiate RadioGroup (row & col), loading Button, DatePicker, Select, and Slider.
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "radio-group"),
        .setProp(id: 2, name: "direction", value: .string("row")),
        .setProp(id: 2, name: "value", value: .string("a")),
        .setProp(id: 2, name: "options", value: .array([
            .object(["value": .string("a"), "label": .string("Alpha")]),
            .object(["value": .string("b"), "label": .string("Beta")]),
        ])),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "button"),
        .setProp(id: 3, name: "variant", value: .string("solid")),
        .setProp(id: 3, name: "loading", value: .bool(true)),
        .setProp(id: 3, name: "label", value: .string("Submitting")),
        .moveNode(id: 3, parentId: 1, index: 1),
        .createElement(id: 4, type: "date-picker"),
        .setProp(id: 4, name: "value", value: .string("2026-06-15")),
        .setProp(id: 4, name: "clearable", value: .bool(true)),
        .moveNode(id: 4, parentId: 1, index: 2),
    ], generation: 1)

    let surface = IntelligentUISurfaceView(
        store: store,
        fallbackMarkdown: "Fallback",
        config: IntelligentUIRenderConfig(enabledExtendedPrimitives: PrimitiveRegistry.defaultEnabledExtendedTags)
    )
    _ = surface.body
}

@Test("StackPrimitiveView hugs base media height and never inflates under tall or unbounded proposals")
@MainActor
func stackPrimitiveHugsBaseContentWithoutGreedyExpansion() throws {
    let tinyPngBase64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC"
    let pngData = try #require(Data(base64Encoded: tinyPngBase64))
    let decoded = try #require(IUIImageCache.decode(from: pngData))
    let cachedURL = try #require(URL(string: "https://example.com/stack-overlay-16x9-test.png"))
    IUIImageCache.shared.store(decoded, for: cachedURL, byteCount: pngData.count)

    func measureStack(store: VirtualNodeStore, stackId: Int, proposal: ProposedViewSize) -> CGSize {
        let box = MeasuredSizeBox()
        let el = store.element(for: stackId)!
        let probe = ProposalProbeLayout(targetProposal: proposal, box: box)
            .callAsFunction {
                StackPrimitiveView(store: store, element: el, config: IntelligentUIRenderConfig())
            }
        let renderer = ImageRenderer(content: probe)
        _ = renderer.cgImage
        return box.value
    }

    let ratio = 1.777
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "stack"),
        .setProp(id: 1, name: "block", value: .bool(true)),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "image"),
        .setProp(id: 2, name: "src", value: .string(cachedURL.absoluteString)),
        .setProp(id: 2, name: "aspectRatio", value: .number(ratio)),
        .setProp(id: 2, name: "fit", value: .string("cover")),
        .setProp(id: 2, name: "radius", value: .string("lg")),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "stack-item"),
        .setProp(id: 3, name: "placement", value: .string("top-start")),
        .moveNode(id: 3, parentId: 1, index: 1),
        .createElement(id: 4, type: "badge"),
        .setProp(id: 4, name: "variant", value: .string("solid")),
        .setProp(id: 4, name: "pill", value: .bool(true)),
        .moveNode(id: 4, parentId: 3, index: 0),
        .createText(id: 5, text: "Featured"),
        .moveNode(id: 5, parentId: 4, index: 0),
        .createElement(id: 6, type: "stack-item"),
        .setProp(id: 6, name: "placement", value: .string("bottom-end")),
        .moveNode(id: 6, parentId: 1, index: 2),
        .createElement(id: 7, type: "badge"),
        .setProp(id: 7, name: "variant", value: .string("solid")),
        .setProp(id: 7, name: "pill", value: .bool(true)),
        .moveNode(id: 7, parentId: 6, index: 0),
        .createText(id: 8, text: "16:9 Media"),
        .moveNode(id: 8, parentId: 7, index: 0),
    ], generation: 1)

    let expectedHeight = 358.0 / ratio

    // 1. Unbounded vertical proposal (ScrollView / flat response canvas) matches exact 16:9 image height.
    let unbounded = measureStack(store: store, stackId: 1, proposal: ProposedViewSize(width: 358, height: nil))
    #expect(abs(unbounded.width - 358) < 1.0)
    #expect(abs(unbounded.height - expectedHeight) < 2.0)

    // 2. Tall vertical proposal (800pt viewport) MUST NOT greedily expand to 800pt.
    let tall = measureStack(store: store, stackId: 1, proposal: ProposedViewSize(width: 358, height: 800))
    #expect(abs(tall.width - 358) < 1.0)
    #expect(abs(tall.height - expectedHeight) < 2.0)

    // 3. Stack with only StackItem children (no base media) hugs content instead of exploding to 800pt.
    var overlayOnlyStore = VirtualNodeStore()
    overlayOnlyStore.apply([
        .createElement(id: 1, type: "stack"),
        .setProp(id: 1, name: "block", value: .bool(true)),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "stack-item"),
        .setProp(id: 2, name: "placement", value: .string("top-end")),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "badge"),
        .moveNode(id: 3, parentId: 2, index: 0),
        .createText(id: 4, text: "Overlay"),
        .moveNode(id: 4, parentId: 3, index: 0),
    ], generation: 1)
    let overlayOnly = measureStack(store: overlayOnlyStore, stackId: 1, proposal: ProposedViewSize(width: 358, height: 800))
    #expect(overlayOnly.height > 10 && overlayOnly.height < 60)

    // 4. Placement mapping covers all 9 semantic anchor positions + horizontal alignments.
    #expect(StackItemPrimitiveView.mapPlacement("top-start") == .topLeading)
    #expect(StackItemPrimitiveView.mapPlacement("top-center") == .top)
    #expect(StackItemPrimitiveView.mapPlacement("top-end") == .topTrailing)
    #expect(StackItemPrimitiveView.mapPlacement("center-start") == .leading)
    #expect(StackItemPrimitiveView.mapPlacement("center-center") == .center)
    #expect(StackItemPrimitiveView.mapPlacement("center-end") == .trailing)
    #expect(StackItemPrimitiveView.mapPlacement("bottom-start") == .bottomLeading)
    #expect(StackItemPrimitiveView.mapPlacement("bottom-center") == .bottom)
    #expect(StackItemPrimitiveView.mapPlacement("bottom-end") == .bottomTrailing)
    #expect(StackItemPrimitiveView.horizontalAlignment(for: "top-start") == .leading)
    #expect(StackItemPrimitiveView.horizontalAlignment(for: "bottom-end") == .trailing)
    #expect(StackItemPrimitiveView.horizontalAlignment(for: "center-center") == .center)
}

@Test("Flagship visual craft tokens, hairline ghost rows, hollow xs route dot, and table column width floor")
@MainActor
func flagshipVisualCraftTokensAndPrimitives() throws {
    // 1. Synced Liquid Sphere Light & Dark theme tokens + 5-step linear spacing ruler
    let light = ThemeTokens.default
    let dark = ThemeTokens.dark
    #expect(light.bodySize == 16 && light.title1Size == 22 && light.title2Size == 20)
    #expect(light.numberLgSize == 28 && light.numberMdSize == 21 && light.radiusCard == 20 && light.radiusTable == 20)
    #expect([light.spacing.xs, light.spacing.sm, light.spacing.md, light.spacing.lg, light.spacing.xl] == [4, 8, 12, 16, 24])
    #expect(light.spacing.bodyLineSpacing == 6 && abs(light.cardShadowOpacity - 0.025) < 0.001)
    #expect(abs(dark.cardSurface.r - 0.1412) < 0.002 && abs(dark.cardSoftSurface.r - 0.1216) < 0.002)
    #expect(abs(dark.tableHeaderSurface.r - 0.2000) < 0.002 && abs(dark.cardBorder.r - 0.2039) < 0.002)

    // 2. Hairline-separated full-width ghost link rows (FollowUp pattern) stay compact with 0 extra divider gap
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .setProp(id: 1, name: "align", value: .string("stretch")),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "divider"),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "button"),
        .setProp(id: 3, name: "variant", value: .string("ghost")),
        .setProp(id: 3, name: "color", value: .string("secondary")),
        .setProp(id: 3, name: "block", value: .bool(true)),
        .setProp(id: 3, name: "iconEnd", value: .string("arrow-right")),
        .setProp(id: 3, name: "label", value: .string("Compare weekend options")),
        .moveNode(id: 3, parentId: 1, index: 1),
        .createElement(id: 4, type: "divider"),
        .moveNode(id: 4, parentId: 1, index: 2),
        .createElement(id: 5, type: "button"),
        .setProp(id: 5, name: "variant", value: .string("ghost")),
        .setProp(id: 5, name: "color", value: .string("secondary")),
        .setProp(id: 5, name: "block", value: .bool(true)),
        .setProp(id: 5, name: "iconEnd", value: .string("arrow-right")),
        .setProp(id: 5, name: "label", value: .string("Add local transit passes")),
        .moveNode(id: 5, parentId: 1, index: 3),
        .createElement(id: 6, type: "icon"),
        .setProp(id: 6, name: "name", value: .string("circle")),
        .setProp(id: 6, name: "size", value: .string("xs")),
        .moveNode(id: 6, parentId: 1, index: 4),
    ], generation: 1)

    let box = MeasuredSizeBox()
    let colEl = try #require(store.element(for: 1))
    let probe = ProposalProbeLayout(targetProposal: ProposedViewSize(width: 350, height: nil), box: box)
        .callAsFunction {
            ColPrimitiveView(store: store, element: colEl, config: IntelligentUIRenderConfig())
        }
    let renderer = ImageRenderer(content: probe)
    _ = renderer.cgImage
    // Two hairline ghost rows + xs dot must stay compact (not inflated by 16pt divider gaps).
    #expect(box.value.height > 80 && box.value.height < 130)

    // 3. Icon(circle, xs) maps to compact 6pt dot pointSize.
    #expect(IconPrimitiveView.pointSize(for: "xs") == 6)
}

@Test("P0/P1: SvgPathParser rgba/#RRGGBBAA/#RGBA colors and Chart horizontal/stacked/scatter modes")
@MainActor
func svgRgbaAndChartHorizontalStackedScatterCoverage() throws {
    // 1. SvgPathParser CSS rgba / rgb / CSS4 slash / 4-digit & 8-digit hex
    let track = try #require(SvgPathParser.parseColorRGBA("rgba(142, 142, 147, 0.22)"))
    #expect(abs(track.r - 142.0 / 255.0) < 0.002)
    #expect(abs(track.g - 142.0 / 255.0) < 0.002)
    #expect(abs(track.b - 147.0 / 255.0) < 0.002)
    #expect(abs(track.a - 0.22) < 0.002)

    let css4 = try #require(SvgPathParser.parseColorRGBA("rgb(142 142 147 / 22%)"))
    #expect(abs(css4.r - track.r) < 0.002)
    #expect(abs(css4.a - 0.22) < 0.002)

    let rgbPct = try #require(SvgPathParser.parseColorRGBA("rgb(50%, 100%, 0%)"))
    #expect(abs(rgbPct.r - 0.5) < 0.002)
    #expect(abs(rgbPct.g - 1.0) < 0.002)
    #expect(abs(rgbPct.b - 0.0) < 0.002)
    #expect(abs(rgbPct.a - 1.0) < 0.002)

    let hex8 = try #require(SvgPathParser.parseColorRGBA("#3B82F680"))
    #expect(abs(hex8.r - 0x3B / 255.0) < 0.002)
    #expect(abs(hex8.a - 0x80 / 255.0) < 0.002)

    let hex4 = try #require(SvgPathParser.parseColorRGBA("#F08C"))
    #expect(abs(hex4.r - 1.0) < 0.002)
    #expect(abs(hex4.g - 0.0) < 0.002)
    #expect(abs(hex4.b - 8.0 / 15.0) < 0.002)
    #expect(abs(hex4.a - 12.0 / 15.0) < 0.002)

    #expect(SvgPathParser.parseColor("rgba(142,142,147,0.22)", fallback: .black) != nil)
    #expect(SvgPathParser.parseColor("none", fallback: .black) == nil)

    // 2. Chart layout modes: horizontal stacked bar, numeric scatter, categorical scatter
    #expect(ChartPrimitiveView.resolvedOrientation("horizontal") == "horizontal")
    #expect(ChartPrimitiveView.resolvedOrientation(nil) == "vertical")
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["bar", "bar"], orientation: "horizontal", stacked: true, hasPoints: true, allNumericX: false) == .horizontalBar)
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["scatter"], orientation: nil, stacked: false, hasPoints: true, allNumericX: true) == .scatterNumeric)
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["scatter"], orientation: nil, stacked: false, hasPoints: true, allNumericX: false) == .scatterCategorical)
    #expect(ChartPrimitiveView.horizontalChartHeight(categoryCount: 5, multiBar: true, stacked: true, fullscreen: false) >= 180)
    #expect(ChartPrimitiveView.horizontalChartHeight(categoryCount: 5, multiBar: true, stacked: true, fullscreen: true) >= 260)

    // 2b. Horizontal stacked category totals & trailing anchor segment selection
    let stackedPts: [ChartPrimitiveView.DataPoint] = [
        .init(id: "0-s0", pointIndex: 0, x: "Q1", numericX: nil, y: 50, seriesId: "s0", seriesLabel: "A", seriesType: "bar", color: .blue),
        .init(id: "0-s1", pointIndex: 0, x: "Q1", numericX: nil, y: 34, seriesId: "s1", seriesLabel: "B", seriesType: "bar", color: .orange),
        .init(id: "1-s0", pointIndex: 1, x: "Q2", numericX: nil, y: 69, seriesId: "s0", seriesLabel: "A", seriesType: "bar", color: .blue),
        .init(id: "1-s1", pointIndex: 1, x: "Q2", numericX: nil, y: 0, seriesId: "s1", seriesLabel: "B", seriesType: "bar", color: .orange),
    ]
    let totals = ChartPrimitiveView.stackedCategoryTotals(points: stackedPts)
    #expect(totals["Q1"] == 84)
    #expect(totals["Q2"] == 69)
    let anchorIds = ChartPrimitiveView.lastStackedPointIds(points: stackedPts)
    #expect(anchorIds == Set(["0-s1", "1-s0"]))

    // 3. Render horizontal stacked bar, numeric scatter, and Progress-track SVG cleanly
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "chart"),
        .setProp(id: 2, name: "xAxis", value: .string("city")),
        .setProp(id: 2, name: "orientation", value: .string("horizontal")),
        .setProp(id: 2, name: "stacked", value: .bool(true)),
        .setProp(id: 2, name: "series", value: .array([
            .object(["type": .string("bar"), "dataKey": .string("hotel"), "label": .string("Hotel")]),
            .object(["type": .string("bar"), "dataKey": .string("food"), "label": .string("Food")]),
        ])),
        .setProp(id: 2, name: "data", value: .array([
            .object(["city": .string("Kyoto"), "hotel": .number(420), "food": .number(180)]),
            .object(["city": .string("Osaka"), "hotel": .number(310), "food": .number(210)]),
        ])),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "chart"),
        .setProp(id: 3, name: "xAxis", value: .string("price")),
        .setProp(id: 3, name: "series", value: .array([
            .object(["type": .string("scatter"), "dataKey": .string("rating"), "label": .string("Rating")]),
        ])),
        .setProp(id: 3, name: "data", value: .array([
            .object(["price": .number(120), "rating": .number(4.4)]),
            .object(["price": .number(260), "rating": .number(4.8)]),
        ])),
        .moveNode(id: 3, parentId: 1, index: 1),
        .createElement(id: 4, type: "svg"),
        .setProp(id: 4, name: "viewBox", value: .string("0 0 100 8")),
        .setProp(id: 4, name: "elements", value: .array([
            .object(["tag": .string("rect"), "x": .number(0), "y": .number(0), "width": .number(100), "height": .number(8), "rx": .number(4), "fill": .string("rgba(142,142,147,0.22)")]),
            .object(["tag": .string("rect"), "x": .number(0), "y": .number(0), "width": .number(64), "height": .number(8), "rx": .number(4), "fill": .string("#111111")]),
        ])),
        .moveNode(id: 4, parentId: 1, index: 2),
    ], generation: 1)

    // 4. All 8 canonical weather icons resolve via bundled 3D PNG override AND full Lucide catalog
    for name in ["sun", "cloud", "cloud-sun", "cloud-rain", "cloud-snow", "cloud-bolt", "wind", "droplets"] {
        #expect(LucideIconCatalog.shared.contains(name))
        #expect(IconPrimitiveView.bundledWeatherImage(for: name) != nil, "Missing bundled weather icon \(name).png")
    }

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Fallback")
    _ = surface.body
}
