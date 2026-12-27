import Foundation
import IntelligentUICore

/// UI-framework-free controller orchestrating `UIProgramPayload`, `JavaScriptCoreSandbox`,
/// `VirtualNodeStore`, Stale-While-Error fallback, verified external `componentRefs`,
/// live `HostContext` updates, and persisted state snapshots.
public actor ProgramSessionController {
    public typealias ComponentRefLoader = @Sendable (ComponentRef) async throws -> String

    public let contextId: String
    private let sandbox: JavaScriptCoreSandbox
    private let enabledExtended: Set<PrimitiveTag>
    private let macroStore: ClientMacroStore?
    private let componentRefLoader: ComponentRefLoader?

    public private(set) var store = VirtualNodeStore()
    public private(set) var fallbackMarkdown: String = ""
    public private(set) var savedState: [String: PropValue]?
    public private(set) var emittedActions: [ActionEnvelope] = []
    private var isInteractiveMounted = false
    private var verifiedComponentCache: [String: String] = [:]

    public init(
        contextId: String,
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialSavedState: [String: PropValue]? = nil,
        macroStore: ClientMacroStore? = nil,
        componentRefLoader: ComponentRefLoader? = nil
    ) {
        self.contextId = contextId
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.savedState = initialSavedState
        self.macroStore = macroStore
        self.componentRefLoader = componentRefLoader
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

        case let .interactive(code, constants, componentRefs):
            let resolvedCode: String
            if let componentRefs, !componentRefs.isEmpty {
                switch await resolveComponentRefs(componentRefs) {
                case let .success(prelude):
                    resolvedCode = prelude + "\n" + code
                case let .failure(err):
                    store.recordError(err, fatal: true)
                    return store
                }
            } else {
                resolvedCode = code
            }

            let result: SandboxStepResult
            if isInteractiveMounted {
                result = await sandbox.updateGeneration(
                    contextId: contextId,
                    generation: payload.generation,
                    code: resolvedCode,
                    constants: constants,
                    hostContext: hostContext
                )
            } else {
                result = await sandbox.mount(
                    contextId: contextId,
                    code: resolvedCode,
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

    public func unmount() async {
        if isInteractiveMounted {
            await sandbox.unmount(contextId: contextId)
            isInteractiveMounted = false
        }
    }

    private func resolveComponentRefs(_ refs: [String: ComponentRef]) async -> Result<String, SandboxError> {
        var chunks: [String] = []
        for name in refs.keys.sorted() {
            guard let ref = refs[name] else { continue }
            let source: String
            if let macroStore {
                let bridgedFetcher: ClientMacroStore.RemoteMacroFetcher?
                if let loader = componentRefLoader {
                    bridgedFetcher = { _ in try await loader(ref) }
                } else {
                    bridgedFetcher = nil
                }
                switch await macroStore.resolve(name: name, ref: ref, remoteFetcher: bridgedFetcher) {
                case let .success(resolved):
                    source = resolved
                case let .failure(err):
                    return .failure(err)
                }
            } else {
                guard let loader = componentRefLoader else {
                    return .failure(SandboxError(
                        code: "COMPONENT_REF_UNRESOLVED",
                        message: "Payload requires external componentRefs but neither macroStore nor componentRefLoader was configured"
                    ))
                }
                let expectedHex = ClientMacroStore.normalizedHash(ref.hash)
                guard !expectedHex.isEmpty else {
                    return .failure(SandboxError(
                        code: "COMPONENT_REF_HASH_INVALID",
                        message: "Component ref '\(name)' is missing a SHA-256 hash"
                    ))
                }
                let cacheKey = "\(name)::\(expectedHex)"
                if let cached = verifiedComponentCache[cacheKey] {
                    source = cached
                } else {
                    let loaded: String
                    do {
                        loaded = try await loader(ref)
                    } catch {
                        return .failure(SandboxError(
                            code: "COMPONENT_REF_LOAD_FAILED",
                            message: "Failed to load component ref '\(name)': \(error.localizedDescription)"
                        ))
                    }
                    let actualHex = ClientMacroStore.sha256Hex(loaded)
                    guard actualHex == expectedHex else {
                        return .failure(SandboxError(
                            code: "COMPONENT_REF_HASH_MISMATCH",
                            message: "SHA-256 mismatch for component ref '\(name)'"
                        ))
                    }
                    verifiedComponentCache[cacheKey] = loaded
                    source = loaded
                }
            }
            let trimmed = source.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmed.hasPrefix("function ") || trimmed.hasPrefix("const ") || trimmed.hasPrefix("var ") || trimmed.hasPrefix("let ") {
                chunks.append(trimmed)
            } else {
                chunks.append("const \(name) = (\(trimmed));")
            }
        }
        return .success(chunks.joined(separator: "\n"))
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
        if let snapshot = result.stateSnapshot {
            self.savedState = snapshot
        }
        if let actions = result.emittedActions {
            self.emittedActions.append(contentsOf: actions)
        }
        store.apply(result.ops, generation: generation)
    }
}
