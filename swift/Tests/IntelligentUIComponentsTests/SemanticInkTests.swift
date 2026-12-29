import IntelligentUICore
import Testing
@testable import IntelligentUIComponents

@Test("Semantic ink clears 4.5:1 on standard surfaces and soft badges without mutating the palette")
func readableSemanticInk() throws {
    for (theme, opacity) in [(ThemeTokens.light, 0.125), (ThemeTokens.dark, 0.18)] {
        let pigments = [theme.infoColor, theme.warningColor, theme.successColor, theme.dangerColor,
                        theme.discoveryColor, theme.highlightColor, try #require(theme.linkColor)]
        let surface = theme.cardSurface
        for pigment in pigments {
            let ink = pigment.readableInk(on: surface)
            let tinted = surface.blended(toward: ink, amount: opacity)
            #expect(ink.contrast(on: surface) >= 4.5)
            #expect(ink.contrast(on: tinted) >= 4.5)
            #expect(ink.contrast(on: theme.onAccentColor) >= 4.5)
            #expect(ink.readableInk(on: surface) == ink)
        }
    }
    let light = ThemeTokens.light
    let dark = ThemeTokens.dark
    #expect(light.successColor.contrast(on: light.cardSurface) < 3)
    #expect(dark.successColor.readableInk(on: dark.cardSurface) == dark.successColor)
}
