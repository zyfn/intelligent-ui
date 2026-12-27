import CryptoKit
import Foundation
import IntelligentUICore
import IntelligentUISandbox
import Testing

private func repoRootURL(filePath: String = #filePath) -> URL {
    URL(fileURLWithPath: filePath)
        .deletingLastPathComponent() // IntelligentUISandboxTests
        .deletingLastPathComponent() // Tests
        .deletingLastPathComponent() // swift
        .deletingLastPathComponent() // repo root
}

private func loadFixture<T: Decodable>(_ relPath: String, as type: T.Type) throws -> T {
    let url = repoRootURL().appendingPathComponent(relPath)
    let data = try Data(contentsOf: url)
    return try JSONDecoder().decode(T.self, from: data)
}

@Test("JavaScriptCore realm hardening blocks all 4 function constructors and freezes all 33 built-ins")
func jscRealmHardening() async {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.harden")
    let report = await sandbox.hardenReport()
    #expect(report?.blockedFunctionConstructors == 4)
    #expect(report?.frozenBuiltins == 33)

    let probes = [
        #"Function("return 1")()"#,
        #"({}).constructor.constructor("return 1")()"#,
        #"(() => {}).constructor("return 1")()"#,
        #"(async () => {}).constructor("return 1")()"#,
        #"(function* () {}).constructor("return 1")()"#,
        #"(async function* () {}).constructor("return 1")()"#,
        #"eval("1+1")"#,
        #""use strict"; Object.prototype.polluted = 1;"#,
    ]
    for probe in probes {
        let res = await sandbox.evaluateSecurityProbe(probe)
        #expect(res.succeeded == false, "Expected JSC probe to fail: \(probe)")
    }
}

@Test("Fixture 02 runs server-compiled interactive slider filter in real JavaScriptCore with snapshot restore")
func fixture02InteractiveSliderInJSC() async throws {
    let payload = try loadFixture("spec/fixtures/02-slider-filter/compiled.json", as: UIProgramPayload.self)
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.fixture02")
    let controller = ProgramSessionController(contextId: payload.programId, sandbox: sandbox)

    var store = await controller.load(payload: payload)
    let initialTexts = store.findElements(ofType: "text").map { store.collectPlainText(nodeId: $0.id) }
    #expect(initialTexts.contains("Budget: 1200 (3 options)"))
    #expect(store.findElements(ofType: "row").count == 3)

    // Interaction 1: move slider to 800
    let slider = try #require(store.findElements(ofType: "slider").first)
    let sliderCb = try #require(slider.props["onChange"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: sliderCb, args: [.number(800)])
    let textsAfterSlider = store.findElements(ofType: "text").map { store.collectPlainText(nodeId: $0.id) }
    #expect(textsAfterSlider.contains("Budget: 800 (2 options)"))
    #expect(store.findElements(ofType: "row").count == 2)

    // Interaction 2: toggle includeTax checkbox
    let checkbox = try #require(store.findElements(ofType: "checkbox").first)
    let checkboxCb = try #require(checkbox.props["onChange"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: checkboxCb, args: [.bool(true)])
    let textsAfterTax = store.findElements(ofType: "text").map { store.collectPlainText(nodeId: $0.id) }
    #expect(textsAfterTax.contains("Budget: 800 (1 options)"))
    #expect(store.findElements(ofType: "row").count == 1)

    let markdown = store.exportMarkdown()
    #expect(markdown.contains("## Budget Filter"))
    #expect(markdown.contains("Budget: 800 (1 options)"))
    #expect(markdown.contains("- [x] Include taxes"))
    #expect(markdown.contains("Central Studio"))

    // Persist snapshot & restore into a brand-new controller
    let saved = try #require(await controller.savedState)
    let restoredController = ProgramSessionController(
        contextId: "\(payload.programId)-restored",
        sandbox: sandbox,
        initialSavedState: saved
    )
    let restoredStore = await restoredController.load(payload: payload)
    let restoredTexts = restoredStore.findElements(ofType: "text").map { restoredStore.collectPlainText(nodeId: $0.id) }
    #expect(restoredTexts.contains("Budget: 800 (1 options)"))
}

@Test("Fixture 03 hydrates pending -> resolved -> failed async data in JavaScriptCore without recompiling JS")
func fixture03AsyncHydrationInJSC() async throws {
    let payload = try loadFixture("spec/fixtures/03-async-hydration/compiled.json", as: UIProgramPayload.self)
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.fixture03")
    let controller = ProgramSessionController(contextId: payload.programId, sandbox: sandbox)

    // Stage 1: pending
    var store = await controller.load(payload: payload)
    #expect(!store.findElements(ofType: "loading").isEmpty)
    #expect(store.findElements(ofType: "table").isEmpty)
    #expect(store.exportMarkdown() == "## Live Quotes")

    // Stage 2: resolved
    store = await controller.updateAsyncData([
        "quotes": .resolved(state: [
            "rows": .array([
                .object(["provider": .string("Direct"), "price": .string("420")]),
                .object(["provider": .string("Flex"), "price": .string("490")]),
            ])
        ])
    ])
    #expect(store.findElements(ofType: "loading").isEmpty)
    #expect(!store.findElements(ofType: "table").isEmpty)
    let resolvedMd = store.exportMarkdown()
    #expect(resolvedMd.contains("| Provider | Price |"))
    #expect(resolvedMd.contains("| Direct | 420 |"))
    #expect(resolvedMd.contains("| Flex | 490 |"))

    // Stage 3: failed
    store = await controller.updateAsyncData([
        "quotes": .failed(code: .toolFailed, retryable: true)
    ])
    #expect(store.findElements(ofType: "table").isEmpty)
    let failedMd = store.exportMarkdown()
    #expect(failedMd.contains("[Unavailable]"))
    #expect(failedMd.contains("Error: tool_failed"))
}

@Test("Fixture 04 preserves named signal state across streaming chunks and drops stale generations")
func fixture04StreamingRecoveryInJSC() async throws {
    struct CompiledChunks: Decodable {
        let chunks: [UIProgramPayload]
    }
    let compiled = try loadFixture("spec/fixtures/04-streaming-recovery/compiled.json", as: CompiledChunks.self)
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.fixture04")
    let controller = ProgramSessionController(contextId: compiled.chunks[0].programId, sandbox: sandbox)

    // Chunk 1 (auto-closed truncated MDX)
    var store = await controller.load(payload: compiled.chunks[0])
    #expect(store.exportMarkdown().contains("Limit: 500"))

    // User drags slider to 900 before Chunk 2 arrives
    let slider = try #require(store.findElements(ofType: "slider").first)
    let cb = try #require(slider.props["onChange"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: cb, args: [.number(900)])
    #expect(store.exportMarkdown().contains("Limit: 900"))

    // Chunk 2 inserts a new `sortBy` signal ABOVE `budget` -> `budget` stays 900!
    store = await controller.load(payload: compiled.chunks[1])
    #expect(store.exportMarkdown().contains("Limit: 900 | Sort: rating"))

    // Out-of-order stale Chunk 1 re-delivered -> must be dropped cleanly
    store = await controller.load(payload: compiled.chunks[0])
    #expect(store.generation == 2)
    #expect(store.exportMarkdown().contains("Limit: 900 | Sort: rating"))
}

@Test("Fixture 05 aborts runaway loop deterministically via STEP_LIMIT_EXCEEDED and falls back to Markdown")
func fixture05InfiniteLoopAbortInJSC() async throws {
    let payload = try loadFixture("spec/fixtures/05-security-rejection/compiled.json", as: UIProgramPayload.self)
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.fixture05")
    let controller = ProgramSessionController(contextId: payload.programId, sandbox: sandbox)

    let started = Date()
    let store = await controller.load(payload: payload)
    let elapsed = Date().timeIntervalSince(started)

    #expect(elapsed < 1.0)
    #expect(store.surfaceState.lastError?.code == WidgetStateLimits.stepLimitErrorCode)
    #expect(await controller.shouldRenderFallbackMarkdown == true)
    #expect(await controller.fallbackMarkdown == payload.fallbackMarkdown)
}

@Test("JavaScriptCore sandbox rejects > 8KB state mutation and enforces 32-context LRU eviction")
func jscStateQuotaAndLruEviction() async {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.quota.lru")

    let oversizedCode = """
    const big = DIL.signal("x".repeat(9000), "big");
    DIL.render(() => DIL.jsx("text", null, String(big.value.length)));
    """
    let quotaRes = await sandbox.mount(contextId: "ctx-oversized", code: oversizedCode)
    #expect(quotaRes.error?.code == "STATE_MAX_BYTES")

    let trivial = #"DIL.render(() => DIL.jsx("text", null, "ok"));"#
    for i in 0..<35 {
        _ = await sandbox.mount(contextId: "lru-\(i)", code: trivial)
    }
    let summary = await sandbox.contextSummary()
    #expect(summary?.count == 32)
    #expect(summary?.ids.contains("lru-0") == false)
    #expect(summary?.ids.contains("lru-34") == true)
}

@Test("ProgramSessionController verifies componentRefs SHA-256 and fails closed when missing or mismatched")
func componentRefVerificationFailsClosed() async {
    let compSource = "(props) => DIL.jsx('text', null, 'Ref:' + props.label)"
    let validHash = SHA256.hash(data: Data(compSource.utf8)).map { String(format: "%02x", $0) }.joined()
    let payload = UIProgramPayload(
        programId: "ref-test",
        generation: 1,
        body: .interactive(
            code: "DIL.render(() => CustomCard({ label: 'Verified' }));",
            constants: nil,
            componentRefs: ["CustomCard": ComponentRef(hash: "sha256:\(validHash)", url: "https://cdn.example.com/card.js")]
        ),
        fallbackMarkdown: "Fallback ref"
    )
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.refs")

    // 1. No loader -> fails closed
    let noLoaderController = ProgramSessionController(contextId: "ref-none", sandbox: sandbox)
    let failStore = await noLoaderController.load(payload: payload)
    #expect(failStore.surfaceState.lastError?.code == "COMPONENT_REF_UNRESOLVED")
    #expect(await noLoaderController.shouldRenderFallbackMarkdown == true)

    // 2. Hash mismatch -> fails closed
    let badLoaderController = ProgramSessionController(
        contextId: "ref-bad",
        sandbox: sandbox,
        componentRefLoader: { _ in "(props) => DIL.jsx('text', null, 'Tampered')" }
    )
    let badStore = await badLoaderController.load(payload: payload)
    #expect(badStore.surfaceState.lastError?.code == "COMPONENT_REF_HASH_MISMATCH")
    #expect(await badLoaderController.shouldRenderFallbackMarkdown == true)

    // 3. Verified hash -> mounts cleanly
    let goodLoaderController = ProgramSessionController(
        contextId: "ref-ok",
        sandbox: sandbox,
        componentRefLoader: { _ in compSource }
    )
    let okStore = await goodLoaderController.load(payload: payload)
    #expect(okStore.exportMarkdown() == "Ref:Verified")
}

@Test("JavaScriptCoreSandbox recycles worker VM cleanly after watchdog timeout so subsequent requests never deadlock")
func watchdogTimeoutRecyclesWorkerVM() async {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.watchdog", watchdogTimeoutSeconds: 0.12)
    let hangCode = """
    DIL.render(() => {
      let s = "a".repeat(28) + "!";
      /^(a+)+$/.test(s);
      return DIL.jsx("text", null, "done");
    });
    """
    let timedOut = await sandbox.mount(contextId: "hung-ctx", code: hangCode)
    #expect(timedOut.error?.code == "SANDBOX_TIMEOUT")

    // Immediately verify a new mount runs on a freshly recycled worker VM without hanging
    let healthy = await sandbox.mount(
        contextId: "healthy-ctx",
        code: #"DIL.render(() => DIL.jsx("text", null, "recovered"));"#
    )
    #expect(healthy.error == nil)
    var store = VirtualNodeStore()
    store.apply(healthy.ops, generation: 1)
    #expect(store.exportMarkdown() == "recovered")
}

@Test("ProgramSessionController.updateHostContext updates DIL.theme, breakpoint, and locale without resetting signals")
func updateHostContextPreservesSignals() async throws {
    let code = """
    const count = DIL.signal(1, "count");
    DIL.render(() => DIL.jsx("col", null,
      DIL.jsx("text", null, "Theme=" + DIL.theme + "|BP=" + DIL.breakpoint + "|Locale=" + DIL.locale + "|Count=" + count.value),
      DIL.jsx("button", { label: "Inc", onClick: () => count.set(count.value + 1) })
    ));
    """
    let payload = UIProgramPayload(
        programId: "host-ctx-test",
        generation: 1,
        body: .interactive(code: code, constants: nil, componentRefs: nil),
        fallbackMarkdown: "fallback"
    )
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.hostctx")
    let controller = ProgramSessionController(contextId: "host-ctx-1", sandbox: sandbox)

    var store = await controller.load(
        payload: payload,
        hostContext: HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    )
    #expect(store.exportMarkdown().contains("Theme=light|BP=compact|Locale=en-US|Count=1"))

    // Mutate signal state to 2
    let btn = try #require(store.findElements(ofType: "button").first)
    let cbId = try #require(btn.props["onClick"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: cbId, args: [])
    #expect(store.exportMarkdown().contains("Count=2"))

    // Live hostContext flip -> dark / regular / fr-FR MUST preserve Count=2!
    store = await controller.updateHostContext(HostContext(theme: .dark, breakpoint: .regular, locale: "fr-FR"))
    #expect(store.exportMarkdown().contains("Theme=dark|BP=regular|Locale=fr-FR|Count=2"))
}

private final class CallCounter: @unchecked Sendable {
    var count = 0
}

@Test("ClientMacroStore hybrid distribution: prebundled client-latest evolution, hash-cache disk persistence, and fail-closed remote verification")
func clientMacroStoreHybridDistribution() async throws {
    let tempDir = FileManager.default.temporaryDirectory
        .appendingPathComponent("iui-macro-store-\(UUID().uuidString)", isDirectory: true)
    defer { try? FileManager.default.removeItem(at: tempDir) }

    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.macrostore")
    let storeV1 = ClientMacroStore(cacheDirectory: tempDir)

    // 1. Default static & inline execution work with zero prebundled/remote setup
    let inlineController = ProgramSessionController(contextId: "inline-default", sandbox: sandbox, macroStore: storeV1)
    let inlinePayload = UIProgramPayload(
        programId: "inline-default",
        generation: 1,
        body: .interactive(
            code: #"const InlineBadge = (p) => DIL.jsx("text", null, "Inline:" + p.v); DIL.render(() => InlineBadge({ v: "ok" }));"#,
            constants: nil,
            componentRefs: nil
        ),
        fallbackMarkdown: "Fallback"
    )
    let inlineStore = await inlineController.load(payload: inlinePayload)
    #expect(inlineStore.exportMarkdown() == "Inline:ok")

    // 2. Pre-bundled macro v1 -> exact-hash zero-network hit + capability advertisement
    let macroV1 = "(p) => DIL.jsx('text', null, 'CardV1:' + p.title)"
    let hashV1 = await storeV1.registerPrebundled(name: "ShowcaseCard", version: "1.0.0", source: macroV1)
    let caps1 = await storeV1.advertisedCapabilities(supportsRemoteRefs: true, maxInlineBytes: 4096)
    #expect(caps1.prebundledMacros == ["ShowcaseCard"])
    #expect(caps1.supportsRemoteRefs == true)
    #expect(caps1.maxInlineBytes == 4096)

    let historicalV1Payload = UIProgramPayload(
        programId: "hist-v1",
        generation: 1,
        body: .interactive(
            code: "DIL.render(() => ShowcaseCard({ title: 'Alpha' }));",
            constants: nil,
            componentRefs: [
                "ShowcaseCard": ComponentRef(hash: hashV1, version: "1.0.0", resolution: .clientLatest),
            ]
        ),
        fallbackMarkdown: "Fallback v1"
    )
    let v1Controller = ProgramSessionController(contextId: "prebundle-v1", sandbox: sandbox, macroStore: storeV1)
    let v1Rendered = await v1Controller.load(payload: historicalV1Payload)
    #expect(v1Rendered.exportMarkdown() == "CardV1:Alpha")

    // 3. App upgrades to v2 pre-bundled macro -> historical v1 payload seamlessly renders with v2!
    let macroV2 = "(p) => DIL.jsx('text', null, 'CardV2-Upgraded:' + p.title)"
    let storeV2 = ClientMacroStore(cacheDirectory: tempDir)
    let hashV2 = await storeV2.registerPrebundled(name: "ShowcaseCard", version: "2.0.0", source: macroV2)
    #expect(hashV2 != hashV1)
    let v2Controller = ProgramSessionController(contextId: "prebundle-v2", sandbox: sandbox, macroStore: storeV2)
    let evolvedRendered = await v2Controller.load(payload: historicalV1Payload)
    #expect(evolvedRendered.exportMarkdown() == "CardV2-Upgraded:Alpha")

    // Exact-hash ref pinned to v1 does NOT silently swap to v2 when v1 isn't cached
    let exactV1Payload = UIProgramPayload(
        programId: "exact-v1",
        generation: 1,
        body: .interactive(
            code: "DIL.render(() => ShowcaseCard({ title: 'Strict' }));",
            constants: nil,
            componentRefs: [
                "ShowcaseCard": ComponentRef(hash: hashV1, version: "1.0.0", resolution: .exactHash),
            ]
        ),
        fallbackMarkdown: "Fallback strict"
    )
    let strictController = ProgramSessionController(contextId: "strict-v1", sandbox: sandbox, macroStore: storeV2)
    let strictStore = await strictController.load(payload: exactV1Payload)
    #expect(strictStore.surfaceState.lastError?.code == "COMPONENT_REF_UNRESOLVED")
    #expect(await strictController.shouldRenderFallbackMarkdown == true)

    // 4. Remote fetch + CryptoKit SHA-256 verification + disk persistence + zero-network cache hit on cold restart
    let remoteSource = "(p) => DIL.jsx('text', null, 'Remote:' + p.name)"
    let remoteHash = ClientMacroStore.sha256Hex(remoteSource)
    let remoteRef = ComponentRef(
        hash: "sha256:\(remoteHash)",
        url: "https://cdn.example.com/macros/remote-card.js",
        version: "1.0.0",
        resolution: .exactHash
    )
    let remotePayload = UIProgramPayload(
        programId: "remote-1",
        generation: 1,
        body: .interactive(
            code: "DIL.render(() => RemoteCard({ name: 'Beta' }));",
            constants: nil,
            componentRefs: ["RemoteCard": remoteRef]
        ),
        fallbackMarkdown: "Fallback remote"
    )

    // Tampered remote payload fails closed and never caches
    let tamperedController = ProgramSessionController(
        contextId: "remote-tampered",
        sandbox: sandbox,
        macroStore: storeV2,
        componentRefLoader: { _ in "(p) => DIL.jsx('text', null, 'Evil')" }
    )
    let tamperedStore = await tamperedController.load(payload: remotePayload)
    #expect(tamperedStore.surfaceState.lastError?.code == "COMPONENT_REF_HASH_MISMATCH")
    #expect(await tamperedController.shouldRenderFallbackMarkdown == true)

    // Valid remote fetch verifies SHA-256, mounts, and persists to disk cache
    let fetchCounter = CallCounter()
    let remoteController = ProgramSessionController(
        contextId: "remote-valid",
        sandbox: sandbox,
        macroStore: storeV2,
        componentRefLoader: { _ in
            fetchCounter.count += 1
            return remoteSource
        }
    )
    let remoteRendered = await remoteController.load(payload: remotePayload)
    #expect(remoteRendered.exportMarkdown() == "Remote:Beta")
    #expect(fetchCounter.count == 1)

    // Cold-restarted ClientMacroStore on same cacheDirectory advertises cachedHash & resolves with ZERO network!
    let coldRestartStore = ClientMacroStore(cacheDirectory: tempDir)
    let coldCaps = await coldRestartStore.advertisedCapabilities()
    #expect(coldCaps.cachedHashes?["RemoteCard"] == remoteHash)

    let hashCacheOnlyPayload = UIProgramPayload(
        programId: "remote-cold-hit",
        generation: 1,
        body: .interactive(
            code: "DIL.render(() => RemoteCard({ name: 'Cached' }));",
            constants: nil,
            componentRefs: ["RemoteCard": ComponentRef(hash: remoteHash, resolution: .exactHash)]
        ),
        fallbackMarkdown: "Fallback cached"
    )
    let coldController = ProgramSessionController(contextId: "remote-cold", sandbox: sandbox, macroStore: coldRestartStore)
    let coldRendered = await coldController.load(payload: hashCacheOnlyPayload)
    #expect(coldRendered.exportMarkdown() == "Remote:Cached")

    // Corrupted disk cache entry fails SHA-256 re-verification cleanly
    let cachedFile = tempDir.appendingPathComponent("\(remoteHash).js")
    try Data("tampered-on-disk".utf8).write(to: cachedFile)
    let afterTamperStore = ClientMacroStore(cacheDirectory: tempDir)
    let tamperRes = await afterTamperStore.resolve(name: "RemoteCard", ref: ComponentRef(hash: remoteHash))
    if case let .failure(err) = tamperRes {
        #expect(err.code == "COMPONENT_REF_UNRESOLVED")
    } else {
        Issue.record("Expected tampered disk cache file to be rejected")
    }
}
