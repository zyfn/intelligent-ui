import Foundation
import IntelligentUICore
import SwiftUI
import Testing
@testable import IntelligentUIComponents

@Test("A missing observation breaks a line instead of inventing a zero, and small losses remain visible")
@MainActor
func chartContinuityAndPrecision() {
    let element = VirtualElementNode(id: 3, type: "chart", props: [
        "series": .array([.object(["type":.string("line"), "dataKey":.string("v")])]),
        "data": .array([.object(["v":.number(3)]), .object(["v":.number(2)]), .object([:]),
                       .object(["v":.number(-0.03)]), .object(["v":.number(0)])])
    ])
    let view = ChartPrimitiveView(element:element, config:.init())
    let samples = view.parsePoints(xAxis:"x", seriesList:view.parseSeries())
    #expect(samples.map(\.runStart) == [0,0,3,3])
    #expect(samples.map(\.pointIndex) == [0,1,3,4])
    #expect(view.orderedCategories(from: samples, includingMissing: "x") == ["0","1","2","3","4"])
    #expect(view.dataLabel(-74.5, prefix: "¥", suffix: "") == "−¥74.50")
    #expect(view.dataLabel(-0.002, prefix: "", suffix: "%") == "−0.002%")
    #expect(view.formatAxisTick(-0.03) == "-0.03")
    #expect(view.formatAxisTick(0.000031) != "0")
    #expect(view.formatAxisTick(74.50) == "74.5")
}

@Test("Light and dark data colors match the cross-platform preset")
func documentedPalettes() throws {
    let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
        .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    let data = try Data(contentsOf: root.appendingPathComponent("spec/schema/theme-tokens.schema.json"))
    struct Schema: Decodable {
        struct Preset: Decodable { let chartPalette: [String] }
        struct Presets: Decodable { let light: Preset; let dark: Preset }
        let presets: Presets
    }
    let doc = try JSONDecoder().decode(Schema.self, from:data)
    for (preset, theme) in [(doc.presets.light,ThemeTokens.light),(doc.presets.dark,ThemeTokens.dark)] {
        let hex = theme.chartPalette.map { c in
            String(format:"#%02X%02X%02X", Int((c.r*255).rounded()), Int((c.g*255).rounded()), Int((c.b*255).rounded()))
        }
        #expect(hex == preset.chartPalette)
    }
}
