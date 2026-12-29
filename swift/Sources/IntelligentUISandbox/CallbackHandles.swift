import Foundation
import IntelligentUICore

/// Callback numbers on the wire belong to one reconciler. They restart at
/// one after an eviction or a VM recycle. Never expose those numbers as the
/// identity of a UI gesture. Only the controller translates between domains.
struct CallbackHandles {
    struct Target: Equatable {
        let node: Int
        let property: String
        let wire: Int
    }

    private final class Sequence: @unchecked Sendable {
        private let lock = NSLock()
        private var issued = 0
        func next() -> Int {
            lock.withLock {
                issued += 1
                return issued
            }
        }
    }

    private static let handles = Sequence()
    private(set) var active: [Int: Target] = [:]

    mutating func apply(_ ops: [PatchOp], to store: inout VirtualNodeStore, generation: Int) {
        guard generation >= store.generation else { return }
        var translated = ops
        var structureChanged = false
        for (index, op) in ops.enumerated() {
            switch op {
            case let .setProp(node, name, .callback(wire)):
                let handle = Self.handles.next()
                active[handle] = Target(node: node, property: name, wire: wire)
                translated[index] = .setProp(id: node, name: name, value: .callback(handle))
                structureChanged = true
            case .destroyNode, .createElement, .createText:
                structureChanged = true
            case let .setProp(_, name, _):
                if name.hasPrefix("on") { structureChanged = true }
            default: break
            }
        }
        store.apply(translated, generation: generation)
        if structureChanged && !active.isEmpty {
            active = active.filter { handle, target in
                store.element(for: target.node)?.props[target.property]?.callbackId == handle
            }
        }
    }

    /// Retain transparent recovery for a lone, stateful, unchanged local
    /// control. A restored surface with multiple handlers is ambiguous. Do
    /// not infer closure identity from matching labels or array positions.
    func restoredLocalTarget(_ old: Target, handle: Int, previous: VirtualNodeStore,
                             restored: VirtualNodeStore) -> Target? {
        guard active.count == 1, let target = active.values.first, target == old,
              previous.hasValidTree, previous.surfaceState.lastError == nil else { return nil }
        var comparable = restored
        comparable.apply([.setProp(id: target.node, name: target.property, value: .callback(handle))],
                         generation: restored.generation)
        return comparable == previous ? target : nil
    }
}
