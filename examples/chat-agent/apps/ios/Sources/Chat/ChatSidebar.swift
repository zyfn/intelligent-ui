import SwiftUI

struct ChatSidebar: View {
    let sessions: [ChatSession]
    let selectedSessionID: String?
    let isBusy: Bool
    @Binding var assistantUsesBubbles: Bool
    let onNewChat: () -> Void
    let onRefresh: () -> Void
    let onSelect: (ChatSession) -> Void
    let onClose: () -> Void

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("对话").font(.headline)
                Spacer()
                Button("关闭侧栏", systemImage: "xmark", action: onClose)
                    .labelStyle(.iconOnly)
            }.padding(20)
            List {
                Section {
                    Button("新建对话", systemImage: "plus", action: onNewChat)
                        .disabled(isBusy)
                    Button("刷新会话列表", systemImage: "arrow.clockwise", action: onRefresh)
                        .disabled(isBusy)
                }
                Section("助理回复展示") {
                    Picker("助理回复展示方式", selection: $assistantUsesBubbles) {
                        Text("气泡").tag(true)
                        Text("无气泡").tag(false)
                    }.pickerStyle(.segmented)
                }
                if !sessions.isEmpty {
                    Section("最近对话") {
                        ForEach(sessions) { session in
                            Button { onSelect(session) } label: {
                                HStack {
                                    Text(session.title).lineLimit(2)
                                    Spacer()
                                    if session.id == selectedSessionID {
                                        Image(systemName: "checkmark").accessibilityHidden(true)
                                    }
                                }
                            }
                            .foregroundStyle(.primary)
                            .disabled(isBusy)
                        }
                    }
                }
            }.listStyle(.sidebar)
        }
        .background(.background)
        .overlay(alignment: .trailing) { Divider() }
    }
}
