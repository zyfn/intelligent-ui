import CoreGraphics
import IntelligentUICore
import SwiftUI
import Testing
@testable import IntelligentUIComponents

@Test("Only a settled edit can accept a normalized response or reject an optimistic value")
func stableEditResponses() {
    var edit = OptimisticControlState<Double>(initialValue: 0.25)
    edit.applyLocalEdit(0.35)
    let early = edit.pendingGeneration
    edit.applyLocalEdit(0.45)
    let release = edit.pendingGeneration
    edit.syncFromSandbox(0.35)
    edit.settle(0.25, for: early)
    #expect(edit.value == 0.45)
    #expect(edit.hasPendingEvent)
    edit.syncFromSandbox(0.45)
    edit.settle(0.25, for: release)
    #expect(edit.value == 0.45)
    #expect(!edit.hasPendingEvent)
    edit.applyLocalEdit(0.41)
    edit.settle(0.40, for: edit.pendingGeneration)
    #expect(edit.value == 0.40)
    edit.applyLocalEdit(0.12)
    edit.settle(nil, for: edit.pendingGeneration)
    #expect(edit.value == 0.12)
    #expect(!edit.hasPendingEvent)
}

@Test("Fractional slider domains, directional intent and extreme endpoints retain their meaning")
func sliderReachability() {
    let element = VirtualElementNode(id: 2, type: "slider", props: ["min": .number(0), "max": .number(0.5)])
    let domain = SliderPrimitiveView.limits(element)
    #expect(domain.1 == 0.5)
    let point = SliderPrimitiveView.valueForLocationX(140, trackWidth: 280, min: 0, max: domain.1, step: 0.01)
    #expect(point == 0.25)
    #expect(SliderPrimitiveView.valueForLocationX(10, trackWidth: 280, min: 0, max: 0.5, step: 0.1, isRTL: true) == 0.5)
    #expect(SliderPrimitiveView.valueForLocationX(10, trackWidth: 280, min: -1e308, max: 1e308, step: nil) == -1e308)
    #expect(SliderPrimitiveView.normalizedFraction(for: 0, min: -1e308, max: 1e308) == 0.5)
    #expect(SliderPrimitiveView.axis(for: CGSize(width: 4, height: -28)) == .vertical)
    #expect(SliderPrimitiveView.axis(for: CGSize(width: -26, height: 3)) == .horizontal)
    #expect(SliderPrimitiveView.hitHeight >= 44)
    #expect(IntelligentUIStrings.chinese.sliderRange.contains("{min}"))
    #expect(IntelligentUIStrings.english.invalidInput == "Check this entry")
}
