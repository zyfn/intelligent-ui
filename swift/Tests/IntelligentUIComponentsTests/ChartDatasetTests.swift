import Dispatch
import Foundation
import IntelligentUICore
import Testing
@testable import IntelligentUIComponents

private func observations(_ count: Int) -> VirtualElementNode {
    let rows: [PropValue] = (0..<count).map { i in
        .object(["day": .string("day-\(i)"), "a": .number(Double(i)),
                 "b": i.isMultiple(of: 4) ? .null : .number(2.25 - Double(i))])
    }
    return VirtualElementNode(id: 22, type: "chart", props: [
        "data": .array(rows), "xAxis": .string("day"),
        "series": .array(["a", "b"].map { .object(["dataKey": .string($0), "type": .string("line")]) }),
    ])
}

@Test("Selection reuses a local dataset and invalidates for changed values, keys and palette")
@MainActor
func chartDatasetLifetime() {
    let cache = ChartPrimitiveView.DatasetCache()
    var data = observations(5)
    func read(_ theme: ThemeTokens = .light) -> ChartPrimitiveView.Dataset {
        cache.resolve(ChartPrimitiveView(element: data, config: .init(tokens: theme)))
    }
    weak var earlier: ChartPrimitiveView.Dataset?
    do {
        let base = read()
        earlier = base
        #expect(base === read())
        #expect(base.categories.count == 5)
        #expect(base.selected(at: "day-0").map(\.y) == [0])
        #expect(base.selected(at: "day-3").map(\.y) == [3, -0.75])
        #expect(base.selected(at: "missing").isEmpty)
        #expect(base.extrema.count == 4)
        let dark = read(.dark)
        #expect(dark !== base)
        #expect(dark.series.first?.color != base.series.first?.color)
    }
    #expect(earlier == nil)
    let old = read()
    data.props["data"] = .array([.object(["day": .string("day-3"), "a": .number(82)])])
    let fresh = read()
    #expect(fresh !== old)
    #expect(fresh.selected(at: "day-3").map(\.y) == [82])
    data.props["xAxis"] = .string("a")
    #expect(read().categories == ["82"])
    data.props["series"] = .array([.object(["dataKey": .string("b")])])
    #expect(read().points.isEmpty)
}

@Test("Measure 120 selections over two daily series, including gaps")
@MainActor
func measureChartScrubbing() {
    guard ProcessInfo.processInfo.environment["IUI_MEASURE_CHART"] == "1" else { return }
    let view = ChartPrimitiveView(element: observations(365), config: .init())
    let cache = ChartPrimitiveView.DatasetCache()
    let first = cache.resolve(view)
    var rebuilt = [UInt64]()
    var reused = [UInt64]()
    var total = 0.0
    for i in 0..<135 {
        let key = "day-\(i * 23 % 365)"
        let start = DispatchTime.now().uptimeNanoseconds
        let series = view.parseSeries()
        let points = view.parsePoints(xAxis: "day", seriesList: series)
        let categories = view.orderedCategories(from: points, includingMissing: "day")
        let ids = ChartPrimitiveView.extremaPointIds(in: points)
        let domain = ChartPrimitiveView.tightLineAreaDomain(seriesList: series, points: points)
        let dual = view.computeDualScale(seriesList: series, points: points)
        let selection = points.filter { $0.x == key }
        let end = DispatchTime.now().uptimeNanoseconds
        let cached = cache.resolve(view)
        let selected = cached.selected(at: key)
        let done = DispatchTime.now().uptimeNanoseconds
        #expect(cached === first)
        #expect(ids == cached.extrema && categories == cached.categories && domain == cached.domain)
        #expect(dual?.primaryCeil == cached.dual?.primaryCeil)
        #expect(selected.map(\.id) == selection.map(\.id))
        total += selected.reduce(0) { $0 + $1.y }
        if i >= 15 { rebuilt.append(end-start); reused.append(done-end) }
    }
    #expect(rebuilt.count == 120 && reused.count == 120)
    for (strategy, times) in [("rebuild", rebuilt), ("reuse", reused)] {
        let samples = times.sorted()
        let p50 = Double(samples[59]) / 1000
        let p95 = Double(samples[113]) / 1000
        print("chart-lookup-us strategy=\(strategy) count=\(times.count) p50=\(p50) p95=\(p95) sum=\(total)")
    }
}

@Test("The native chart sheet preserves missing periods, zero, signs and the original source precision")
@MainActor
func inspectChartRows() {
    let model = ChartPrimitiveView.Dataset(ChartPrimitiveView(element: observations(43), config: .init()))
    func page(_ i: Int) -> ChartValuesTable.Page {
        ChartValuesTable.makePage(model, page: i, strings: .english, prefix: "¥", suffix: "")
    }
    let first = page(-1)
    #expect(first.range == 0..<20)
    #expect(first.hasMissing)
    let rows = first.element.props["rows"]?.arrayValue ?? []
    #expect(rows[0].objectValue?["y0"] == .string("¥0"))
    #expect(rows[0].objectValue?["y1"] == .string("—"))
    #expect(rows[3].objectValue?["y1"] == .string("−¥0.75"))
    #expect(page(1).range == 20..<40)
    let last = page(Int.max)
    #expect(last.range == 40..<43)
    #expect(last.element.props["rows"]?.arrayValue?.last?.objectValue?["x"] == .string("day-42"))
    #expect(ChartValuesTable.format(.number(-74.5), prefix: "¥", suffix: "") == "−¥74.50")
    #expect(ChartValuesTable.format(.number(1.000025), prefix: "", suffix: "%") == "1.000025%")
    #expect(ChartValuesTable.format(.number(2e15), prefix: "", suffix: "") == "2000000000000000")
    #expect(ChartValuesTable.format(.number(.infinity), prefix: "", suffix: "") == nil)
}

@Test("DatasetCache invalidates when non-palette surface colors change (e.g. cardSurface contrast)")
@MainActor
func chartDatasetInvalidatesOnSurfaceColorChange() {
    let cache = ChartPrimitiveView.DatasetCache()
    let el = observations(3)
    let lightTokens = ThemeTokens.light
    let tweaked = ThemeTokens(
        cardSurface: SemanticRGBA(r: 0.1, g: 0.1, b: 0.12),
        chartPalette: lightTokens.chartPalette
    )
    let d1 = cache.resolve(ChartPrimitiveView(element: el, config: .init(tokens: lightTokens)))
    let d2 = cache.resolve(ChartPrimitiveView(element: el, config: .init(tokens: tweaked)))
    #expect(d1 !== d2)
}
