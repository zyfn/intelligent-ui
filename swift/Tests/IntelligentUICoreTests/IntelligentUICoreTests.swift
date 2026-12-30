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

@Test("Moving children never duplicates a node or changes the source of an invalid move")
func movePreservesUniqueChildren() throws {
    struct Frame: Decodable {
        let ops: [PatchOp]
        let roots: [Int]
        let first: [Int]
        let second: [Int]
    }
    let url = repoRootURL().appendingPathComponent("spec/fixtures/04-streaming-recovery/reorder.json")
    let frames = try JSONDecoder().decode([Frame].self, from: Data(contentsOf: url))
    var store = VirtualNodeStore()
    for (i, frame) in frames.enumerated() {
        let applied = store.apply(frame.ops, generation: i)
        #expect(applied)
        #expect(store.rootIds == frame.roots)
        for (id, expected) in [(1, frame.first), (5, frame.second)] {
            let parent = try #require(store.element(for: id))
            #expect(parent.children == expected)
            for child in parent.children {
                #expect(store.node(for: child)?.parentId == id)
            }
        }
    }
}

@Test("Registry exposes exact 28 Core + 4 Extended = 32 pure native primitives")
func registryCountsAndCapabilities() {
    #expect(PrimitiveTag.allCases.count == 32)
    #expect(PrimitiveRegistry.coreTags.count == 28)
    #expect(PrimitiveRegistry.extendedTags.count == 4)
    #expect(PrimitiveRegistry.defaultEnabledExtendedTags.count == 4)
    #expect(PrimitiveRegistry.defaultEnabledExtendedTags.contains(.math))
    #expect(PrimitiveRegistry.coreTags.contains(.segmentedControl))
    #expect(PrimitiveRegistry.coreTags.contains(.messageBreak))

    #expect(PrimitiveRegistry.missingCapabilities(requiredPrimitives: ["chart", "map", "math"]).isEmpty)
    #expect(PrimitiveRegistry.missingCapabilities(requiredPrimitives: ["custom-future-primitive"]) == ["custom-future-primitive"])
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
    store.recordError(SandboxError(code: ProgramStateLimits.stepLimitErrorCode, message: "loop"), fatal: false)
    #expect(store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) == true)
}

@Test("ProgramStateValidator enforces 8KB, depth 8, keys 128, finite numbers, and lone surrogate rejection")
func programStateValidatorQuotas() throws {
    let valid: [String: PropValue] = [
        "budget": .number(800),
        "tax": .bool(true),
    ]
    let bytes = try ProgramStateValidator.validate(valid)
    #expect(bytes > 0 && bytes <= ProgramStateLimits.maxBytes)

    // > 8192 bytes
    let huge: [String: PropValue] = ["big": .string(String(repeating: "x", count: 9000))]
    #expect(throws: StateValidationError.self) {
        _ = try ProgramStateValidator.validate(huge)
    }

    // Depth > 8
    var deep: PropValue = .number(1)
    for _ in 0..<10 {
        deep = .object(["n": deep])
    }
    #expect(throws: StateValidationError.maxDepthExceeded(limit: 8)) {
        _ = try ProgramStateValidator.validate(["root": deep])
    }

    // Keys > 128
    var many: [String: PropValue] = [:]
    for i in 0..<130 {
        many["k\(i)"] = .number(Double(i))
    }
    #expect(throws: StateValidationError.maxKeysExceeded(limit: 128)) {
        _ = try ProgramStateValidator.validate(many)
    }

    // Non-finite numbers
    #expect(throws: StateValidationError.nonFiniteNumber) {
        _ = try ProgramStateValidator.validate(["n": .number(.nan)])
    }
    #expect(throws: StateValidationError.nonFiniteNumber) {
        _ = try ProgramStateValidator.validate(["n": .number(.infinity)])
    }

    // Lone UTF-16 surrogate escape in raw JSON
    #expect(ProgramStateValidator.containsLoneSurrogateEscape(in: #"{"s":"bad\uD800"}"#) == true)
    #expect(ProgramStateValidator.containsLoneSurrogateEscape(in: #"{"s":"ok\uD83D\uDE00"}"#) == false)
    #expect(throws: StateValidationError.loneSurrogateDetected) {
        _ = try ProgramStateValidator.validateRawJSON(#"{"s":"bad\uD800"}"#)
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
    var chain = ActionEnvelope(type: "copy")
    for _ in 0..<10 {
        chain = ActionEnvelope(type: "copy", fallbackAction: chain)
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

@Test("AutoSpacingResolver matches exact 4-level proximity spacing matrix and density presets")
func autoSpacingMatrix() {
    // Standard 4pt-grid proximity ladder: L0=4, L1=8..12, L2=16, L3=24
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "row", nextType: "row") == 12)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "card", nextType: "card") == 24)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "chart") == 24)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "table", nextType: "text") == 24)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "card") == 12)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "text") == 8)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "row", nextType: "text") == 12)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "text") == 4)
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

    // Density presets monotonic ordering: compact < standard < relaxed
    #expect(AutoSpacingTokens.compact.sectionGap < AutoSpacingTokens.standard.sectionGap)
    #expect(AutoSpacingTokens.standard.sectionGap < AutoSpacingTokens.relaxed.sectionGap)
    #expect(AutoSpacingTokens.compact.paragraphGap < AutoSpacingTokens.standard.paragraphGap)
    #expect(AutoSpacingTokens.standard.paragraphGap < AutoSpacingTokens.relaxed.paragraphGap)
    #expect(AutoSpacingTokens.compact.bodyLineSpacing < AutoSpacingTokens.standard.bodyLineSpacing)
    #expect(AutoSpacingTokens.standard.bodyLineSpacing < AutoSpacingTokens.relaxed.bodyLineSpacing)

    let relaxedTheme = IntelligentUITheme.standard.withSpacing(.relaxed)
    #expect(relaxedTheme.resolve(isDark: false).spacing == .relaxed)
    #expect(relaxedTheme.resolve(isDark: true).spacing == .relaxed)
    #expect(relaxedTheme.resolve(isDark: false).cardPadding(for: "default") == 20)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "chart", tokens: .compact) == 18)
    #expect(AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "chart", tokens: .relaxed) == 28)
}

@Test("Adaptive light/dark ThemeTokens, Dynamic Type scaling, and prop/enum SSOT tables work cleanly")
func themeTokensAndPropRegistryCoverage() {
    #expect(IntelligentUITheme.standard.resolve(isDark: false) == ThemeTokens.light)
    #expect(IntelligentUITheme.standard.resolve(isDark: true) == ThemeTokens.dark)
    #expect(ThemeTokens.light.accentColor == SemanticRGBA(r: 0.0, g: 0.0, b: 0.0))
    #expect(ThemeTokens.light.infoColor == SemanticRGBA(r: 0.0157, g: 0.5059, b: 1.0))
    #expect(ThemeTokens.light.successColor == SemanticRGBA(r: 0.1020, g: 0.6784, b: 0.3647))
    #expect(ThemeTokens.light.dangerColor == SemanticRGBA(r: 1.0, g: 0.2000, b: 0.2000))
    #expect(ThemeTokens.light.warningColor == SemanticRGBA(r: 0.8510, g: 0.4667, b: 0.0235))
    #expect(ThemeTokens.light.warningColor != ThemeTokens.light.dangerColor)
    #expect(ThemeTokens.light.linkColor == SemanticRGBA(r: 0.0157, g: 0.5059, b: 1.0))
    #expect(ThemeTokens.dark.warningColor != ThemeTokens.dark.dangerColor)
    #expect(ThemeTokens.dark.linkColor == SemanticRGBA(r: 0.3765, g: 0.6471, b: 0.9804))
    #expect(ThemeTokens.dark.cardSurface.r < 0.2)
    #expect(ThemeTokens.dark.accentColor.r > 0.95)
    #expect(ThemeTokens.dark.onAccentColor.r < 0.1)
    #expect(ThemeTokens.dark.infoColor == SemanticRGBA(r: 0.5765, g: 0.7725, b: 0.9922))
    #expect(ThemeTokens.light.chartPalette.count == 6)
    #expect(ThemeTokens.dark.chartPalette.count == 6)

    let scaled = ThemeTokens.light.scaledTypography(by: 1.5)
    #expect(scaled.bodySize > ThemeTokens.light.bodySize)
    #expect(ThemeTokens.light.scaledTypography(by: 1.0) == ThemeTokens.light)

    // Orthogonal prop additions and pruned dead props stay synced
    #expect(PrimitiveRegistry.allowedPropsByTag.count == 32)
    #expect(!PrimitiveRegistry.allowedProps(for: .image).contains("id"))
    #expect(PrimitiveRegistry.allowedProps(for: .text).contains("lineThrough"))
    #expect(!PrimitiveRegistry.allowedProps(for: .text).contains("strikethrough"))
    #expect(!PrimitiveRegistry.allowedProps(for: .button).contains("action"))
    #expect(!PrimitiveRegistry.allowedProps(for: .button).contains("iconStart"))
    #expect(!PrimitiveRegistry.allowedProps(for: .button).contains("iconEnd"))
    #expect(!PrimitiveRegistry.allowedProps(for: .pressable).contains("action"))
    #expect(PrimitiveRegistry.allowedProps(for: .chart).contains("layout"))
    #expect(PrimitiveRegistry.allowedProps(for: .chart).contains("showValueLabels"))
    #expect(!PrimitiveRegistry.allowedProps(for: .svg).contains("elements"))
    #expect(!PrimitiveRegistry.allowedProps(for: .col).contains("wrap"))
    #expect(PrimitiveRegistry.allowedProps(for: .row).contains("grow"))
    #expect(PrimitiveRegistry.allowedProps(for: .col).contains("grow"))
    #expect(PrimitiveRegistry.allowedProps(for: .icon).contains("size"))
    #expect(PrimitiveRegistry.allowedProps(for: .image).contains("size"))
    #expect(!PrimitiveRegistry.allowedProps(for: .carousel).contains("visibleItems"))
    #expect(!PrimitiveRegistry.allowedProps(for: .carousel).contains("showArrows"))
    #expect(!PrimitiveRegistry.allowedProps(for: .table).contains("columnSizing"))
    #expect(!PrimitiveRegistry.allowedProps(for: .markdown).contains("streaming"))
    #expect(PrimitiveRegistry.iconSizes == Set(["xs", "sm", "md", "lg"]))
    #expect(PrimitiveRegistry.imageSizes == Set(["thumb", "sm", "md", "lg", "full"]))
    #expect(PrimitiveRegistry.buttonVariants == Set(["solid", "soft", "outline", "ghost"]))

    // Internal visibility tables stay synced with schema
    #expect(PrimitiveRegistry.internalProps(for: .row) == Set(["grow", "scrollable", "gap", "padding", "border"]))
    #expect(PrimitiveRegistry.internalProps(for: .col) == Set(["grow", "gap", "padding", "border"]))
    #expect(PrimitiveRegistry.internalProps(for: .card).isEmpty)
    #expect(PrimitiveRegistry.internalProps(for: .text).isEmpty)
    for tag: PrimitiveTag in [.card, .row, .col] {
        #expect(!PrimitiveRegistry.allowedProps(for: tag).contains("layout"))
    }
    #expect(PrimitiveRegistry.internalProps(for: .icon) == Set(["size"]))
    #expect(PrimitiveRegistry.internalProps(for: .image) == Set(["size"]))
    #expect(PrimitiveRegistry.internalProps(for: .button).isEmpty)
    #expect(PrimitiveRegistry.internalProps(for: .loading) == Set(["aspectRatio", "lines"]))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .loading).contains("aspectRatio"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .loading).contains("lines"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .row).contains("grow"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .row).contains("scrollable"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .row).contains("gap"))
    #expect(!PrimitiveRegistry.llmVisibleProps(for: .col).contains("padding"))
    #expect(PrimitiveRegistry.llmVisibleProps(for: .button).contains("variant"))

    // Strongly-typed StandardAction parsing
    let turnAction = ActionEnvelope(
        type: "issue_new_turn",
        payload: ["message": .string("Show cheaper options"), "context": .object(["budget": .number(500)])]
    )
    if case let .issueNewTurn(message, context) = turnAction.standardAction {
        #expect(message == "Show cheaper options")
        #expect(context?["budget"] == .number(500))
    } else {
        Issue.record("Expected .issueNewTurn standardAction")
    }
    let copyAction = ActionEnvelope(type: "copy", payload: ["text": .string("hello")])
    #expect(copyAction.standardAction == .copy("hello"))
    let customAction = ActionEnvelope(type: "custom_event", payload: ["x": .number(1)])
    #expect(customAction.standardAction == .custom(type: "custom_event", payload: ["x": .number(1)]))
}

@Test("P0-6 & P1-2/P1-7/P1-10: PropValue safeInt overflow guard, ActionValidator URL scheme policy, lone surrogate backslash parity, and VirtualNodeStore cycle guard")
func coreHardeningRegressions() throws {
    // P0-6: Huge / non-finite doubles must never trap Int(Double)
    #expect(PropValue.safeInt(1e20) == nil)
    #expect(PropValue.safeInt(-1e20) == nil)
    #expect(PropValue.safeInt(.infinity) == nil)
    #expect(PropValue.safeInt(.nan) == nil)
    #expect(PropValue.safeInt(42.0) == 42)
    #expect(PropValue.number(1e20).intValue == nil)
    #expect(!PropValue.number(1e20).displayString.isEmpty)
    #expect(PropValue.number(.nan).displayString == "")
    #expect(PropValue.number(.infinity).displayString == "")

    // Decoding {"$cb": 1e20} must not trap and must fall back to .object instead of invalid callback handle
    let hugeCbData = Data(#"{"$cb": 1e20}"#.utf8)
    let decodedHugeCb = try JSONDecoder().decode(PropValue.self, from: hugeCbData)
    #expect(decodedHugeCb.callbackId == nil)

    // P1-2: ActionValidator URL scheme allowlist (primary & fallback)
    for bad in ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "file:///etc/passwd", "tel:911", "//evil.example/a", "/\\evil.example/a"] {
        #expect(!ActionValidator.isAllowedActionURL(bad))
        #expect(throws: ActionValidationError.unsafeURL(actionType: "open_url")) {
            try ActionValidator.validate(ActionEnvelope(type: "open_url", payload: ["url": .string(bad)]), isUserInteraction: true)
        }
        #expect(throws: ActionValidationError.unsafeURL(actionType: "open_url")) {
            try ActionValidator.validate(
                ActionEnvelope(
                    type: "issue_new_turn",
                    payload: ["message": .string("hi")],
                    fallbackAction: ActionEnvelope(type: "open_url", payload: ["url": .string(bad)])
                ),
                isUserInteraction: true
            )
        }
    }
    try ActionValidator.validate(ActionEnvelope(type: "open_url", payload: ["url": .string("https://example.com/ok")]), isUserInteraction: true)
    try ActionValidator.validate(ActionEnvelope(type: "open_url", payload: ["url": .string("/api/redir/1")]), isUserInteraction: true)

    // open_image_lightbox validates src and optional images entries
    try ActionValidator.validate(
        ActionEnvelope(
            type: "open_image_lightbox",
            payload: [
                "src": .string("https://cdn.example.com/photo.jpg"),
                "alt": .string("Garden"),
                "images": .array([
                    .object(["src": .string("/media/room.jpg"), "alt": .string("Room")]),
                    .string("https://cdn.example.com/pool.jpg"),
                ]),
            ]
        ),
        isUserInteraction: false
    )
    #expect(throws: ActionValidationError.unsafeURL(actionType: "open_image_lightbox")) {
        try ActionValidator.validate(
            ActionEnvelope(type: "open_image_lightbox", payload: ["src": .string("javascript:alert(1)")]),
            isUserInteraction: true
        )
    }
    #expect(throws: ActionValidationError.unsafeURL(actionType: "open_image_lightbox")) {
        try ActionValidator.validate(
            ActionEnvelope(
                type: "open_image_lightbox",
                payload: [
                    "src": .string("https://cdn.example.com/photo.jpg"),
                    "images": .array([.object(["src": .string("file:///etc/passwd")])]),
                ]
            ),
            isUserInteraction: true
        )
    }

    // P1-10: Escaped literal \\uD800 (even backslashes) must pass, actual lone surrogate \uD800 (odd) must fail
    #expect(!ProgramStateValidator.containsLoneSurrogateEscape(in: #"{"lit":"\\uD800"}"#))
    #expect(ProgramStateValidator.containsLoneSurrogateEscape(in: #"{"bad":"\uD800"}"#))
    #expect(ProgramStateValidator.containsLoneSurrogateEscape(in: #"{"bad":"\\\uD800"}"#))
    _ = try ProgramStateValidator.validate(["lit": .string(#"\uD800"#), "url": .string("https://example.com/a/b/c")])

    // P1-7: VirtualNodeStore cycle guard & duplicate ID overwrite cleanup
    var store = VirtualNodeStore()
    store.apply([
        .createElement(id: 1, type: "col"),
        .createElement(id: 2, type: "col"),
        .createText(id: 3, text: "Old"),
        .moveNode(id: 3, parentId: 2, index: 0),
        .moveNode(id: 2, parentId: 1, index: 0),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    store.apply([
        .moveNode(id: 1, parentId: 1, index: 0),
        .moveNode(id: 1, parentId: 2, index: 0),
    ], generation: 2)
    #expect(store.exportMarkdown() == "Old")
    #expect(store.rootIds == [1])

    store.apply([
        .createElement(id: 2, type: "text"),
        .createText(id: 4, text: "New"),
        .moveNode(id: 4, parentId: 2, index: 0),
        .moveNode(id: 2, parentId: 1, index: 0),
    ], generation: 3)
    #expect(store.node(for: 3) == nil)
    #expect(store.exportMarkdown() == "New")

    // MessageBreak partitioning: unwraps transparent clear card, ignores empty groups, keeps Divider visual
    var segStore = VirtualNodeStore()
    segStore.apply([
        .createElement(id: 1, type: "card"),
        .setProp(id: 1, name: "variant", value: .string("clear")),
        .createElement(id: 2, type: "message-break"),
        .createElement(id: 3, type: "markdown"),
        .setProp(id: 3, name: "children", value: .string("Intro")),
        .createElement(id: 4, type: "message-break"),
        .createElement(id: 5, type: "message-break"),
        .createElement(id: 6, type: "card"),
        .createElement(id: 7, type: "divider"),
        .createElement(id: 8, type: "card"),
        .createElement(id: 9, type: "message-break"),
        .createElement(id: 10, type: "markdown"),
        .setProp(id: 10, name: "children", value: .string("Summary")),
        .createElement(id: 11, type: "message-break"),
        .moveNode(id: 2, parentId: 1, index: 0),
        .moveNode(id: 3, parentId: 1, index: 1),
        .moveNode(id: 4, parentId: 1, index: 2),
        .moveNode(id: 5, parentId: 1, index: 3),
        .moveNode(id: 6, parentId: 1, index: 4),
        .moveNode(id: 7, parentId: 1, index: 5),
        .moveNode(id: 8, parentId: 1, index: 6),
        .moveNode(id: 9, parentId: 1, index: 7),
        .moveNode(id: 10, parentId: 1, index: 8),
        .moveNode(id: 11, parentId: 1, index: 9),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    #expect(segStore.messageSegments == [
        MessageSegment(index: 0, nodeIds: [3]),
        MessageSegment(index: 1, nodeIds: [6, 7, 8]),
        MessageSegment(index: 2, nodeIds: [10]),
    ])
    var onlyBreaks = VirtualNodeStore()
    onlyBreaks.apply([.createElement(id: 1, type: "message-break"), .moveNode(id: 1, parentId: 0, index: 0)], generation: 1)
    #expect(onlyBreaks.messageSegments.isEmpty)
    onlyBreaks.apply([
        .createElement(id: 2, type: "col"), .moveNode(id: 2, parentId: 0, index: 1),
        .createElement(id: 3, type: "text"), .moveNode(id: 3, parentId: 2, index: 0),
        .createText(id: 4, text: "   "), .moveNode(id: 4, parentId: 3, index: 0),
        .createElement(id: 5, type: "spacer"), .moveNode(id: 5, parentId: 2, index: 1),
        .createElement(id: 6, type: "message-break"), .moveNode(id: 6, parentId: 0, index: 2),
    ], generation: 2)
    #expect(onlyBreaks.messageSegments.isEmpty)
    onlyBreaks.apply([.setText(id: 4, text: "Ready")], generation: 3)
    #expect(onlyBreaks.messageSegments == [MessageSegment(index: 0, nodeIds: [2])])

    // ComponentResultEnvelope.resolved flat state round-trip
    let resolvedEnv = ComponentResultEnvelope.resolved(
        state: ["count": .number(2), "bookingUrl": .string("https://book.example/h1")]
    )
    let encodedEnv = try JSONEncoder().encode(resolvedEnv)
    let decodedEnv = try JSONDecoder().decode(ComponentResultEnvelope.self, from: encodedEnv)
    #expect(decodedEnv == resolvedEnv)

    let resolvedJSON = Data(#"{"status":"resolved","state":{"count":2}}"#.utf8)
    let decodedJSON = try JSONDecoder().decode(ComponentResultEnvelope.self, from: resolvedJSON)
    #expect(decodedJSON == .resolved(state: ["count": .number(2)]))

    // Audit regressions: DefaultMediaUrlPolicy empty-host rejection & case-insensitive allowedHosts
    let restrictedPolicy = DefaultMediaUrlPolicy(allowExternalMedia: true, allowedHosts: ["CDN.Example.COM"])
    #expect(restrictedPolicy.isAllowed(url: URL(string: "https:///path-without-host")!) == false)
    #expect(restrictedPolicy.isAllowed(url: URL(string: "https://cdn.example.com/photo.jpg")!) == true)
    #expect(restrictedPolicy.isAllowed(url: URL(string: "https://evil.example.com/photo.jpg")!) == false)
    let offlinePolicy = DefaultMediaUrlPolicy(allowExternalMedia: false, allowedHosts: ["CDN.Example.COM"])
    #expect(offlinePolicy.isAllowed(url: URL(string: "https://cdn.example.com/photo.jpg")!) == false)

    // Audit regression P2 #14: styled <Col> with border/padding is preserved rather than unwrapped on message-break
    var styledColStore = VirtualNodeStore()
    styledColStore.apply([
        .createElement(id: 1, type: "col"),
        .setProp(id: 1, name: "border", value: .bool(true)),
        .createElement(id: 2, type: "text"),
        .createText(id: 3, text: "Boxed"),
        .moveNode(id: 3, parentId: 2, index: 0),
        .moveNode(id: 2, parentId: 1, index: 0),
        .moveNode(id: 1, parentId: 0, index: 0),
    ], generation: 1)
    #expect(styledColStore.messageSegments == [MessageSegment(index: 0, nodeIds: [1])])

    // Handoff: UIProgramPayload.merging(_:) & UIProgramPayload.merge(prior:incoming:)
    let p1 = UIProgramPayload(
        programId: "prog-merge",
        generation: 2,
        code: "gen2",
        definitions: ["A": "defA"],
        componentResults: [
            "r1": .resolved(state: ["v": .number(1)]),
            "r2": .pending,
        ],
        requiredPrimitives: ["map"],
        fallbackMarkdown: "fb2"
    )
    let staleGen1 = UIProgramPayload(programId: "prog-merge", generation: 1, code: "stale", fallbackMarkdown: "stale")
    #expect(p1.merging(staleGen1) == p1)

    let p3 = UIProgramPayload(
        programId: "prog-merge",
        generation: 3,
        code: "gen3",
        definitions: ["B": "defB", "__proto__": "bad", "constructor": "bad"],
        componentResults: [
            "r1": .pending, // must NEVER downgrade resolved -> pending
            "r2": .resolved(state: ["v": .number(2)]),
            "prototype": .pending,
        ],
        fallbackMarkdown: ""
    )
    let merged = p1.merging(p3)
    #expect(merged.generation == 3)
    #expect(merged.code == "gen3")
    #expect(merged.definitions == ["A": "defA", "B": "defB"])
    #expect(merged.componentResults?["r1"] == .resolved(state: ["v": .number(1)]))
    #expect(merged.componentResults?["r2"] == .resolved(state: ["v": .number(2)]))
    #expect(merged.componentResults?["prototype"] == nil)
    #expect(merged.requiredPrimitives == ["map"])
    #expect(merged.fallbackMarkdown == "fb2")

    let switched = UIProgramPayload(programId: "prog-other", generation: 1, code: "other", fallbackMarkdown: "other")
    #expect(p1.merging(switched) == switched)
    #expect(UIProgramPayload.merge(prior: nil, incoming: switched) == switched)
}
