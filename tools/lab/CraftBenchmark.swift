import Combine
import Darwin
import IntelligentUICore
import IntelligentUIComponents
import IntelligentUISandbox
import QuartzCore
import SwiftUI
import UIKit
import XCTest

@MainActor
enum CraftCounters {
    static var history = 0
    static var live = 0
    static func record(_ id: String) {
        if id == "live" { live += 1 } else { history += 1 }
    }
}

struct CraftSamples: Encodable {
    let count: Int
    let p50: Double
    let p95: Double
    let p99: Double
    let max: Double

    init(_ values: [Double]) {
        let sorted = values.sorted()
        func q(_ fraction: Double) -> Double {
            guard !sorted.isEmpty else { return 0 }
            let i = Int(ceil(Double(sorted.count) * fraction)) - 1
            return (sorted[i] * 1000).rounded() / 1000
        }
        count = values.count
        p50 = q(0.5)
        p95 = q(0.95)
        p99 = q(0.99)
        max = q(1)
    }
}

struct CraftBenchmark: Encodable {
    let sessionMS: CraftSamples
    let renderMS: CraftSamples
    let elapsedMS: Double
    let frameMS: CraftSamples
    let displayPeriodMS: Double
    let delayedFrames: Int
    let gapsOver33ms: Int
    let maxFramesPerSecond: Int
    let transcriptCount: Int
    let loadedHistory: Int
    let streamFrames: Int
    let inputEvents: Int
    let controlPublications: Int
    let historyRowSubmissions: Int
    let liveRowSubmissions: Int
    let historyPublishes: Int
    let terminalValue: Double?
    let terminalGeneration: Int
    let expectedGeneration: Int
    let startRSSMiB: Double
    let peakRSSMiB: Double
    let finishRSSMiB: Double
    let scrollDistance: Double
    let frameIntervals: [Double]
}

/// Measure row submissions at the Equatable boundary. Descendant SwiftUI
/// invalidations are separate and do not require patching the chat source.
@MainActor
private struct MeasuredRow: View, Equatable {
    let row: ChatMessageSurfaceView
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool { lhs.row == rhs.row }
    var body: some View {
        let _ = CraftCounters.record(row.message.id)
        row
    }
}

@MainActor
private struct Transcript: View {
    @ObservedObject var model: ChatViewModel
    let context: HostContext
    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                ForEach(model.activeSession?.messages ?? []) { message in
                    MeasuredRow(row: ChatMessageSurfaceView(message: message, assistantUsesBubbles: true,
                                                           viewModel: model, hostContext: context))
                        .equatable()
                        .id(message.id)
                }
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 24)
        }
    }
}

@MainActor
private final class DisplaySampler: NSObject {
    var intervals: [Double] = []
    var periods: [Double] = []
    private var last: CFTimeInterval?
    @objc func tick(_ link: CADisplayLink) {
        // Current display timestamps measure missed main-runloop ticks, not GPU presentation.
        if let last { intervals.append((link.timestamp - last) * 1000) }
        periods.append((link.targetTimestamp - link.timestamp) * 1000)
        last = link.timestamp
    }
}

@MainActor
private func scrollView(in view: UIView) -> UIScrollView? {
    if let scroll = view as? UIScrollView, scroll.contentSize.height > scroll.bounds.height { return scroll }
    for child in view.subviews {
        if let found = scrollView(in: child) { return found }
    }
    return nil
}

private func residentMiB() -> Double {
    var data = mach_task_basic_info()
    let size = MemoryLayout<mach_task_basic_info>.size / MemoryLayout<integer_t>.size
    var count = mach_msg_type_number_t(size)
    let status = withUnsafeMutablePointer(to: &data) { pointer in
        pointer.withMemoryRebound(to: integer_t.self, capacity: size) {
            task_info(mach_task_self_, task_flavor_t(MACH_TASK_BASIC_INFO), $0, &count)
        }
    }
    return status == KERN_SUCCESS ? Double(data.resident_size) / 1048576 : 0
}

private func control(_ type: String, in tree: VirtualNodeStore) -> VirtualElementNode? {
    func walk(_ id: Int) -> VirtualElementNode? {
        guard let element = tree.element(for: id) else { return nil }
        if element.type == type { return element }
        for child in element.children {
            if let result = walk(child) { return result }
        }
        return nil
    }
    for root in tree.rootIds {
        if let result = walk(root) { return result }
    }
    return nil
}

extension IUIGallerySnapshotTests {
    func testRawStreamPreview() {
        for partial in ["ex", "export const n = signal(2);", "<Card", "```mdx\n<Text>{q.value}", "$$\\frac", "| a | b |"] {
            XCTAssertEqual(ChatStreamPreview.prefix(partial), "")
            XCTAssertEqual(ChatStreamPreview.prefix("Already here\n\n" + partial), "Already here")
        }
        XCTAssertEqual(ChatStreamPreview.prefix("Price $100 or $105"), "Price $100 or $105")
        for text in ["$299/night — [Book](https://example.com/?q=tokyo)", "$100-200 (tax = 10%)", "The value $x^2$ is positive",
                     "let me compare flights", "Flights from $299 — [View](https://example.com/?q=tokyo)",
                     "Deposit: $100 = 20%", "Price $100 - [Order](https://example.com/?x=1)", "Deposit $100 + fees = 20%"] {
            XCTAssertEqual(ChatStreamPreview.prefix(text), text)
        }
        XCTAssertEqual(ChatStreamPreview.prefix("Text < 10"), "Text < 10")
        XCTAssertEqual(ChatStreamPreview.prefix("Cost $100.50"), "Cost $100.50")
        XCTAssertEqual(ChatStreamPreview.prefix("Value $x^2$"), "Value $x^2$")
        XCTAssertEqual(ChatStreamPreview.prefix("Value $x^"), "Value")
        XCTAssertEqual(ChatStreamPreview.prefix("Value **bold*"), "Value bold")
        XCTAssertEqual(ChatStreamPreview.prefix("See [explanation](https://ex"), "See explanation")
        XCTAssertEqual(ChatStreamPreview.prefix("Example `<Card />`"), "Example `<Card />`")
        XCTAssertEqual(ChatStreamPreview.prefix("Safe\n\n<message_b"), "Safe")
        XCTAssertEqual(ChatStreamPreview.prefix("Try it\n```swift\nlet x = 2\n```"), "Try it\n```swift\nlet x = 2\n```")
    }

    func testInterruptedPresentation() {
        let model = ChatViewModel()
        var id = "partial"
        func start(_ source: String) {
            model.activeSession = ChatSession(id: "chat", title: "", createdAt: "", updatedAt: "", messages: [
                ChatMessage(id: id, role: "assistant", content: source, isStreaming: true)
            ])
        }
        start("Ready\n\n<Card><Title")
        model.replay(.error("offline"), activeAssistantId: &id, hostContext: HostContext())
        XCTAssertEqual(model.activeSession?.messages.first?.content, "Ready")
        XCTAssertFalse(model.activeSession?.messages.first?.isStreaming ?? true)
        start("export const count = sig")
        model.replay(.error("offline"), activeAssistantId: &id, hostContext: HostContext())
        XCTAssertTrue(model.activeSession?.messages.isEmpty == true)
        model.newChat()
    }

    func testProgramTextCoalescing() {
        let model = ChatViewModel()
        var id = "answer"
        let payload = UIProgramPayload(programId: id, generation: 1,
            code: "__iui.render(()=>__iui.jsx('text',null,'ready'));", fallbackMarkdown: "ready")
        let message = ChatMessage(id: id, role: "assistant", content: "ready", uiProgram: payload, isStreaming: true)
        model.activeSession = ChatSession(id: "chat", title: "", createdAt: "", updatedAt: "", messages: [message])
        var changes = 0
        let observation = model.$activeSession.dropFirst().sink { _ in changes += 1 }
        defer { observation.cancel(); model.newChat() }
        let part = " follow-up"
        for _ in 0..<400 {
            model.replay(.textDelta(part), activeAssistantId: &id, hostContext: HostContext())
        }
        print("paired-events raw=400 sessionWrites=\(changes)")
        XCTAssertEqual(changes, 0, "Program source is buffered while the visible surface is driven by UI programs")
        model.replay(.done(sessionId: "chat", messageId: id, content: nil, uiProgram: payload,
                                     toolEvents: nil, mode: nil), activeAssistantId: &id, hostContext: HostContext())
        XCTAssertEqual(model.activeSession?.messages.first?.content, "ready" + String(repeating: part, count: 400))
        XCTAssertFalse(model.activeSession?.messages.first?.isStreaming ?? true)
    }

    func testTranscriptOwnership() async throws {
        let vm = ChatViewModel()
        let context = HostContext()
        let payload = UIProgramPayload(programId: "row", generation: 2,
            code: "__iui.render(() => __iui.jsx('text', null, 'ready'));", fallbackMarkdown: "current")
        let row = ChatMessage(id: "membership", role: "assistant", content: "", uiProgram: payload)
        vm.activeSession = ChatSession(id: "old", title: "A", createdAt: "", updatedAt: "", messages: [row])
        let runtime = vm.runtime(for: row, hostContext: context)
        for _ in 0..<200 where !runtime.store.hasValidTree { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(runtime.store.exportMarkdown(), "ready")
        var updates = 0
        let watch = runtime.objectWillChange.sink { updates += 1 }
        defer { watch.cancel() }
        for _ in 0..<50 { _ = vm.runtime(for: row, hostContext: context) }
        let stale = UIProgramPayload(programId: "row", generation: 1, code: payload.code, fallbackMarkdown: "stale")
        runtime.apply(payload: stale, hostContext: context) { _ in }
        XCTAssertEqual(runtime.fallbackMarkdown, "current")
        XCTAssertEqual(updates, 0)
        vm.newChat()
        XCTAssertFalse(runtime.isMounted)
        vm.activeSession = ChatSession(id: "new", title: "B", createdAt: "", updatedAt: "", messages: [row])
        var oldID = "expired"
        vm.replay(.textDelta("wrong thread"), activeAssistantId: &oldID, hostContext: context)
        XCTAssertEqual(vm.activeSession?.messages.first?.content, "")
        let fresh = vm.runtime(for: row, hostContext: context)
        XCTAssertFalse(fresh === runtime)
        for _ in 0..<200 where !fresh.store.hasValidTree { try await Task.sleep(for: .milliseconds(5)) }
        XCTAssertEqual(fresh.store.exportMarkdown(), "ready")
        vm.newChat()
    }

    private func benchmarkOneSurface(_ payload: UIProgramPayload, window: UIWindow) async throws -> (CraftSamples, CraftSamples) {
        let controller = ProgramSessionController(contextId: "isolated-benchmark", enabledExtended: PrimitiveRegistry.extendedTags)
        var tree = await controller.load(payload: payload, hostContext: .init(locale: "zh-CN"))
        XCTAssertTrue(tree.hasValidTree)
        let config = IntelligentUIRenderConfig(strings: .chinese, enabledExtendedPrimitives: PrimitiveRegistry.extendedTags)
        let host = UIHostingController(rootView: IntelligentUISurfaceView(store: tree, fallbackMarkdown: "", config: config))
        window.rootViewController = host
        var updates = [Double]()
        var layouts = [Double]()
        for i in 0..<140 {
            let isTab = i % 6 == 5
            let tag = isTab ? "tabs" : "slider"
            let callback = try XCTUnwrap(control(tag, in: tree)?.props["onChange"]?.callbackId)
            let input: PropValue = isTab ? .string(["single","room","all"][i / 6 % 3]) : .number(Double(1 + i * 5 % 12))
            let start = CACurrentMediaTime()
            tree = await controller.dispatchCallback(callbackId: callback, args: [input])
            let mounted = CACurrentMediaTime()
            guard tree.surfaceState.lastError == nil, control(tag, in: tree)?.props["value"] == input else {
                throw NSError(domain: "CraftCallback", code: i)
            }
            host.rootView = IntelligentUISurfaceView(store: tree, fallbackMarkdown: "", config: config)
            let height = host.sizeThatFits(in: CGSize(width: 320, height: CGFloat.greatestFiniteMagnitude)).height
            host.view.frame = CGRect(x: 0, y: 0, width: 320, height: height)
            host.view.setNeedsLayout()
            host.view.layoutIfNeeded()
            if i >= 20 {
                updates.append((mounted-start)*1000)
                layouts.append((CACurrentMediaTime()-mounted)*1000)
            }
        }
        await controller.unmount()
        window.rootViewController = nil
        return (CraftSamples(updates), CraftSamples(layouts))
    }

    func measureCraft(_ input: CraftInput, window: UIWindow, directory: URL) async throws -> CraftBenchmark {
        let (update, render) = try await benchmarkOneSurface(input.benchmarkPayload("stress"), window: window)
        let context = HostContext(theme: .light, breakpoint: .compact, locale: "zh-CN")
        let model = ChatViewModel()
        let firstRSS = residentMiB()
        let history = try (0..<48).map { index -> ChatMessage in
            let kind = ["feed","reader","feed","math","feed","chart"][index % 6]
            return ChatMessage(id:"row-\(index)", role:"assistant", content:"", uiProgram:try input.benchmarkPayload(kind))
        }
        let tool = ChatMessage(id:"controls", role:"assistant", content:"", uiProgram:try input.benchmarkPayload("tool"))
        var activeId = "live"
        let live = ChatMessage(id:activeId, role:"assistant", content:"", isStreaming:true)
        model.activeSession = ChatSession(id:"craft", title:"Craft", createdAt:"", updatedAt:"", messages:history+[tool,live])
        let controlRuntime = model.runtime(for: tool, hostContext: context)
        let liveRuntime = model.runtime(for: live, hostContext: context)
        let host = UIHostingController(rootView: Transcript(model:model, context:context))
        window.overrideUserInterfaceStyle = .light
        window.frame = CGRect(x:0, y:0, width:393, height:852)
        window.rootViewController = host
        host.view.frame = window.bounds
        host.view.layoutIfNeeded()
        try await Task.sleep(for:.milliseconds(1250))
        let scroll = try XCTUnwrap(scrollView(in: host.view))
        scroll.setContentOffset(CGPoint(x:0, y:max(0,scroll.contentSize.height-scroll.bounds.height)), animated:false)
        try await Task.sleep(for:.milliseconds(400))
        let loadedHistory = history.filter { model.presentationRuntime(for: $0.id).store.hasValidTree }.count
        XCTAssertEqual(loadedHistory, history.count, "A collapsed or unmounted row is not a faster chat")
        let still = model.runtime(for: history[0], hostContext:context)
        var publishes = 0
        var outcomes = 0
        let updates = controlRuntime.$store.dropFirst().sink { _ in outcomes += 1 }
        let observation = still.objectWillChange.sink { publishes += 1 }
        defer { observation.cancel(); updates.cancel() }
        let sampler = DisplaySampler()
        let link = CADisplayLink(target:sampler, selector:#selector(DisplaySampler.tick(_:)))
        link.add(to:.main, forMode:.common)
        defer { link.invalidate() }
        CraftCounters.history = 0
        CraftCounters.live = 0
        var peak = residentMiB()
        let start = CACurrentMediaTime()
        var distance: CGFloat = 0
        let frames = Array(input.feed.prefix(120))
        XCTAssertEqual(frames.count,120)
        var dispatched = 0
        for (i, frame) in frames.enumerated() {
            // Fixed work, paced at up to 60 updates/s. Do not discard late samples.
            let wait = start + Double(i) / 60 - CACurrentMediaTime()
            if wait > 0 { try await Task.sleep(for:.seconds(wait)) }
            let progress = Double(i) / Double(frames.count-1)
            let fraction = 0.5 + 0.5 * cos(2 * Double.pi * progress)
            let y = max(0,scroll.contentSize.height-scroll.bounds.height)*fraction
            distance += abs(y-scroll.contentOffset.y)
            scroll.setContentOffset(CGPoint(x:0,y:y), animated:false)
            model.replay(.uiProgram(messageId:activeId,uiProgram:frame.payload),
                                   activeAssistantId:&activeId,hostContext:context)
            let isTab = i % 6 == 5
            if let cb = control(isTab ? "tabs":"slider", in:controlRuntime.store)?.props["onChange"]?.callbackId {
                let value: PropValue = isTab ? .string(["single","room","all"][i / 6 % 3]) : .number(Double(1 + i * 5 % 12))
                controlRuntime.dispatchCallback(callbackId:cb,args:[value])
                dispatched += 1
            }
            if i % 5 == 0 { peak = max(peak,residentMiB()) }
            await Task.yield()
        }
        let expected = try XCTUnwrap(frames.last?.payload.generation)
        for _ in 0..<200 {
            if liveRuntime.store.generation >= expected && outcomes >= dispatched &&
                control("tabs",in:controlRuntime.store)?.props["value"] == .string("room") { break }
            try await Task.sleep(for:.milliseconds(10))
        }
        let elapsed = (CACurrentMediaTime()-start)*1000
        link.invalidate()
        XCTAssertEqual(dispatched, 120)
        XCTAssertEqual(liveRuntime.store.generation, expected)
        XCTAssertEqual(control("slider",in:controlRuntime.store)?.props["value"], .number(3))
        XCTAssertEqual(control("tabs",in:controlRuntime.store)?.props["value"], .string("room"))
        XCTAssertGreaterThan(distance, 1000)
        XCTAssertEqual(outcomes, dispatched)
        XCTAssertFalse(sampler.intervals.isEmpty)
        let period = CraftSamples(sampler.periods).p50
        let result = CraftBenchmark(
            sessionMS:update, renderMS:render, elapsedMS:elapsed, frameMS:CraftSamples(sampler.intervals),
            displayPeriodMS:period, delayedFrames:sampler.intervals.filter { $0 > period * 1.5 }.count,
            gapsOver33ms:sampler.intervals.filter { $0 > 33.34 }.count, maxFramesPerSecond:window.screen.maximumFramesPerSecond,
            transcriptCount:history.count+2,loadedHistory:loadedHistory,streamFrames:frames.count,inputEvents:dispatched,
            controlPublications:outcomes,
            historyRowSubmissions:CraftCounters.history,liveRowSubmissions:CraftCounters.live,historyPublishes:publishes,
            terminalValue:control("slider",in:controlRuntime.store)?.props["value"]?.numberValue,
            terminalGeneration:liveRuntime.store.generation,expectedGeneration:expected,
            startRSSMiB:firstRSS,peakRSSMiB:max(peak,residentMiB()),finishRSSMiB:residentMiB(),
            scrollDistance:distance,frameIntervals:sampler.intervals
        )
        let image = UIGraphicsImageRenderer(bounds:window.bounds).image { _ in
            window.drawHierarchy(in:window.bounds,afterScreenUpdates:true)
        }
        try image.pngData()?.write(to:directory.appendingPathComponent("transcript.png"))
        window.rootViewController = nil
        model.newChat()
        return result
    }
}
