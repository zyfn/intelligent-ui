@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

private final class DensityMeasuredSizeBox: @unchecked Sendable {
    var value: CGSize = .zero
}

private struct DensityProposalProbeLayout: Layout {
    let targetProposal: ProposedViewSize
    let box: DensityMeasuredSizeBox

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

@MainActor
private func measureViewHeight<V: View>(_ view: V, width: CGFloat = 350) -> CGFloat {
    let box = DensityMeasuredSizeBox()
    let probe = DensityProposalProbeLayout(
        targetProposal: ProposedViewSize(width: width, height: nil),
        box: box
    ).callAsFunction {
        view
    }
    let renderer = ImageRenderer(content: probe)
    _ = renderer.cgImage
    return box.value.height
}

@Test("Theme spacing presets (.compact / .standard / .relaxed) drive Markdown & multi-block surface breathing cleanly")
@MainActor
func themeSpacingPresetsControlRenderedBreathing() {
    let sampleMarkdown = """
    ## Section Overview

    First paragraph with enough narrative copy to wrap cleanly across multiple lines on a 350pt mobile canvas.

    - Item one describing temperature swings between morning and evening.
    - Item two covering light windproof outerwear recommendations.
    - Item three noting comfortable walking footwear.

    ## Closing Summary

    Final paragraph separated by a theme-owned section gap.
    """

    let compactHeight = measureViewHeight(
        MarkdownBlockContentView(
            raw: sampleMarkdown,
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.compact))
        )
    )
    let standardHeight = measureViewHeight(
        MarkdownBlockContentView(
            raw: sampleMarkdown,
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.standard))
        )
    )
    let relaxedHeight = measureViewHeight(
        MarkdownBlockContentView(
            raw: sampleMarkdown,
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.relaxed))
        )
    )

    #expect(compactHeight > 120)
    #expect(compactHeight < standardHeight)
    #expect(standardHeight < relaxedHeight)

    // Verify multi-block surface (Text + Card + Text) also responds monotonically to ThemeTokens.spacing
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .moveNode(id: 1, parentId: 0, index: 0),
        .createElement(id: 2, type: "text"),
        .moveNode(id: 2, parentId: 1, index: 0),
        .createText(id: 3, text: "Intro narrative paragraph before a major visual block."),
        .moveNode(id: 3, parentId: 2, index: 0),
        .createElement(id: 4, type: "card"),
        .moveNode(id: 4, parentId: 1, index: 1),
        .createElement(id: 5, type: "title"),
        .moveNode(id: 5, parentId: 4, index: 0),
        .createText(id: 6, text: "Card Heading"),
        .moveNode(id: 6, parentId: 5, index: 0),
        .createElement(id: 7, type: "text"),
        .moveNode(id: 7, parentId: 4, index: 1),
        .createText(id: 8, text: "Supporting card body copy inside the elevated container."),
        .moveNode(id: 8, parentId: 7, index: 0),
        .createElement(id: 9, type: "text"),
        .moveNode(id: 9, parentId: 1, index: 2),
        .createText(id: 10, text: "Closing remark after the major visual block."),
        .moveNode(id: 10, parentId: 9, index: 0),
    ], generation: 1)

    let surfaceCompact = measureViewHeight(
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: "Fallback",
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.compact))
        )
    )
    let surfaceStandard = measureViewHeight(
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: "Fallback",
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.standard))
        )
    )
    let surfaceRelaxed = measureViewHeight(
        IntelligentUISurfaceView(
            store: store,
            fallbackMarkdown: "Fallback",
            config: IntelligentUIRenderConfig(theme: .standard.withSpacing(.relaxed))
        )
    )

    #expect(surfaceCompact < surfaceStandard)
    #expect(surfaceStandard < surfaceRelaxed)
}
