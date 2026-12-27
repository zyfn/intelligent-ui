import Foundation

/// Cross-boundary prop value matching `spec/schema/patch-ops.schema.json`.
public enum PropValue: Sendable, Hashable, Codable {
    case null
    case bool(Bool)
    case number(Double)
    case string(String)
    case callback(Int)
    case array([PropValue])
    case object([String: PropValue])

    public init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
            return
        }
        if let b = try? container.decode(Bool.self) {
            self = .bool(b)
            return
        }
        if let n = try? container.decode(Double.self) {
            self = .number(n)
            return
        }
        if let s = try? container.decode(String.self) {
            self = .string(s)
            return
        }
        if let arr = try? container.decode([PropValue].self) {
            self = .array(arr)
            return
        }
        if let dict = try? container.decode([String: PropValue].self) {
            if dict.count == 1, case let .number(cbNum)? = dict["$cb"] {
                self = .callback(Int(cbNum))
            } else {
                self = .object(dict)
            }
            return
        }
        throw DecodingError.dataCorruptedError(in: container, debugDescription: "Unsupported PropValue JSON")
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        switch self {
        case .null:
            try container.encodeNil()
        case let .bool(b):
            try container.encode(b)
        case let .number(n):
            try container.encode(n)
        case let .string(s):
            try container.encode(s)
        case let .callback(id):
            try container.encode(["$cb": id])
        case let .array(arr):
            try container.encode(arr)
        case let .object(dict):
            try container.encode(dict)
        }
    }

    public var stringValue: String? {
        if case let .string(s) = self { return s }
        return nil
    }

    public var boolValue: Bool? {
        if case let .bool(b) = self { return b }
        return nil
    }

    public var numberValue: Double? {
        if case let .number(n) = self { return n }
        return nil
    }

    public var intValue: Int? {
        if case let .number(n) = self, n.isFinite { return Int(n) }
        return nil
    }

    public var callbackId: Int? {
        if case let .callback(id) = self { return id }
        return nil
    }

    public var arrayValue: [PropValue]? {
        if case let .array(a) = self { return a }
        return nil
    }

    public var objectValue: [String: PropValue]? {
        if case let .object(o) = self { return o }
        return nil
    }

    public var displayString: String {
        switch self {
        case .null:
            return ""
        case let .bool(b):
            return b ? "true" : "false"
        case let .number(n):
            if n.isFinite && n.rounded() == n {
                return String(Int(n))
            }
            return String(n)
        case let .string(s):
            return s
        case let .callback(id):
            return "callback#\(id)"
        case let .array(arr):
            return arr.map(\.displayString).joined(separator: ", ")
        case .object:
            return "{...}"
        }
    }
}
