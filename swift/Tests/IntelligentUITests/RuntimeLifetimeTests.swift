import Foundation
import Testing
@testable import IntelligentUI

@MainActor
@Test("Callback bursts drain completed tasks, notify through the committed snapshot and reject stale fallback copy")
func boundedCallbackLifetime() async throws {
    let rt = IntelligentUISessionRuntime(sandbox: JavaScriptCoreSandbox(queueLabel: "lifetime"))
    let code = """
      __iui.render(function Program() {
        const [n, setN] = __iui.useState(0, { key: "n" });
        return __iui.jsx("button", { label: String(n), onClick: () => setN(v => v + 1) });
      }, "useState:n");
      """
    let current = UIProgramPayload(programId: "active", generation: 2, code: code, fallbackMarkdown: "Current")
    var last = [String: PropValue]()
    rt.onProgramStateChange = { last = $0 }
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
    let runtime = IntelligentUISessionRuntime()
    func reconstructedScope(_ owner: IntelligentUISessionRuntime) -> UUID? {
        let view = IntelligentUIView(payload: payload, imageLoader: Loader())
        return owner.scopedLoader(view.imageLoader, program: view.payload.programId).imageCacheScope
    }
    let first = try #require(reconstructedScope(runtime))
    #expect(reconstructedScope(runtime) == first)
    #expect(reconstructedScope(IntelligentUISessionRuntime()) != first)
    #expect(runtime.scopedLoader(Loader(), program: "other").imageCacheScope != first)
    struct Account: IntelligentUIImageLoader {
        let imageCacheScope: UUID?
        func loadImageData(from url: URL) async throws -> Data { Data() }
    }
    let account = UUID()
    #expect(runtime.scopedLoader(Account(imageCacheScope: account), program: "view").imageCacheScope == account)
    #expect(runtime.scopedLoader(Account(imageCacheScope: UUID()), program: "view").imageCacheScope != account)
}
