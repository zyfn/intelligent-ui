import Charts
import IntelligentUICore
import SwiftUI

struct ChartPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) var cardDepth
    @Environment(\.colorScheme) var colorScheme
    @State var selectedX: String?
    @State var selectedPieAngle: Double?
    @State var chartWidth: CGFloat = 0
    @State var isExpanded = false

    enum ChartLayoutMode: Equatable, Sendable {
        case empty
        case pie
        case horizontalBar
        case scatterNumeric
        case scatterCategorical
        case dualAxis
        case vertical
    }

    var body: some View {
        Group {
            if cardDepth == 0 {
                chartCore(fullscreen: false)
                    .modifier(IUIElevatedCardChrome(tokens: config.tokens))
            } else {
                chartCore(fullscreen: false)
            }
        }
        .contextMenu {
            Button {
                isExpanded = true
            } label: {
                Label(config.strings.chartExpand, systemImage: "arrow.up.left.and.arrow.down.right")
            }
        }
        .sheet(isPresented: $isExpanded) {
            fullscreenSheet
        }
    }

    @ViewBuilder
    private var fullscreenSheet: some View {
        let seriesList = parseSeries()
        let titleText = seriesList.map(\.label).joined(separator: " · ")

        VStack(spacing: 0) {
            HStack(spacing: 10) {
                SwiftUI.Text(titleText.isEmpty ? config.strings.chartExpand : titleText)
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                    .lineLimit(1)
                Spacer(minLength: 8)
                Button {
                    isExpanded = false
                } label: {
                    Image(systemName: "xmark")
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .frame(width: 30, height: 30)
                        .background(config.tokens.cardSoftSurface.swiftUIColor, in: Circle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.chartClose)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 14)

            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(height: 0.5)

            ScrollView {
                chartCore(fullscreen: true)
                    .padding(18)
            }
        }
        .background(config.tokens.cardSurface.swiftUIColor.ignoresSafeArea())
        #if os(iOS)
        .presentationDetents([.large])
        .presentationDragIndicator(.visible)
        #else
        .frame(minWidth: 580, minHeight: 440)
        #endif
    }

    @ViewBuilder
    func chartCore(fullscreen: Bool) -> some View {
        let xAxis = element.props["xAxis"]?.stringValue ?? "x"
        let showValues = element.props["showValues"]?.boolValue ?? false
        let valuePrefix = element.props["valuePrefix"]?.stringValue ?? ""
        let valueSuffix = element.props["valueSuffix"]?.stringValue ?? ""
        let orientation = Self.resolvedOrientation(element.props["orientation"]?.stringValue)
        let isHorizontal = orientation == "horizontal"
        let stacked = element.props["stacked"]?.boolValue ?? false
        let seriesList = parseSeries()
        let points = parsePoints(xAxis: xAxis, seriesList: seriesList)
        let isPieOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "pie" }
        let isScatterOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "scatter" }
        let hasBarSeries = seriesList.contains { $0.type == "bar" }
        let isHorizontalBar = isHorizontal && hasBarSeries && !isPieOnly
        let multiBar = seriesList.filter { $0.type == "bar" }.count > 1
        let orderedX = orderedCategories(from: points)
        let categoryCount = orderedX.count
        let multiBarCrowded = multiBar && !stacked && categoryCount >= 5
        let hasAffix = !valuePrefix.isEmpty || !valueSuffix.isEmpty
        let barLabelStride: Int = {
            if categoryCount >= 10 && hasAffix { return 3 }
            if (multiBar && !stacked && categoryCount > 5) || categoryCount > 8 { return 2 }
            return 1
        }()
        let seriesExtremaIds = Self.extremaPointIds(in: points)
        let effectivePlotWidth = max(
            fullscreen ? 360 : 220,
            (chartWidth > 0 ? chartWidth : (fullscreen ? 460 : 310)) - 48
        )
        let xAxisPlan = Self.resolvedXAxisPlan(orderedX, plotWidth: effectivePlotWidth)
        let tightYDomain = stacked ? nil : Self.tightLineAreaDomain(seriesList: seriesList, points: points)
        let paletteColors = resolvedPalette()
        let dualConfig = (!isPieOnly && !isHorizontalBar && !isScatterOnly && !stacked)
            ? computeDualScale(seriesList: seriesList, points: points)
            : nil

        if points.isEmpty {
            SwiftUI.Text(config.strings.chartNoData)
                .font(.caption)
                .foregroundStyle(.secondary)
        } else if isPieOnly {
            pieDonutView(
                points: points,
                paletteColors: paletteColors,
                valuePrefix: valuePrefix,
                valueSuffix: valueSuffix,
                fullscreen: fullscreen
            )
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if !fullscreen && w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
        } else if isHorizontalBar {
            VStack(alignment: .leading, spacing: 10) {
                chartHeaderBar(
                    seriesList: seriesList,
                    points: points,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen,
                    forceShowLegend: seriesList.count > 1
                )
                horizontalBarChart(
                    xAxis: xAxis,
                    points: points,
                    orderedX: orderedX,
                    multiBar: multiBar,
                    stacked: stacked,
                    showValues: showValues,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen
                )
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        } else if isScatterOnly {
            VStack(alignment: .leading, spacing: 10) {
                chartHeaderBar(
                    seriesList: seriesList,
                    points: points,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen,
                    forceShowLegend: seriesList.count > 1
                )
                scatterChart(
                    xAxis: xAxis,
                    points: points,
                    orderedX: orderedX,
                    xAxisPlan: xAxisPlan,
                    showValues: showValues,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen
                )
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if !fullscreen && w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        } else if let dual = dualConfig {
            VStack(alignment: .leading, spacing: 10) {
                let leftItem = SeriesSpec(
                    id: dual.primary.id,
                    type: dual.primary.type,
                    dataKey: dual.primary.dataKey,
                    label: "\(dual.primary.label) (\(config.strings.chartLeftAxis))",
                    color: dual.primary.color,
                    axisHint: "left"
                )
                let rightItem = SeriesSpec(
                    id: dual.secondary.id,
                    type: dual.secondary.type,
                    dataKey: dual.secondary.dataKey,
                    label: "\(dual.secondary.label) (\(config.strings.chartRightAxis))",
                    color: dual.secondary.color,
                    axisHint: "right"
                )
                chartHeaderBar(
                    seriesList: [leftItem, rightItem],
                    points: points,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen,
                    forceShowLegend: true
                )
                dualAxisChart(
                    xAxis: xAxis,
                    points: points,
                    dual: dual,
                    xAxisPlan: xAxisPlan,
                    fullscreen: fullscreen
                )
                .chartXSelection(value: $selectedX)
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if !fullscreen && w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        } else {
            VStack(alignment: .leading, spacing: 10) {
                chartHeaderBar(
                    seriesList: seriesList,
                    points: points,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen,
                    forceShowLegend: seriesList.count > 1
                )
                verticalStandardChart(
                    xAxis: xAxis,
                    points: points,
                    seriesList: seriesList,
                    orderedX: orderedX,
                    multiBar: multiBar,
                    stacked: stacked,
                    multiBarCrowded: multiBarCrowded,
                    barLabelStride: barLabelStride,
                    showValues: showValues,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    seriesExtremaIds: seriesExtremaIds,
                    xAxisPlan: xAxisPlan,
                    tightYDomain: tightYDomain,
                    fullscreen: fullscreen
                )
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if !fullscreen && w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        }
    }

    @ViewBuilder
    private func chartHeaderBar(
        seriesList: [SeriesSpec],
        points: [DataPoint],
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool,
        forceShowLegend: Bool
    ) -> some View {
        let _ = fullscreen
        if forceShowLegend || selectedX != nil {
            HStack(alignment: .center, spacing: 8) {
                if forceShowLegend {
                    legendRow(seriesList: seriesList)
                }
                Spacer(minLength: 0)
                if let selectedX {
                    selectionSummaryBadge(
                        x: selectedX,
                        points: points.filter { $0.x == selectedX },
                        prefix: valuePrefix,
                        suffix: valueSuffix
                    )
                }
            }
        }
    }

    @ViewBuilder
    private func horizontalBarChart(
        xAxis: String,
        points: [DataPoint],
        orderedX: [String],
        multiBar: Bool,
        stacked: Bool,
        showValues: Bool,
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool
    ) -> some View {
        let chartHeight = Self.horizontalChartHeight(
            categoryCount: orderedX.count,
            multiBar: multiBar,
            stacked: stacked,
            fullscreen: fullscreen
        )
        let labelMaxWidth: CGFloat = fullscreen ? 160 : 104
        let stackedTotals = stacked ? Self.stackedCategoryTotals(points: points) : [:]
        let lastStackedIds = stacked ? Self.lastStackedPointIds(points: points) : Set<String>()

        Chart(points) { pt in
            if stacked {
                BarMark(
                    x: .value(pt.seriesLabel, pt.y),
                    y: .value(xAxis, pt.x),
                    stacking: .standard
                )
                .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.88 : 0.36))
                .cornerRadius(3)
                .annotation(position: .trailing, spacing: 5) {
                    if showValues, lastStackedIds.contains(pt.id), let total = stackedTotals[pt.x] {
                        valueAnnotationBadge(
                            "\(valuePrefix)\(formatAxisTick(total))\(valueSuffix)",
                            fontSize: 10
                        )
                    }
                }
            } else {
                BarMark(
                    x: .value(pt.seriesLabel, pt.y),
                    y: .value(xAxis, pt.x)
                )
                .position(by: .value("Series", multiBar ? pt.seriesId : "default"))
                .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.88 : 0.36))
                .cornerRadius(5)
                .annotation(position: .trailing, spacing: 5) {
                    if showValues && (!multiBar || selectedX == pt.x || orderedX.count <= 5) {
                        valueAnnotationBadge(
                            "\(valuePrefix)\(formatAxisTick(pt.y))\(valueSuffix)",
                            fontSize: 10
                        )
                    }
                }
            }
        }
        .chartLegend(.hidden)
        .chartYAxis {
            AxisMarks(position: .leading) { value in
                AxisValueLabel {
                    if let raw = value.as(String.self) {
                        SwiftUI.Text(raw)
                            .font(.system(size: fullscreen ? 12.5 : 11.5))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .lineLimit(1)
                            .truncationMode(.tail)
                            .frame(maxWidth: labelMaxWidth, alignment: .trailing)
                    }
                }
            }
        }
        .chartXAxis {
            AxisMarks(position: .bottom) { value in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                    .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                AxisValueLabel {
                    if let v = value.as(Double.self) {
                        SwiftUI.Text("\(valuePrefix)\(formatAxisTick(v))\(valueSuffix)")
                            .font(.system(size: 11))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                            .monospacedDigit()
                    }
                }
            }
        }
        .chartPlotStyle { plot in
            plot.padding(.trailing, showValues ? 38 : 8)
        }
        .chartYSelection(value: $selectedX)
        .frame(height: chartHeight)
    }

    @ViewBuilder
    private func scatterChart(
        xAxis: String,
        points: [DataPoint],
        orderedX: [String],
        xAxisPlan: XAxisLabelPlan,
        showValues: Bool,
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool
    ) -> some View {
        let numericReady = !points.isEmpty && points.allSatisfy { $0.numericX != nil }
        let height: CGFloat = fullscreen ? 360 : (xAxisPlan.angled && !numericReady ? 244 : 216)

        if numericReady {
            Chart(points) { pt in
                PointMark(
                    x: .value(xAxis, pt.numericX ?? 0),
                    y: .value(pt.seriesLabel, pt.y)
                )
                .foregroundStyle(pt.color.opacity(0.84))
                .symbolSize(fullscreen ? 64 : 46)
                .annotation(position: .top, spacing: 4) {
                    if showValues && points.count <= 10 {
                        valueAnnotationBadge(
                            "\(valuePrefix)\(formatAxisTick(pt.y))\(valueSuffix)",
                            fontSize: 9.5
                        )
                    }
                }
            }
            .chartLegend(.hidden)
            .chartXAxis {
                AxisMarks(position: .bottom) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                        .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                    AxisValueLabel {
                        if let v = value.as(Double.self) {
                            SwiftUI.Text(formatAxisTick(v))
                                .font(.system(size: 11))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                                .monospacedDigit()
                        }
                    }
                }
            }
            .chartYAxis {
                AxisMarks(position: .leading) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                        .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                    AxisValueLabel {
                        if let v = value.as(Double.self) {
                            SwiftUI.Text(formatAxisTick(v))
                                .font(.system(size: 11))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                                .monospacedDigit()
                        }
                    }
                }
            }
            .chartPlotStyle { $0.padding(.horizontal, 6) }
            .frame(height: height)
        } else {
            Chart(points) { pt in
                PointMark(
                    x: .value(xAxis, pt.x),
                    y: .value(pt.seriesLabel, pt.y)
                )
                .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.86 : 0.34))
                .symbolSize(selectedX == pt.x ? 78 : (fullscreen ? 64 : 48))
                .annotation(position: .top, spacing: 4) {
                    if showValues && (selectedX == pt.x || orderedX.count <= 8) {
                        valueAnnotationBadge(
                            "\(valuePrefix)\(formatAxisTick(pt.y))\(valueSuffix)",
                            fontSize: 9.5
                        )
                    }
                }
            }
            .chartLegend(.hidden)
            .chartYAxis {
                AxisMarks(position: .leading) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                        .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                    AxisValueLabel {
                        if let v = value.as(Double.self) {
                            SwiftUI.Text(formatAxisTick(v))
                                .font(.system(size: 11))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                                .monospacedDigit()
                        }
                    }
                }
            }
            .chartXAxis {
                categoricalXAxisMarks(plan: xAxisPlan, totalCategories: orderedX.count)
            }
            .chartPlotStyle { $0.padding(.horizontal, 6) }
            .chartXSelection(value: $selectedX)
            .frame(height: height)
        }
    }

    @ViewBuilder
    private func verticalStandardChart(
        xAxis: String,
        points: [DataPoint],
        seriesList: [SeriesSpec],
        orderedX: [String],
        multiBar: Bool,
        stacked: Bool,
        multiBarCrowded: Bool,
        barLabelStride: Int,
        showValues: Bool,
        valuePrefix: String,
        valueSuffix: String,
        seriesExtremaIds: Set<String>,
        xAxisPlan: XAxisLabelPlan,
        tightYDomain: ClosedRange<Double>?,
        fullscreen: Bool
    ) -> some View {
        let categoryCount = orderedX.count
        let height: CGFloat = fullscreen ? 360 : (xAxisPlan.angled ? 244 : 212)

        applyYScale(domain: tightYDomain) {
            Chart(points) { pt in
                switch pt.seriesType {
                case "bar":
                    if stacked {
                        BarMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y),
                            stacking: .standard
                        )
                        .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.88 : 0.36))
                        .cornerRadius(3)
                    } else {
                        BarMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y)
                        )
                        .position(by: .value("Series", multiBar ? pt.seriesId : "default"))
                        .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.88 : 0.36))
                        .cornerRadius(5)
                        .annotation(position: .top, spacing: 4) {
                            if showValues && (selectedX == pt.x || (!multiBarCrowded && pt.pointIndex % barLabelStride == 0)) {
                                valueAnnotationBadge(
                                    "\(valuePrefix)\(formatAxisTick(pt.y))\(valueSuffix)",
                                    fontSize: (multiBar || categoryCount >= 10) ? 9.5 : 10.5
                                )
                            }
                        }
                    }
                case "scatter":
                    PointMark(
                        x: .value(xAxis, pt.x),
                        y: .value(pt.seriesLabel, pt.y)
                    )
                    .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.86 : 0.36))
                    .symbolSize(selectedX == pt.x ? 74 : 46)
                case "area":
                    if stacked {
                        AreaMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y),
                            series: .value("Series", pt.seriesId),
                            stacking: .standard
                        )
                        .foregroundStyle(pt.color.opacity(0.32))
                        .interpolationMethod(.catmullRom)
                    } else {
                        AreaMark(
                            x: .value(xAxis, pt.x),
                            yStart: .value("Base", tightYDomain?.lowerBound ?? 0),
                            yEnd: .value(pt.seriesLabel, pt.y),
                            series: .value("Series", pt.seriesId)
                        )
                        .foregroundStyle(pt.color.opacity(0.18))
                        .interpolationMethod(.catmullRom)
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y),
                            series: .value("Series", pt.seriesId)
                        )
                        .foregroundStyle(pt.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.catmullRom)
                        if showValues || selectedX == pt.x {
                            let isExtremum = seriesExtremaIds.contains(pt.id)
                            let showPointLabel = showValues && (selectedX == pt.x || isExtremum || (orderedX.count <= 6 && pt.pointIndex % 2 == 0))
                            PointMark(
                                x: .value(xAxis, pt.x),
                                y: .value(pt.seriesLabel, pt.y)
                            )
                            .foregroundStyle(pt.color)
                            .symbolSize(selectedX == pt.x ? 56 : (isExtremum ? 34 : 22))
                            .annotation(position: .top, spacing: 5) {
                                if showPointLabel {
                                    valueAnnotationBadge(
                                        "\(valuePrefix)\(formatAxisTick(pt.y, precise: tightYDomain != nil))\(valueSuffix)",
                                        fontSize: 10
                                    )
                                }
                            }
                        }
                    }
                default:
                    LineMark(
                        x: .value(xAxis, pt.x),
                        y: .value(pt.seriesLabel, pt.y),
                        series: .value("Series", pt.seriesId)
                    )
                    .foregroundStyle(pt.color)
                    .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.catmullRom)
                    let isExtremum = seriesExtremaIds.contains(pt.id)
                    let showLineLabel = showValues && (
                        selectedX == pt.x
                        || (seriesList.count == 1 && (orderedX.count <= 6 || isExtremum))
                    )
                    PointMark(
                        x: .value(xAxis, pt.x),
                        y: .value(pt.seriesLabel, pt.y)
                    )
                    .foregroundStyle(pt.color)
                    .symbolSize(selectedX == pt.x ? 56 : 26)
                    .annotation(position: .top, spacing: 5) {
                        if showLineLabel {
                            valueAnnotationBadge(
                                "\(valuePrefix)\(formatAxisTick(pt.y, precise: tightYDomain != nil))\(valueSuffix)",
                                fontSize: 10
                            )
                        }
                    }
                }
            }
            .chartLegend(.hidden)
            .chartYAxis {
                AxisMarks(position: .leading) { value in
                    AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                        .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                    AxisValueLabel {
                        if let v = value.as(Double.self) {
                            SwiftUI.Text(formatAxisTick(v, precise: tightYDomain != nil))
                                .font(.system(size: 11))
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                                .monospacedDigit()
                        }
                    }
                }
            }
            .chartXAxis {
                categoricalXAxisMarks(plan: xAxisPlan, totalCategories: categoryCount)
            }
            .chartPlotStyle { plot in
                plot.padding(.horizontal, 6)
            }
            .chartXSelection(value: $selectedX)
            .frame(height: height)
        }
    }

    nonisolated static func resolvedOrientation(_ raw: String?) -> String {
        raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == "horizontal"
            ? "horizontal"
            : "vertical"
    }

    nonisolated static func horizontalChartHeight(
        categoryCount: Int,
        multiBar: Bool,
        stacked: Bool,
        fullscreen: Bool
    ) -> CGFloat {
        let perRow: CGFloat = (multiBar && !stacked) ? 44 : 36
        let minH: CGFloat = fullscreen ? 260 : 168
        let maxH: CGFloat = fullscreen ? 560 : 420
        return min(maxH, max(minH, CGFloat(max(1, categoryCount)) * perRow + 36))
    }

    nonisolated static func resolvedLayoutMode(
        seriesTypes: [String],
        orientation: String?,
        stacked: Bool,
        hasPoints: Bool,
        allNumericX: Bool
    ) -> ChartLayoutMode {
        guard hasPoints, !seriesTypes.isEmpty else { return .empty }
        if seriesTypes.allSatisfy({ $0 == "pie" }) { return .pie }
        if resolvedOrientation(orientation) == "horizontal", seriesTypes.contains("bar") {
            return .horizontalBar
        }
        if seriesTypes.allSatisfy({ $0 == "scatter" }) {
            return allNumericX ? .scatterNumeric : .scatterCategorical
        }
        _ = stacked
        return .vertical
    }

    nonisolated static func stackedCategoryTotals(points: [DataPoint]) -> [String: Double] {
        var totals: [String: Double] = [:]
        for pt in points where pt.y.isFinite {
            totals[pt.x, default: 0] += pt.y
        }
        return totals
    }

    nonisolated static func lastStackedPointIds(points: [DataPoint]) -> Set<String> {
        var lastPositive: [String: String] = [:]
        var lastAny: [String: String] = [:]
        for pt in points {
            lastAny[pt.x] = pt.id
            if pt.y > 0 {
                lastPositive[pt.x] = pt.id
            }
        }
        var result = Set<String>()
        for (cat, fallbackId) in lastAny {
            result.insert(lastPositive[cat] ?? fallbackId)
        }
        return result
    }
}
