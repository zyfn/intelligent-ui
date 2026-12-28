import Foundation
import IntelligentUICore

public enum ChatAPIError: Error, LocalizedError, Sendable {
    case invalidServerURL
    case badStatus(Int, String)
    case serverError(String)
    case unexpectedEOF

    public var errorDescription: String? {
        switch self {
        case .invalidServerURL:
            return "Invalid server URL. Set a valid http:// or https:// address in Settings."
        case let .badStatus(code, message):
            return message.isEmpty ? "Server returned HTTP \(code)." : message
        case let .serverError(message):
            return message
        case .unexpectedEOF:
            return "Connection ended before completion."
        }
    }
}

public struct ChatAPIClient: Sendable {
    private struct SessionsEnvelope: Decodable { let sessions: [SessionSummary] }
    private struct SessionEnvelope: Decodable { let session: ChatSession }
    private struct CreateSessionBody: Encodable {
        let modelId: String?
        let title: String?
    }
    private struct SendMessageBody: Encodable {
        let content: String
        let modelId: String?
        let apiKey: String?
        let baseUrl: String?
        let model: String?
        let context: [String: PropValue]?
    }
    private struct ErrorEnvelope: Decodable { let error: String }
    private struct RawSSEEvent: Decodable {
        let type: String
        let session: SessionSummary?
        let toolId: String?
        let name: String?
        let ok: Bool?
        let summary: String?
        let text: String?
        let delta: String?
        let sessionId: String?
        let messageId: String?
        let content: String?
        let uiProgram: UIProgramPayload?
        let toolEvents: [ToolEventRecord]?
        let mode: String?
        let message: String?
    }

    public init() {}

    public func health(settings: AgentConnectionSettings) async throws -> AgentHealthResponse {
        let req = try makeRequest(settings: settings, path: "api/health", timeout: 3.0)
        return try await decodeResponse(AgentHealthResponse.self, request: req)
    }

    public func models(settings: AgentConnectionSettings) async throws -> ModelCatalogResponse {
        let req = try makeRequest(settings: settings, path: "api/models", timeout: 5.0)
        return try await decodeResponse(ModelCatalogResponse.self, request: req)
    }

    public func listSessions(settings: AgentConnectionSettings) async throws -> [SessionSummary] {
        let req = try makeRequest(settings: settings, path: "api/sessions", timeout: 5.0)
        return try await decodeResponse(SessionsEnvelope.self, request: req).sessions
    }

    public func createSession(
        settings: AgentConnectionSettings,
        modelId: String? = nil,
        title: String? = nil
    ) async throws -> ChatSession {
        var req = try makeRequest(settings: settings, path: "api/sessions", method: "POST", timeout: 10.0)
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(CreateSessionBody(modelId: modelId, title: title))
        return try await decodeResponse(SessionEnvelope.self, request: req).session
    }

    public func fetchSession(settings: AgentConnectionSettings, id: String) async throws -> ChatSession {
        let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(settings: settings, path: "api/sessions/\(encoded)", timeout: 10.0)
        return try await decodeResponse(SessionEnvelope.self, request: req).session
    }

    public func deleteSession(settings: AgentConnectionSettings, id: String) async throws {
        let encoded = id.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? id
        let req = try makeRequest(settings: settings, path: "api/sessions/\(encoded)", method: "DELETE", timeout: 10.0)
        let (data, response) = try await URLSession.shared.data(for: req)
        try validateHTTP(response: response, data: data)
    }

    public func streamMessage(
        settings: AgentConnectionSettings,
        sessionId: String,
        content: String,
        modelId: String?,
        context: [String: PropValue]? = nil,
        onEvent: @escaping @Sendable @MainActor (ChatStreamEvent) -> Void
    ) async throws {
        let encoded = sessionId.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? sessionId
        var req = try makeRequest(
            settings: settings,
            path: "api/sessions/\(encoded)/messages",
            method: "POST",
            timeout: 180.0
        )
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue("text/event-stream", forHTTPHeaderField: "Accept")

        let trimmedKey = settings.apiKey.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedBase = settings.baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        let trimmedModel = settings.model.trimmingCharacters(in: .whitespacesAndNewlines)
        let nonEmptyContext: [String: PropValue]? = (context?.isEmpty == false) ? context : nil
        let body = SendMessageBody(
            content: content,
            modelId: modelId,
            apiKey: trimmedKey.isEmpty ? nil : trimmedKey,
            baseUrl: trimmedBase.isEmpty ? nil : trimmedBase,
            model: trimmedModel.isEmpty ? nil : trimmedModel,
            context: nonEmptyContext
        )
        req.httpBody = try JSONEncoder().encode(body)

        let (bytes, response) = try await URLSession.shared.bytes(for: req)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            let code = (response as? HTTPURLResponse)?.statusCode ?? 0
            var rawBody = ""
            for try await line in bytes.lines {
                rawBody += line
                if rawBody.count > 400 { break }
            }
            let parsed = (try? JSONDecoder().decode(ErrorEnvelope.self, from: Data(rawBody.utf8)).error) ?? rawBody
            throw ChatAPIError.badStatus(code, parsed)
        }

        let decoder = JSONDecoder()
        var receivedDone = false

        for try await line in bytes.lines {
            try Task.checkCancellation()
            guard line.hasPrefix("data: ") else { continue }
            let jsonText = String(line.dropFirst(6)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard !jsonText.isEmpty, let data = jsonText.data(using: .utf8) else { continue }
            let raw = try decoder.decode(RawSSEEvent.self, from: data)

            switch raw.type {
            case "session":
                if let session = raw.session {
                    await onEvent(.session(session))
                }
            case "tool_start":
                await onEvent(.toolStart(
                    toolId: raw.toolId ?? UUID().uuidString,
                    name: raw.name ?? "tool",
                    summary: raw.summary ?? ""
                ))
            case "tool_end":
                await onEvent(.toolEnd(
                    toolId: raw.toolId ?? UUID().uuidString,
                    name: raw.name ?? "tool",
                    ok: raw.ok ?? true,
                    summary: raw.summary ?? ""
                ))
            case "status":
                if let text = raw.text, !text.isEmpty {
                    await onEvent(.status(text))
                }
            case "text_delta":
                if let delta = raw.delta, !delta.isEmpty {
                    await onEvent(.textDelta(delta))
                }
            case "ui_program":
                if let uiProgram = raw.uiProgram {
                    await onEvent(.uiProgram(messageId: raw.messageId, uiProgram: uiProgram))
                }
            case "done":
                receivedDone = true
                await onEvent(.done(
                    sessionId: raw.sessionId,
                    messageId: raw.messageId,
                    content: raw.content,
                    uiProgram: raw.uiProgram,
                    toolEvents: raw.toolEvents,
                    mode: raw.mode
                ))
            case "error":
                let message = raw.message ?? "Streaming failed."
                await onEvent(.error(message))
                throw ChatAPIError.serverError(message)
            default:
                break
            }
        }

        if !receivedDone {
            throw ChatAPIError.unexpectedEOF
        }
    }

    private func makeRequest(
        settings: AgentConnectionSettings,
        path: String,
        method: String = "GET",
        timeout: TimeInterval
    ) throws -> URLRequest {
        guard let base = settings.resolvedBaseURL else {
            throw ChatAPIError.invalidServerURL
        }
        var req = URLRequest(url: base.appending(path: path))
        req.httpMethod = method
        req.timeoutInterval = timeout
        return req
    }

    private func decodeResponse<T: Decodable>(_ type: T.Type, request: URLRequest) async throws -> T {
        let (data, response) = try await URLSession.shared.data(for: request)
        try validateHTTP(response: response, data: data)
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func validateHTTP(response: URLResponse, data: Data) throws {
        guard let http = response as? HTTPURLResponse else {
            throw ChatAPIError.badStatus(0, "No HTTP response.")
        }
        guard (200..<300).contains(http.statusCode) else {
            let parsed = (try? JSONDecoder().decode(ErrorEnvelope.self, from: data).error)
                ?? String(data: data, encoding: .utf8)
                ?? ""
            throw ChatAPIError.badStatus(http.statusCode, parsed)
        }
    }
}
