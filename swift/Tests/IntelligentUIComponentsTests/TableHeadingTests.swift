import CoreGraphics
import IntelligentUICore
import Testing
@testable import IntelligentUIComponents

@Test("Keep row headings visible only while enough width remains to read the values")
@MainActor
func pinnedTableColumns() {
    #expect(TablePrimitiveView.shouldPinFirstColumn(columnCount: 6, width: 60, inset: 13, container: 280))
    #expect(!TablePrimitiveView.shouldPinFirstColumn(columnCount: 6, width: 156, inset: 13, container: 280))
    #expect(!TablePrimitiveView.shouldPinFirstColumn(columnCount: 2, width: 55, inset: 13, container: 350))
    #expect(TablePrimitiveView.isAtomicCell("06:08 → 07:38"))
    #expect(TablePrimitiveView.isAtomicCell("−8.4%"))
    #expect(TablePrimitiveView.isAtomicCell("¥1,280/晚"))

    let labels = ["公司","价格","时段","订单号","购票人"]
    let cols = labels.map { TablePrimitiveView.TableCol(id: $0, key: $0, label: $0, align: .leading, textAlign: .leading) }
    let pair = "06:08 → 07:38"
    let rows: [PropValue] = [.object(["时段":.string(pair),"价格":.string("¥1,280/晚")])]
    let plan = TablePrimitiveView.computeLayoutPlan(columns: cols, rows: rows, containerWidth: 280, captionSize: 21)
    let needed = TablePrimitiveView.measureTextWidth(pair, fontSize: 21, bold: false, monospacedDigits: true)
    #expect(plan.needsHorizontalScroll)
    #expect((plan.scrollWidths["时段"] ?? 0) >= needed + 4)
}

@Test("Extra card wrappers give a single table its own surface")
@MainActor
func tableOwnsSurface() throws {
    var store = VirtualNodeStore()
    store.apply([.createElement(id: 1, type: "card"), .createElement(id: 2, type: "table"),
                 .moveNode(id: 1, parentId: 0, index: 0), .moveNode(id: 2, parentId: 1, index: 0)], generation: 1)
    let parent = try #require(store.element(for: 1))
    #expect(CardPrimitiveView.isRedundantWrapperCard(element: parent, store: store))
}

@Test("Narrow tables fit the first and last groups without taking width from atomic cells")
@MainActor
func fullWidthColumnEdges() {
    let floors: [CGFloat] = [78,78,50,60,60]
    let widths = TablePrimitiveView.alignedEdges(preferred: [90,90,54,72,68], floors: floors, span: 216, spacing: 8)
    #expect(widths.prefix(2).reduce(0, +) + 16 == 216)
    #expect(widths.suffix(3).reduce(0, +) + 24 == 216)
    #expect(zip(widths, floors).allSatisfy { $0 >= $1 })
    let wide: [CGFloat] = [260,80,80,80]
    #expect(TablePrimitiveView.alignedEdges(preferred: wide, floors: wide, span: 200, spacing: 8)[0] == 260)
}

@Test("Wide tables fade only when columns remain beyond the trailing edge in either direction")
func tableOverflowEdges() {
    let widths: [CGFloat] = [42, 94, 94, 48, 70, 62]
    let width = widths.reduce(0, +) + CGFloat(widths.count - 1) * 8 + 18
    let viewport: CGFloat = 280
    for rtl in [false, true] {
        func hasMore(_ offset: CGFloat) -> Bool {
            let origin = rtl ? viewport - width + offset : -offset
            return TableScrollEdge.hasMore(frame: CGRect(x: origin, y: 0, width: width, height: 100),
                                           viewport: viewport, rtl: rtl)
        }
        #expect(hasMore(0))
        #expect(hasMore(92))
        #expect(hasMore(186))
        #expect(!hasMore(187.5))
        #expect(!hasMore(188))
        #expect(!hasMore(200))
        #expect(!TableScrollEdge.hasMore(frame: CGRect(x: 0, y: 0, width: viewport, height: 100),
                                         viewport: viewport, rtl: rtl))
    }
}
