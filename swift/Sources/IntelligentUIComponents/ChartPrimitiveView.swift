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
    @State private var datasetCache = DatasetCache()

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
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("iui.chart")
        .accessibilityAction(named: Text(config.strings.chartValues)) { isExpanded = true }
        .contextMenu {
            Button {
                isExpanded = true
            } label: {
                Label(config.strings.chartValues, systemImage: "tablecells")
            }
        }
        .sheet(isPresented: $isExpanded) {
            fullscreenSheet
        }
    }

    @ViewBuilder
    private var fullscreenSheet: some View {
        let model = datasetCache.resolve(self)
        let seriesList = model.series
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
                        .frame(width: 44, height: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(config.strings.chartClose)
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 8)

            Rectangle()
                .fill(config.tokens.separatorColor.swiftUIColor)
                .frame(height: 0.5)

            ScrollView {
                VStack(alignment: .leading, spacing: 26) {
                    chartCore(fullscreen: true)
                    if !model.series.isEmpty && !model.rows.isEmpty {
                        ChartValuesTable(model: model, prefix: element.props["valuePrefix"]?.stringValue ?? "",
                                         suffix: element.props["valueSuffix"]?.stringValue ?? "", config: config)
                    }
                }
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
        let model = datasetCache.resolve(self)
        let xAxis = model.axis
        let showValues = element.props["showValueLabels"]?.boolValue ?? false
        let valuePrefix = element.props["valuePrefix"]?.stringValue ?? ""
        let valueSuffix = element.props["valueSuffix"]?.stringValue ?? ""
        let layout = Self.resolvedLayout(element.props["layout"]?.stringValue)
        let isHorizontal = layout == "horizontal"
        let stacked = element.props["stacked"]?.boolValue ?? false
        let seriesList = model.series
        let points = model.points
        let isPieOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "pie" }
        let isScatterOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "scatter" }
        let isBarOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "bar" }
        let isHorizontalBar = isHorizontal && isBarOnly
        let multiBar = seriesList.filter { $0.type == "bar" }.count > 1
        let orderedX = model.categories
        let categoryCount = orderedX.count
        let multiBarCrowded = multiBar && !stacked && categoryCount >= 5
        let hasAffix = !valuePrefix.isEmpty || !valueSuffix.isEmpty
        let barLabelStride: Int = {
            if categoryCount >= 10 && hasAffix { return 3 }
            if (multiBar && !stacked && categoryCount > 5) || categoryCount > 8 { return 2 }
            return 1
        }()
        let seriesExtremaIds = model.extrema
        let effectivePlotWidth = max(
            fullscreen ? 360 : 220,
            (chartWidth > 0 ? chartWidth : (fullscreen ? 460 : 310)) - 48
        )
        let xAxisPlan = Self.resolvedXAxisPlan(orderedX, plotWidth: effectivePlotWidth)
        let tightYDomain = stacked ? nil : model.domain
        let paletteColors = resolvedPalette()
        let dualConfig = (!isPieOnly && !isHorizontalBar && !isScatterOnly && !stacked)
            ? model.dual
            : nil

        if points.isEmpty {
            SwiftUI.Text(config.strings.chartNoData)
                .font(.caption)
                .foregroundStyle(.secondary)
        } else if isPieOnly {
            VStack(alignment: .leading, spacing: 10) {
                if !fullscreen && seriesList.count > 1 { legendRow(seriesList: seriesList) }
                pieDonutView(
                    points: points,
                    paletteColors: paletteColors,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
                    fullscreen: fullscreen
                )
            }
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
                    model: model,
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
                    model: model,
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
                    model: model,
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
                    showValues: showValues,
                    valuePrefix: valuePrefix,
                    valueSuffix: valueSuffix,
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
                    model: model,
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
        model: Dataset,
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool,
        forceShowLegend: Bool
    ) -> some View {
        let selection = selectedX.map { model.selected(at: $0) } ?? []
        let labels = Group {
            if let selectedX, !selection.isEmpty {
                selectionSummaryBadge(
                    x: selectedX, points: selection,
                    prefix: valuePrefix, suffix: valueSuffix
                )
            } else if forceShowLegend || !fullscreen {
                legendRow(seriesList: seriesList)
            }
        }
        labels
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
                .annotation(position: pt.y < 0 ? .leading : .trailing, spacing: 5) {
                    if showValues, lastStackedIds.contains(pt.id), let total = stackedTotals[pt.x] {
                        valueAnnotationBadge(
                            dataLabel(total, prefix: valuePrefix, suffix: valueSuffix),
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
                .annotation(position: pt.y < 0 ? .leading : .trailing, spacing: 5) {
                    if showValues && (!multiBar || selectedX == pt.x || orderedX.count <= 5) {
                        valueAnnotationBadge(
                            dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix),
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
                        SwiftUI.Text(dataLabel(v, prefix: valuePrefix, suffix: valueSuffix))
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
                            dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix),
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
                            dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix),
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
        let stackedTotals = stacked ? Self.stackedCategoryTotals(points: points) : [:]
        let lastStackedIds = stacked ? Self.lastStackedPointIds(points: points) : Set<String>()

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
                        .annotation(position: pt.y < 0 ? .bottom : .top, spacing: 4) {
                            if showValues, lastStackedIds.contains(pt.id), let total = stackedTotals[pt.x],
                               (selectedX == pt.x || pt.pointIndex % barLabelStride == 0) {
                                valueAnnotationBadge(
                                    dataLabel(total, prefix: valuePrefix, suffix: valueSuffix),
                                    fontSize: categoryCount >= 10 ? 9.5 : 10.5
                                )
                            }
                        }
                    } else {
                        BarMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y)
                        )
                        .position(by: .value("Series", multiBar ? pt.seriesId : "default"))
                        .foregroundStyle(pt.color.opacity(selectedX == nil || selectedX == pt.x ? 0.88 : 0.36))
                        .cornerRadius(5)
                        .annotation(position: pt.y < 0 ? .bottom : .top, spacing: 4) {
                            if showValues && (selectedX == pt.x || (!multiBarCrowded && pt.pointIndex % barLabelStride == 0)) {
                                valueAnnotationBadge(
                                    dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix),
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
                            series: .value("Series", pt.plotGroup),
                            stacking: .standard
                        )
                        .foregroundStyle(pt.color.opacity(0.32))
                        .interpolationMethod(.monotone)
                    } else {
                        AreaMark(
                            x: .value(xAxis, pt.x),
                            yStart: .value("Base", tightYDomain?.lowerBound ?? 0),
                            yEnd: .value(pt.seriesLabel, pt.y),
                            series: .value("Series", pt.plotGroup)
                        )
                        .foregroundStyle(pt.color.opacity(0.18))
                        .interpolationMethod(.monotone)
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(pt.seriesLabel, pt.y),
                            series: .value("Series", pt.plotGroup)
                        )
                        .foregroundStyle(pt.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.2, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.monotone)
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
                                        dataLabel(pt.y, precise: tightYDomain != nil, prefix: valuePrefix, suffix: valueSuffix),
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
                        series: .value("Series", pt.plotGroup)
                    )
                    .foregroundStyle(pt.color)
                    .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.monotone)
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
                                dataLabel(pt.y, precise: tightYDomain != nil, prefix: valuePrefix, suffix: valueSuffix),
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
            .chartXScale(domain: orderedX)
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

    nonisolated static func resolvedLayout(_ raw: String?) -> String {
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
        layout: String?,
        stacked: Bool,
        hasPoints: Bool,
        allNumericX: Bool
    ) -> ChartLayoutMode {
        guard hasPoints, !seriesTypes.isEmpty else { return .empty }
        if seriesTypes.allSatisfy({ $0 == "pie" }) { return .pie }
        if resolvedLayout(layout) == "horizontal", seriesTypes.allSatisfy({ $0 == "bar" }) {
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
