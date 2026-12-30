import Foundation
import IntelligentUI

// HTTP field names mirror packages/chat-contract.
struct ChatMessage: Codable, Identifiable {
    let id: String
    let role: String
    var content: String
    let createdAt: String
    var uiProgram: UIProgramPayload?
}

struct ChatSession: Codable, Identifiable {
    let id: String
    var title: String
    var updatedAt: String
    var messages: [ChatMessage]
    var modelId: String?
    var busy: Bool
}


struct ChatModelOption: Decodable, Identifiable {
    let id: String
    let name: String
    let configured: Bool
}
struct ChatModelCatalog: Decodable {
    let defaultModelId: String
    let models: [ChatModelOption]
}
