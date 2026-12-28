import IntelligentUICore
import SwiftUI
import Testing
@testable import IntelligentUIComponents

@Test("Weather strip primitives: row.scrollable day strip and bundled weather icon artwork")
@MainActor
func weatherStripScrollableRowAndBundledIcons() throws {
    #expect(PrimitiveRegistry.allowedProps(for: .row).contains("scrollable"))
    #expect(PrimitiveRegistry.macroOnlyProps(for: .row).contains("scrollable"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .row).contains("scrollable"))
    #expect(IconPrimitiveView.bundledWeatherImage(for: "cloud-sun") != nil)

    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "row"),
        .setProp(id: 2, name: "scrollable", value: .bool(true)),
        .setProp(id: 2, name: "align", value: .string("stretch")),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "col"),
        .setProp(id: 3, name: "align", value: .string("center")),
        .setProp(id: 3, name: "surface", value: .string("subtle")),
        .setProp(id: 3, name: "radius", value: .string("lg")),
        .moveNode(id: 3, parentId: 2, index: 0),
        .createElement(id: 4, type: "icon"),
        .setProp(id: 4, name: "name", value: .string("cloud-sun")),
        .setProp(id: 4, name: "size", value: .string("md")),
        .moveNode(id: 4, parentId: 3, index: 0),
    ], generation: 1)

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Fallback")
    let renderer = ImageRenderer(content: surface.frame(width: 358))
    #expect(renderer.cgImage != nil)
}
