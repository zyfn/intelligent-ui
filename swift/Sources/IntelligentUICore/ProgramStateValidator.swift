import Foundation

public enum ProgramStateLimits {
    public static let maxBytes: Int = 8192
    public static let maxDepth: Int = 8
    public static let maxKeys: Int = 128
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

public enum ProgramStateValidator {
    public static func validate(_ state: [String: PropValue]) throws -> Int {
        var totalKeys = 0

        func walk(_ value: PropValue, depth: Int) throws {
            if depth > ProgramStateLimits.maxDepth {
                throw StateValidationError.maxDepthExceeded(limit: ProgramStateLimits.maxDepth)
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
                    totalKeys += 1
                    if totalKeys > ProgramStateLimits.maxKeys {
                        throw StateValidationError.maxKeysExceeded(limit: ProgramStateLimits.maxKeys)
                    }
                    try walk(item, depth: depth + 1)
                }
            case let .object(dict):
                for (_, v) in dict {
                    totalKeys += 1
                    if totalKeys > ProgramStateLimits.maxKeys {
                        throw StateValidationError.maxKeysExceeded(limit: ProgramStateLimits.maxKeys)
                    }
                    try walk(v, depth: depth + 1)
                }
            }
        }

        try walk(.object(state), depth: 0)

        let encoder = JSONEncoder()
        encoder.outputFormatting = [.withoutEscapingSlashes]
        let data: Data
        do {
            data = try encoder.encode(state)
        } catch {
            throw StateValidationError.invalidJSON
        }
        if data.count > ProgramStateLimits.maxBytes {
            throw StateValidationError.maxBytesExceeded(actual: data.count, limit: ProgramStateLimits.maxBytes)
        }
        return data.count
    }

    /// Detects unpaired UTF-16 surrogate escapes (`\uD800`..`\uDFFF`) in raw JSON text before decode,
    /// properly tracking escaped backslash pairs (`\\uD800` is a literal string, NOT a surrogate escape)
    /// without copying the entire UTF-16 buffer into a heap array.
    public static func containsLoneSurrogateEscape(in rawJSON: String) -> Bool {
        let view = rawJSON.utf16
        var idx = view.startIndex
        let end = view.endIndex
        while idx < end {
            if view[idx] == 0x5C {
                // Count consecutive backslashes: only an odd run means the final `\` starts an escape sequence.
                var slashCount = 0
                var scan = idx
                while scan < end && view[scan] == 0x5C {
                    slashCount += 1
                    scan = view.index(after: scan)
                }
                if slashCount % 2 == 1, scan < end, view[scan] == 0x75 {
                    let hexStart = view.index(after: scan)
                    if let (code, afterHex) = parseHex4(view, start: hexStart) {
                        if (0xD800...0xDBFF).contains(code) {
                            // High surrogate must be immediately followed by `\uDC00`..`\uDFFF`.
                            if afterHex < end, view[afterHex] == 0x5C {
                                let nextAfterSlash = view.index(after: afterHex)
                                if nextAfterSlash < end, view[nextAfterSlash] == 0x75 {
                                    let lowHexStart = view.index(after: nextAfterSlash)
                                    if let (low, afterLow) = parseHex4(view, start: lowHexStart),
                                       (0xDC00...0xDFFF).contains(low) {
                                        idx = afterLow
                                        continue
                                    }
                                }
                            }
                            return true
                        } else if (0xDC00...0xDFFF).contains(code) {
                            return true
                        }
                        idx = afterHex
                        continue
                    }
                }
                idx = scan
                continue
            }
            idx = view.index(after: idx)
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
        if data.count > ProgramStateLimits.maxBytes {
            throw StateValidationError.maxBytesExceeded(actual: data.count, limit: ProgramStateLimits.maxBytes)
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

    private static func parseHex4(_ view: String.UTF16View, start: String.UTF16View.Index) -> (UInt16, String.UTF16View.Index)? {
        var value: UInt16 = 0
        var cur = start
        for _ in 0..<4 {
            guard cur < view.endIndex else { return nil }
            let c = view[cur]
            let digit: UInt16
            switch c {
            case 0x30...0x39: digit = c - 0x30
            case 0x41...0x46: digit = c - 0x41 + 10
            case 0x61...0x66: digit = c - 0x61 + 10
            default: return nil
            }
            value = (value << 4) | digit
            cur = view.index(after: cur)
        }
        return (value, cur)
    }
}
