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
                updateSessionList(created)
            }
            guard let id = active?.id else { return false }
            let presentation = Self.currentPresentation()
            try await api.sendMessage(sessionID: id, content: text, context: context, presentation: presentation) { [self] event in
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
                            active?.messages[index].uiProgram = Self.mergeStreamingProgram(existing: existing, incoming: program)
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
            if let id = active?.id, let reloaded = try? await api.session(id: id) {
                active = reloaded
                updateSessionList(reloaded)
            }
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

    func handle(_ action: ActionEnvelope, sourceMessage: ChatMessage? = nil) {
        handle(action, sourceMessage: sourceMessage, depth: 0)
    }

    private func handle(_ action: ActionEnvelope, sourceMessage: ChatMessage?, depth: Int) {
        guard depth <= ActionValidator.maxFallbackDepth else { return }
        switch action.standardAction {
        case let .issueNewTurn(message, context):
            Task { _ = await send(message, context: context) }
        case let .openURL(raw):
            open(raw)
        case let .openImageLightbox(src, _, _):
            open(src)
        case let .copy(text):
            UIPasteboard.general.string = text
        case let .share(title, text, rawURL):
            var items: [Any] = []
            if let title, !title.isEmpty { items.append(title) }
            if let text, !text.isEmpty { items.append(text) }
            if let rawURL, ActionValidator.isAllowedActionURL(rawURL),
               let url = URL(string: rawURL, relativeTo: baseURL)?.absoluteURL,
               let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) {
                items.append(url)
            }
            if !items.isEmpty, presentShareSheet(items: items) {
                return
            }
            if let fallback = action.fallbackAction { handle(fallback, sourceMessage: sourceMessage, depth: depth + 1) }
        case let .custom(type, payload) where type == "open_citation":
            if let raw = payload?["url"]?.stringValue {
                open(raw)
                return
            }
            if let indexStr = payload?["ref"]?.stringValue ?? payload?["index"]?.stringValue,
               let target = Int(indexStr.split(separator: ",").first ?? ""),
               let cited = resolveCitationURL(index: target, in: sourceMessage) {
                open(cited)
                return
            }
            if let fallback = action.fallbackAction { handle(fallback, sourceMessage: sourceMessage, depth: depth + 1) }
        default:
            if let fallback = action.fallbackAction { handle(fallback, sourceMessage: sourceMessage, depth: depth + 1) }
        }
    }

    private static func currentPresentation() -> ChatPresentation {
        let windowScene = UIApplication.shared.connectedScenes
            .compactMap { $0 as? UIWindowScene }
            .first { $0.activationState == .foregroundActive }
            ?? UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        let screenWidth = Double(windowScene?.screen.bounds.width ?? 390)
        let contentWidth = min(1600, max(240, screenWidth - 58))
        let bodyFont = Double(UIFont.preferredFont(forTextStyle: .body).pointSize)
        let secondaryFont = Double(UIFont.preferredFont(forTextStyle: .subheadline).pointSize)
        return ChatPresentation(
            contentWidth: contentWidth.rounded(),
            bodyFontSize: min(40, max(12, bodyFont)),
            secondaryFontSize: min(40, max(12, secondaryFont))
        )
    }

    private static func mergeStreamingProgram(existing: UIProgramPayload?, incoming: UIProgramPayload) -> UIProgramPayload {
        guard let existing, existing.programId == incoming.programId else { return incoming }
        let mergedDefs: [String: String]? = {
            if existing.definitions == nil && incoming.definitions == nil { return nil }
            var merged = existing.definitions ?? [:]
            if let next = incoming.definitions {
                for (k, v) in next { merged[k] = v }
            }
            return merged
        }()
        let mergedResults: [String: ComponentResultEnvelope]? = {
            if existing.componentResults == nil && incoming.componentResults == nil { return nil }
            var merged = existing.componentResults ?? [:]
            if let next = incoming.componentResults {
                for (k, v) in next {
                    // Never downgrade an already-resolved or failed entry back to pending during streaming.
                    if case .pending = v, let existingResult = merged[k], existingResult != .pending { continue }
                    merged[k] = v
                }
            }
            return merged
        }()
        return UIProgramPayload(
            version: incoming.version,
            programId: incoming.programId,
            generation: incoming.generation,
            code: incoming.code,
            definitions: mergedDefs,
            componentResults: mergedResults,
            requiredPrimitives: incoming.requiredPrimitives ?? existing.requiredPrimitives,
            fallbackMarkdown: incoming.fallbackMarkdown.isEmpty ? existing.fallbackMarkdown : incoming.fallbackMarkdown
        )
    }

    private func presentShareSheet(items: [Any]) -> Bool {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        guard let root = scenes.flatMap(\.windows).first(where: \.isKeyWindow)?.rootViewController else {
            return false
        }
        var presenter = root
        while let presented = presenter.presentedViewController { presenter = presented }
        let controller = UIActivityViewController(activityItems: items, applicationActivities: nil)
        if let popover = controller.popoverPresentationController {
            popover.sourceView = presenter.view
            popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
            popover.permittedArrowDirections = []
        }
        presenter.present(controller, animated: true)
        return true
    }

    private func resolveCitationURL(index: Int, in sourceMessage: ChatMessage?) -> String? {
        guard index >= 1 else { return nil }
        let candidates: [ChatMessage] = if let sourceMessage {
            [sourceMessage]
        } else {
            (active?.messages ?? []).reversed().filter { $0.role == "assistant" }
        }
        let pattern = #"https?://[^\s)\]>"]+"#
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return nil }
        for message in candidates {
            let text = message.uiProgram?.fallbackMarkdown.isEmpty == false
                ? (message.uiProgram?.fallbackMarkdown ?? message.content)
                : message.content
            let ns = text as NSString
            let matches = regex.matches(in: text, range: NSRange(location: 0, length: ns.length))
            var unique: [String] = []
            for m in matches {
                let candidate = ns.substring(with: m.range)
                if !unique.contains(candidate) { unique.append(candidate) }
            }
            if index <= unique.count {
                return unique[index - 1]
            }
        }
        return nil
    }

    private func open(_ raw: String) {
        guard ActionValidator.isAllowedActionURL(raw),
              let url = URL(string: raw, relativeTo: baseURL)?.absoluteURL,
              let scheme = url.scheme?.lowercased(), ["http", "https"].contains(scheme) else { return }
        UIApplication.shared.open(url)
    }
}
