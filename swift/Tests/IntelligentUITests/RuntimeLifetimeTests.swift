import Foundation
import Testing
@testable import IntelligentUI

@MainActor
@Test("Callback bursts drain completed tasks, notify through the committed snapshot and reject stale fallback copy")
func boundedCallbackLifetime() async throws {
    let rt = IntelligentUISessionRuntime(sandbox: JavaScriptCoreSandbox(queueLabel: "lifetime"))
    let code = """
      const n = __iui.signal(0, "n");
      __iui.render(() => __iui.jsx("button", { label: String(n.value), onClick: () => n.set(n.value + 1) }));
      """
    let current = UIProgramPayload(programId: "active", generation: 2, code: code, fallbackMarkdown: "Current")
    var last = [String: PropValue]()
    rt.onWidgetStateChange = { last = $0 }
    rt.apply(payload: current, hostContext: .init())
    for _ in 0..<100 where !rt.store.hasValidTree { try await Task.sleep(for: .milliseconds(5)) }
    let button = try #require(rt.store.element(for: 1))
    let cb = try #require(button.props["onClick"]?.callbackId)
    for _ in 0..<128 { rt.dispatchCallback(callbackId: cb, args: []) }
    for _ in 0..<500 where rt.pendingEffectCount != 0 { try await Task.sleep(for: .milliseconds(5)) }
    #expect(rt.pendingEffectCount == 0)
    #expect(last["n"] == .number(128))
    #expect(rt.store.element(for: 1)?.props["label"] == .string("128"))
    rt.apply(payload: .init(programId: "active", generation: 1, code: code, fallbackMarkdown: "Old"), hostContext: .init())
    #expect(rt.fallbackMarkdown == "Current")
    rt.teardown()
    rt.apply(payload: current, hostContext: .init())
    for _ in 0..<200 where rt.store.element(for: 1)?.props["label"] != .string("0") { try await Task.sleep(for: .milliseconds(5)) }
    #expect(rt.store.element(for: 1)?.props["label"] == .string("0"))
    rt.teardown()
}

@MainActor
@Test("A value image source keeps its scope on redraw without mixing independent message hosts")
func viewLoaderLifetime() throws {
    struct Loader: IntelligentUIImageLoader {
        func loadImageData(from url: URL) async throws -> Data { Data() }
    }
    let payload = UIProgramPayload(programId: "view", generation: 1, code: "", fallbackMarkdown: "")
    let first = IntelligentUIView(payload: payload, imageLoader: Loader())
    let scope = try #require(first.renderLoader.imageCacheScope)
    #expect(first.renderLoader.imageCacheScope == scope)
    let second = IntelligentUIView(payload: payload, imageLoader: Loader())
    #expect(second.renderLoader.imageCacheScope != scope)
}
