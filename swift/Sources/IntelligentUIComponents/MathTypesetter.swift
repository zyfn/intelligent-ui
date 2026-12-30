import Foundation
import IntelligentUICore
import SwiftUI


/// Combining characters keep short accents attached to the base in inline
/// SwiftUI.Text. Display equations draw the rule across the measured span.
enum MathAccent: Equatable, Sendable {
    case bar, vector, hat, dot, doubleDot, underline

    init?(_ command: String) {
        switch command {
        case "bar", "overline": self = .bar
        case "vec", "overrightarrow": self = .vector
        case "hat", "widehat": self = .hat
        case "dot": self = .dot
        case "ddot": self = .doubleDot
        case "underline": self = .underline
        default: return nil
        }
    }

    var mark: String {
        switch self {
        case .bar: "\u{0305}"
        case .vector: "\u{20D7}"
        case .hat: "\u{0302}"
        case .dot: "\u{0307}"
        case .doubleDot: "\u{0308}"
        case .underline: "\u{0332}"
        }
    }

    func applying(to text: String) -> String {
        guard !text.isEmpty else { return "" }
        if self == .bar || self == .underline {
            return text.map { String($0) + mark }.joined()
        }
        if self == .vector && text.count > 1 { return "→(" + text + ")" }
        return text + mark
    }
}

private struct Radical: Shape {
    let entry: CGFloat

    func path(in rect: CGRect) -> Path {
        let w = min(entry, rect.width)
        let h = rect.height
        var p = Path()
        p.move(to: CGPoint(x: 0, y: h * 0.6))
        p.addLine(to: CGPoint(x: w * 0.22, y: h * 0.54))
        p.addLine(to: CGPoint(x: w * 0.48, y: h - 1))
        p.addLine(to: CGPoint(x: w * 0.9, y: 0.6))
        p.addLine(to: CGPoint(x: rect.width, y: 0.6))
        return p
    }
}

private struct AccentRule: View {
    let kind: MathAccent
    let size: CGFloat
    let color: Color

    var body: some View {
        let weight = max(0.75, size * 0.055)
        switch kind {
        case .bar, .underline:
            Rectangle().fill(color).frame(height: weight)
        case .dot, .doubleDot:
            HStack(spacing: size * 0.12) {
                Circle().fill(color).frame(width: size * 0.13, height: size * 0.13)
                if kind == .doubleDot {
                    Circle().fill(color).frame(width: size * 0.13, height: size * 0.13)
                }
            }
        case .vector, .hat:
            Canvas { context, box in
                var path = Path()
                let middle = box.height / 2
                if kind == .hat {
                    path.move(to: CGPoint(x: 1, y: box.height - 1))
                    path.addLine(to: CGPoint(x: box.width / 2, y: 0.5))
                    path.addLine(to: CGPoint(x: box.width - 1, y: box.height - 1))
                } else {
                    let tip = box.width - 0.5
                    let wing = max(0, tip - size * 0.18)
                    path.move(to: CGPoint(x: 0, y: middle))
                    path.addLine(to: CGPoint(x: tip, y: middle))
                    path.move(to: CGPoint(x: wing, y: 0.5))
                    path.addLine(to: CGPoint(x: tip, y: middle))
                    path.addLine(to: CGPoint(x: wing, y: box.height - 0.5))
                }
                context.stroke(path, with: .color(color), style: StrokeStyle(lineWidth: weight, lineCap: .round))
            }
            .frame(height: size * 0.27)
        }
    }
}

/// Keep signs attached to negative coefficients and exponents. Plain
/// text retains hyphens. Operators can directly follow a script or fraction.
enum MathSpacing {
    static let relations = "=≈≠≤≥<>±∓×÷→⇔"
    static let operators = relations + "+−-"
    static func endsOperand(_ character: Character) -> Bool {
        !operators.contains(character) && !"([{,;:·/".contains(character)
    }

    static func display(_ source: String, size: CGFloat, afterOperand: Bool = false) -> String {
        guard source.contains(where: { operators.contains($0) }) else { return source }
        var ink = ""
        var followsOperand = afterOperand
        var previous: Character?
        var beforePrevious: Character?
        var skipSpace = false
        for raw in source {
            if raw.isWhitespace {
                if !skipSpace { ink.append(raw) }
                continue
            }
            let ch: Character = raw == "-" ? "−" : raw
            let sign = ch == "−" || ch == "+"
            let exponent = (previous == "e" || previous == "E") && beforePrevious?.isNumber == true
            let unary = sign && (!followsOperand || exponent)
            let spaced = size >= 14 && (relations.contains(ch) || (sign && !unary))
            if spaced {
                while ink.last?.isWhitespace == true { ink.removeLast() }
                ink += "\u{2009}" + String(ch) + "\u{2009}"
            } else {
                ink.append(ch)
            }
            skipSpace = spaced || unary
            followsOperand = endsOperand(ch)
            beforePrevious = previous
            previous = ch
        }
        return ink
    }
}

/// Lightweight native LaTeX math parser & SwiftUI typesetter supporting fractions (`\frac`),
/// square roots (`\sqrt`), superscripts (`^`), subscripts (`_`), Greek letters, and operators.
indirect enum MathNode: Equatable, Sendable {
    case text(String)
    case literal(String)
    case sequence([MathNode])
    case fraction(numerator: MathNode, denominator: MathNode)
    case sqrt(MathNode)
    case root(index: MathNode, inner: MathNode)
    case accent(MathAccent, MathNode)
    case script(base: MathNode, sup: MathNode?, sub: MathNode?)

    var endsOperand: Bool {
        if case let .text(s) = self {
            guard let last = s.last(where: { !$0.isWhitespace }) else { return false }
            return MathSpacing.endsOperand(last)
        }
        return true
    }

    func displayText(_ text: String, size: CGFloat, afterOperand: Bool) -> String {
        if case .literal = self { return text }
        return MathSpacing.display(text, size: size, afterOperand: afterOperand)
    }

    /// Renders inline math as native concatenatable `SwiftUI.Text` with baseline-shifted
    /// subscripts and superscripts so formulas flow and wrap naturally inside prose paragraphs.
    func inlineSwiftUIText(baseSize: CGFloat, color: Color, baseline: CGFloat = 0, afterOperand: Bool = false) -> SwiftUI.Text {
        switch self {
        case let .text(str), let .literal(str):
            return SwiftUI.Text(displayText(str, size: baseSize, afterOperand: afterOperand))
                .font(.system(size: baseSize, design: .serif))
                .foregroundStyle(color)
                .baselineOffset(baseline)

        case let .sequence(children):
            var acc = SwiftUI.Text("")
            var previous = afterOperand
            for child in children {
                acc = acc + child.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline, afterOperand: previous)
                previous = child.endsOperand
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

        case let .accent(kind, inner):
            if case let .text(value) = inner {
                return MathNode.text(kind.applying(to: value)).inlineSwiftUIText(
                    baseSize: baseSize, color: color, baseline: baseline)
            }
            // A group accent includes its scripts. Moving the accent to
            // the base changes the expression, so keep the group intact.
            let marker = kind.applying(to: "\u{25CC}")
            return MathNode.text(marker + "(").inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
                + inner.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
                + MathNode.text(")").inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
        case let .root(index, inner):
            return index.inlineSwiftUIText(baseSize: max(9, baseSize * 0.6), color: color, baseline: baseline + baseSize * 0.46)
                + MathNode.sqrt(inner).inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
        case let .sqrt(inner):
            let rad = SwiftUI.Text("√")
                .font(.system(size: baseSize, design: .serif))
                .foregroundStyle(color)
                .baselineOffset(baseline)
            if inner.needsParensInInlineFraction {
                let group = MathNode.sequence([.text("("), inner, .text(")")])
                return rad + group.inlineSwiftUIText(baseSize: baseSize, color: color, baseline: baseline)
            }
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
        "sin": "sin", "cos": "cos", "tan": "tan", "log": "log", "ln": "ln",
        "therefore": "∴", "because": "∵",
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
            return parseSequence(chars, &idx, stopAtBrace: false, depth: 0)
        }
    }

    private static func parseSequence(_ chars: [Character], _ idx: inout Int, stopAtBrace: Bool, depth: Int) -> MathNode {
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
            guard var atom = parseAtom(chars, &idx, depth: depth) else { continue }
            var sup: MathNode?
            var sub: MathNode?
            while idx < chars.count {
                skipSpaces(chars, &idx)
                guard idx < chars.count else { break }
                if chars[idx] == "^" {
                    idx += 1
                    sup = parseScriptArgument(chars, &idx, depth: depth)
                } else if chars[idx] == "_" {
                    idx += 1
                    sub = parseScriptArgument(chars, &idx, depth: depth)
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
    private static func parseScriptArgument(_ chars: [Character], _ idx: inout Int, depth: Int) -> MathNode? {
        skipSpaces(chars, &idx)
        guard idx < chars.count else { return nil }
        let ch = chars[idx]
        if ch == "{" || ch == "\\" {
            return parseAtom(chars, &idx, depth: depth + 1)
        }
        if ch == "}" || ch == "$" {
            return nil
        }
        idx += 1
        return .text(String(ch))
    }

    private static func parseAtom(_ chars: [Character], _ idx: inout Int, depth: Int) -> MathNode? {
        // Bound both brace and command recursion for generated input.
        guard depth <= 48 else { idx = chars.count; return .text("…") }
        skipSpaces(chars, &idx)
        guard idx < chars.count else { return nil }
        let ch = chars[idx]

        if ch == "{" {
            idx += 1
            return parseSequence(chars, &idx, stopAtBrace: true, depth: depth + 1)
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
            if let accent = MathAccent(cmd) {
                let inner = parseScriptArgument(chars, &idx, depth: depth) ?? .text("")
                return .accent(accent, inner)
            }
            if cmd == "frac" || cmd == "dfrac" || cmd == "tfrac" {
                let num = parseScriptArgument(chars, &idx, depth: depth) ?? .text("")
                let den = parseScriptArgument(chars, &idx, depth: depth) ?? .text("")
                return .fraction(numerator: num, denominator: den)
            }
            if cmd == "sqrt" {
                skipSpaces(chars, &idx)
                var degree: MathNode?
                if idx < chars.count, chars[idx] == "[",
                   let close = chars[(idx+1)...].firstIndex(of: "]") {
                    var j = 0
                    degree = parseSequence(Array(chars[(idx+1)..<close]), &j, stopAtBrace: false, depth: depth + 1)
                    idx = close + 1
                }
                let inner = parseScriptArgument(chars, &idx, depth: depth) ?? .text("")
                if let degree { return .root(index: degree, inner: inner) }
                return .sqrt(inner)
            }
            if cmd == "color" || cmd == "textcolor" {
                _ = parseAtom(chars, &idx, depth: depth + 1)
                return parseAtom(chars, &idx, depth: depth + 1) ?? .text("")
            }
            // Text tokens own their hyphens and spaces. Keep the normal
            // parser for nested commands, escapes and rich math groups.
            if cmd == "text" || cmd == "operatorname" || cmd == "textbf" || cmd == "textit" {
                skipSpaces(chars, &idx)
                if idx < chars.count, chars[idx] == "{",
                   let end = chars[(idx+1)...].firstIndex(where: { $0 == "{" || $0 == "}" || $0 == "\\" }),
                   chars[end] == "}" {
                    let text = String(chars[(idx+1)..<end])
                    idx = end + 1
                    return .literal(text)
                }
            }
            if ["text", "mathrm", "mathbf", "mathit", "mathsf", "mathcal", "textbf", "textit", "operatorname", "boxed"].contains(cmd) {
                return parseAtom(chars, &idx, depth: depth + 1) ?? .text("")
            }
            if ["displaystyle", "textstyle", "scriptstyle", "limits", "nolimits"].contains(cmd) {
                return .text("")
            }
            if cmd == "quad" || cmd == "qquad" {
                return .text("  ")
            }
            if cmd == "left" || cmd == "right" {
                skipSpaces(chars, &idx)
                guard idx < chars.count else { return .text("") }
                let delim = chars[idx]
                if delim == "." {
                    idx += 1
                    return .text("")
                }
                if delim == "\\" {
                    idx += 1
                    guard idx < chars.count else { return .text("") }
                    if !chars[idx].isLetter {
                        let esc = chars[idx]
                        idx += 1
                        return .text(esc == "|" ? "\u{2016}" : String(esc))
                    }
                    let dStart = idx
                    while idx < chars.count && chars[idx].isLetter { idx += 1 }
                    let dCmd = String(chars[dStart..<idx])
                    switch dCmd {
                    case "langle": return .text("\u{27E8}")
                    case "rangle": return .text("\u{27E9}")
                    case "lfloor": return .text("\u{230A}")
                    case "rfloor": return .text("\u{230B}")
                    case "lceil": return .text("\u{2308}")
                    case "rceil": return .text("\u{2309}")
                    case "lbrace": return .text("{")
                    case "rbrace": return .text("}")
                    case "vert": return .text("|")
                    case "Vert": return .text("\u{2016}")
                    default: return .text(symbols[dCmd] ?? "")
                    }
                }
                idx += 1
                return .text(String(delim))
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
    var afterOperand = false

    var body: some View {
        renderedNode
    }

    private func radical(_ inner: MathNode) -> some View {
        let entry = baseSize * 0.75
        return MathNodeView(node: inner, baseSize: baseSize, color: color)
            .padding(.top, 3)
            .padding(.leading, entry + 1)
            .padding(.trailing, 2)
            .overlay {
                Radical(entry: entry).stroke(color, style: StrokeStyle(lineWidth: max(0.8, baseSize * 0.06), lineJoin: .round))
            }
    }

    private var renderedNode: AnyView {
        switch node {
        case let .text(str), let .literal(str):
            return AnyView(
                SwiftUI.Text(node.displayText(str, size: baseSize, afterOperand: afterOperand))
                    .font(.system(size: ["∑", "∫", "∏"].contains(str) ? baseSize * 1.2 : baseSize, design: .serif))
                    .foregroundStyle(color)
                    .fixedSize(horizontal: true, vertical: true)
            )

        case let .sequence(children):
            return AnyView(
                HStack(alignment: .center, spacing: 1.5) {
                    ForEach(Array(children.enumerated()), id: \.offset) { i, child in
                        MathNodeView(node: child, baseSize: baseSize, color: color,
                                     afterOperand: i == 0 ? afterOperand : children[i - 1].endsOperand)
                    }
                }
            )

        case let .fraction(num, den):
            return AnyView(
                VStack(spacing: 2.5) {
                    MathNodeView(node: num, baseSize: max(11, baseSize * 0.86), color: color).padding(.horizontal, 3)
                    Rectangle()
                        .fill(color.opacity(0.9))
                        .frame(height: max(0.8, baseSize * 0.055))
                    MathNodeView(node: den, baseSize: max(11, baseSize * 0.86), color: color).padding(.horizontal, 3)
                }
                .fixedSize(horizontal: true, vertical: false)
            )

        case let .accent(kind, inner):
            let lower: Bool
            if case let .text(run) = inner {
                lower = run.allSatisfy { "aceimnoprsuvwxz".contains($0) }
            } else { lower = false }
            return AnyView(
                MathNodeView(node: inner, baseSize: baseSize, color: color)
                    .padding(.top, kind == .vector || kind == .hat ? baseSize * 0.15 : 0)
                    .overlay(alignment: kind == .underline ? .bottom : .top) {
                        AccentRule(kind: kind, size: baseSize, color: color)
                            .offset(y: lower && kind != .underline ? baseSize * 0.15 : 0)
                    }
            )
        case let .sqrt(inner):
            return AnyView(radical(inner))
        case let .root(index, inner):
            return AnyView(
                HStack(alignment: .top, spacing: -baseSize * 0.16) {
                    MathNodeView(node: index, baseSize: max(9, baseSize * 0.6), color: color)
                    radical(inner)
                }
            )

        case let .script(base, sup, sub):
            if case let .text(op) = base, ["∑", "∏"].contains(op), baseSize >= 18 {
                return AnyView(
                    VStack(spacing: 1) {
                        if let sup { MathNodeView(node: sup, baseSize: baseSize * 0.6, color: color) }
                        MathNodeView(node: base, baseSize: baseSize * 1.04, color: color)
                        if let sub { MathNodeView(node: sub, baseSize: baseSize * 0.6, color: color) }
                    }
                    .padding(.horizontal, 2)
                )
            }
            return AnyView(
                HStack(alignment: .center, spacing: 0.5) {
                    MathNodeView(node: base, baseSize: baseSize, color: color)
                    VStack(alignment: .leading, spacing: 0) {
                        if let sup {
                            MathNodeView(node: sup, baseSize: max(9, baseSize * 0.68), color: color)
                                .offset(y: -baseSize * (sub == nil ? 0.32 : 0.06))
                        }
                        if let sub {
                            MathNodeView(node: sub, baseSize: max(9, baseSize * 0.68), color: color)
                                .offset(y: baseSize * (sup == nil ? 0.23 : 0.06))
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

    var body: some View {
        let value = element.props["value"]?.stringValue ?? ""
        let block = element.props["block"]?.boolValue ?? false
        let parsed = MathParser.parse(value)
        let color = config.tokens.semanticForegroundColor(for: "default")
        let size = CGFloat(config.tokens.bodySize) * (block ? 1.2 : 1)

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
                .padding(.horizontal, 4)
                .padding(.vertical, 9)
            } else {
                MathNodeView(node: parsed, baseSize: size, color: color)
                    .fixedSize(horizontal: true, vertical: true)
            }
        }
        .accessibilityLabel(value)
    }
}
