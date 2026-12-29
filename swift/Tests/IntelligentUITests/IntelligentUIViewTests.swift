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
        const count = DIL.signal(1, "count");
        DIL.render(() => DIL.jsx("col", null,
          DIL.jsx("text", null, "Count=" + count.value),
          DIL.jsx("button", { label: "+", onClick: () => count.set(count.value + 1) })
        ));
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
@Test("MessageBreak splits one payload into shared-state segments and invokes SwiftUI segmentContainer cleanly")
func messageBreakSharedStateAndSegmentContainer() async throws {
    let sandbox = JavaScriptCoreSandbox(queueLabel: "test.messagebreak")
    let runtime = IntelligentUISessionRuntime(sandbox: sandbox)

    // Generation 1 (streaming): intro + trailing MessageBreak -> only 1 non-empty segment
    let gen1 = UIProgramPayload(
        programId: "mb-stream-1",
        generation: 1,
        code: """
        const choice = DIL.signal("Hotel A", "choice");
        DIL.render(() => DIL.jsx("card", { variant: "clear" },
          DIL.jsx("text", null, "Picked: " + choice.value),
          DIL.jsx("message-break", null)
        ));
        """,
        fallbackMarkdown: "Fallback"
    )
    runtime.apply(payload: gen1, hostContext: HostContext())
    for _ in 0..<40 where !runtime.store.hasValidTree {
        try await Task.sleep(nanoseconds: 10_000_000)
    }
    #expect(runtime.store.messageSegments.count == 1)

    // Generation 2: 3 non-empty segments sharing `choice` signal + button callback in segment 1
    let gen2 = UIProgramPayload(
        programId: "mb-stream-1",
        generation: 2,
        code: """
        const choice = DIL.signal("Hotel A", "choice");
        DIL.render(() => DIL.jsx("card", { variant: "clear" },
          DIL.jsx("text", null, "Picked: " + choice.value),
          DIL.jsx("message-break", null),
          DIL.jsx("message-break", null),
          DIL.jsx("button", { label: "Choose B", onClick: () => choice.set("Hotel B") }),
          DIL.jsx("message-break", null),
          DIL.jsx("text", null, "Summary: " + choice.value)
        ));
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

    // Verify SwiftUI host segmentContainer modifier renders all 3 non-empty segments cleanly
    var renderedIndices: Set<Int> = []
    let surface = IntelligentUISurfaceView(store: runtime.store, fallbackMarkdown: "Fallback")
        .segmentContainer(spacing: 10) { idx, content in
            let _ = renderedIndices.insert(idx)
            content
                .padding(12)
                .background(Color.gray.opacity(0.1), in: RoundedRectangle(cornerRadius: 16))
        }
    let renderer = ImageRenderer(content: surface.frame(width: 320))
    _ = renderer.cgImage
    #expect(renderedIndices == Set([0, 1, 2]))

    // Also verify top-level IntelligentUIView.segmentContainer facade compiles cleanly
    let facadeView = IntelligentUIView(payload: gen2) { _ in }
        .segmentContainer(spacing: 8) { _, content in
            content.padding(12)
        }
    #expect(facadeView.payload.generation == 2)

    runtime.teardown()
}
