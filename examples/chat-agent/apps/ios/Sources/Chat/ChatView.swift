import SwiftUI

struct ChatView: View {
    @StateObject private var model = ChatViewModel()
    @AppStorage("chat.useBubbles") private var assistantUsesBubbles = true
    @State private var isSidebarPresented = false
    @State private var followsLatest = true
    @State private var draftRequest: ChatDraftRequest?
    @FocusState private var focused: Bool
    private let accent = Color.primary
    private let examples = [
        ("行程规划", "帮我安排一个轻松的周末计划，用清晰的日程展示。"),
        ("数据分析", "我有一组示例数据：一月 12、二月 18、三月 15、四月 24。帮我展示趋势并总结。"),
        ("生活建议", "我想建立一套简单的晨间习惯，帮我制定一个可执行的计划。"),
        ("预算调整", "帮我用滑块调整周末出游预算，并根据选定预算继续规划。"),
    ]

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollViewReader { proxy in
                    ScrollView {
                        VStack(alignment: .leading, spacing: 26) {
                            if model.active?.messages.isEmpty != false { emptyState }
                            ForEach(model.active?.messages ?? []) { message in
                                ChatMessageView(message: message,
                                    streaming: model.isStreaming && message.id == model.active?.messages.last?.id && message.role == "assistant",
                                    assistantUsesBubbles: assistantUsesBubbles, baseURL: model.baseURL,
                                    action: { model.handle($0, sourceMessage: message) })
                                    .id(message.id)
                            }
                            Color.clear.frame(height: 1).id("bottom")
                        }.padding(.horizontal, 14).padding(.vertical, 16)
                    }
                    .background(Color(.systemBackground))
                    .scrollDismissesKeyboard(.interactively)
                    .simultaneousGesture(DragGesture(minimumDistance: 8).onChanged { _ in
                        followsLatest = false
                    })
                    .onChange(of: model.active?.messages.last?.id) {
                        followsLatest = true
                        proxy.scrollTo("bottom", anchor: .bottom)
                    }
                    .onChange(of: model.active?.messages.last?.content) {
                        if model.isStreaming && followsLatest { proxy.scrollTo("bottom", anchor: .bottom) }
                    }
                    .overlay(alignment: .bottomTrailing) {
                        if !followsLatest {
                            Button {
                                followsLatest = true
                                proxy.scrollTo("bottom", anchor: .bottom)
                            } label: {
                                Image(systemName: "arrow.down").padding(12)
                                    .background(.regularMaterial, in: Circle())
                            }
                            .accessibilityLabel("回到最新消息")
                            .padding(12)
                        }
                    }
                }
                if let error = model.error { Text(error).font(.caption).foregroundStyle(.red).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 20).padding(.bottom, 8) }
                ChatComposer(draftRequest: draftRequest, isSending: model.isStreaming,
                             isChangingModel: model.isChangingModel, isLoadingSession: model.isLoadingSession,
                             focus: $focused, onSend: { await model.send($0) })
            }
            .navigationTitle("个人助理")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .principal) {
                    ChatModelPicker(models: model.modelCatalog?.models ?? [],
                                    selectedModelID: model.selectedModelID,
                                    isChangingModel: model.isChangingModel, isBusy: model.isBusy,
                                    onSelect: { id in Task { await model.selectModel(id) } })
                }
                ToolbarItem(placement: .topBarLeading) {
                    Button {
                        focused = false
                        isSidebarPresented = true
                    } label: { Image(systemName: "line.3.horizontal").foregroundStyle(accent) }
                    .accessibilityLabel("打开侧栏")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { Task { await model.newChat() } } label: { Image(systemName: "square.and.pencil").foregroundStyle(accent) }
                        .disabled(model.isBusy).accessibilityLabel("新建对话")
                }
            }
            .task { await model.refresh() }
        }
        .tint(accent)
        .accessibilityHidden(isSidebarPresented)
        .overlay(alignment: .leading) {
            if isSidebarPresented {
                GeometryReader { geometry in
                    ZStack(alignment: .leading) {
                        Button { isSidebarPresented = false } label: {
                            Color.black.opacity(0.2).ignoresSafeArea()
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("关闭侧栏遮罩")
                        ChatSidebar(
                            sessions: model.sessions,
                            selectedSessionID: model.active?.id,
                            isBusy: model.isBusy,
                            assistantUsesBubbles: $assistantUsesBubbles,
                            onNewChat: {
                                isSidebarPresented = false
                                Task { await model.newChat() }
                            },
                            onRefresh: { Task { await model.refresh() } },
                            onSelect: { session in
                                isSidebarPresented = false
                                Task { await model.select(session) }
                            },
                            onClose: { isSidebarPresented = false }
                        )
                        .frame(width: min(320, geometry.size.width * 0.84))
                        .tint(accent)
                    }
                }
            }
        }
    }

    private var emptyState: some View {
        VStack(alignment: .leading, spacing: 18) {
            Text("有什么可以帮你？").font(.title2.bold())
            Text("自然对话，探索不同场景。也可以从下面的示例开始。")
                .foregroundStyle(.secondary)
            ForEach(examples, id: \.0) { label, prompt in
                Button { draftRequest = ChatDraftRequest(text: prompt) } label: {
                    HStack { Text(label); Spacer(); Image(systemName: "chevron.right").font(.caption) }
                        .padding(14).background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 10))
                }.buttonStyle(.plain)
            }
        }.frame(maxWidth: .infinity, alignment: .leading).padding(.top, 32)
    }

}
