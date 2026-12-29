@testable import IntelligentUIComponents
import IntelligentUICore
import SwiftUI
import Testing

// Check the rendered position of identical glyphs, independent of exact font metrics.
@MainActor
private func ink<V: View>(_ view: V) throws -> (left: Int, rows: [Int]) {
    let content = view.frame(width: 240, height: 200, alignment: .topLeading)
        .background(Color.white).environment(\.colorScheme, .light)
    let renderer = ImageRenderer(content: content)
    renderer.scale = 1
    let image = try #require(renderer.cgImage)
    let context = try #require(CGContext(
        data: nil, width: image.width, height: image.height, bitsPerComponent: 8, bytesPerRow: image.width,
        space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue
    ))
    context.draw(image, in: CGRect(x: 0, y: 0, width: image.width, height: image.height))
    let pixels = try #require(context.data).assumingMemoryBound(to: UInt8.self)
    var left = image.width
    var rows = [Int]()
    var inLine = false
    for y in 0..<image.height {
        let x = (0..<image.width).first { pixels[y * image.width + $0] < 100 }
        if let x {
            left = min(left, x)
            if !inLine { rows.append(y) }
        }
        inLine = x != nil
    }
    return (left, rows)
}

private func labelStore(_ container: String, count: Int, props: [String: PropValue]) -> VirtualNodeStore {
    var store = VirtualNodeStore()
    var ops: [PatchOp] = [.createElement(id: 1, type: container), .moveNode(id: 1, parentId: 0, index: 0)]
    for (name, value) in props {
        ops.append(.setProp(id: 1, name: name, value: value))
    }
    for index in 0..<count {
        let id = 2 + index * 2
        ops += [
            .createElement(id: id, type: "text"), .moveNode(id: id, parentId: 1, index: index),
            .createText(id: id + 1, text: "MM"), .moveNode(id: id + 1, parentId: id, index: 0),
        ]
    }
    store.apply(ops, generation: 1)
    return store
}

@Test("Single-line alignment uses the available column width without expanding inline text")
@MainActor
func explicitTextAlignment() throws {
    func position(_ alignment: String, inRow: Bool = false) throws -> Int {
        var store = labelStore("col", count: 1, props: [:])
        store.apply([.setProp(id: 2, name: "textAlign", value: .string(alignment))], generation: 1)
        let view = PrimitiveNodeView(store: store, nodeId: 2, config: .init())
            .environment(\.iuiInsideRow, inRow)
        return try ink(view).left
    }
    #expect(try position("start") < 10)
    #expect(try (90...120).contains(position("center")))
    #expect(try (190...220).contains(position("end")))
    #expect(try position("end", inRow: true) < 10)
}

@Test("Stretched columns distribute all children and retain compact natural spacing outside a stretch row")
@MainActor
func columnJustification() throws {
    func positions(_ justify: String, stretched: Bool = true, count: Int = 3) throws -> [Int] {
        let store = labelStore("col", count: count, props: ["justify": .string(justify)])
        let view = PrimitiveNodeView(store: store, nodeId: 1, config: .init())
            .environment(\.iuiInsideStretchRow, stretched)
        let rows = try ink(view).rows
        try #require(rows.count == count)
        return rows
    }
    let top = try positions("start")
    let between = try positions("between")
    let around = try positions("around")
    let evenly = try positions("evenly")
    #expect(try positions("evenly", stretched: false) == top)
    #expect(try positions("end")[0] > 120)
    #expect(try positions("center")[0] > 60)
    #expect(between[0] == top[0])
    #expect(between[2] > 175)
    #expect(around[0] > between[0] && around[0] < evenly[0])
    for rows in [between, around, evenly] {
        #expect(abs(rows[0] + rows[2] - 2 * rows[1]) <= 2)
    }
    #expect(try positions("between", count: 2) == [between[0], between[2]])
    #expect(try positions("between", count: 1) == [top[0]])
}

@Test("Painted rows and columns use theme insets, clear layouts and explicit zero padding stay flush")
@MainActor
func layoutSurfaceInsets() throws {
    for tag in ["row", "col"] {
        for spacing in [AutoSpacingTokens.compact, .standard, .relaxed] {
            func left(_ surface: String, padding: String? = nil) throws -> Int {
                var props: [String: PropValue] = ["surface": .string(surface)]
                if let padding { props["padding"] = .string(padding) }
                let store = labelStore(tag, count: 1, props: props)
                let config = IntelligentUIRenderConfig(theme: .standard.withSpacing(spacing))
                return try ink(PrimitiveNodeView(store: store, nodeId: 1, config: config)).left
            }
            let base = try left("clear")
            #expect(try left("subtle") - base == Int(spacing.md))
            #expect(try left("elevated") - base == Int(spacing.md))
            #expect(try left("subtle", padding: "none") == base)
            #expect(try left("elevated", padding: "xs") - base == Int(spacing.xs))
        }
    }
}

@Test("Adaptive grids consume only live tracks and wrap narrow proposals synchronously")
func comparisonColumnCounts() {
    #expect(AdaptiveGrid.columns(count: 2, width: 361, minimum: 96, spacing: 12) == 2)
    #expect(AdaptiveGrid.columns(count: 3, width: 361, minimum: 96, spacing: 12) == 3)
    #expect(AdaptiveGrid.columns(count: 3, width: 280, minimum: 96, spacing: 12) == 2)
    #expect(AdaptiveGrid.columns(count: 1, width: 950, minimum: 148, spacing: 12) == 1)
    #expect(AdaptiveGrid.columns(count: 0, width: 320, minimum: 96, spacing: 12) == 0)
}

@Test("A long paragraph in a comparison column gets room to read while short figures remain paired")
@MainActor
func gridReadingMeasure() throws {
    var store = VirtualNodeStore()
    store.apply([.createElement(id:1,type:"grid"),.moveNode(id:1,parentId:0,index:0),
                 .createElement(id:2,type:"col"),.moveNode(id:2,parentId:1,index:0),
                 .setProp(id:2,name:"surface",value:.string("subtle")),
                 .createElement(id:3,type:"text"),.moveNode(id:3,parentId:2,index:0),
                 .createText(id:4,text:"3 人 × 60 元"),.moveNode(id:4,parentId:3,index:0)], generation:1)
    let el = try #require(store.element(for:1))
    let figure = GridPrimitiveView(store:store,element:el,config:.init())
    #expect(figure.minimumReadingWidth(preset:148) == 148)
    store.apply([.setText(id:4,text:"每位参与者先听同一段录音，再分别标记两次播放的先后顺序。主持人最后收回问卷。")],generation:1)
    let prose = GridPrimitiveView(store:store,element:el,config:.init())
    #expect(prose.minimumReadingWidth(preset:148) > 180)
}
