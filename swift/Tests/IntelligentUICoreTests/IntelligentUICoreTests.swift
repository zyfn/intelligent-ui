import Foundation
import IntelligentUICore
import Testing

private func repoRootURL(filePath: String = #filePath) -> URL {
    URL(fileURLWithPath: filePath)
        .deletingLastPathComponent() // IntelligentUICoreTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // swift
        .deletingLastPathComponent() // repo root
}

@Test("Registry exposes exact 30 Core + 5 Extended = 35 primitives with html-view disabled by default")
func registryCountsAndCapabilities() {
    #expect(PrimitiveTag.allCases.count == 35)
    #expect(PrimitiveRegistry.coreTags.count == 30)
    #expect(PrimitiveRegistry.extendedTags.count == 5)
    #expect(!PrimitiveRegistry.defaultEnabledExtendedTags.contains(.htmlView))

    #expect(PrimitiveRegistry.missingCapabilities(requiredPrimitives: ["chart", "map"]).isEmpty)
    #expect(PrimitiveRegistry.missingCapabilities(requiredPrimitives: ["html-view"]) == ["html-view"])
}

@Test("Fixture 01 static ops apply identically in Swift VirtualNodeStore and export exact Markdown")
func fixture01StaticCardParity() throws {
    struct Fixture01Expected: Decodable {
        let generation: Int
        let expectedOps: [PatchOp]
        let expectedMarkdown: String
    }

    let url = repoRootURL().appendingPathComponent("spec/fixtures/01-static-card/expected.json")
    let data = try Data(contentsOf: url)
    let fixture = try JSONDecoder().decode(Fixture01Expected.self, from: data)

    var store = VirtualNodeStore()
    let applied = store.apply(fixture.expectedOps, generation: fixture.generation)
    #expect(applied == true)
    #expect(store.exportMarkdown() == fixture.expectedMarkdown)

    // Out-of-order stale generation must be rejected without modifying the tree
    let staleApplied = store.apply([.destroyNode(id: 1)], generation: fixture.generation - 1)
    #expect(staleApplied == false)
    #expect(store.generation == fixture.generation)
    #expect(store.exportMarkdown() == fixture.expectedMarkdown)
}

@Test("Stale-While-Error keeps valid tree during transient errors and falls back on empty or fatal errors")
func staleWhileErrorBehavior() {
    var store = VirtualNodeStore()

    // Error with no valid tree -> must fallback
    store.recordError(SandboxError(code: "PARSE_ERROR", message: "transient"), fatal: false)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == true)

    // Valid tree arrives -> clears error
    store.apply([.createElement(id: 1, type: "text"), .createText(id: 2, text: "OK"), .moveNode(id: 1, parentId: 0, index: 0), .moveNode(id: 2, parentId: 1, index: 0)], generation: 1)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == false)

    // Transient streaming error while tree exists -> retain stale valid tree (NO flicker!)
    store.recordError(SandboxError(code: "STREAM_CHUNK_ERROR", message: "partial"), fatal: false)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == false)

    // Fatal STEP_LIMIT_EXCEEDED -> must fallback immediately
    store.recordError(SandboxError(code: WidgetStateLimits.stepLimitErrorCode, message: "loop"), fatal: false)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == true)
}

@Test("WidgetStateValidator enforces 8KB, depth 8, keys 128, finite numbers, and lone surrogate rejection")
func widgetStateValidatorQuotas() throws {
    let valid: [String: PropValue] = [
        "mdx-signals": .object(["budget": .number(800), "tax": .bool(true)])
    ]
    let bytes = try WidgetStateValidator.validate(valid)
    #expect(bytes > 0 && bytes <= WidgetStateLimits.maxBytes)

    // > 8192 bytes
    let huge: [String: PropValue] = ["big": .string(String(repeating: "x", count: 9000))]
    #expect(throws: StateValidationError.self) {
        _ = try WidgetStateValidator.validate(huge)
    }

    // Depth > 8
    var deep: PropValue = .number(1)
    for _ in 0..<10 {
        deep = .object(["n": deep])
    }
    #expect(throws: StateValidationError.maxDepthExceeded(limit: 8)) {
        _ = try WidgetStateValidator.validate(["root": deep])
    }

    // Keys > 128
    var many: [String: PropValue] = [:]
    for i in 0..<130 {
        many["k\(i)"] = .number(Double(i))
    }
    #expect(throws: StateValidationError.maxKeysExceeded(limit: 128)) {
        _ = try WidgetStateValidator.validate(many)
    }

    // Non-finite numbers
    #expect(throws: StateValidationError.nonFiniteNumber) {
        _ = try WidgetStateValidator.validate(["n": .number(.nan)])
    }
    #expect(throws: StateValidationError.nonFiniteNumber) {
        _ = try WidgetStateValidator.validate(["n": .number(.infinity)])
    }

    // Lone UTF-16 surrogate escape in raw JSON
    #expect(WidgetStateValidator.containsLoneSurrogateEscape(in: #"{"s":"bad\uD800"}"#) == true)
    #expect(WidgetStateValidator.containsLoneSurrogateEscape(in: #"{"s":"ok\uD83D\uDE00"}"#) == false)
    #expect(throws: StateValidationError.loneSurrogateDetected) {
        _ = try WidgetStateValidator.validateRawJSON(#"{"s":"bad\uD800"}"#)
    }
}

@Test("ActionValidator blocks non-gesture sensitive actions and deep fallback chains; MediaUrlPolicy blocks egress")
func actionAndMediaSecurityPolicies() throws {
    let openUrl = ActionEnvelope(type: "open_url", payload: ["url": .string("https://example.com")])
    #expect(throws: ActionValidationError.userGestureRequired(actionType: "open_url")) {
        try ActionValidator.validate(openUrl, isUserInteraction: false)
    }
    try ActionValidator.validate(openUrl, isUserInteraction: true)

    // Deep fallback chain > maxFallbackDepth (8)
    var chain = ActionEnvelope(type: "copy_text")
    for _ in 0..<10 {
        chain = ActionEnvelope(type: "copy_text", fallbackAction: chain)
    }
    #expect(throws: ActionValidationError.fallbackDepthExceeded(limit: 8)) {
        try ActionValidator.validate(chain, isUserInteraction: true)
    }

    // Media egress policy
    let restricted = DefaultMediaUrlPolicy(allowExternalMedia: false)
    #expect(restricted.isAllowed(url: URL(string: "https://tracker.invalid/leak?secret=1")!) == false)

    let allowListed = DefaultMediaUrlPolicy(allowExternalMedia: true, allowedHosts: ["cdn.example.com"])
    #expect(allowListed.isAllowed(url: URL(string: "https://cdn.example.com/a.jpg")!) == true)
    #expect(allowListed.isAllowed(url: URL(string: "http://cdn.example.com/a.jpg")!) == false)
    #expect(allowListed.isAllowed(url: URL(string: "https://evil.invalid/a.jpg")!) == false)
}

@Test("AutoSpacingResolver matches exact contextual spacing matrix")
func autoSpacingMatrix() {
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "card", nextType: "card") == 8)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "card") == 16)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "text") == 8)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "card", nextType: "text") == 12)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "text") == 0)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "button") == 12)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "button", nextType: "button") == 8)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "image", nextType: "text", inGrid: false) == 16)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "image", nextType: "text", inGrid: true) == 8)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "divider") == 16)

    #expect(AutoSpacingResolver.horizontalSpacing(previousType: "badge", nextType: "badge") == 8)
    #expect(AutoSpacingResolver.horizontalSpacing(previousType: "button", nextType: "button") == 6)
    #expect(AutoSpacingResolver.horizontalSpacing(previousType: "button", nextType: "button", previousIsGhostButton: true, nextIsGhostButton: true) == 2)
    #expect(AutoSpacingResolver.horizontalSpacing(previousType: "icon", nextType: "icon") == 2)
    #expect(AutoSpacingResolver.horizontalSpacing(previousType: "text", nextType: "divider") == 12)

    #expect(ThemeTokens.default.cardPadding(for: "default") == 16)
    #expect(ThemeTokens.default.cardPadding(for: "soft") == 12)
    #expect(ThemeTokens.default.cardPadding(for: "clear") == 0)
}

@Test("Adaptive light/dark ThemeTokens, Dynamic Type scaling, and prop/enum SSOT tables work cleanly")
func themeTokensAndPropRegistryCoverage() {
    #expect(IntelligentUITheme.standard.resolve(isDark: false) == ThemeTokens.light)
    #expect(IntelligentUITheme.standard.resolve(isDark: true) == ThemeTokens.dark)
    #expect(ThemeTokens.light.accentColor == SemanticRGBA(r: 0.0510, g: 0.0510, b: 0.0510))
    #expect(ThemeTokens.light.infoColor == SemanticRGBA(r: 0.0078, g: 0.3961, b: 0.8627))
    #expect(ThemeTokens.light.successColor == SemanticRGBA(r: 0.0000, g: 0.5020, b: 0.2510))
    #expect(ThemeTokens.light.dangerColor == SemanticRGBA(r: 0.8510, g: 0.1765, b: 0.1255))
    #expect(ThemeTokens.dark.cardSurface.r < 0.2)
    #expect(ThemeTokens.dark.accentColor.r > 0.95)
    #expect(ThemeTokens.dark.onAccentColor.r < 0.1)
    #expect(ThemeTokens.dark.infoColor == SemanticRGBA(r: 0.3020, g: 0.6392, b: 1.0000))
    #expect(ThemeTokens.light.chartPalette.count == 6)
    #expect(ThemeTokens.dark.chartPalette.count == 6)

    let scaled = ThemeTokens.light.scaledTypography(by: 1.5)
    #expect(scaled.bodySize > ThemeTokens.light.bodySize)
    #expect(ThemeTokens.light.scaledTypography(by: 1.0) == ThemeTokens.light)

    // Orthogonal prop additions and pruned dead props stay synced
    #expect(PrimitiveRegistry.allowedPropsByTag.count == 35)
    #expect(PrimitiveRegistry.allowedProps(for: .row).contains("grow"))
    #expect(PrimitiveRegistry.allowedProps(for: .col).contains("grow"))
    #expect(PrimitiveRegistry.allowedProps(for: .icon).contains("size"))
    #expect(PrimitiveRegistry.allowedProps(for: .image).contains("size"))
    #expect(!PrimitiveRegistry.allowedProps(for: .carousel).contains("visibleItems"))
    #expect(!PrimitiveRegistry.allowedProps(for: .carousel).contains("showArrows"))
    #expect(!PrimitiveRegistry.allowedProps(for: .table).contains("columnSizing"))
    #expect(!PrimitiveRegistry.allowedProps(for: .markdown).contains("streaming"))
    #expect(!PrimitiveRegistry.allowedProps(for: .popoverContent).contains("align"))
    #expect(PrimitiveRegistry.iconSizes == Set(["xs", "sm", "md", "lg"]))
    #expect(PrimitiveRegistry.imageSizes == Set(["thumb", "sm", "md", "lg", "full"]))
    #expect(PrimitiveRegistry.buttonVariants == Set(["solid", "soft", "outline", "ghost", "elevated"]))

    // Macro-only visibility tables stay synced with schema
    #expect(PrimitiveRegistry.macroOnlyProps(for: .row) == Set(["grow"]))
    #expect(PrimitiveRegistry.macroOnlyProps(for: .col) == Set(["grow"]))
    #expect(PrimitiveRegistry.macroOnlyProps(for: .icon) == Set(["size"]))
    #expect(PrimitiveRegistry.macroOnlyProps(for: .image) == Set(["size"]))
    #expect(PrimitiveRegistry.macroOnlyProps(for: .button) == Set(["iconEnd"]))
    #expect(PrimitiveRegistry.macroOnlyEnumValuesByProp == ["button.variant": ["elevated"]])
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .row).contains("grow"))
    #expect(PrimitiveRegistry.llmVisibleProps(for: .button).contains("variant"))
}

@Test("ComponentRef optional fields and ClientMacroCapabilities encode and decode cleanly")
func componentRefAndCapabilitiesWireContract() throws {
    let refJSON = #"{"hash":"abc123","version":"2.1.0","resolution":"client-latest"}"#
    let decodedRef = try JSONDecoder().decode(ComponentRef.self, from: Data(refJSON.utf8))
    #expect(decodedRef.hash == "abc123")
    #expect(decodedRef.url == nil)
    #expect(decodedRef.version == "2.1.0")
    #expect(decodedRef.resolution == .clientLatest)

    let caps = ClientMacroCapabilities(
        cachedHashes: ["SpecialCard": "deadbeef"],
        prebundledMacros: ["ProductCard"],
        supportsRemoteRefs: true,
        maxInlineBytes: 8192
    )
    let encoded = try JSONEncoder().encode(caps)
    let roundTrip = try JSONDecoder().decode(ClientMacroCapabilities.self, from: encoded)
    #expect(roundTrip == caps)

    // Also accepts array form of cachedHashes on decode
    let arrayCapsJSON = #"{"cachedHashes":["h1","h2"],"prebundledMacros":["Card"]}"#
    let arrayCaps = try JSONDecoder().decode(ClientMacroCapabilities.self, from: Data(arrayCapsJSON.utf8))
    #expect(arrayCaps.cachedHashes?["h1"] == "h1")
    #expect(arrayCaps.cachedHashes?["h2"] == "h2")
    #expect(arrayCaps.prebundledMacros == ["Card"])
}
