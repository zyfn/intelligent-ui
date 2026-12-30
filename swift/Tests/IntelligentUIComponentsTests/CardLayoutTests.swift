@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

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

@Test("Inline images cap height at 260pt and narrow tall or square frames proportionally")
func mediaBudget() {
    #expect(MediaFrame.size(width: 320, ratio: 16.0 / 9) == CGSize(width: 320, height: 180))
    #expect(MediaFrame.size(width: 358, ratio: 1) == CGSize(width: 260, height: 260))
    let portrait = MediaFrame.size(width: 358, ratio: 2.0 / 3)
    #expect(abs(portrait.width - (260 * 2.0 / 3)) < 0.01 && portrait.height == 260)
    #expect(MediaFrame.size(width: 320, ratio: 0.1) == CGSize(width: 88, height: 260))
    #expect(MediaFrame.size(width: 1024, ratio: 1) == CGSize(width: 260, height: 260))
    #expect(MediaFrame.height(width: 320, ratio: .nan) == 160)
}

@Test("Buttons default to capsule, honor pill=false, and reserve a 44pt touch target")
func buttonMetricsAndShape() {
    let inline = ButtonMetrics(inline: true)
    #expect(inline.visibleHeight == 32)
    #expect(inline.horizontalInset == 12)
    #expect(inline.verticalInset == 6)
    #expect(ButtonMetrics.target == 44)
    #expect(ButtonMetrics.cornerRadius(pill: true, tokens: .light) == 999)
    #expect(ButtonMetrics.cornerRadius(pill: false, tokens: .light) == CGFloat(ThemeTokens.light.radiusMedium))
    #expect(MediaFrame.limit == 260)
}
