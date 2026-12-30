import Foundation
import IntelligentUICore

/// UI-framework-free controller orchestrating `UIProgramPayload`, `JavaScriptCoreSandbox`,
/// `VirtualNodeStore`, Stale-While-Error fallback, live `HostContext` updates, persisted `programState`,
/// barrier-safe adjacent queue coalescing, and transparent auto-remount on LRU eviction or VM recycle.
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
    private var unsyncedDefinitions: [String: String] = [:]
    private var unsyncedComponentResults: [String: ComponentResultEnvelope] = [:]

    private enum PendingOp {
        case load(payload: UIProgramPayload, hostContext: HostContext, continuations: [CheckedContinuation<VirtualNodeStore, Never>])
        case componentResults(results: [String: ComponentResultEnvelope], continuations: [CheckedContinuation<VirtualNodeStore, Never>])
        case hostContext(context: HostContext, continuations: [CheckedContinuation<VirtualNodeStore, Never>])
        case programState(state: [String: PropValue], continuations: [CheckedContinuation<VirtualNodeStore, Never>])
        case callback(callbackId: Int, args: [PropValue], isUserInteraction: Bool, receipt: ControlReceipt?, continuation: CheckedContinuation<VirtualNodeStore, Never>)
        case exportState(continuation: CheckedContinuation<[String: PropValue], Never>)
        case unmount(continuation: CheckedContinuation<Void, Never>)
    }

    private var queue: [PendingOp] = []
    private var draining = false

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

    private func kickDrainIfNeeded() {
        guard !draining else { return }
        draining = true
        Task { await self.drainQueue() }
    }

    private func drainQueue() async {
        while !queue.isEmpty {
            let op = queue.removeFirst()
            switch op {
            case let .load(payload, hostContext, continuations):
                let result = await runLoad(payload: payload, hostContext: hostContext)
                for cont in continuations { cont.resume(returning: result) }
            case let .componentResults(results, continuations):
                let result = await runUpdateComponentResults(results)
                for cont in continuations { cont.resume(returning: result) }
            case let .hostContext(context, continuations):
                let result = await runUpdateHostContext(context)
                for cont in continuations { cont.resume(returning: result) }
            case let .programState(state, continuations):
                let result = await runUpdateProgramState(state)
                for cont in continuations { cont.resume(returning: result) }
            case let .callback(callbackId, args, isUserInteraction, receipt, continuation):
                let result: VirtualNodeStore
                if let receipt {
                    result = await ControlReceipt.$current.withValue(receipt) {
                        await self.runDispatchCallback(callbackId: callbackId, args: args, isUserInteraction: isUserInteraction)
                    }
                } else {
                    result = await runDispatchCallback(callbackId: callbackId, args: args, isUserInteraction: isUserInteraction)
                }
                continuation.resume(returning: result)
            case let .exportState(continuation):
                let state = await runExportProgramState()
                continuation.resume(returning: state)
            case let .unmount(continuation):
                await runUnmount()
                continuation.resume()
            }
        }
        draining = false
        if !queue.isEmpty {
            kickDrainIfNeeded()
        }
    }

    private func clearSessionState() {
        isMounted = false
        isPermanentlyFailed = false
        failedProgramId = nil
        callbacks = CallbackHandles()
        store = VirtualNodeStore()
        fallbackMarkdown = ""
        programState = nil
        lastDefinitions.removeAll()
        lastComponentResults.removeAll()
        unsyncedDefinitions.removeAll()
        unsyncedComponentResults.removeAll()
        emittedActions.removeAll()
        lastAnomalies.removeAll()
        lastPayload = nil
    }

    private enum RemountOutcome {
        case recovered
        case failedRecorded
        case skipped
    }

    /// Re-mounts the last known payload onto a fresh `VirtualNodeStore` using `programState`
    /// after an LRU context eviction or watchdog VM recycle (`CONTEXT_NOT_FOUND`).
    private func remountFromCachedPayload() async -> RemountOutcome {
        guard !isPermanentlyFailed, let cached = lastPayload else { return .skipped }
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
        if remounted.error != nil {
            isMounted = false
            applySandboxResult(remounted, generation: max(0, store.generation), allowActions: false, programId: cached.programId)
            return .failedRecorded
        }
        isMounted = true
        unsyncedDefinitions.removeAll()
        unsyncedComponentResults.removeAll()
        store = VirtualNodeStore()
        callbacks = CallbackHandles()
        applySandboxResult(remounted, generation: cached.generation, allowActions: false)
        return .recovered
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
        await withCheckedContinuation { cont in
            if case let .load(existingPayload, _, continuations) = queue.last,
               existingPayload.programId == payload.programId {
                let mergedDefs = Self.mergedDefinitionsDict(existingPayload.definitions, with: payload.definitions)
                let mergedResults = Self.mergedComponentResultsDict(existingPayload.componentResults, with: payload.componentResults)
                let winner = payload.generation >= existingPayload.generation ? payload : existingPayload
                let coalesced = UIProgramPayload(
                    version: winner.version,
                    programId: winner.programId,
                    generation: winner.generation,
                    code: winner.code,
                    definitions: mergedDefs,
                    componentResults: mergedResults,
                    requiredPrimitives: winner.requiredPrimitives,
                    fallbackMarkdown: winner.fallbackMarkdown
                )
                queue[queue.count - 1] = .load(
                    payload: coalesced,
                    hostContext: hostContext,
                    continuations: continuations + [cont]
                )
            } else {
                queue.append(.load(payload: payload, hostContext: hostContext, continuations: [cont]))
            }
            kickDrainIfNeeded()
        }
    }

    private func runLoad(payload effectivePayload: UIProgramPayload, hostContext effectiveHostContext: HostContext) async -> VirtualNodeStore {
        let switchedProgram = (lastPayload != nil && lastPayload?.programId != effectivePayload.programId)
            || (failedProgramId != nil && failedProgramId != effectivePayload.programId)
        if switchedProgram {
            if isMounted { await sandbox.unmount(contextId: contextId) }
            clearSessionState()
        }
        if isPermanentlyFailed {
            return store
        }
        if isMounted, effectivePayload.generation < store.generation {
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

        let deltaDefinitions = Self.mergedDefinitionsDict(
            unsyncedDefinitions.isEmpty ? nil : unsyncedDefinitions,
            with: effectivePayload.definitions
        )
        let deltaResults = Self.mergedComponentResultsDict(
            unsyncedComponentResults.isEmpty ? nil : unsyncedComponentResults,
            with: effectivePayload.componentResults
        )

        let commitRecoveryState = {
            self.lastPayload = effectivePayload
            self.lastDefinitions = candidateDefinitions
            self.lastComponentResults = candidateComponentResults
            self.unsyncedDefinitions.removeAll()
            self.unsyncedComponentResults.removeAll()
            self.fallbackMarkdown = effectivePayload.fallbackMarkdown
        }

        let retainDeduplicatedDeltasOnError = {
            // Retain server-deduplicated definitions/results across mid-stream failed frames so the
            // next valid frame (which omits already transmitted keys) still succeeds.
            self.lastDefinitions = candidateDefinitions
            self.lastComponentResults = candidateComponentResults
            self.unsyncedDefinitions = deltaDefinitions ?? [:]
            self.unsyncedComponentResults = deltaResults ?? [:]
        }

        if isMounted {
            let result = await sandbox.updateGeneration(
                contextId: contextId, generation: effectivePayload.generation, code: effectivePayload.code,
                definitions: deltaDefinitions, hostContext: effectiveHostContext,
                componentResults: deltaResults
            )
            if result.error?.code != "CONTEXT_NOT_FOUND" {
                if result.error == nil {
                    commitRecoveryState()
                } else if result.error?.code != "SANDBOX_TIMEOUT" {
                    retainDeduplicatedDeltasOnError()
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
        } else if result.error?.code != "SANDBOX_TIMEOUT" {
            retainDeduplicatedDeltasOnError()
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
        await withCheckedContinuation { cont in
            if case let .componentResults(existing, continuations) = queue.last {
                let merged = Self.mergedComponentResultsDict(existing, with: componentResults) ?? componentResults
                queue[queue.count - 1] = .componentResults(results: merged, continuations: continuations + [cont])
            } else {
                queue.append(.componentResults(results: componentResults, continuations: [cont]))
            }
            kickDrainIfNeeded()
        }
    }

    private func runUpdateComponentResults(_ batch: [String: ComponentResultEnvelope]) async -> VirtualNodeStore {
        guard !isPermanentlyFailed else { return store }
        mergeComponentResults(batch)
        guard isMounted else {
            unsyncedComponentResults = Self.mergedComponentResultsDict(
                unsyncedComponentResults.isEmpty ? nil : unsyncedComponentResults,
                with: batch
            ) ?? batch
            return store
        }
        let result = await sandbox.updateComponentResults(contextId: contextId, componentResults: batch)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            switch await remountFromCachedPayload() {
            case .recovered, .failedRecorded: return store
            case .skipped: break
            }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func updateHostContext(_ hostContext: HostContext) async -> VirtualNodeStore {
        await withCheckedContinuation { cont in
            if case let .hostContext(_, continuations) = queue.last {
                queue[queue.count - 1] = .hostContext(context: hostContext, continuations: continuations + [cont])
            } else {
                queue.append(.hostContext(context: hostContext, continuations: [cont]))
            }
            kickDrainIfNeeded()
        }
    }

    private func runUpdateHostContext(_ context: HostContext) async -> VirtualNodeStore {
        guard !isPermanentlyFailed else { return store }
        self.lastHostContext = context
        guard isMounted else { return store }
        let result = await sandbox.updateHostContext(contextId: contextId, hostContext: context)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            switch await remountFromCachedPayload() {
            case .recovered, .failedRecorded: return store
            case .skipped: break
            }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    /// Pushes an external `programState` snapshot into the live mounted program without remounting
    /// the sandbox. Useful for cross-device sync or host-triggered state resets.
    @discardableResult
    public func updateProgramState(_ state: [String: PropValue]) async -> VirtualNodeStore {
        await withCheckedContinuation { cont in
            if case let .programState(_, continuations) = queue.last {
                queue[queue.count - 1] = .programState(state: state, continuations: continuations + [cont])
            } else {
                queue.append(.programState(state: state, continuations: [cont]))
            }
            kickDrainIfNeeded()
        }
    }

    private func runUpdateProgramState(_ state: [String: PropValue]) async -> VirtualNodeStore {
        guard !isPermanentlyFailed else { return store }
        guard isMounted else {
            self.programState = state
            return store
        }
        let result = await sandbox.updateProgramState(contextId: contextId, programState: state)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            self.programState = state
            switch await remountFromCachedPayload() {
            case .recovered, .failedRecorded: return store
            case .skipped: break
            }
        }
        if result.error == nil, result.programState == nil {
            self.programState = state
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
        let receipt = ControlReceipt.current
        return await withCheckedContinuation { cont in
            queue.append(.callback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: isUserInteraction,
                receipt: receipt,
                continuation: cont
            ))
            kickDrainIfNeeded()
        }
    }

    private func runDispatchCallback(
        callbackId: Int,
        args: [PropValue],
        isUserInteraction: Bool
    ) async -> VirtualNodeStore {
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
            switch await remountFromCachedPayload() {
            case .failedRecorded:
                ControlReceipt.current?.stage(callback: callbackId, resolved: receiptHandle, from: store)
                return store
            case .skipped:
                break
            case .recovered:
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
        await withCheckedContinuation { cont in
            queue.append(.exportState(continuation: cont))
            kickDrainIfNeeded()
        }
    }

    private func runExportProgramState() async -> [String: PropValue] {
        if isMounted, let liveState = await sandbox.exportProgramState(contextId: contextId) {
            self.programState = liveState
            return liveState
        }
        return programState ?? [:]
    }

    public func unmount() async {
        await withCheckedContinuation { cont in
            queue.append(.unmount(continuation: cont))
            kickDrainIfNeeded()
        }
    }

    private func runUnmount() async {
        if isMounted {
            await sandbox.unmount(contextId: contextId)
        }
        clearSessionState()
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
