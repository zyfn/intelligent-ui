import Foundation
import IntelligentUI

/// Wire payload mirrors ChatStreamEvent in packages/chat-contract.
struct ChatStreamEvent: Decodable {
    let type: String
    let user: ChatMessage?
    let assistant: ChatMessage?
    let text: String?
    let session: ChatSession?
    let message: String?
    let uiProgram: UIProgramPayload?
}

private struct ChatAPIError: Decodable { let error: String }
struct ChatPresentation: Encodable {
    let contentWidth: Double
    let bodyFontSize: Double
    let secondaryFontSize: Double
}
private struct SendMessageBody: Encodable {
    let content: String
    let context: [String: PropValue]?
    let presentation: ChatPresentation?
}

struct ChatAPIClient {
    let baseURL: URL?

    init(baseURL: URL? = nil) {
        let configured = Bundle.main.object(forInfoDictionaryKey: "IUIChatAPIBaseURL") as? String
        self.baseURL = baseURL ?? configured.flatMap(URL.init(string:))
    }

    func models() async throws -> ChatModelCatalog {
        try await value(ChatModelCatalog.self, request: request("api/models"))
    }

    func selectModel(sessionID: String, modelId: String) async throws -> ChatSession {
        var req = try request("api/sessions/\(sessionID)", method: "PATCH")
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.httpBody = try JSONEncoder().encode(["modelId": modelId])
        return try await value(ChatSession.self, request: req)
    }

    func listSessions() async throws -> [ChatSession] {
        try await value([ChatSession].self, request: request("api/sessions"))
    }

    func createSession() async throws -> ChatSession {
        try await value(ChatSession.self, request: request("api/sessions", method: "POST"))
    }

    func session(id: String) async throws -> ChatSession {
        try await value(ChatSession.self, request: request("api/sessions/\(id)"))
    }

    func sendMessage(sessionID: String, content: String, context: [String: PropValue]?, presentation: ChatPresentation? = nil, onEvent: @escaping @MainActor (ChatStreamEvent) -> Void) async throws {
        var request = try request("api/sessions/\(sessionID)/messages", method: "POST")
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("text/event-stream", forHTTPHeaderField: "Accept")
        request.httpBody = try JSONEncoder().encode(SendMessageBody(content: content, context: context, presentation: presentation))
        let (bytes, response) = try await URLSession.shared.bytes(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
            var body = ""
            for try await line in bytes.lines { body += line }
            let message = (try? JSONDecoder().decode(ChatAPIError.self, from: Data(body.utf8)).error) ?? "模型请求失败。"
            throw failure(message, code: 2)
        }
        var completed = false
        for try await line in bytes.lines {
            // Native transport emits one complete JSON object per data line.
            // AsyncBytes.lines buffers arbitrary network/UTF-8 fragments.
            guard line.hasPrefix("data:") else { continue }
            var data = String(line.dropFirst(5))
            if data.first == " " { data.removeFirst() }
            let event: ChatStreamEvent
            do {
                event = try JSONDecoder().decode(ChatStreamEvent.self, from: Data(data.utf8))
            } catch {
                #if DEBUG
                print("Chat event decoding failed: \(String(reflecting: error))")
                #endif
                throw error
            }
            if event.type == "error" { throw failure(event.message ?? "模型请求失败。", code: 3) }
            await onEvent(event)
            if event.type == "done" { completed = true }
        }
        guard completed else { throw failure("连接提前结束，请重试。", code: 4) }
    }

    private func request(_ path: String, method: String = "GET") throws -> URLRequest {
        guard let baseURL, ["http", "https"].contains(baseURL.scheme ?? "") else {
            throw failure("未配置服务地址，请运行 npm run configure:ios 后重新构建。", code: 1)
        }
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = method
        return request
    }

    private func value<T: Decodable>(_ type: T.Type, request: URLRequest) async throws -> T {
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let response = response as? HTTPURLResponse, (200..<300).contains(response.statusCode) else {
            let message = (try? JSONDecoder().decode(ChatAPIError.self, from: data).error) ?? "连接本地服务失败。"
            throw failure(message, code: 1)
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    private func failure(_ message: String, code: Int) -> NSError {
        NSError(domain: "IUIChat", code: code, userInfo: [NSLocalizedDescriptionKey: message])
    }
}
