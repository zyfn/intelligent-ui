import Foundation

public enum ComponentResultFailureCode: String, Sendable, Codable, Equatable {
    case toolFailed = "tool_failed"
    case unavailable = "unavailable"
    case invalidResult = "invalid_result"
}

public enum ComponentResultEnvelope: Sendable, Equatable, Codable {
    case pending
    case resolved(state: [String: PropValue], meta: [String: PropValue]? = nil)
    case failed(code: ComponentResultFailureCode, retryable: Bool)

    private enum CodingKeys: String, CodingKey {
        case status, state, meta, code, retryable
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let status = try container.decode(String.self, forKey: .status)
        switch status {
        case "pending":
            self = .pending
        case "resolved":
            let state = try container.decode([String: PropValue].self, forKey: .state)
            let meta = try container.decodeIfPresent([String: PropValue].self, forKey: .meta)
            self = .resolved(state: state, meta: meta)
        case "failed":
            let code = try container.decode(ComponentResultFailureCode.self, forKey: .code)
            let retryable = try container.decode(Bool.self, forKey: .retryable)
            self = .failed(code: code, retryable: retryable)
        default:
            throw DecodingError.dataCorruptedError(forKey: .status, in: container, debugDescription: "Unknown status \(status)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case .pending:
            try container.encode("pending", forKey: .status)
        case let .resolved(state, meta):
            try container.encode("resolved", forKey: .status)
            try container.encode(state, forKey: .state)
            if let meta {
                try container.encode(meta, forKey: .meta)
            }
        case let .failed(code, retryable):
            try container.encode("failed", forKey: .status)
            try container.encode(code, forKey: .code)
            try container.encode(retryable, forKey: .retryable)
        }
    }
}

public struct UIProgramPayload: Sendable, Equatable, Codable {
    public let version: Int
    public let programId: String
    public let generation: Int
    public let code: String
    public let definitions: [String: String]?
    public let componentResults: [String: ComponentResultEnvelope]?
    public let requiredPrimitives: [String]?
    public let fallbackMarkdown: String

    public init(
        version: Int = 1,
        programId: String,
        generation: Int,
        code: String,
        definitions: [String: String]? = nil,
        componentResults: [String: ComponentResultEnvelope]? = nil,
        requiredPrimitives: [String]? = nil,
        fallbackMarkdown: String
    ) {
        self.version = version
        self.programId = programId
        self.generation = generation
        self.code = code
        self.definitions = definitions
        self.componentResults = componentResults
        self.requiredPrimitives = requiredPrimitives
        self.fallbackMarkdown = fallbackMarkdown
    }
}

public enum HostThemeMode: String, Sendable, Codable, Equatable {
    case light
    case dark
}

public enum HostBreakpoint: String, Sendable, Codable, Equatable {
    case compact
    case regular
    case expanded
}

public struct HostContext: Sendable, Codable, Equatable {
    public let theme: HostThemeMode
    public let breakpoint: HostBreakpoint
    public let locale: String?

    public init(
        theme: HostThemeMode = .light,
        breakpoint: HostBreakpoint = .compact,
        locale: String? = nil
    ) {
        self.theme = theme
        self.breakpoint = breakpoint
        self.locale = locale
    }
}

public struct SandboxError: Error, Sendable, Codable, Equatable {
    public let code: String
    public let message: String

    public init(code: String, message: String) {
        self.code = code
        self.message = message
    }
}

public struct NodeErrorRecord: Sendable, Codable, Equatable {
    public let component: String
    public let message: String

    public init(component: String, message: String) {
        self.component = component
        self.message = message
    }
}

public struct RenderAnomaly: Sendable, Codable, Equatable {
    public let nodeId: Int
    public let prop: String?
    public let value: String
    public let pattern: String

    public init(nodeId: Int, prop: String? = nil, value: String, pattern: String) {
        self.nodeId = nodeId
        self.prop = prop
        self.value = value
        self.pattern = pattern
    }
}

public struct SandboxStepResult: Sendable, Codable, Equatable {
    public let ops: [PatchOp]
    public let programState: [String: PropValue]?
    public let accessedComponentResultIds: [String]?
    public let emittedActions: [ActionEnvelope]?
    public let error: SandboxError?
    public let nodeErrors: [NodeErrorRecord]?
    public let anomalies: [RenderAnomaly]?

    public init(
        ops: [PatchOp],
        programState: [String: PropValue]? = nil,
        accessedComponentResultIds: [String]? = nil,
        emittedActions: [ActionEnvelope]? = nil,
        error: SandboxError? = nil,
        nodeErrors: [NodeErrorRecord]? = nil,
        anomalies: [RenderAnomaly]? = nil
    ) {
        self.ops = ops
        self.programState = programState
        self.accessedComponentResultIds = accessedComponentResultIds
        self.emittedActions = emittedActions
        self.error = error
        self.nodeErrors = nodeErrors
        self.anomalies = anomalies
    }
}
