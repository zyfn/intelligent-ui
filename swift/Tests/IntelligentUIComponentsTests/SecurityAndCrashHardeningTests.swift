@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

@Test("P0-6 & P0-7: SvgPathParser malformed tokens terminate cleanly and extreme Chart/Slider numbers never trap")
@MainActor
func componentCrashAndHangHardeningRegressions() {
    // P0-7: Malformed dangling sign after command must NOT infinite-loop on @MainActor
    let malformed = SvgPathParser.parse("M 10 20 L -")
    #expect(malformed.boundingRect.origin.x.isFinite)
    #expect(malformed.boundingRect.size.width.isFinite)

    // P0-7: Overflowing arc endpoint ("1e400" -> .infinity) must NOT trap Int(ceil(NaN))
    let hugeArc = SvgPathParser.parse("M 0 0 A 10 10 0 0 1 1e400 0")
    #expect(hugeArc.boundingRect.origin.x.isFinite)
    #expect(hugeArc.boundingRect.size.width.isFinite)

    // P0-6: Chart & Slider with 1e20 / 1e308 values must render cleanly without Int(Double) overflow or infinity crash
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "chart"),
        .setProp(id: 2, name: "xAxis", value: .string("k")),
        .setProp(id: 2, name: "series", value: .array([
            .object(["type": .string("bar"), "dataKey": .string("v"), "label": .string("Huge")]),
            .object(["type": .string("line"), "dataKey": .string("v2"), "label": .string("Line")]),
        ])),
        .setProp(id: 2, name: "data", value: .array([
            .object(["k": .string("A"), "v": .number(1e20), "v2": .number(1e308)]),
            .object(["k": .string("B"), "v": .number(-1e20), "v2": .number(5e307)]),
        ])),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "slider"),
        .setProp(id: 3, name: "label", value: .string("HugeSlider")),
        .setProp(id: 3, name: "min", value: .number(0)),
        .setProp(id: 3, name: "max", value: .number(1e20)),
        .setProp(id: 3, name: "value", value: .number(1e20)),
        .setProp(id: 3, name: "step", value: .number(1)),
        .moveNode(id: 3, parentId: 1, index: 1),
        .createElement(id: 4, type: "title"),
        .setProp(id: 4, name: "level", value: .number(1e20)),
        .createText(id: 5, text: "Safe title"),
        .moveNode(id: 5, parentId: 4, index: 0),
        .moveNode(id: 4, parentId: 1, index: 2),
    ], generation: 1)

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Fallback")
    let renderer = ImageRenderer(content: surface.frame(width: 340))
    _ = renderer.cgImage
    #expect(store.hasValidTree == true)

    // P2 #26: Deeply nested SVG <g> (> 32) and negative/NaN strokeDasharray render without crashing
    var svgStore = VirtualNodeStore()
    svgStore.apply([
        .createElement(id: 1, type: "svg"),
        .setProp(id: 1, name: "viewBox", value: .string("0 0 100 100")),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    var parentId = 1
    for i in 2...45 {
        svgStore.apply([
            .createElement(id: i, type: "g"),
            .moveNode(id: i, parentId: parentId, index: 0),
        ], generation: 1)
        parentId = i
    }
    svgStore.apply([
        .createElement(id: 50, type: "line"),
        .setProp(id: 50, name: "x1", value: .number(0)),
        .setProp(id: 50, name: "y1", value: .number(0)),
        .setProp(id: 50, name: "x2", value: .number(100)),
        .setProp(id: 50, name: "y2", value: .number(100)),
        .setProp(id: 50, name: "strokeDasharray", value: .string("-5, NaN, 4")),
        .moveNode(id: 50, parentId: parentId, index: 0),
    ], generation: 1)
    let svgRenderer = ImageRenderer(content: IntelligentUISurfaceView(store: svgStore, fallbackMarkdown: "Fallback").frame(width: 200))
    _ = svgRenderer.cgImage
    #expect(svgStore.hasValidTree == true)
}
