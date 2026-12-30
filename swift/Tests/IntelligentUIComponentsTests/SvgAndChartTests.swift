import Foundation
@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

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

    // 2. Chart layout modes & horizontal bar sizing
    #expect(ChartPrimitiveView.resolvedLayout("horizontal") == "horizontal")
    #expect(ChartPrimitiveView.resolvedLayout(nil) == "vertical")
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
        .setProp(id: 2, name: "layout", value: .string("horizontal")),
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
        .createElement(id: 5, type: "rect"),
        .setProp(id: 5, name: "x", value: .number(0)),
        .setProp(id: 5, name: "y", value: .number(0)),
        .setProp(id: 5, name: "width", value: .number(100)),
        .setProp(id: 5, name: "height", value: .number(8)),
        .setProp(id: 5, name: "rx", value: .number(4)),
        .setProp(id: 5, name: "fill", value: .string("rgba(142,142,147,0.22)")),
        .moveNode(id: 5, parentId: 4, index: 0),
        .createElement(id: 6, type: "rect"),
        .setProp(id: 6, name: "x", value: .number(0)),
        .setProp(id: 6, name: "y", value: .number(0)),
        .setProp(id: 6, name: "width", value: .number(64)),
        .setProp(id: 6, name: "height", value: .number(8)),
        .setProp(id: 6, name: "rx", value: .number(4)),
        .setProp(id: 6, name: "fill", value: .string("#111111")),
        .moveNode(id: 6, parentId: 4, index: 1),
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

@Test("Swift renderer parity: SVG transforms & inheritance, Markdown math/task-list/HTML sanitization, Chart mixed horizontal guard")
@MainActor
func swiftRendererParityFixesCoverage() throws {
    // 1. SVG transform parsing (translate + scale + rotate + matrix)
    let t1 = try #require(SvgPathParser.parseTransform("translate(10, 20) scale(2)"))
    let pt = CGPoint(x: 5, y: 5).applying(t1)
    #expect(abs(pt.x - 20) < 0.01 && abs(pt.y - 30) < 0.01)
    #expect(SvgPathParser.parseTransform("rotate(90 10 10)") != nil)
    #expect(SvgPathParser.parseTransform("matrix(1 0 0 1 4 8)")?.tx == 4)

    // 2. Chart default bar series & semantic color resolution
    let defaultBarEl = VirtualElementNode(
        id: 1,
        type: "chart",
        props: [
            "xAxis": .string("m"),
            "series": .array([.object(["dataKey": .string("v"), "color": .string("danger")])]),
            "data": .array([.object(["m": .string("Jan"), "v": .number(10)])]),
        ]
    )
    let chartView = ChartPrimitiveView(element: defaultBarEl, config: IntelligentUIRenderConfig())
    let parsedSeries = chartView.parseSeries()
    #expect(parsedSeries.first?.type == "bar")

    // 3. Markdown standalone $math$ without **, dangerous tag stripping, unsafe link stripping, GFM task list
    #expect(MarkdownBlockContentView.normalizeCjkBoldMarkdown("Area is $r^2$ today").contains("*r^2*"))
    #expect(MarkdownBlockContentView.normalizeCjkBoldMarkdown("Inline `$r^2$` stays raw").contains("`$r^2$`"))
    let sanitized = MarkdownBlockContentView.sanitizeMalformedHtmlInline("Hi <script>alert(1)</script><iframe src=\"x\"></iframe><form><input /></form>ok")
    #expect(!sanitized.contains("alert(1)") && !sanitized.contains("iframe") && !sanitized.contains("input") && sanitized.contains("Hi ") && sanitized.contains("ok"))
    let unsafeLink = MarkdownBlockContentView.styledInlineAttributed(
        "[Click](javascript:alert(1)) and [Safe](https://example.com)",
        font: .body,
        baseSize: 16,
        tokens: .light
    )
    let links = unsafeLink?.runs.compactMap(\.link) ?? []
    #expect(links.count == 1 && links.first?.absoluteString == "https://example.com")

    let blocks = MarkdownBlockContentView.parseBlocks("- [x] Done item\n- [ ] Open item")
    if case let .taskList(items) = blocks.first {
        #expect(items.count == 2 && items[0].checked == true && items[1].checked == false)
    } else {
        Issue.record("Expected GFM taskList block")
    }
    _ = MarkdownBlockContentView(raw: "- [x] Done\n- [ ] Open").body

    // 4. Audit regressions: mismatched closing tag in <script> stripper, multi-index citation [1, 2], protocol-relative URL, fractional niceCeiling, Math \left./\left\{
    let mismatched = MarkdownBlockContentView.sanitizeMalformedHtmlInline("A <script>x</style>evil()</script> B")
    #expect(!mismatched.contains("evil()"))
    let multiCite = MarkdownBlockContentView.styledInlineAttributed(
        "Evidence [1, 2]",
        font: .body,
        baseSize: 16,
        tokens: .light
    )
    let citeLinks = multiCite?.runs.compactMap(\.link) ?? []
    #expect(citeLinks.contains(where: { $0.absoluteString == "iui-citation://1,2" }))
    #expect(ImagePrimitiveView.resolveMediaURL("//evil.example/a.png", baseURL: URL(string: "https://host.example")) == nil)

    let fracChart = ChartPrimitiveView(element: VirtualElementNode(id: 99, type: "chart", props: [:]), config: .init())
    let smallCeil = fracChart.niceCeiling(0.05, steps: 4)
    #expect(smallCeil > 0.049 && smallCeil < 0.2, "Fractional niceCeiling must not blow up to >= 1.0 (got \(smallCeil))")

    let mathParsed = MathParser.parse(#"\left\{ x \right."#)
    let mathDesc = String(describing: mathParsed)
    #expect(mathDesc.contains("{") && !mathDesc.contains("\".\""))
}
