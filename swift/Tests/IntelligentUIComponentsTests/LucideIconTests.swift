import IntelligentUICore
import SwiftUI
import Testing
@testable import IntelligentUIComponents

@Test("Full Lucide icon catalog resolves 2,200+ icons, legacy aliases, weather overrides, and button glyphs")
@MainActor
func fullLucideIconCatalogAndWeatherOverrides() {
    let catalog = LucideIconCatalog.shared
    #expect(PrimitiveRegistry.iconLibrary == "lucide")
    #expect(catalog.iconCount > 2000)
    #expect(!catalog.version.isEmpty && catalog.version != "0.0.0")

    // Name format validator accepts valid kebab-case and rejects path traversal / garbage
    #expect(PrimitiveRegistry.isValidIconName("utensils"))
    #expect(PrimitiveRegistry.isValidIconName("shopping-bag"))
    #expect(PrimitiveRegistry.isValidIconName("arrow-down-0-1"))
    #expect(!PrimitiveRegistry.isValidIconName("../etc/passwd"))
    #expect(!PrimitiveRegistry.isValidIconName(""))

    // Arbitrary Lucide icons far beyond the original 55-name prototype
    let extendedIcons = [
        "utensils", "coffee", "bed", "wifi", "ticket", "camera", "shopping-bag",
        "credit-card", "umbrella", "mountain", "luggage", "compass", "gift",
        "headphones", "laptop", "shield-check", "wallet", "zap",
    ]
    for name in extendedIcons {
        let parsed = catalog.parsedIcon(named: name)
        #expect(parsed != nil, "Expected Lucide icon \(name)")
        #expect(parsed?.strokePath.isEmpty == false, "Expected non-empty stroke path for \(name)")
    }

    // Legacy 55-icon compatibility (including all 6 legacy aliases)
    let legacy55 = [
        "arrow-right", "arrow-left", "arrow-up", "arrow-down",
        "bus", "calendar", "car", "check", "check-circle",
        "chevron-down", "chevron-left", "chevron-right", "chevron-up",
        "circle", "clock", "close", "cloud", "cloud-bolt", "cloud-rain",
        "cloud-snow", "cloud-sun", "copy", "droplets", "external-link", "filter", "flame",
        "globe", "heart", "info", "link", "list", "location", "mail",
        "map-pin", "menu", "minus", "more", "phone", "plane", "plus", "refresh",
        "search", "settings", "share", "ship", "sparkles", "star", "sun", "tag",
        "train", "trash", "trending-up", "user", "warning", "wind",
    ]
    for name in legacy55 {
        #expect(catalog.parsedIcon(named: name) != nil, "Legacy icon \(name) must remain supported")
    }

    // Collision safety, hyphen variants, filled-dot icons, and graceful unknown fallback
    #expect(catalog.resolveCanonicalName(for: "letter-s") == "letter-s")
    #expect(catalog.resolveCanonicalName(for: "letters") == "letters")
    #expect(catalog.resolveCanonicalName(for: "arrow-down-0-1") == "arrow-down-0-1")
    #expect(catalog.resolveCanonicalName(for: "arrow-down-01") == "arrow-down-0-1")
    #expect(catalog.resolveCanonicalName(for: "axis-3d") == "axis-3d")
    #expect(catalog.parsedIcon(named: "bike")?.fillPath != nil)
    #expect(catalog.parsedIcon(named: "not-a-real-icon-xyz") == nil)

    // Bundled 3D weather PNG overrides take priority on top of Lucide weather icons
    for name in ["sun", "cloud", "cloud-sun", "cloud-rain", "cloud-snow", "cloud-bolt", "cloud-lightning", "wind", "droplets"] {
        #expect(IconPrimitiveView.bundledWeatherImage(for: name) != nil, "Missing bundled weather override for \(name)")
    }

    // Button icon children and host iconResolver work with both Lucide and custom host icons
    let customConfig = IntelligentUIRenderConfig(iconResolver: { name in
        name == "brand-custom-badge" ? Image(systemName: "star.fill") : nil
    })
    #expect(IconPrimitiveView.canRenderGlyph(named: "utensils", config: customConfig))
    #expect(IconPrimitiveView.canRenderGlyph(named: "brand-custom-badge", config: customConfig))
    #expect(!IconPrimitiveView.canRenderGlyph(named: "not-a-real-icon-xyz", config: customConfig))

    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "row"),
        .createElement(id: 2, type: "icon"),
        .setProp(id: 2, name: "name", value: .string("utensils")),
        .createElement(id: 3, type: "button"),
        .createElement(id: 4, type: "icon"),
        .setProp(id: 4, name: "name", value: .string("coffee")),
        .createText(id: 5, text: "Reserve"),
        .createElement(id: 6, type: "icon"),
        .setProp(id: 6, name: "name", value: .string("arrow-right")),
        .moveNode(id: 4, parentId: 3, index: 0),
        .moveNode(id: 5, parentId: 3, index: 1),
        .moveNode(id: 6, parentId: 3, index: 2),
        .moveNode(id: 2, parentId: 1, index: 0),
        .moveNode(id: 3, parentId: 1, index: 1),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: "Icons", config: customConfig)
    _ = surface.body
}
