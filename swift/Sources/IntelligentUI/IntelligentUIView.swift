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
    private let initialProgramState: [String: PropValue]?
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
    private var lastReportedSignals: [String: PropValue]?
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

    private var loadTask: Task<Void, Never>?
    private var sideEffectTasks: [UInt64: Task<Void, Never>] = [:]
    private var nextTaskID: UInt64 = 0
    var pendingEffectCount: Int { sideEffectTasks.count }

    public var onAction: (@MainActor (ActionEnvelope) -> Void)?
    public var onProgramStateChange: (@MainActor ([String: PropValue]) -> Void)?

    public init(
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialProgramState: [String: PropValue]? = nil
    ) {
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.initialProgramState = initialProgramState
    }

    public func apply(
        payload: UIProgramPayload,
        hostContext: HostContext,
        componentResultsOverride: [String: ComponentResultEnvelope]? = nil
    ) {
        let sameProgram = mountedProgramId == payload.programId
        if sameProgram && payload.generation < appliedGeneration { return }
        if inFlightProgramId == payload.programId && payload.generation < (inFlightGeneration ?? -1) { return }
        if fallbackMarkdown != payload.fallbackMarkdown { fallbackMarkdown = payload.fallbackMarkdown }
        if sameProgram && payload.generation <= appliedGeneration {
            updateHostContext(hostContext)
            let targetAsync = componentResultsOverride ?? payload.componentResults
            if let targetAsync, targetAsync != lastComponentResults {
                updateComponentResults(targetAsync)
            }
            return
        }
        if inFlightProgramId == payload.programId && inFlightGeneration == payload.generation {
            updateHostContext(hostContext)
            let targetAsync = componentResultsOverride ?? payload.componentResults
            if let targetAsync, targetAsync != lastComponentResults {
                updateComponentResults(targetAsync)
            }
            return
        }

        if !sameProgram && inFlightProgramId != payload.programId {
            teardown()
        }

        let activeController: ProgramSessionController
        if let existing = controller {
            activeController = existing
        } else {
            let created = ProgramSessionController(
                contextId: "iui::\(payload.programId)::\(UUID().uuidString)",
                sandbox: sandbox,
                enabledExtended: enabledExtended,
                initialProgramState: initialProgramState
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

        loadTask?.cancel()
        loadTask = Task { @MainActor [weak self] in
            guard self?.controller === activeController else { return }
            let nextStore = await activeController.load(payload: effectivePayload, hostContext: hostContext)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.inFlightProgramId = nil
            self.inFlightGeneration = nil
            self.mountedProgramId = payload.programId
            self.appliedGeneration = payload.generation
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func updateHostContext(_ hostContext: HostContext) {
        guard hostContext != lastHostContext else { return }
        lastHostContext = hostContext
        guard let activeController = controller else { return }
        runEffect { [weak self] in
            let nextStore = await activeController.updateHostContext(hostContext)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func updateComponentResults(_ componentResults: [String: ComponentResultEnvelope]) {
        guard componentResults != lastComponentResults else { return }
        lastComponentResults = componentResults
        guard let activeController = controller else { return }
        runEffect { [weak self] in
            let nextStore = await activeController.updateComponentResults(componentResults)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
    }

    public func dispatchCallback(callbackId: Int, args: [PropValue]) {
        guard let activeController = controller else { return }
        runEffect { [weak self] in
            let nextStore = await activeController.dispatchCallback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: true
            )
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            ControlReceipt.current?.publish()
            await self.drainSideEffects(from: activeController)
        }
    }

    // Retain only in-flight effects. Completed tasks are not marked cancelled.
    private func runEffect(_ operation: @escaping @MainActor () async -> Void) {
        nextTaskID &+= 1
        let id = nextTaskID
        sideEffectTasks[id] = Task { @MainActor [weak self] in
            defer { self?.sideEffectTasks[id] = nil }
            guard !Task.isCancelled else { return }
            await operation()
        }
    }

    public func exportProgramState() async -> [String: PropValue] {
        guard let activeController = controller else { return [:] }
        let raw = await activeController.exportProgramState()
        if let signals = raw[ProgramStateLimits.signalStorageKey]?.objectValue {
            return signals
        }
        return raw
    }

    public func teardown() {
        loadTask?.cancel()
        loadTask = nil
        for task in sideEffectTasks.values {
            task.cancel()
        }
        sideEffectTasks.removeAll()
        inFlightProgramId = nil
        inFlightGeneration = nil
        mountedProgramId = nil
        appliedGeneration = -1
        deliveredActionCount = 0
        lastReportedSignals = nil
        lastComponentResults = nil
        lastHostContext = nil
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
        if let onProgramStateChange {
            // Every successful patch already carries a validated state snapshot.
            // Avoid a second full RPC just to notify the observer.
            let raw = await activeController.programState ?? [:]
            guard self.controller === activeController else { return }
            let signals = raw[ProgramStateLimits.signalStorageKey]?.objectValue ?? raw
            if signals != lastReportedSignals {
                lastReportedSignals = signals
                onProgramStateChange(signals)
            }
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
        self.onAction = onAction
        _runtime = StateObject(
            wrappedValue: IntelligentUISessionRuntime(
                sandbox: sandbox,
                enabledExtended: enabledExtendedPrimitives,
                initialProgramState: initialProgramState
            )
        )
    }

    /// Observes live persisted `mdx-signals` program state whenever interactive controls update.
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
            componentResultsOverride: componentResults
        )
    }
}
