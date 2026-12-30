import IntelligentUI
@testable import IntelligentUIComponents
import Testing

@Test("The host relays each delayed edit, including an unchanged or normalized final value")
@MainActor
func realEditReceipts() async throws {
    let runtime = IntelligentUISessionRuntime(sandbox: JavaScriptCoreSandbox(queueLabel: "test.receipts"))
    defer { runtime.teardown() }
    let payload = UIProgramPayload(
        programId: "confirm", generation: 1,
        code: """
        __iui.render(function Program() {
          const [n, setN] = __iui.useState(10, { key: "n" });
          return __iui.jsx("slider", {
            min:0, max:50, value:n, onChange: i=>setN(Math.min(i,30))
          });
        }, "useState:n");
        """, fallbackMarkdown: "10"
    )
    runtime.apply(payload: payload, hostContext: HostContext())
    for _ in 0..<100 where !runtime.store.hasValidTree {
        try await Task.sleep(for: .milliseconds(5))
    }
    let slider = try #require(runtime.store.findElements(ofType: "slider").first)
    let callback = try #require(slider.props["onChange"]?.callbackId)
    func submit(_ value: Double, delay: Int) -> AsyncStream<PropValue> {
        ControlReceipt.dispatch(node: slider.id, callback: callback) {
            Task { @MainActor in
                try await Task.sleep(for: .milliseconds(delay))
                runtime.dispatchCallback(callbackId: callback, args: [.number(value)])
            }
        }
    }
    var state = OptimisticControlState<Double>(initialValue: 10)
    state.applyLocalEdit(20)
    let firstRevision = state.pendingGeneration
    var first = submit(20, delay: 40).makeAsyncIterator()
    state.applyLocalEdit(10)
    let lastRevision = state.pendingGeneration
    var last = submit(10, delay: 100).makeAsyncIterator()
    let intermediate = await first.next()
    #expect(intermediate == .number(20))
    #expect(runtime.store.element(for: slider.id)?.props["value"] == intermediate)
    state.settle(intermediate?.numberValue, for: firstRevision)
    #expect(state.value == 10 && state.hasPendingEvent)
    let final = await last.next()
    #expect(final == .number(10))
    state.settle(final?.numberValue, for: lastRevision)
    #expect(state.value == 10 && !state.hasPendingEvent)
    var clamped = submit(40, delay: 0).makeAsyncIterator()
    #expect(await clamped.next() == .number(30))
    var unchanged = submit(40, delay: 0).makeAsyncIterator()
    #expect(await unchanged.next() == .number(30))
    #expect(await unchanged.next() == nil)
    var detached = ControlReceipt.dispatch(node: slider.id, callback: callback) {}.makeAsyncIterator()
    #expect(await detached.next() == nil)
}

@Test("A confirmed local remount delivers the new value to the original gesture")
func receiptAfterEviction() async throws {
    let host = JavaScriptCoreSandbox(queueLabel: "test.recovered-receipt")
    let session = ProgramSessionController(contextId: "receipt", sandbox: host)
    let original = await session.load(payload: .init(programId: "receipt", generation: 1, code: """
        __iui.render(function Program() {
          const [n, setN] = __iui.useState(10, { key: "n" });
          return __iui.jsx("slider",{min:0,max:50,value:n,onChange:i=>setN(i)});
        }, "useState:n");
        """, fallbackMarkdown: ""))
    let slider = try #require(original.findElements(ofType: "slider").first)
    let id = try #require(slider.props["onChange"]?.callbackId)
    await host.unmount(contextId: "receipt")
    var receipt = ControlReceipt.dispatch(node: slider.id, callback: id) {
        Task { _ = await session.dispatchCallback(callbackId: id, args: [.number(25)]) }
    }.makeAsyncIterator()
    #expect(await receipt.next() == .number(25))
    #expect(await receipt.next() == nil)
    await session.unmount()
}
