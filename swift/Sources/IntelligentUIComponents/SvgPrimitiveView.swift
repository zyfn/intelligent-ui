import IntelligentUICore
import SwiftUI

/// Zero-XSS native SVG geometry renderer (L10) supporting whitelisted tags
/// (`path`, `rect`, `circle`, `line`, `polyline`, `polygon`, `g`, `text`).
struct SvgPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme

    private struct SvgInheritedStyle {
        var fill: String?
        var stroke: String?
        var strokeWidth: CGFloat?
        var fillOpacity: Double?
        var strokeOpacity: Double?
        var strokeLinecap: String?
        var strokeLinejoin: String?
        var strokeDasharray: String?
        var fontSize: CGFloat?
        var fontWeight: String?
        var textAnchor: String?
        var dominantBaseline: String?

        func merged(with props: [String: PropValue], num: ([String: PropValue], String, String?) -> CGFloat?, str: ([String: PropValue], String, String?) -> String?) -> SvgInheritedStyle {
            var next = self
            if let v = str(props, "fill", nil) { next.fill = v }
            if let v = str(props, "stroke", nil) { next.stroke = v }
            if let v = num(props, "strokeWidth", "stroke-width") { next.strokeWidth = v }
            if let v = num(props, "fillOpacity", "fill-opacity") { next.fillOpacity = min(1, max(0, Double(v))) }
            if let v = num(props, "strokeOpacity", "stroke-opacity") { next.strokeOpacity = min(1, max(0, Double(v))) }
            if let v = str(props, "strokeLinecap", "stroke-linecap") { next.strokeLinecap = v }
            if let v = str(props, "strokeLinejoin", "stroke-linejoin") { next.strokeLinejoin = v }
            if let v = str(props, "strokeDasharray", "stroke-dasharray") { next.strokeDasharray = v }
            if let v = num(props, "fontSize", "font-size") { next.fontSize = v }
            if let v = str(props, "fontWeight", "font-weight") { next.fontWeight = v }
            if let v = str(props, "textAnchor", "text-anchor") { next.textAnchor = v }
            if let v = str(props, "dominantBaseline", "dominant-baseline") { next.dominantBaseline = v }
            return next
        }
    }

    var body: some View {
        let viewBoxRaw = element.props["viewBox"]?.stringValue ?? "0 0 100 100"
        let alt = element.props["alt"]?.stringValue ?? ""

        if let vb = ValidatedSvgViewBox(parsing: viewBoxRaw) {
            SvgAspectRatioBox(aspectRatio: CGFloat(vb.width / vb.height), defaultWidth: CGFloat(vb.width)) {
                Canvas { ctx, size in
                    let sx = size.width / CGFloat(vb.width)
                    let sy = size.height / CGFloat(vb.height)
                    let scale = min(sx, sy)
                    ctx.translateBy(x: -CGFloat(vb.minX) * scale, y: -CGFloat(vb.minY) * scale)
                    ctx.scaleBy(x: scale, y: scale)

                    var boxes = LabelGuides()
                    let rootStyle = SvgInheritedStyle()
                    for childId in element.children {
                        guard let shape = store.element(for: childId),
                              SvgSanitizer.isAllowedElementTag(shape.type) else {
                            continue
                        }
                        drawElementNode(shape, inherited: rootStyle, in: &ctx, guides: &boxes)
                    }
                }
            }
            .accessibilityLabel(alt)
        } else {
            EmptyView()
        }
    }

    private func svgOptionalNum(_ props: [String: PropValue], _ key: String, alt: String? = nil) -> CGFloat? {
        for k in [key, alt].compactMap({ $0 }) {
            if let num = props[k]?.numberValue, num.isFinite { return CGFloat(num) }
            if let str = props[k]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
               let parsed = Double(str.replacingOccurrences(of: "px", with: "")),
               parsed.isFinite {
                return CGFloat(parsed)
            }
        }
        return nil
    }

    private func svgNum(_ props: [String: PropValue], _ key: String, alt: String? = nil, default def: CGFloat = 0) -> CGFloat {
        svgOptionalNum(props, key, alt: alt) ?? def
    }

    private func svgStr(_ props: [String: PropValue], _ key: String, alt: String? = nil) -> String? {
        if let v = props[key]?.stringValue { return v }
        if let alt, let v = props[alt]?.stringValue { return v }
        return nil
    }

    private func parseLineCap(_ raw: String?) -> CGLineCap {
        switch raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "butt": return .butt
        case "square": return .square
        default: return .round
        }
    }

    private func parseLineJoin(_ raw: String?) -> CGLineJoin {
        switch raw?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() {
        case "miter": return .miter
        case "bevel": return .bevel
        default: return .round
        }
    }

    private static let maxGroupDepth = 32

    private func drawElementNode(
        _ el: VirtualElementNode,
        inherited: SvgInheritedStyle,
        depth: Int = 0,
        in ctx: inout GraphicsContext,
        guides: inout LabelGuides
    ) {
        guard depth <= Self.maxGroupDepth else { return }
        let style = inherited.merged(
            with: el.props,
            num: { svgOptionalNum($0, $1, alt: $2) },
            str: { svgStr($0, $1, alt: $2) }
        )
        let transform = SvgPathParser.parseTransform(svgStr(el.props, "transform"))
        if el.type.lowercased() == "g" {
            let childOpacity = min(1, max(0, Double(svgNum(el.props, "opacity", default: 1.0))))
            ctx.drawLayer { layer in
                layer.opacity = childOpacity
                if let transform { layer.concatenate(transform) }
                var local = LabelGuides()
                for childId in el.children {
                    if let child = store.element(for: childId), SvgSanitizer.isAllowedElementTag(child.type) {
                        drawElementNode(child, inherited: style, depth: depth + 1, in: &layer, guides: &local)
                    }
                }
            }
            return
        }
        drawDictShape(
            tag: el.type,
            props: el.props,
            style: style,
            transform: transform,
            text: store.collectPlainText(nodeId: el.id),
            in: &ctx,
            guides: &guides
        )
    }

    private func resolveSvgColor(_ raw: String?, fallback: Color) -> Color? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        let upper = trimmed.uppercased()
        if upper == "CURRENTCOLOR" {
            return config.tokens.semanticForegroundColor(for: "default")
        }
        if colorScheme == .dark {
            // Generically adapt light neutral diagram backgrounds/tracks and dark inks for dark mode legibility.
            switch upper {
            case "#FFFFFF", "#FFF", "#F8FAFC", "#F9FAFB", "#F3F4F6", "#F1F5F9":
                return config.tokens.cardSoftSurface.swiftUIColor
            case "#E5E7EB", "#E2E8F0", "#D1D5DB", "#CBD5E1":
                return Color.white.opacity(0.16)
            case "#000000", "#000", "#0F172A", "#111827", "#1E293B", "#334155":
                return config.tokens.semanticForegroundColor(for: "default")
            case "#475569", "#4B5563", "#64748B", "#6B7280":
                return config.tokens.semanticForegroundColor(for: "secondary")
            default:
                break
            }
        }
        return SvgPathParser.parseColor(trimmed, fallback: fallback)
    }

    private func drawDictShape(
        tag: String,
        props: [String: PropValue],
        style: SvgInheritedStyle,
        transform: CGAffineTransform?,
        text: String,
        in ctx: inout GraphicsContext,
        guides: inout LabelGuides
    ) {
        let lowerTag = tag.lowercased()
        let fallback = config.tokens.semanticForegroundColor(for: "default")
        let rawFill = style.fill
        let rawStroke = style.stroke
        let fill: Color? = rawFill != nil
            ? resolveSvgColor(rawFill, fallback: fallback)
            : (lowerTag == "line" || lowerTag == "polyline" ? nil : fallback)
        let stroke: Color? = rawStroke != nil
            ? resolveSvgColor(rawStroke, fallback: fallback)
            : ((lowerTag == "line" || lowerTag == "polyline") ? fallback : nil)
        let lineWidth = style.strokeWidth ?? 1.8
        let opacity = min(1, max(0, Double(svgNum(props, "opacity", default: 1.0))))
        let fillOpacity = style.fillOpacity ?? 1.0
        let strokeOpacity = style.strokeOpacity ?? 1.0
        let lineCap = parseLineCap(style.strokeLinecap)
        let lineJoin = parseLineJoin(style.strokeLinejoin)
        let dash: [CGFloat] = (style.strokeDasharray ?? "")
            .replacingOccurrences(of: ",", with: " ")
            .split(whereSeparator: { $0.isWhitespace })
            .compactMap { raw -> CGFloat? in
                guard let v = Double(raw), v.isFinite, v >= 0 else { return nil }
                return CGFloat(v)
            }

        func paint(_ path: Path) {
            ctx.drawLayer { layer in
                layer.opacity = opacity
                if let transform { layer.concatenate(transform) }
                if let fill, fillOpacity > 0 {
                    layer.fill(path, with: .color(fill.opacity(fillOpacity)))
                }
                if let stroke, lineWidth > 0, strokeOpacity > 0 {
                    layer.stroke(
                        path,
                        with: .color(stroke.opacity(strokeOpacity)),
                        style: StrokeStyle(lineWidth: lineWidth, lineCap: lineCap, lineJoin: lineJoin, dash: dash)
                    )
                }
            }
        }

        switch lowerTag {
        case "path":
            if let d = props["d"]?.stringValue {
                paint(SvgPathParser.parse(d))
            }
        case "rect":
            let x = svgNum(props, "x")
            let y = svgNum(props, "y")
            let w = svgNum(props, "width")
            let h = svgNum(props, "height")
            guard w > 0, h > 0 else { return }
            let rx = svgNum(props, "rx", alt: "ry")
            let rect = CGRect(x: x, y: y, width: w, height: h)
            if opacity > 0 && (fill != nil || stroke != nil) && transform == nil {
                guides.register(rect)
            }
            paint(rx > 0 ? Path(roundedRect: rect, cornerRadius: rx) : Path(rect))
        case "circle":
            let cx = svgNum(props, "cx")
            let cy = svgNum(props, "cy")
            let r = svgNum(props, "r")
            guard r > 0 else { return }
            paint(Path(ellipseIn: CGRect(x: cx - r, y: cy - r, width: r * 2, height: r * 2)))
        case "line":
            var p = Path()
            p.move(to: CGPoint(x: svgNum(props, "x1"), y: svgNum(props, "y1")))
            p.addLine(to: CGPoint(x: svgNum(props, "x2"), y: svgNum(props, "y2")))
            paint(p)
        case "polyline", "polygon":
            let pts = SvgPathParser.parsePoints(props["points"]?.stringValue ?? "")
            guard pts.count >= 2 else { return }
            var p = Path()
            p.addLines(pts)
            if lowerTag == "polygon" { p.closeSubpath() }
            paint(p)
        case "text":
            guard let textColor = fill, fillOpacity > 0 else { return }
            let x = svgNum(props, "x")
            let y = svgNum(props, "y")
            let fontSize = max(8, style.fontSize ?? 12)
            let weightRaw = (style.fontWeight ?? "").lowercased()
            let weight: Font.Weight = (weightRaw == "bold" || weightRaw == "700" || weightRaw == "800")
                ? .bold
                : ((weightRaw == "semibold" || weightRaw == "600" || weightRaw == "medium" || weightRaw == "500") ? .semibold : .regular)
            let anchorRaw = (style.textAnchor ?? "start").lowercased()
            let hAnchor: CGFloat = anchorRaw == "middle" ? 0.5 : (anchorRaw == "end" ? 1.0 : 0.0)
            let baseRaw = (style.dominantBaseline ?? "").lowercased()
            let vAnchor: CGFloat = (baseRaw == "middle" || baseRaw == "central") ? 0.5 : (baseRaw == "hanging" ? 0.15 : 0.76)
            let resolved = ctx.resolve(SwiftUI.Text(text).font(.system(size: fontSize, weight: weight)).foregroundStyle(textColor.opacity(fillOpacity)))
            let center = CGPoint(x: x, y: y)
            let anchor = UnitPoint(x: hAnchor, y: vAnchor)
            var drawing = ctx
            drawing.opacity *= opacity
            if let transform { drawing.concatenate(transform) }
            if hAnchor == 0.5 && transform == nil,
               let available = guides.measure(at: center, fontSize: fontSize) {
                let width = resolved.measure(in: CGSize(width: 1_000_000, height: 1_000_000)).width
                if width > available, width.isFinite {
                    // Only tighten a centered label inside its authored box.
                    // Avoid scaling an entire drawing to solve a local overrun.
                    let factor = max(0.72, available / width)
                    drawing.translateBy(x: x, y: y)
                    drawing.scaleBy(x: factor, y: max(0.86, factor))
                    drawing.draw(resolved, at: .zero, anchor: anchor)
                    return
                }
            }
            drawing.draw(resolved, at: center, anchor: anchor)
        default:
            break
        }
    }
}

// Look only at recent, centered rectangles in this drawing group. An axis
// entry or a freely positioned label must keep its original geometry.
struct LabelGuides {
    private var frames: [CGRect] = []

    mutating func register(_ rect: CGRect) {
        guard rect.width > 0, rect.height > 0, rect.midX.isFinite, rect.midY.isFinite else { return }
        if frames.count == 32 { frames.removeFirst() }
        frames.append(rect)
    }

    func measure(at point: CGPoint, fontSize: CGFloat) -> CGFloat? {
        let enclosing = frames.filter { rect in
            rect.contains(point) && abs(rect.midX - point.x) <= 0.5
                && rect.width >= 3 * fontSize && rect.height >= 1.5 * fontSize
        }
        guard let box = enclosing.min(by: { $0.width < $1.width }) else { return nil }
        return box.width - max(8, min(box.width * 0.14, fontSize * 1.15))
    }
}
