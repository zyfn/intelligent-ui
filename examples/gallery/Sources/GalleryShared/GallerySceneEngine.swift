import Combine
import Foundation
import IntelligentUICore
import IntelligentUISandbox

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
/// Orchestrates zero-flicker static rendering, interactive `ProgramSessionController` + `ClientMacroStore`,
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

    private var controller: ProgramSessionController?
    private var mountedContextKey: String?
    private var isStaticPayload = false
    private var lastHostContext: HostContext?
    private var activeTask: Task<Void, Never>?
    private var streamingTask: Task<Void, Never>?
    private var generationCounter = 1
    private var lastDrainedControllerActionCount = 0

    public init() {}

    deinit {
        activeTask?.cancel()
        streamingTask?.cancel()
    }

    public func mountPrecompiled(
        payload: UIProgramPayload,
        contextKey: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        catalog: GalleryCatalog,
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
        applyPayload(
            payload,
            contextKey: contextKey,
            enabledExtended: enabledExtended,
            hostContext: hostContext,
            catalog: catalog,
            reuseController: false
        )
    }

    public func updateHostContextIfNeeded(_ hostContext: HostContext) {
        guard !isStaticPayload, let controller, lastHostContext != hostContext else { return }
        lastHostContext = hostContext
        Task { @MainActor [weak self] in
            guard let self else { return }
            let updated = await controller.updateHostContext(hostContext)
            self.store = updated
            await self.drainActions(from: controller)
        }
    }

    public func compileAndApply(
        mdx: String,
        contextKey: String,
        allowHtmlView: Bool,
        useEvolvedMacro: Bool,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        catalog: GalleryCatalog
    ) {
        stopStreaming()
        generationCounter += 1
        let gen = generationCounter
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let result = await GalleryLiveCompiler.shared.compile(
                mdx: mdx,
                programId: contextKey,
                generation: gen,
                streaming: false,
                allowHtmlView: allowHtmlView,
                useEvolvedMacro: useEvolvedMacro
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
                    catalog: catalog,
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
        allowHtmlView: Bool,
        useEvolvedMacro: Bool,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        catalog: GalleryCatalog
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

        let chunkSize = max(14, min(32, characters.count / 18))
        let streamContext = "\(contextKey)::stream-\(UUID().uuidString.prefix(6))"
        teardownController()
        store = VirtualNodeStore()

        streamingTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let macroStore = await GalleryMacroStoreFactory.makeStore(for: catalog)
            var cursor = chunkSize
            var streamGen = 1

            while !Task.isCancelled {
                let end = min(cursor, characters.count)
                let isFinal = end >= characters.count
                let partial = String(characters[0..<end])
                let result = await GalleryLiveCompiler.shared.compile(
                    mdx: partial,
                    programId: streamContext,
                    generation: streamGen,
                    streaming: !isFinal,
                    allowHtmlView: allowHtmlView,
                    useEvolvedMacro: useEvolvedMacro
                )
                guard !Task.isCancelled else { return }

                if case let .success(compiled) = result {
                    self.lastCompileMs = compiled.elapsedMs
                    self.activePayload = compiled.payload
                    self.fallbackMarkdown = compiled.payload.fallbackMarkdown
                    await self.applyStreamingStep(
                        payload: compiled.payload,
                        streamContext: streamContext,
                        enabledExtended: enabledExtended,
                        hostContext: hostContext,
                        macroStore: macroStore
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
        catalog: GalleryCatalog,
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
            isStaticPayload = true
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

        if case let .staticOps(ops) = payload.body {
            teardownController()
            isStaticPayload = true
            var next = VirtualNodeStore()
            next.apply(ops, generation: payload.generation)
            store = next
            return
        }

        isStaticPayload = false
        if !reuseController {
            teardownController()
        }
        activeTask?.cancel()
        activeTask = Task { @MainActor [weak self] in
            guard let self else { return }
            let macroStore = await GalleryMacroStoreFactory.makeStore(for: catalog)
            let created = ProgramSessionController(
                contextId: "gallery::\(contextKey)",
                sandbox: .shared,
                enabledExtended: enabledExtended,
                macroStore: macroStore
            )
            self.controller = created
            let updated = await created.load(payload: payload, hostContext: hostContext)
            guard !Task.isCancelled else { return }
            self.store = updated
            self.fallbackMarkdown = await created.fallbackMarkdown
            await self.drainActions(from: created)
        }
    }

    private func applyStreamingStep(
        payload: UIProgramPayload,
        streamContext: String,
        enabledExtended: Set<PrimitiveTag>,
        hostContext: HostContext,
        macroStore: ClientMacroStore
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

        if case let .staticOps(ops) = payload.body {
            isStaticPayload = true
            var next = VirtualNodeStore()
            next.apply(ops, generation: payload.generation)
            store = next
            return
        }

        isStaticPayload = false
        let activeController: ProgramSessionController
        if let existing = controller {
            activeController = existing
        } else {
            let created = ProgramSessionController(
                contextId: streamContext,
                sandbox: .shared,
                enabledExtended: enabledExtended,
                macroStore: macroStore
            )
            controller = created
            activeController = created
        }
        let updated = await activeController.load(payload: payload, hostContext: hostContext)
        store = updated
        fallbackMarkdown = await activeController.fallbackMarkdown
        await drainActions(from: activeController)
    }

    private func drainActions(from controller: ProgramSessionController) async {
        let emitted = await controller.emittedActions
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
        switch payload.body {
        case let .staticOps(ops):
            return "static · \(ops.count) ops"
        case let .interactive(_, _, refs):
            if let refs, !refs.isEmpty {
                return "hybrid · \(refs.count) ref"
            }
            return "interactive · JSC"
        }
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
