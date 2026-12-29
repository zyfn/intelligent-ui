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

private struct PendingControlEdit<Value: Equatable & Sendable>: Equatable {
    let revision: Int
    let remote: Value?
}

private struct ControlFeedback<Value: Equatable & Sendable>: ViewModifier {
    @Binding var local: OptimisticControlState<Value>
    let remote: Value?
    let editing: Bool
    let keepEchoWhileEditing: Bool

    func body(content: Content) -> some View {
        let pending = !editing && local.hasPendingEvent
            ? PendingControlEdit(revision: local.pendingGeneration, remote: remote) : nil
        content
            .onChange(of: remote) { _, value in
                // An earlier crossing of the same step is not a release.
                if !editing || keepEchoWhileEditing || !local.hasPendingEvent {
                    local.syncFromSandbox(value)
                }
            }
            .task(id: pending) {
                guard let pending else { return }
                if let remote = pending.remote, remote != local.value {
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
        editing: Bool = false, keepEchoWhileEditing: Bool = true
    ) -> some View {
        modifier(ControlFeedback(local: state, remote: remote, editing: editing,
                                 keepEchoWhileEditing: keepEchoWhileEditing))
    }

    func invalidInput(_ invalid: Bool, config: IntelligentUIRenderConfig) -> some View {
        self
            .padding(.trailing, invalid ? 26 : 0)
            .overlay(alignment: .trailing) {
                if invalid {
                    Image(systemName: "exclamationmark.circle.fill")
                        .font(.system(size: 16, weight: .medium))
                        .foregroundStyle(config.tokens.dangerColor.swiftUIColor)
                        .padding(.trailing, 4)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                }
            }
            .accessibilityHint(invalid ? config.strings.invalidInput : "")
    }
}
