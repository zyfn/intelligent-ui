import SwiftUI

struct ChatDraftRequest: Equatable {
    let id = UUID()
    let text: String
}

struct ChatComposer: View {
    let draftRequest: ChatDraftRequest?
    let isSending: Bool
    let isChangingModel: Bool
    let isLoadingSession: Bool
    let focus: FocusState<Bool>.Binding
    let onSend: (String) async -> Bool
    @State private var draft = ""
    @State private var isSubmitting = false

    private var isBusy: Bool { isSending || isChangingModel || isLoadingSession || isSubmitting }
    private var canSend: Bool { !isBusy && !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(alignment: .bottom, spacing: 10) {
                // Native composition and draft state stay local while the chat streams.
                Text(draft.isEmpty ? " " : draft + "\u{200B}")
                    .font(.body).lineLimit(1...6)
                    .padding(.horizontal, 5).padding(.vertical, 8)
                    .frame(maxWidth: .infinity, minHeight: 40, alignment: .topLeading)
                    .hidden().accessibilityHidden(true)
                    .overlay {
                        TextEditor(text: $draft)
                            .font(.body)
                            .scrollContentBackground(.hidden)
                            .focused(focus)
                            .accessibilityLabel("消息输入框")
                    }
                    .overlay(alignment: .topLeading) {
                        if draft.isEmpty {
                            Text("说说你想做什么…")
                                .font(.body).foregroundStyle(.secondary)
                                .padding(.horizontal, 5).padding(.vertical, 8)
                                .allowsHitTesting(false).accessibilityHidden(true)
                        }
                    }
                Button(action: send) {
                    Group {
                        if isBusy { ProgressView().tint(Color(.systemBackground)) }
                        else { Image(systemName: "arrow.up").font(.headline) }
                    }
                    .foregroundStyle(Color(.systemBackground))
                    .frame(width: 44, height: 44)
                    .background(Color.primary.opacity(canSend || isBusy ? 1 : 0.2), in: Circle())
                }
                .disabled(!canSend)
                .accessibilityLabel(isBusy ? "正在处理消息" : "发送消息")
                .keyboardShortcut(.return, modifiers: .command)
            }
            .padding(10)
            .background(.background, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(Color(.separator).opacity(0.3)))
            if isSending || isSubmitting {
                Text("正在回复，可继续输入下一条消息")
                    .font(.caption).foregroundStyle(.secondary).padding(.horizontal, 10)
            }
        }
        .padding(.horizontal, 16).padding(.vertical, 10)
        .onChange(of: draftRequest) {
            guard let draftRequest else { return }
            draft = draftRequest.text
            focus.wrappedValue = true
        }
    }

    private func send() {
        guard canSend else { return }
        let text = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        isSubmitting = true
        draft = ""
        Task { @MainActor in
            let succeeded = await onSend(text)
            // A failed request must not overwrite a new draft typed meanwhile.
            if !succeeded && draft.isEmpty { draft = text }
            isSubmitting = false
        }
    }
}
