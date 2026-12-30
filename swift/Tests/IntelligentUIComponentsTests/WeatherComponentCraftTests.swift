import IntelligentUICore
import SwiftUI
import Testing
@testable import IntelligentUIComponents

@Test("Weather strip primitives: row.scrollable day strip and bundled weather icon artwork")
@MainActor
func weatherStripScrollableRowAndBundledIcons() throws {
    #expect(PrimitiveRegistry.allowedProps(for: .row).contains("scrollable"))
    #expect(PrimitiveRegistry.internalProps(for: .row).contains("scrollable"))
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
    #expect(IconPrimitiveView.artworkSize(for: "lg") == 42)
    #expect(IconPrimitiveView.pointSize(for: "md") == 18)
}

@Test("TransportCard ticket stub and unshrunk timing columns render cleanly at phone width")
@MainActor
func transportCardUnshrunkTimingRender() throws {
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "card"),
        .setProp(id: 1, name: "variant", value: .string("default")),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "col"),
        .setProp(id: 2, name: "gap", value: .string("sm")),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createElement(id: 3, type: "col"),
        .setProp(id: 3, name: "gap", value: .string("xs")),
        .moveNode(id: 3, parentId: 2, index: 0),
        .createElement(id: 4, type: "row"),
        .setProp(id: 4, name: "gap", value: .string("sm")),
        .setProp(id: 4, name: "align", value: .string("center")),
        .moveNode(id: 4, parentId: 3, index: 0),
        .createElement(id: 5, type: "col"),
        .setProp(id: 5, name: "grow", value: .bool(true)),
        .setProp(id: 5, name: "align", value: .string("start")),
        .moveNode(id: 5, parentId: 4, index: 0),
        .createElement(id: 6, type: "text"),
        .setProp(id: 6, name: "variant", value: .string("number-lg")),
        .moveNode(id: 6, parentId: 5, index: 0),
        .createText(id: 7, text: "06:08"),
        .moveNode(id: 7, parentId: 6, index: 0),
        .createElement(id: 8, type: "col"),
        .setProp(id: 8, name: "align", value: .string("center")),
        .setProp(id: 8, name: "gap", value: .string("xs")),
        .moveNode(id: 8, parentId: 4, index: 1),
        .createElement(id: 9, type: "text"),
        .setProp(id: 9, name: "variant", value: .string("caption")),
        .setProp(id: 9, name: "color", value: .string("tertiary")),
        .moveNode(id: 9, parentId: 8, index: 0),
        .createText(id: 10, text: "1h 30m"),
        .moveNode(id: 10, parentId: 9, index: 0),
        .createElement(id: 11, type: "col"),
        .setProp(id: 11, name: "grow", value: .bool(true)),
        .setProp(id: 11, name: "align", value: .string("end")),
        .moveNode(id: 11, parentId: 4, index: 2),
        .createElement(id: 12, type: "text"),
        .setProp(id: 12, name: "variant", value: .string("number-lg")),
        .setProp(id: 12, name: "textAlign", value: .string("end")),
        .moveNode(id: 12, parentId: 11, index: 0),
        .createText(id: 13, text: "07:38"),
        .moveNode(id: 13, parentId: 12, index: 0),
        .createElement(id: 14, type: "divider"),
        .setProp(id: 14, name: "variant", value: .string("dashed")),
        .moveNode(id: 14, parentId: 1, index: 1),
        .createElement(id: 15, type: "row"),
        .setProp(id: 15, name: "justify", value: .string("between")),
        .setProp(id: 15, name: "align", value: .string("center")),
        .moveNode(id: 15, parentId: 1, index: 2),
        .createElement(id: 16, type: "text"),
        .setProp(id: 16, name: "variant", value: .string("number-md")),
        .moveNode(id: 16, parentId: 15, index: 0),
        .createText(id: 17, text: "141"),
        .moveNode(id: 17, parentId: 16, index: 0),
        .createElement(id: 18, type: "button"),
        .setProp(id: 18, name: "variant", value: .string("solid")),
        .setProp(id: 18, name: "pill", value: .bool(true)),
        .setProp(id: 18, name: "label", value: .string("Details")),
        .moveNode(id: 18, parentId: 15, index: 1),
    ], generation: 1)

    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Fallback")
    let renderer = ImageRenderer(content: surface.frame(width: 342))
    #expect(renderer.cgImage != nil)
}

@Test("Markdown CJK bold links never leak raw ** and malformed HTML tags are stripped cleanly")
@MainActor
func markdownCjkBoldLinksAndMalformedHtmlSanitization() throws {
    let tokens = ThemeTokens.light
    let font = tokens.fontForBody(size: tokens.bodySize, weight: .regular)

    let cases: [(input: String, mustContain: String, expectedLink: String?)] = [
        ("先找到**[才村码头](https://example.com/pier)**，附近有一家**[驭风单车](https://example.com/bike)**。", "才村码头", "https://example.com/pier"),
        ("推荐**[（西湖断桥）](https://example.com/bridge)**清晨打卡", "（西湖断桥）", "https://example.com/bridge"),
        ("**先去[才村码头](https://example.com/pier)再喝咖啡**，轻松不赶路", "才村码头", "https://example.com/pier"),
        ("约**¥74.50**左右，满**100%**免票，推荐**“洱海”**必去", "¥74.50", nil),
    ]

    for c in cases {
        let attr = try #require(
            MarkdownBlockContentView.styledInlineAttributed(c.input, font: font, baseSize: 16, tokens: tokens)
        )
        let plain = String(attr.characters)
        #expect(!plain.contains("**"), "Raw ** leaked for input: \(c.input) -> \(plain)")
        #expect(plain.contains(c.mustContain))
        if let expectedLink = c.expectedLink {
            let linkRuns = attr.runs.filter { $0.link?.absoluteString == expectedLink }
            #expect(!linkRuns.isEmpty, "Expected preserved link \(expectedLink)")
            #expect(linkRuns.allSatisfy { $0.font == font.bold() }, "Expected bold font preserved on link \(expectedLink)")
        }
    }

    // Consecutive bold links must NEVER invert bold onto the plain text sitting between them
    let consecutive = try #require(
        MarkdownBlockContentView.styledInlineAttributed(
            "先找到**[才村码头](https://example.com/a)**，附近有一家**[驭风单车](https://example.com/b)**。",
            font: font,
            baseSize: 16,
            tokens: tokens
        )
    )
    let plainBetweenRuns = consecutive.runs.filter { String(consecutive[$0.range].characters).contains("附近有一家") }
    #expect(!plainBetweenRuns.isEmpty)
    #expect(plainBetweenRuns.allSatisfy { $0.font != font.bold() && $0.inlinePresentationIntent?.contains(.stronglyEmphasized) != true }, "Text between consecutive bold links must stay regular weight")

    // Broken/stray/truncated HTML tags stripped while math comparisons & inline code stay untouched
    let dirtyHtml = #"推荐<font color="red">早鸟票</font></span>，身高 < 1.2m 免票，<a href="https://example.com/t">购票</a>，代码 `<span>ok</span>` <span class="cut"#
    let cleaned = MarkdownBlockContentView.sanitizeMalformedHtmlInline(dirtyHtml)
    let cleanedOutsideCode = cleaned.replacingOccurrences(of: #"`[^`]+`"#, with: "", options: .regularExpression)
    #expect(!cleanedOutsideCode.contains("<font"))
    #expect(!cleanedOutsideCode.contains("</font>"))
    #expect(!cleanedOutsideCode.contains("</span>"))
    #expect(!cleanedOutsideCode.contains("<span class=\"cut"))
    #expect(cleaned.contains("身高 < 1.2m 免票"))
    #expect(cleaned.contains("[购票](https://example.com/t)"))
    #expect(cleaned.contains("`<span>ok</span>`"))
}

@Test("Table adaptive layout protects atomic values (¥74.50, 13:30-16:00) and auto-scrolls narrow 280pt bubbles")
@MainActor
func tableAdaptiveLayoutAndAtomicCellProtection() throws {
    #expect(TablePrimitiveView.isAtomicCell("¥74.50"))
    #expect(TablePrimitiveView.isAtomicCell("$1,280.00"))
    #expect(TablePrimitiveView.isAtomicCell("13:30–16:00"))
    #expect(TablePrimitiveView.isAtomicCell("2026-12-29"))
    #expect(TablePrimitiveView.isAtomicCell("+12.6%"))
    #expect(TablePrimitiveView.isAtomicCell("G1450"))
    #expect(!TablePrimitiveView.isAtomicCell("沿湖生态廊道骑行，随时停靠拍照打卡"))

    let columns: [TablePrimitiveView.TableCol] = [
        .init(id: "c0", key: "c0", label: "项目", align: .leading, textAlign: .leading),
        .init(id: "c1", key: "c1", label: "费用", align: .trailing, textAlign: .trailing),
        .init(id: "c2", key: "c2", label: "时段", align: .center, textAlign: .center),
        .init(id: "c3", key: "c3", label: "备注", align: .leading, textAlign: .leading),
    ]
    let rows: [PropValue] = [
        .object([
            "c0": .string("才村码头租车"),
            "c1": .string("¥74.50"),
            "c2": .string("13:30–16:00"),
            "c3": .string("洱海生态廊道骑行，沿途随时停靠喝咖啡"),
        ]),
        .object([
            "c0": .string("双廊观景咖啡"),
            "c1": .string("¥48.00"),
            "c2": .string("16:15–17:30"),
            "c3": .string("临湖露台位置视野开阔"),
        ]),
    ]

    let measuredPrice = TablePrimitiveView.measureTextWidth("¥74.50", fontSize: 14, bold: false, monospacedDigits: true)
    let measuredTime = TablePrimitiveView.measureTextWidth("13:30–16:00", fontSize: 14, bold: false, monospacedDigits: true)

    let widePlan = TablePrimitiveView.computeLayoutPlan(columns: columns, rows: rows, containerWidth: 342, captionSize: 14)
    #expect(widePlan.minWidths[1] >= measuredPrice + 4, "Price column minWidth must exceed measured ¥74.50 width")
    #expect(widePlan.minWidths[2] >= measuredTime + 4, "Time column minWidth must exceed measured 13:30–16:00 width")

    // Narrow 280pt phone bubble switches cleanly to horizontal scroll rather than splitting ¥74.50 across lines
    let narrowPlan = TablePrimitiveView.computeLayoutPlan(columns: columns, rows: rows, containerWidth: 280, captionSize: 14)
    #expect(narrowPlan.needsHorizontalScroll, "Dense 4-column table at 280pt should scroll horizontally instead of breaking ¥74.50")
    #expect((narrowPlan.scrollWidths["c1"] ?? 0) >= measuredPrice + 4)

    // Large Dynamic Type (scaled caption 20pt) automatically triggers horizontal scroll at 342pt too
    let largeTypePlan = TablePrimitiveView.computeLayoutPlan(columns: columns, rows: rows, containerWidth: 342, captionSize: 20)
    #expect(largeTypePlan.needsHorizontalScroll)
}

@Test("Short strips fit all five columns and longer ones still scroll by a whole item")
@MainActor
func forecastFitsViewport() {
    for width: CGFloat in [248, 288, 318] {
        let seat = RowPrimitiveView.stripWidth(viewport: width, count: 5, spacing: 4)
        #expect(seat * 5 + 16 <= width)
        #expect(seat >= 44)
    }
    let readings = RowPrimitiveView.stripWidth(viewport: 248, count: 7, spacing: 4, minimum: 32)
    #expect(readings * 7 + 24 == 248)
    let long = RowPrimitiveView.stripWidth(viewport: 248, count: 7, spacing: 4)
    #expect(long * 7 + 24 > 248)
    #expect(LoadingPrimitiveView.resolvedLineCount(.greatestFiniteMagnitude) == 6)
}
