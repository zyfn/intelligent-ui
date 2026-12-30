import Charts
import IntelligentUICore
import SwiftUI

/// Supporting chart data parsing, pie/donut rendering, dual-axis layout, and X-axis tick planning
/// for `ChartPrimitiveView`.
extension ChartPrimitiveView {
    struct SeriesSpec: Identifiable {
        let id: String
        let type: String
        let dataKey: String
        let label: String
        let color: Color
        let axisColor: Color
        let axisHint: String?

        init(
            id: String,
            type: String,
            dataKey: String,
            label: String,
            color: Color,
            axisColor: Color? = nil,
            axisHint: String? = nil
        ) {
            self.id = id
            self.type = type
            self.dataKey = dataKey
            self.label = label
            self.color = color
            self.axisColor = axisColor ?? color
            self.axisHint = axisHint
        }
    }

    struct DataPoint: Identifiable {
        let id: String
        let pointIndex: Int
        let x: String
        let numericX: Double?
        let y: Double
        let seriesId: String
        let seriesLabel: String
        let seriesType: String
        let color: Color
        // A missing observation breaks the path, but keeps the legend,
        // selection and color of the original series.
        var runStart: Int = 0
        var plotGroup: String { "\(seriesId)-\(runStart)" }
    }

    struct DualScaleConfig {
        let primary: SeriesSpec
        let secondary: SeriesSpec
        let primaryCeil: Double
        let secondaryCeil: Double
        let primaryTicks: [Double]
    }

    struct XAxisLabelPlan: Equatable {
        let ticks: [String]
        let angled: Bool
    }

    func chartAccessibilitySummary(seriesList: [SeriesSpec], pointCount: Int) -> String {
        let labels = seriesList.map(\.label).joined(separator: ", ")
        return labels.isEmpty ? "Chart (\(pointCount) points)" : "Chart: \(labels) (\(pointCount) points)"
    }

    func valueAnnotationBadge(_ text: String, fontSize: CGFloat) -> some View {
        SwiftUI.Text(text)
            .font(.system(size: fontSize, weight: .medium))
            .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
            .monospacedDigit()
            .lineLimit(1)
            .padding(.horizontal, 4)
            .padding(.vertical, 1)
            .background(config.tokens.cardSurface.swiftUIColor.opacity(0.88), in: Capsule())
    }

    static func extremaPointIds(in points: [DataPoint]) -> Set<String> {
        var ids = Set<String>()
        let grouped = Dictionary(grouping: points, by: \.seriesId)
        for (_, pts) in grouped {
            if let maxPt = pts.max(by: { $0.y < $1.y }) { ids.insert(maxPt.id) }
            if let minPt = pts.min(by: { $0.y < $1.y }) { ids.insert(minPt.id) }
        }
        return ids
    }

    @ViewBuilder
    func applyYScale<Content: View>(domain: ClosedRange<Double>?, @ViewBuilder _ content: () -> Content) -> some View {
        if let domain {
            content().chartYScale(domain: domain)
        } else {
            content()
        }
    }

    @ViewBuilder
    func pieDonutView(
        points: [DataPoint],
        paletteColors: [Color],
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool = false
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
                valueSuffix: valueSuffix,
                fullscreen: fullscreen
            )
        }
    }

    @ViewBuilder
    func pieDonutContent(
        positivePoints: [DataPoint],
        total: Double,
        paletteColors: [Color],
        valuePrefix: String,
        valueSuffix: String,
        fullscreen: Bool = false
    ) -> some View {
        let selectedIndex = resolvedPieSelectionIndex(points: positivePoints, total: total)
        let focusedIndex = selectedIndex ?? positivePoints.indices.max(by: { positivePoints[$0].y < positivePoints[$1].y }) ?? 0
        let sideBySide = !fullscreen && chartWidth >= 280 && positivePoints.count <= 6
        let donutDiameter: CGFloat = fullscreen ? 236 : (sideBySide ? 156 : 196)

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
                        .font(config.tokens.fontForDisplayNumber(size: config.tokens.numberSmSize + (fullscreen ? 5 : 2), fallbackWeight: .bold))
                        .monospacedDigit()
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                        .lineLimit(1)
                        .minimumScaleFactor(0.7)
                    SwiftUI.Text(active.x)
                        .font(.system(size: fullscreen ? 12.5 : 11, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                .padding(.horizontal, 6)
                .frame(maxWidth: fullscreen ? 132 : (sideBySide ? 86 : 104))
                .allowsHitTesting(false)
            }
        }
        .frame(width: sideBySide ? donutDiameter : nil, height: donutDiameter)
        .frame(maxWidth: sideBySide ? donutDiameter : .infinity)

        let legendList = VStack(alignment: .leading, spacing: fullscreen ? 10 : 7) {
            ForEach(Array(positivePoints.enumerated()), id: \.element.id) { idx, pt in
                let isFocused = selectedIndex == idx
                let pct = formatPercent(pt.y, total: total)
                let valStr = dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix)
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
                            .font(.system(size: fullscreen ? 14 : 12.5, weight: isFocused ? .semibold : .regular))
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .lineLimit(1)
                            .truncationMode(.tail)
                        Spacer(minLength: 6)
                        SwiftUI.Text(pct)
                            .font(.system(size: fullscreen ? 13.5 : 12, weight: .semibold))
                            .monospacedDigit()
                            .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
                            .fixedSize()
                        if !sideBySide {
                            SwiftUI.Text(valStr)
                                .font(.system(size: fullscreen ? 12.5 : 11.5))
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
            VStack(alignment: .leading, spacing: fullscreen ? 18 : 12) {
                donutPlot
                legendList
            }
        }
    }

    func resolvedPieSelectionIndex(points: [DataPoint], total: Double) -> Int? {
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

    func formatPercent(_ value: Double, total: Double) -> String {
        guard total > 0, value.isFinite else { return "0%" }
        let pct = (value / total) * 100.0
        guard pct.isFinite else { return "0%" }
        if (abs(pct - pct.rounded()) < 0.05 || pct >= 10), let intPct = PropValue.safeInt(pct.rounded()) {
            return "\(intPct)%"
        }
        return String(format: "%.1f%%", pct)
    }

    func selectionSummaryBadge(x: String, points: [DataPoint], prefix: String, suffix: String) -> some View {
        WrappingFlowLayout(horizontalSpacing: 12, verticalSpacing: 5) {
            SwiftUI.Text(x).fontWeight(.semibold)
            ForEach(points) { point in
                HStack(spacing: 4) {
                    Circle().fill(point.color).frame(width: 7, height: 7)
                    SwiftUI.Text(point.seriesLabel).foregroundStyle(config.tokens.semanticForegroundColor(for: "secondary"))
                    SwiftUI.Text(dataLabel(point.y, prefix: prefix, suffix: suffix)).fontWeight(.semibold).monospacedDigit()
                }
            }
        }
        .font(.system(size: CGFloat(config.tokens.captionSize)))
        .foregroundStyle(config.tokens.semanticForegroundColor(for: "default"))
    }

    func legendRow(seriesList: [SeriesSpec]) -> some View {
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

    func orderedCategories(from points: [DataPoint], includingMissing axis: String? = nil) -> [String] {
        var seen = Set<String>()
        var out: [String] = []
        if let axis, let rows = element.props["data"]?.arrayValue {
            for (index, row) in rows.enumerated() {
                let label = row.objectValue?[axis]?.displayString ?? String(index)
                if seen.insert(label).inserted { out.append(label) }
            }
            return out
        }
        for pt in points where seen.insert(pt.x).inserted {
            out.append(pt.x)
        }
        return out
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
    func categoricalXAxisMarks(plan: XAxisLabelPlan, totalCategories: Int) -> some AxisContent {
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

    static func tightLineAreaDomain(seriesList: [SeriesSpec], points: [DataPoint]) -> ClosedRange<Double>? {
        let finiteY = points.map(\.y).filter(\.isFinite)
        guard !seriesList.isEmpty,
              seriesList.allSatisfy({ $0.type == "line" || $0.type == "area" }),
              let minY = finiteY.min(),
              let maxY = finiteY.max(),
              minY > 0, maxY > minY else {
            return nil
        }
        let span = maxY - minY
        guard span.isFinite, (span / maxY) < 0.25 else { return nil }
        let pad = max(span * 0.18, maxY * 0.005)
        let lo = max(0, minY - pad)
        let hi = maxY + pad
        guard lo.isFinite, hi.isFinite, hi > lo else { return nil }
        return lo...hi
    }

    func dualAxisChart(
        xAxis: String,
        points: [DataPoint],
        dual: DualScaleConfig,
        xAxisPlan: XAxisLabelPlan,
        showValues: Bool = false,
        valuePrefix: String = "",
        valueSuffix: String = "",
        fullscreen: Bool = false
    ) -> some View {
        let primaryPoints = points.filter { $0.seriesId == dual.primary.id }
        let secondaryPoints = points.filter { $0.seriesId == dual.secondary.id }
        var seenX = Set<String>()
        let orderedX = points.compactMap { seenX.insert($0.x).inserted ? $0.x : nil }
        let scale = dual.primaryCeil / max(dual.secondaryCeil, 0.0001)
        let secondaryIsBar = dual.secondary.type == "bar" && dual.primary.type != "bar"
        let labelStride = orderedX.count > 8 ? 2 : 1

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
                        .annotation(position: .top, spacing: 4) {
                            if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                            }
                        }
                }
                ForEach(primaryPoints) { pt in
                    LineMark(
                        x: .value(xAxis, pt.x),
                        y: .value(dual.primary.label, pt.y),
                        series: .value("Series", pt.plotGroup)
                    )
                    .foregroundStyle(dual.primary.color)
                    .lineStyle(StrokeStyle(lineWidth: 2.5, lineCap: .round, lineJoin: .round))
                    .interpolationMethod(.monotone)
                    PointMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                        .foregroundStyle(dual.primary.color)
                        .symbolSize(selectedX == pt.x ? 56 : 28)
                        .annotation(position: .top, spacing: 5) {
                            if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                            }
                        }
                }
            } else {
                ForEach(primaryPoints) { pt in
                    if dual.primary.type == "bar" {
                        BarMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                            .position(by: .value("Series", dual.primary.id))
                            .foregroundStyle(dual.primary.color.opacity(selectedX == nil || selectedX == pt.x ? 0.84 : 0.36))
                            .cornerRadius(5)
                            .annotation(position: .top, spacing: 4) {
                                if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                    valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                                }
                            }
                    } else {
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(dual.primary.label, pt.y),
                            series: .value("Series", pt.plotGroup)
                        )
                        .foregroundStyle(dual.primary.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.monotone)
                        PointMark(x: .value(xAxis, pt.x), y: .value(dual.primary.label, pt.y))
                            .foregroundStyle(dual.primary.color)
                            .symbolSize(selectedX == pt.x ? 56 : 28)
                            .annotation(position: .top, spacing: 5) {
                                if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                    valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                                }
                            }
                    }
                }
                ForEach(secondaryPoints) { pt in
                    let mappedY = pt.y * scale
                    if dual.secondary.type == "bar" {
                        BarMark(x: .value(xAxis, pt.x), y: .value(dual.secondary.label, mappedY))
                            .position(by: .value("Series", dual.secondary.id))
                            .foregroundStyle(dual.secondary.color.opacity(selectedX == nil || selectedX == pt.x ? 0.84 : 0.36))
                            .cornerRadius(5)
                            .annotation(position: .top, spacing: 4) {
                                if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                    valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                                }
                            }
                    } else {
                        LineMark(
                            x: .value(xAxis, pt.x),
                            y: .value(dual.secondary.label, mappedY),
                            series: .value("Series", pt.plotGroup)
                        )
                        .foregroundStyle(dual.secondary.color)
                        .lineStyle(StrokeStyle(lineWidth: 2.4, lineCap: .round, lineJoin: .round))
                        .interpolationMethod(.monotone)
                        PointMark(x: .value(xAxis, pt.x), y: .value(dual.secondary.label, mappedY))
                            .foregroundStyle(dual.secondary.color)
                            .symbolSize(selectedX == pt.x ? 56 : 28)
                            .annotation(position: .top, spacing: 5) {
                                if showValues && (selectedX == pt.x || (orderedX.count <= 6 && pt.pointIndex % labelStride == 0)) {
                                    valueAnnotationBadge(dataLabel(pt.y, prefix: valuePrefix, suffix: valueSuffix), fontSize: 9.5)
                                }
                            }
                    }
                }
            }
        }
        .chartLegend(.hidden)
        .chartXScale(domain: orderedX)
        .chartYScale(domain: 0...dual.primaryCeil)
        .chartYAxis {
            AxisMarks(position: .leading, values: dual.primaryTicks) { value in
                AxisGridLine(stroke: StrokeStyle(lineWidth: 0.5, dash: [3, 3]))
                    .foregroundStyle(Color.primary.opacity(colorScheme == .dark ? 0.14 : 0.10))
                AxisValueLabel {
                    if let v = value.as(Double.self) {
                        SwiftUI.Text(formatAxisTick(v))
                            .font(.system(size: 11, weight: .medium))
                            .foregroundStyle(dual.primary.axisColor)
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
                            .foregroundStyle(dual.secondary.axisColor)
                            .monospacedDigit()
                    }
                }
            }
        }
        .chartXAxis {
            categoricalXAxisMarks(plan: xAxisPlan, totalCategories: orderedX.count)
        }
        .frame(height: fullscreen ? 360 : (xAxisPlan.angled ? 248 : 216))
    }

    func computeDualScale(seriesList: [SeriesSpec], points: [DataPoint]) -> DualScaleConfig? {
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

    func niceCeiling(_ rawMax: Double, steps: Int) -> Double {
        let clampedMax = (rawMax.isFinite && rawMax > 0) ? min(max(rawMax, 1e-12), 1e15) : 100.0
        let rawStep = clampedMax / Double(max(1, steps))
        let magnitude = pow(10.0, floor(log10(rawStep)))
        let normalized = rawStep / magnitude
        let candidates: [Double] = [1, 2, 3, 4, 5, 6, 8, 10]
        let chosen = candidates.first { $0 >= normalized } ?? 10
        let result = chosen * magnitude * Double(max(1, steps))
        return result.isFinite ? result : clampedMax
    }

    func dataLabel(_ value: Double, precise: Bool = false, prefix: String, suffix: String) -> String {
        let currency = prefix.count == 1 && prefix.unicodeScalars.first?.properties.generalCategory == .currencySymbol
        let absolute = abs(value)
        let cents = currency && absolute != absolute.rounded() && (absolute * 100).rounded() / 100 == absolute
        let digits = formatAxisTick(absolute, precise: cents || (precise && !currency))
        return (value < 0 ? "−" : "") + prefix + digits + suffix
    }

    func formatAxisTick(_ value: Double, precise: Bool = false) -> String {
        guard value.isFinite else { return "0" }
        if precise && (value * 100).rounded() / 100 == value && abs(value) < 1e12 {
            return String(format: "%.2f", value)
        }
        if value.rounded() == value, let intVal = PropValue.safeInt(value) {
            return String(intVal)
        }
        if abs(value) >= 1e15 {
            return String(format: "%.2g", value)
        }
        // Selection labels must not silently turn a small loss into zero.
        if abs(value) < 0.001 { return String(format: "%.3g", value) }
        let rounded = (value * 10_000).rounded() / 10_000
        return String(rounded)
    }

    func resolvedPaletteRGBA() -> [SemanticRGBA] {
        let fallbackPalette: [SemanticRGBA] = [
            SemanticRGBA(r: 0.145, g: 0.388, b: 0.922),
            SemanticRGBA(r: 0.918, g: 0.443, b: 0.114),
            SemanticRGBA(r: 0.086, g: 0.639, b: 0.290),
            SemanticRGBA(r: 0.486, g: 0.227, b: 0.929),
            SemanticRGBA(r: 0.863, g: 0.196, b: 0.376),
            SemanticRGBA(r: 0.055, g: 0.647, b: 0.914),
        ]
        if config.tokens.chartPalette.isEmpty { return fallbackPalette }
        var base = config.tokens.chartPalette
        if base.count < 6 {
            base.append(contentsOf: fallbackPalette.dropFirst(base.count))
        }
        return base
    }

    func resolvedPalette() -> [Color] {
        resolvedPaletteRGBA().map(\.swiftUIColor)
    }

    func parseSeries() -> [SeriesSpec] {
        guard let arr = element.props["series"]?.arrayValue else { return [] }
        let palette = resolvedPaletteRGBA()
        let defaultType = "bar"
        let distinctTypes = Set(arr.compactMap { $0.objectValue?["type"]?.stringValue ?? defaultType })
        let isMixedTwoSeries = arr.count == 2 && distinctTypes.count == 2 && distinctTypes.contains("line") && distinctTypes.contains("bar")

        return arr.enumerated().compactMap { idx, item in
            guard let obj = item.objectValue,
                  let dataKey = obj["dataKey"]?.stringValue ?? obj["key"]?.stringValue else { return nil }
            let type = obj["type"]?.stringValue ?? defaultType
            let label = obj["label"]?.stringValue ?? dataKey
            let axisHint = (obj["yAxis"]?.stringValue ?? obj["axis"]?.stringValue)?.lowercased()
            let defaultSlot = isMixedTwoSeries ? (type == "line" ? 0 : 1) : idx
            let rgba = resolveSeriesRGBA(obj["color"]?.stringValue, fallback: palette[defaultSlot % palette.count])
            let axisColor = rgba.readableInk(on: config.tokens.cardSurface).swiftUIColor
            return SeriesSpec(
                id: "\(idx):\(type):\(dataKey)",
                type: type,
                dataKey: dataKey,
                label: label,
                color: rgba.swiftUIColor,
                axisColor: axisColor,
                axisHint: axisHint
            )
        }
    }

    func resolveSeriesRGBA(_ raw: String?, fallback: SemanticRGBA) -> SemanticRGBA {
        guard let raw, !raw.isEmpty else { return fallback }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        if let rgba = SvgPathParser.parseColorRGBA(trimmed) {
            return SemanticRGBA(r: rgba.r, g: rgba.g, b: rgba.b, a: rgba.a)
        }
        switch trimmed.lowercased() {
        case "primary": return config.tokens.accentColor
        case "info", "blue": return config.tokens.infoColor
        case "warning", "orange": return config.tokens.warningColor
        case "success", "green": return config.tokens.successColor
        case "danger", "red": return config.tokens.dangerColor
        case "discovery", "purple": return config.tokens.discoveryColor
        case "highlight": return config.tokens.highlightColor
        case "secondary": return config.tokens.textSecondary ?? fallback
        case "tertiary": return config.tokens.textTertiary ?? fallback
        default: return fallback
        }
    }

    func parsePoints(xAxis: String, seriesList: [SeriesSpec]) -> [DataPoint] {
        guard let rows = element.props["data"]?.arrayValue else { return [] }
        // Clamp extreme finite magnitudes to <= 1e15 so Apple Swift Charts internal axis
        // stride computation never traps Int(Double) or overflows Double sums on 1e20/1e308 inputs.
        let maxPlottable: Double = 1e15
        let clampPlot: (Double) -> Double = { min(max($0, -maxPlottable), maxPlottable) }
        var out: [DataPoint] = []
        var runStarts = [String: Int]()
        var previousRow = [String: Int]()
        for (idx, row) in rows.enumerated() {
            guard let obj = row.objectValue else { continue }
            let rawX = obj[xAxis]
            let xLabel = rawX?.displayString ?? "\(idx)"
            let numericX: Double? = {
                if let n = rawX?.numberValue, n.isFinite { return clampPlot(n) }
                if let s = rawX?.stringValue, let parsed = Double(s.trimmingCharacters(in: .whitespacesAndNewlines)), parsed.isFinite {
                    return clampPlot(parsed)
                }
                return nil
            }()
            for s in seriesList {
                if let y = obj[s.dataKey]?.numberValue, y.isFinite {
                    if previousRow[s.id] != idx - 1 { runStarts[s.id] = idx }
                    previousRow[s.id] = idx
                    out.append(DataPoint(
                        id: "\(idx)-\(s.id)",
                        pointIndex: idx,
                        x: xLabel,
                        numericX: numericX,
                        y: clampPlot(y),
                        seriesId: s.id,
                        seriesLabel: s.label,
                        seriesType: s.type,
                        color: s.color,
                        runStart: runStarts[s.id] ?? idx
                    ))
                }
            }
        }
        return out
    }
}
