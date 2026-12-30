import Foundation

/// Package-local completion for a UI edit. The regular SwiftUI host passes
/// callbacks down through a Task. Task-local values follow this work across
/// actors without changing the public callback or the six-op wire format.
///
/// The sender lives only for that invocation. A host that handles the event
/// itself (or dispatches on a detached queue) releases it without yielding, so
/// the view falls back to reconciling the controlled value after input settles.
package final class ControlReceipt: @unchecked Sendable {
    @TaskLocal package static var current: ControlReceipt?

    private let lock = NSLock()
    private var result: PropValue?
    private let node: Int
    private let callback: Int
    private let continuation: AsyncStream<PropValue>.Continuation

    private init(node: Int, callback: Int, continuation: AsyncStream<PropValue>.Continuation) {
        self.node = node
        self.callback = callback
        self.continuation = continuation
    }

    package static func dispatch(node: Int, callback: Int, send: () -> Void) -> AsyncStream<PropValue> {
        let pair = AsyncStream.makeStream(of: PropValue.self, bufferingPolicy: .bufferingNewest(1))
        let receipt = ControlReceipt(node: node, callback: callback, continuation: pair.continuation)
        $current.withValue(receipt, operation: send)
        return pair.stream
    }

    package func stage(callback id: Int, resolved: Int, from store: VirtualNodeStore) {
        guard callback == id, let element = store.element(for: node),
              element.props["onChange"]?.callbackId == resolved else {
            continuation.finish()
            return
        }
        let prop = element.type == "checkbox" ? "checked" : "value"
        lock.withLock { result = element.props[prop] ?? .null }
    }

    // A task inheriting this receipt may cross the sandbox actor before
    // its host publishes the new snapshot. Deliver only after publication.
    package func publish() {
        let value = lock.withLock { let v = result; result = nil; return v }
        if let value { continuation.yield(value) }
        continuation.finish()
    }

    deinit { publish() }
}
