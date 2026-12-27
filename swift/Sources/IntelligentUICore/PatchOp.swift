import Foundation

/// 6 flat incremental virtual tree mutation operations (`spec/schema/patch-ops.schema.json`).
public enum PatchOp: Sendable, Equatable, Codable {
    case createElement(id: Int, type: String)
    case createText(id: Int, text: String)
    case destroyNode(id: Int)
    case moveNode(id: Int, parentId: Int, index: Int)
    case setProp(id: Int, name: String, value: PropValue)
    case setText(id: Int, text: String)

    public init(from decoder: Decoder) throws {
        var container = try decoder.unkeyedContainer()
        let code = try container.decode(Int.self)
        switch code {
        case 1:
            let id = try container.decode(Int.self)
            let type = try container.decode(String.self)
            self = .createElement(id: id, type: type)
        case 2:
            let id = try container.decode(Int.self)
            let text = try container.decode(String.self)
            self = .createText(id: id, text: text)
        case 3:
            let id = try container.decode(Int.self)
            self = .destroyNode(id: id)
        case 4:
            let id = try container.decode(Int.self)
            let parentId = try container.decode(Int.self)
            let index = try container.decode(Int.self)
            self = .moveNode(id: id, parentId: parentId, index: index)
        case 5:
            let id = try container.decode(Int.self)
            let propName = try container.decode(String.self)
            let value = try container.decode(PropValue.self)
            self = .setProp(id: id, name: propName, value: value)
        case 6:
            let id = try container.decode(Int.self)
            let text = try container.decode(String.self)
            self = .setText(id: id, text: text)
        default:
            throw DecodingError.dataCorruptedError(
                in: container,
                debugDescription: "Unknown PatchOp opcode: \(code)"
            )
        }
    }

    public func encode(to encoder: Encoder) throws {
        var container = encoder.unkeyedContainer()
        switch self {
        case let .createElement(id, type):
            try container.encode(1)
            try container.encode(id)
            try container.encode(type)
        case let .createText(id, text):
            try container.encode(2)
            try container.encode(id)
            try container.encode(text)
        case let .destroyNode(id):
            try container.encode(3)
            try container.encode(id)
        case let .moveNode(id, parentId, index):
            try container.encode(4)
            try container.encode(id)
            try container.encode(parentId)
            try container.encode(index)
        case let .setProp(id, name, value):
            try container.encode(5)
            try container.encode(id)
            try container.encode(name)
            try container.encode(value)
        case let .setText(id, text):
            try container.encode(6)
            try container.encode(id)
            try container.encode(text)
        }
    }
}
