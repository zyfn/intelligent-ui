import Foundation
import IntelligentUICore
import IntelligentUIComponents
import IntelligentUISandbox
import SwiftUI
import UIKit
import XCTest
@testable import IUIGalleryiOS

struct CraftInput: Decodable {
    struct Interaction: Decodable {
        let tag: String
        let event: String
        let args: [PropValue]
        let expected: String
    }
    struct Sample: Decodable {
        let id: String
        let payload: UIProgramPayload
        let steps: [Interaction]?
    }
    struct Step: Decodable {
        let read: Int
        let final: Bool
        let payload: UIProgramPayload
    }
    struct Sequence: Decodable {
        let id: String
        let characters: Int
        let frames: [Step]
    }
    let cases: [Sample]
    let pinnedCases: [Sample]?
    let focus: [String]?

    func benchmarkPayload(_ id: String) throws -> UIProgramPayload {
        try XCTUnwrap((pinnedCases ?? cases).first { $0.id == id }?.payload, "Missing benchmark \(id)")
    }
    let film: [Sequence]
    let feed: [Step]
    let media: [String: Data]
    let perfOnly: Bool

    func payload(_ id: String) throws -> UIProgramPayload {
        try XCTUnwrap(cases.first { $0.id == id }?.payload, "Missing \(id)")
    }
}

struct CraftCapture: Encodable {
    let key: String
    let width: Int
    let height: Int?
    let file: String?
    let generation: Int
    let segments: Int
    let nodes: Int
    let error: String?
    let fallback: Bool
}

private struct CraftRun: Encodable {
    let captures: [CraftCapture]
    let benchmark: CraftBenchmark
    let system: String
    let scale: Int
}

extension IUIGallerySnapshotTests {
    func testCraftLab() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let dir = env["IUI_CRAFT_DIR"] ?? env["TEST_RUNNER_IUI_CRAFT_DIR"] else {
            throw XCTSkip("Run via tools/lab/run.mjs")
        }
        let root = URL(fileURLWithPath: dir, isDirectory: true)
        let input = try JSONDecoder().decode(CraftInput.self, from: Data(contentsOf: root.appendingPathComponent("input.json")))
        let scene = try XCTUnwrap(UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first)
        let window = UIWindow(windowScene: scene)
        window.windowLevel = .normal + 1
        window.frame = CGRect(x: 0, y: 0, width: 393, height: 852)
        window.makeKeyAndVisible()
        defer { window.rootViewController = nil; window.isHidden = true }
        let destination = root.appendingPathComponent("screenshots", isDirectory: true)
        try FileManager.default.createDirectory(at: destination, withIntermediateDirectories: true)
        let benchmark = try await measureCraft(input, window: window, directory: destination)
        let captures = input.perfOnly ? [] : try await recordCraft(input, window: window, directory: destination)
        let report = CraftRun(captures: captures, benchmark: benchmark, system: UIDevice.current.systemVersion, scale: 2)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys]
        try encoder.encode(report).write(to: root.appendingPathComponent("native.json"), options: .atomic)
    }

    private func recordCraft(_ input: CraftInput, window: UIWindow, directory: URL) async throws -> [CraftCapture] {
        var results: [CraftCapture] = []
        let loader = EvaluationImageLoader(media: input.media)
        func selected(_ id: String) -> Bool { input.focus?.contains(id) ?? true }

        func scrollToTrailingEdge(_ root: UIView) throws {
            func firstOverflow(_ view: UIView) -> UIScrollView? {
                if let scroll = view as? UIScrollView, scroll.contentSize.width > scroll.bounds.width + 12 { return scroll }
                for child in view.subviews {
                    if let scroll = firstOverflow(child) { return scroll }
                }
                return nil
            }
            let target = try XCTUnwrap(firstOverflow(root))
            let x = target.contentSize.width - target.bounds.width
            target.setContentOffset(CGPoint(x: x, y: target.contentOffset.y), animated: false)
            XCTAssertEqual(target.contentOffset.x, x, accuracy: 1)
        }
        func save(_ key: String, store: VirtualNodeStore, fallback: String, width: Int = 320, dark: Bool = false, end: Bool = false,
                  type: DynamicTypeSize? = nil, requireFit: Bool = false) async throws {
            let fileName = key + ".png"
            let showFallback = store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree)
            var height: CGFloat?
            let error = store.surfaceState.lastError
            if (store.hasValidTree && !store.messageSegments.isEmpty) || (showFallback && !fallback.isEmpty) {
                do {
                    let prepare: (@MainActor (UIView) throws -> Void)?
                    if end {
                        prepare = { root in try scrollToTrailingEdge(root) }
                    } else if requireFit {
                        prepare = { root in
                            @MainActor func verify(_ view: UIView) {
                                if let scroll = view as? UIScrollView {
                                    XCTAssertLessThanOrEqual(scroll.contentSize.width, scroll.bounds.width + 1,
                                        "All seven compact readings must fit without horizontal scrolling")
                                }
                                for child in view.subviews { verify(child) }
                            }
                            verify(root)
                        }
                    } else { prepare = nil }
                    height = try await captureCapabilityScene(store: store, fallback: fallback, dark: dark,
                        window: window, loader: loader, outputURL: directory.appendingPathComponent(fileName),
                        width: CGFloat(width + 32), scale: type, prepare: prepare)
                } catch let e as NSError where e.domain == "CapabilityCapture" && e.code == 3 && key.hasPrefix("stream-") {
                    // Keep empty samples in the timeline. Never fabricate an intermediate frame.
                    print("Unmeasurable frame \(key) \(e.localizedDescription)")
                }
            }
            if key.hasPrefix("portrait-limit-") {
                let measured = try XCTUnwrap(height)
                XCTAssertLessThanOrEqual(measured, 360 + 32, "Image and Gallery insets")
                XCTAssertGreaterThan(measured, 32, "The media must remain present")
            }
            results.append(CraftCapture(
                key: key, width: width, height: height.map { Int($0) }, file: height != nil ? fileName : nil,
                generation: store.generation, segments: store.messageSegments.count, nodes: store.nodeCount,
                error: error.map { "\($0.code) \($0.message)" }, fallback: showFallback
            ))
        }
        func makeSession(_ id: String) -> ProgramSessionController {
            ProgramSessionController(contextId: "craft-" + id, sandbox: .shared, enabledExtended: PrimitiveRegistry.extendedTags)
        }
        let light = HostContext(theme: .light, breakpoint: .compact, locale: "zh-CN")
        for sample in input.cases where selected(sample.id) {
            let id = sample.id
            let session = makeSession(id)
            var store = await session.load(payload: sample.payload, hostContext: light)
            let widths = ["portrait-limit","action-equivalence","stay","product","train","ledger","chart","math","tool","reader","itinerary","lake","garden","lamp","red-eye","columns","weather","week","loss","notations","rooms","packing","agenda","study","flows","supper"].contains(id)
                ? [280,320,350] : [320]
            for width in widths {
                try await save("\(id)-\(width)-light", store: store, fallback: sample.payload.fallbackMarkdown, width: width, requireFit: id == "week")
            }
            if ["ledger","columns","week"].contains(id) {
                // At standard size the entire week must fit. Use larger text
                // to exercise its overflow and the same trailing-edge assertion.
                let enlarged: DynamicTypeSize? = id == "week" ? .accessibility2 : nil
                if id == "week" {
                    try await save("week-enlarged", store: store, fallback: sample.payload.fallbackMarkdown,
                                   width: 280, type: enlarged)
                }
                try await save("\(id)-end", store: store, fallback: sample.payload.fallbackMarkdown,
                               width: 280, end: true, type: enlarged)
            }
            if ["math","reader","tool","garden","red-eye","ledger","product","weather"].contains(id) {
                try await save("\(id)-large", store: store, fallback: sample.payload.fallbackMarkdown, type: .xxxLarge)
            }
            if ["train", "red-eye", "garden", "product", "lake"].contains(id) {
                try await save("\(id)-ax", store: store, fallback: sample.payload.fallbackMarkdown, type: .accessibility2)
            }
            store = await session.updateHostContext(HostContext(theme: .dark, breakpoint: .compact, locale: "zh-CN"))
            try await save("\(id)-320-dark", store: store, fallback: sample.payload.fallbackMarkdown, dark: true)
            if let steps = sample.steps {
                store = await session.updateHostContext(light)
                for (index, step) in steps.enumerated() {
                    let control = try XCTUnwrap(store.findElements(ofType: step.tag).first)
                    let callback = try XCTUnwrap(control.props[step.event]?.callbackId)
                    store = await session.dispatchCallback(callbackId: callback, args: step.args)
                    XCTAssertNil(store.surfaceState.lastError)
                    XCTAssertTrue(store.exportMarkdown().contains(step.expected),
                                  "Unexpected \(id) state at \(index): \(store.exportMarkdown())")
                    try await save("\(id)-step-\(index+1)", store: store, fallback: sample.payload.fallbackMarkdown)
                }
                let saved = await session.exportWidgetState()
                let restored = ProgramSessionController(
                    contextId: "restore-" + id, sandbox: .shared,
                    enabledExtended: PrimitiveRegistry.extendedTags, initialWidgetState: saved
                )
                let cold = await restored.load(payload: sample.payload, hostContext: light)
                XCTAssertNil(cold.surfaceState.lastError)
                XCTAssertEqual(cold.exportMarkdown(), store.exportMarkdown(), "Cold state mismatch for \(id)")
                await restored.unmount()
            }
            await session.unmount()
        }

        for sequence in input.film where selected(sequence.id) {
            let session = makeSession("stream-" + sequence.id)
            var store = VirtualNodeStore()
            var fallback = ""
            var cursor = 0
            for percent in [15,40,70,100] {
                let limit = (sequence.characters * percent + 99) / 100
                while cursor < sequence.frames.count && sequence.frames[cursor].read <= limit {
                    let payload = sequence.frames[cursor].payload
                    store = await session.load(payload: payload, hostContext: light)
                    fallback = payload.fallbackMarkdown
                    cursor += 1
                }
                try await save("stream-\(sequence.id)-\(percent)", store: store, fallback: fallback)
            }
            await session.unmount()
        }

        for id in ["stay","train","weather"] where selected(id) {
            let full = try input.payload(id)
            let data = try XCTUnwrap(full.componentResults)
            let pending = UIProgramPayload(
                programId: full.programId, generation: full.generation,
                code: full.code, definitions: full.definitions, componentResults: data.mapValues { _ in .pending },
                requiredPrimitives: full.requiredPrimitives, fallbackMarkdown: full.fallbackMarkdown
            )
            let session = makeSession("pending-" + id)
            let before = await session.load(payload: pending, hostContext: light)
            try await save("pending-" + id, store: before, fallback: full.fallbackMarkdown)
            let after = await session.updateComponentResults(data)
            try await save("resolved-" + id, store: after, fallback: full.fallbackMarkdown)
            await session.unmount()
        }
        return results
    }
}
