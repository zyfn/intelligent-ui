import Foundation
import IntelligentUICore
import SwiftUI

/// Lightweight native LaTeX math parser & SwiftUI typesetter supporting fractions (`\frac`),
/// square roots (`\sqrt`), superscripts (`^`), subscripts (`_`), Greek letters, and operators.
indirect enum MathNode: Equatable, Sendable {
    case text(String)
    case sequence([MathNode])
    case fraction(numerator: MathNode, denominator: MathNode)
    case sqrt(MathNode)
    case script(base: MathNode, sup: MathNode?, sub: MathNode?)

    /// Renders inline math as native concatenatable `SwiftUI.Text` with baseline-shifted
    /// subscripts and superscripts so formulas flow and wrap naturally inside prose paragraphs.
    func inlineSwiftUIText(baseSize: CGFloat, color: Color, baseline: CGFloat = 0) -> SwiftUI.Text {
        switch self {
        case let .text(str):
            return SwiftUI.Text(str)
                .font(.system(size: baseSize, design: .serif))
                .foregroundStyle(color)
                .baselineOffset(baseline)

        case let .sequence(children):
            var acc = SwiftUI.Text("")
            for child in children {
                acc = acc + child.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
            }
            return acc

        case let .fraction(num, den):
            let numText = num.needsParensInInlineFraction
                ? SwiftUI.Text("(").font(.system(size: baseSize, design: .serif)).foregroundStyle(color).baselineOffset(baseline)
                    + num.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
                    + SwiftUI.Text(")").font(.system(size: baseSize, design: .serif)).foregroundStyle(color).baselineOffset(baseline)
                : num.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
            let denText = den.needsParensInInlineFraction
                ? SwiftUI.Text("(").font(.system(size: baseSize, design: .serif)).foregroundStyle(color).baselineOffset(baseline)
                    + den.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
                    + SwiftUI.Text(")").font(.system(size: baseSize, design: .serif)).foregroundStyle(color).baselineOffset(baseline)
                : den.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
            let slash = SwiftUI.Text("/")
                .font(.system(size: baseSize, design: .serif))
                .foregroundStyle(color)
                .baselineOffset(baseline)
            return numText + slash + denText

        case let .sqrt(inner):
            let rad = SwiftUI.Text("√")
                .font(.system(size: baseSize, design: .serif))
                .foregroundStyle(color)
                .baselineOffset(baseline)
            return rad + inner.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)

        case let .script(base, sup, sub):
            var out = base.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
            let scriptSize = max(9.5, baseSize * 0.72)
            if let sub {
                out = out + sub.inlineSwiftUIText(
                    baseSize: scriptSize,
                    color: color,
                    baseline: baseline - baseSize * 0.20
                )
            }
            if let sup {
                out = out + sup.inlineSwiftUIText(
                    baseSize: scriptSize,
                    color: color,
                    baseline: baseline + baseSize * 0.32
                )
            }
            return out
        }
    }

    private var needsParensInInlineFraction: Bool {
        switch self {
        case let .text(s):
            return s.count > 2 && (s.contains("+") || s.contains("-") || s.contains(" "))
        case let .sequence(items):
            return items.count > 1
        default:
            return false
        }
    }
}

enum MathParser {
    private static let symbols: [String: String] = [
        "alpha": "α", "beta": "β", "gamma": "γ", "delta": "δ", "epsilon": "ε",
        "varepsilon": "ε", "zeta": "ζ", "eta": "η", "theta": "θ", "iota": "ι",
        "kappa": "κ", "lambda": "λ", "mu": "μ", "nu": "ν", "xi": "ξ",
        "pi": "π", "rho": "ρ", "sigma": "σ", "tau": "τ", "upsilon": "υ",
        "phi": "φ", "varphi": "φ", "chi": "χ", "psi": "ψ", "omega": "ω",
        "Gamma": "Γ", "Delta": "Δ", "Theta": "Θ", "Lambda": "Λ", "Xi": "Ξ",
        "Pi": "Π", "Sigma": "Σ", "Phi": "Φ", "Psi": "Ψ", "Omega": "Ω",
        "pm": "±", "mp": "∓", "times": "×", "div": "÷", "cdot": "·",
        "leq": "≤", "le": "≤", "geq": "≥", "ge": "≥", "neq": "≠", "ne": "≠",
        "approx": "≈", "equiv": "≡", "sim": "∼", "infty": "∞", "partial": "∂",
        "nabla": "∇", "sum": "∑", "prod": "∏", "int": "∫", "to": "→",
        "rightarrow": "→", "leftarrow": "←", "Rightarrow": "⇒", "Leftarrow": "⇐",
        "longrightarrow": "⟶", "longleftarrow": "⟵", "Longrightarrow": " ⟹ ", "Longleftarrow": " ⟸ ",
        "leftrightarrow": "↔", "Leftrightarrow": "⇔", "longleftrightarrow": "⟷", "Longleftrightarrow": " ⟺ ",
        "iff": " ⟺ ", "implies": " ⟹ ", "propto": "∝",
        "in": "∈", "notin": "∉", "subset": "⊂", "subseteq": "⊆",
        "cup": "∪", "cap": "∩", "forall": "∀", "exists": "∃", "ldots": "…", "dots": "…",
        "cdots": "⋯", "degree": "°", "circ": "∘", "angle": "∠", "perp": "⊥", "parallel": "∥",
    ]

    private static let cache = SourceArtifacts<MathNode>(count: 128, cost: 1_000_000)

    static func parse(_ input: String) -> MathNode {
        cache.value(for: input) {
            let chars = Array(input)
            var idx = 0
            return parseSequence(chars, &idx, stopAtBrace: false)
        }
    }

    private static func parseSequence(_ chars: [Character], _ idx: inout Int, stopAtBrace: Bool) -> MathNode {
        var items: [MathNode] = []
        while idx < chars.count {
            let ch = chars[idx]
            if stopAtBrace && ch == "}" {
                idx += 1
                break
            }
            if ch == "$" {
                idx += 1
                continue
            }
            guard var atom = parseAtom(chars, &idx) else { continue }
            var sup: MathNode?
            var sub: MathNode?
            while idx < chars.count {
                skipSpaces(chars, &idx)
                guard idx < chars.count else { break }
                if chars[idx] == "^" {
                    idx += 1
                    sup = parseScriptArgument(chars, &idx)
                } else if chars[idx] == "_" {
                    idx += 1
                    sub = parseScriptArgument(chars, &idx)
                } else {
                    break
                }
            }
            if sup != nil || sub != nil {
                atom = .script(base: atom, sup: sup, sub: sub)
            }
            items.append(atom)
        }
        return items.count == 1 ? items[0] : .sequence(items)
    }

    /// TeX rule: unbraced `^` / `_` (`p_0=101325`, `10^4`) consumes a single token/character,
    /// whereas `{...}` (`10^{-3}`, `\Delta_{\mathrm{vap}}`) consumes the balanced group.
    private static func parseScriptArgument(_ chars: [Character], _ idx: inout Int) -> MathNode? {
        skipSpaces(chars, &idx)
        guard idx < chars.count else { return nil }
        let ch = chars[idx]
        if ch == "{" || ch == "\\" {
            return parseAtom(chars, &idx)
        }
        if ch == "}" || ch == "$" {
            return nil
        }
        idx += 1
        return .text(String(ch))
    }

    private static func parseAtom(_ chars: [Character], _ idx: inout Int) -> MathNode? {
        skipSpaces(chars, &idx)
        guard idx < chars.count else { return nil }
        let ch = chars[idx]

        if ch == "{" {
            idx += 1
            return parseSequence(chars, &idx, stopAtBrace: true)
        }
        if ch == "\\" {
            idx += 1
            guard idx < chars.count else { return .text("\\") }
            if !chars[idx].isLetter {
                let escaped = String(chars[idx])
                idx += 1
                if escaped == "!" {
                    return .text("")
                }
                if escaped == "," || escaped == ";" || escaped == " " || escaped == ":" {
                    return .text(" ")
                }
                return .text(escaped)
            }
            var cmd = ""
            while idx < chars.count && chars[idx].isLetter {
                cmd.append(chars[idx])
                idx += 1
            }
            if cmd == "frac" || cmd == "dfrac" || cmd == "tfrac" {
                let num = parseAtom(chars, &idx) ?? .text("")
                let den = parseAtom(chars, &idx) ?? .text("")
                return .fraction(numerator: num, denominator: den)
            }
            if cmd == "sqrt" {
                let inner = parseAtom(chars, &idx) ?? .text("")
                return .sqrt(inner)
            }
            if cmd == "color" || cmd == "textcolor" {
                _ = parseAtom(chars, &idx)
                return parseAtom(chars, &idx) ?? .text("")
            }
            if ["text", "mathrm", "mathbf", "mathit", "mathsf", "mathcal", "textbf", "textit", "operatorname", "boxed", "underline", "overline"].contains(cmd) {
                return parseAtom(chars, &idx) ?? .text("")
            }
            if ["displaystyle", "textstyle", "scriptstyle", "limits", "nolimits"].contains(cmd) {
                return .text("")
            }
            if cmd == "quad" || cmd == "qquad" {
                return .text("  ")
            }
            if cmd == "left" || cmd == "right" {
                return parseAtom(chars, &idx)
            }
            if let sym = symbols[cmd] {
                return .text(sym)
            }
            return .text(cmd)
        }
        if ch == "}" {
            idx += 1
            return nil
        }

        // Accumulate plain run stopping before special characters or script operators
        var run = String(ch)
        idx += 1
        while idx < chars.count {
            let next = chars[idx]
            if next == "\\" || next == "{" || next == "}" || next == "^" || next == "_" || next == "$" {
                break
            }
            // Keep single atom before ^ or _ so `x^2` attaches `^2` to `x`, not `a+x`.
            if idx + 1 < chars.count && (chars[idx + 1] == "^" || chars[idx + 1] == "_") {
                break
            }
            run.append(next)
            idx += 1
        }
        return .text(run)
    }

    private static func skipSpaces(_ chars: [Character], _ idx: inout Int) {
        while idx < chars.count && chars[idx].isWhitespace {
            idx += 1
        }
    }
}

struct MathNodeView: View {
    let node: MathNode
    let baseSize: CGFloat
    let color: Color

    var body: some View {
        renderedNode
    }

    private var renderedNode: AnyView {
        switch node {
        case let .text(str):
            return AnyView(
                SwiftUI.Text(str)
                    .font(.system(size: baseSize, design: .serif))
                    .foregroundStyle(color)
                    .fixedSize(horizontal: true, vertical: true)
            )

        case let .sequence(children):
            return AnyView(
                HStack(alignment: .center, spacing: 1.5) {
                    ForEach(Array(children.enumerated()), id: \.offset) { _, child in
                        MathNodeView(node: child, baseSize: baseSize, color: color)
                    }
                }
            )

        case let .fraction(num, den):
            return AnyView(
                VStack(spacing: 2) {
                    MathNodeView(node: num, baseSize: max(10, baseSize * 0.82), color: color)
                    Rectangle()
                        .fill(color.opacity(0.85))
                        .frame(height: 1)
                        .padding(.horizontal, 2)
                    MathNodeView(node: den, baseSize: max(10, baseSize * 0.82), color: color)
                }
                .fixedSize(horizontal: true, vertical: false)
            )

        case let .sqrt(inner):
            return AnyView(
                HStack(alignment: .center, spacing: 1) {
                    SwiftUI.Text("√")
                        .font(.system(size: baseSize * 1.12, weight: .light, design: .serif))
                        .foregroundStyle(color)
                    MathNodeView(node: inner, baseSize: baseSize, color: color)
                        .padding(.top, 2)
                        .overlay(alignment: .top) {
                            Rectangle()
                                .fill(color.opacity(0.85))
                                .frame(height: 1)
                        }
                }
            )

        case let .script(base, sup, sub):
            return AnyView(
                HStack(alignment: .center, spacing: 0.5) {
                    MathNodeView(node: base, baseSize: baseSize, color: color)
                    VStack(alignment: .leading, spacing: 0) {
                        if let sup {
                            MathNodeView(node: sup, baseSize: max(9, baseSize * 0.68), color: color)
                                .offset(y: -baseSize * 0.22)
                        }
                        if let sub {
                            MathNodeView(node: sub, baseSize: max(9, baseSize * 0.68), color: color)
                                .offset(y: baseSize * 0.16)
                        }
                    }
                }
            )
        }
    }
}

struct MathPrimitiveView: View {
    let element: VirtualElementNode
    let config: IntelligentUIRenderConfig

    @Environment(\.iuiCardDepth) private var cardDepth

    var body: some View {
        let value = element.props["value"]?.stringValue ?? ""
        let block = element.props["block"]?.boolValue ?? false
        let parsed = MathParser.parse(value)
        let color = config.tokens.semanticForegroundColor(for: "default")
        let size = CGFloat(block ? config.tokens.bodySize + 1 : config.tokens.bodySize)
        let blockFill = cardDepth == 0
            ? config.tokens.cardSurface.swiftUIColor
            : config.tokens.cardSoftSurface.swiftUIColor
        let radius = CGFloat(config.tokens.radiusMedium)

        Group {
            if block {
                ViewThatFits(in: .horizontal) {
                    MathNodeView(node: parsed, baseSize: size, color: color)
                        .fixedSize(horizontal: true, vertical: true)
                    MathNodeView(node: parsed, baseSize: max(11.5, size * 0.84), color: color)
                        .fixedSize(horizontal: true, vertical: true)
                    ScrollView(.horizontal, showsIndicators: false) {
                        MathNodeView(node: parsed, baseSize: max(11.5, size * 0.84), color: color)
                            .fixedSize(horizontal: true, vertical: true)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .center)
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
                .background(blockFill, in: RoundedRectangle(cornerRadius: radius, style: .continuous))
                .overlay {
                    if cardDepth == 0 {
                        RoundedRectangle(cornerRadius: radius, style: .continuous)
                            .strokeBorder(config.tokens.cardBorder.swiftUIColor, lineWidth: 0.5)
                    }
                }
            } else {
                MathNodeView(node: parsed, baseSize: size, color: color)
                    .fixedSize(horizontal: true, vertical: true)
            }
        }
        .accessibilityLabel(value)
    }
}
