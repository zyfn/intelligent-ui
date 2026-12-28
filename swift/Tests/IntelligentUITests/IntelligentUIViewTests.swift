import Foundation
import IntelligentUI
import SwiftUI
import Testing

@MainActor
@Test("IntelligentUIView and IntelligentUISessionRuntime perform incremental streaming diff, preserve signals, and report state/actions")
func intelligentUIViewFacadeEndToEnd() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.facade")
    let runtime = IntelligentUISessionRuntime(sandbox: sandbox)

    var receivedActions: [ActionEnvelope] = []
    var reportedStates: [[String: PropValue]] = []
    runtime.onAction = { receivedActions.append($0) }
    runtime.onStateChange = { reportedStates.append($0) }

    let gen1 = UIProgramPayload(
        programId: "facade-stream-1",
        generation: 1,
        code: """
        const count = DIL.signal(1, "count");
        const dispatch = DIL.useAction();
        DIL.render(() => DIL.jsx("col", null,
          DIL.jsx("text", null, "Theme=" + DIL.theme + "|Count=" + count.value),
          DIL.jsx("button", { label: "Bump", onClick: () => { count.set(count.value + 1); dispatch({ type: "continue_conversation", payload: { message: "next" } }); } })
        ));
        """,
        fallbackMarkdown: "Count 1"
    )

    runtime.apply(
        payload: gen1,
        hostContext: HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    )

    // Wait briefly for actor load completion
    for _ in 0..<40 where !runtime.store.hasValidTree {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Theme=light|Count=1"))

    // Trigger button callback -> increments signal to 2, emits action, reports state change
    let btn = try #require(runtime.store.findElements(ofType: "button").first)
    let cbId = try #require(btn.props["onClick"]?.callbackId)
    runtime.dispatchCallback(callbackId: cbId, args: [])

    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=2") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=2"))
    #expect(receivedActions.count == 1)
    #expect(receivedActions.first?.type == "continue_conversation")
    #expect(reportedStates.last?["count"] == .number(2))

    // Generation 2 streaming update -> runs incremental Tree Diff & preserves live signal count=2!
    let gen2 = UIProgramPayload(
        programId: "facade-stream-1",
        generation: 2,
        code: """
        const count = DIL.signal(1, "count");
        const dispatch = DIL.useAction();
        DIL.render(() => DIL.jsx("col", null,
          DIL.jsx("text", null, "Theme=" + DIL.theme + "|Count=" + count.value),
          DIL.jsx("text", null, "Streamed footer"),
          DIL.jsx("button", { label: "Bump", onClick: () => { count.set(count.value + 1); dispatch({ type: "continue_conversation", payload: { message: "next" } }); } })
        ));
        """,
        fallbackMarkdown: "Count 2"
    )
    runtime.apply(
        payload: gen2,
        hostContext: HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    )
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Streamed footer") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=2"))
    #expect(runtime.store.exportMarkdown().contains("Streamed footer"))

    // Flip HostContext to dark -> updates in-place without losing Count=2
    runtime.updateHostContext(HostContext(theme: .dark, breakpoint: .regular, locale: "zh-CN"))
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Theme=dark") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Theme=dark|Count=2"))

    // Verify 1-line SwiftUI facade initializer compiles cleanly with default args
    let view = IntelligentUIView(payload: gen2) { _ in }
    #expect(view.payload.generation == 2)

    runtime.teardown()
}
