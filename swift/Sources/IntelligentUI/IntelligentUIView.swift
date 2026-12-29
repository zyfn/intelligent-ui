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
    private let initialSavedState: [String: PropValue]?
    private let cleanupBox = SessionCleanupBox()
    private var controller: ProgramSessionController? {
        get { cleanupBox.controller }
        set { cleanupBox.controller = newValue }
    }

    private let instanceId = UUID().uuidString
    private var mountedProgramId: String?
    private var appliedGeneration: Int = -1
    private var inFlightProgramId: String?
    private var inFlightGeneration: Int?
    private var lastHostContext: HostContext?
    private var lastAsyncData: [String: AsyncDataEnvelope]?
    private var deliveredActionCount: Int = 0
    private var lastReportedSignals: [String: PropValue]?
    private var loadTask: Task<Void, Never>?
    private var sideEffectTasks: [Task<Void, Never>] = []

    public var onAction: (@MainActor (ActionEnvelope) -> Void)?
    public var onStateChange: (@MainActor ([String: PropValue]) -> Void)?

    public init(
        sandbox: JavaScriptCoreSandbox = .shared,
        enabledExtended: Set<PrimitiveTag> = PrimitiveRegistry.defaultEnabledExtendedTags,
        initialSavedState: [String: PropValue]? = nil
    ) {
        self.sandbox = sandbox
        self.enabledExtended = enabledExtended
        self.initialSavedState = initialSavedState
    }

    public func apply(
        payload: UIProgramPayload,
        hostContext: HostContext,
        asyncDataOverride: [String: AsyncDataEnvelope]? = nil
    ) {
        self.fallbackMarkdown = payload.fallbackMarkdown

        let sameProgram = mountedProgramId == payload.programId
        if sameProgram && payload.generation <= appliedGeneration {
            updateHostContext(hostContext)
            let targetAsync = asyncDataOverride ?? payload.asyncData
            if let targetAsync, targetAsync != lastAsyncData {
                updateAsyncData(targetAsync)
            }
            return
        }
        if inFlightProgramId == payload.programId && inFlightGeneration == payload.generation {
            updateHostContext(hostContext)
            let targetAsync = asyncDataOverride ?? payload.asyncData
            if let targetAsync, targetAsync != lastAsyncData {
                updateAsyncData(targetAsync)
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
                contextId: "iui::\(payload.programId)::\(instanceId)",
                sandbox: sandbox,
                enabledExtended: enabledExtended,
                initialSavedState: initialSavedState
            )
            controller = created
            deliveredActionCount = 0
            activeController = created
        }

        let effectivePayload: UIProgramPayload
        if let asyncDataOverride {
            effectivePayload = UIProgramPayload(
                version: payload.version,
                programId: payload.programId,
                generation: payload.generation,
                code: payload.code,
                constants: payload.constants,
                asyncData: asyncDataOverride,
                requiredPrimitives: payload.requiredPrimitives,
                fallbackMarkdown: payload.fallbackMarkdown
            )
        } else {
            effectivePayload = payload
        }

        inFlightProgramId = payload.programId
        inFlightGeneration = payload.generation
        lastHostContext = hostContext
        lastAsyncData = effectivePayload.asyncData

        loadTask?.cancel()
        loadTask = Task { @MainActor [weak self] in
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
        let task = Task { @MainActor [weak self] in
            let nextStore = await activeController.updateHostContext(hostContext)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
        trackSideEffectTask(task)
    }

    public func updateAsyncData(_ asyncData: [String: AsyncDataEnvelope]) {
        guard asyncData != lastAsyncData else { return }
        lastAsyncData = asyncData
        guard let activeController = controller else { return }
        let task = Task { @MainActor [weak self] in
            let nextStore = await activeController.updateAsyncData(asyncData)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
        trackSideEffectTask(task)
    }

    public func dispatchCallback(callbackId: Int, args: [PropValue]) {
        guard let activeController = controller else { return }
        let task = Task { @MainActor [weak self] in
            let nextStore = await activeController.dispatchCallback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: true
            )
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainSideEffects(from: activeController)
        }
        trackSideEffectTask(task)
    }

    private func trackSideEffectTask(_ task: Task<Void, Never>) {
        if sideEffectTasks.count >= 32 {
            sideEffectTasks.removeAll { $0.isCancelled }
        }
        sideEffectTasks.append(task)
    }

    public func exportStateSnapshot() async -> [String: PropValue] {
        guard let activeController = controller else { return [:] }
        let raw = await activeController.exportStateSnapshot()
        if let signals = raw[WidgetStateLimits.signalStorageKey]?.objectValue {
            return signals
        }
        return raw
    }

    public func teardown() {
        loadTask?.cancel()
        loadTask = nil
        for task in sideEffectTasks {
            task.cancel()
        }
        sideEffectTasks.removeAll()
        inFlightProgramId = nil
        inFlightGeneration = nil
        mountedProgramId = nil
        appliedGeneration = -1
        deliveredActionCount = 0
        lastReportedSignals = nil
        lastAsyncData = nil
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
        if let onStateChange {
            let raw = await activeController.exportStateSnapshot()
            guard self.controller === activeController else { return }
            let signals = raw[WidgetStateLimits.signalStorageKey]?.objectValue ?? raw
            if signals != lastReportedSignals {
                lastReportedSignals = signals
                onStateChange(signals)
            }
        }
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
    public let asyncData: [String: AsyncDataEnvelope]?
    public let onAction: @MainActor (ActionEnvelope) -> Void

    private var onImagePreviewHandler: (@Sendable (URL, String) -> Void)?
    private var iconResolverHandler: (@Sendable (String) -> Image?)?
    private var onStateChangeHandler: (@MainActor ([String: PropValue]) -> Void)?
    private var segmentContainerConfig: IntelligentUISegmentContainer?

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
        asyncData: [String: AsyncDataEnvelope]? = nil,
        initialSavedState: [String: PropValue]? = nil,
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
        self.asyncData = asyncData
        self.onAction = onAction
        _runtime = StateObject(
            wrappedValue: IntelligentUISessionRuntime(
                sandbox: sandbox,
                enabledExtended: enabledExtendedPrimitives,
                initialSavedState: initialSavedState
            )
        )
    }

    /// Observes live persisted `mdx-signals` state snapshots whenever interactive controls update.
    public func onStateChange(_ handler: @escaping @MainActor ([String: PropValue]) -> Void) -> IntelligentUIView {
        var copy = self
        copy.onStateChangeHandler = handler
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

    /// Wraps each non-empty `<MessageBreak />` segment (and single-segment / fallback views)
    /// in a host-defined SwiftUI container (e.g. chat bubble background, corner radius, spacing).
    public func segmentContainer<Container: View>(
        spacing: CGFloat = 8,
        @ViewBuilder _ builder: @escaping @MainActor (_ index: Int, _ content: AnyView) -> Container
    ) -> IntelligentUIView {
        var copy = self
        copy.segmentContainerConfig = IntelligentUISegmentContainer(spacing: spacing, builder)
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
            imageLoader: imageLoader,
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
            config: config,
            segmentContainer: segmentContainerConfig
        )
        .onAppear {
            syncRuntime()
        }
        .onChange(of: payload) { _, _ in
            syncRuntime()
        }
        .onChange(of: asyncData) { _, next in
            if let next {
                runtime.updateAsyncData(next)
            }
        }
        .onChange(of: currentHostContext) { _, next in
            runtime.updateHostContext(next)
        }
    }

    private func syncRuntime() {
        runtime.onAction = onAction
        runtime.onStateChange = onStateChangeHandler
        runtime.apply(
            payload: payload,
            hostContext: currentHostContext,
            asyncDataOverride: asyncData
        )
    }
}
