import IntelligentUIComponents
import IntelligentUICore
import SwiftUI

// Shared by the chat screen and its scroll/stream workload in the iOS test target.
typealias ChatTranscriptStack<Content: View> = VStack<Content>

public struct ChatMessageSurfaceView: View, Equatable {
    public let message: ChatMessage
    public let assistantUsesBubbles: Bool
    public let viewModel: ChatViewModel
    public let hostContext: HostContext
    private let baseURL: URL?

    public nonisolated static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.viewModel === rhs.viewModel && lhs.assistantUsesBubbles == rhs.assistantUsesBubbles
            && lhs.hostContext == rhs.hostContext && lhs.baseURL == rhs.baseURL && lhs.message == rhs.message
    }

    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.openURL) private var openURL
    @State private var showToolsExpanded = false
    @State private var showSourceSheet = false
    @State private var copiedFeedback = false

    private var isDark: Bool { colorScheme == .dark }

    private var activeStrings: IntelligentUIStrings {
        Locale.preferredLanguages.first?.lowercased().hasPrefix("zh") == true ? .chinese : .english
    }

    public init(
        message: ChatMessage,
        assistantUsesBubbles: Bool,
        viewModel: ChatViewModel,
        hostContext: HostContext
    ) {
        self.message = message
        self.assistantUsesBubbles = assistantUsesBubbles
        self.viewModel = viewModel
        self.hostContext = hostContext
        self.baseURL = viewModel.settings.resolvedBaseURL
    }

    public var body: some View {
        #if IUI_CRAFT_LAB
        let _ = CraftCounters.record(message.id)
        #endif
        if message.isUser {
            userBubble
        } else {
            assistantBlock
        }
    }

    private var userBubble: some View {
        HStack(alignment: .top) {
            Spacer(minLength: 52)
            Text(displayUserMessageText(message.content))
                .font(.system(size: 15))
                .lineSpacing(3)
                .foregroundStyle(
                    isDark
                        ? Color(red: 0.957, green: 0.957, blue: 0.961)
                        : Color(red: 0.051, green: 0.051, blue: 0.051)
                )
                .padding(.horizontal, 16)
                .padding(.vertical, 10)
                .background(
                    isDark
                        ? Color(red: 0.1843, green: 0.1843, blue: 0.1843)
                        : Color.primary.opacity(0.055),
                    in: RoundedRectangle(cornerRadius: 20, style: .continuous)
                )
                .textSelection(.enabled)
        }
    }

    private var visibleToolEvents: [ToolEventRecord] {
        guard !message.toolEvents.isEmpty else { return [] }
        let hasFinalReply = !message.isStreaming && (!message.content.isEmpty || message.uiProgram != nil)
        guard hasFinalReply else { return message.toolEvents }
        let nonFailed = message.toolEvents.filter { $0.ok != false }
        return nonFailed.isEmpty ? message.toolEvents : nonFailed
    }

    private var assistantBlock: some View {
        VStack(alignment: .leading, spacing: 10) {
            if !visibleToolEvents.isEmpty {
                toolActivitySection
            }

            if let status = message.statusText, !status.isEmpty, message.isStreaming {
                HStack(spacing: 7) {
                    ProgressView()
                        .controlSize(.mini)
                    Text(status)
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            Group {
                if message.uiProgram != nil {
                    AssistantRuntimeSurface(
                        runtime: viewModel.presentationRuntime(for: message.id),
                        preview: message.uiProgram?.fallbackMarkdown.isEmpty == false
                            ? (message.uiProgram?.fallbackMarkdown ?? "") : message.content,
                        strings: activeStrings,
                        baseURL: baseURL,
                        onAction: { action in
                            viewModel.handleAction(
                                action,
                                sourceMessageId: message.id,
                                hostContext: hostContext,
                                openURL: { openURL($0) }
                            )
                        }
                    )
                } else if message.isStreaming && message.content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
                    HStack(spacing: 7) {
                        ProgressView()
                            .controlSize(.mini)
                        Text("Thinking…")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                } else if message.isStreaming {
                    let safe = ChatStreamPreview.prefix(message.content)
                    if safe.isEmpty {
                        ProgressView().controlSize(.small)
                    } else {
                        plainMarkdownFallback(safe)
                    }
                } else {
                    plainMarkdownFallback(message.content)
                }
            }
            .padding(assistantUsesBubbles ? 14 : 0)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(
                Color.primary.opacity(assistantUsesBubbles ? (isDark ? 0.07 : 0.035) : 0),
                in: RoundedRectangle(cornerRadius: 16, style: .continuous)
            )
            .overlay {
                if assistantUsesBubbles {
                    RoundedRectangle(cornerRadius: 16, style: .continuous)
                        .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
                }
            }

            if !message.isStreaming && (!message.content.isEmpty || message.uiProgram != nil) {
                actionFooter
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onAppear {
            // A new runtime has no nodes yet. Its empty child cannot trigger
            // onAppear, so start it from the stable message container.
            if message.uiProgram != nil { _ = viewModel.runtime(for: message, hostContext: hostContext) }
        }
        .onChange(of: message.uiProgram) { _, program in
            if program != nil { _ = viewModel.runtime(for: message, hostContext: hostContext) }
        }
        .sheet(isPresented: $showSourceSheet) {
            MessageSourceSheet(
                source: message.content.isEmpty ? (message.uiProgram?.fallbackMarkdown ?? "") : message.content,
                summary: payloadSummaryLabel,
                onCopy: { viewModel.copyToClipboard($0) }
            )
        }
    }

    private var toolActivitySection: some View {
        let events = visibleToolEvents
        let isAnyRunning = events.contains { $0.isRunning }
        let summaryText = Self.humanToolSummary(for: events)

        return VStack(alignment: .leading, spacing: 6) {
            Button {
                withAnimation(.easeInOut(duration: 0.16)) {
                    showToolsExpanded.toggle()
                }
            } label: {
                HStack(spacing: 6) {
                    if isAnyRunning {
                        ProgressView()
                            .controlSize(.mini)
                    }
                    Text(summaryText)
                        .font(.system(size: 13))
                        .foregroundStyle(.secondary)
                        .lineLimit(1)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(.tertiary)
                        .rotationEffect(.degrees(showToolsExpanded ? 90 : 0))
                }
                .padding(.vertical, 2)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)

            if showToolsExpanded {
                VStack(alignment: .leading, spacing: 6) {
                    ForEach(events) { tool in
                        HStack(alignment: .top, spacing: 7) {
                            if tool.isRunning {
                                ProgressView()
                                    .controlSize(.mini)
                                    .padding(.top, 2)
                            } else {
                                Image(systemName: (tool.ok ?? true) ? "checkmark" : "xmark")
                                    .font(.system(size: 9.5, weight: .semibold))
                                    .foregroundStyle((tool.ok ?? true) ? Color.secondary : Color.red)
                                    .padding(.top, 3)
                            }
                            VStack(alignment: .leading, spacing: 1) {
                                Text(Self.humanToolName(tool.name))
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(.primary)
                                if !tool.summary.isEmpty {
                                    Text(tool.summary)
                                        .font(.system(size: 11.5))
                                        .foregroundStyle(.secondary)
                                        .fixedSize(horizontal: false, vertical: true)
                                }
                            }
                            Spacer(minLength: 0)
                        }
                    }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(
                    Color.primary.opacity(isDark ? 0.05 : 0.025),
                    in: RoundedRectangle(cornerRadius: 11, style: .continuous)
                )
                .overlay {
                    RoundedRectangle(cornerRadius: 11, style: .continuous)
                        .strokeBorder(Color.primary.opacity(isDark ? 0.08 : 0.06), lineWidth: 0.5)
                }
            }
        }
    }

    private var actionFooter: some View {
        HStack(spacing: 4) {
            Button {
                let textToCopy = (message.uiProgram?.fallbackMarkdown.isEmpty == false)
                    ? message.uiProgram!.fallbackMarkdown
                    : message.content
                viewModel.copyToClipboard(textToCopy)
                copiedFeedback = true
                Task {
                    try? await Task.sleep(nanoseconds: 1_200_000_000)
                    copiedFeedback = false
                }
            } label: {
                Image(systemName: copiedFeedback ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 12.5))
                    .foregroundStyle(copiedFeedback ? .primary : .secondary)
                    .padding(6)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Copy message")

            if message.uiProgram != nil {
                Button {
                    showSourceSheet = true
                } label: {
                    Image(systemName: "chevron.left.forwardslash.chevron.right")
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                        .padding(6)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("View UI source")
            }

            Spacer()
        }
        .padding(.top, 2)
    }

    static func humanToolSummary(for events: [ToolEventRecord]) -> String {
        guard !events.isEmpty else { return "" }
        if let active = events.last(where: { $0.isRunning }) {
            return "\(humanToolAction(active.name, running: true).full)…"
        }
        var order: [String] = []
        var counts: [String: Int] = [:]
        for event in events {
            if counts[event.name] == nil { order.append(event.name) }
            counts[event.name, default: 0] += 1
        }
        let descriptors = order.prefix(2).map { name -> (verb: String, noun: String?, full: String, count: Int) in
            let act = humanToolAction(name, running: false)
            return (act.verb, act.noun, act.full, counts[name] ?? 1)
        }
        func format(_ d: (verb: String, noun: String?, full: String, count: Int), omitVerb: Bool) -> String {
            let base: String
            if omitVerb, let noun = d.noun, !noun.isEmpty {
                base = noun
            } else {
                base = omitVerb ? (d.full.prefix(1).lowercased() + d.full.dropFirst()) : d.full
            }
            return d.count > 1 ? "\(base) (\(d.count))" : base
        }
        if descriptors.count == 1 {
            return format(descriptors[0], omitVerb: false)
        }
        let first = format(descriptors[0], omitVerb: false)
        let sameVerb = !descriptors[0].verb.isEmpty && descriptors[0].verb == descriptors[1].verb && descriptors[1].noun != nil
        let second = format(descriptors[1], omitVerb: true)
        let mergedSecond = sameVerb ? second : (descriptors[1].count > 1
            ? "\(descriptors[1].full.prefix(1).lowercased() + descriptors[1].full.dropFirst()) (\(descriptors[1].count))"
            : String(descriptors[1].full.prefix(1).lowercased() + descriptors[1].full.dropFirst()))
        if order.count == 2 {
            return "\(first) & \(mergedSecond)"
        }
        let extra = order.count - 2
        return "\(first), \(mergedSecond) & \(extra) more"
    }

    private static func humanToolAction(_ raw: String, running: Bool) -> (verb: String, noun: String?, full: String) {
        let lower = raw.lowercased()
        let searchVerb = running ? "Searching" : "Searched"
        let checkVerb = running ? "Checking" : "Checked"
        let findVerb = running ? "Finding" : "Found"

        if lower.contains("hotel") {
            return (searchVerb, "hotels", "\(searchVerb) hotels")
        }
        if lower.contains("flight") {
            return (searchVerb, "flights", "\(searchVerb) flights")
        }
        if lower.contains("train") || lower.contains("rail") {
            return (searchVerb, "trains", "\(searchVerb) trains")
        }
        if lower.contains("poi") || lower.contains("place") || lower.contains("geocode") {
            return (searchVerb, "places", "\(searchVerb) places")
        }
        if lower.contains("attraction") || lower.contains("sight") {
            return (searchVerb, "attractions", "\(searchVerb) attractions")
        }
        if lower.contains("wiki") {
            return (checkVerb, "Wikipedia", "\(checkVerb) Wikipedia")
        }
        if lower.contains("weather") {
            return (checkVerb, "weather", "\(checkVerb) weather")
        }
        if lower.contains("image") || lower.contains("photo") {
            return (findVerb, "images", "\(findVerb) images")
        }
        if lower.contains("web_search") || lower.contains("search_web") || lower == "search" {
            return (searchVerb, "the web", "\(searchVerb) web")
        }
        if lower.contains("calc") || lower.contains("budget") {
            let v = running ? "Calculating" : "Calculated"
            return (v, nil, v)
        }

        let clean = stripToolNamespacePrefix(raw)
        if clean.isEmpty {
            let v = running ? "Working" : "Completed"
            return (v, nil, v)
        }
        let v = running ? "Running" : "Used"
        return (v, clean, "\(v) \(clean)")
    }

    static func humanToolName(_ raw: String) -> String {
        let lower = raw.lowercased()
        if lower.contains("hotel") { return "Search hotels" }
        if lower.contains("flight") { return "Search flights" }
        if lower.contains("train") || lower.contains("rail") { return "Search trains" }
        if lower.contains("poi") || lower.contains("place") || lower.contains("geocode") { return "Search places" }
        if lower.contains("wiki") { return "Check Wikipedia" }
        if lower.contains("weather") { return "Check weather" }
        if lower.contains("image") || lower.contains("photo") { return "Find images" }
        let clean = stripToolNamespacePrefix(raw)
        guard !clean.isEmpty else { return raw }
        return clean.prefix(1).uppercased() + clean.dropFirst()
    }

    private static func stripToolNamespacePrefix(_ raw: String) -> String {
        let parts = raw
            .replacingOccurrences(of: "-", with: "_")
            .split(separator: "_")
            .map(String.init)
        let stripped: [String]
        if parts.count >= 3, ["search", "get", "find", "fetch", "list", "lookup"].contains(parts[1].lowercased()) {
            stripped = Array(parts.dropFirst())
        } else {
            stripped = parts
        }
        return stripped.joined(separator: " ").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private var payloadSummaryLabel: String {
        guard let program = message.uiProgram else { return "" }
        return "gen \(program.generation) · \(program.code.utf8.count) B"
    }

    private func plainMarkdownFallback(_ raw: String) -> some View {
        let config = IntelligentUIRenderConfig(
            theme: .standard,
            strings: activeStrings,
            imageLoader: ChatImageLoader.shared,
            mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true, allowLoopbackHTTP: true),
            baseURL: baseURL,
            onAction: { action in
                Task { @MainActor in
                    viewModel.handleAction(
                        action,
                        sourceMessageId: message.id,
                        hostContext: hostContext,
                        openURL: { openURL($0) }
                    )
                }
            }
        )
        // Render plain Markdown replies using IntelligentUISurfaceView's built-in Markdown fallback renderer.
        var emptyStore = VirtualNodeStore()
        emptyStore.recordError(SandboxError(code: "PLAIN_MARKDOWN", message: ""), fatal: true)
        return IntelligentUISurfaceView(store: emptyStore, fallbackMarkdown: raw, config: config)
    }

}

/// Raw text_delta events can precede the first ui_program. Preserve prose that
/// was already readable while the compiler is waiting for a safe boundary.
enum ChatStreamPreview {
    private static let declarations = ["export const ", "const ", "function ", "let ", "var "]

    static func prefix(_ source: String) -> String {
        let lines = source.trimmingCharacters(in: .whitespacesAndNewlines)
            .components(separatedBy: "\n")
        var visible = [String]()
        var fence: String?
        for (index, raw) in lines.enumerated() {
            let line = raw.trimmingCharacters(in: .whitespaces)
            if let marker = fence {
                visible.append(raw)
                if line.hasPrefix(marker) { fence = nil }
                continue
            }
            if line.hasPrefix("```") || line.hasPrefix("~~~") {
                let marker = line.prefix { $0 == line.first }
                let language = line.dropFirst(marker.count).lowercased().trimmingCharacters(in: .whitespaces)
                if ["mdx", "jsx", "tsx"].contains(where: {
                    $0 == language || (index == lines.count - 1 && $0.hasPrefix(language))
                }) { break }
                fence = String(marker)
                visible.append(raw)
                continue
            }
            if !line.isEmpty, declarations.contains(where: { line.hasPrefix($0) || $0.hasPrefix(line) }),
               line.range(of: #"^(?:const|let|var|function)\s+[\p{L}_$][\p{L}\p{N}_$]*\s+\p{L}"#, options: .regularExpression) == nil {
                break
            }
            if line.hasPrefix("|") { break }
            if let end = boundary(in: raw) {
                visible.append(String(raw[..<end]))
                break
            }
            visible.append(raw)
        }
        var body = visible.joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        if fence != nil { return body }
        body = body.replacingOccurrences(of: #"!?\[([^\]\n]*)\]\([^)\n]*$"#, with: "$1", options: .regularExpression)
        body = body.replacingOccurrences(of: #"(?:^|\n)\s*(?:#+|[*+\-]|\d+[.)])\s*$"#, with: "", options: .regularExpression)
        if !body.contains("`") {
            if body.components(separatedBy: "**").count.isMultiple(of: 2),
               let start = body.range(of: "**", options: .backwards) {
                body.removeSubrange(start)
            }
            if body.last == "*", !body.filter({ $0 == "*" }).count.isMultiple(of: 2) { body.removeLast() }
        }
        return body.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func boundary(in raw: String) -> String.Index? {
        var at = raw.startIndex
        while at < raw.endIndex {
            let ch = raw[at]
            let next = raw.index(after: at)
            switch ch {
            case "`":
                let ticks = raw[at...].prefix { $0 == "`" }
                let after = raw.index(at, offsetBy: ticks.count)
                guard let end = raw.range(of: String(ticks), range: after..<raw.endIndex) else { return at }
                at = end.upperBound
                continue
            case "<":
                if next == raw.endIndex || raw[next].isLetter || raw[next] == "/" { return at }
            case "{": return at
            case "\\":
                guard next < raw.endIndex, raw[next] != "(", raw[next] != "[" else { return at }
                at = raw.index(after: next)
                continue
            case "$":
                guard next < raw.endIndex, raw[next] != "$" else { return at }
                if raw[next].isWhitespace { break }
                let tail = raw[next...]
                // Dollar amounts are allowed to arrive one digit at a time.
                // Keep both delimiters of a completed inline expression.
                if let close = tail.firstIndex(of: "$"), close != next,
                   raw[..<close].last?.isWhitespace != true {
                    at = raw.index(after: close)
                    continue
                }
                if raw[next].isNumber, tail.prefix(240).range(of: #"^\d[\d,.]*(?:$|\s+(?![+*/^_-])|[，。；：!?)\]])"#,
                                                            options: .regularExpression) != nil { break }
                if raw[next].isLetter || raw[next] == "\\" ||
                    tail.prefix(240).contains(where: { "\\^_=".contains($0) }) { return at }
            default: break
            }
            at = next
        }
        return nil
    }
}

private struct AssistantRuntimeSurface: View {
    @ObservedObject var runtime: ChatMessageRuntime
    let preview: String
    let strings: IntelligentUIStrings
    let baseURL: URL?
    let onAction: (ActionEnvelope) -> Void

    var body: some View {
        let config = IntelligentUIRenderConfig(
            theme: .standard,
            strings: strings,
            imageLoader: ChatImageLoader.shared,
            mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true, allowLoopbackHTTP: true),
            baseURL: baseURL,
            enabledExtendedPrimitives: PrimitiveRegistry.defaultEnabledExtendedTags,
            onCallback: { [weak runtime] cbId, args in
                Task { @MainActor in
                    runtime?.dispatchCallback(callbackId: cbId, args: args)
                }
            },
            onAction: { action in
                Task { @MainActor in
                    onAction(action)
                }
            }
        )
        if !runtime.store.hasValidTree && runtime.store.surfaceState.lastError == nil {
            let text = ChatStreamPreview.prefix(preview)
            if text.isEmpty {
                ProgressView().controlSize(.small)
            } else {
                MarkdownBlockContentView(raw: text, config: config)
            }
        } else {
            IntelligentUISurfaceView(
                store: runtime.store,
                fallbackMarkdown: runtime.fallbackMarkdown,
                config: config
            )
        }
    }
}

private struct MessageSourceSheet: View {
    let source: String
    let summary: String
    let onCopy: (String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            ScrollView([.vertical, .horizontal]) {
                VStack(alignment: .leading, spacing: 10) {
                    if !summary.isEmpty {
                        Text(summary)
                            .font(.caption.monospaced())
                            .foregroundStyle(.secondary)
                    }
                    Text(source)
                        .font(.system(.callout, design: .monospaced))
                        .textSelection(.enabled)
                }
                .padding(20)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .navigationTitle("MDX Source")
            #if os(iOS)
            .navigationBarTitleDisplayMode(.inline)
            #endif
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Copy") { onCopy(source) }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
        }
        #if os(macOS)
        .frame(minWidth: 520, minHeight: 420)
        #endif
    }
}
