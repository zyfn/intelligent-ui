import CoreGraphics
import Foundation
import IntelligentUICore
import SwiftUI

/// Deterministically sizes `<Svg>` from the proposed container width and `viewBox` aspect ratio
/// without collapsing under `.greatestFiniteMagnitude` vertical measurement passes.
struct SvgAspectRatioBox: Layout {
    let aspectRatio: CGFloat
    let defaultWidth: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let safeRatio = max(0.05, aspectRatio)
        let w: CGFloat = if let pw = proposal.width, pw.isFinite, pw > 0 {
            pw
        } else {
            max(48, min(defaultWidth, 345))
        }
        return CGSize(width: w, height: max(4, ceil(w / safeRatio)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let childProposal = ProposedViewSize(width: bounds.width, height: bounds.height)
        for subview in subviews {
            subview.place(at: bounds.origin, proposal: childProposal)
        }
    }
}

/// Zero-XSS pure-Swift SVG `<path d="...">` parser and attribute helper.
/// Supports M/m, L/l, H/h, V/v, C/c, S/s, Q/q, T/t, A/a, and Z/z commands.
enum SvgPathParser {
    private static let paths = SourceArtifacts<Path>(count: 256, cost: 2_000_000)
    private static let points = SourceArtifacts<[CGPoint]>(count: 128, cost: 1_000_000)

    static func parse(_ d: String) -> Path {
        paths.value(for: d) { buildPath(d) }
    }

    private static func buildPath(_ d: String) -> Path {
        let tokens = tokenize(d)
        var path = Path()
        var idx = 0
        var cmd: Character = " "
        var current = CGPoint.zero
        var subpathStart = CGPoint.zero
        var lastCubicControl: CGPoint?
        var lastQuadControl: CGPoint?

        func hasNumber() -> Bool {
            guard idx < tokens.count, let v = Double(tokens[idx]) else { return false }
            return v.isFinite
        }

        func nextNum() -> CGFloat? {
            guard idx < tokens.count, let v = Double(tokens[idx]), v.isFinite else { return nil }
            idx += 1
            return CGFloat(v)
        }

        while idx < tokens.count {
            let loopStartIdx = idx
            let tok = tokens[idx]
            if tok.count == 1, let ch = tok.first, ch.isLetter {
                cmd = ch
                idx += 1
            } else if cmd == " " {
                idx += 1
                continue
            }

            switch cmd {
            case "M", "m":
                guard let x = nextNum(), let y = nextNum() else { break }
                let pt = cmd == "m" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.move(to: pt)
                current = pt
                subpathStart = pt
                lastCubicControl = nil
                lastQuadControl = nil
                // Subsequent coordinate pairs after M/m are implicit L/l
                cmd = cmd == "m" ? "l" : "L"

            case "L", "l":
                guard let x = nextNum(), let y = nextNum() else { break }
                let pt = cmd == "l" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addLine(to: pt)
                current = pt
                lastCubicControl = nil
                lastQuadControl = nil

            case "H", "h":
                guard let x = nextNum() else { break }
                let nx = cmd == "h" ? current.x + x : x
                let pt = CGPoint(x: nx, y: current.y)
                path.addLine(to: pt)
                current = pt
                lastCubicControl = nil
                lastQuadControl = nil

            case "V", "v":
                guard let y = nextNum() else { break }
                let ny = cmd == "v" ? current.y + y : y
                let pt = CGPoint(x: current.x, y: ny)
                path.addLine(to: pt)
                current = pt
                lastCubicControl = nil
                lastQuadControl = nil

            case "C", "c":
                guard let x1 = nextNum(), let y1 = nextNum(),
                      let x2 = nextNum(), let y2 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { break }
                let rel = cmd == "c"
                let c1 = rel ? CGPoint(x: current.x + x1, y: current.y + y1) : CGPoint(x: x1, y: y1)
                let c2 = rel ? CGPoint(x: current.x + x2, y: current.y + y2) : CGPoint(x: x2, y: y2)
                let end = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addCurve(to: end, control1: c1, control2: c2)
                current = end
                lastCubicControl = c2
                lastQuadControl = nil

            case "S", "s":
                guard let x2 = nextNum(), let y2 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { break }
                let rel = cmd == "s"
                let c1: CGPoint = if let prev = lastCubicControl {
                    CGPoint(x: 2 * current.x - prev.x, y: 2 * current.y - prev.y)
                } else {
                    current
                }
                let c2 = rel ? CGPoint(x: current.x + x2, y: current.y + y2) : CGPoint(x: x2, y: y2)
                let end = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addCurve(to: end, control1: c1, control2: c2)
                current = end
                lastCubicControl = c2
                lastQuadControl = nil

            case "Q", "q":
                guard let x1 = nextNum(), let y1 = nextNum(),
                      let x = nextNum(), let y = nextNum() else { break }
                let rel = cmd == "q"
                let c = rel ? CGPoint(x: current.x + x1, y: current.y + y1) : CGPoint(x: x1, y: y1)
                let end = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addQuadCurve(to: end, control: c)
                current = end
                lastQuadControl = c
                lastCubicControl = nil

            case "T", "t":
                guard let x = nextNum(), let y = nextNum() else { break }
                let rel = cmd == "t"
                let c: CGPoint = if let prev = lastQuadControl {
                    CGPoint(x: 2 * current.x - prev.x, y: 2 * current.y - prev.y)
                } else {
                    current
                }
                let end = rel ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                path.addQuadCurve(to: end, control: c)
                current = end
                lastQuadControl = c
                lastCubicControl = nil

            case "A", "a":
                guard let rx = nextNum(), let ry = nextNum(),
                      let xRot = nextNum(),
                      let largeArc = nextNum(), let sweep = nextNum(),
                      let x = nextNum(), let y = nextNum() else { break }
                let end = cmd == "a" ? CGPoint(x: current.x + x, y: current.y + y) : CGPoint(x: x, y: y)
                appendEllipticalArc(
                    to: &path,
                    from: current,
                    to: end,
                    rx: abs(rx),
                    ry: abs(ry),
                    xAxisRotationDegrees: xRot,
                    largeArc: largeArc != 0,
                    sweep: sweep != 0
                )
                current = end
                lastCubicControl = nil
                lastQuadControl = nil

            case "Z", "z":
                path.closeSubpath()
                current = subpathStart
                lastCubicControl = nil
                lastQuadControl = nil
                if !hasNumber() {
                    cmd = " "
                }

            default:
                cmd = " "
            }

            // Guarantee strict monotonic progress even on malformed or truncated tokens (e.g. "M 10 20 L -").
            if idx == loopStartIdx {
                idx += 1
                cmd = " "
            }
        }
        return path
    }

    static func parsePoints(_ raw: String) -> [CGPoint] {
        points.value(for: raw) { buildPoints(raw) }
    }

    private static func buildPoints(_ raw: String) -> [CGPoint] {
        let nums = raw
            .replacingOccurrences(of: ",", with: " ")
            .split(whereSeparator: { $0.isWhitespace })
            .compactMap { Double($0) }
        var pts: [CGPoint] = []
        var i = 0
        while i + 1 < nums.count {
            pts.append(CGPoint(x: nums[i], y: nums[i + 1]))
            i += 2
        }
        return pts
    }

    /// Parses standard SVG 2D `transform` lists (`translate`, `scale`, `rotate`, `matrix`, `skewX`, `skewY`).
    nonisolated static func parseTransform(_ raw: String?) -> CGAffineTransform? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let regex = try? NSRegularExpression(pattern: #"([a-zA-Z]+)\s*\(([^)]*)\)"#) else {
            return nil
        }
        let ns = trimmed as NSString
        let matches = regex.matches(in: trimmed, range: NSRange(location: 0, length: ns.length))
        guard !matches.isEmpty else { return nil }

        var combined = CGAffineTransform.identity
        var applied = false

        for m in matches {
            let fn = ns.substring(with: m.range(at: 1)).lowercased()
            let argsStr = ns.substring(with: m.range(at: 2))
            let nums = argsStr
                .replacingOccurrences(of: ",", with: " ")
                .split(whereSeparator: { $0.isWhitespace })
                .compactMap { Double($0) }
                .filter(\.isFinite)
                .map { CGFloat($0) }
            guard !nums.isEmpty else { continue }

            let next: CGAffineTransform?
            switch fn {
            case "translate":
                let tx = nums[0]
                let ty = nums.count > 1 ? nums[1] : 0
                next = CGAffineTransform(translationX: tx, y: ty)
            case "scale":
                let sx = nums[0]
                let sy = nums.count > 1 ? nums[1] : sx
                next = CGAffineTransform(scaleX: sx, y: sy)
            case "rotate":
                let rad = nums[0] * .pi / 180.0
                if nums.count >= 3 {
                    let cx = nums[1]
                    let cy = nums[2]
                    next = CGAffineTransform(translationX: cx, y: cy)
                        .rotated(by: rad)
                        .translatedBy(x: -cx, y: -cy)
                } else {
                    next = CGAffineTransform(rotationAngle: rad)
                }
            case "matrix":
                guard nums.count >= 6 else { next = nil; break }
                next = CGAffineTransform(a: nums[0], b: nums[1], c: nums[2], d: nums[3], tx: nums[4], ty: nums[5])
            case "skewx":
                next = CGAffineTransform(a: 1, b: 0, c: tan(nums[0] * .pi / 180.0), d: 1, tx: 0, ty: 0)
            case "skewy":
                next = CGAffineTransform(a: 1, b: tan(nums[0] * .pi / 180.0), c: 0, d: 1, tx: 0, ty: 0)
            default:
                next = nil
            }
            if let next {
                // SVG transforms apply left-to-right to the coordinate system: C_new = next * C_old in CoreGraphics row-vector convention.
                combined = next.concatenating(combined)
                applied = true
            }
        }
        return applied ? combined : nil
    }

    struct ParsedRGBA: Equatable, Sendable {
        let r: Double
        let g: Double
        let b: Double
        let a: Double
    }

    nonisolated static func parseColorRGBA(_ raw: String?) -> ParsedRGBA? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed.isEmpty || trimmed == "none" || trimmed == "transparent" || trimmed == "currentcolor" {
            return nil
        }

        if trimmed.hasPrefix("#") {
            let hex = String(trimmed.dropFirst())
            switch hex.count {
            case 3:
                guard let val = UInt64(hex, radix: 16) else { return nil }
                return ParsedRGBA(
                    r: Double((val >> 8) & 0xF) / 15.0,
                    g: Double((val >> 4) & 0xF) / 15.0,
                    b: Double(val & 0xF) / 15.0,
                    a: 1.0
                )
            case 4:
                guard let val = UInt64(hex, radix: 16) else { return nil }
                return ParsedRGBA(
                    r: Double((val >> 12) & 0xF) / 15.0,
                    g: Double((val >> 8) & 0xF) / 15.0,
                    b: Double((val >> 4) & 0xF) / 15.0,
                    a: Double(val & 0xF) / 15.0
                )
            case 6:
                guard let val = UInt64(hex, radix: 16) else { return nil }
                return ParsedRGBA(
                    r: Double((val >> 16) & 0xFF) / 255.0,
                    g: Double((val >> 8) & 0xFF) / 255.0,
                    b: Double(val & 0xFF) / 255.0,
                    a: 1.0
                )
            case 8:
                guard let val = UInt64(hex, radix: 16) else { return nil }
                return ParsedRGBA(
                    r: Double((val >> 24) & 0xFF) / 255.0,
                    g: Double((val >> 16) & 0xFF) / 255.0,
                    b: Double((val >> 8) & 0xFF) / 255.0,
                    a: Double(val & 0xFF) / 255.0
                )
            default:
                return nil
            }
        }

        let inner: String?
        if trimmed.hasPrefix("rgba("), trimmed.hasSuffix(")") {
            inner = String(trimmed.dropFirst(5).dropLast())
        } else if trimmed.hasPrefix("rgb("), trimmed.hasSuffix(")") {
            inner = String(trimmed.dropFirst(4).dropLast())
        } else {
            inner = nil
        }

        if let inner {
            let tokens = inner
                .replacingOccurrences(of: ",", with: " ")
                .replacingOccurrences(of: "/", with: " ")
                .split(whereSeparator: { $0.isWhitespace })
                .map(String.init)
            guard tokens.count == 3 || tokens.count == 4 else { return nil }

            func parseChannel(_ token: String) -> Double? {
                if token.hasSuffix("%") {
                    guard let pct = Double(token.dropLast()), pct.isFinite else { return nil }
                    return min(1.0, max(0.0, pct / 100.0))
                }
                guard let val = Double(token), val.isFinite else { return nil }
                return min(1.0, max(0.0, val / 255.0))
            }

            func parseAlpha(_ token: String) -> Double? {
                if token.hasSuffix("%") {
                    guard let pct = Double(token.dropLast()), pct.isFinite else { return nil }
                    return min(1.0, max(0.0, pct / 100.0))
                }
                guard let val = Double(token), val.isFinite else { return nil }
                return min(1.0, max(0.0, val))
            }

            guard let r = parseChannel(tokens[0]),
                  let g = parseChannel(tokens[1]),
                  let b = parseChannel(tokens[2]) else {
                return nil
            }
            let a: Double
            if tokens.count == 4 {
                guard let parsedA = parseAlpha(tokens[3]) else { return nil }
                a = parsedA
            } else {
                a = 1.0
            }
            return ParsedRGBA(r: r, g: g, b: b, a: a)
        }

        return nil
    }

    static func parseColor(_ raw: String?, fallback: Color) -> Color? {
        guard let raw else { return nil }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if trimmed.isEmpty || trimmed == "none" || trimmed == "transparent" { return nil }
        if trimmed == "currentcolor" { return fallback }
        if let rgba = parseColorRGBA(trimmed) {
            return Color(red: rgba.r, green: rgba.g, blue: rgba.b, opacity: rgba.a)
        }
        switch trimmed {
        case "black": return .black
        case "white": return .white
        case "red": return .red
        case "blue": return .blue
        case "green": return .green
        case "orange": return .orange
        case "yellow": return .yellow
        case "purple": return .purple
        case "gray", "grey": return .gray
        default: return fallback
        }
    }

    private static func tokenize(_ d: String) -> [String] {
        var out: [String] = []
        let chars = Array(d)
        var i = 0
        while i < chars.count {
            let ch = chars[i]
            if ch.isWhitespace || ch == "," {
                i += 1
                continue
            }
            if ch.isLetter {
                out.append(String(ch))
                i += 1
                continue
            }
            if ch == "-" || ch == "+" || ch == "." || ch.isNumber {
                var num = String(ch)
                var hasDot = ch == "."
                var hasExp = false
                i += 1
                while i < chars.count {
                    let c = chars[i]
                    if c.isNumber {
                        num.append(c)
                        i += 1
                    } else if c == "." && !hasDot && !hasExp {
                        hasDot = true
                        num.append(c)
                        i += 1
                    } else if (c == "e" || c == "E") && !hasExp {
                        hasExp = true
                        num.append(c)
                        i += 1
                        if i < chars.count && (chars[i] == "+" || chars[i] == "-") {
                            num.append(chars[i])
                            i += 1
                        }
                    } else {
                        break
                    }
                }
                out.append(num)
                continue
            }
            i += 1
        }
        return out
    }

    /// Standard SVG W3C F.6.5 endpoint-to-center elliptical arc approximated as cubic Beziers.
    private static func appendEllipticalArc(
        to path: inout Path,
        from p1: CGPoint,
        to p2: CGPoint,
        rx rawRx: CGFloat,
        ry rawRy: CGFloat,
        xAxisRotationDegrees: CGFloat,
        largeArc: Bool,
        sweep: Bool
    ) {
        if rawRx < 1e-6 || rawRy < 1e-6 || (abs(p1.x - p2.x) < 1e-6 && abs(p1.y - p2.y) < 1e-6) {
            path.addLine(to: p2)
            return
        }
        let phi = xAxisRotationDegrees * .pi / 180.0
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let dx2 = (p1.x - p2.x) / 2.0
        let dy2 = (p1.y - p2.y) / 2.0
        let x1p = cosPhi * dx2 + sinPhi * dy2
        let y1p = -sinPhi * dx2 + cosPhi * dy2

        var rx = rawRx
        var ry = rawRy
        let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if lambda > 1.0 {
            let root = sqrt(lambda)
            rx *= root
            ry *= root
        }

        let rx2 = rx * rx
        let ry2 = ry * ry
        let x1p2 = x1p * x1p
        let y1p2 = y1p * y1p
        let num = max(0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
        let den = max(1e-9, rx2 * y1p2 + ry2 * x1p2)
        let sign: CGFloat = (largeArc == sweep) ? -1.0 : 1.0
        let coef = sign * sqrt(num / den)
        let cxp = coef * (rx * y1p / ry)
        let cyp = coef * -(ry * x1p / rx)

        let cx = cosPhi * cxp - sinPhi * cyp + (p1.x + p2.x) / 2.0
        let cy = sinPhi * cxp + cosPhi * cyp + (p1.y + p2.y) / 2.0

        func angle(_ ux: CGFloat, _ uy: CGFloat, _ vx: CGFloat, _ vy: CGFloat) -> CGFloat {
            let dot = ux * vx + uy * vy
            let mag = max(1e-9, sqrt(ux * ux + uy * uy) * sqrt(vx * vx + vy * vy))
            let clamped = min(1.0, max(-1.0, dot / mag))
            let a = acos(clamped)
            return (ux * vy - uy * vx) < 0 ? -a : a
        }

        let ux = (x1p - cxp) / rx
        let uy = (y1p - cyp) / ry
        let vx = (-x1p - cxp) / rx
        let vy = (-y1p - cyp) / ry
        let theta1 = angle(1, 0, ux, uy)
        var dTheta = angle(ux, uy, vx, vy)
        if !sweep && dTheta > 0 { dTheta -= 2 * .pi }
        else if sweep && dTheta < 0 { dTheta += 2 * .pi }

        guard theta1.isFinite, dTheta.isFinite, cx.isFinite, cy.isFinite, rx.isFinite, ry.isFinite else {
            path.addLine(to: p2)
            return
        }
        let rawSegments = ceil(abs(dTheta) / (.pi / 2.0))
        guard rawSegments.isFinite, let intSegments = PropValue.safeInt(rawSegments) else {
            path.addLine(to: p2)
            return
        }
        let segments = max(1, min(64, intSegments))
        let delta = dTheta / CGFloat(segments)
        let alpha = (4.0 / 3.0) * tan(delta / 4.0)

        for seg in 0..<segments {
            let t1 = theta1 + CGFloat(seg) * delta
            let t2 = t1 + delta
            let c1x = cos(t1) - alpha * sin(t1)
            let c1y = sin(t1) + alpha * cos(t1)
            let c2x = cos(t2) + alpha * sin(t2)
            let c2y = sin(t2) - alpha * cos(t2)
            let ex = cos(t2)
            let ey = sin(t2)

            func mapPt(_ px: CGFloat, _ py: CGFloat) -> CGPoint {
                let sx = rx * px
                let sy = ry * py
                return CGPoint(x: cosPhi * sx - sinPhi * sy + cx, y: sinPhi * sx + cosPhi * sy + cy)
            }

            path.addCurve(to: mapPt(ex, ey), control1: mapPt(c1x, c1y), control2: mapPt(c2x, c2y))
        }
    }
}
