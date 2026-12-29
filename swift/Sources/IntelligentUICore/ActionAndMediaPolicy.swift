import Foundation

public final class ActionEnvelope: Sendable, Equatable, Codable {
    public let type: String
    public let handler: String?
    public let payload: [String: PropValue]?
    public let fallbackAction: ActionEnvelope?

    public init(
        type: String,
        handler: String? = nil,
        payload: [String: PropValue]? = nil,
        fallbackAction: ActionEnvelope? = nil
    ) {
        self.type = type
        self.handler = handler
        self.payload = payload
        self.fallbackAction = fallbackAction
    }

    public static func == (lhs: ActionEnvelope, rhs: ActionEnvelope) -> Bool {
        lhs.type == rhs.type
            && lhs.handler == rhs.handler
            && lhs.payload == rhs.payload
            && lhs.fallbackAction == rhs.fallbackAction
    }

    /// Parses a declarative `action` prop (`{ type, handler?, payload?, fallbackAction? }`)
    /// from a `VirtualElementNode`'s `PropValue` so declarative buttons and pressables can dispatch
    /// host actions (`open_url`, `continue_conversation`, etc.) directly on user gesture.
    public static func from(propValue: PropValue?, maxDepth: Int = ActionValidator.maxFallbackDepth) -> ActionEnvelope? {
        guard maxDepth >= 0,
              let obj = propValue?.objectValue,
              let type = obj["type"]?.stringValue,
              !type.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let handler = obj["handler"]?.stringValue
        let payload = obj["payload"]?.objectValue
        let fallback = obj["fallbackAction"].flatMap { from(propValue: $0, maxDepth: maxDepth - 1) }
        return ActionEnvelope(type: type, handler: handler, payload: payload, fallbackAction: fallback)
    }
}

public enum ActionValidationError: Error, Sendable, Equatable {
    case emptyType
    case fallbackCycleDetected
    case fallbackDepthExceeded(limit: Int)
    case userGestureRequired(actionType: String)
}

public enum ActionValidator {
    public static let maxFallbackDepth: Int = 8
    public static let gestureRequiredTypes: Set<String> = [
        "open_url",
        "request_permission",
        "share",
        "voice_input",
        "payment",
    ]

    public static func validate(_ action: ActionEnvelope, isUserInteraction: Bool) throws {
        var visited = Set<ObjectIdentifier>()
        var current: ActionEnvelope? = action
        var depth = 0

        while let node = current {
            let oid = ObjectIdentifier(node)
            if visited.contains(oid) {
                throw ActionValidationError.fallbackCycleDetected
            }
            if depth > maxFallbackDepth {
                throw ActionValidationError.fallbackDepthExceeded(limit: maxFallbackDepth)
            }
            if node.type.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                throw ActionValidationError.emptyType
            }
            if gestureRequiredTypes.contains(node.type) && !isUserInteraction {
                throw ActionValidationError.userGestureRequired(actionType: node.type)
            }
            visited.insert(oid)
            current = node.fallbackAction
            depth += 1
        }
    }
}

/// Host-injected media egress policy defending against pixel-exfiltration URLs.
public protocol MediaUrlPolicy: Sendable {
    func isAllowed(url: URL) -> Bool
}

public struct DefaultMediaUrlPolicy: MediaUrlPolicy, Sendable, Equatable {
    public let allowExternalMedia: Bool
    public let allowedHosts: Set<String>?
    public let allowDataImageUrls: Bool
    public let allowLoopbackHTTP: Bool

    public init(
        allowExternalMedia: Bool = true,
        allowedHosts: Set<String>? = nil,
        allowDataImageUrls: Bool = false,
        allowLoopbackHTTP: Bool = false
    ) {
        self.allowExternalMedia = allowExternalMedia
        self.allowedHosts = allowedHosts
        self.allowDataImageUrls = allowDataImageUrls
        self.allowLoopbackHTTP = allowLoopbackHTTP
    }

    public func isAllowed(url: URL) -> Bool {
        guard let scheme = url.scheme?.lowercased() else { return false }
        if scheme == "data" {
            return allowDataImageUrls && url.absoluteString.lowercased().hasPrefix("data:image/")
        }
        if scheme == "http" {
            guard allowLoopbackHTTP, let host = url.host?.lowercased() else { return false }
            return host == "127.0.0.1" || host == "localhost" || host == "::1"
        }
        guard scheme == "https" else { return false }
        if !allowExternalMedia { return false }
        if let allowedHosts, let host = url.host?.lowercased() {
            return allowedHosts.contains(host)
        }
        return true
    }
}

public struct ValidatedSvgViewBox: Sendable, Equatable {
    public let minX: Double
    public let minY: Double
    public let width: Double
    public let height: Double

    public init?(parsing raw: String) {
        let parts = raw
            .replacingOccurrences(of: ",", with: " ")
            .split(whereSeparator: { $0.isWhitespace })
            .compactMap { Double($0) }
        guard parts.count == 4,
              parts.allSatisfy(\.isFinite),
              parts[2] > 0,
              parts[3] > 0 else {
            return nil
        }
        self.minX = parts[0]
        self.minY = parts[1]
        self.width = parts[2]
        self.height = parts[3]
    }
}

public enum SvgSanitizer {
    public static func isAllowedElementTag(_ tag: String) -> Bool {
        PrimitiveRegistry.svgAllowedTags.contains(tag.lowercased())
    }
}
