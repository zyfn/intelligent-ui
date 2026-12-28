import Foundation
import IntelligentUICore

/// UI-framework-free controller orchestrating `UIProgramPayload`, `JavaScriptCoreSandbox`,
/// `VirtualNodeStore`, Stale-While-Error fallback, live `HostContext` updates, and persisted state snapshots.
public actor ProgramSessionController {
    public let contextId: String
    private let sandbox: JavaScriptCoreSandbox
    private let enabledExtended: Set<PrimitiveTag>

    public private(set) var store = VirtualNodeStore()
    public private(set) var fallbackMarkdown: String = ""
    public private(set) var savedState: [String: PropValue]?
    public private(set) var emittedActions: [ActionEnvelope] = []
    public private(set) var lastAnomalies: [RenderAnomaly] = []
    private var isInteractiveMounted = false

    public init(
        contextId: String,
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialSavedState: [String: PropValue]? = nil
    ) {
        self.contextId = contextId
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.savedState = initialSavedState
    }

    public var shouldRenderFallbackMarkdown: Bool {
        store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree)
    }

    @discardableResult
    public func load(payload: UIProgramPayload, hostContext: HostContext = HostContext()) async -> VirtualNodeStore {
        self.fallbackMarkdown = payload.fallbackMarkdown

        // Reject out-of-order stale generation immediately
        if payload.generation < store.generation {
            return store
        }

        // Capability negotiation: downgrade cleanly if required extended primitive is unavailable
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

        switch payload.body {
        case let .staticOps(ops):
            // Pure static mode: zero JavaScriptCore overhead!
            if isInteractiveMounted {
                await sandbox.unmount(contextId: contextId)
                isInteractiveMounted = false
            }
            store.reset()
            store.apply(ops, generation: payload.generation)
            return store

        case let .interactive(code, constants):
            let result: SandboxStepResult
            if isInteractiveMounted {
                result = await sandbox.updateGeneration(
                    contextId: contextId,
                    generation: payload.generation,
                    code: code,
                    constants: constants,
                    hostContext: hostContext
                )
            } else {
                result = await sandbox.mount(
                    contextId: contextId,
                    code: code,
                    constants: constants,
                    asyncData: payload.asyncData,
                    savedState: savedState,
                    hostContext: hostContext
                )
                if result.error == nil {
                    isInteractiveMounted = true
                }
            }
            applySandboxResult(result, generation: payload.generation)
            return store
        }
    }

    @discardableResult
    public func updateAsyncData(_ asyncData: [String: AsyncDataEnvelope]) async -> VirtualNodeStore {
        guard isInteractiveMounted else { return store }
        let result = await sandbox.updateAsyncData(contextId: contextId, asyncData: asyncData)
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func updateHostContext(_ hostContext: HostContext) async -> VirtualNodeStore {
        guard isInteractiveMounted else { return store }
        let result = await sandbox.updateHostContext(contextId: contextId, hostContext: hostContext)
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    @discardableResult
    public func dispatchCallback(
        callbackId: Int,
        args: [PropValue] = [],
        isUserInteraction: Bool = true
    ) async -> VirtualNodeStore {
        guard isInteractiveMounted else { return store }
        let result = await sandbox.dispatchCallback(
            contextId: contextId,
            callbackId: callbackId,
            args: args,
            isUserInteraction: isUserInteraction
        )
        applySandboxResult(result, generation: max(0, store.generation))
        return store
    }

    /// Returns a clean, bounded copy of persisted `mdx-signals` state for bidirectional host loopback.
    public func exportStateSnapshot() async -> [String: PropValue] {
        if isInteractiveMounted,
           let liveSnapshot = await sandbox.exportStateSnapshot(contextId: contextId) {
            self.savedState = liveSnapshot
            return liveSnapshot
        }
        return savedState ?? [:]
    }

    public func unmount() async {
        if isInteractiveMounted {
            await sandbox.unmount(contextId: contextId)
            isInteractiveMounted = false
        }
    }

    private func applySandboxResult(_ result: SandboxStepResult, generation: Int) {
        if let err = result.error {
            let fatal = err.code == WidgetStateLimits.stepLimitErrorCode
                || err.code == "SANDBOX_TIMEOUT"
                || err.code == "RUNTIME_BUNDLE_MISSING"
            // Stale-While-Error: keeps last valid tree on non-fatal streaming errors!
            store.recordError(err, fatal: fatal)
            return
        }
        if let nodeErrors = result.nodeErrors {
            store.recordNodeErrors(nodeErrors)
        }
        let anomalies = result.anomalies ?? []
        self.lastAnomalies = anomalies
        store.recordAnomalies(anomalies)
        if let snapshot = result.stateSnapshot {
            self.savedState = snapshot
        }
        if let actions = result.emittedActions {
            self.emittedActions.append(contentsOf: actions)
        }
        store.apply(result.ops, generation: generation)
    }
}
