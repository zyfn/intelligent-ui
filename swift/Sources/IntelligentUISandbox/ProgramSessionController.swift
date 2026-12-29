import Foundation
import IntelligentUICore

/// UI-framework-free controller orchestrating `UIProgramPayload`, `JavaScriptCoreSandbox`,
/// `VirtualNodeStore`, Stale-While-Error fallback, live `HostContext` updates, persisted `widgetState`,
/// FIFO non-reentrant mutation serialization, and transparent auto-remount on LRU eviction or VM recycle.
public actor ProgramSessionController {
    public let contextId: String
    private let sandbox: JavaScriptCoreSandbox
    private let enabledExtended: Set<PrimitiveTag>

    public private(set) var store = VirtualNodeStore()
    public private(set) var fallbackMarkdown: String = ""
    public private(set) var widgetState: [String: PropValue]?
    public private(set) var emittedActions: [ActionEnvelope] = []
    public private(set) var lastAnomalies: [RenderAnomaly] = []
    private var isMounted = false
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
        initialWidgetState: [String: PropValue]? = nil
    ) {
        self.contextId = contextId
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.widgetState = initialWidgetState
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

    /// Re-mounts the last known payload onto a fresh `VirtualNodeStore` using `widgetState`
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
            widgetState: widgetState,
            hostContext: lastHostContext
        )
        guard remounted.error == nil else {
            isMounted = false
            return false
        }
        isMounted = true
        store = VirtualNodeStore()
        applySandboxResult(remounted, generation: cached.generation)
        return true
    }

    @discardableResult
    public func load(payload: UIProgramPayload, hostContext: HostContext = HostContext()) async -> VirtualNodeStore {
        await acquireLock()
        defer { releaseLock() }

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

        var result: SandboxStepResult
        if isMounted {
            result = await sandbox.updateGeneration(
                contextId: contextId,
                generation: payload.generation,
                code: payload.code,
                definitions: payload.definitions,
                hostContext: hostContext,
                componentResults: payload.componentResults
            )
            if result.error?.code == "CONTEXT_NOT_FOUND" {
                isMounted = false
                store = VirtualNodeStore()
                result = await sandbox.mount(
                    contextId: contextId,
                    code: payload.code,
                    definitions: mergedDefs,
                    componentResults: mergedAsync,
                    widgetState: widgetState,
                    hostContext: hostContext
                )
                if result.error == nil {
                    isMounted = true
                }
            }
        } else {
            result = await sandbox.mount(
                contextId: contextId,
                code: payload.code,
                definitions: mergedDefs,
                componentResults: mergedAsync,
                widgetState: widgetState,
                hostContext: hostContext
            )
            if result.error == nil {
                isMounted = true
            }
        }
        applySandboxResult(result, generation: payload.generation)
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
        var result = await sandbox.updateComponentResults(contextId: contextId, componentResults: componentResults)
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() {
                result = await sandbox.updateComponentResults(contextId: contextId, componentResults: componentResults)
            }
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
        var result = await sandbox.dispatchCallback(
            contextId: contextId,
            callbackId: callbackId,
            args: args,
            isUserInteraction: isUserInteraction
        )
        if result.error?.code == "CONTEXT_NOT_FOUND" {
            if await remountFromCachedPayload() {
                result = await sandbox.dispatchCallback(
                    contextId: contextId,
                    callbackId: callbackId,
                    args: args,
                    isUserInteraction: isUserInteraction
                )
            }
        }
        applySandboxResult(result, generation: max(0, store.generation))
        ControlReceipt.current?.complete(callback: callbackId, from: store)
        return store
    }

    /// Returns a clean, bounded copy of persisted `mdx-signals` widget state for host persistence.
    public func exportWidgetState() async -> [String: PropValue] {
        await acquireLock()
        defer { releaseLock() }

        if isMounted,
           let liveState = await sandbox.exportWidgetState(contextId: contextId),
           !liveState.isEmpty {
            self.widgetState = liveState
            return liveState
        }
        return widgetState ?? [:]
    }

    public func unmount() async {
        await acquireLock()
        defer { releaseLock() }

        if isMounted {
            await sandbox.unmount(contextId: contextId)
            isMounted = false
        }
    }

    private func applySandboxResult(_ result: SandboxStepResult, generation: Int) {
        if let err = result.error {
            let fatal = err.code == WidgetStateLimits.stepLimitErrorCode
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
        if let state = result.widgetState {
            self.widgetState = state
        }
        if let actions = result.emittedActions {
            self.emittedActions.append(contentsOf: actions)
        }
        store.apply(result.ops, generation: generation)
    }
}
