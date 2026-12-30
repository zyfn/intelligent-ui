import Combine
import Foundation
import IntelligentUICore
import IntelligentUISandbox
#if canImport(UIKit)
import UIKit
#elseif canImport(AppKit)
import AppKit
#endif

private final class ChatControllerCleanupBox: @unchecked Sendable {
    var controller: ProgramSessionController?

    deinit {
        if let controller {
            Task { await controller.unmount() }
        }
    }
}

/// Per-assistant-message runtime owning `ProgramSessionController` + `VirtualNodeStore`.
/// Runs every `UIProgramPayload` through the single unified sandbox with true incremental
/// Tree Diff across streaming generations, live `updateHostContext`, and safe unmount on `deinit`.
@MainActor
public final class ChatMessageRuntime: ObservableObject {
    @Published public private(set) var store = VirtualNodeStore()
    @Published public private(set) var fallbackMarkdown: String = ""

    private let contextId: String
    private let cleanupBox = ChatControllerCleanupBox()
    private var controller: ProgramSessionController? {
        get { cleanupBox.controller }
        set { cleanupBox.controller = newValue }
    }
    private var mountedProgramId: String?
    private var appliedGeneration: Int = -1
    private var inFlightProgramId: String?
    private var inFlightGeneration: Int?
    private var lastHostContext: HostContext?
    private var deliveredActionCount: Int = 0
    private var loadTask: Task<Void, Never>?
    private var onAction: ((ActionEnvelope) -> Void)?

    public init(messageId: String) {
        self.contextId = "iuichat::\(messageId)"
    }

    public func apply(
        payload: UIProgramPayload,
        hostContext: HostContext,
        onAction: @escaping (ActionEnvelope) -> Void
    ) {
        self.onAction = onAction

        let sameProgram = mountedProgramId == payload.programId
        if sameProgram && payload.generation <= appliedGeneration {
            updateHostContext(hostContext)
            return
        }
        if inFlightProgramId == payload.programId && (inFlightGeneration ?? -1) >= payload.generation {
            updateHostContext(hostContext)
            return
        }
        if fallbackMarkdown != payload.fallbackMarkdown { fallbackMarkdown = payload.fallbackMarkdown }

        let enabled = PrimitiveRegistry.defaultEnabledExtendedTags
        let missing = PrimitiveRegistry.missingCapabilities(
            requiredPrimitives: payload.requiredPrimitives,
            enabledExtended: enabled
        )
        if !missing.isEmpty {
            teardown()
            var failed = VirtualNodeStore()
            failed.recordError(
                SandboxError(
                    code: "MISSING_CAPABILITY",
                    message: "Missing required primitives: \(missing.joined(separator: ", "))"
                ),
                fatal: true
            )
            self.store = failed
            self.mountedProgramId = payload.programId
            self.appliedGeneration = payload.generation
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
                contextId: contextId + "::" + UUID().uuidString,
                sandbox: .shared,
                enabledExtended: enabled
            )
            controller = created
            deliveredActionCount = 0
            activeController = created
        }

        inFlightProgramId = payload.programId
        inFlightGeneration = payload.generation
        lastHostContext = hostContext

        loadTask?.cancel()
        loadTask = Task { @MainActor [weak self] in
            guard self?.controller === activeController else { return }
            let nextStore = await activeController.load(payload: payload, hostContext: hostContext)
            guard let self, !Task.isCancelled, self.controller === activeController else { return }
            self.inFlightProgramId = nil
            self.inFlightGeneration = nil
            self.mountedProgramId = payload.programId
            self.appliedGeneration = payload.generation
            self.store = nextStore
            await self.drainActions(from: activeController)
        }
    }

    public func updateHostContext(_ hostContext: HostContext) {
        guard hostContext != lastHostContext else { return }
        lastHostContext = hostContext
        guard let activeController = controller else { return }
        Task { @MainActor [weak self] in
            let nextStore = await activeController.updateHostContext(hostContext)
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainActions(from: activeController)
        }
    }

    public func dispatchCallback(callbackId: Int, args: [PropValue]) {
        guard let activeController = controller else { return }
        Task { @MainActor [weak self] in
            let nextStore = await activeController.dispatchCallback(
                callbackId: callbackId,
                args: args,
                isUserInteraction: true
            )
            guard let self, self.controller === activeController else { return }
            self.store = nextStore
            await self.drainActions(from: activeController)
        }
    }

    public var isMounted: Bool {
        controller != nil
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
        mountedProgramId = nil
        appliedGeneration = -1
        lastHostContext = nil
        inFlightProgramId = nil
        inFlightGeneration = nil
        deliveredActionCount = 0
        if let old = controller {
            controller = nil
            Task { await old.unmount() }
        }
    }

    private func drainActions(from activeController: ProgramSessionController) async {
        let emitted = await activeController.emittedActions
        guard controller === activeController, emitted.count > deliveredActionCount else { return }
        let fresh = Array(emitted[deliveredActionCount...])
        deliveredActionCount = emitted.count
        for action in fresh {
            onAction?(action)
        }
    }
}

public struct ChatLightboxItem: Identifiable, Equatable, Sendable {
    public let id: String
    public let url: URL
    public let alt: String

    public init(url: URL, alt: String) {
        self.id = url.absoluteString
        self.url = url
        self.alt = alt
    }
}

@MainActor
public final class ChatViewModel: ObservableObject {
    @Published public private(set) var health: AgentHealthResponse?
    @Published public private(set) var models: [ModelOption] = []
    @Published public var selectedModelId: String = "demo-stream"
    @Published public private(set) var sessions: [SessionSummary] = []
    @Published public var activeSession: ChatSession? {
        didSet {
            guard oldValue?.id != activeSession?.id else { return }
            heldSource.removeAll()
            let retired = runtimes
            runtimes.removeAll()
            for runtime in retired.values { runtime.teardown() }
        }
    }
    @Published public private(set) var isStreaming: Bool = false
    @Published public private(set) var isLoading: Bool = false
    @Published public var errorMessage: String?
    @Published public var lightboxItem: ChatLightboxItem?
    @Published public var settings: AgentConnectionSettings

    private let api = ChatAPIClient()
    private var runtimes: [String: ChatMessageRuntime] = [:]
    // After the first program arrives, deltas feed only the source sheet.
    // Publishing them would invalidate every visible chat container, even
    // when the compiler intentionally withheld a partial expression.
    private var heldSource: [String: String] = [:]
    private var activeStreamTask: Task<Void, Never>?
    private var turn: UInt64 = 0
    private var selection: UInt64 = 0
    private var lastHostContext = HostContext(theme: .light, breakpoint: .compact, locale: "en-US")
    private var onOpenURL: ((URL) -> Void)?

    public init(settings: AgentConnectionSettings = AgentConnectionSettings()) {
        self.settings = settings
    }

    public var isServerOnline: Bool {
        health?.ok == true
    }

    public var selectedModelLabel: String {
        if let custom = nonEmpty(settings.model) {
            return custom
        }
        return models.first(where: { $0.id == selectedModelId })?.label ?? selectedModelId
    }

    /// Retrieving a row during body evaluation must never publish a new value.
    func presentationRuntime(for messageId: String) -> ChatMessageRuntime {
        if let existing = runtimes[messageId] { return existing }
        let created = ChatMessageRuntime(messageId: messageId)
        runtimes[messageId] = created
        return created
    }

    public func runtime(for message: ChatMessage, hostContext: HostContext) -> ChatMessageRuntime {
        let messageId = message.id
        let runtime = presentationRuntime(for: messageId)
        if let program = message.uiProgram {
            runtime.apply(payload: program, hostContext: hostContext) { [weak self, weak runtime] action in
                guard let self, let runtime, self.runtimes[messageId] === runtime else { return }
                self.handleAction(action, sourceMessageId: messageId, hostContext: self.lastHostContext)
            }
        }
        return runtime
    }

    public func bootstrap(hostContext: HostContext) async {
        lastHostContext = hostContext
        isLoading = true
        defer { isLoading = false }
        do {
            async let loadedHealth = api.health(settings: settings)
            async let loadedModels = api.models(settings: settings)
            async let loadedSessions = api.listSessions(settings: settings)
            let (h, m, s) = try await (loadedHealth, loadedModels, loadedSessions)
            self.health = h
            self.models = m.models
            if !m.models.contains(where: { $0.id == selectedModelId }) {
                self.selectedModelId = m.defaultModelId
            }
            self.sessions = s
            self.errorMessage = nil
        } catch {
            self.health = nil
            self.errorMessage = "Server offline at \(settings.serverURLString) — start with npm run agent."
        }
    }

    public func refreshSessions() async {
        do {
            sessions = try await api.listSessions(settings: settings)
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func newChat() {
        selection &+= 1
        isLoading = false
        stopStreaming()
        activeSession = nil
        errorMessage = nil
    }

    public func selectSession(id: String, hostContext: HostContext) async {
        guard !isStreaming else { return }
        selection &+= 1
        let request = selection
        lastHostContext = hostContext
        isLoading = true
        defer { if selection == request { isLoading = false } }
        do {
            let loaded = try await api.fetchSession(settings: settings, id: id)
            guard selection == request, !Task.isCancelled else { return }
            activeSession = loaded
            if let modelId = loaded.modelId, !modelId.isEmpty {
                selectedModelId = modelId
            }
            errorMessage = nil
        } catch {
            guard selection == request else { return }
            errorMessage = error.localizedDescription
        }
    }

    public func deleteSession(id: String) async {
        do {
            try await api.deleteSession(settings: settings, id: id)
            sessions.removeAll { $0.id == id }
            if activeSession?.id == id {
                stopStreaming()
                activeSession = nil
            }
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }

    public func stopStreaming() {
        guard isStreaming else { return }
        turn &+= 1
        activeStreamTask?.cancel()
        activeStreamTask = nil
        isStreaming = false
        settleInterruptedReply()
    }

    private func settleInterruptedReply() {
        guard var session = activeSession, let idx = session.messages.indices.last,
              !session.messages[idx].isUser, session.messages[idx].isStreaming else { return }
        var message = session.messages[idx]
        let raw = message.content + (heldSource.removeValue(forKey: message.id) ?? "")
        message.content = ChatStreamPreview.prefix(raw)
        message.isStreaming = false
        message.statusText = nil
        if message.uiProgram == nil && message.content.isEmpty && message.toolEvents.isEmpty {
            session.messages.remove(at: idx)
        } else {
            session.messages[idx] = message
        }
        activeSession = session
    }

    public func updateHostContext(_ hostContext: HostContext) {
        lastHostContext = hostContext
        for runtime in runtimes.values {
            runtime.updateHostContext(hostContext)
        }
    }

    public func send(
        prompt rawPrompt: String,
        context explicitContext: [String: PropValue]? = nil,
        hostContext: HostContext,
        onOpenURL: ((URL) -> Void)? = nil
    ) {
        let prompt = rawPrompt.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty, !isStreaming else { return }
        selection &+= 1
        isLoading = false
        turn &+= 1
        let currentTurn = turn
        self.lastHostContext = hostContext
        if let onOpenURL { self.onOpenURL = onOpenURL }

        errorMessage = nil
        isStreaming = true

        let settingsSnapshot = settings
        let chosenModel = selectedModelId
        let resolvedContext: [String: PropValue]? = (explicitContext?.isEmpty == false) ? explicitContext : nil

        activeStreamTask?.cancel()
        activeStreamTask = Task { @MainActor [weak self] in
            guard let self, self.turn == currentTurn else { return }
            defer {
                if self.turn == currentTurn {
                    self.isStreaming = false
                    self.activeStreamTask = nil
                }
            }

            do {
                let targetSession: ChatSession
                if let existing = self.activeSession {
                    targetSession = existing
                } else {
                    let created = try await self.api.createSession(
                        settings: settingsSnapshot,
                        modelId: chosenModel
                    )
                    guard self.turn == currentTurn, !Task.isCancelled else { return }
                    self.activeSession = created
                    self.upsertSummary(created.summary)
                    targetSession = created
                }

                let userMessage = ChatMessage(role: "user", content: prompt)
                let pendingAssistantId = "pending-\(UUID().uuidString)"
                let assistantPlaceholder = ChatMessage(
                    id: pendingAssistantId,
                    role: "assistant",
                    content: "",
                    isStreaming: true
                )
                self.activeSession?.messages.append(contentsOf: [userMessage, assistantPlaceholder])
                var activeAssistantId = pendingAssistantId

                try await self.api.streamMessage(
                    settings: settingsSnapshot,
                    sessionId: targetSession.id,
                    content: prompt,
                    modelId: chosenModel,
                    context: resolvedContext
                ) { [weak self] event in
                    guard let self, self.turn == currentTurn, self.activeSession?.id == targetSession.id else { return }
                    self.applyStreamEvent(
                        event,
                        activeAssistantId: &activeAssistantId,
                        hostContext: self.lastHostContext
                    )
                }

                // Refresh session list & latest persisted metadata cleanly
                if self.turn == currentTurn, let updated = try? await self.api.listSessions(settings: settingsSnapshot),
                   self.turn == currentTurn {
                    self.sessions = updated
                }
            } catch is CancellationError {
                return
            } catch {
                guard self.turn == currentTurn else { return }
                self.errorMessage = error.localizedDescription
                self.settleInterruptedReply()
            }
        }
    }

    public func handleAction(
        _ action: ActionEnvelope,
        sourceMessageId: String? = nil,
        hostContext: HostContext,
        openURL: ((URL) -> Void)? = nil
    ) {
        if let sourceMessageId, activeSession?.messages.contains(where: { $0.id == sourceMessageId }) != true { return }
        if let openURL { self.onOpenURL = openURL }
        switch action.standardAction {
        case let .openURL(raw):
            if let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                (openURL ?? onOpenURL)?(url)
            }
        case let .openCitation(_, rawUrl):
            if let raw = rawUrl,
               let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                (openURL ?? onOpenURL)?(url)
            }
        case let .continueConversation(message, context):
            send(
                prompt: message,
                context: context,
                hostContext: hostContext,
                onOpenURL: openURL ?? onOpenURL
            )
        case let .openImageLightbox(src, alt, _):
            if ActionValidator.isAllowedActionURL(src),
               let url = src.hasPrefix("/")
                ? URL(string: src, relativeTo: settings.resolvedBaseURL)?.absoluteURL
                : URL(string: src) {
                lightboxItem = ChatLightboxItem(url: url, alt: alt ?? "")
            }
        case let .copyText(text):
            copyToClipboard(text)
        default:
            break
        }
    }

    public func copyToClipboard(_ text: String) {
        #if canImport(UIKit)
        UIPasteboard.general.string = text
        #elseif canImport(AppKit)
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
        #endif
    }

    private func applyStreamEvent(
        _ event: ChatStreamEvent,
        activeAssistantId: inout String,
        hostContext: HostContext
    ) {
        guard var session = activeSession else { return }
        guard let idx = session.messages.firstIndex(where: { $0.id == activeAssistantId }) else { return }

        switch event {
        case let .session(header):
            session.title = header.title
            session.updatedAt = header.updatedAt
            if let m = header.modelId { session.modelId = m }
            activeSession = session
            upsertSummary(header)

        case let .toolStart(toolId, name, summary):
            if let existingIdx = session.messages[idx].toolEvents.firstIndex(where: { $0.id == toolId }) {
                session.messages[idx].toolEvents[existingIdx].summary = summary
                session.messages[idx].toolEvents[existingIdx].isRunning = true
            } else {
                session.messages[idx].toolEvents.append(
                    ToolEventRecord(id: toolId, name: name, summary: summary, ok: nil, isRunning: true)
                )
            }
            activeSession = session

        case let .toolEnd(toolId, name, ok, summary):
            if let existingIdx = session.messages[idx].toolEvents.firstIndex(where: { $0.id == toolId }) {
                session.messages[idx].toolEvents[existingIdx].ok = ok
                session.messages[idx].toolEvents[existingIdx].summary = summary
                session.messages[idx].toolEvents[existingIdx].isRunning = false
            } else {
                session.messages[idx].toolEvents.append(
                    ToolEventRecord(id: toolId, name: name, summary: summary, ok: ok, isRunning: false)
                )
            }
            activeSession = session

        case let .status(text):
            session.messages[idx].statusText = text
            activeSession = session

        case let .textDelta(delta):
            if session.messages[idx].uiProgram != nil {
                heldSource[activeAssistantId, default: ""] += delta
                return
            }
            session.messages[idx].content += delta
            activeSession = session

        case let .uiProgram(serverMessageId, program):
            if let displayed = session.messages[idx].uiProgram,
               displayed.programId == program.programId, displayed.generation > program.generation { return }
            if let serverMessageId, !serverMessageId.isEmpty, activeAssistantId != serverMessageId {
                rekeyRuntime(from: activeAssistantId, to: serverMessageId)
                let old = session.messages[idx]
                session.messages[idx] = ChatMessage(
                    id: serverMessageId,
                    role: old.role,
                    content: old.content,
                    createdAt: old.createdAt,
                    uiProgram: program,
                    toolEvents: old.toolEvents,
                    statusText: nil,
                    isStreaming: old.isStreaming,
                    mode: old.mode
                )
                activeAssistantId = serverMessageId
            } else {
                session.messages[idx].uiProgram = program
                session.messages[idx].statusText = nil
            }
            activeSession = session
            _ = runtime(for: session.messages[idx], hostContext: hostContext)

        case let .done(_, serverMessageId, content, uiProgram, toolEvents, mode):
            let buffered = heldSource.removeValue(forKey: activeAssistantId) ?? ""
            let finalContent = content.flatMap { $0.isEmpty ? nil : $0 }
                ?? (session.messages[idx].content + buffered)
            if let serverMessageId, !serverMessageId.isEmpty, activeAssistantId != serverMessageId {
                rekeyRuntime(from: activeAssistantId, to: serverMessageId)
                let old = session.messages[idx]
                session.messages[idx] = ChatMessage(
                    id: serverMessageId,
                    role: old.role,
                    content: finalContent,
                    createdAt: old.createdAt,
                    uiProgram: uiProgram,
                    toolEvents: toolEvents ?? old.toolEvents,
                    statusText: nil,
                    isStreaming: false,
                    mode: mode ?? old.mode
                )
                activeAssistantId = serverMessageId
            } else {
                session.messages[idx].content = finalContent
                session.messages[idx].uiProgram = uiProgram
                if let toolEvents, !toolEvents.isEmpty { session.messages[idx].toolEvents = toolEvents }
                session.messages[idx].mode = mode ?? session.messages[idx].mode
                session.messages[idx].statusText = nil
                session.messages[idx].isStreaming = false
            }
            activeSession = session
            if session.messages[idx].uiProgram != nil {
                _ = runtime(for: session.messages[idx], hostContext: hostContext)
            } else {
                runtimes.removeValue(forKey: session.messages[idx].id)?.teardown()
            }
            upsertSummary(session.summary)

        case let .error(message):
            errorMessage = message
            settleInterruptedReply()
        }
    }

    private func rekeyRuntime(from oldId: String, to newId: String) {
        if oldId != newId, let pending = heldSource.removeValue(forKey: oldId) { heldSource[newId] = pending }
        guard oldId != newId, let existing = runtimes.removeValue(forKey: oldId) else { return }
        runtimes[newId] = existing
    }

    private func upsertSummary(_ summary: SessionSummary) {
        sessions.removeAll { $0.id == summary.id }
        sessions.insert(summary, at: 0)
        sessions.sort { $0.updatedAt > $1.updatedAt }
    }

    private func nonEmpty(_ value: String) -> String? {
        let trimmed = value.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? nil : trimmed
    }
}
