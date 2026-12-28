@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

@Test("Native Extended Progress & Timeline primitives render, export Markdown, and participate in majorBlockTypes")
@MainActor
func nativeProgressAndTimelinePrimitives() {
    #expect(AutoSpacingResolver.majorBlockTypes.contains("progress"))
    #expect(AutoSpacingResolver.majorBlockTypes.contains("timeline"))
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "timeline", tokens: .standard) == 24)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "progress", tokens: .standard) == 24)

    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .createElement(id: 2, type: "progress"),
        .setProp(id: 2, name: "value", value: .number(78)),
        .setProp(id: 2, name: "max", value: .number(100)),
        .setProp(id: 2, name: "label", value: .string("Verification Gates")),
        .setProp(id: 2, name: "subtext", value: .string("7 of 9 checks passing")),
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
        .moveNode(id: 2, parentId: 1, index: 0),
        .moveNode(id: 3, parentId: 1, index: 1),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)

    let md = store.exportMarkdown()
    #expect(md.contains("Verification Gates: 78% (7 of 9 checks passing)"))
    #expect(md.contains("### Day 1 · Kyoto"))
    #expect(md.contains("- **08:30** Kiyomizu-dera — Early visit before peak crowds"))
    #expect(md.contains("- Gion Dinner — Seasonal obanzai along the canal"))

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: md)
    _ = surface.body
}
