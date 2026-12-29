import Foundation
import IntelligentUICore

public struct AgentHealthResponse: Decodable, Sendable, Equatable {
    public let ok: Bool
    public let mode: String
    public let defaultModelId: String?
    public let modelCount: Int?
    public let toolCount: Int?
    public let components: [String]?
    public let sessionsCount: Int?
}

public struct ModelOption: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public let label: String
    public let provider: String
    public let mode: String
    public let configured: Bool
    public let defaultBaseUrl: String?
    public let modelName: String?

    public init(
        id: String,
        label: String,
        provider: String,
        mode: String,
        configured: Bool,
        defaultBaseUrl: String? = nil,
        modelName: String? = nil
    ) {
        self.id = id
        self.label = label
        self.provider = provider
        self.mode = mode
        self.configured = configured
        self.defaultBaseUrl = defaultBaseUrl
        self.modelName = modelName
    }
}

public struct ModelCatalogResponse: Decodable, Sendable, Equatable {
    public let defaultModelId: String
    public let models: [ModelOption]
}

public struct ToolEventRecord: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public let name: String
    public var summary: String
    public var ok: Bool?
    public var isRunning: Bool

    private enum CodingKeys: String, CodingKey {
        case id
        case toolId
        case name
        case summary
        case ok
        case status
    }

    public init(id: String, name: String, summary: String = "", ok: Bool? = nil, isRunning: Bool = false) {
        self.id = id
        self.name = name
        self.summary = summary
        self.ok = ok
        self.isRunning = isRunning
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let decodedId = (try? c.decode(String.self, forKey: .toolId))
            ?? (try? c.decode(String.self, forKey: .id))
            ?? UUID().uuidString
        self.id = decodedId
        self.name = (try? c.decode(String.self, forKey: .name)) ?? "tool"
        self.summary = (try? c.decode(String.self, forKey: .summary)) ?? ""
        self.ok = try? c.decode(Bool.self, forKey: .ok)
        let status = try? c.decode(String.self, forKey: .status)
        if let status {
            self.isRunning = status == "running"
        } else {
            self.isRunning = (self.ok == nil)
        }
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .toolId)
        try c.encode(name, forKey: .name)
        try c.encode(summary, forKey: .summary)
        try c.encodeIfPresent(ok, forKey: .ok)
    }
}

public struct SessionSummary: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public var title: String
    public var modelId: String?
    public var messageCount: Int?
    public let createdAt: String
    public var updatedAt: String
    public var preview: String?

    public init(
        id: String,
        title: String,
        modelId: String? = nil,
        messageCount: Int? = nil,
        createdAt: String,
        updatedAt: String,
        preview: String? = nil
    ) {
        self.id = id
        self.title = title
        self.modelId = modelId
        self.messageCount = messageCount
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.preview = preview
    }
}

public struct ChatMessage: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public let role: String
    public var content: String
    public let createdAt: String?
    public var uiProgram: UIProgramPayload?
    public var toolEvents: [ToolEventRecord]
    public var statusText: String?
    public var isStreaming: Bool
    public var mode: String?

    private enum CodingKeys: String, CodingKey {
        case id
        case role
        case content
        case createdAt
        case uiProgram
        case toolEvents
        case mode
    }

    public init(
        id: String = UUID().uuidString,
        role: String,
        content: String,
        createdAt: String? = nil,
        uiProgram: UIProgramPayload? = nil,
        toolEvents: [ToolEventRecord] = [],
        statusText: String? = nil,
        isStreaming: Bool = false,
        mode: String? = nil
    ) {
        self.id = id
        self.role = role
        self.content = content
        self.createdAt = createdAt
        self.uiProgram = uiProgram
        self.toolEvents = toolEvents
        self.statusText = statusText
        self.isStreaming = isStreaming
        self.mode = mode
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        self.id = (try? c.decode(String.self, forKey: .id)) ?? UUID().uuidString
        self.role = (try? c.decode(String.self, forKey: .role)) ?? "assistant"
        self.content = (try? c.decode(String.self, forKey: .content)) ?? ""
        self.createdAt = try? c.decode(String.self, forKey: .createdAt)
        self.uiProgram = try? c.decode(UIProgramPayload.self, forKey: .uiProgram)
        self.toolEvents = (try? c.decode([ToolEventRecord].self, forKey: .toolEvents)) ?? []
        self.mode = try? c.decode(String.self, forKey: .mode)
        self.statusText = nil
        self.isStreaming = false
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(id, forKey: .id)
        try c.encode(role, forKey: .role)
        try c.encode(content, forKey: .content)
        try c.encodeIfPresent(createdAt, forKey: .createdAt)
        try c.encodeIfPresent(uiProgram, forKey: .uiProgram)
        if !toolEvents.isEmpty {
            try c.encode(toolEvents, forKey: .toolEvents)
        }
        try c.encodeIfPresent(mode, forKey: .mode)
    }

    public var isUser: Bool { role == "user" }
}

public struct ChatSession: Codable, Identifiable, Sendable, Equatable {
    public let id: String
    public var title: String
    public var modelId: String?
    public let createdAt: String
    public var updatedAt: String
    public var messages: [ChatMessage]

    public init(
        id: String,
        title: String,
        modelId: String? = nil,
        createdAt: String,
        updatedAt: String,
        messages: [ChatMessage] = []
    ) {
        self.id = id
        self.title = title
        self.modelId = modelId
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.messages = messages
    }

    public var summary: SessionSummary {
        let previewText = messages.last(where: { $0.isUser })?.content
            .trimmingCharacters(in: .whitespacesAndNewlines)
        return SessionSummary(
            id: id,
            title: title,
            modelId: modelId,
            messageCount: messages.count,
            createdAt: createdAt,
            updatedAt: updatedAt,
            preview: previewText
        )
    }
}

public enum ChatStreamEvent: Sendable {
    case session(SessionSummary)
    case toolStart(toolId: String, name: String, summary: String)
    case toolEnd(toolId: String, name: String, ok: Bool, summary: String)
    case status(String)
    case textDelta(String)
    case uiProgram(messageId: String?, uiProgram: UIProgramPayload)
    case done(sessionId: String?, messageId: String?, content: String?, uiProgram: UIProgramPayload?, toolEvents: [ToolEventRecord]?, mode: String?)
    case error(String)
}

public enum AppAppearancePreference: String, CaseIterable, Identifiable, Sendable {
    case system
    case light
    case dark

    public var id: String { rawValue }

    public var label: String {
        switch self {
        case .system: return "System"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }
}

/// Connection & UI preferences. Optional LLM credentials live strictly in memory (never persisted).
public struct AgentConnectionSettings: Sendable, Equatable {
    public var serverURLString: String
    public var apiKey: String
    public var baseUrl: String
    public var model: String
    public var appearance: AppAppearancePreference
    public var assistantUsesBubbles: Bool

    public init(
        serverURLString: String = "http://127.0.0.1:8787",
        apiKey: String = "",
        baseUrl: String = "",
        model: String = "",
        appearance: AppAppearancePreference = .system,
        assistantUsesBubbles: Bool = false
    ) {
        self.serverURLString = serverURLString
        self.apiKey = apiKey
        self.baseUrl = baseUrl
        self.model = model
        self.appearance = appearance
        self.assistantUsesBubbles = assistantUsesBubbles
    }

    public var resolvedBaseURL: URL? {
        let trimmed = serverURLString.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty,
              let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https" else {
            return nil
        }
        return url
    }

    public var hasOverrides: Bool {
        !apiKey.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !baseUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            || !model.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

public struct StarterPrompt: Identifiable, Sendable, Equatable {
    public let id: String
    public let title: String
    public let subtitle: String
    public let prompt: String
    public let iconName: String

    static let personal: [StarterPrompt] = [
        StarterPrompt(id: "packing", title: "出门前的清单", subtitle: "补记和勾选待办",
                      prompt: "给我一份出发前的随身清单，要能补记，也能逐项划掉。", iconName: "checklist"),
        StarterPrompt(id: "rooms", title: "两家客房一起算", subtitle: "改晚数和预算",
                      prompt: "示例里我偏爱湖景。两间客房住两晚，算上可退押金，¥2,700 够吗？我还想试三晚。", iconName: "bed.double"),
        StarterPrompt(id: "supper", title: "两个人的晚餐", subtitle: "两个人，100 元",
                      prompt: "两个人吃晚饭，一共 100 元。清汤面每人 36 元，另外一家每人 52 元。选哪家？", iconName: "fork.knife"),
        StarterPrompt(id: "agenda", title: "会议晚结束了", subtitle: "重排写作时间",
                      prompt: "9:30 开会，原定 10 点结束，11 点要评审。留 10 分钟准备，帮我看看临时拖堂后还有没有 40 分钟写作。", iconName: "calendar"),
        StarterPrompt(id: "study", title: "同一盏灯，两种光", subtitle: "切换自然光和灯光",
                      prompt: "同一张桌子，白天和晚上看起来为什么不一样？让我自己切换看看。", iconName: "book"),
        StarterPrompt(id: "flows", title: "区分存款和收益", subtitle: "拆开入金与盈亏",
                      prompt: "账户月初 1 万元，存进 2 千，月末 11940。明明余额变多，为什么还说这个月亏了？", iconName: "chart.xyaxis.line"),
    ]

    public static let all: [StarterPrompt] = [
        StarterPrompt(
            id: "budget",
            title: "Budget planner",
            subtitle: "Sliders, breakdown & chart",
            prompt: "Build an interactive weekend trip budget estimator with sliders, live breakdown table, and chart.",
            iconName: "slider.horizontal.3"
        ),
        StarterPrompt(
            id: "flight-map",
            title: "Flight & map",
            subtitle: "Multi-leg transit & route",
            prompt: "Plan a 2-leg flight from San Francisco to Kyoto with a Day 1 timeline and walking map",
            iconName: "airplane"
        ),
        StarterPrompt(
            id: "products",
            title: "Compare gear",
            subtitle: "One item for $300",
            prompt: "I have $300 for my studio. I read more often than I listen to music. Which item should I buy?",
            iconName: "square.grid.2x2"
        ),
        StarterPrompt(
            id: "weather",
            title: "Coastal weather",
            subtitle: "Four days on the bay",
            prompt: "Which day in the San Francisco weather outlook would you pick for a waterfront walk?",
            iconName: "cloud.sun"
        ),
    ]
}

public func displayUserMessageText(_ raw: String) -> String {
    guard let range = raw.range(of: #"\s*<context>[\s\S]*?</context>\s*$"#, options: .regularExpression) else {
        return raw
    }
    let stripped = String(raw[..<range.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
    return stripped.isEmpty ? raw : stripped
}
