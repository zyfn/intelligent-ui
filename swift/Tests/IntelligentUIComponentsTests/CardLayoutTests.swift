@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

@Test("Opposing endpoints remain symmetric and the summary cannot crowd either value")
func balancedColumnWidths() {
    let track = BalancedColumns(gap: 8, bottomAligned: false, connectorMinimum: 64)
    let summary = BalancedColumns(gap: 8, bottomAligned: true, connectorMinimum: nil)
    for w: CGFloat in [248, 288, 318, 600] {
        let widths = track.widths(w, ideal: 20)
        #expect(widths[0] == widths[2])
        #expect(widths[1] == min(136, w * 0.33))
        #expect(abs(widths.reduce(16, +) - w) < 0.01)
        #expect(summary.widths(w, ideal: 18)[1] == 64)
        #expect(summary.widths(w, ideal: 500)[1] == (w - 16) * 0.34)
    }
    #expect(track.widths(0, ideal: 100) == [0, 0, 0])
}

@Test("Media reflows exactly at the combined minimum width and follows accessibility settings")
func adaptiveSideMedia() {
    let layout = AdaptiveMediaLayout(margin: 8, inset: 16, gap: 12, stacked: false)
    let narrow = layout.frames(width: 280) { _ in 140 }
    #expect(narrow.image == CGRect(x: 8, y: 8, width: 264, height: 148.5))
    #expect(narrow.copy.minY == narrow.image.maxY + 12)
    #expect(narrow.copy.width == 248)
    let minimum = layout.frames(width: 284) { _ in 96 }
    #expect(minimum.copy.width == 144)
    #expect(minimum.image.width == 104)
    let regular = layout.frames(width: 320) { _ in 130 }
    #expect(regular.copy.width == 180)
    #expect(regular.height == 172)
    let long = layout.frames(width: 350) { _ in 224 }
    #expect(long.image.height == long.image.width * 1.5)
    #expect(long.height == 240)
    let large = AdaptiveMediaLayout(margin: 8, inset: 16, gap: 12, stacked: true)
    #expect(large.frames(width: 350) { _ in 200 }.image.width == 334)
}

@Test("A compact action reserves its target and moves below an uncompressed value only when needed")
func actionReflow() {
    let layout = ValueActionLayout(gap: 8)
    let value = CGSize(width: 92, height: 26)
    let action = CGSize(width: 80, height: 44)
    let row = layout.frames(width: 180, value: value, action: action)
    #expect(row.0.midY == row.1.midY)
    #expect(row.1.minX == row.0.maxX + 8)
    let stack = layout.frames(width: 179, value: value, action: action)
    #expect(stack.0.width == 92)
    #expect(stack.1.maxX == 179)
    #expect(stack.1.minY == stack.0.maxY + 8)
}

@Test("Inline images have a finite height budget even inside an expanded column")
func mediaBudget() {
    #expect(MediaFrame.height(width: 320, ratio: 16.0 / 9) == 180)
    #expect(MediaFrame.height(width: 320, ratio: 0.1) == 360)
    #expect(MediaFrame.height(width: 1024, ratio: 1) == 360)
    #expect(MediaFrame.height(width: 320, ratio: .nan) == 160)
    #expect(ThemeTokens.light.displaySize(role: nil) == nil)
    #expect(ThemeTokens.light.displaySize(role: "figure") == 28)
    #expect(ThemeTokens.light.displaySize(role: "currency") == 12)
}

@Test("Constrained host roles use the documented metrics without changing ordinary numbers")
func componentMetrics() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent()
    struct Schema: Decodable {
        struct Defaults: Decodable {
            struct Button: Decodable { let shape: String; let hitTarget, inlineHeight, inlineInsetX, inlineInsetY: CGFloat }
            let button: Button
            let image, typeRole: [String: CGFloat]
        }
        let componentDefaults: Defaults
    }
    let source = try Data(contentsOf: root.appendingPathComponent("spec/schema/theme-tokens.schema.json"))
    let defaults = try JSONDecoder().decode(Schema.self, from: source).componentDefaults
    let inline = ButtonMetrics(inline: true)
    #expect(defaults.button.shape == "capsule")
    #expect(inline.visibleHeight == defaults.button.inlineHeight)
    #expect(inline.horizontalInset == defaults.button.inlineInsetX)
    #expect(inline.verticalInset == defaults.button.inlineInsetY)
    #expect(ButtonMetrics.target == defaults.button.hitTarget)
    #expect(defaults.image["maxHeight"] == MediaFrame.limit)
    for (name, size) in defaults.typeRole {
        #expect(ThemeTokens.light.displaySize(role: name) == size)
        #expect(ThemeTokens.dark.displaySize(role: name) == size)
    }
}
