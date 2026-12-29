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
