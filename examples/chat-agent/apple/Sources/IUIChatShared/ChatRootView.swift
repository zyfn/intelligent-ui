import IntelligentUICore
import SwiftUI
#if os(iOS)
import UIKit

private struct EditingAnswer: FocusedValueKey {
    typealias Value = String
}

private extension FocusedValues {
    var editingAnswer: String? {
        get { self[EditingAnswer.self] }
        set { self[EditingAnswer.self] = newValue }
    }
}
#endif

private struct TranscriptHeight: PreferenceKey {
    static let defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) { value = nextValue() }
}

public struct ChatRootView: View {
    @StateObject private var viewModel = ChatViewModel()
    #if os(iOS)
    @FocusedValue(\.editingAnswer) private var editingAnswer
    #else
    private var editingAnswer: String? { nil }
    #endif
    @State private var composerText = ""
    @State private var showSettings = false
    @State private var showSidebarDrawer = false
    @State private var followsLatest = true
    @State private var personalStarters = Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true
    @State private var userScrolledAway = false
    #if DEBUG
    @State private var didApplyLaunchArgs = false
    #endif

    @Environment(\.colorScheme) private var systemColorScheme
    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @Environment(\.openURL) private var openURL

    public init() {}

    private var preferredScheme: ColorScheme? {
        switch viewModel.settings.appearance {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }

    private var effectiveIsDark: Bool {
        switch viewModel.settings.appearance {
        case .system: return systemColorScheme == .dark
        case .light: return false
        case .dark: return true
        }
    }

    private var canvasBackground: Color {
        effectiveIsDark
            ? Color(red: 0.0784, green: 0.0902, blue: 0.1255)
            : Color(red: 0.9608, green: 0.9608, blue: 0.9529)
    }

    private var currentHostContext: HostContext {
        HostContext(
            theme: effectiveIsDark ? .dark : .light,
            breakpoint: horizontalSizeClass == .regular ? .regular : .compact,
            locale: Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true ? "zh-CN" : "en-US"
        )
    }

    public var body: some View {
        Group {
            #if os(macOS)
            macOSLayout
            #else
            iOSLayout
            #endif
        }
        .preferredColorScheme(preferredScheme)
        .tint(.primary)
        .sheet(isPresented: $showSettings) {
            ConnectionSettingsView(viewModel: viewModel) {
                Task { await viewModel.bootstrap(hostContext: currentHostContext) }
            }
            .preferredColorScheme(preferredScheme)
        }
        .sheet(item: $viewModel.lightboxItem) { item in
            ChatImageLightboxSheet(item: item)
                .preferredColorScheme(.dark)
        }
        .task {
            applyPreBootstrapDebugArgsIfNeeded()
            await viewModel.bootstrap(hostContext: currentHostContext)
            await applyPostBootstrapDebugArgsIfNeeded()
        }
        .onChange(of: currentHostContext) { _, nextContext in
            viewModel.updateHostContext(nextContext)
        }
    }

    #if os(macOS)
    private var macOSLayout: some View {
        NavigationSplitView {
            SessionSidebarView(
                viewModel: viewModel,
                onNewChat: { viewModel.newChat() },
                onSelectSession: { id in Task { await viewModel.selectSession(id: id, hostContext: currentHostContext) } },
                onDeleteSession: { id in Task { await viewModel.deleteSession(id: id) } },
                onRefresh: { Task { await viewModel.refreshSessions() } },
                onOpenSettings: { showSettings = true }
            )
            .navigationSplitViewColumnWidth(min: 230, ideal: 260, max: 320)
        } detail: {
            chatStage
                .toolbar {
                    ToolbarItem(placement: .principal) {
                        modelPickerMenu
                    }
                    ToolbarItemGroup(placement: .primaryAction) {
                        Button {
                            viewModel.newChat()
                        } label: {
                            Image(systemName: "square.and.pencil")
                        }
                        .disabled(viewModel.isStreaming)
                        .help("New Chat")

                        Button {
                            showSettings = true
                        } label: {
                            Image(systemName: "slider.horizontal.3")
                        }
                        .help("Connection Settings")
                    }
                }
        }
    }
    #endif

    #if os(iOS)
    private var iOSLayout: some View {
        NavigationStack {
            chatStage
                .navigationTitle("")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) {
                        Button {
                            withAnimation(.easeInOut(duration: 0.22)) {
                                showSidebarDrawer = true
                            }
                        } label: {
                            Image(systemName: "line.3.horizontal")
                                .font(.system(size: 16, weight: .medium))
                                .foregroundStyle(.primary)
                        }
                        .accessibilityLabel(currentHostContext.locale == "zh-CN" ? "打开对话列表" : "Open sessions")
                    }
                    ToolbarItem(placement: .principal) {
                        modelPickerMenu
                    }
                    ToolbarItem(placement: .topBarTrailing) {
                        if editingAnswer != nil {
                            Button(currentHostContext.locale == "zh-CN" ? "完成" : "Done") {
                                UIApplication.shared.sendAction(#selector(UIResponder.resignFirstResponder),
                                                                to: nil, from: nil, for: nil)
                            }
                            .accessibilityIdentifier("chat.finish-editing")
                        } else {
                            Button {
                                viewModel.newChat()
                            } label: {
                                Image(systemName: "square.and.pencil")
                                    .font(.system(size: 16, weight: .medium))
                                    .foregroundStyle(.primary)
                            }
                            .disabled(viewModel.isStreaming)
                            .accessibilityLabel(currentHostContext.locale == "zh-CN" ? "新对话" : "New chat")
                        }
                    }
                }
        }
        .accessibilityHidden(showSidebarDrawer)
        .overlay(alignment: .leading) {
            if showSidebarDrawer {
                GeometryReader { geo in
                    ZStack(alignment: .leading) {
                        Button {
                            withAnimation(.easeInOut(duration: 0.2)) {
                                showSidebarDrawer = false
                            }
                        } label: {
                            Color.black.opacity(0.32).ignoresSafeArea()
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Dismiss sidebar")

                        SessionSidebarView(
                            viewModel: viewModel,
                            onNewChat: {
                                showSidebarDrawer = false
                                viewModel.newChat()
                            },
                            onSelectSession: { id in
                                showSidebarDrawer = false
                                Task { await viewModel.selectSession(id: id, hostContext: currentHostContext) }
                            },
                            onDeleteSession: { id in
                                Task { await viewModel.deleteSession(id: id) }
                            },
                            onRefresh: {
                                Task { await viewModel.refreshSessions() }
                            },
                            onOpenSettings: {
                                withAnimation(.easeInOut(duration: 0.2)) {
                                    showSidebarDrawer = false
                                }
                                showSettings = true
                            },
                            onClose: {
                                withAnimation(.easeInOut(duration: 0.2)) {
                                    showSidebarDrawer = false
                                }
                            }
                        )
                        .frame(width: min(304, geo.size.width * 0.82))
                        .shadow(color: Color.black.opacity(0.22), radius: 22, x: 4, y: 0)
                        .transition(.move(edge: .leading))
                    }
                }
            }
        }
    }
    #endif

    private var modelPickerMenu: some View {
        Menu {
            ForEach(viewModel.models) { model in
                Button {
                    viewModel.selectedModelId = model.id
                } label: {
                    let badge = model.mode == "demo" ? "Demo" : (model.configured ? "Live" : "Key needed")
                    if viewModel.selectedModelId == model.id {
                        Label("\(model.label) (\(badge))", systemImage: "checkmark")
                    } else {
                        Text("\(model.label) (\(badge))")
                    }
                }
            }
            if viewModel.models.isEmpty {
                Text("No models loaded")
            }
            Divider()
            Button {
                showSettings = true
            } label: {
                Label("Settings…", systemImage: "gearshape")
            }
        } label: {
            HStack(spacing: 4) {
                Text(viewModel.selectedModelLabel)
                    .font(.system(size: 15.5, weight: .semibold))
                    .foregroundStyle(.primary)
                    .lineLimit(1)
                Image(systemName: "chevron.down")
                    .font(.system(size: 10.5, weight: .semibold))
                    .foregroundStyle(.tertiary)
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 5)
            .contentShape(Rectangle())
        }
        #if os(macOS)
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        #endif
        .disabled(viewModel.isStreaming)
    }

    private var chatStage: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                ScrollView {
                    ChatTranscriptStack(alignment: .leading, spacing: 28) {
                        if !viewModel.isServerOnline {
                            offlineBanner
                        }

                        if let err = viewModel.errorMessage, viewModel.isServerOnline {
                            Text(err)
                                .font(.caption)
                                .foregroundStyle(.red)
                                .padding(10)
                                .frame(maxWidth: .infinity, alignment: .leading)
                                .background(Color.red.opacity(0.08), in: RoundedRectangle(cornerRadius: 10, style: .continuous))
                        }

                        if let messages = viewModel.activeSession?.messages, !messages.isEmpty {
                            ForEach(messages) { message in
                                ChatMessageSurfaceView(
                                    message: message,
                                    assistantUsesBubbles: viewModel.settings.assistantUsesBubbles,
                                    viewModel: viewModel,
                                    hostContext: currentHostContext
                                )
                                .equatable()
                                #if os(iOS)
                                .focusedValue(\.editingAnswer, message.id)
                                #endif
                                .id(message.id)
                            }
                        } else {
                            emptyStarterStage
                        }

                        Color.clear.frame(height: 12).id("chat-bottom")
                    }
                    .padding(.horizontal, 20)
                    .padding(.vertical, 24)
                    .frame(maxWidth: 740, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .background {
                        GeometryReader { geometry in
                            Color.clear.preference(key: TranscriptHeight.self, value: geometry.size.height.rounded(.up))
                        }
                    }
                }
                #if os(iOS)
                .scrollDismissesKeyboard(.interactively)
                #endif
                .simultaneousGesture(DragGesture(minimumDistance: 10).onChanged { value in
                    guard abs(value.translation.height) > abs(value.translation.width) else { return }
                    followsLatest = false
                    userScrolledAway = true
                })
                .onChange(of: viewModel.activeSession?.id) { _, _ in
                    applyScrollAnchor(proxy: proxy)
                }
                .onChange(of: viewModel.activeSession?.messages.count) { _, _ in
                    if followsLatest {
                        proxy.scrollTo("chat-bottom", anchor: .bottom)
                    }
                }
                // Wait for actual layout (plain text, images and the final async
                // patch can all arrive after the last program generation).
                .onPreferenceChange(TranscriptHeight.self) { _ in
                    if followsLatest && !(viewModel.activeSession?.messages.isEmpty ?? true) {
                        proxy.scrollTo("chat-bottom", anchor: .bottom)
                    }
                }
                .overlay(alignment: .bottom) {
                    if editingAnswer == nil && userScrolledAway && !followsLatest && !(viewModel.activeSession?.messages.isEmpty ?? true) {
                        Button {
                            followsLatest = true
                            userScrolledAway = false
                            withAnimation(.easeOut(duration: 0.2)) {
                                proxy.scrollTo("chat-bottom", anchor: .bottom)
                            }
                        } label: {
                            Image(systemName: "arrow.down")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(.primary)
                                .frame(width: 32, height: 32)
                                .background(.ultraThinMaterial, in: Circle())
                                .overlay {
                                    Circle().strokeBorder(Color.primary.opacity(0.10), lineWidth: 0.5)
                                }
                                .shadow(color: Color.black.opacity(effectiveIsDark ? 0.30 : 0.08), radius: 6, x: 0, y: 2)
                        }
                        .buttonStyle(.plain)
                        .padding(.bottom, 10)
                        .accessibilityLabel("Scroll to latest")
                    }
                }
            }

            // An embedded editor owns the keyboard. Keep any chat draft
            // in the parent, and avoid a competing field below the answer.
            if editingAnswer == nil || viewModel.isStreaming {
                ChatComposerView(
                    text: $composerText,
                    isStreaming: viewModel.isStreaming,
                    isDisabled: !viewModel.isServerOnline,
                    onSend: submitComposer,
                    onStop: { viewModel.stopStreaming() }
                )
                .frame(maxWidth: 740)
                .padding(.horizontal, 14)
                .padding(.top, 6)
                .padding(.bottom, 12)
                .frame(maxWidth: .infinity)
                .background(
                    LinearGradient(
                        colors: [canvasBackground.opacity(0), canvasBackground],
                        startPoint: .top,
                        endPoint: .init(x: 0.5, y: 0.35)
                    )
                )
            }
        }
        .background(canvasBackground.ignoresSafeArea())
    }

    private var offlineBanner: some View {
        HStack(spacing: 8) {
            Image(systemName: "bolt.slash")
                .font(.caption)
                .foregroundStyle(.secondary)
            Text("Server offline at \(viewModel.settings.serverURLString)")
                .font(.caption)
                .foregroundStyle(.secondary)
                .lineLimit(1)
            Spacer(minLength: 6)
            Button("Settings") {
                showSettings = true
            }
            .buttonStyle(.plain)
            .font(.caption.weight(.medium))
            .foregroundStyle(.secondary)
            Button("Retry") {
                Task { await viewModel.bootstrap(hostContext: currentHostContext) }
            }
            .buttonStyle(.plain)
            .font(.caption.weight(.semibold))
            .padding(.horizontal, 9)
            .padding(.vertical, 4)
            .background(Color.primary.opacity(0.08), in: Capsule())
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 9)
        .background(Color.primary.opacity(effectiveIsDark ? 0.06 : 0.035), in: RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
        }
    }

    private var emptyStarterStage: some View {
        let columns = [
            GridItem(.flexible(), spacing: 10),
            GridItem(.flexible(), spacing: 10),
        ]
        let canSwitch = viewModel.selectedModelId == "demo-stream"
        let personal = canSwitch && personalStarters
        let cardFill = effectiveIsDark
            ? Color(red: 0.165, green: 0.165, blue: 0.173)
            : Color(red: 0.973, green: 0.973, blue: 0.978)

        return VStack(spacing: 28) {
            VStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .fill(effectiveIsDark ? Color.white.opacity(0.10) : Color.black.opacity(0.06))
                        .frame(width: 40, height: 40)
                    Image(systemName: "square.3.layers.3d.top.filled")
                        .font(.system(size: 18, weight: .medium))
                        .foregroundStyle(.primary)
                }
                Text(personal ? "今天想做什么？" : "What can I help with?")
                    .font(.system(size: 24, weight: .semibold))
                    .tracking(-0.3)
                    .foregroundStyle(.primary)
                    .multilineTextAlignment(.center)
            }
            .padding(.top, 56)

            LazyVGrid(columns: columns, spacing: 10) {
                ForEach(personal ? StarterPrompt.personal : StarterPrompt.all) { starter in
                    Button {
                        sendPrompt(starter.prompt)
                    } label: {
                        VStack(alignment: .leading, spacing: 6) {
                            Image(systemName: starter.iconName)
                                .font(.system(size: 14, weight: .medium))
                                .foregroundStyle(.secondary)
                            VStack(alignment: .leading, spacing: 2) {
                                Text(starter.title)
                                    .font(.system(size: 13.5, weight: .semibold))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                Text(starter.subtitle)
                                    .font(.system(size: 12))
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .padding(13)
                        .frame(maxWidth: .infinity, minHeight: 82, alignment: .topLeading)
                        .background(cardFill, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
                        .overlay {
                            RoundedRectangle(cornerRadius: 14, style: .continuous)
                                .strokeBorder(Color.primary.opacity(effectiveIsDark ? 0.09 : 0.075), lineWidth: 0.5)
                        }
                        .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .disabled(!viewModel.isServerOnline || viewModel.isStreaming)
                }
            }
            if canSwitch {
                Button {
                    personalStarters.toggle()
                } label: {
                    Label(personal ? "English examples" : "中文示例", systemImage: "globe")
                        .font(.subheadline.weight(.medium))
                        .foregroundStyle(.secondary)
                        .frame(minHeight: 44)
                }
                .buttonStyle(.plain)
            }
        }
        .frame(maxWidth: .infinity)
    }

    private func submitComposer() {
        let prompt = composerText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return }
        composerText = ""
        sendPrompt(prompt)
    }

    private func sendPrompt(_ prompt: String) {
        followsLatest = true
        userScrolledAway = false
        viewModel.send(prompt: prompt, hostContext: currentHostContext, onOpenURL: { openURL($0) })
    }

    private func applyScrollAnchor(proxy: ScrollViewProxy) {
        userScrolledAway = false
        #if DEBUG
        if let anchor = Self.debugArgValue("--scroll-anchor")?.lowercased() {
            if anchor == "top",
               let targetId = viewModel.activeSession?.messages.first(where: { !$0.isUser })?.id
                   ?? viewModel.activeSession?.messages.first?.id {
                followsLatest = false
                proxy.scrollTo(targetId, anchor: .top)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                    proxy.scrollTo(targetId, anchor: .top)
                }
                return
            } else if anchor == "bottom" {
                followsLatest = true
                proxy.scrollTo("chat-bottom", anchor: .bottom)
                DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) {
                    proxy.scrollTo("chat-bottom", anchor: .bottom)
                }
                return
            }
        }
        #endif
        followsLatest = true
        proxy.scrollTo("chat-bottom", anchor: .bottom)
    }

    private func applyPreBootstrapDebugArgsIfNeeded() {
        #if DEBUG
        if let url = Self.debugArgValue("--server-url"), !url.isEmpty {
            viewModel.settings.serverURLString = url
        }
        if let scheme = Self.debugArgValue("--color-scheme")?.lowercased() {
            if scheme == "dark" {
                viewModel.settings.appearance = .dark
            } else if scheme == "light" {
                viewModel.settings.appearance = .light
            }
        }
        #endif
    }

    private func applyPostBootstrapDebugArgsIfNeeded() async {
        #if DEBUG
        guard !didApplyLaunchArgs else { return }
        didApplyLaunchArgs = true

        if ProcessInfo.processInfo.arguments.contains("--open-sidebar") {
            showSidebarDrawer = true
        }
        if let sessionId = Self.debugArgValue("--session-id"), !sessionId.isEmpty {
            await viewModel.selectSession(id: sessionId, hostContext: currentHostContext)
        } else if let prompt = Self.debugArgValue("--send-prompt"), !prompt.isEmpty {
            sendPrompt(prompt)
        }
        #endif
    }

    #if DEBUG
    private static func debugArgValue(_ flag: String) -> String? {
        let args = ProcessInfo.processInfo.arguments
        guard let idx = args.firstIndex(of: flag), args.indices.contains(idx + 1) else {
            return nil
        }
        return args[idx + 1]
    }
    #endif
}

private struct ChatImageLightboxSheet: View {
    let item: ChatLightboxItem
    @Environment(\.dismiss) private var dismiss
    @State private var loadedData: Data?
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                if let data = loadedData, let image = platformImage(from: data) {
                    image
                        .resizable()
                        .scaledToFit()
                        .padding(16)
                } else if failed {
                    VStack(spacing: 8) {
                        Image(systemName: "photo")
                            .font(.largeTitle)
                            .foregroundStyle(.secondary)
                        if !item.alt.isEmpty {
                            Text(item.alt)
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                        }
                    }
                } else {
                    ProgressView()
                        .tint(.white)
                }
            }
            .navigationTitle(item.alt.isEmpty ? "Preview" : item.alt)
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: item.url) {
                do {
                    loadedData = try await ChatImageLoader.shared.loadImageData(from: item.url)
                } catch {
                    failed = true
                }
            }
        }
    }

    private func platformImage(from data: Data) -> Image? {
        #if canImport(UIKit)
        UIImage(data: data).map { Image(uiImage: $0) }
        #elseif canImport(AppKit)
        NSImage(data: data).map { Image(nsImage: $0) }
        #else
        nil
        #endif
    }
}
