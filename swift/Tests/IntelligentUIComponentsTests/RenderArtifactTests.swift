import Foundation
import SwiftUI
import Testing
import IntelligentUICore
@testable import IntelligentUIComponents

@Test("Parsing artifacts are bounded, reusable and never retain a failed or oversize construction as another input")
func boundedSourceArtifacts() {
    let cache = SourceArtifacts<Int>(count: 4, cost: 8192, maxEntryBytes: 12)
    var builds = 0
    func get(_ source: String) -> Int {
        cache.value(for: source) {
            builds += 1
            return builds
        }
    }
    #expect(get("one") == 1)
    #expect(get("two") == 2)
    #expect(get("one") == 1)
    #expect(get("more than twelve bytes") == 3)
    #expect(get("more than twelve bytes") == 4)
}

@Test("Passive chart and table equality includes data, locale and resolved theme")
@MainActor
func passiveLeafInvalidation() {
    let node = VirtualElementNode(id: 1, type: "chart", props: ["data": .array([.number(2)])])
    let base = IntelligentUIRenderConfig(tokens: .light, strings: .english)
    let view = ChartPrimitiveView(element: node, config: base)
    var next = node
    next.props["data"] = .array([.number(4)])
    #expect(view == ChartPrimitiveView(element: node, config: base))
    #expect(view != ChartPrimitiveView(element: next, config: base))
    #expect(view != ChartPrimitiveView(element: node, config: .init(tokens: .dark, strings: .english)))
    #expect(view != ChartPrimitiveView(element: node, config: .init(tokens: .light, strings: .chinese)))
    let text = MarkdownBlockContentView(raw: "Read **this**", config: base)
    #expect(text != MarkdownBlockContentView(raw: "Read **it**", config: base))
    #expect(text != MarkdownBlockContentView(raw: text.raw, config: .init(tokens: .light.scaledTypography(by: 1.4))))
    #expect(text != MarkdownBlockContentView(raw: text.raw, config: .init(tokens: .dark)))
}

@Test("Cached inline markdown is restyled from current tokens without sharing link colors")
@MainActor
func cacheDoesNotFreezeInk() throws {
    let source = "**Observation** and [notes](https://example.org)"
    func parse(_ tokens: ThemeTokens) throws -> AttributedString {
        try #require(MarkdownBlockContentView.styledInlineAttributed(
            source, font: .body, baseSize: 16, tokens: tokens, isDark: tokens == .dark
        ))
    }
    let day = try parse(.light)
    let night = try parse(.dark)
    #expect(day != night)
    #expect(day == (try parse(.light)))
    #expect(day.runs.compactMap(\.link) == night.runs.compactMap(\.link))
}

@Test("Passive branches follow descendant edits, sibling order, deep styling and theme but ignore unrelated patches")
@MainActor
func passiveBranchDependencies() throws {
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "text"), .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "text"), .moveNode(id: 2, parentId: 1, index: 0),
        .createText(id: 3, text: "12"), .moveNode(id: 3, parentId: 2, index: 0),
        .createText(id: 4, text: " units"), .moveNode(id: 4, parentId: 2, index: 1),
        .createText(id: 5, text: "aside"), .moveNode(id: 5, parentId: 0, index: 1),
    ], generation: 1)
    func view(_ store: VirtualNodeStore, tokens: ThemeTokens = .light) throws -> TextPrimitiveView {
        TextPrimitiveView(store: store, element: try #require(store.element(for: 1)), config: .init(tokens: tokens))
    }
    let initial = try view(store)
    store.apply([.setText(id: 5, text: "irrelevant")], generation: 2)
    let unrelated = try view(store)
    #expect(initial == unrelated)
    let dark = try view(store, tokens: .dark)
    #expect(initial != dark)
    for op in [PatchOp.setText(id: 3, text: "13"),
               .setProp(id: 2, name: "weight", value: .string("bold")),
               .moveNode(id: 4, parentId: 2, index: 0), .destroyNode(id: 3)] {
        let previous = try view(store)
        store.apply([op], generation: store.generation + 1)
        let updated = try view(store)
        #expect(previous.element == updated.element)
        #expect(previous != updated)
    }
}
