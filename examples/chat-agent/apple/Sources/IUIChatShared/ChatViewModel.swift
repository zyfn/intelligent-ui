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
/// Supports zero-flicker synchronous `.staticOps` restoration, stateful interactive streaming,
/// live `updateHostContext`, and safe unmount on `deinit`.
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
        self.fallbackMarkdown = payload.fallbackMarkdown

        let sameProgram = mountedProgramId == payload.programId
        if sameProgram && payload.generation <= appliedGeneration {
            updateHostContext(hostContext)
            return
        }
        if inFlightProgramId == payload.programId && inFlightGeneration == payload.generation {
            updateHostContext(hostContext)
            return
        }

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

        switch payload.body {
        case let .staticOps(ops):
            teardown()
            var next = VirtualNodeStore()
            next.apply(ops, generation: payload.generation)
            self.store = next
            self.mountedProgramId = payload.programId
            self.appliedGeneration = payload.generation
            self.lastHostContext = hostContext

        case .interactive:
            if !sameProgram && inFlightProgramId != payload.programId {
                teardown()
            }
            let activeController: ProgramSessionController
            if let existing = controller {
                activeController = existing
            } else {
                let created = ProgramSessionController(
                    contextId: contextId,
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
                let nextStore = await activeController.load(payload: payload, hostContext: hostContext)
                guard let self, !Task.isCancelled else { return }
                self.inFlightProgramId = nil
                self.inFlightGeneration = nil
                self.mountedProgramId = payload.programId
                self.appliedGeneration = payload.generation
                self.store = nextStore
                await self.drainActions(from: activeController)
            }
        }
    }

    public func updateHostContext(_ hostContext: HostContext) {
        guard hostContext != lastHostContext else { return }
        lastHostContext = hostContext
        guard let activeController = controller else { return }
        Task { @MainActor [weak self] in
            let nextStore = await activeController.updateHostContext(hostContext)
            guard let self else { return }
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
            guard let self else { return }
            self.store = nextStore
            await self.drainActions(from: activeController)
        }
    }

    public var isInteractiveActive: Bool {
        controller != nil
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
        guard emitted.count > deliveredActionCount else { return }
        let fresh = Array(emitted[deliveredActionCount...])
        deliveredActionCount = emitted.count
        for action in fresh {
            onAction?(action)
        }
    }
}

@MainActor
public final class ChatViewModel: ObservableObject {
    @Published public private(set) var health: AgentHealthResponse?
    @Published public private(set) var models: [ModelOption] = []
    @Published public var selectedModelId: String = "demo-stream"
    @Published public private(set) var sessions: [SessionSummary] = []
    @Published public var activeSession: ChatSession?
    @Published public private(set) var isStreaming: Bool = false
    @Published public private(set) var isLoading: Bool = false
    @Published public var errorMessage: String?
    @Published public var settings: AgentConnectionSettings

    private let api = ChatAPIClient()
    private var runtimes: [String: ChatMessageRuntime] = [:]
    private var activeStreamTask: Task<Void, Never>?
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

    public func runtime(for message: ChatMessage, hostContext: HostContext) -> ChatMessageRuntime {
        let messageId = message.id
        if let existing = runtimes[messageId] {
            if let program = message.uiProgram {
                existing.apply(payload: program, hostContext: hostContext) { [weak self] action in
                    guard let self else { return }
                    self.handleAction(action, sourceMessageId: messageId, hostContext: self.lastHostContext)
                }
            }
            return existing
        }
        let created = ChatMessageRuntime(messageId: messageId)
        runtimes[messageId] = created
        if let program = message.uiProgram {
            created.apply(payload: program, hostContext: hostContext) { [weak self] action in
                guard let self else { return }
                self.handleAction(action, sourceMessageId: messageId, hostContext: self.lastHostContext)
            }
        }
        return created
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
        stopStreaming()
        activeSession = nil
        errorMessage = nil
    }

    public func selectSession(id: String, hostContext: HostContext) async {
        guard !isStreaming else { return }
        lastHostContext = hostContext
        isLoading = true
        defer { isLoading = false }
        do {
            let loaded = try await api.fetchSession(settings: settings, id: id)
            preloadStaticRuntimes(for: loaded, hostContext: hostContext)
            activeSession = loaded
            if let modelId = loaded.modelId, !modelId.isEmpty {
                selectedModelId = modelId
            }
            errorMessage = nil
        } catch {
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
        activeStreamTask?.cancel()
        activeStreamTask = nil
        isStreaming = false
        if let idx = activeSession?.messages.indices.last, activeSession?.messages[idx].isUser == false {
            activeSession?.messages[idx].isStreaming = false
            activeSession?.messages[idx].statusText = nil
        }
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
        self.lastHostContext = hostContext
        if let onOpenURL { self.onOpenURL = onOpenURL }

        errorMessage = nil
        isStreaming = true

        let settingsSnapshot = settings
        let chosenModel = selectedModelId
        let fallbackRuntime = (explicitContext == nil) ? latestInteractiveRuntime() : nil

        activeStreamTask?.cancel()
        activeStreamTask = Task { @MainActor [weak self] in
            guard let self else { return }
            defer { self.isStreaming = false }

            do {
                let resolvedContext: [String: PropValue]?
                if let explicitContext, !explicitContext.isEmpty {
                    resolvedContext = explicitContext
                } else if let fallbackRuntime {
                    let snapshot = await fallbackRuntime.exportStateSnapshot()
                    resolvedContext = snapshot.isEmpty ? nil : snapshot
                } else {
                    resolvedContext = nil
                }

                let targetSession: ChatSession
                if let existing = self.activeSession {
                    targetSession = existing
                } else {
                    let created = try await self.api.createSession(
                        settings: settingsSnapshot,
                        modelId: chosenModel
                    )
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
                    guard let self else { return }
                    self.applyStreamEvent(
                        event,
                        activeAssistantId: &activeAssistantId,
                        hostContext: hostContext
                    )
                }

                // Refresh session list & latest persisted metadata cleanly
                if let updated = try? await self.api.listSessions(settings: settingsSnapshot) {
                    self.sessions = updated
                }
            } catch is CancellationError {
                if let sid = self.activeSession?.id,
                   let reloaded = try? await self.api.fetchSession(settings: settingsSnapshot, id: sid) {
                    self.preloadStaticRuntimes(for: reloaded, hostContext: hostContext)
                    self.activeSession = reloaded
                    self.upsertSummary(reloaded.summary)
                }
            } catch {
                self.errorMessage = error.localizedDescription
                if let idx = self.activeSession?.messages.indices.last,
                   self.activeSession?.messages[idx].isUser == false {
                    self.activeSession?.messages[idx].isStreaming = false
                    self.activeSession?.messages[idx].statusText = nil
                }
            }
        }
    }

    public func handleAction(
        _ action: ActionEnvelope,
        sourceMessageId: String? = nil,
        hostContext: HostContext,
        openURL: ((URL) -> Void)? = nil
    ) {
        if let openURL { self.onOpenURL = openURL }
        let payload = action.payload ?? [:]
        switch action.type {
        case "open_url":
            if let raw = payload["url"]?.stringValue,
               let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                (openURL ?? onOpenURL)?(url)
            }
        case "open_citation":
            if let raw = payload["url"]?.stringValue,
               let url = URL(string: raw),
               let scheme = url.scheme?.lowercased(),
               scheme == "http" || scheme == "https" {
                (openURL ?? onOpenURL)?(url)
            }
        case "continue_conversation":
            let text = payload["text"]?.stringValue
                ?? payload["message"]?.stringValue
                ?? payload["prompt"]?.stringValue
                ?? payload["label"]?.stringValue
                ?? ""
            let cleaned = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !cleaned.isEmpty else { return }

            var resolvedContext: [String: PropValue] = [:]
            if let explicitObj = payload["context"]?.objectValue {
                resolvedContext = explicitObj
            } else {
                let extra = payload.filter { !["text", "message", "prompt", "label", "context"].contains($0.key) }
                if !extra.isEmpty {
                    resolvedContext = extra
                }
            }

            if resolvedContext.isEmpty,
               let runtime = sourceMessageId.flatMap({ runtimes[$0] }) ?? latestInteractiveRuntime(),
               runtime.isInteractiveActive {
                let urlHandler = openURL ?? onOpenURL
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    let snapshot = await runtime.exportStateSnapshot()
                    self.send(
                        prompt: cleaned,
                        context: snapshot.isEmpty ? nil : snapshot,
                        hostContext: hostContext,
                        onOpenURL: urlHandler
                    )
                }
                return
            }

            send(
                prompt: cleaned,
                context: resolvedContext.isEmpty ? nil : resolvedContext,
                hostContext: hostContext,
                onOpenURL: openURL ?? onOpenURL
            )
        case "copy", "copy_text":
            if let text = payload["text"]?.stringValue, !text.isEmpty {
                copyToClipboard(text)
            }
        default:
            break
        }
    }

    private func latestInteractiveRuntime() -> ChatMessageRuntime? {
        guard let messages = activeSession?.messages else { return nil }
        for msg in messages.reversed() where !msg.isUser {
            if let rt = runtimes[msg.id], rt.isInteractiveActive {
                return rt
            }
        }
        return nil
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
        let idx = session.messages.firstIndex(where: { $0.id == activeAssistantId }) ?? (session.messages.count - 1)
        guard session.messages.indices.contains(idx) else { return }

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
            session.messages[idx].content += delta
            activeSession = session

        case let .uiProgram(serverMessageId, program):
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
            let rt = runtime(for: session.messages[idx], hostContext: hostContext)
            let msgId = session.messages[idx].id
            rt.apply(payload: program, hostContext: hostContext) { [weak self] action in
                guard let self else { return }
                self.handleAction(action, sourceMessageId: msgId, hostContext: self.lastHostContext)
            }

        case let .done(_, serverMessageId, content, uiProgram, toolEvents, mode):
            if let serverMessageId, !serverMessageId.isEmpty, activeAssistantId != serverMessageId {
                rekeyRuntime(from: activeAssistantId, to: serverMessageId)
                let old = session.messages[idx]
                session.messages[idx] = ChatMessage(
                    id: serverMessageId,
                    role: old.role,
                    content: (content?.isEmpty == false ? content! : old.content),
                    createdAt: old.createdAt,
                    uiProgram: uiProgram ?? old.uiProgram,
                    toolEvents: toolEvents ?? old.toolEvents,
                    statusText: nil,
                    isStreaming: false,
                    mode: mode ?? old.mode
                )
                activeAssistantId = serverMessageId
            } else {
                if let content, !content.isEmpty { session.messages[idx].content = content }
                if let uiProgram { session.messages[idx].uiProgram = uiProgram }
                if let toolEvents, !toolEvents.isEmpty { session.messages[idx].toolEvents = toolEvents }
                session.messages[idx].mode = mode ?? session.messages[idx].mode
                session.messages[idx].statusText = nil
                session.messages[idx].isStreaming = false
            }
            activeSession = session
            if let finalProgram = session.messages[idx].uiProgram {
                let rt = runtime(for: session.messages[idx], hostContext: hostContext)
                let msgId = session.messages[idx].id
                rt.apply(payload: finalProgram, hostContext: hostContext) { [weak self] action in
                    guard let self else { return }
                    self.handleAction(action, sourceMessageId: msgId, hostContext: self.lastHostContext)
                }
            }
            upsertSummary(session.summary)

        case let .error(message):
            errorMessage = message
            session.messages[idx].isStreaming = false
            session.messages[idx].statusText = nil
            activeSession = session
        }
    }

    private func preloadStaticRuntimes(for session: ChatSession, hostContext: HostContext) {
        for msg in session.messages where !msg.isUser {
            if let program = msg.uiProgram {
                let rt = runtime(for: msg, hostContext: hostContext)
                let msgId = msg.id
                rt.apply(payload: program, hostContext: hostContext) { [weak self] action in
                    guard let self else { return }
                    self.handleAction(action, sourceMessageId: msgId, hostContext: self.lastHostContext)
                }
            }
        }
    }

    private func rekeyRuntime(from oldId: String, to newId: String) {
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
