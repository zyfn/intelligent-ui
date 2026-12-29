import Foundation

public final class ActionEnvelope: Sendable, Equatable, Codable {
    public let type: String
    public let payload: [String: PropValue]?
    public let fallbackAction: ActionEnvelope?

    public init(
        type: String,
        payload: [String: PropValue]? = nil,
        fallbackAction: ActionEnvelope? = nil
    ) {
        self.type = type
        self.payload = payload
        self.fallbackAction = fallbackAction
    }

    public static func == (lhs: ActionEnvelope, rhs: ActionEnvelope) -> Bool {
        lhs.type == rhs.type
            && lhs.payload == rhs.payload
            && lhs.fallbackAction == rhs.fallbackAction
    }

    /// Parses a declarative `action` prop (`{ type, payload?, fallbackAction? }`)
    /// from a `VirtualElementNode`'s `PropValue` so declarative buttons and pressables can dispatch
    /// host actions (`open_url`, `continue_conversation`, etc.) directly on user gesture.
    public static func from(propValue: PropValue?, maxDepth: Int = ActionValidator.maxFallbackDepth) -> ActionEnvelope? {
        guard maxDepth >= 0,
              let obj = propValue?.objectValue,
              let type = obj["type"]?.stringValue,
              !type.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
            return nil
        }
        let payload = obj["payload"]?.objectValue
        let fallback = obj["fallbackAction"].flatMap { from(propValue: $0, maxDepth: maxDepth - 1) }
        return ActionEnvelope(type: type, payload: payload, fallbackAction: fallback)
    }

    /// Strongly-typed decoding of standard built-in host actions (`spec/schema/actions.schema.json`).
    public var standardAction: StandardAction {
        let p = payload ?? [:]
        func nonEmpty(_ key: String) -> String? {
            guard let raw = p[key]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !raw.isEmpty else { return nil }
            return raw
        }
        switch type {
        case "open_url":
            if let url = nonEmpty("url") {
                return .openURL(url)
            }
        case "open_citation":
            if let index = nonEmpty("index") {
                return .openCitation(index: index, url: nonEmpty("url"))
            }
        case "open_image_lightbox":
            if let src = nonEmpty("src") {
                var items: [LightboxImageItem] = []
                if let rawImages = p["images"]?.arrayValue {
                    for entry in rawImages {
                        if let itemSrc = entry.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
                           !itemSrc.isEmpty {
                            items.append(LightboxImageItem(src: itemSrc, alt: nil))
                        } else if let obj = entry.objectValue,
                                  let itemSrc = obj["src"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines),
                                  !itemSrc.isEmpty {
                            let itemAlt = obj["alt"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines)
                            items.append(LightboxImageItem(src: itemSrc, alt: itemAlt?.isEmpty == false ? itemAlt : nil))
                        }
                    }
                }
                return .openImageLightbox(src: src, alt: nonEmpty("alt"), images: items)
            }
        case "continue_conversation":
            if let message = nonEmpty("message") {
                return .continueConversation(message: message, context: p["context"]?.objectValue)
            }
        case "copy_text":
            if let text = nonEmpty("text") {
                return .copyText(text)
            }
        case "share":
            return .share(title: nonEmpty("title"), text: nonEmpty("text"), url: nonEmpty("url"))
        case "request_permission":
            if let permission = nonEmpty("permission") {
                return .requestPermission(permission)
            }
        case "voice_input":
            return .voiceInput
        case "payment":
            return .payment
        default:
            break
        }
        return .custom(type: type, payload: payload)
    }
}

public struct LightboxImageItem: Sendable, Equatable, Codable {
    public let src: String
    public let alt: String?

    public init(src: String, alt: String? = nil) {
        self.src = src
        self.alt = alt
    }
}

public enum StandardAction: Sendable, Equatable {
    case openURL(String)
    case openCitation(index: String, url: String?)
    case openImageLightbox(src: String, alt: String?, images: [LightboxImageItem])
    case continueConversation(message: String, context: [String: PropValue]?)
    case copyText(String)
    case share(title: String?, text: String?, url: String?)
    case requestPermission(String)
    case voiceInput
    case payment
    case custom(type: String, payload: [String: PropValue]?)
}

public enum ActionValidationError: Error, Sendable, Equatable {
    case emptyType
    case fallbackCycleDetected
    case fallbackDepthExceeded(limit: Int)
    case userGestureRequired(actionType: String)
    case unsafeURL(actionType: String)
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

    /// Allows only `https://`, `http://`, or single-slash host-relative paths (`/...`, excluding `//...` and `/\...`).
    public static func isAllowedActionURL(_ raw: String?) -> Bool {
        guard let raw else { return false }
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }
        for scalar in trimmed.unicodeScalars {
            if scalar.value < 0x20 || scalar.value == 0x7F {
                return false
            }
        }
        if trimmed.hasPrefix("/") {
            return !trimmed.hasPrefix("//") && !trimmed.hasPrefix("/\\")
        }
        guard let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(),
              scheme == "https" || scheme == "http",
              let host = url.host,
              !host.isEmpty else {
            return false
        }
        return true
    }

    public static func validate(_ action: ActionEnvelope, isUserInteraction: Bool) throws {
        // Pass 1: structural cycle and depth check before semantic/URL checks.
        var chain: [ActionEnvelope] = []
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
            visited.insert(oid)
            chain.append(node)
            current = node.fallbackAction
            depth += 1
        }

        // Pass 2: validate action types, user-gesture gate, and URL schemes on every link.
        for node in chain {
            let trimmedType = node.type.trimmingCharacters(in: .whitespacesAndNewlines)
            if trimmedType.isEmpty {
                throw ActionValidationError.emptyType
            }
            if gestureRequiredTypes.contains(trimmedType) && !isUserInteraction {
                throw ActionValidationError.userGestureRequired(actionType: trimmedType)
            }
            if trimmedType == "open_url" {
                let rawURL = node.payload?["url"]?.stringValue
                if !isAllowedActionURL(rawURL) {
                    throw ActionValidationError.unsafeURL(actionType: trimmedType)
                }
            } else if trimmedType == "open_image_lightbox" {
                let rawSrc = node.payload?["src"]?.stringValue
                if !isAllowedActionURL(rawSrc) {
                    throw ActionValidationError.unsafeURL(actionType: trimmedType)
                }
                if let imagesProp = node.payload?["images"], imagesProp != .null {
                    guard let items = imagesProp.arrayValue else {
                        throw ActionValidationError.unsafeURL(actionType: trimmedType)
                    }
                    for item in items {
                        let itemSrc = item.stringValue ?? item.objectValue?["src"]?.stringValue
                        if !isAllowedActionURL(itemSrc) {
                            throw ActionValidationError.unsafeURL(actionType: trimmedType)
                        }
                    }
                }
            } else if (trimmedType == "share" || trimmedType == "open_citation"),
                      let urlProp = node.payload?["url"],
                      urlProp != .null {
                if !isAllowedActionURL(urlProp.stringValue) {
                    throw ActionValidationError.unsafeURL(actionType: trimmedType)
                }
            }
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
