import CoreGraphics
import Testing
@testable import IntelligentUIComponents

@Test("Centered captions fit their own shape without moving unrelated axis labels")
func labelGuides() {
    var guides = LabelGuides()
    guides.register(CGRect(x: 0, y: 0, width: 310, height: 128))
    guides.register(CGRect(x: 6, y: 12, width: 120, height: 100))
    #expect(guides.measure(at: CGPoint(x: 66, y: 76), fontSize: 13) == 105.05)
    #expect(guides.measure(at: CGPoint(x: 77, y: 76), fontSize: 13) == nil)
    #expect(guides.measure(at: CGPoint(x: 66, y: 120), fontSize: 13) == nil)
    for _ in 0..<32 { guides.register(CGRect(x: 200, y: 12, width: 120, height: 100)) }
    #expect(guides.measure(at: CGPoint(x: 66, y: 76), fontSize: 13) == nil)
}
