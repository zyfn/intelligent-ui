import Combine
import Foundation
import IntelligentUICore
import IntelligentUISandbox
import SwiftUI

public struct GalleryActionLogEntry: Identifiable, Sendable, Equatable {
    public let id = UUID()
    public let timestamp: Date
    public let action: ActionEnvelope

    public init(timestamp: Date = Date(), action: ActionEnvelope) {
        self.timestamp = timestamp
        self.action = action
    }
}

/// Shared cross-platform runtime controller powering both the macOS 3-pane workbench and iOS Gallery.
///
/// Orchestrates unified `ProgramSessionController` rendering with true incremental Tree Diff,
/// live `updateHostContext`, in-process `GalleryLiveCompiler` (`⌘↩ 应用源码`), and progressive streaming playback.
@MainActor
public final class GallerySceneEngine: ObservableObject {
    @Published public private(set) var store = VirtualNodeStore()
    @Published public private(set) var fallbackMarkdown = ""
    @Published public private(set) var activePayload: UIProgramPayload?
    @Published public private(set) var actionLog: [GalleryActionLogEntry] = []
    @Published public private(set) var lastActionSummary: String?
    @Published public private(set) var compileError: LiveCompileError?
    @Published public private(set) var lastCompileMs: Double?
    @Published public private(set) var isStreaming = false
    @Published public private(set) var streamingProgress: Double = 1.0

    nonisolated(unsafe) private var controller: ProgramSessionController?
    private var mountedContextKey: String?
    private var mountedComponentResults: [String: ComponentResultEnvelope]?
    private var lastHostContext: HostContext?
    private var activeTask: Task<Void, Never>?
    private var streamingTask: Task<Void, Never>?
    private var generationCounter = 1
    private var lastDrainedControllerActionCount = 0

    public init() {}

    deinit {
        activeTask?.cancel()
        streamingTask?.cancel()
        if let controller {
            Task { await controller.unmount() }
        }
    }

    public func mountPrecompiled(
        payload: UIProgramPayload,
        contextKey: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        preserveOnSameKey: Bool = true
    ) {
        stopStreaming()
        compileError = nil
        lastCompileMs = nil

        if preserveOnSameKey && contextKey == mountedContextKey {
            updateHostContextIfNeeded(hostContext)
            return
        }

        generationCounter = max(generationCounter + 1, payload.generation + 1)
        mountedComponentResults = payload.componentResults
        applyPayload(
            payload,
            contextKey: contextKey,
            enabledExtended: enabledExtended,
            hostContext: hostContext,
            reuseController: false
        )
    }

    public func updateHostContextIfNeeded(_ hostContext: HostContext) {
        guard let controller, lastHostContext != hostContext else { return }
        lastHostContext = hostContext
        Task { @MainActor [weak self] in
            guard let self else { return }
            let updated = await controller.updateHostContext(hostContext)
            guard self.controller === controller else { return }
            self.store = updated
            await self.drainActions(from: controller)
        }
    }

    public func compileAndApply(
        mdx: String,
        contextKey: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext
    ) {
        stopStreaming()
        generationCounter += 1
        let gen = generationCounter
        let componentResults = mountedComponentResults
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let result = await GalleryLiveCompiler.shared.compile(
                mdx: mdx,
                programId: contextKey,
                generation: gen,
                streaming: false,
                componentResults: componentResults
            )
            guard !Task.isCancelled else { return }
            switch result {
            case let .success(compiled):
                self.compileError = nil
                self.lastCompileMs = compiled.elapsedMs
                self.applyPayload(
                    compiled.payload,
                    contextKey: "\(contextKey)::live-\(gen)",
                    enabledExtended: enabledExtended,
                    hostContext: hostContext,
                    reuseController: false
                )
            case let .failure(err):
                self.compileError = err
            }
        }
    }

    public func startStreamingPlayback(
        mdx: String,
        contextKey: String,
        speed: GalleryPlaybackSpeed,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext
    ) {
        stopStreaming()
        compileError = nil
        isStreaming = true
        streamingProgress = 0

        let characters = Array(mdx)
        guard !characters.isEmpty else {
            isStreaming = false
            streamingProgress = 1.0
            return
        }

        let chunkSize = max(14, min(24, characters.count / 28))
        let streamContext = "\(contextKey)::stream-\(UUID().uuidString.prefix(6))"
        teardownController()
        store = VirtualNodeStore()

        let componentResults = mountedComponentResults
        streamingTask = Task { @MainActor [weak self] in
            guard let self else { return }
            var cursor = chunkSize
            var streamGen = 1
            var hasSentData = false

            while !Task.isCancelled {
                let end = min(cursor, characters.count)
                let isFinal = end >= characters.count
                let partial = String(characters[0..<end])
                let result = await GalleryLiveCompiler.shared.compile(
                    mdx: partial,
                    programId: streamContext,
                    generation: streamGen,
                    streaming: !isFinal,
                    componentResults: (!hasSentData || isFinal) ? componentResults : nil
                )
                guard !Task.isCancelled else { return }

                if case let .success(compiled) = result {
                    hasSentData = true
                    self.lastCompileMs = compiled.elapsedMs
                    self.activePayload = compiled.payload
                    self.fallbackMarkdown = compiled.payload.fallbackMarkdown
                    await self.applyStreamingStep(
                        payload: compiled.payload,
                        streamContext: streamContext,
                        enabledExtended: enabledExtended,
                        hostContext: hostContext
                    )
                    self.compileError = nil
                } else if isFinal, case let .failure(err) = result {
                    self.compileError = err
                }

                self.streamingProgress = Double(end) / Double(characters.count)
                if isFinal { break }
                cursor += chunkSize
                streamGen += 1
                try? await Task.sleep(nanoseconds: speed.chunkDelayNanoseconds)
            }

            self.isStreaming = false
            self.streamingProgress = 1.0
        }
    }

    public func stopStreaming() {
        streamingTask?.cancel()
        streamingTask = nil
        isStreaming = false
        streamingProgress = 1.0
    }

    public func dispatchCallback(callbackId: Int, args: [PropValue]) {
        guard let controller else { return }
        Task { @MainActor [weak self] in
            guard let self else { return }
            let updated = await controller.dispatchCallback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: true
            )
            guard self.controller === controller else { return }
            self.store = updated
            await self.drainActions(from: controller)
        }
    }

    public func recordAction(_ action: ActionEnvelope) {
        actionLog.insert(GalleryActionLogEntry(action: action), at: 0)
        if actionLog.count > 50 {
            actionLog.removeLast(actionLog.count - 50)
        }
        let detail = action.payload?
            .sorted(by: { $0.key < $1.key })
            .map { "\($0.key)=\(Self.briefValue($0.value))" }
            .joined(separator: ", ") ?? ""
        lastActionSummary = detail.isEmpty ? action.type : "\(action.type) (\(detail))"
    }

    public func clearActions() {
        actionLog.removeAll()
        lastActionSummary = nil
    }

    public func teardown() {
        stopStreaming()
        activeTask?.cancel()
        activeTask = nil
        teardownController()
    }

    private func teardownController() {
        lastDrainedControllerActionCount = 0
        let old = controller
        controller = nil
        if let old {
            Task { await old.unmount() }
        }
    }

    private func applyPayload(
        _ payload: UIProgramPayload,
        contextKey: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        reuseController: Bool
    ) {
        mountedContextKey = contextKey
        lastHostContext = hostContext
        activePayload = payload
        fallbackMarkdown = payload.fallbackMarkdown

        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: payload.requiredPrimitives,
            enabledExtended: enabledExtended
        )
        if !missing.isEmpty {
            teardownController()
            var failed = VirtualNodeStore()
            failed.recordError(
                SandboxError(
                    code: "MISSING_CAPABILITY",
                    message: "Missing required primitives: \(missing.joined(separator: ", "))"
                ),
                fatal: true
            )
            store = failed
            return
        }

        if !reuseController {
            teardownController()
        }
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let created = ProgramSessionController(
                contextId: "gallery::\(contextKey)",
                sandbox: .shared,
                enabledExtended: enabledExtended
            )
            self.controller = created
            let updated = await created.load(payload: payload, hostContext: hostContext)
            guard !Task.isCancelled, self.controller === created else { return }
            self.store = updated
            self.fallbackMarkdown = await created.fallbackMarkdown
            guard !Task.isCancelled, self.controller === created else { return }
            await self.drainActions(from: created)
        }
    }

    private func applyStreamingStep(
        payload: UIProgramPayload,
        streamContext: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext
    ) async {
        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: payload.requiredPrimitives,
            enabledExtended: enabledExtended
        )
        if !missing.isEmpty {
            var failed = VirtualNodeStore()
            failed.recordError(
                SandboxError(code: "MISSING_CAPABILITY", message: missing.joined(separator: ", ")),
                fatal: true
            )
            store = failed
            return
        }

        let activeController: ProgramSessionController
        if let existing = controller {
            activeController = existing
        } else {
            let created = ProgramSessionController(
                contextId: streamContext,
                sandbox: .shared,
                enabledExtended: enabledExtended
            )
            controller = created
            activeController = created
        }
        let updated = await activeController.load(payload: payload, hostContext: hostContext)
        guard !Task.isCancelled, self.controller === activeController else { return }
        withAnimation(.easeOut(duration: 0.14)) {
            store = updated
        }
        fallbackMarkdown = await activeController.fallbackMarkdown
        guard !Task.isCancelled, self.controller === activeController else { return }
        await drainActions(from: activeController)
    }

    private func drainActions(from controller: ProgramSessionController) async {
        let emitted = await controller.emittedActions
        guard self.controller === controller else { return }
        guard emitted.count > lastDrainedControllerActionCount else { return }
        let fresh = emitted.dropFirst(lastDrainedControllerActionCount)
        lastDrainedControllerActionCount = emitted.count
        for action in fresh {
            recordAction(action)
        }
    }

    public var payloadModeSummary: String {
        guard let payload = activePayload else { return "idle" }
        if store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) {
            return "fallback · markdown"
        }
        return "JSC · gen \(payload.generation)"
    }

    private static func briefValue(_ value: PropValue) -> String {
        switch value {
        case let .string(s): return s
        case let .number(n): return String(format: "%g", n)
        case let .bool(b): return b ? "true" : "false"
        case .null: return "null"
        case .array: return "[...]"
        case .object: return "{...}"
        case let .callback(id): return "cb#\(id)"
        }
    }
}
