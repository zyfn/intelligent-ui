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
    public private(set) var isPermanentlyFailed = false
    private var failedProgramId: String?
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

    // Tail-coalescing buffers for queued streaming/context updates arriving while the actor is busy.
    private struct QueuedLoad {
        var payload: UIProgramPayload
        var hostContext: HostContext
        var ticket: UInt64
    }
    private var queuedLoad: QueuedLoad?
    private var loadTicketSeq: UInt64 = 0
    private var queuedHostContext: (context: HostContext, ticket: UInt64)?
    private var hostContextTicketSeq: UInt64 = 0
    private var queuedComponentResults: (results: [String: ComponentResultEnvelope], ticket: UInt64)?
    private var componentResultsTicketSeq: UInt64 = 0
    private var queuedProgramState: (state: [String: PropValue], ticket: UInt64)?
    private var programStateTicketSeq: UInt64 = 0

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
        guard !isPermanentlyFailed, let cached = lastPayload else { return false }
        let mergedDefs: [String: String]? = lastDefinitions.isEmpty ? cached.definitions : lastDefinitions
        let mergedComponentResults = lastComponentResults.isEmpty ? cached.componentResults : lastComponentResults
        let remounted = await sandbox.mount(
            contextId: contextId,
            code: cached.code,
            definitions: mergedDefs,
            componentResults: mergedComponentResults,
            programState: programState,
            hostContext: lastHostContext
        )
        guard remounted.error == nil else {
            isMounted = false
            if remounted.error?.code == "SANDBOX_TIMEOUT" {
                isPermanentlyFailed = true
                failedProgramId = cached.programId
            }
            return false
        }
        isMounted = true
        store = VirtualNodeStore()
        callbacks = CallbackHandles()
        applySandboxResult(remounted, generation: cached.generation, allowActions: false)
        return true
    }

    private static func mergedComponentResultsDict(
        _ base: [String: ComponentResultEnvelope]?,
        with incoming: [String: ComponentResultEnvelope]?
    ) -> [String: ComponentResultEnvelope]? {
        guard let incoming else { return base }
        var out = base ?? [:]
        for (k, v) in incoming {
            if case .pending = v, let existing = out[k], existing != .pending {
                continue
            }
            out[k] = v
        }
        return out
    }

    private static func mergedDefinitionsDict(
        _ base: [String: String]?,
        with incoming: [String: String]?
    ) -> [String: String]? {
        guard let incoming else { return base }
        var out = base ?? [:]
        for (k, v) in incoming {
            out[k] = v
        }
        return out
    }

    private func mergeComponentResults(_ incoming: [String: ComponentResultEnvelope]) {
        for (k, v) in incoming {
            if case .pending = v, let existing = lastComponentResults[k], existing != .pending {
                continue
            }
            lastComponentResults[k] = v
        }
    }

    @discardableResult
    public func load(payload: UIProgramPayload, hostContext: HostContext = HostContext()) async -> VirtualNodeStore {
        loadTicketSeq &+= 1
        let myTicket = loadTicketSeq
        if var existing = queuedLoad, existing.payload.programId == payload.programId {
            // Coalesce queued streaming frames while preserving deduplicated definitions & componentResults.
            let mergedDefs = Self.mergedDefinitionsDict(existing.payload.definitions, with: payload.definitions)
            let mergedResults = Self.mergedComponentResultsDict(existing.payload.componentResults, with: payload.componentResults)
            let winner = payload.generation >= existing.payload.generation ? payload : existing.payload
            existing.payload = UIProgramPayload(
                version: winner.version,
                programId: winner.programId,
                generation: winner.generation,
                code: winner.code,
                definitions: mergedDefs,
                componentResults: mergedResults,
                requiredPrimitives: winner.requiredPrimitives,
                fallbackMarkdown: winner.fallbackMarkdown
            )
            existing.hostContext = hostContext
            existing.ticket = myTicket
            queuedLoad = existing
        } else {
            queuedLoad = QueuedLoad(payload: payload, hostContext: hostContext, ticket: myTicket)
        }

        await acquireLock()
        defer { releaseLock() }

        guard let activeLoad = queuedLoad, activeLoad.ticket == myTicket else {
            return store
        }
        queuedLoad = nil
        let effectivePayload = activeLoad.payload
        let effectiveHostContext = activeLoad.hostContext

        let switchedProgram = (lastPayload != nil && lastPayload?.programId != effectivePayload.programId)
            || (failedProgramId != nil && failedProgramId != effectivePayload.programId)
        if switchedProgram {
            if isMounted { await sandbox.unmount(contextId: contextId) }
            isMounted = false
            isPermanentlyFailed = false
            failedProgramId = nil
            callbacks = CallbackHandles()
            store = VirtualNodeStore()
            programState = nil
            lastDefinitions.removeAll()
            lastComponentResults.removeAll()
            emittedActions.removeAll()
            lastAnomalies.removeAll()
            lastPayload = nil
        }
        if isPermanentlyFailed {
            return store
        }
        if effectivePayload.generation < store.generation {
            return store
        }
        if !store.hasValidTree {
            self.fallbackMarkdown = effectivePayload.fallbackMarkdown
        }
        self.lastHostContext = effectiveHostContext

        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: effectivePayload.requiredPrimitives,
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

        var candidateDefinitions = lastDefinitions
        if let incomingDefs = effectivePayload.definitions {
            for (k, v) in incomingDefs {
                candidateDefinitions[k] = v
            }
        }
        let mergedDefs: [String: String]? = candidateDefinitions.isEmpty ? effectivePayload.definitions : candidateDefinitions

        var candidateComponentResults = lastComponentResults
        if let incomingComponentResults = effectivePayload.componentResults {
            for (k, v) in incomingComponentResults {
                if case .pending = v, let existing = candidateComponentResults[k], existing != .pending {
                    continue
                }
                candidateComponentResults[k] = v
            }
        }
        let mergedComponentResults: [String: ComponentResultEnvelope]? = candidateComponentResults.isEmpty
            ? effectivePayload.componentResults
            : candidateComponentResults

        let commitRecoveryState = {
            self.lastPayload = effectivePayload
            self.lastDefinitions = candidateDefinitions
            self.lastComponentResults = candidateComponentResults
            self.fallbackMarkdown = effectivePayload.fallbackMarkdown
        }

        if isMounted {
            let result = await sandbox.updateGeneration(
                contextId: contextId, generation: effectivePayload.generation, code: effectivePayload.code,
                definitions: effectivePayload.definitions, hostContext: effectiveHostContext,
                componentResults: effectivePayload.componentResults
            )
            if result.error?.code != "CONTEXT_NOT_FOUND" {
                if result.error == nil {
                    commitRecoveryState()
                }
                applySandboxResult(result, generation: effectivePayload.generation, programId: effectivePayload.programId)
                return store
            }
            isMounted = false
        }
        // The retained snapshot is still useful after eviction. Its old
        // handles are inert until a complete replacement is ready.
        let recovering = store.hasValidTree
        let result = await sandbox.mount(
            contextId: contextId, code: effectivePayload.code, definitions: mergedDefs,
            componentResults: mergedComponentResults, programState: programState, hostContext: effectiveHostContext
        )
        if result.error == nil {
            commitRecoveryState()
            callbacks = CallbackHandles()
            store = VirtualNodeStore()
            isMounted = true
        }
        applySandboxResult(
            result,
            generation: effectivePayload.generation,
            allowActions: !recovering,
            programId: effectivePayload.programId
        )
        return store
    }

    @discardableResult
    public func updateComponentResults(_ componentResults: [String: ComponentResultEnvelope]) async -> VirtualNodeStore {
        componentResultsTicketSeq &+= 1
        let myTicket = componentResultsTicketSeq
        let mergedPending = Self.mergedComponentResultsDict(queuedComponentResults?.results, with: componentResults) ?? componentResults
        queuedComponentResults = (results: mergedPending, ticket: myTicket)

        await acquireLock()
        defer { releaseLock() }

        guard let activeBatch = queuedComponentResults, activeBatch.ticket == myTicket else {
            return store
        }
        queuedComponentResults = nil
        guard !isPermanentlyFailed else { return store }

        mergeComponentResults(activeBatch.results)
        guard isMounted else { return store }
        let result = await sandbox.updateComponentResults(contextId: contextId, componentResults: activeBatch.results)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() { return store }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func updateHostContext(_ hostContext: HostContext) async -> VirtualNodeStore {
        hostContextTicketSeq &+= 1
        let myTicket = hostContextTicketSeq
        queuedHostContext = (context: hostContext, ticket: myTicket)

        await acquireLock()
        defer { releaseLock() }

        guard let active = queuedHostContext, active.ticket == myTicket else {
            return store
        }
        queuedHostContext = nil
        guard !isPermanentlyFailed else { return store }

        self.lastHostContext = active.context
        guard isMounted else { return store }
        let result = await sandbox.updateHostContext(contextId: contextId, hostContext: active.context)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() {
                return store
            }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    /// Pushes an external `programState` snapshot into the live mounted program without remounting
    /// the sandbox. Useful for cross-device sync or host-triggered state resets.
    @discardableResult
    public func updateProgramState(_ state: [String: PropValue]) async -> VirtualNodeStore {
        programStateTicketSeq &+= 1
        let myTicket = programStateTicketSeq
        queuedProgramState = (state: state, ticket: myTicket)

        await acquireLock()
        defer { releaseLock() }

        guard let active = queuedProgramState, active.ticket == myTicket else {
            return store
        }
        queuedProgramState = nil
        guard !isPermanentlyFailed else { return store }

        guard isMounted else {
            self.programState = active.state
            return store
        }
        let result = await sandbox.updateProgramState(contextId: contextId, programState: active.state)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            self.programState = active.state
            if await remountFromCachedPayload() {
                return store
            }
        }
        if result.error == nil, result.programState == nil {
            self.programState = active.state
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

        guard !isPermanentlyFailed, isMounted else { return store }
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
                if result.error?.code == "ACTION_GESTURE_REQUIRED" || !(result.emittedActions ?? []).isEmpty {
                    // Discard any partial mutations from the blocked replay by remounting cleanly.
                    _ = await remountFromCachedPayload()
                    showControlRefresh()
                    ControlReceipt.current?.stage(callback: callbackId, resolved: receiptHandle, from: store)
                    return store
                }
            }
        }
        applySandboxResult(result, generation: max(0, store.generation), allowActions: allowActions)
        ControlReceipt.current?.stage(callback: callbackId, resolved: receiptHandle, from: store)
        return store
    }

    private func showControlRefresh() {
        refreshNonce &+= 1
        store.refreshNonce = refreshNonce
        store.recordError(SandboxError(code: "CONTROL_REFRESHED", message: "A fresh interaction is required after recovery"))
    }

    /// Returns a clean, bounded copy of persisted flat `programState` for host persistence.
    public func exportProgramState() async -> [String: PropValue] {
        await acquireLock()
        defer { releaseLock() }

        if isMounted, let liveState = await sandbox.exportProgramState(contextId: contextId) {
            self.programState = liveState
            return liveState
        }
        return programState ?? [:]
    }

    public func unmount() async {
        queuedLoad = nil
        queuedHostContext = nil
        queuedComponentResults = nil
        queuedProgramState = nil
        await acquireLock()
        defer { releaseLock() }

        if isMounted {
            await sandbox.unmount(contextId: contextId)
            callbacks = CallbackHandles()
            isMounted = false
        }
        isPermanentlyFailed = false
        failedProgramId = nil
    }

    private func applySandboxResult(
        _ result: SandboxStepResult,
        generation: Int,
        allowActions: Bool = true,
        programId: String? = nil
    ) {
        if let err = result.error {
            if err.code == "SANDBOX_TIMEOUT" {
                isPermanentlyFailed = true
                failedProgramId = programId ?? lastPayload?.programId ?? failedProgramId
                isMounted = false
                callbacks = CallbackHandles()
            }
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
