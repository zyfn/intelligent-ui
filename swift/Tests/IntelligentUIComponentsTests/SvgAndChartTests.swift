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

    // 2. Chart layout modes: horizontal stacked bar, numeric scatter, categorical scatter
    #expect(ChartPrimitiveView.resolvedLayout("horizontal") == "horizontal")
    #expect(ChartPrimitiveView.resolvedLayout(nil) == "vertical")
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["bar", "bar"], layout: "horizontal", stacked: true, hasPoints: true, allNumericX: false) == .horizontalBar)
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["scatter"], layout: nil, stacked: false, hasPoints: true, allNumericX: true) == .scatterNumeric)
    #expect(ChartPrimitiveView.resolvedLayoutMode(seriesTypes: ["scatter"], layout: nil, stacked: false, hasPoints: true, allNumericX: false) == .scatterCategorical)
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
