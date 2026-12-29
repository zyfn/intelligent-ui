import IntelligentUICore
import SwiftUI

// A drag, tab switch or edit is synchronous to the user. The remote echo
// crosses the sandbox asynchronously. Finishing a gesture does not make
// the previously rendered prop an acknowledgement of the last edit.
extension OptimisticControlState {
    mutating func settle(_ remote: Value?, for revision: Int) {
        guard pendingGeneration == revision, hasPendingEvent else { return }
        commitInteractionFinished(remoteValue: remote)
    }
}

extension IntelligentUIRenderConfig {
    func sendEdit(_ node: Int, _ callback: Int, _ next: PropValue) -> AsyncStream<PropValue> {
        ControlReceipt.dispatch(node: node, callback: callback) {
            onCallback(callback, [next])
        }
    }
}

private struct PendingControlEdit<Value: Equatable & Sendable>: Equatable {
    let revision: Int
    let remote: Value?
}

private struct ControlFeedback<Value: Equatable & Sendable>: ViewModifier {
    @Binding var local: OptimisticControlState<Value>
    let remote: Value?
    let editing: Bool
    let response: AsyncStream<PropValue>?
    let decode: @Sendable (PropValue) -> Value?
    @State private var untracked: Int?

    func body(content: Content) -> some View {
        let revision = local.pendingGeneration
        let tracked = response != nil && untracked != revision
        let pending = !editing && local.hasPendingEvent && !tracked
            ? PendingControlEdit(revision: local.pendingGeneration, remote: remote) : nil
        content
            .onChange(of: remote) { _, value in
                // An earlier crossing of the same step is not a release.
                if !local.hasPendingEvent { local.syncFromSandbox(value) }
            }
            .task(id: revision) {
                guard let response, local.hasPendingEvent else { return }
                // This result belongs to this edit, even if the user passed
                // the same value earlier in a drag (10 → 20 → 10).
                var iterator = response.makeAsyncIterator()
                let confirmed = await iterator.next()
                guard !Task.isCancelled, revision == local.pendingGeneration else { return }
                if let confirmed {
                    local.settle(decode(confirmed), for: revision)
                } else {
                    untracked = revision
                }
            }
            .task(id: pending) {
                guard let pending else { return }
                if pending.remote != nil {
                    // A host may reject or normalize an edit without ever
                    // producing an exact echo. Wait only after input settles.
                    // A fresh edit, remote prop or disappearance cancels us.
                    do { try await Task.sleep(for: .milliseconds(450)) }
                    catch { return }
                }
                guard !Task.isCancelled else { return }
                local.settle(pending.remote, for: pending.revision)
            }
    }
}

extension View {
    func controlFeedback<Value: Equatable & Sendable>(
        _ state: Binding<OptimisticControlState<Value>>, remote: Value?,
        editing: Bool = false, response: AsyncStream<PropValue>? = nil,
        decode: @escaping @Sendable (PropValue) -> Value? = { _ in nil }
    ) -> some View {
        modifier(ControlFeedback(local: state, remote: remote, editing: editing,
                                 response: response, decode: decode))
    }

    func invalidInput(_ invalid: Bool, config: IntelligentUIRenderConfig) -> some View {
        self
            .padding(.trailing, invalid ? 26 : 0)
            .overlay(alignment: .trailing) {
                if invalid {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(config.tokens.semanticForegroundColor(for: "danger"))
                        .padding(.trailing, 4)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
            }
            .accessibilityHint(invalid ? config.strings.invalidInput : "")
    }
}
