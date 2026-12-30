import IntelligentUICore
import IntelligentUISandbox
import Testing

private let buttonsProgram = """
__iui.render(function Program() {
  const [reverse, setReverse] = __iui.useState(false, { key: "reverse" });
  const [, setHit] = __iui.useState("none", { key: "hit" });
  const buttons=(reverse ? ["B","A"] : ["A","B"]).map(tag =>
    __iui.jsx("button", { key:tag, label:tag, onClick:()=>setHit(tag) }));
  return __iui.jsx("col",null,...buttons,
    __iui.jsx("button",{key:"R",label:"R",onClick:()=>setReverse(r => !r)}));
}, "useState:reverse,useState:hit");
"""

private let epochDefinitions: [String: String] = [
    "EpochButton": """
    const { useState, useEffect, jsx } = __iui;
    return function EpochButton() {
      const [n, setN] = useState(0, { key: "n" });
      const [, setHit] = useState("none", { key: "hit" });
      useEffect(() => { setN(prev => prev + 1); }, []);
      const target = n % 2 ? "A" : "B";
      return jsx("button", { key:"same", label:"Apply", onClick:()=>setHit(target) });
    };
    """
]

private let epochProgram = """
const { EpochButton } = __iui.components;
__iui.render(() => __iui.jsx(EpochButton, null));
"""

private let localProgram = """
__iui.render(function Program() {
  const [count, setCount] = __iui.useState(1, { key: "count" });
  return __iui.jsx("button", { label:"Add", onClick:()=>setCount(c => c + 1) });
}, "useState:count");
"""

private let hostProgram = """
const dispatch = __iui.useAction();
__iui.render(function Program() {
  __iui.useState(1, { key: "n" });
  return __iui.jsx("button", { label:"Go", onClick:()=>
    dispatch({type:"issue_new_turn", payload:{message:"next"}}) });
}, "useState:n");
"""

private func handle(_ label: String, in store: VirtualNodeStore) throws -> Int {
    let button = store.findElements(ofType: "button").first { $0.props["label"] == .string(label) }
    return try #require(button?.props["onClick"]?.callbackId)
}

private func saved(_ key: String, in session: ProgramSessionController) async -> PropValue? {
    let snapshot = await session.programState
    return snapshot?[key]
}

@Test("An evicted and reordered A button cannot select B or consume gestures queued before remount")
func reorderedCallbackRecovery() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.reordered")
    let session = ProgramSessionController(contextId: "target", sandbox: host)
    let payload = UIProgramPayload(programId: "buttons", generation: 1, code: buttonsProgram, fallbackMarkdown: "")
    let first = await session.load(payload: payload)
    let a = try handle("A", in: first)
    let second = await session.dispatchCallback(callbackId: try handle("R", in: first))
    #expect(try handle("A", in: second) == a)
    for i in 0..<34 {
        _ = await host.mount(contextId: "fill-\(i)", code: #"__iui.render(()=>__iui.jsx("text",null,"fill"));"#)
    }
    async let click = session.dispatchCallback(callbackId: a)
    async let queued = session.dispatchCallback(callbackId: a)
    _ = await (click, queued)
    #expect(await saved("hit", in: session) == .string("none"))
    #expect(await session.store.surfaceState.lastError?.code == "CONTROL_REFRESHED")
    let freshA = try handle("A", in: await session.store)
    #expect(freshA != a)
    _ = await session.dispatchCallback(callbackId: freshA)
    #expect(await saved("hit", in: session) == .string("A"))
    await session.unmount()
}

@Test("A matching screen cannot replay an edit against different restored state")
func effectChangesCallbackIdentity() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.epoch")
    let session = ProgramSessionController(contextId: "epoch", sandbox: host)
    let payload = UIProgramPayload(programId: "epoch", generation: 1, code: epochProgram, definitions: epochDefinitions, fallbackMarkdown: "")
    let original = await session.load(payload: payload)
    let old = try handle("Apply", in: original)
    _ = await session.dispatchCallback(callbackId: old)
    #expect(await saved("hit", in: session) == .string("A"))
    await host.unmount(contextId: "epoch")
    let restored = await session.dispatchCallback(callbackId: old)
    #expect(await saved("n", in: session) == .number(2))
    #expect(await saved("hit", in: session) == .string("A"))
    _ = await session.dispatchCallback(callbackId: try handle("Apply", in: restored))
    #expect(await saved("hit", in: session) == .string("B"))
    await session.unmount()
}

@Test("A single equivalent local counter recovers, but no external action inherits a stale gesture")
func localOnlyRecovery() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.local-only")
    let session = ProgramSessionController(contextId: "counter", sandbox: host)
    let original = await session.load(payload: .init(programId: "counter", generation: 1,
                                                     code: localProgram, fallbackMarkdown: ""))
    let old = try handle("Add", in: original)
    await host.unmount(contextId: "counter")
    let recovered = await session.dispatchCallback(callbackId: old)
    #expect(await saved("count", in: session) == .number(2))
    #expect(try handle("Add", in: recovered) != old)
    _ = await session.dispatchCallback(callbackId: old)
    #expect(await saved("count", in: session) == .number(2))
    await session.unmount()

    let other = ProgramSessionController(contextId: "other", sandbox: host)
    let first = await other.load(payload: .init(programId: "other", generation: 1,
                                                 code: hostProgram, fallbackMarkdown: ""))
    let originalHandle = try handle("Go", in: first)
    _ = await other.dispatchCallback(callbackId: old)
    await host.unmount(contextId: "other")
    let next = await other.dispatchCallback(callbackId: originalHandle)
    #expect(await other.emittedActions.isEmpty)
    #expect(next.surfaceState.lastError?.code == "CONTROL_REFRESHED")
    await host.unmount(contextId: "other")
    let repeated = await other.dispatchCallback(callbackId: try handle("Go", in: next))
    #expect(repeated.surfaceState.lastError?.code == "CONTROL_REFRESHED")
    #expect(repeated.refreshNonce == next.refreshNonce + 1)
    let stale = await other.dispatchCallback(callbackId: originalHandle)
    #expect(stale.refreshNonce == repeated.refreshNonce + 1)
    #expect(await other.emittedActions.isEmpty)
    let passive = await other.dispatchCallback(callbackId: originalHandle, isUserInteraction: false)
    #expect(passive.refreshNonce == stale.refreshNonce)
    _ = await other.dispatchCallback(callbackId: try handle("Go", in: repeated))
    #expect(await other.emittedActions.count == 1)
    await other.unmount()
}

@Test("Changing program identity starts a fresh generation namespace even with a lower generation")
func replaceProgramAndCallbacks() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.reuse")
    let ctrl = ProgramSessionController(contextId: "replace", sandbox: host)
    let first = await ctrl.load(payload: .init(programId: "one", generation: 5, code: localProgram, fallbackMarkdown: ""))
    let previous = try handle("Add", in: first)
    _ = await ctrl.dispatchCallback(callbackId: previous)
    let replacement = await ctrl.load(payload: .init(programId: "two", generation: 1, code: localProgram, fallbackMarkdown: ""))
    #expect(replacement.generation == 1)
    #expect(try handle("Add", in: replacement) != previous)
    _ = await ctrl.dispatchCallback(callbackId: previous)
    #expect(await saved("count", in: ctrl) == .number(1))
    await ctrl.unmount()
}

@Test("Failed recovery keeps the previous snapshot until a replacement mount succeeds")
func failedReplacementKeepsTree() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.replacement")
    let session = ProgramSessionController(contextId: "swap", sandbox: host)
    let initial = await session.load(payload: .init(programId: "same", generation: 1, code: localProgram, fallbackMarkdown: ""))
    let handleID = try handle("Add", in: initial)
    await host.unmount(contextId: "swap")
    let stale = await session.load(payload: .init(programId: "same", generation: 2, code: "(", fallbackMarkdown: ""))
    #expect(stale.surfaceState.lastError != nil)
    #expect(stale.hasValidTree)
    #expect(try handle("Add", in: stale) == handleID)
    let fresh = await session.load(payload: .init(programId: "same", generation: 3, code: localProgram, fallbackMarkdown: ""))
    #expect(try handle("Add", in: fresh) != handleID)
    #expect(fresh.generation == 3)
    await session.unmount()
}
