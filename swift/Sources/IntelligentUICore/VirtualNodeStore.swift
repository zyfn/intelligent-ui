import Foundation

public struct VirtualElementNode: Sendable, Equatable {
    public let id: Int
    public let type: String
    public var props: [String: PropValue]
    public var children: [Int]
    public var parentId: Int?

    public init(
        id: Int,
        type: String,
        props: [String: PropValue] = [:],
        children: [Int] = [],
        parentId: Int? = nil
    ) {
        self.id = id
        self.type = type
        self.props = props
        self.children = children
        self.parentId = parentId
    }
}

public struct VirtualTextNode: Sendable, Equatable {
    public let id: Int
    public var text: String
    public var parentId: Int?

    public init(id: Int, text: String, parentId: Int? = nil) {
        self.id = id
        self.text = text
        self.parentId = parentId
    }
}

public enum VirtualNode: Sendable, Equatable {
    case element(VirtualElementNode)
    case text(VirtualTextNode)

    public var id: Int {
        switch self {
        case let .element(e): return e.id
        case let .text(t): return t.id
        }
    }

    public var parentId: Int? {
        get {
            switch self {
            case let .element(e): return e.parentId
            case let .text(t): return t.parentId
            }
        }
        set {
            switch self {
            case var .element(e):
                e.parentId = newValue
                self = .element(e)
            case var .text(t):
                t.parentId = newValue
                self = .text(t)
            }
        }
    }
}

/// Stale-While-Error rendering state machine:
/// Keeps the last valid tree on screen during transient streaming errors;
/// only falls back to `fallbackMarkdown` if no valid tree exists or a fatal error occurs.
public struct RenderSurfaceState: Sendable, Equatable {
    public var lastError: SandboxError?
    public var isFatal: Bool
    public var nodeErrors: [NodeErrorRecord]
    public var anomalies: [RenderAnomaly]

    public init(
        lastError: SandboxError? = nil,
        isFatal: Bool = false,
        nodeErrors: [NodeErrorRecord] = [],
        anomalies: [RenderAnomaly] = []
    ) {
        self.lastError = lastError
        self.isFatal = isFatal
        self.nodeErrors = nodeErrors
        self.anomalies = anomalies
    }

    public func shouldFallbackToMarkdown(hasValidTree: Bool) -> Bool {
        if isFatal { return true }
        if lastError != nil && !hasValidTree { return true }
        return false
    }
}

public struct MessageSegment: Identifiable, Sendable, Equatable {
    public let index: Int
    public let nodeIds: [Int]

    public var id: Int { index }

    public init(index: Int, nodeIds: [Int]) {
        self.index = index
        self.nodeIds = nodeIds
    }
}

public struct VirtualNodeStore: Sendable, Equatable {
    private var nodes: [Int: VirtualNode] = [:]
    public private(set) var rootIds: [Int] = []
    public private(set) var generation: Int = -1
    public private(set) var surfaceState = RenderSurfaceState()

    public init() {}

    public var nodeCount: Int { nodes.count }
    public var hasValidTree: Bool { !rootIds.isEmpty }

    /// Partitions top-level nodes into non-empty segments separated by `<MessageBreak />` (`message-break`).
    /// Unwraps a transparent single root wrapper (`col` or `card(variant="clear")`) when it directly
    /// carries top-level `message-break` markers, and omits leading, trailing, consecutive, or whitespace-only
    /// empty segments (including mid-stream trailing breaks).
    public var messageSegments: [MessageSegment] {
        guard !rootIds.isEmpty else { return [] }
        var topLevel = rootIds
        if topLevel.count == 1, hasMessageBreakInTransparentRoot(topLevel[0], depth: 0) {
            var depth = 0
            while topLevel.count == 1, depth < 4, let el = element(for: topLevel[0]) {
                let isTransparent = el.type == "col" || (el.type == "card" && el.props["variant"]?.stringValue == "clear")
                guard isTransparent, hasMessageBreakInTransparentRoot(el.id, depth: 0) else { break }
                topLevel = el.children
                depth += 1
            }
        }

        var segments: [MessageSegment] = []
        var current: [Int] = []
        func flush() {
            if current.contains(where: { !isEmptySegmentNode($0) }) {
                segments.append(MessageSegment(index: segments.count, nodeIds: current))
            }
            current.removeAll(keepingCapacity: true)
        }

        for id in topLevel {
            if let el = element(for: id), el.type == "message-break" {
                flush()
            } else {
                current.append(id)
            }
        }
        flush()
        return segments
    }

    private func hasMessageBreakInTransparentRoot(_ id: Int, depth: Int) -> Bool {
        guard depth <= 4, let el = element(for: id) else { return false }
        if el.type == "message-break" { return true }
        let isTransparent = el.type == "col" || (el.type == "card" && el.props["variant"]?.stringValue == "clear")
        guard isTransparent else { return false }
        return el.children.contains { hasMessageBreakInTransparentRoot($0, depth: depth + 1) }
    }

    private func isEmptySegmentNode(_ id: Int) -> Bool {
        guard let node = nodes[id] else { return true }
        switch node {
        case let .text(t):
            return t.text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        case let .element(el):
            if el.type == "message-break" { return true }
            if el.type == "markdown" {
                let propText = el.props["children"]?.stringValue ?? ""
                let childText = collectPlainText(nodeId: id)
                return propText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                    && childText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            }
            return false
        }
    }

    public func node(for id: Int) -> VirtualNode? {
        nodes[id]
    }

    public func element(for id: Int) -> VirtualElementNode? {
        guard case let .element(e)? = nodes[id] else { return nil }
        return e
    }

    public mutating func recordError(_ error: SandboxError, fatal: Bool = false) {
        surfaceState.lastError = error
        if fatal || error.code == WidgetStateLimits.stepLimitErrorCode {
            surfaceState.isFatal = true
        }
    }

    public mutating func recordNodeErrors(_ errors: [NodeErrorRecord]) {
        surfaceState.nodeErrors = errors
    }

    public mutating func recordAnomalies(_ anomalies: [RenderAnomaly]) {
        surfaceState.anomalies = anomalies
    }

    /// Applies incremental ops. Returns `false` if `generation` is stale and dropped.
    @discardableResult
    public mutating func apply(_ ops: [PatchOp], generation: Int) -> Bool {
        if generation < self.generation {
            return false
        }
        self.generation = generation
        surfaceState.lastError = nil
        surfaceState.isFatal = false

        let maxNodes = 10_000
        for op in ops {
            switch op {
            case let .createElement(id, type):
                if nodes[id] != nil {
                    destroySubtree(id: id)
                } else if nodes.count >= maxNodes {
                    continue
                }
                nodes[id] = .element(VirtualElementNode(id: id, type: type))

            case let .createText(id, text):
                if nodes[id] != nil {
                    destroySubtree(id: id)
                } else if nodes.count >= maxNodes {
                    continue
                }
                nodes[id] = .text(VirtualTextNode(id: id, text: text))

            case let .destroyNode(id):
                destroySubtree(id: id)

            case let .moveNode(id, parentId, index):
                guard var node = nodes[id] else { continue }
                if parentId == 0 {
                    detachFromParent(node)
                    node.parentId = 0
                    nodes[id] = node
                    let clamped = max(0, min(index, rootIds.count))
                    rootIds.insert(id, at: clamped)
                } else {
                    if parentId == id || isAncestor(id, of: parentId) { continue }
                    guard case var .element(parent)? = nodes[parentId] else { continue }
                    detachFromParent(node)
                    node.parentId = parentId
                    nodes[id] = node
                    let clamped = max(0, min(index, parent.children.count))
                    parent.children.insert(id, at: clamped)
                    nodes[parentId] = .element(parent)
                }

            case let .setProp(id, name, value):
                guard case var .element(el)? = nodes[id] else { continue }
                if value == .null {
                    el.props.removeValue(forKey: name)
                } else {
                    el.props[name] = value
                }
                nodes[id] = .element(el)

            case let .setText(id, text):
                guard case var .text(t)? = nodes[id] else { continue }
                t.text = text
                nodes[id] = .text(t)
            }
        }
        return true
    }

    private mutating func detachFromParent(_ node: VirtualNode) {
        guard let parentId = node.parentId else { return }
        if parentId == 0 {
            if let idx = rootIds.firstIndex(of: node.id) {
                rootIds.remove(at: idx)
            }
        } else if case var .element(parent)? = nodes[parentId] {
            if let idx = parent.children.firstIndex(of: node.id) {
                parent.children.remove(at: idx)
                nodes[parentId] = .element(parent)
            }
        }
    }

    private func isAncestor(_ candidateAncestorId: Int, of nodeId: Int) -> Bool {
        var visited = Set<Int>()
        var cur: Int? = nodeId
        while let current = cur, current != 0 {
            if current == candidateAncestorId { return true }
            if !visited.insert(current).inserted { return true }
            cur = nodes[current]?.parentId
        }
        return false
    }

    private mutating func destroySubtree(id: Int) {
        var visited = Set<Int>()
        destroySubtree(id: id, visited: &visited)
    }

    private mutating func destroySubtree(id: Int, visited: inout Set<Int>) {
        guard visited.insert(id).inserted else { return }
        guard let node = nodes[id] else { return }
        detachFromParent(node)
        if case let .element(el) = node {
            for childId in el.children {
                destroySubtree(id: childId, visited: &visited)
            }
        }
        nodes.removeValue(forKey: id)
    }

    public func findElements(ofType type: String) -> [VirtualElementNode] {
        var out: [VirtualElementNode] = []
        for id in nodes.keys.sorted() {
            if case let .element(el)? = nodes[id], el.type == type {
                out.append(el)
            }
        }
        return out
    }

    public func collectPlainText(nodeId: Int) -> String {
        var visited = Set<Int>()
        return collectPlainText(nodeId: nodeId, visited: &visited)
    }

    private func collectPlainText(nodeId: Int, visited: inout Set<Int>) -> String {
        guard visited.insert(nodeId).inserted else { return "" }
        guard let node = nodes[nodeId] else { return "" }
        switch node {
        case let .text(t):
            return t.text
        case let .element(el):
            if el.type == "math" {
                return el.props["value"]?.stringValue ?? ""
            }
            return el.children.map { collectPlainText(nodeId: $0, visited: &visited) }.joined()
        }
    }

    /// Live copy semantics: exports the current interactive tree state to clean Markdown.
    public func exportMarkdown() -> String {
        var visited = Set<Int>()
        return rootIds
            .map { renderMarkdown(nodeId: $0, visited: &visited) }
            .filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            .joined(separator: "\n\n")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private func renderMarkdown(nodeId: Int, visited: inout Set<Int>) -> String {
        guard visited.insert(nodeId).inserted else { return "" }
        guard let node = nodes[nodeId] else { return "" }
        switch node {
        case let .text(t):
            return t.text
        case let .element(el):
            let semantics = PrimitiveRegistry.copySemantics(for: el.type)
            func childParts() -> [String] {
                el.children
                    .map { renderMarkdown(nodeId: $0, visited: &visited) }
                    .filter { !$0.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
            }

            switch semantics {
            case .omit:
                return ""
            case .inlineJoin, .transparent:
                return childParts().joined(separator: " ")
            case .blockJoin:
                return childParts().joined(separator: "\n\n")
            case .heading:
                let rawLevel = el.props["level"]?.intValue ?? 2
                let level = max(1, min(3, rawLevel))
                let text = childParts().joined().trimmingCharacters(in: .whitespacesAndNewlines)
                return text.isEmpty ? "" : "\(String(repeating: "#", count: level)) \(text)"
            case .text:
                let text = childParts().joined().trimmingCharacters(in: .whitespacesAndNewlines)
                if text.isEmpty { return "" }
                if el.props["strong"]?.boolValue == true { return "**\(text)**" }
                if el.props["italic"]?.boolValue == true { return "*\(text)*" }
                return text
            case .badge:
                let text = childParts().joined().trimmingCharacters(in: .whitespacesAndNewlines)
                return text.isEmpty ? "" : "[\(text)]"
            case .markdownRaw:
                let raw = el.props["children"]?.stringValue ?? childParts().joined()
                return raw.trimmingCharacters(in: .whitespacesAndNewlines)
            case .labelOmitDecorative:
                let label = el.props["label"]?.stringValue ?? childParts().joined()
                return label.trimmingCharacters(in: .whitespacesAndNewlines)
            case .inputValue:
                let value = el.props["value"]?.stringValue ?? el.props["defaultValue"]?.stringValue ?? ""
                return value.trimmingCharacters(in: .whitespacesAndNewlines)
            case .checkboxTask:
                let checked = el.props["checked"]?.boolValue ?? (el.props["defaultChecked"]?.boolValue ?? false)
                let label = (el.props["label"]?.stringValue ?? childParts().joined())
                    .trimmingCharacters(in: .whitespacesAndNewlines)
                return "- [\(checked ? "x" : " ")] \(label)"
            case .selectedOption:
                let val = el.props["value"]?.stringValue ?? el.props["defaultValue"]?.stringValue ?? ""
                if val.isEmpty { return "" }
                if let options = el.props["options"]?.arrayValue {
                    for opt in options {
                        if let obj = opt.objectValue,
                           obj["value"]?.stringValue == val,
                           let label = obj["label"]?.stringValue {
                            return label
                        }
                    }
                }
                return val
            case .sliderValue:
                if let val = el.props["value"] ?? el.props["defaultValue"] {
                    return val.displayString
                }
                return ""
            case .markdownTable:
                guard let cols = el.props["columns"]?.arrayValue else { return "" }
                let parsedCols: [(key: String, label: String)] = cols.compactMap { col in
                    guard let obj = col.objectValue, let key = obj["key"]?.stringValue, !key.isEmpty else {
                        return nil
                    }
                    let label = obj["label"]?.stringValue ?? key
                    return (key, label)
                }
                guard !parsedCols.isEmpty else { return "" }
                var lines: [String] = [
                    "| " + parsedCols.map(\.label).joined(separator: " | ") + " |",
                    "| " + parsedCols.map { _ in "---" }.joined(separator: " | ") + " |",
                ]
                if let rows = el.props["rows"]?.arrayValue {
                    for row in rows {
                        guard let obj = row.objectValue else { continue }
                        let cells = parsedCols.map { col in
                            obj[col.key]?.displayString ?? ""
                        }
                        lines.append("| " + cells.joined(separator: " | ") + " |")
                    }
                }
                return lines.joined(separator: "\n")
            case .imageAlt:
                let alt = el.props["alt"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                return alt.isEmpty ? "" : "![\(alt)]"
            case .chartSummary:
                if let series = el.props["series"]?.arrayValue {
                    let labels = series.compactMap { s -> String? in
                        guard let obj = s.objectValue else { return nil }
                        return obj["label"]?.stringValue ?? obj["dataKey"]?.stringValue
                    }
                    if !labels.isEmpty {
                        return "Chart: " + labels.joined(separator: ", ")
                    }
                }
                return "Chart"
            case .mapMarkers:
                guard let markers = el.props["markers"]?.arrayValue else { return "" }
                return markers.compactMap { m -> String? in
                    guard let title = m.objectValue?["title"]?.stringValue, !title.isEmpty else { return nil }
                    return "- \(title)"
                }.joined(separator: "\n")
            case .mathRaw:
                let value = el.props["value"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                if value.isEmpty { return "" }
                return el.props["block"]?.boolValue == true ? "$$\n\(value)\n$$" : "$\(value)$"
            case .progressSummary:
                let maxVal = (el.props["max"]?.numberValue).flatMap { $0 > 0 ? $0 : nil } ?? 100
                let rawVal = el.props["value"]?.numberValue ?? 0
                let clamped = rawVal.isFinite ? min(max(rawVal, 0), maxVal) : 0
                let pct = Int(((clamped / maxVal) * 100).rounded())
                let label = el.props["label"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                let subtext = el.props["subtext"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                let main = label.isEmpty ? "\(pct)%" : "\(label): \(pct)%"
                return subtext.isEmpty ? main : "\(main) (\(subtext))"
            case .timelineList:
                var lines: [String] = []
                if let title = el.props["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
                    lines.append("### \(title)")
                }
                if let subtitle = el.props["subtitle"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !subtitle.isEmpty {
                    lines.append(subtitle)
                }
                if let items = el.props["items"]?.arrayValue {
                    for raw in items {
                        guard let obj = raw.objectValue else { continue }
                        let itemTitle = obj["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                        let time = (obj["time"]?.stringValue ?? obj["step"]?.stringValue ?? "")
                            .trimmingCharacters(in: .whitespacesAndNewlines)
                        let desc = obj["description"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
                        let head = time.isEmpty ? itemTitle : "**\(time)** \(itemTitle)"
                        if !head.isEmpty || !desc.isEmpty {
                            let suffix = desc.isEmpty ? "" : " — \(desc)"
                            lines.append("- \(head)\(suffix)".trimmingCharacters(in: .whitespaces))
                        }
                    }
                }
                return lines.joined(separator: "\n")
            case .collapsible:
                var parts: [String] = []
                if let title = el.props["title"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
                    parts.append("### \(title)")
                }
                if let subtitle = el.props["subtitle"]?.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines), !subtitle.isEmpty {
                    parts.append(subtitle)
                }
                parts.append(contentsOf: childParts())
                return parts.joined(separator: "\n\n")
            }
        }
    }
}
