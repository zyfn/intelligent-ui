import Charts
import IntelligentUICore
import SwiftUI

struct ChartPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth
    @Environment(\.colorScheme) private var colorScheme
    @State private var selectedX: String?
    @State private var selectedPieAngle: Double?
    @State private var chartWidth: CGFloat = 0

    private struct SeriesSpec: Identifiable {
        let id: String
        let type: String
        let dataKey: String
        let label: String
        let color: Color
        let axisHint: String?
    }

    private struct DataPoint: Identifiable {
        let id: String
        let pointIndex: Int
        let x: String
        let y: Double
        let seriesId: String
        let seriesLabel: String
        let seriesType: String
        let color: Color
    }

    private struct DualScaleConfig {
        let primary: SeriesSpec
        let secondary: SeriesSpec
        let primaryCeil: Double
        let secondaryCeil: Double
        let primaryTicks: [Double]
    }

    var body: some View {
        if cardDepth == 0 {
            chartCore
                .modifier(IUIElevatedCardChrome(tokens: config.tokens))
        } else {
            chartCore
        }
    }

    @ViewBuilder
    private var chartCore: some View {
        let xAxis = element.props["xAxis"]?.stringValue ?? "x"
        let showValues = element.props["showValues"]?.boolValue ?? false
        let valuePrefix = element.props["valuePrefix"]?.stringValue ?? ""
        let valueSuffix = element.props["valueSuffix"]?.stringValue ?? ""
        let seriesList = parseSeries()
        let points = parsePoints(xAxis: xAxis, seriesList: seriesList)
        let isPieOnly = !seriesList.isEmpty && seriesList.allSatisfy { $0.type == "pie" }
        let multiBar = seriesList.filter { $0.type == "bar" }.count > 1
        let orderedX = orderedCategories(from: points)
        let categoryCount = orderedX.count
        let multiBarCrowded = multiBar && categoryCount >= 5
        let hasAffix = !valuePrefix.isEmpty || !valueSuffix.isEmpty
        let barLabelStride: Int = {
            if categoryCount >= 10 && hasAffix { return 3 }
            if (multiBar && categoryCount > 5) || categoryCount > 8 { return 2 }
            return 1
        }()
        let seriesExtremaIds = Self.extremaPointIds(in: points)
        let effectivePlotWidth = max(220, (chartWidth > 0 ? chartWidth : 310) - 48)
        let xAxisPlan = Self.resolvedXAxisPlan(orderedX, plotWidth: effectivePlotWidth)
        let tightYDomain = Self.tightLineAreaDomain(seriesList: seriesList, points: points)
        let paletteColors = resolvedPalette()

        if points.isEmpty {
            SwiftUI.Text(config.strings.chartNoData)
                .font(.caption)
                .foregroundStyle(.secondary)
        } else if isPieOnly {
            pieDonutView(
                points: points,
                paletteColors: paletteColors,
                valuePrefix: valuePrefix,
                valueSuffix: valueSuffix
            )
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
        } else if let dual = computeDualScale(seriesList: seriesList, points: points) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(alignment: .top) {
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
                    legendRow(seriesList: [leftItem, rightItem])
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
                dualAxisChart(xAxis: xAxis, points: points, dual: dual, xAxisPlan: xAxisPlan)
                    .chartXSelection(value: $selectedX)
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        } else {
            VStack(alignment: .leading, spacing: 10) {
                if seriesList.count > 1 || selectedX != nil {
                    HStack(alignment: .top) {
                        if seriesList.count > 1 {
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
                applyYScale(domain: tightYDomain) {
                    Chart(points) { pt in
                        switch pt.seriesType {
                        case "bar":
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
                        case "area":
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
                    .frame(height: xAxisPlan.angled ? 244 : 212)
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { w in
                if w.isFinite && w > 0 && abs(w - chartWidth) > 0.5 {
                    chartWidth = w
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel(chartAccessibilitySummary(seriesList: seriesList, pointCount: orderedX.count))
        }
    }

    private func chartAccessibilitySummary(seriesList: [SeriesSpec], pointCount: Int) -> String {
        let labels = seriesList.map(\.label).joined(separator: ", ")
        return labels.isEmpty ? "Chart (\(pointCount) points)" : "Chart: \(labels) (\(pointCount) points)"
    }

    private func valueAnnotationBadge(_ text: String, fontSize: CGFloat) -> some View {
        SwiftUI.Text(text)
            .font(.system(size: fontSize, weight: .medium))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
            .monospacedDigit()
            .lineLimit(1)
            .padding(.horizontal, 4)
            .padding(.vertical, 1)
            .background(config.tokens.cardSurface.swiftUIColor.opacity(0.88), in: Capsule())
    }

    private static func extremaPointIds(in points: [DataPoint]) -> Set<String> {
        var ids = Set<String>()
        let grouped = Dictionary(grouping: points, by: \.seriesId)
        for (_, pts) in grouped {
            if let maxPt = pts.max(by: { $0.y < $1.y }) { ids.insert(maxPt.id) }
            if let minPt = pts.min(by: { $0.y < $1.y }) { ids.insert(minPt.id) }
        }
        return ids
    }

    @ViewBuilder
    private func applyYScale<Content: View>(domain: ClosedRange<Double>?, @ViewBuilder _ content: () -> Content) -> some View {
        if let domain {
            content().chartYScale(domain: domain)
        } else {
            content()
        }
    }

    @ViewBuilder
    private func pieDonutView(
        points: [DataPoint],
        paletteColors: [Color],
        valuePrefix: String,
        valueSuffix: String
    ) -> some View {
        let positivePoints = points.filter { $0.y > 0 }
        let total = positivePoints.reduce(0.0) { $0 + $1.y }
        if positivePoints.isEmpty || total <= 0 {
            SwiftUI.Text(config.strings.chartNoData)
                .font(.caption)
                .foregroundStyle(.secondary)
        } else {
            pieDonutContent(
                positivePoints: positivePoints,
                total: total,
                paletteColors: paletteColors,
                valuePrefix: valuePrefix,
                valueSuffix: valueSuffix
            )
        }
    }

    @ViewBuilder
    private func pieDonutContent(
        positivePoints: [DataPoint],
        total: Double,
        paletteColors: [Color],
        valuePrefix: String,
        valueSuffix: String
    ) -> some View {
        let selectedIndex = resolvedPieSelectionIndex(points: positivePoints, total: total)
        let focusedIndex = selectedIndex ?? positivePoints.indices.max(by: { positivePoints[$0].y < positivePoints[$1].y }) ?? 0
        let sideBySide = chartWidth >= 280 && positivePoints.count <= 6

        let donutPlot = Chart(Array(positivePoints.enumerated()), id: \.element.id) { idx, pt in
            SectorMark(
                angle: .value(pt.seriesLabel, pt.y),
                innerRadius: .ratio(0.58),
                angularInset: 1.8
            )
            .cornerRadius(4)
            .foregroundStyle(paletteColors[idx % paletteColors.count])
            .opacity(selectedIndex == nil || selectedIndex == idx ? 1.0 : 0.42)
        }
        .chartLegend(.hidden)
        .chartAngleSelection(value: $selectedPieAngle)
        .overlay {
            if total > 0, positivePoints.indices.contains(focusedIndex) {
                let active = positivePoints[focusedIndex]
                let pct = formatPercent(active.y, total: total)
                VStack(spacing: 2) {
                    SwiftUI.Text(pct)
                        .font(config.tokens.fontForDisplayNumber(size: config.tokens.numberSmSize + 2, fallbackWeight: .bold))
                        .monospacedDigit()
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    SwiftUI.Text(active.x)
                        .font(.system(size: 11, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                .padding(.horizontal, 6)
                .frame(maxWidth: sideBySide ? 86 : 104)
                .allowsHitTesting(false)
            }
        }
        .frame(width: sideBySide ? 156 : nil, height: sideBySide ? 156 : 196)
        .frame(maxWidth: sideBySide ? 156 : .infinity)

        let legendList = VStack(alignment: .leading, spacing: 7) {
            ForEach(Array(positivePoints.enumerated()), id: \.element.id) { idx, pt in
                let isFocused = selectedIndex == idx
                let pct = formatPercent(pt.y, total: total)
                let valStr = "\(valuePrefix)\(formatAxisTick(pt.y))\(valueSuffix)"
                Button {
                    if selectedIndex == idx {
                        selectedPieAngle = nil
                    } else {
                        let prefixSum = positivePoints.prefix(idx).reduce(0.0) { $0 + $1.y }
                        selectedPieAngle = prefixSum + pt.y / 2.0
                    }
                } label: {
                    HStack(alignment: .firstTextBaseline, spacing: 7) {
                        Circle()
                            .fill(paletteColors[idx % paletteColors.count])
                            .frame(width: 8, height: 8)
                        SwiftUI.Text(pt.x)
                            .font(.system(size: 12.5, weight: isFocused ? .semibold : .regular))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .lineLimit(1)
                            .truncationMode(.tail)
                        Spacer(minLength: 6)
                        SwiftUI.Text(pct)
                            .font(.system(size: 12, weight: .semibold))
                            .monospacedDigit()
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .fixedSize()
                        if !sideBySide {
                            SwiftUI.Text(valStr)
                                .font(.system(size: 11.5))
                                .monospacedDigit()
                                .foregroundStyle(config.tokens.semanticForegroundColor(for: "tertiary"))
                                .fixedSize()
                        }
                    }
                    .padding(.vertical, 1)
                    .opacity(selectedIndex == nil || isFocused ? 1.0 : 0.48)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)

        if sideBySide {
            HStack(alignment: .center, spacing: 14) {
                donutPlot
                legendList
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            VStack(alignment: .leading, spacing: 12) {
                donutPlot
                legendList
            }
        }
    }

    private func resolvedPieSelectionIndex(points: [DataPoint], total: Double) -> Int? {
        guard let angle = selectedPieAngle, angle.isFinite, total > 0 else { return nil }
        var cumulative = 0.0
        for (idx, pt) in points.enumerated() {
            cumulative += pt.y
            if angle <= cumulative {
                return idx
            }
        }
        return points.isEmpty ? nil : points.count - 1
    }

    private func formatPercent(_ value: Double, total: Double) -> String {
        guard total > 0, value.isFinite else { return "0%" }
        let pct = (value / total) * 100.0
        if abs(pct - pct.rounded()) < 0.05 || pct >= 10 {
            return "\(Int(pct.rounded()))%"
        }
        return String(format: "%.1f%%", pct)
    }

    private func selectionSummaryBadge(x: String, points: [DataPoint], prefix: String, suffix: String) -> some View {
        let summary = points.map { "\(prefix)\(formatAxisTick($0.y))\(suffix)" }.joined(separator: " · ")
        return SwiftUI.Text("\(x): \(summary)")
            .font(.system(size: CGFloat(config.tokens.microSize), weight: .medium))
            .monospacedDigit()
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
            .padding(.horizontal, 8)
            .padding(.vertical, 3)
            .background(config.tokens.cardSoftSurface.swiftUIColor, in: Capsule())
            .lineLimit(1)
    }

    private func legendRow(seriesList: [SeriesSpec]) -> some View {
        WrappingFlowLayout(horizontalSpacing: 14, verticalSpacing: 6) {
            ForEach(seriesList) { s in
                HStack(spacing: 5) {
                    if s.type == "bar" {
                        RoundedRectangle(cornerRadius: 2.5, style: .continuous)
                            .fill(s.color.opacity(0.88))
                            .frame(width: 9, height: 9)
                    } else {
                        Circle()
                            .fill(s.color)
                            .frame(width: 8, height: 8)
                    }
                    SwiftUI.Text(s.label)
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .lineLimit(1)
                }
            }
        }
    }

    private func orderedCategories(from points: [DataPoint]) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        for pt in points where seen.insert(pt.x).inserted {
            out.append(pt.x)
        }
        return out
    }

    struct XAxisLabelPlan: Equatable {
        let ticks: [String]
        let angled: Bool
    }

    nonisolated static func compactCategoryLabel(_ raw: String, maxCount: Int) -> String {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard maxCount >= 2, trimmed.count > maxCount else { return trimmed }
        return String(trimmed.prefix(maxCount - 1)) + "…"
    }

    nonisolated static func compactCategoryLabel(_ raw: String, categoryCount: Int) -> String {
        let limit = categoryCount >= 5 ? 6 : 8
        return compactCategoryLabel(raw, maxCount: limit)
    }

    nonisolated static func resolvedXAxisPlan(_ orderedX: [String], plotWidth: CGFloat = 264) -> XAxisLabelPlan {
        guard !orderedX.isEmpty else { return XAxisLabelPlan(ticks: [], angled: false) }
        if orderedX.count > 8 {
            return XAxisLabelPlan(ticks: stridedXAxisLabels(orderedX, plotWidth: plotWidth), angled: false)
        }
        let compacted = orderedX.map { compactCategoryLabel($0, categoryCount: orderedX.count) }
        let totalHorizontalWidth = compacted.reduce(0.0) { acc, label in
            let units = label.unicodeScalars.reduce(0.0) { $0 + ($1.value > 0x7F ? 1.8 : 1.0) }
            return acc + max(24.0, units * 6.4 + 10.0)
        }
        let needsAngling = orderedX.count >= 4 && totalHorizontalWidth > Double(plotWidth)
        return XAxisLabelPlan(ticks: orderedX, angled: needsAngling)
    }

    nonisolated static func stridedXAxisLabels(_ orderedX: [String], plotWidth: CGFloat = 264) -> [String] {
        guard orderedX.count > 3 else { return orderedX }
        let avgUnits = orderedX.reduce(0.0) { acc, label in
            let units = label.unicodeScalars.reduce(0.0) { $0 + ($1.value > 0x7F ? 1.8 : 1.0) }
            return acc + units
        } / Double(orderedX.count)
        let estLabelWidth = max(28.0, avgUnits * 7.2 + 12.0)
        let maxLabels = max(3, Int(floor(Double(plotWidth) / estLabelWidth)))
        guard orderedX.count > maxLabels else { return orderedX }
        let step = Int(ceil(Double(orderedX.count - 1) / Double(max(1, maxLabels - 1))))
        var out: [String] = []
        for (idx, label) in orderedX.enumerated() where idx % step == 0 {
            out.append(label)
        }
        return out
    }

    @AxisContentBuilder
    private func categoricalXAxisMarks(plan: XAxisLabelPlan, totalCategories: Int) -> some AxisContent {
        AxisMarks(values: plan.ticks) { value in
            if let raw = value.as(String.self) {
                let display = Self.compactCategoryLabel(raw, categoryCount: totalCategories)
                if plan.angled {
                    AxisValueLabel(centered: true, anchor: .top, collisionResolution: .disabled) {
                        SwiftUI.Text(display)
                            .font(.system(size: 9.5))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .lineLimit(1)
                            .fixedSize()
                            .rotationEffect(.degrees(-35), anchor: .topTrailing)
                            .frame(width: 14, height: 42, alignment: .topTrailing)
                            .offset(x: 4, y: 2)
                    }
                } else {
                    AxisValueLabel(centered: true, collisionResolution: totalCategories <= 8 ? .disabled : .greedy) {
                        SwiftUI.Text(display)
                            .font(.system(size: totalCategories >= 7 ? 10 : 11))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                            .lineLimit(1)
                            .minimumScaleFactor(0.85)
                    }
                }
            }
        }
    }

    private static func tightLineAreaDomain(seriesList: [SeriesSpec], points: [DataPoint]) -> ClosedRange<Double>? {
        guard !seriesList.isEmpty,
              seriesList.allSatisfy({ $0.type == "line" || $0.type == "area" }),
              let minY = points.map(\.y).min(),
              let maxY = points.map(\.y).max(),
              minY > 0, maxY > minY else {
            return nil
        }
        let span = maxY - minY
        guard (span / maxY) < 0.25 else { return nil }
        let pad = max(span * 0.18, maxY * 0.005)
        let lo = max(0, minY - pad)
        let hi = maxY + pad
        return lo...hi
    }

    private func dualAxisChart(xAxis: String, points: [DataPoint], dual: DualScaleConfig, xAxisPlan: XAxisLabelPlan) -> some View {
        let primaryPoints = points.filter { $0.seriesId == dual.primary.id }
        let secondaryPoints = points.filter { $0.seriesId == dual.secondary.id }
        let scale = dual.primaryCeil / max(dual.secondaryCeil, 0.0001)
        let secondaryIsBar = dual.secondary.type == "bar" && dual.primary.type != "bar"

        return Chart {
            if let selectedX {
                RuleMark(x: .value(xAxis, selectedX))
                    .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.22 : 0.14))
                    .lineStyle(StrokeStyle(lineWidth: 1, dash: [3, 3]))
            }
            if secondaryIsBar {
                ForEach(secondaryPoints) { pt in
                    BarMark(x: .value(xAxis, pt.x), y: .value(dual.secondary.label, pt.y * scale))
                        .foregroundStyle(dual.secondary.color.opacity(selectedX == nil || selectedX == pt.x ? 0.78 : 0.34))
                        .cornerRadius(5)
                }
                ForEach(primaryPoints) { pt in
                    LineMark(
                        x: .value(xAxis, pt.x),
                        y: .value(dual.primary.label, pt.y),
                        series: .value("Series", dual.primary.id)
                    )
                    .foregroundStyle(dual.primary.color)
                    .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.catmullRom)
                    PointMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                        .foregroundStyle(dual.primary.color)
                        .symbolSize(selectedX == pt.x ? 56 : 28)
                }
            } else {
                ForEach(primaryPoints) { pt in
                    if dual.primary.type == "bar" {
                        BarMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                            .position(by: .value("Series", dual.primary.id))
                            .foregroundStyle(dual.primary.color.opacity(selectedX == nil || selectedX == pt.x ? 0.84 : 0.36))
                            .cornerRadius(5)
                    } else {
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(dual.primary.label, pt.y),
                            series: .value("Series", dual.primary.id)
                        )
                        .foregroundStyle(dual.primary.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.catmullRom)
                        PointMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                            .foregroundStyle(dual.primary.color)
                            .symbolSize(selectedX == pt.x ? 56 : 28)
                    }
                }
                ForEach(secondaryPoints) { pt in
                    let mappedY = pt.y * scale
                    if dual.secondary.type == "bar" {
                        BarMark(x: .value(xAxis, pt.x), y: .value(dual.secondary.label, mappedY))
                            .position(by: .value("Series", dual.secondary.id))
                            .foregroundStyle(dual.secondary.color.opacity(selectedX == nil || selectedX == pt.x ? 0.84 : 0.36))
                            .cornerRadius(5)
                    } else {
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(dual.secondary.label, mappedY),
                            series: .value("Series", dual.secondary.id)
                        )
                        .foregroundStyle(dual.secondary.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.catmullRom)
                        PointMark(x: .value(xAxis, pt.x), y: .value(dual.secondary.label, mappedY))
                            .foregroundStyle(dual.secondary.color)
                            .symbolSize(selectedX == pt.x ? 56 : 28)
                    }
                }
            }
        }
        .chartLegend(.hidden)
        .chartYScale(domain: 0...dual.primaryCeil)
        .chartYAxis {
            AxisMarks(position: .leading, values: dual.primaryTicks) { value in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                    .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                AxisValueLabel {
                    if let v = value.as(Double.self) {
                        SwiftUI.Text(formatAxisTick(v))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(dual.primary.color)
                            .monospacedDigit()
                    }
                }
            }
            AxisMarks(position: .trailing, values: dual.primaryTicks) { value in
                AxisValueLabel {
                    if let v = value.as(Double.self) {
                        let secondaryVal = v / scale
                        SwiftUI.Text(formatAxisTick(secondaryVal))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(dual.secondary.color)
                            .monospacedDigit()
                    }
                }
            }
        }
        .chartXAxis {
            categoricalXAxisMarks(plan: xAxisPlan, totalCategories: xAxisPlan.ticks.count)
        }
        .frame(height: xAxisPlan.angled ? 248 : 216)
    }

    private func computeDualScale(seriesList: [SeriesSpec], points: [DataPoint]) -> DualScaleConfig? {
        guard seriesList.count == 2 else { return nil }
        let s0 = seriesList[0]
        let s1 = seriesList[1]
        let max0 = points.filter { $0.seriesId == s0.id }.map(\.y).max() ?? 0
        let max1 = points.filter { $0.seriesId == s1.id }.map(\.y).max() ?? 0
        let min0 = points.filter { $0.seriesId == s0.id }.map(\.y).min() ?? 0
        let min1 = points.filter { $0.seriesId == s1.id }.map(\.y).min() ?? 0
        guard max0 > 0, max1 > 0, min0 >= 0, min1 >= 0 else { return nil }

        let ratio = max(max0, max1) / min(max0, max1)
        let isMixedBarLine = (s0.type == "bar" && s1.type == "line") || (s0.type == "line" && s1.type == "bar")
        // Same-type bar+bar comparisons (e.g. fuel cost vs EV cost in yuan) share one physical unit
        // unless one series explicitly requests a secondary axis or differs by > 20x without shared currency.
        let hasExplicitAxis = s0.axisHint != nil || s1.axisHint != nil
        guard isMixedBarLine ? ratio >= 2.0 : (hasExplicitAxis && ratio >= 3.0) || (s0.type == "line" && s1.type == "line" && ratio >= 8.0) else {
            return nil
        }

        let swapOrder: Bool = {
            if s0.axisHint == "right" || s1.axisHint == "left" { return true }
            if s0.axisHint == "left" || s1.axisHint == "right" { return false }
            if s0.type == "bar" && s1.type == "line" { return true }
            return false
        }()
        let primary = swapOrder ? s1 : s0
        let secondary = swapOrder ? s0 : s1
        let primaryCeil = niceCeiling(swapOrder ? max1 : max0, steps: 4)
        let secondaryCeil = niceCeiling(swapOrder ? max0 : max1, steps: 4)
        let primaryTicks = (0...4).map { Double($0) * (primaryCeil / 4.0) }
        return DualScaleConfig(
            primary: primary,
            secondary: secondary,
            primaryCeil: primaryCeil,
            secondaryCeil: secondaryCeil,
            primaryTicks: primaryTicks
        )
    }

    private func niceCeiling(_ rawMax: Double, steps: Int) -> Double {
        let rawStep = max(rawMax, 1.0) / Double(steps)
        let magnitude = pow(10.0, floor(log10(rawStep)))
        let normalized = rawStep / magnitude
        let candidates: [Double] = [1, 2, 3, 4, 5, 6, 8, 10]
        let chosen = candidates.first { $0 >= normalized } ?? 10
        return chosen * magnitude * Double(steps)
    }

    private func formatAxisTick(_ value: Double, precise: Bool = false) -> String {
        if precise {
            return String(format: "%.2f", value)
        }
        if abs(value - value.rounded()) < 0.05 {
            return String(Int(value.rounded()))
        }
        return String(format: "%.1f", value)
    }

    private func resolvedPalette() -> [Color] {
        let fallbackPalette: [Color] = [
            Color(red: 0.145, green: 0.388, blue: 0.922),
            Color(red: 0.918, green: 0.443, blue: 0.114),
            Color(red: 0.086, green: 0.639, blue: 0.290),
            Color(red: 0.486, green: 0.227, blue: 0.929),
            Color(red: 0.863, green: 0.196, blue: 0.376),
            Color(red: 0.055, green: 0.647, blue: 0.914),
        ]
        if config.tokens.chartPalette.isEmpty { return fallbackPalette }
        var base = config.tokens.chartPalette.map(\.swiftUIColor)
        if base.count < 6 {
            base.append(contentsOf: fallbackPalette.dropFirst(base.count))
        }
        return base
    }

    private func parseSeries() -> [SeriesSpec] {
        guard let arr = element.props["series"]?.arrayValue else { return [] }
        let palette = resolvedPalette()
        let defaultType = element.props["type"]?.stringValue ?? "line"
        let distinctTypes = Set(arr.compactMap { $0.objectValue?["type"]?.stringValue ?? defaultType })
        let isMixedTwoSeries = arr.count == 2 && distinctTypes.count == 2 && distinctTypes.contains("line") && distinctTypes.contains("bar")

        return arr.enumerated().compactMap { idx, item in
            guard let obj = item.objectValue,
                  let dataKey = obj["dataKey"]?.stringValue ?? obj["key"]?.stringValue else { return nil }
            let type = obj["type"]?.stringValue ?? defaultType
            let label = obj["label"]?.stringValue ?? dataKey
            let axisHint = (obj["yAxis"]?.stringValue ?? obj["axis"]?.stringValue)?.lowercased()
            let defaultSlot = isMixedTwoSeries ? (type == "line" ? 0 : 1) : idx
            let color = resolveSeriesColor(obj["color"]?.stringValue, fallback: palette[defaultSlot % palette.count])
            return SeriesSpec(id: "\(idx):\(type):\(dataKey)", type: type, dataKey: dataKey, label: label, color: color, axisHint: axisHint)
        }
    }

    private func resolveSeriesColor(_ raw: String?, fallback: Color) -> Color {
        guard let raw, !raw.isEmpty else { return fallback }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if trimmed.hasPrefix("#") {
            let hex = String(trimmed.dropFirst())
            if hex.count == 6, let value = UInt64(hex, radix: 16) {
                let r = Double((value >> 16) & 0xFF) / 255.0
                let g = Double((value >> 8) & 0xFF) / 255.0
                let b = Double(value & 0xFF) / 255.0
                return Color(red: r, green: g, blue: b)
            }
        }
        switch trimmed.lowercased() {
        case "info", "blue", "primary": return Color(red: 0.145, green: 0.388, blue: 0.922)
        case "warning", "orange": return Color(red: 0.918, green: 0.443, blue: 0.114)
        case "success", "green": return Color(red: 0.086, green: 0.639, blue: 0.290)
        case "danger", "red": return Color(red: 0.863, green: 0.196, blue: 0.220)
        case "discovery", "purple": return Color(red: 0.486, green: 0.227, blue: 0.929)
        default: return fallback
        }
    }

    private func parsePoints(xAxis: String, seriesList: [SeriesSpec]) -> [DataPoint] {
        guard let rows = element.props["data"]?.arrayValue else { return [] }
        var out: [DataPoint] = []
        for (idx, row) in rows.enumerated() {
            guard let obj = row.objectValue else { continue }
            let xLabel = obj[xAxis]?.displayString ?? "\(idx)"
            for s in seriesList {
                if let y = obj[s.dataKey]?.numberValue, y.isFinite {
                    out.append(DataPoint(
                        id: "\(idx)-\(s.id)",
                        pointIndex: idx,
                        x: xLabel,
                        y: y,
                        seriesId: s.id,
                        seriesLabel: s.label,
                        seriesType: s.type,
                        color: s.color
                    ))
                }
            }
        }
        return out
    }
}
