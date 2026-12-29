import IntelligentUICore
import SwiftUI

/// Zero-XSS native SVG geometry renderer (L10) supporting whitelisted tags
/// (`path`, `rect`, `circle`, `line`, `polyline`, `polygon`, `g`, `text`).
struct SvgPrimitiveView: View {
    let store: VirtualNodeStore
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let viewBoxRaw = element.props["viewBox"]?.stringValue ?? "0 0 100 100"
        let alt = element.props["alt"]?.stringValue ?? ""
        let propElements = element.props["elements"]?.arrayValue ?? []

        if let vb = ValidatedSvgViewBox(parsing: viewBoxRaw) {
            SvgAspectRatioBox(aspectRatio: CGFloat(vb.width / vb.height), defaultWidth: CGFloat(vb.width)) {
                Canvas { ctx, size in
                    let sx = size.width / CGFloat(vb.width)
                    let sy = size.height / CGFloat(vb.height)
                    let scale = min(sx, sy)
                    ctx.translateBy(x: -CGFloat(vb.minX) * scale, y: -CGFloat(vb.minY) * scale)
                    ctx.scaleBy(x: scale, y: scale)

                    var boxes = LabelGuides()
                    for childId in element.children {
                        guard let shape = store.element(for: childId),
                              SvgSanitizer.isAllowedElementTag(shape.type) else {
                            continue
                        }
                        drawElementNode(shape, in: &ctx, guides: &boxes)
                    }
                    for item in propElements {
                        guard let obj = item.objectValue,
                              let tag = obj["tag"]?.stringValue,
                              SvgSanitizer.isAllowedElementTag(tag) else {
                            continue
                        }
                        drawDictShape(
                            tag: tag,
                            props: obj,
                            text: obj["text"]?.stringValue ?? "",
                            in: &ctx, guides: &boxes
                        )
                    }
                }
            }
            .accessibilityLabel(alt)
        } else {
            EmptyView()
        }
    }

    private func svgNum(_ props: [String: PropValue], _ key: String, alt: String? = nil, default def: CGFloat = 0) -> CGFloat {
        for k in [key, alt].compactMap({ $0 }) {
            if let num = props[k]?.numberValue, num.isFinite { return CGFloat(num) }
            if let str = props[k]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
               let parsed = Double(str.replacingOccurrences(of: "px", with: "")),
               parsed.isFinite {
                return CGFloat(parsed)
            }
        }
        return def
    }

    private func svgStr(_ props: [String: PropValue], _ key: String, alt: String? = nil) -> String? {
        if let v = props[key]?.stringValue { return v }
        if let alt, let v = props[alt]?.stringValue { return v }
        return nil
    }

    private func drawElementNode(_ el: VirtualElementNode, in ctx: inout GraphicsContext, guides: inout LabelGuides) {
        if el.type.lowercased() == "g" {
            let childOpacity = Double(svgNum(el.props, "opacity", default: 1.0))
            ctx.drawLayer { layer in
                layer.opacity = childOpacity
                var local = LabelGuides()
                for childId in el.children {
                    if let child = store.element(for: childId), SvgSanitizer.isAllowedElementTag(child.type) {
                        drawElementNode(child, in: &layer, guides: &local)
                    }
                }
            }
            return
        }
        drawDictShape(
            tag: el.type,
            props: el.props,
            text: store.collectPlainText(nodeId: el.id),
            in: &ctx, guides: &guides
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
        text: String,
        in ctx: inout GraphicsContext, guides: inout LabelGuides
    ) {
        let lowerTag = tag.lowercased()
        let fallback = config.tokens.semanticForegroundColor(for: "default")
        let rawFill = svgStr(props, "fill")
        let rawStroke = svgStr(props, "stroke")
        let fill: Color? = rawFill != nil
            ? resolveSvgColor(rawFill, fallback: fallback)
            : (lowerTag == "line" || lowerTag == "polyline" ? nil : fallback)
        let stroke: Color? = rawStroke != nil
            ? resolveSvgColor(rawStroke, fallback: fallback)
            : ((lowerTag == "line" || lowerTag == "polyline") ? fallback : nil)
        let lineWidth = svgNum(props, "strokeWidth", alt: "stroke-width", default: 1.8)
        let opacity = Double(svgNum(props, "opacity", default: 1.0))
        let dash: [CGFloat] = (svgStr(props, "strokeDasharray", alt: "stroke-dasharray") ?? "")
            .replacingOccurrences(of: ",", with: " ")
            .split(whereSeparator: { $0.isWhitespace })
            .compactMap { Double($0).map { CGFloat($0) } }

        func paint(_ path: Path) {
            ctx.drawLayer { layer in
                layer.opacity = opacity
                if let fill {
                    layer.fill(path, with: .color(fill))
                }
                if let stroke, lineWidth > 0 {
                    layer.stroke(
                        path,
                        with: .color(stroke),
                        style: StrokeStyle(lineWidth: lineWidth, lineCap: .round, lineJoin: .round, dash: dash)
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
            if opacity > 0 && (fill != nil || stroke != nil) && props["transform"] == nil {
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
            let x = svgNum(props, "x")
            let y = svgNum(props, "y")
            let fontSize = max(8, svgNum(props, "fontSize", alt: "font-size", default: 12))
            let weightRaw = (svgStr(props, "fontWeight", alt: "font-weight") ?? "").lowercased()
            let weight: Font.Weight = (weightRaw == "bold" || weightRaw == "700" || weightRaw == "800")
                ? .bold
                : ((weightRaw == "semibold" || weightRaw == "600" || weightRaw == "medium" || weightRaw == "500") ? .semibold : .regular)
            let anchorRaw = (svgStr(props, "textAnchor", alt: "text-anchor") ?? "start").lowercased()
            let hAnchor: CGFloat = anchorRaw == "middle" ? 0.5 : (anchorRaw == "end" ? 1.0 : 0.0)
            let baseRaw = (svgStr(props, "dominantBaseline", alt: "dominant-baseline") ?? "").lowercased()
            let vAnchor: CGFloat = (baseRaw == "middle" || baseRaw == "central") ? 0.5 : (baseRaw == "hanging" ? 0.15 : 0.76)
            let textColor = (rawFill != nil ? resolveSvgColor(rawFill, fallback: fallback) : nil)
                ?? config.tokens.semanticForegroundColor(for: "default")
            let resolved = ctx.resolve(SwiftUI.Text(text).font(.system(size: fontSize, weight: weight)).foregroundStyle(textColor))
            let center = CGPoint(x: x, y: y)
            let anchor = UnitPoint(x: hAnchor, y: vAnchor)
            var drawing = ctx
            drawing.opacity *= min(1, max(0, opacity))
            if hAnchor == 0.5 && props["transform"] == nil,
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
