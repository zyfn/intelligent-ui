import Foundation

public enum ComponentResultFailureCode: String, Sendable, Codable, Equatable {
    case toolFailed = "tool_failed"
    case unavailable = "unavailable"
    case invalidResult = "invalid_result"
}

public enum ComponentResultEnvelope: Sendable, Equatable, Codable {
    case pending
    case resolved(state: [String: PropValue])
    case failed(code: ComponentResultFailureCode, retryable: Bool)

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

    private static let forbiddenMergeKeys: Set<String> = ["__proto__", "constructor", "prototype"]

    /// Shallow-merges compiled component definitions while stripping prototype-pollution keys.
    public static func mergeDefinitions(
        _ base: [String: String]?,
        with incoming: [String: String]?
    ) -> [String: String]? {
        guard let incoming else { return base }
        var out: [String: String] = [:]
        if let base {
            for (k, v) in base where !forbiddenMergeKeys.contains(k) && !v.isEmpty {
                out[k] = v
            }
        }
        for (k, v) in incoming where !forbiddenMergeKeys.contains(k) && !v.isEmpty {
            out[k] = v
        }
        return out.isEmpty ? nil : out
    }

    /// Monotonic merge for `componentResults`: a stale `.pending` envelope never downgrades
    /// an already `.resolved` or `.failed` entry, and prototype-pollution keys are ignored.
    public static func mergeComponentResults(
        _ base: [String: ComponentResultEnvelope]?,
        with incoming: [String: ComponentResultEnvelope]?
    ) -> [String: ComponentResultEnvelope]? {
        guard let incoming else { return base }
        var out: [String: ComponentResultEnvelope] = [:]
        if let base {
            for (k, v) in base where !forbiddenMergeKeys.contains(k) {
                out[k] = v
            }
        }
        for (k, v) in incoming where !forbiddenMergeKeys.contains(k) {
            if case .pending = v, let existing = out[k], existing != .pending {
                continue
            }
            out[k] = v
        }
        return out.isEmpty ? nil : out
    }

    /// Pure protocol-level streaming payload merger:
    /// - Returns `incoming` when `programId` changed.
    /// - Ignores out-of-order frames (`incoming.generation < self.generation`) by returning `self`.
    /// - For the same `programId` at `>= generation`, merges `definitions` (filtering forbidden keys),
    ///   monotonically merges `componentResults`, and takes body fields from `incoming`.
    public func merging(_ incoming: UIProgramPayload) -> UIProgramPayload {
        guard incoming.programId == programId else {
            return incoming
        }
        guard incoming.generation >= generation else {
            return self
        }
        let mergedDefs = Self.mergeDefinitions(definitions, with: incoming.definitions)
        let mergedResults = Self.mergeComponentResults(componentResults, with: incoming.componentResults)
        return UIProgramPayload(
            version: incoming.version,
            programId: incoming.programId,
            generation: incoming.generation,
            code: incoming.code,
            definitions: mergedDefs,
            componentResults: mergedResults,
            requiredPrimitives: incoming.requiredPrimitives ?? requiredPrimitives,
            fallbackMarkdown: incoming.fallbackMarkdown.isEmpty ? fallbackMarkdown : incoming.fallbackMarkdown
        )
    }

    /// Convenience helper matching TS `mergeUIProgramPayload(prior, incoming)`.
    public static func merge(prior: UIProgramPayload?, incoming: UIProgramPayload) -> UIProgramPayload {
        guard let prior else { return incoming }
        return prior.merging(incoming)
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
