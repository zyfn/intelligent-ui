import Foundation
import Combine
import IntelligentUI
import UIKit

@MainActor
final class ChatViewModel: ObservableObject {
    @Published var sessions: [ChatSession] = []
    @Published var active: ChatSession?
    @Published var modelCatalog: ChatModelCatalog?
    @Published private(set) var pendingModelID: String?
    @Published private(set) var isLoadingSession = false
    @Published private var preferredModelID: String?
    var isChangingModel: Bool { pendingModelID != nil }
    var isBusy: Bool { isStreaming || isChangingModel || isLoadingSession }
    var selectedModelID: String {
        if let pendingModelID { return pendingModelID }
        if let active { return active.modelId ?? modelCatalog?.defaultModelId ?? "" }
        if let preferredModelID,
           modelCatalog == nil || modelCatalog?.models.contains(where: { $0.id == preferredModelID && $0.configured }) == true {
            return preferredModelID
        }
        return modelCatalog?.defaultModelId ?? ""
    }
    @Published var isStreaming = false
    @Published var error: String?
    private let api: ChatAPIClient
    var baseURL: URL? { api.baseURL }

    init(api: ChatAPIClient = ChatAPIClient()) {
        self.api = api
        preferredModelID = UserDefaults.standard.string(forKey: "chat.preferredModelID")
    }

    func refresh() async {
        do {
            async let loadedSessions = api.listSessions()
            async let loadedModels = api.models()
            (sessions, modelCatalog) = try await (loadedSessions, loadedModels)
        }
        catch { self.error = error.localizedDescription }
    }

    func newChat() async {
        guard !isBusy else { return }
        active = nil
        error = nil
    }

    func select(_ session: ChatSession) async {
        guard !isBusy else { return }
        isLoadingSession = true
        defer { isLoadingSession = false }
        do {
            active = try await api.session(id: session.id)
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    func selectModel(_ modelId: String) async {
        guard !isBusy, modelId != selectedModelID,
              modelCatalog?.models.contains(where: { $0.id == modelId && $0.configured }) == true else { return }
        guard let id = active?.id else {
            rememberModel(modelId)
            error = nil
            return
        }
        pendingModelID = modelId
        defer { pendingModelID = nil }
        do {
            active = try await api.selectModel(sessionID: id, modelId: modelId)
            rememberModel(modelId)
            if let active { updateSessionList(active) }
            error = nil
        } catch { self.error = error.localizedDescription }
    }

    func send(_ supplied: String, context: [String: PropValue]? = nil) async -> Bool {
        let text = supplied.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, !isBusy else { return false }
        let modelID = selectedModelID
        isStreaming = true
        error = nil
        defer { isStreaming = false }
        do {
            if active == nil {
                var created = try await api.createSession()
                if !modelID.isEmpty, modelID != (created.modelId ?? modelCatalog?.defaultModelId) {
                    created = try await api.selectModel(sessionID: created.id, modelId: modelID)
                }
                active = created
            }
            guard let id = active?.id else { return false }
            try await api.sendMessage(sessionID: id, content: text, context: context) { [self] event in
                switch event.type {
                case "start":
                    if let user = event.user, let assistant = event.assistant { active?.messages.append(contentsOf: [user, assistant]) }
                case "delta":
                    if let text = event.text, let index = active?.messages.indices.last { active?.messages[index].content += text }
                case "ui_program":
                    if let program = event.uiProgram, let index = active?.messages.indices.last,
                       active?.messages[index].role == "assistant" {
                        let existing = active?.messages[index].uiProgram
                        if existing?.programId != program.programId || program.generation >= (existing?.generation ?? -1) {
                            active?.messages[index].uiProgram = program
                        }
                    }
                case "done":
                    if let session = event.session { active = session; updateSessionList(session) }
                default: break
                }
            }
            return true
        } catch {
            self.error = error.localizedDescription
            if let id = active?.id, let reloaded = try? await api.session(id: id) { active = reloaded }
            return false
        }
    }

    private func rememberModel(_ modelID: String) {
        preferredModelID = modelID
        UserDefaults.standard.set(modelID, forKey: "chat.preferredModelID")
    }

    private func updateSessionList(_ session: ChatSession) {
        sessions.removeAll { $0.id == session.id }
        sessions.append(session)
        sessions.sort { $0.updatedAt > $1.updatedAt }
    }

    func handle(_ action: ActionEnvelope) {
        switch action.standardAction {
        case let .issueNewTurn(message, context):
            Task { _ = await send(message, context: context) }
        case let .openURL(raw):
            open(raw)
        case let .openImageLightbox(src, _, _):
            open(src)
        case let .copy(text):
            UIPasteboard.general.string = text
        case let .custom(type, payload) where type == "open_citation":
            if let raw = payload?["url"]?.stringValue { open(raw) }
        default:
            if let fallback = action.fallbackAction { handle(fallback) }
        }
    }

    private func open(_ raw: String) {
        guard ActionValidator.isAllowedActionURL(raw),
              let url = URL(string: raw, relativeTo: baseURL)?.absoluteURL,
              let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) else { return }
        UIApplication.shared.open(url)
    }
}
