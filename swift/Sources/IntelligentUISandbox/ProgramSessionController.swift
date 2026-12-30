import Foundation
import IntelligentUICore

/// UI-framework-free controller orchestrating `UIProgramPayload`, `JavaScriptCoreSandbox`,
/// `VirtualNodeStore`, Stale-While-Error fallback, live `HostContext` updates, persisted `programState`,
/// FIFO non-reentrant mutation serialization, and transparent auto-remount on LRU eviction or VM recycle.
public actor ProgramSessionController {
    public let contextId: String
    private let sandbox: JavaScriptCoreSandbox
    private let enabledExtended: Set<PrimitiveTag>

    public private(set) var store = VirtualNodeStore()
    public private(set) var fallbackMarkdown: String = ""
    public private(set) var programState: [String: PropValue]?
    public private(set) var emittedActions: [ActionEnvelope] = []
    public private(set) var lastAnomalies: [RenderAnomaly] = []
    private var isMounted = false
    private var callbacks = CallbackHandles()
    private var refreshNonce: UInt64 = 0
    private var lastPayload: UIProgramPayload?
    private var lastHostContext = HostContext()
    private var lastDefinitions: [String: String] = [:]
    private var lastComponentResults: [String: ComponentResultEnvelope] = [:]

    // Non-reentrant FIFO mutex preventing actor interleaving across `await sandbox.*` suspensions.
    private var isBusy = false
    private var waiters: [CheckedContinuation<Void, Never>] = []

    public init(
        contextId: String,
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialProgramState: [String: PropValue]? = nil
    ) {
        self.contextId = contextId
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.programState = initialProgramState
    }

    public var shouldRenderFallbackMarkdown: Bool {
        store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree)
    }

    private func acquireLock() async {
        if !isBusy {
            isBusy = true
            return
        }
        await withCheckedContinuation { cont in
            waiters.append(cont)
        }
    }

    private func releaseLock() {
        if !waiters.isEmpty {
            let next = waiters.removeFirst()
            next.resume()
        } else {
            isBusy = false
        }
    }

    /// Re-mounts the last known payload onto a fresh `VirtualNodeStore` using `programState`
    /// after an LRU context eviction or watchdog VM recycle (`CONTEXT_NOT_FOUND`).
    private func remountFromCachedPayload() async -> Bool {
        guard let cached = lastPayload else { return false }
        let mergedDefs: [String: String]? = lastDefinitions.isEmpty ? cached.definitions : lastDefinitions
        let mergedAsync = lastComponentResults.isEmpty ? cached.componentResults : lastComponentResults
        let remounted = await sandbox.mount(
            contextId: contextId,
            code: cached.code,
            definitions: mergedDefs,
            componentResults: mergedAsync,
            programState: programState,
            hostContext: lastHostContext
        )
        guard remounted.error == nil else {
            isMounted = false
            return false
        }
        isMounted = true
        store = VirtualNodeStore()
        callbacks = CallbackHandles()
        applySandboxResult(remounted, generation: cached.generation, allowActions: false)
        return true
    }

    @discardableResult
    public func load(payload: UIProgramPayload, hostContext: HostContext = HostContext()) async -> VirtualNodeStore {
        await acquireLock()
        defer { releaseLock() }

        if let previous = lastPayload, previous.programId != payload.programId {
            if isMounted { await sandbox.unmount(contextId: contextId) }
            isMounted = false
            callbacks = CallbackHandles()
            store = VirtualNodeStore()
            programState = nil
            lastDefinitions.removeAll()
            lastComponentResults.removeAll()
            emittedActions.removeAll()
            lastAnomalies.removeAll()
            lastPayload = nil
        }
        if payload.generation < store.generation {
            return store
        }
        self.fallbackMarkdown = payload.fallbackMarkdown
        self.lastHostContext = hostContext

        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: payload.requiredPrimitives,
            enabledExtended: enabledExtended
        )
        if !missing.isEmpty {
            store.recordError(
                SandboxError(
                    code: "MISSING_CAPABILITY",
                    message: "Missing required primitives: \(missing.joined(separator: ", "))"
                ),
                fatal: true
            )
            return store
        }

        self.lastPayload = payload
        if let incomingDefs = payload.definitions {
            for (k, v) in incomingDefs {
                lastDefinitions[k] = v
            }
        }
        let mergedDefs: [String: String]? = lastDefinitions.isEmpty ? payload.definitions : lastDefinitions
        if let incomingAsync = payload.componentResults {
            for (k, v) in incomingAsync {
                if case .pending = v, let existing = lastComponentResults[k], existing != .pending {
                    continue
                }
                lastComponentResults[k] = v
            }
        }
        let mergedAsync: [String: ComponentResultEnvelope]? = lastComponentResults.isEmpty ? payload.componentResults : lastComponentResults

        if isMounted {
            let result = await sandbox.updateGeneration(
                contextId: contextId, generation: payload.generation, code: payload.code,
                definitions: payload.definitions, hostContext: hostContext, componentResults: payload.componentResults
            )
            if result.error?.code != "CONTEXT_NOT_FOUND" {
                applySandboxResult(result, generation: payload.generation)
                return store
            }
            isMounted = false
        }
        // The retained snapshot is still useful after eviction. Its old
        // handles are inert until a complete replacement is ready.
        let recovering = store.hasValidTree
        let result = await sandbox.mount(
            contextId: contextId, code: payload.code, definitions: mergedDefs,
            componentResults: mergedAsync, programState: programState, hostContext: hostContext
        )
        if result.error == nil {
            callbacks = CallbackHandles()
            store = VirtualNodeStore()
            isMounted = true
        }
        applySandboxResult(result, generation: payload.generation, allowActions: !recovering)
        return store
    }

    @discardableResult
    public func updateComponentResults(_ componentResults: [String: ComponentResultEnvelope]) async -> VirtualNodeStore {
        await acquireLock()
        defer { releaseLock() }

        for (k, v) in componentResults {
            lastComponentResults[k] = v
        }
        guard isMounted else { return store }
        let result = await sandbox.updateComponentResults(contextId: contextId, componentResults: componentResults)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() { return store }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func updateHostContext(_ hostContext: HostContext) async -> VirtualNodeStore {
        await acquireLock()
        defer { releaseLock() }

        self.lastHostContext = hostContext
        guard isMounted else { return store }
        let result = await sandbox.updateHostContext(contextId: contextId, hostContext: hostContext)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() {
                return store
            }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func dispatchCallback(
        callbackId: Int,
        args: [PropValue] = [],
        isUserInteraction: Bool = true
    ) async -> VirtualNodeStore {
        await acquireLock()
        defer { releaseLock() }

        guard isMounted else { return store }
        guard let target = callbacks.active[callbackId] else {
            // A second gesture can still reference the pre-recovery handle.
            // Retrigger only that notice without replacing other failures.
            if isUserInteraction, store.surfaceState.lastError?.code == "CONTROL_REFRESHED" {
                showControlRefresh()
            }
            return store
        }
        var result = await sandbox.dispatchCallback(
            contextId: contextId, callbackId: target.wire, args: args, isUserInteraction: isUserInteraction
        )
        var receiptHandle = callbackId
        var allowActions = true
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            let previous = store
            let saved = programState
            let single = callbacks.active.count == 1
            if await remountFromCachedPayload() {
                // Old queued gestures no longer resolve, even if the new wire
                // callback has the same ID. Never replay a host action.
                guard single, let saved, !saved.isEmpty, saved == programState,
                      let restored = callbacks.restoredLocalTarget(target, handle: callbackId,
                                                                  previous: previous, restored: store) else {
                    showControlRefresh()
                    return store
                }
                guard let fresh = callbacks.active.keys.first else { return store }
                receiptHandle = fresh
                allowActions = false
                result = await sandbox.dispatchCallback(contextId: contextId, callbackId: restored.wire,
                                                       args: args, isUserInteraction: false)
            }
        }
        applySandboxResult(result, generation: max(0, store.generation), allowActions: allowActions)
        if !allowActions && (result.error?.code == "ACTION_GESTURE_REQUIRED" || !(result.emittedActions ?? []).isEmpty) {
            showControlRefresh()
        }
        ControlReceipt.current?.stage(callback: callbackId, resolved: receiptHandle, from: store)
        return store
    }

    private func showControlRefresh() {
        refreshNonce &+= 1
        store.refreshNonce = refreshNonce
        store.recordError(SandboxError(code: "CONTROL_REFRESHED", message: "A fresh interaction is required after recovery"))
    }

    /// Returns a clean, bounded copy of persisted `mdx-signals` program state for host persistence.
    public func exportProgramState() async -> [String: PropValue] {
        await acquireLock()
        defer { releaseLock() }

        if isMounted,
           let liveState = await sandbox.exportProgramState(contextId: contextId),
           !liveState.isEmpty {
            self.programState = liveState
            return liveState
        }
        return programState ?? [:]
    }

    public func unmount() async {
        await acquireLock()
        defer { releaseLock() }

        if isMounted {
            await sandbox.unmount(contextId: contextId)
            callbacks = CallbackHandles()
            isMounted = false
        }
    }

    private func applySandboxResult(_ result: SandboxStepResult, generation: Int, allowActions: Bool = true) {
        if let err = result.error {
            let fatal = err.code == ProgramStateLimits.stepLimitErrorCode
                || err.code == "SANDBOX_TIMEOUT"
                || err.code == "SANDBOX_CIRCUIT_OPEN"
                || err.code == "RUNTIME_BUNDLE_MISSING"
            store.recordError(err, fatal: fatal)
            return
        }
        store.recordNodeErrors(result.nodeErrors ?? [])
        let anomalies = result.anomalies ?? []
        self.lastAnomalies = anomalies
        store.recordAnomalies(anomalies)
        if let state = result.programState {
            self.programState = state
        }
        if allowActions, let actions = result.emittedActions {
            self.emittedActions.append(contentsOf: actions)
        }
        callbacks.apply(result.ops, to: &store, generation: generation)
    }
}
