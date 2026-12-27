import Foundation

public enum WidgetStateLimits {
    public static let maxBytes: Int = 8192
    public static let maxDepth: Int = 8
    public static let maxKeys: Int = 128
    public static let signalStorageKey: String = "mdx-signals"
    public static let maxExecutionSteps: Int = 50000
    public static let stepLimitErrorCode: String = "STEP_LIMIT_EXCEEDED"
    public static let defaultLruContexts: Int = 32
    public static let watchdogTimeoutSeconds: Double = 5.0
}

public enum StateValidationError: Error, Sendable, Equatable {
    case maxBytesExceeded(actual: Int, limit: Int)
    case maxDepthExceeded(limit: Int)
    case maxKeysExceeded(limit: Int)
    case nonFiniteNumber
    case loneSurrogateDetected
    case callbackNotPersistable
    case invalidJSON
}

public enum WidgetStateValidator {
    public static func validate(_ state: [String: PropValue]) throws -> Int {
        var totalKeys = 0

        func walk(_ value: PropValue, depth: Int) throws {
            if depth > WidgetStateLimits.maxDepth {
                throw StateValidationError.maxDepthExceeded(limit: WidgetStateLimits.maxDepth)
            }
            switch value {
            case .null, .bool, .string:
                return
            case let .number(n):
                if !n.isFinite {
                    throw StateValidationError.nonFiniteNumber
                }
            case .callback:
                throw StateValidationError.callbackNotPersistable
            case let .array(items):
                for item in items {
                    try walk(item, depth: depth + 1)
                }
            case let .object(dict):
                for (_, v) in dict {
                    totalKeys += 1
                    if totalKeys > WidgetStateLimits.maxKeys {
                        throw StateValidationError.maxKeysExceeded(limit: WidgetStateLimits.maxKeys)
                    }
                    try walk(v, depth: depth + 1)
                }
            }
        }

        try walk(.object(state), depth: 0)

        let data: Data
        do {
            data = try JSONEncoder().encode(state)
        } catch {
            throw StateValidationError.invalidJSON
        }
        if data.count > WidgetStateLimits.maxBytes {
            throw StateValidationError.maxBytesExceeded(actual: data.count, limit: WidgetStateLimits.maxBytes)
        }
        return data.count
    }

    /// Detects unpaired UTF-16 surrogate escapes (`\uD800`..`\uDFFF`) in raw JSON text before decode.
    public static func containsLoneSurrogateEscape(in rawJSON: String) -> Bool {
        let chars = Array(rawJSON.utf16)
        var i = 0
        while i + 5 < chars.count {
            // Look for `\uXXXX`
            if chars[i] == 0x5C && chars[i + 1] == 0x75 {
                if let code = parseHex4(chars, start: i + 2) {
                    if (0xD800...0xDBFF).contains(code) {
                        // Must be immediately followed by `\uDC00`..`\uDFFF`
                        if i + 11 < chars.count,
                           chars[i + 6] == 0x5C,
                           chars[i + 7] == 0x75,
                           let low = parseHex4(chars, start: i + 8),
                           (0xDC00...0xDFFF).contains(low) {
                            i += 12
                            continue
                        }
                        return true
                    } else if (0xDC00...0xDFFF).contains(code) {
                        return true
                    }
                }
            }
            i += 1
        }
        return false
    }

    public static func validateRawJSON(_ rawJSON: String) throws -> [String: PropValue] {
        if containsLoneSurrogateEscape(in: rawJSON) {
            throw StateValidationError.loneSurrogateDetected
        }
        guard let data = rawJSON.data(using: .utf8) else {
            throw StateValidationError.invalidJSON
        }
        if data.count > WidgetStateLimits.maxBytes {
            throw StateValidationError.maxBytesExceeded(actual: data.count, limit: WidgetStateLimits.maxBytes)
        }
        let decoded: [String: PropValue]
        do {
            decoded = try JSONDecoder().decode([String: PropValue].self, from: data)
        } catch {
            throw StateValidationError.invalidJSON
        }
        _ = try validate(decoded)
        return decoded
    }

    private static func parseHex4(_ units: [UInt16], start: Int) -> UInt16? {
        var value: UInt16 = 0
        for offset in 0..<4 {
            let c = units[start + offset]
            let digit: UInt16
            switch c {
            case 0x30...0x39: digit = c - 0x30
            case 0x41...0x46: digit = c - 0x41 + 10
            case 0x61...0x66: digit = c - 0x61 + 10
            default: return nil
            }
            value = (value << 4) | digit
        }
        return value
    }
}
