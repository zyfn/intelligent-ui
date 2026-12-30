import SwiftUI
import IntelligentUI
import MarkdownUI
import UIKit

struct ChatMessageView: View {
    let message: ChatMessage
    let streaming: Bool
    let assistantUsesBubbles: Bool
    let baseURL: URL?
    let action: (ActionEnvelope) -> Void
    @State private var sourcePreview: MessageSourcePreview?

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            if message.role == "user" {
                HStack(alignment: .top) {
                    Spacer(minLength: 52)
                    Text(message.content)
                        .font(.body).foregroundStyle(.white)
                        .padding(.horizontal, 16).padding(.vertical, 12)
                        .background(Color(white: 0.14), in: UnevenRoundedRectangle(
                            topLeadingRadius: 20, bottomLeadingRadius: 20,
                            bottomTrailingRadius: 6, topTrailingRadius: 20))
                }
            } else {
                Group {
                    if let program = message.uiProgram {
                        IntelligentUIView(payload: program, strings: .chinese, baseURL: baseURL, onAction: action)
                    } else {
                        let text = streaming ? ChatStreamPreview.prefix(message.content) : message.content
                        if text.isEmpty && streaming { Text("正在思考···").foregroundStyle(.secondary) }
                        else { Markdown(text).frame(maxWidth: .infinity, alignment: .leading).textSelection(.enabled) }
                    }
                }
                .padding(assistantUsesBubbles ? 14 : 0)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(Color(.secondarySystemBackground).opacity(assistantUsesBubbles ? 1 : 0), in: RoundedRectangle(cornerRadius: 16))
            }
            if !streaming && message.role == "assistant" && (!message.content.isEmpty || message.uiProgram != nil) {
                HStack {
                    Spacer()
                    Menu {
                        Button("复制消息", systemImage: "doc.on.doc") { UIPasteboard.general.string = displayText }
                        Button("查看消息源码", systemImage: "chevron.left.forwardslash.chevron.right") {
                            sourcePreview = MessageSourcePreview(source: message.content)
                        }.disabled(message.content.isEmpty)
                    } label: { Image(systemName: "ellipsis").padding(10).contentShape(Rectangle()) }
                    .foregroundStyle(.secondary).accessibilityLabel("消息操作")
                }
            }
        }
        .contextMenu {
            if !streaming { Button("复制消息", systemImage: "doc.on.doc") { UIPasteboard.general.string = displayText } }
        }
        .sheet(item: $sourcePreview) { preview in MessageSourceView(source: preview.source) }
    }

    private var displayText: String {
        message.uiProgram?.fallbackMarkdown.isEmpty == false ? (message.uiProgram?.fallbackMarkdown ?? "") : message.content
    }
}

private struct MessageSourcePreview: Identifiable { let id = UUID(); let source: String }

private struct MessageSourceView: View {
    let source: String
    @Environment(\.dismiss) private var dismiss
    var body: some View {
        NavigationStack {
            ScrollView([.horizontal, .vertical]) { Text(source).font(.system(.callout, design: .monospaced)).textSelection(.enabled).padding(20) }
                .navigationTitle("消息源码").navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { Button("复制") { UIPasteboard.general.string = source } }
                    ToolbarItem(placement: .topBarTrailing) { Button("完成") { dismiss() } }
                }
        }.tint(.primary)
    }
}
