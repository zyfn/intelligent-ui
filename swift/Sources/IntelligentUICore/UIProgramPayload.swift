import Foundation

public enum AsyncFailureCode: String, Sendable, Codable, Equatable {
    case toolFailed = "tool_failed"
    case unavailable = "unavailable"
    case invalidResult = "invalid_result"
}

public enum AsyncDataEnvelope: Sendable, Equatable, Codable {
    case pending
    case resolved(state: [String: PropValue])
    case failed(code: AsyncFailureCode, retryable: Bool)

    private enum CodingKeys: String, CodingKey {
        case status, state, code, retryable
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let status = try container.decode(String.self, forKey: .status)
        switch status {
        case "pending":
            self = .pending
        case "resolved":
            let state = try container.decode([String: PropValue].self, forKey: .state)
            self = .resolved(state: state)
        case "failed":
            let code = try container.decode(AsyncFailureCode.self, forKey: .code)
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
        case let .resolved(state):
            try container.encode("resolved", forKey: .status)
            try container.encode(state, forKey: .state)
        case let .failed(code, retryable):
            try container.encode("failed", forKey: .status)
            try container.encode(code, forKey: .code)
            try container.encode(retryable, forKey: .retryable)
        }
    }
}

public enum UIProgramBody: Sendable, Equatable, Codable {
    case interactive(
        code: String,
        constants: [String: PropValue]?
    )
    case staticOps(ops: [PatchOp])

    private enum CodingKeys: String, CodingKey {
        case mode, code, constants, ops
    }

    public init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        let mode = try container.decode(String.self, forKey: .mode)
        switch mode {
        case "interactive":
            let code = try container.decode(String.self, forKey: .code)
            let constants = try container.decodeIfPresent([String: PropValue].self, forKey: .constants)
            self = .interactive(code: code, constants: constants)
        case "static":
            let ops = try container.decode([PatchOp].self, forKey: .ops)
            self = .staticOps(ops: ops)
        default:
            throw DecodingError.dataCorruptedError(forKey: .mode, in: container, debugDescription: "Unknown mode \(mode)")
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        switch self {
        case let .interactive(code, constants):
            try container.encode("interactive", forKey: .mode)
            try container.encode(code, forKey: .code)
            try container.encodeIfPresent(constants, forKey: .constants)
        case let .staticOps(ops):
            try container.encode("static", forKey: .mode)
            try container.encode(ops, forKey: .ops)
        }
    }
}

public struct UIProgramPayload: Sendable, Equatable, Codable {
    public let version: Int
    public let programId: String
    public let generation: Int
    public let body: UIProgramBody
    public let asyncData: [String: AsyncDataEnvelope]?
    public let requiredPrimitives: [String]?
    public let fallbackMarkdown: String

    public init(
        version: Int = 1,
        programId: String,
        generation: Int,
        body: UIProgramBody,
        asyncData: [String: AsyncDataEnvelope]? = nil,
        requiredPrimitives: [String]? = nil,
        fallbackMarkdown: String
    ) {
        self.version = version
        self.programId = programId
        self.generation = generation
        self.body = body
        self.asyncData = asyncData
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
    public let stateSnapshot: [String: PropValue]?
    public let emittedActions: [ActionEnvelope]?
    public let error: SandboxError?
    public let nodeErrors: [NodeErrorRecord]?
    public let anomalies: [RenderAnomaly]?

    public init(
        ops: [PatchOp],
        stateSnapshot: [String: PropValue]? = nil,
        emittedActions: [ActionEnvelope]? = nil,
        error: SandboxError? = nil,
        nodeErrors: [NodeErrorRecord]? = nil,
        anomalies: [RenderAnomaly]? = nil
    ) {
        self.ops = ops
        self.stateSnapshot = stateSnapshot
        self.emittedActions = emittedActions
        self.error = error
        self.nodeErrors = nodeErrors
        self.anomalies = anomalies
    }
}
