import Foundation
import SwiftUI
import IntelligentUICore

extension SemanticRGBA {
    var luminance: Double {
        func linear(_ v: Double) -> Double {
            let t = min(1, max(0, v))
            return t <= 0.04045 ? t / 12.92 : pow((t + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
    }

    func contrast(on background: SemanticRGBA) -> Double {
        let x = luminance
        let y = background.luminance
        return (max(x, y) + 0.05) / (min(x, y) + 0.05)
    }

    func blended(toward other: SemanticRGBA, amount: Double) -> SemanticRGBA {
        func mix(_ start: Double, _ end: Double) -> Double { start + (end - start) * amount }
        return SemanticRGBA(r: mix(r, other.r), g: mix(g, other.g), b: mix(b, other.b), a: mix(a, other.a))
    }

    /// Semantic pigments also appear in 12–14pt text. Keep the original
    /// token for fills. For ink, choose the closest shade on the same hue
    /// axis that is readable even on a soft badge in this theme.
    func readableInk(on surface: SemanticRGBA) -> SemanticRGBA {
        guard a == 1, surface.a == 1 else { return self }
        let dark = surface.luminance < 0.18
        let end: Double = dark ? 1 : 0
        let pole = SemanticRGBA(r: end, g: end, b: end)
        let strength = dark ? 0.18 : 0.125
        func passes(_ ink: SemanticRGBA) -> Bool {
            ink.contrast(on: surface.blended(toward: ink, amount: strength)) >= 4.6
        }
        if passes(self) { return self }
        var low = 0.0, high = 1.0
        for _ in 0..<8 {
            let mid = (low + high) / 2
            if passes(blended(toward: pole, amount: mid)) { high = mid } else { low = mid }
        }
        return blended(toward: pole, amount: high)
    }
}

extension ThemeTokens {
    private func actionSurface(_ role: String) -> SemanticRGBA {
        switch role {
        case "secondary": return textSecondary ?? accentColor
        case "danger": return dangerColor.readableInk(on: cardSurface)
        default: return accentColor
        }
    }

    func actionFill(_ role: String) -> Color { actionSurface(role).swiftUIColor }

    func actionInk(_ role: String) -> Color {
        let surface = actionSurface(role)
        if onAccentColor.contrast(on: surface) >= 4.5 { return onAccentColor.swiftUIColor }
        return surface.luminance > 0.179 ? .black : .white
    }
}
