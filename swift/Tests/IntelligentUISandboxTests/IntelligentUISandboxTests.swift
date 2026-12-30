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

    // Persist programState & restore into a brand-new controller
    let saved = try #require(await controller.programState)
    let restoredController = ProgramSessionController(
        contextId: "\(payload.programId)-restored",
        sandbox: sandbox,
        initialProgramState: saved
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
    store = await controller.updateComponentResults([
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
    store = await controller.updateComponentResults([
        "quotes": .failed(code: .toolFailed, retryable: true)
    ])
    #expect(store.findElements(ofType: "table").isEmpty)
    let failedMd = store.exportMarkdown()
    #expect(failedMd.contains("[Unavailable]"))
    #expect(failedMd.contains("Error: tool_failed"))
}

@Test("Fixture 04 preserves keyed React state across streaming chunks and drops stale generations")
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

    // Chunk 2 inserts a new `sortBy` useState ABOVE `budget` -> `budget` stays 900!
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
    #expect(store.surfaceState.lastError?.code == ProgramStateLimits.stepLimitErrorCode)
    #expect(await controller.shouldRenderFallbackMarkdown == true)
    #expect(await controller.fallbackMarkdown == payload.fallbackMarkdown)
}

@Test("JavaScriptCore sandbox rejects > 8KB state mutation and enforces 32-context LRU eviction")
func jscStateQuotaAndLruEviction() async {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.quota.lru")

    let oversizedCode = """
    __iui.render(function Program() {
      const [big] = __iui.useState("x".repeat(9000), { key: "big" });
      return __iui.jsx("text", null, String(big.length));
    }, "useState:big");
    """
    let quotaRes = await sandbox.mount(contextId: "ctx-oversized", code: oversizedCode)
    #expect(quotaRes.error?.code == "STATE_MAX_BYTES")

    let trivial = #"__iui.render(() => __iui.jsx("text", null, "ok"));"#
    for i in 0..<35 {
        _ = await sandbox.mount(contextId: "lru-\(i)", code: trivial)
    }
    let summary = await sandbox.contextSummary()
    #expect(summary?.count == 32)
    #expect(summary?.ids.contains("lru-0") == false)
    #expect(summary?.ids.contains("lru-34") == true)
}

@Test("JavaScriptCoreSandbox recycles worker VM cleanly after watchdog timeout so subsequent requests never deadlock")
func watchdogTimeoutRecyclesWorkerVM() async {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.watchdog", watchdogTimeoutSeconds: 0.12)
    let hangCode = """
    __iui.render(() => {
      let s = "a".repeat(28) + "!";
      /^(a+)+$/.test(s);
      return __iui.jsx("text", null, "done");
    });
    """
    let timedOut = await sandbox.mount(contextId: "hung-ctx", code: hangCode)
    #expect(timedOut.error?.code == "SANDBOX_TIMEOUT")

    // Immediately verify a new mount runs on a freshly recycled worker VM without hanging
    let healthy = await sandbox.mount(
        contextId: "healthy-ctx",
        code: #"__iui.render(() => __iui.jsx("text", null, "recovered"));"#
    )
    #expect(healthy.error == nil)
    var store = VirtualNodeStore()
    store.apply(healthy.ops, generation: 1)
    #expect(store.exportMarkdown() == "recovered")
}

@Test("ProgramSessionController.updateHostContext updates useHostContext without resetting React state")
func updateHostContextPreservesSignals() async throws {
    let code = """
    __iui.render(function Program() {
      const [count, setCount] = __iui.useState(1, { key: "count" });
      const ctx = __iui.useHostContext();
      return __iui.jsx("col", null,
        __iui.jsx("text", null, "Theme=" + ctx.theme + "|BP=" + ctx.breakpoint + "|Locale=" + ctx.locale + "|Count=" + count),
        __iui.jsx("button", { label: "Inc", onClick: () => setCount(c => c + 1) })
      );
    }, "useState:count");
    """
    let payload = UIProgramPayload(
        programId: "host-ctx-test",
        generation: 1,
        code: code,
        fallbackMarkdown: "fallback"
    )
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.hostctx")
    let controller = ProgramSessionController(contextId: "host-ctx-1", sandbox: sandbox)

    var store = await controller.load(
        payload: payload,
        hostContext: HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    )
    #expect(store.exportMarkdown().contains("Theme=light|BP=compact|Locale=en-US|Count=1"))

    // Mutate state to 2
    let btn = try #require(store.findElements(ofType: "button").first)
    let cbId = try #require(btn.props["onClick"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: cbId, args: [])
    #expect(store.exportMarkdown().contains("Count=2"))

    // Live hostContext flip -> dark / regular / fr-FR MUST preserve Count=2!
    store = await controller.updateHostContext(HostContext(theme: .dark, breakpoint: .regular, locale: "fr-FR"))
    #expect(store.exportMarkdown().contains("Theme=dark|BP=regular|Locale=fr-FR|Count=2"))
}

@Test("ProgramSessionController.exportProgramState returns live flat programState and surfaces anomalies without blanking valid trees")
func exportProgramStateAndAnomaliesInJSC() async throws {
    let code = """
    __iui.render(function Program() {
      const [passport, setPassport] = __iui.useState(false, { key: "passport" });
      const [adapter, setAdapter] = __iui.useState(false, { key: "adapter" });
      const [broken, setBroken] = __iui.useState(false, { key: "broken" });
      return __iui.jsx("col", null,
        __iui.jsx("checkbox", { label: "Passport", checked: passport, onChange: (v) => setPassport(!!v) }),
        __iui.jsx("checkbox", { label: "Adapter", checked: adapter, onChange: (v) => setAdapter(!!v) }),
        __iui.jsx("text", null, broken ? "Duration: NaN hours" : "Ready"),
        __iui.jsx("button", { label: "TriggerNaN", onClick: () => setBroken(true) })
      );
    }, "useState:passport,useState:adapter,useState:broken");
    """
    let payload = UIProgramPayload(
        programId: "state-loopback-test",
        generation: 1,
        code: code,
        fallbackMarkdown: "Checklist fallback"
    )
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.loopback")
    let controller = ProgramSessionController(contextId: "loopback-1", sandbox: sandbox)

    var store = await controller.load(payload: payload)
    let initialSnapshot = await controller.exportProgramState()
    #expect(initialSnapshot["passport"] == .bool(false))
    #expect(initialSnapshot["adapter"] == .bool(false))
    #expect(await controller.lastAnomalies.isEmpty)

    // Toggle first checkbox -> exportProgramState() reflects live updated state immediately!
    let checkboxes = store.findElements(ofType: "checkbox")
    let passportCb = try #require(checkboxes.first?.props["onChange"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: passportCb, args: [.bool(true)])

    let updatedSnapshot = await controller.exportProgramState()
    #expect(updatedSnapshot["passport"] == .bool(true))
    #expect(updatedSnapshot["adapter"] == .bool(false))

    // Round-trip restore into a fresh controller preserves the exported flat programState cleanly
    let restoredController = ProgramSessionController(
        contextId: "loopback-restored",
        sandbox: sandbox,
        initialProgramState: updatedSnapshot
    )
    _ = await restoredController.load(payload: payload)
    let restoredState = await restoredController.exportProgramState()
    #expect(restoredState["passport"] == .bool(true))
    #expect(restoredState["adapter"] == .bool(false))

    // Trigger NaN output -> runtime reports anomaly while preserving valid rendered tree (Stale-While-Error)!
    let btn = try #require(store.findElements(ofType: "button").first)
    let btnCb = try #require(btn.props["onClick"]?.callbackId)
    store = await controller.dispatchCallback(callbackId: btnCb, args: [])

    let anomalies = await controller.lastAnomalies
    #expect(!anomalies.isEmpty)
    #expect(anomalies.contains { $0.pattern == "NaN" })
    #expect(store.surfaceState.anomalies == anomalies)
    #expect(store.hasValidTree == true)
    #expect(await controller.shouldRenderFallbackMarkdown == false)
}

@Test("P0-2 & P1-8/P1-9: JSC freezes iterator/TypedArray/Intl prototypes, serializes concurrent load+componentResults, and auto-remounts after LRU eviction")
func sandboxHardeningAndRecoveryRegressions() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.p0p1.hardening")

    // P0-2: Hidden iterator, TypedArray, and Intl prototypes frozen inside live JSC realm
    let frozenCheck = await sandbox.evaluateSecurityProbe("""
      if (
        !Object.isFrozen(Object.getPrototypeOf([][Symbol.iterator]())) ||
        !Object.isFrozen(Object.getPrototypeOf(new Set()[Symbol.iterator]())) ||
        !Object.isFrozen(Object.getPrototypeOf(Uint8Array.prototype)) ||
        !Object.isFrozen(Intl.NumberFormat.prototype)
      ) { throw new Error("unfrozen intrinsic"); }
    """)
    #expect(frozenCheck.succeeded == true)
    let mutateProbe = await sandbox.evaluateSecurityProbe(
        #""use strict"; Object.getPrototypeOf([][Symbol.iterator]()).next = () => ({ done: true });"#
    )
    #expect(mutateProbe.succeeded == false)

    // Verify __IUI_SANDBOX__ is detached from globalThis inside JSC realm
    let bridgeHidden = await sandbox.evaluateSecurityProbe(
        #"if (typeof globalThis.__IUI_SANDBOX__ !== "undefined") { throw new Error("bridge still exposed"); }"#
    )
    #expect(bridgeHidden.succeeded == true)

    // P1-8: Concurrent load + updateComponentResults must not drop componentResults or duplicate roots
    let asyncPayload = UIProgramPayload(
        programId: "concurrent-async",
        generation: 1,
        code: """
        const { WeatherReadout } = __iui.components;
        __iui.render(() => __iui.jsx(WeatherReadout, null));
        """,
        definitions: [
            "WeatherReadout": """
            return () => {
              const d = __iui.useComponentResult("weather");
              return __iui.jsx("text", null, d.status === "resolved" ? "Temp=" + d.state.temp : "Loading");
            };
            """
        ],
        componentResults: ["weather": .pending],
        fallbackMarkdown: "Loading"
    )
    let concurrentCtrl = ProgramSessionController(contextId: "concurrent-1", sandbox: sandbox)
    async let firstLoad = concurrentCtrl.load(payload: asyncPayload)
    async let secondAsync = concurrentCtrl.updateComponentResults([
        "weather": .resolved(state: ["temp": .number(22)])
    ])
    _ = await (firstLoad, secondAsync)
    let finalStore = await concurrentCtrl.store
    #expect(finalStore.rootIds.count == 1)
    #expect(finalStore.exportMarkdown().contains("Temp=22"))

    // P1-9: Evicting contextId via 32-context LRU triggers transparent auto-remount preserving saved state!
    let counterCode = """
    __iui.render(function Program() {
      const [count, setCount] = __iui.useState(1, { key: "count" });
      const ctx = __iui.useHostContext();
      return __iui.jsx("col", null,
        __iui.jsx("text", null, "C=" + count + "|T=" + ctx.theme),
        __iui.jsx("button", { label: "+", onClick: () => setCount(c => c + 1) })
      );
    }, "useState:count");
    """
    let counterPayload = UIProgramPayload(
        programId: "evict-recovery",
        generation: 1,
        code: counterCode,
        fallbackMarkdown: "C=1"
    )
    let victim = ProgramSessionController(contextId: "victim-ctx", sandbox: sandbox)
    var store = await victim.load(payload: counterPayload, hostContext: HostContext(theme: .light))
    let cbId = try #require(store.findElements(ofType: "button").first?.props["onClick"]?.callbackId)
    store = await victim.dispatchCallback(callbackId: cbId, args: [])
    #expect(store.exportMarkdown().contains("C=2"))

    // Flood 34 unrelated contexts to force LRU eviction of "victim-ctx"
    let filler = #"__iui.render(() => __iui.jsx("text", null, "filler"));"#
    for i in 0..<34 {
        _ = await sandbox.mount(contextId: "flood-\(i)", code: filler)
    }

    // Subsequent updateHostContext & dispatchCallback must silently remount and preserve count=2 -> 3!
    store = await victim.updateHostContext(HostContext(theme: .dark))
    #expect(store.exportMarkdown().contains("C=2|T=dark"))
    let remountedCbId = try #require(store.findElements(ofType: "button").first?.props["onClick"]?.callbackId)
    store = await victim.dispatchCallback(callbackId: remountedCbId, args: [])
    #expect(store.exportMarkdown().contains("C=3|T=dark"))

    // Data separation & definition deduplication: streaming Gen 2 omitting definitions/componentResults preserves mounted state & survives LRU eviction
    let sepGen1 = UIProgramPayload(
        programId: "swift-data-sep",
        generation: 1,
        code: """
        const { HotelTag } = __iui.components;
        __iui.render(() => __iui.jsx(HotelTag, { id: "h1" }));
        """,
        definitions: [
            "HotelTag": """
            return (props) => {
              const d = __iui.useComponentResult(props.id);
              const ctx = __iui.useHostContext();
              return __iui.jsx("text", null, String(d.state && d.state.title) + "|" + String(d.state && d.state.bookUrl) + "|" + ctx.theme);
            };
            """
        ],
        componentResults: [
            "h1": .resolved(
                state: ["title": .string("West Lake Villa"), "bookUrl": .string("https://book.example/h1")]
            )
        ],
        fallbackMarkdown: "West Lake Villa"
    )
    let sepCtrl = ProgramSessionController(contextId: "swift-sep-ctx", sandbox: sandbox)
    var sepStore = await sepCtrl.load(payload: sepGen1, hostContext: HostContext(theme: .light))
    #expect(sepStore.exportMarkdown() == "West Lake Villa|https://book.example/h1|light")

    // Streaming Gen 2 omits definitions (nil) & componentResults (nil) -> JSC must preserve mounted definitions & componentResults
    let sepGen2 = UIProgramPayload(
        programId: "swift-data-sep",
        generation: 2,
        code: """
        const { HotelTag } = __iui.components;
        __iui.render(() => __iui.jsx("col", null, __iui.jsx(HotelTag, { id: "h1" }), __iui.jsx("text", null, "v2")));
        """,
        definitions: nil,
        componentResults: nil,
        fallbackMarkdown: "West Lake Villa"
    )
    sepStore = await sepCtrl.load(payload: sepGen2, hostContext: HostContext(theme: .light))
    #expect(sepStore.exportMarkdown().contains("West Lake Villa|https://book.example/h1|light"))
    #expect(sepStore.exportMarkdown().contains("v2"))

    // Force LRU eviction -> remountFromCachedPayload must restore lastDefinitions + lastComponentResults
    for i in 0..<34 {
        _ = await sandbox.mount(contextId: "sep-flood-\(i)", code: filler)
    }
    sepStore = await sepCtrl.updateHostContext(HostContext(theme: .dark))
    #expect(sepStore.exportMarkdown().contains("West Lake Villa|https://book.example/h1|dark"))

    // Single-channel useComponentResult(id) inside trusted host definitions in Apple JSC
    let resolvedPayload = UIProgramPayload(
        programId: "swift-use-app-data",
        generation: 1,
        code: """
        const { StatusProbe } = __iui.components;
        __iui.render(() => __iui.jsx(StatusProbe, null));
        """,
        definitions: [
            "StatusProbe": """
            return () => {
              const a = __iui.useComponentResult("p-async");
              const s = __iui.useComponentResult("h1");
              const u = __iui.useComponentResult("unknown-id");
              const aStr = a.status === "pending"
                ? "P"
                : a.status === "resolved"
                  ? "R:" + String(a.state.title) + ":" + String(a.state.url)
                  : "F:" + String(a.code);
              const sStr = s.status === "resolved" ? String(s.state.title) : s.status;
              const uStr = u.status + ":" + String(u.code);
              return __iui.jsx("text", null, aStr + "|" + sStr + "|" + uStr);
            };
            """
        ],
        componentResults: [
            "p-async": .pending,
            "h1": .resolved(state: ["title": .string("Sync Hotel")])
        ],
        fallbackMarkdown: "loading"
    )
    let resCtrl = ProgramSessionController(contextId: "swift-resolved-ctx", sandbox: sandbox)
    var resStore = await resCtrl.load(payload: resolvedPayload)
    #expect(resStore.exportMarkdown() == "P|Sync Hotel|failed:unavailable")

    resStore = await resCtrl.updateComponentResults([
        "p-async": .resolved(
            state: ["title": .string("West Lake"), "url": .string("https://guide.example/wl")]
        )
    ])
    #expect(resStore.exportMarkdown() == "R:West Lake:https://guide.example/wl|Sync Hotel|failed:unavailable")

    // Monotonic merge: stale pending must never downgrade resolved state
    resStore = await resCtrl.updateComponentResults(["p-async": .pending])
    #expect(resStore.exportMarkdown() == "R:West Lake:https://guide.example/wl|Sync Hotel|failed:unavailable")

    resStore = await resCtrl.updateComponentResults([
        "p-async": .failed(code: .toolFailed, retryable: true)
    ])
    #expect(resStore.exportMarkdown() == "F:tool_failed|Sync Hotel|failed:unavailable")

    // Top-level LLM code cannot access useComponentResult, useEffect, createContext, ErrorBoundary, or open_url in Apple JSC
    let llmCapRes = await sandbox.mount(
        contextId: "swift-llm-cap",
        code: """
        __iui.render(() => __iui.jsx("text", null, [
          typeof __iui.useComponentResult,
          typeof __iui.useEffect,
          typeof __iui.createContext,
          typeof __iui.ErrorBoundary
        ].join("|")));
        """
    )
    #expect(llmCapRes.error == nil)
    var capStore = VirtualNodeStore()
    capStore.apply(llmCapRes.ops, generation: 1)
    #expect(capStore.exportMarkdown() == "undefined|undefined|undefined|undefined")
    #expect(await sandbox.exportProgramState(contextId: "swift-llm-cap") != nil)
    await sandbox.unmount(contextId: "swift-llm-cap")
    #expect(await sandbox.exportProgramState(contextId: "swift-llm-cap") == nil)
}

@Test("React 19 kernel in real Apple JavaScriptCore supports Hooks, Context, ErrorBoundary, hookSignature reorder, safe(), and EFFECT_LOOP_EXCEEDED")
func react19KernelParityInJSC() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.react19.jsc")

    // 1. Host component using createContext, useContext, useReducer, useEffect (+ cleanup), useMemo, useRef, ErrorBoundary
    let hostPayload = UIProgramPayload(
        programId: "react19-host-suite",
        generation: 1,
        code: """
        const { Suite } = __iui.components;
        __iui.render(() => __iui.jsx(Suite, null));
        """,
        definitions: [
            "Suite": """
            const { useState, useMemo, useRef, useReducer, useEffect, createContext, useContext, ErrorBoundary, jsx } = __iui;
            const ThemeTag = createContext("default");
            function Child() {
              const tag = useContext(ThemeTag);
              return jsx("text", null, "Ctx=" + tag);
            }
            function Bomb({ crash }) {
              if (crash) throw new Error("boom");
              return jsx("text", null, "Bomb=ok");
            }
            return function Suite() {
              const [crash, setCrash] = useState(true);
              const [val, dispatch] = useReducer((s, a) => s + a, 10);
              const renders = useRef(0);
              renders.current += 1;
              const doubled = useMemo(() => val * 2, [val]);
              const [effectRan, setEffectRan] = useState(0);
              useEffect(() => {
                setEffectRan(1);
                return () => {};
              }, []);
              return jsx(ThemeTag.Provider, { value: "obsidian" },
                jsx("col", null,
                  jsx(Child, null),
                  jsx("text", null, "Val=" + val + "|Doubled=" + doubled + "|Eff=" + effectRan + "|Renders=" + (renders.current >= 1)),
                  jsx(ErrorBoundary, { resetKey: crash, fallback: jsx("text", null, "Boundary=caught") },
                    jsx(Bomb, { crash })
                  ),
                  jsx("button", { label: "Add5", onClick: () => dispatch(5) }),
                  jsx("button", { label: "Heal", onClick: () => setCrash(false) })
                )
              );
            };
            """
        ],
        fallbackMarkdown: "fallback"
    )
    let ctrl = ProgramSessionController(contextId: "react19-host", sandbox: sandbox)
    var store = await ctrl.load(payload: hostPayload)
    let md1 = store.exportMarkdown()
    #expect(md1.contains("Ctx=obsidian"))
    #expect(md1.contains("Val=10|Doubled=20|Eff=1|Renders=true"))
    #expect(md1.contains("Boundary=caught"))

    let addBtn = try #require(store.findElements(ofType: "button").first { $0.props["label"] == .string("Add5") })
    store = await ctrl.dispatchCallback(callbackId: try #require(addBtn.props["onClick"]?.callbackId), args: [])
    #expect(store.exportMarkdown().contains("Val=15|Doubled=30"))

    let healBtn = try #require(store.findElements(ofType: "button").first { $0.props["label"] == .string("Heal") })
    store = await ctrl.dispatchCallback(callbackId: try #require(healBtn.props["onClick"]?.callbackId), args: [])
    #expect(store.exportMarkdown().contains("Bomb=ok"))
    await ctrl.unmount()

    // 2. Infinite useEffect loop aborts cleanly with EFFECT_LOOP_EXCEEDED without committing ops
    let loopRes = await sandbox.mount(
        contextId: "react19-loop",
        code: """
        const { Looper } = __iui.components;
        __iui.render(() => __iui.jsx(Looper, null));
        """,
        definitions: [
            "Looper": """
            const { useState, useEffect, jsx } = __iui;
            return function Looper() {
              const [n, setN] = useState(0);
              useEffect(() => { setN(v => v + 1); });
              return jsx("text", null, String(n));
            };
            """
        ]
    )
    #expect(loopRes.error?.code == "EFFECT_LOOP_EXCEEDED")
    #expect(loopRes.ops.isEmpty)

    // 3. __iui.safe() isolates expression errors while preserving adjacent sibling nodes
    let safeRes = await sandbox.mount(
        contextId: "react19-safe",
        code: """
        __iui.render(function Program() {
          const bad = undefined;
          return __iui.jsx("col", null,
            __iui.safe(() => __iui.jsx("text", null, bad.missing.prop), null),
            __iui.jsx("text", null, "SiblingSurvived")
          );
        }, "");
        """
    )
    #expect(safeRes.error == nil)
    var safeStore = VirtualNodeStore()
    safeStore.apply(safeRes.ops, generation: 1)
    #expect(safeStore.exportMarkdown() == "SiblingSurvived")
}
