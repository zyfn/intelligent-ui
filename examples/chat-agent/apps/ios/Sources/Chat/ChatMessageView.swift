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
        Group {
            if message.role == "user" {
                VStack(alignment: .trailing, spacing: 6) {
                    if let date = (try? Date(message.createdAt, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
                        ?? (try? Date(message.createdAt, strategy: .iso8601)) {
                        Text(verbatim: date.formatted(.dateTime.locale(Locale(identifier: "zh_CN"))
                            .weekday(.wide).hour(.twoDigits(amPM: .omitted)).minute(.twoDigits)))
                            .font(.subheadline)
                            .padding(.trailing, 20)
                    }
                    BubbleRow(outgoing: true) {
                        Text(message.content)
                            .lineSpacing(5)
                            .foregroundStyle(.white)
                            .textSelection(.enabled)
                    }
                }
            } else if let program = message.uiProgram {
                ProgramReply(payload: program, bubbles: assistantUsesBubbles, baseURL: baseURL, action: action)
                    .id(program.programId)
            } else {
                let text = streaming ? ChatStreamPreview.prefix(message.content) : message.content
                BubbleRow(enabled: assistantUsesBubbles) {
                    if text.isEmpty && streaming {
                        Text("正在思考…").foregroundStyle(.secondary)
                    } else {
                        Markdown(text).textSelection(.enabled)
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contextMenu {
            if !streaming {
                Button("复制消息", systemImage: "doc.on.doc") { UIPasteboard.general.string = displayText }
                if message.role == "assistant" {
                    Button("查看消息源码", systemImage: "chevron.left.forwardslash.chevron.right") {
                        sourcePreview = MessageSourcePreview(source: message.content)
                    }
                }
            }
        }
        .sheet(item: $sourcePreview) { preview in MessageSourceView(source: preview.source) }
    }

    private var displayText: String {
        message.uiProgram?.fallbackMarkdown.isEmpty == false ? (message.uiProgram?.fallbackMarkdown ?? "") : message.content
    }
}

private struct BubbleRow<Content: View>: View {
    var outgoing = false
    var enabled = true
    @ViewBuilder let content: () -> Content
    @Environment(\.colorScheme) private var scheme

    private var fill: Color {
        if outgoing { return .black }
        return scheme == .dark ? Color(.secondarySystemBackground) : Color(red: 0.917, green: 0.92, blue: 0.93)
    }

    var body: some View {
        HStack(alignment: .top, spacing: 0) {
            if outgoing { Spacer(minLength: 58) }
            content()
                .padding(.horizontal, enabled ? (outgoing ? 18 : 15) : 0)
                .padding(.vertical, enabled ? 14 : 0)
                .background(enabled ? fill : .clear, in: RoundedRectangle(cornerRadius: 23, style: .continuous))
                .overlay(alignment: .bottomTrailing) {
                    if outgoing {
                        ZStack {
                            Circle().frame(width: 11, height: 11)
                            Circle().frame(width: 5, height: 5).offset(x: 9, y: 9)
                        }
                        .foregroundStyle(.primary.opacity(0.12))
                        .offset(x: 1, y: 11)
                        .accessibilityHidden(true)
                        .allowsHitTesting(false)
                    }
                }
            if !outgoing && enabled { Spacer(minLength: 20) }
        }
    }
}

// A boundary affects only presentation. All segments observe the same tree
// and route their events to the same runtime, including across style changes.
private struct ProgramReply: View {
    let payload: UIProgramPayload
    let bubbles: Bool
    let baseURL: URL?
    let action: (ActionEnvelope) -> Void
    @StateObject private var runtime = IntelligentUISessionRuntime()
    @Environment(\.colorScheme) private var scheme
    @Environment(\.horizontalSizeClass) private var sizeClass
    @Environment(\.locale) private var locale

    private var host: HostContext {
        HostContext(theme: scheme == .dark ? .dark : .light,
                    breakpoint: sizeClass == .regular ? .regular : .compact,
                    locale: locale.identifier.replacingOccurrences(of: "_", with: "-"))
    }

    var body: some View {
        let _ = {
            runtime.onAction = action
        }()
        let store = runtime.store
        let config = IntelligentUIRenderConfig(
            strings: .chinese, baseURL: baseURL,
            onCallback: { [weak runtime] id, args in
                Task { @MainActor in runtime?.dispatchCallback(callbackId: id, args: args) }
            },
            onAction: { value in
                Task { @MainActor in action(value) }
            })
        VStack(alignment: .leading, spacing: 12) {
            if !bubbles || store.surfaceState.shouldFallbackToMarkdown(hasValidTree: store.hasValidTree) {
                BubbleRow(enabled: bubbles) {
                    IntelligentUISurfaceView(store: store, fallbackMarkdown: payload.fallbackMarkdown, config: config)
                }
            } else {
                ForEach(store.messageSegments) { segment in
                    BubbleRow {
                        let surface = IntelligentUISurfaceView(store: store, fallbackMarkdown: payload.fallbackMarkdown,
                                                              config: config, nodeIds: segment.nodeIds)
                        let isCompactText = segment.nodeIds.allSatisfy { id in
                            switch store.node(for: id) {
                            case .text, nil: return true
                            case let .element(el): return ["text", "markdown", "title"].contains(el.type)
                            }
                        }
                        if isCompactText {
                            ViewThatFits(in: .horizontal) {
                                surface.fixedSize(horizontal: true, vertical: false)
                                surface
                            }
                        } else {
                            surface
                        }
                    }
                }
            }
        }
        .onAppear { apply() }
        .onChange(of: payload) { _, _ in apply() }
        .onChange(of: host) { _, next in runtime.updateHostContext(next) }
    }

    private func apply() {
        runtime.onAction = { value in action(value) }
        runtime.apply(payload: payload, hostContext: host)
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
