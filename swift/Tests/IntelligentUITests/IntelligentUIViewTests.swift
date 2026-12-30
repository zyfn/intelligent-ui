import Foundation
import IntelligentUI
import SwiftUI
import Testing

@MainActor
@Test("IntelligentUIView and IntelligentUISessionRuntime perform incremental streaming diff, preserve React state, and report state/actions")
func intelligentUIViewFacadeEndToEnd() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.facade")
    let runtime = IntelligentUISessionRuntime(sandbox: sandbox)

    var receivedActions: [ActionEnvelope] = []
    var reportedStates: [[String: PropValue]] = []
    runtime.onAction = { receivedActions.append($0) }
    runtime.onProgramStateChange = { reportedStates.append($0) }

    let gen1 = UIProgramPayload(
        programId: "facade-stream-1",
        generation: 1,
        code: """
        const dispatch = __iui.useAction();
        __iui.render(function Program() {
          const [count, setCount] = __iui.useState(1, { key: "count" });
          const ctx = __iui.useHostContext();
          return __iui.jsx("col", null,
            __iui.jsx("text", null, "Theme=" + ctx.theme + "|Count=" + count),
            __iui.jsx("button", { label: "Bump", onClick: () => { setCount(c => c + 1); dispatch({ type: "issue_new_turn", payload: { message: "next" } }); } })
          );
        }, "useState:count");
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

    // Trigger button callback -> increments state to 2, emits action, reports state change
    let btn = try #require(runtime.store.findElements(ofType: "button").first)
    let cbId = try #require(btn.props["onClick"]?.callbackId)
    runtime.dispatchCallback(callbackId: cbId, args: [])

    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=2") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=2"))
    #expect(receivedActions.count == 1)
    #expect(receivedActions.first?.type == "issue_new_turn")
    #expect(reportedStates.last?["count"] == .number(2))

    // Generation 2 streaming update -> runs incremental Tree Diff & preserves live state count=2!
    let gen2 = UIProgramPayload(
        programId: "facade-stream-1",
        generation: 2,
        code: """
        const dispatch = __iui.useAction();
        __iui.render(function Program() {
          const [count, setCount] = __iui.useState(1, { key: "count" });
          const ctx = __iui.useHostContext();
          return __iui.jsx("col", null,
            __iui.jsx("text", null, "Theme=" + ctx.theme + "|Count=" + count),
            __iui.jsx("text", null, "Streamed footer"),
            __iui.jsx("button", { label: "Bump", onClick: () => { setCount(c => c + 1); dispatch({ type: "issue_new_turn", payload: { message: "next" } }); } })
          );
        }, "useState:count");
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

@MainActor
@Test("P1-8: Two IntelligentUISessionRuntime instances with identical programId stay isolated on shared sandbox")
func twinRuntimesWithSameProgramIdStayIsolated() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.twin.isolation")
    let rtA = IntelligentUISessionRuntime(sandbox: sandbox)
    let rtB = IntelligentUISessionRuntime(sandbox: sandbox)

    let payload = UIProgramPayload(
        programId: "shared-program-id",
        generation: 1,
        code: """
        __iui.render(function Program() {
          const [count, setCount] = __iui.useState(1, { key: "count" });
          return __iui.jsx("col", null,
            __iui.jsx("text", null, "Count=" + count),
            __iui.jsx("button", { label: "+", onClick: () => setCount(c => c + 1) })
          );
        }, "useState:count");
        """,
        fallbackMarkdown: "Count=1"
    )
    let ctx = HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    rtA.apply(payload: payload, hostContext: ctx)
    rtB.apply(payload: payload, hostContext: ctx)

    for _ in 0..<40 where (!rtA.store.hasValidTree || !rtB.store.hasValidTree) {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(rtA.store.exportMarkdown().contains("Count=1"))
    #expect(rtB.store.exportMarkdown().contains("Count=1"))

    // Tear down A -> B must continue operating independently without CONTEXT_NOT_FOUND
    rtA.teardown()
    try await Task.sleep(nanoseconds: 40_000_000)

    let btnB = try #require(rtB.store.findElements(ofType: "button").first)
    let cbB = try #require(btnB.props["onClick"]?.callbackId)
    rtB.dispatchCallback(callbackId: cbB, args: [])

    for _ in 0..<40 where !rtB.store.exportMarkdown().contains("Count=2") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(rtB.store.exportMarkdown().contains("Count=2"))
    rtB.teardown()
}

@MainActor
@Test("MessageBreak splits one payload into shared-state segments and renders per-segment nodeIds cleanly")
func messageBreakSharedStateAndSegments() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.messagebreak")
    let runtime = IntelligentUISessionRuntime(sandbox: sandbox)

    // Generation 1 (streaming): intro + trailing MessageBreak -> only 1 non-empty segment
    let gen1 = UIProgramPayload(
        programId: "mb-stream-1",
        generation: 1,
        code: """
        __iui.render(function Program() {
          const [choice, setChoice] = __iui.useState("Hotel A", { key: "choice" });
          return __iui.jsx("card", { variant: "clear" },
            __iui.jsx("text", null, "Picked: " + choice),
            __iui.jsx("message-break", null)
          );
        }, "useState:choice");
        """,
        fallbackMarkdown: "Fallback"
    )
    runtime.apply(payload: gen1, hostContext: HostContext())
    for _ in 0..<40 where !runtime.store.hasValidTree {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.messageSegments.count == 1)

    // Generation 2: 3 non-empty segments sharing `choice` state + button callback in segment 1
    let gen2 = UIProgramPayload(
        programId: "mb-stream-1",
        generation: 2,
        code: """
        __iui.render(function Program() {
          const [choice, setChoice] = __iui.useState("Hotel A", { key: "choice" });
          return __iui.jsx("card", { variant: "clear" },
            __iui.jsx("text", null, "Picked: " + choice),
            __iui.jsx("message-break", null),
            __iui.jsx("message-break", null),
            __iui.jsx("button", { label: "Choose B", onClick: () => setChoice("Hotel B") }),
            __iui.jsx("message-break", null),
            __iui.jsx("text", null, "Summary: " + choice)
          );
        }, "useState:choice");
        """,
        fallbackMarkdown: "Fallback"
    )
    runtime.apply(payload: gen2, hostContext: HostContext())
    for _ in 0..<40 where runtime.store.messageSegments.count < 3 {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.messageSegments.count == 3)

    // Dispatch button callback from segment 1 -> updates segment 0 and segment 2 in the SAME sandbox
    let btn = try #require(runtime.store.findElements(ofType: "button").first)
    let cbId = try #require(btn.props["onClick"]?.callbackId)
    runtime.dispatchCallback(callbackId: cbId, args: [])
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Hotel B") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Picked: Hotel B"))
    #expect(runtime.store.exportMarkdown().contains("Summary: Hotel B"))

    // Host renders each segment directly using its own SwiftUI VStack + IntelligentUISurfaceView(..., nodeIds:)
    let hostOwnedStack = VStack(alignment: .leading, spacing: 10) {
        ForEach(runtime.store.messageSegments) { segment in
            IntelligentUISurfaceView(
                store: runtime.store,
                fallbackMarkdown: "Fallback",
                nodeIds: segment.nodeIds
            )
        }
    }
    let renderer = ImageRenderer(content: hostOwnedStack.frame(width: 320))
    _ = renderer.cgImage

    runtime.teardown()
}

@MainActor
@Test("IntelligentUIView and IntelligentUISessionRuntime sync live programState and apply fresh initialProgramState across programId reuse")
func intelligentUIViewProgramStateSyncAndReuse() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.programState.reuse")
    let runtime = IntelligentUISessionRuntime(
        sandbox: sandbox,
        initialProgramState: ["count": .number(5)]
    )

    let counterCode = """
    __iui.render(function Program() {
      const [count, setCount] = __iui.useState(1, { key: "count" });
      return __iui.jsx("col", null,
        __iui.jsx("text", null, "Count=" + count),
        __iui.jsx("button", { label: "+", onClick: () => setCount(c => c + 1) })
      );
    }, "useState:count");
    """

    let p1 = UIProgramPayload(programId: "prog-reuse-1", generation: 1, code: counterCode, fallbackMarkdown: "Count")
    let p2 = UIProgramPayload(programId: "prog-reuse-2", generation: 1, code: counterCode, fallbackMarkdown: "Count")
    let p3 = UIProgramPayload(programId: "prog-reuse-3", generation: 1, code: counterCode, fallbackMarkdown: "Count")
    let ctx = HostContext(theme: .light, breakpoint: .compact, locale: "en-US")

    // 1. First mount consumes initialProgramState (count=5)
    runtime.apply(payload: p1, hostContext: ctx)
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=5") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=5"))

    // 2. Live G10 programState update mutates state without remounting, and empty dict resets to default (1)
    runtime.updateProgramState(["count": .number(42)])
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=42") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=42"))

    runtime.updateProgramState([:])
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=1") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=1"))

    // 3. Switching programId on the reused runtime applies the fresh initialProgramState instead of losing it
    runtime.apply(payload: p2, hostContext: ctx, initialProgramState: ["count": .number(9)])
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=9") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=9"))

    // 4. Switching again with nil initialProgramState starts clean at default (1) without leaking p2's state
    runtime.apply(payload: p3, hostContext: ctx, initialProgramState: nil)
    for _ in 0..<40 where !runtime.store.exportMarkdown().contains("Count=1") {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.exportMarkdown().contains("Count=1"))

    // 5. IntelligentUIView exposes symmetric programState initializer parameter
    let view = IntelligentUIView(payload: p2, programState: ["count": .number(9)]) { _ in }
    #expect(view.programState == ["count": .number(9)])

    runtime.teardown()
}
