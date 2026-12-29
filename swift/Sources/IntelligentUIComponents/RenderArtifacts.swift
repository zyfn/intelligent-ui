import Foundation
import IntelligentUICore
import SwiftUI

/// Cache only immutable parsing results. Never retain a session, binding or
/// rendered view. Styling is applied after lookup so a theme change is live.
final class SourceArtifacts<Value: Sendable>: @unchecked Sendable {
    private final class Entry: NSObject {
        let value: Value
        init(_ value: Value) { self.value = value }
    }

    // NSCache provides concurrent lookup, automatic eviction under pressure,
    // and both an entry cap and a source-weighted cost cap.
    private let entries = NSCache<NSString, Entry>()
    private let limit: Int

    init(count: Int, cost: Int, maxEntryBytes: Int = 32_768) {
        entries.countLimit = count
        entries.totalCostLimit = cost
        limit = maxEntryBytes
    }

    func value(for source: String, build: () -> Value) -> Value {
        let bytes = source.utf8.count
        guard bytes > 0, bytes <= limit else { return build() }
        let key = source as NSString
        if let existing = entries.object(forKey: key) { return existing.value }
        let created = build()
        entries.setObject(Entry(created), forKey: key, cost: 128 + bytes * 8)
        return created
    }
}

// Only opt in leaves that depend on value-semantic props and visual tokens.
// A control, a view that resolves child IDs via the store, or one that captures
// a host callback must not opt in. SwiftUI still tracks state and environment.
protocol VisualLeaf: View, Equatable {
    nonisolated var element: VirtualElementNode { get }
    nonisolated var config: IntelligentUIRenderConfig { get }
}

extension VisualLeaf {
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.element == rhs.element && lhs.config.tokens == rhs.config.tokens
            && lhs.config.strings == rhs.config.strings
    }
}

extension ChartPrimitiveView: VisualLeaf {}
extension TablePrimitiveView: VisualLeaf {}
extension TimelinePrimitiveView: VisualLeaf {}
extension MathPrimitiveView: VisualLeaf {}

extension MarkdownBlockContentView: Equatable {
    nonisolated public static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.raw == rhs.raw && lhs.config.theme == rhs.config.theme
            && lhs.config.tokens == rhs.config.tokens && lhs.config.strings == rhs.config.strings
    }
}

// These views only draw their own immutable inline or vector content. Their
// root element can be unchanged while a descendant gets a setText/setProp.
// Compare that branch, never the generation or an entire retained transcript.
// Interaction, media, navigation and container views deliberately opt out.
protocol PassiveBranch: View, Equatable {
    nonisolated var element: VirtualElementNode { get }
    nonisolated var store: VirtualNodeStore { get }
    nonisolated var config: IntelligentUIRenderConfig { get }
}

extension PassiveBranch {
    nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        guard lhs.element == rhs.element,
              lhs.config.tokens == rhs.config.tokens,
              lhs.config.theme == rhs.config.theme,
              lhs.config.strings == rhs.config.strings else { return false }
        var pending = lhs.element.children
        var remaining = lhs.store.nodeCount
        while let id = pending.popLast() {
            guard remaining > 0, let old = lhs.store.node(for: id), old == rhs.store.node(for: id) else { return false }
            remaining -= 1
            if case let .element(node) = old { pending.append(contentsOf: node.children) }
        }
        return true
    }
}

extension TitlePrimitiveView: PassiveBranch {}
extension TextPrimitiveView: PassiveBranch {}
extension BadgePrimitiveView: PassiveBranch {}
extension SvgPrimitiveView: PassiveBranch {}
