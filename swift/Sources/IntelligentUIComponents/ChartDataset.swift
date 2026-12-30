import IntelligentUICore
import SwiftUI

extension ChartPrimitiveView {
    /// An immutable set of marks shared by selection, accessibility and the
    /// expanded view. Keep original rows, including nulls, for inspection.
    /// Do not retain a View, rendering config, closure, or whole node store.
    @MainActor
    final class Dataset {
        let series: [SeriesSpec]
        let points: [DataPoint]
        let categories: [String]
        let extrema: Set<String>
        let domain: ClosedRange<Double>?
        let dual: DualScaleConfig?
        let axis: String
        let rows: [PropValue]
        private let indices: [String: [Int]]

        init(_ view: ChartPrimitiveView) {
            let axis = view.element.props["xAxis"]?.stringValue ?? "x"
            let series = view.parseSeries()
            let points = view.parsePoints(xAxis: axis, seriesList: series)
            self.axis = axis
            self.series = series
            self.points = points
            self.rows = view.element.props["data"]?.arrayValue ?? []
            self.categories = view.orderedCategories(from: points, includingMissing: axis)
            self.extrema = ChartPrimitiveView.extremaPointIds(in: points)
            self.domain = ChartPrimitiveView.tightLineAreaDomain(seriesList: series, points: points)
            self.dual = view.computeDualScale(seriesList: series, points: points)
            self.indices = Dictionary(grouping: points.indices, by: { points[$0].x })
        }

        func selected(at x: String) -> [DataPoint] {
            guard let matches = indices[x] else { return [] }
            return matches.map { points[$0] }
        }
    }

    /// One entry per mounted chart. Palette, surface, and semantic ink token changes invalidate Color values.
    /// Panning, toggling the sheet and changing text size never parse rows.
    @MainActor
    final class DatasetCache {
        private struct ColorSignature: Equatable {
            let palette: [SemanticRGBA]
            let cardSurface: SemanticRGBA
            let accent: SemanticRGBA
            let info: SemanticRGBA
            let warning: SemanticRGBA
            let success: SemanticRGBA
            let danger: SemanticRGBA
            let discovery: SemanticRGBA
            let highlight: SemanticRGBA
            let textSecondary: SemanticRGBA?
            let textTertiary: SemanticRGBA?

            init(_ t: ThemeTokens) {
                self.palette = t.chartPalette
                self.cardSurface = t.cardSurface
                self.accent = t.accentColor
                self.info = t.infoColor
                self.warning = t.warningColor
                self.success = t.successColor
                self.danger = t.dangerColor
                self.discovery = t.discoveryColor
                self.highlight = t.highlightColor
                self.textSecondary = t.textSecondary
                self.textTertiary = t.textTertiary
            }
        }

        private var entry: (source: [String: PropValue], colors: ColorSignature, dataset: Dataset)?

        func resolve(_ view: ChartPrimitiveView) -> Dataset {
            let props = view.element.props
            let colors = ColorSignature(view.config.tokens)
            if let entry, entry.source == props, entry.colors == colors { return entry.dataset }
            let result = Dataset(view)
            entry = (props, colors, result)
            return result
        }
    }
}
