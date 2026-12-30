@_exported import IntelligentUIComponents
@_exported import IntelligentUICore
@_exported import IntelligentUISandbox
import Combine
import Foundation
import SwiftUI

private final class SessionCleanupBox: @unchecked Sendable {
    var controller: ProgramSessionController?

    deinit {
        if let controller {
            Task { await controller.unmount() }
        }
    }
}

/// Internal runtime bridging a `UIProgramPayload` stream onto `ProgramSessionController`
/// with automatic monotonic generation diffing, live `HostContext` updates, state persistence,
/// and deterministic unmount cleanup.
@MainActor
public final class IntelligentUISessionRuntime: ObservableObject {
    @Published public private(set) var store = VirtualNodeStore()
    @Published public private(set) var fallbackMarkdown: String = ""

    private let sandbox: JavaScriptCoreSandbox
    private let enabledExtended: Set<PrimitiveTag>
    private var pendingInitialProgramState: [String: PropValue]?
    private let cleanupBox = SessionCleanupBox()
    private var controller: ProgramSessionController? {
        get { cleanupBox.controller }
        set { cleanupBox.controller = newValue }
    }

    private var mountedProgramId: String?
    private var appliedGeneration: Int = -1
    private var inFlightProgramId: String?
    private var inFlightGeneration: Int?
    private var lastHostContext: HostContext?
    private var lastComponentResults: [String: ComponentResultEnvelope]?
    private var deliveredActionCount: Int = 0
    private var lastObservedProgramState: [String: PropValue]?
    private var lastReportedProgramState: [String: PropValue]?
    // A StateObject outlives reconstruction of the containing SwiftUI value.
    // Keep only an identity here, never the loader or its credentials.
    private var imageScope: (program: String, type: ObjectIdentifier, id: UUID)?
    func scopedLoader(_ loader: any IntelligentUIImageLoader, program: String) -> any IntelligentUIImageLoader {
        if type(of: loader) is AnyClass || loader.imageCacheScope != nil {
            imageScope = nil
            return loader
        }
        let typeID = ObjectIdentifier(type(of: loader))
        if let scope = imageScope, scope.program == program, scope.type == typeID {
            return ViewImageLoader(wrapped: loader, imageCacheScope: scope.id)
        }
        let id = UUID()
        imageScope = (program, typeID, id)
        return ViewImageLoader(wrapped: loader, imageCacheScope: id)
    }

    private var serialTail: Task<Void, Never>?
    private var sessionEpoch: UInt64 = 0
    private var activeOperationCount: Int = 0
    var pendingEffectCount: Int { activeOperationCount }

    public var onAction: (@MainActor (ActionEnvelope) -> Void)?
    public var onProgramStateChange: (@MainActor ([String: PropValue]) -> Void)?

    public init(
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialProgramState: [String: PropValue]? = nil
    ) {
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.pendingInitialProgramState = initialProgramState
    }

    public func apply(
        payload: UIProgramPayload,
        hostContext: HostContext,
        componentResultsOverride: [String: ComponentResultEnvelope]? = nil,
        initialProgramState: [String: PropValue]? = nil
    ) {
        let sameProgram = mountedProgramId == payload.programId
        if sameProgram && payload.generation < appliedGeneration { return }
        if inFlightProgramId == payload.programId && payload.generation < (inFlightGeneration ?? -1) { return }
        if sameProgram && payload.generation <= appliedGeneration {
            if fallbackMarkdown != payload.fallbackMarkdown { fallbackMarkdown = payload.fallbackMarkdown }
            updateHostContext(hostContext)
            let targetComponentResults = componentResultsOverride ?? payload.componentResults
            if let targetComponentResults, targetComponentResults != lastComponentResults {
                updateComponentResults(targetComponentResults)
            }
            return
        }
        if inFlightProgramId == payload.programId && inFlightGeneration == payload.generation {
            if fallbackMarkdown != payload.fallbackMarkdown { fallbackMarkdown = payload.fallbackMarkdown }
            updateHostContext(hostContext)
            let targetComponentResults = componentResultsOverride ?? payload.componentResults
            if let targetComponentResults, targetComponentResults != lastComponentResults {
                updateComponentResults(targetComponentResults)
            }
            return
        }

        if (mountedProgramId != nil && !sameProgram) || (inFlightProgramId != nil && inFlightProgramId != payload.programId) {
            teardown()
        }
        if fallbackMarkdown != payload.fallbackMarkdown { fallbackMarkdown = payload.fallbackMarkdown }

        let activeController: ProgramSessionController
        if let existing = controller {
            activeController = existing
        } else {
            let initial = initialProgramState ?? pendingInitialProgramState
            pendingInitialProgramState = nil
            let created = ProgramSessionController(
                contextId: "iui::\(payload.programId)::\(UUID().uuidString)",
                sandbox: sandbox,
                enabledExtended: enabledExtended,
                initialProgramState: initial
            )
            controller = created
            deliveredActionCount = 0
            activeController = created
        }

        let effectivePayload: UIProgramPayload
        if let componentResultsOverride {
            effectivePayload = UIProgramPayload(
                version: payload.version,
                programId: payload.programId,
                generation: payload.generation,
                code: payload.code,
                definitions: payload.definitions,
                componentResults: componentResultsOverride,
                requiredPrimitives: payload.requiredPrimitives,
                fallbackMarkdown: payload.fallbackMarkdown
            )
        } else {
            effectivePayload = payload
        }

        inFlightProgramId = payload.programId
        inFlightGeneration = payload.generation
        lastHostContext = hostContext
        lastComponentResults = effectivePayload.componentResults

        enqueueOperation(expectedController: activeController) { [weak self] in
            let nextStore = await activeController.load(payload: effectivePayload, hostContext: hostContext)
            guard let self, self.controller === activeController else { return }
            if self.inFlightProgramId == payload.programId && self.inFlightGeneration == payload.generation {
                self.inFlightProgramId = nil
                self.inFlightGeneration = nil
            }
            self.mountedProgramId = payload.programId
            if nextStore.surfaceState.lastError == nil && nextStore.generation >= payload.generation {
                self.appliedGeneration = max(self.appliedGeneration, payload.generation)
            }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func updateHostContext(_ hostContext: HostContext) {
        guard hostContext != lastHostContext else { return }
        lastHostContext = hostContext
        guard let activeController = controller else { return }
        enqueueOperation(expectedController: activeController) { [weak self] in
            let nextStore = await activeController.updateHostContext(hostContext)
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func updateComponentResults(_ componentResults: [String: ComponentResultEnvelope]) {
        guard componentResults != lastComponentResults else { return }
        lastComponentResults = componentResults
        guard let activeController = controller else { return }
        enqueueOperation(expectedController: activeController) { [weak self] in
            let nextStore = await activeController.updateComponentResults(componentResults)
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    /// Pushes an external `programState` snapshot into the live mounted program without remounting.
    public func updateProgramState(_ programState: [String: PropValue]) {
        guard let activeController = controller else {
            pendingInitialProgramState = programState
            return
        }
        if activeOperationCount == 0, lastObservedProgramState == programState {
            return
        }
        enqueueOperation(expectedController: activeController) { [weak self] in
            let nextStore = await activeController.updateProgramState(programState)
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func dispatchCallback(callbackId: Int, args: [PropValue]) {
        guard let activeController = controller else { return }
        enqueueOperation(expectedController: activeController) { [weak self] in
            let nextStore = await activeController.dispatchCallback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: true
            )
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            ControlReceipt.current?.publish()
            await self.drainSideEffects(from: activeController)
        }
    }

    /// Runs every state-mutating runtime operation in strict FIFO order on `@MainActor`
    /// so sibling tasks can never publish an older `VirtualNodeStore` snapshot out of order.
    private func enqueueOperation(
        expectedController: ProgramSessionController,
        _ operation: @escaping @MainActor () async -> Void
    ) {
        let epoch = sessionEpoch
        let previous = serialTail
        activeOperationCount += 1
        let task = Task { @MainActor [weak self] in
            _ = await previous?.value
            defer {
                if let self, self.sessionEpoch == epoch {
                    self.activeOperationCount = max(0, self.activeOperationCount - 1)
                }
            }
            guard let self, !Task.isCancelled, self.sessionEpoch == epoch, self.controller === expectedController else {
                return
            }
            await operation()
        }
        serialTail = task
    }

    public func exportProgramState() async -> [String: PropValue] {
        guard let activeController = controller else { return [:] }
        return await activeController.exportProgramState()
    }

    public func teardown() {
        sessionEpoch &+= 1
        serialTail?.cancel()
        serialTail = nil
        activeOperationCount = 0
        inFlightProgramId = nil
        inFlightGeneration = nil
        mountedProgramId = nil
        appliedGeneration = -1
        deliveredActionCount = 0
        pendingInitialProgramState = nil
        lastObservedProgramState = nil
        lastReportedProgramState = nil
        lastComponentResults = nil
        lastHostContext = nil
        store = VirtualNodeStore()
        fallbackMarkdown = ""
        if let old = controller {
            controller = nil
            Task { await old.unmount() }
        }
    }

    private func drainSideEffects(from activeController: ProgramSessionController) async {
        guard self.controller === activeController else { return }
        let emitted = await activeController.emittedActions
        guard self.controller === activeController else { return }
        if emitted.count > deliveredActionCount {
            let fresh = Array(emitted[deliveredActionCount...])
            deliveredActionCount = emitted.count
            for action in fresh {
                onAction?(action)
            }
        }
        // Every successful patch already carries a validated flat state snapshot.
        // Avoid a second full RPC just to observe/notify state changes.
        let state = await activeController.programState ?? [:]
        guard self.controller === activeController else { return }
        lastObservedProgramState = state
        if let onProgramStateChange, state != lastReportedProgramState {
            lastReportedProgramState = state
            onProgramStateChange(state)
        }
    }
}

private struct ViewImageLoader: IntelligentUIImageLoader {
    let wrapped: any IntelligentUIImageLoader
    let imageCacheScope: UUID?

    func loadImageData(from url: URL) async throws -> Data {
        try await wrapped.loadImageData(from: url)
    }
}

/// Drop-in single-line SwiftUI view rendering any server-compiled `UIProgramPayload`.
///
/// Internally manages the hardened `JavaScriptCoreSandbox` session, monotonic incremental
/// Tree Diff updates across streaming generations, live Light/Dark/Locale `HostContext` updates,
/// interactive callback routing, and clean sandbox unmount on disappear.
///
/// ```swift
/// IntelligentUIView(payload: payload) { action in
///     handleAction(action)
/// }
/// ```
public struct IntelligentUIView: View {
    public let payload: UIProgramPayload
    public let theme: IntelligentUITheme
    public let strings: IntelligentUIStrings
    public let imageLoader: any IntelligentUIImageLoader
    public let mediaUrlPolicy: any MediaUrlPolicy
    public let baseURL: URL?
    public let enabledExtendedPrimitives: Set<PrimitiveTag>
    public let componentResults: [String: ComponentResultEnvelope]?
    public let programState: [String: PropValue]?
    private let initialProgramState: [String: PropValue]?
    public let onAction: @MainActor (ActionEnvelope) -> Void

    private var onImagePreviewHandler: (@Sendable (URL, String) -> Void)?
    private var iconResolverHandler: (@Sendable (String) -> Image?)?
    private var onProgramStateChangeHandler: (@MainActor ([String: PropValue]) -> Void)?

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.locale) private var locale
    #if os(iOS)
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    #endif

    @StateObject private var runtime: IntelligentUISessionRuntime

    public init(
        payload: UIProgramPayload,
        theme: IntelligentUITheme = .standard,
        strings: IntelligentUIStrings = .default,
        imageLoader: any IntelligentUIImageLoader = DefaultIntelligentUIImageLoader.shared,
        mediaUrlPolicy: any MediaUrlPolicy = DefaultMediaUrlPolicy(),
        baseURL: URL? = nil,
        enabledExtendedPrimitives: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        componentResults: [String: ComponentResultEnvelope]? = nil,
        programState: [String: PropValue]? = nil,
        initialProgramState: [String: PropValue]? = nil,
        sandbox: JavaScriptCoreSandbox = .shared,
        onAction: @escaping @MainActor (ActionEnvelope) -> Void = { _ in }
    ) {
        self.payload = payload
        self.theme = theme
        self.strings = strings
        self.imageLoader = imageLoader
        self.mediaUrlPolicy = mediaUrlPolicy
        self.baseURL = baseURL
        self.enabledExtendedPrimitives = enabledExtendedPrimitives
        self.componentResults = componentResults
        self.programState = programState
        self.initialProgramState = initialProgramState
        self.onAction = onAction
        _runtime = StateObject(
            wrappedValue: IntelligentUISessionRuntime(
                sandbox: sandbox,
                enabledExtended: enabledExtendedPrimitives,
                initialProgramState: programState ?? initialProgramState
            )
        )
    }

    /// Observes live persisted flat `programState` whenever interactive controls update.
    public func onProgramStateChange(_ handler: @escaping @MainActor ([String: PropValue]) -> Void) -> IntelligentUIView {
        var copy = self
        copy.onProgramStateChangeHandler = handler
        return copy
    }

    /// Handles full-screen image preview taps on `<Image>` primitives.
    public func onImagePreview(_ handler: @escaping @Sendable (URL, String) -> Void) -> IntelligentUIView {
        var copy = self
        copy.onImagePreviewHandler = handler
        return copy
    }

    /// Customizes icon symbol lookup for `<Icon name="..." />` primitives.
    public func iconResolver(_ resolver: @escaping @Sendable (String) -> Image?) -> IntelligentUIView {
        var copy = self
        copy.iconResolverHandler = resolver
        return copy
    }

    private var currentHostContext: HostContext {
        let breakpoint: HostBreakpoint
        #if os(iOS)
        breakpoint = horizontalSizeClass == .regular ? .regular : .compact
        #else
        breakpoint = .regular
        #endif
        return HostContext(
            theme: colorScheme == .dark ? .dark : .light,
            breakpoint: breakpoint,
            locale: locale.identifier.replacingOccurrences(of: "_", with: "-")
        )
    }

    public var body: some View {
        let _ = {
            runtime.onAction = onAction
            runtime.onProgramStateChange = onProgramStateChangeHandler
        }()
        let config = IntelligentUIRenderConfig(
            theme: theme,
            strings: strings,
            imageLoader: runtime.scopedLoader(imageLoader, program: payload.programId),
            mediaUrlPolicy: mediaUrlPolicy,
            baseURL: baseURL,
            enabledExtendedPrimitives: enabledExtendedPrimitives,
            onCallback: { [weak runtime] cbId, args in
                Task { @MainActor in
                    runtime?.dispatchCallback(callbackId: cbId, args: args)
                }
            },
            onAction: { action in
                Task { @MainActor in
                    onAction(action)
                }
            },
            onImagePreview: onImagePreviewHandler,
            iconResolver: iconResolverHandler
        )

        IntelligentUISurfaceView(
            store: runtime.store,
            fallbackMarkdown: runtime.fallbackMarkdown.isEmpty ? payload.fallbackMarkdown : runtime.fallbackMarkdown,
            config: config
        )
        .onAppear {
            syncRuntime()
        }
        .onChange(of: payload) { _, _ in
            syncRuntime()
        }
        .onChange(of: componentResults) { _, next in
            if let next {
                runtime.updateComponentResults(next)
            }
        }
        .onChange(of: programState) { _, next in
            if let next {
                runtime.updateProgramState(next)
            }
        }
        .onChange(of: currentHostContext) { _, next in
            runtime.updateHostContext(next)
        }
    }

    private func syncRuntime() {
        runtime.onAction = onAction
        runtime.onProgramStateChange = onProgramStateChangeHandler
        runtime.apply(
            payload: payload,
            hostContext: currentHostContext,
            componentResultsOverride: componentResults,
            initialProgramState: programState ?? initialProgramState
        )
    }
}
