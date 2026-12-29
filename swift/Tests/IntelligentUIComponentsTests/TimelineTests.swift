@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

@Test("Native Extended Timeline primitive renders, exports Markdown, and participates in majorBlockTypes")
@MainActor
func nativeTimelinePrimitive() {
    #expect(AutoSpacingResolver.majorBlockTypes.contains("timeline"))
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "timeline", tokens: .standard) == 24)

    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .createElement(id: 3, type: "timeline"),
        .setProp(id: 3, name: "title", value: .string("Day 1 · Kyoto")),
        .setProp(id: 3, name: "subtitle", value: .string("Slow walking pace")),
        .setProp(id: 3, name: "items", value: .array([
            .object([
                "time": .string("08:30"),
                "title": .string("Kiyomizu-dera"),
                "description": .string("Early visit before peak crowds"),
                "tags": .array([.string("90 min"), .string("Walkable")]),
            ]),
            .object([
                "title": .string("Gion Dinner"),
                "description": .string("Seasonal obanzai along the canal"),
            ]),
        ])),
        .moveNode(id: 3, parentId: 1, index: 0),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)

    let md = store.exportMarkdown()
    #expect(md.contains("### Day 1 · Kyoto"))
    #expect(md.contains("- **08:30** Kiyomizu-dera — Early visit before peak crowds"))
    #expect(md.contains("- Gion Dinner — Seasonal obanzai along the canal"))

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: md)
    _ = surface.body
}
