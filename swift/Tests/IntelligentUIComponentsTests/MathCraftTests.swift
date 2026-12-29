import Testing
@testable import IntelligentUIComponents

@Test("Accents attach to just their arguments and preserve subscripts, bare fractions and root indices")
func equationOperators() {
    #expect(MathParser.parse(#"\bar{x}"#) == .accent(.bar, .text("x")))
    #expect(MathParser.parse(#"\overline{AB}"#) == .accent(.bar, .text("AB")))
    #expect(MathParser.parse(#"\vec{v}_0"#) == .script(base: .accent(.vector, .text("v")), sup: nil, sub: .text("0")))
    #expect(MathParser.parse(#"\frac12"#) == .fraction(numerator: .text("1"), denominator: .text("2")))
    #expect(MathParser.parse(#"\sqrt[3]{8}"#) == .root(index: .text("3"), inner: .text("8")))
    #expect(MathParser.parse(#"\hat p=x"#) == .sequence([.accent(.hat, .text("p")), .text("=x")]))
    #expect(MathAccent.bar.applying(to: "AB") == "A\u{0305}B\u{0305}")
    #expect(MathAccent.vector.applying(to: "v") == "v\u{20D7}")
}

@Test("Deep generated nesting remains bounded for both brace groups and command chains")
func boundedMathDepth() {
    let source = String(repeating: "{", count: 10_000) + "a" + String(repeating: "}", count: 10_000)
    #expect(MathParser.parse(source) == .text("…"))
    let nested = MathParser.parse(String(repeating: #"\sqrt"#, count: 10_000) + "x")
    #expect(String(describing: nested).count < 2048)
}

@Test("Math spacing distinguishes subtraction, signed values, exponents, scripts and prose")
func signedMathSpacing() {
    let thin = "\u{2009}"
    #expect(MathSpacing.display("11940-10000-2000=-60", size: 18)
        == ["11940","−","10000","−","2000","=","−60"].joined(separator: thin))
    #expect(MathSpacing.display("-4+(-2)", size: 18) == "−4\(thin)+\(thin)(−2)")
    #expect(MathSpacing.display("3e-8", size: 18) == "3e−8")
    #expect(MathSpacing.display("-a", size: 18, afterOperand: true) == "\(thin)−\(thin)a")
    #expect(MathSpacing.display("x-1", size: 11) == "x−1")
    #expect(MathParser.parse(#"\text{check-in day}"#) == .literal("check-in day"))
}
