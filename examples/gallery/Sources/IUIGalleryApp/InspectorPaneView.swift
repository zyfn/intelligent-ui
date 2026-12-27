#if os(macOS)
import AppKit
#if canImport(GalleryShared)
import GalleryShared
#endif
import IntelligentUICore
import SwiftUI
import UniformTypeIdentifiers

public struct InspectorPaneView: View {
    public let sidebarMode: GallerySidebarMode
    public let selectedComponent: GalleryComponentDoc?
    public let selectedScene: GalleryItem?
    @Bindable public var preferences: GalleryPreferences
    @ObservedObject public var engine: GallerySceneEngine
    @Binding public var inspectorTab: InspectorTab
    @Binding public var editorText: String
    public let originalMdx: String
    public let onRestoreOriginal: () -> Void
    public let onApplySource: () -> Void

    @State private var copiedFeedback = false

    private var paneBackground: Color {
        preferences.isDarkMode
            ? Color(red: 0.102, green: 0.102, blue: 0.110)
            : Color(red: 0.984, green: 0.984, blue: 0.988)
    }

    private var hasUnsavedChanges: Bool {
        editorText != originalMdx
    }

    public var body: some View {
        VStack(spacing: 0) {
            if preferences.showUsage {
                usageSection
                Divider()
            }

            tabHeaderBar
            Divider()

            switch inspectorTab {
            case .source:
                sourceEditorTab
            case .payload:
                payloadSummaryTab
            case .events:
                eventsLogTab
            }
        }
        .background(paneBackground)
    }

    @ViewBuilder
    private var usageSection: some View {
        let isDocMode = sidebarMode == .components || sidebarMode == .macros
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Image(systemName: "chevron.down")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(.secondary)
                Text(
                    sidebarMode == .macros
                        ? (preferences.isEnglish ? "Macro Usage" : "宏组件用法")
                        : (sidebarMode == .components
                            ? (preferences.isEnglish ? "Usage" : "组件用法")
                            : (preferences.isEnglish ? "Scenario" : "场景说明"))
                )
                .font(.system(size: 12, weight: .semibold))
                Spacer()
                if sidebarMode == .macros {
                    Text("Tier-2 Macro")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6.5)
                        .padding(.vertical, 2)
                        .background(Color.primary.opacity(0.06), in: Capsule())
                        .overlay {
                            Capsule().strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.5)
                        }
                } else if sidebarMode == .components, let comp = selectedComponent, !comp.macroOnlyProps.isEmpty || !comp.macroOnlyEnumValues.isEmpty {
                    Text("Macro-Only")
                        .font(.system(size: 10, weight: .semibold))
                        .foregroundStyle(.secondary)
                        .padding(.horizontal, 6.5)
                        .padding(.vertical, 2)
                        .background(Color.primary.opacity(0.06), in: Capsule())
                        .overlay {
                            Capsule().strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.5)
                        }
                }
            }

            if isDocMode, let comp = selectedComponent {
                Text(comp.signature)
                    .font(.system(size: 11, design: .monospaced))
                    .foregroundStyle(.primary)
                    .padding(.horizontal, 9)
                    .padding(.vertical, 6)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(
                        Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.045),
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
                    .textSelection(.enabled)

                Text(comp.localizedSummary(isEnglish: preferences.isEnglish))
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)

                if !comp.allowedProps.isEmpty {
                    let macroSet = Set(comp.macroOnlyProps)
                    FlowChipWrap(spacing: 5) {
                        ForEach(comp.allowedProps, id: \.self) { prop in
                            let isMacro = macroSet.contains(prop)
                            let macroEnums = comp.macroOnlyEnumValues[prop]
                            HStack(spacing: 3) {
                                Text(prop)
                                    .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                                if isMacro {
                                    Text("macro")
                                        .font(.system(size: 9, weight: .semibold))
                                        .foregroundStyle(.secondary)
                                } else if let macroEnums, !macroEnums.isEmpty {
                                    Text("+\(macroEnums.joined(separator: "/"))")
                                        .font(.system(size: 9, weight: .semibold))
                                        .foregroundStyle(.secondary)
                                }
                            }
                            .foregroundStyle(isMacro ? .primary : .secondary)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2.5)
                            .background(
                                Color.primary.opacity(isMacro ? 0.08 : 0.05),
                                in: Capsule()
                            )
                            .overlay {
                                if isMacro {
                                    Capsule().strokeBorder(Color.primary.opacity(0.16), lineWidth: 0.5)
                                }
                            }
                            .help(comp.enumProps[prop].map { "\(prop): \($0.joined(separator: " | "))" } ?? prop)
                        }
                    }
                }
            } else if let scene = selectedScene {
                Text(scene.localizedSubtitle(isEnglish: preferences.isEnglish))
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .fixedSize(horizontal: false, vertical: true)

                FlowChipWrap(spacing: 5) {
                    ForEach(scene.primitives, id: \.self) { tag in
                        Text(tag)
                            .font(.system(size: 10.5, weight: .medium, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .padding(.horizontal, 7)
                            .padding(.vertical, 2.5)
                            .background(Color.primary.opacity(0.055), in: Capsule())
                    }
                }
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
    }

    private var tabHeaderBar: some View {
        HStack(spacing: 6) {
            ForEach(InspectorTab.allCases) { tab in
                let active = inspectorTab == tab
                Button {
                    inspectorTab = tab
                } label: {
                    Text(tabLabel(for: tab))
                        .font(.system(size: 12, weight: active ? .semibold : .medium))
                        .foregroundStyle(active ? .primary : .secondary)
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(
                            active ? Color.primary.opacity(preferences.isDarkMode ? 0.12 : 0.07) : Color.clear,
                            in: RoundedRectangle(cornerRadius: 6, style: .continuous)
                        )
                }
                .buttonStyle(.plain)
            }

            Spacer()

            Button(action: copySource) {
                Image(systemName: copiedFeedback ? "checkmark" : "doc.on.doc")
                    .font(.system(size: 12))
                    .foregroundStyle(copiedFeedback ? .primary : .secondary)
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
            .help(preferences.isEnglish ? "Copy MDX Source" : "复制 MDX 源码")

            Button(action: importMdxFile) {
                Image(systemName: "square.and.arrow.down")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
            .help(preferences.isEnglish ? "Import .mdx File" : "导入 .mdx 文件")

            Button(action: exportMdxFile) {
                Image(systemName: "square.and.arrow.up")
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .frame(width: 24, height: 24)
            }
            .buttonStyle(.plain)
            .help(preferences.isEnglish ? "Export .mdx File" : "导出 .mdx 文件")
        }
        .padding(.horizontal, 12)
        .frame(height: 36)
    }

    private var sourceEditorTab: some View {
        VStack(spacing: 0) {
            CodeTextView(text: $editorText, isDarkMode: preferences.isDarkMode)
                .frame(maxWidth: .infinity, maxHeight: .infinity)

            if let err = engine.compileError {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "exclamationmark.triangle.fill")
                        .font(.system(size: 12))
                        .foregroundStyle(.red)
                        .padding(.top, 1)
                    Text(err.formattedDiagnostic)
                        .font(.system(size: 11.5, design: .monospaced))
                        .foregroundStyle(.red)
                        .fixedSize(horizontal: false, vertical: true)
                    Spacer()
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 9)
                .background(Color.red.opacity(preferences.isDarkMode ? 0.18 : 0.09))
            }

            Divider()

            HStack(spacing: 10) {
                Button(action: onRestoreOriginal) {
                    Text(preferences.isEnglish ? "Reset" : "恢复原稿")
                        .font(.system(size: 12, weight: .medium))
                }
                .buttonStyle(.bordered)
                .disabled(!hasUnsavedChanges && engine.compileError == nil)

                Spacer()

                Button(action: onApplySource) {
                    HStack(spacing: 5) {
                        HStack(spacing: 2) {
                            Image(systemName: "command")
                            Image(systemName: "return")
                        }
                        .font(.system(size: 10.5, weight: .semibold))
                        .opacity(0.88)
                        Text(preferences.isEnglish ? "Apply" : "应用源码")
                            .font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(preferences.isDarkMode ? Color(red: 0.051, green: 0.051, blue: 0.051) : Color.white)
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(
                        preferences.isDarkMode ? Color(red: 0.957, green: 0.957, blue: 0.961) : Color(red: 0.094, green: 0.094, blue: 0.106),
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
                }
                .buttonStyle(.plain)
                .keyboardShortcut(.return, modifiers: .command)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 9)
        }
    }

    private var payloadSummaryTab: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                if let payload = engine.activePayload {
                    VStack(alignment: .leading, spacing: 6) {
                        payloadRow("Program ID", payload.programId)
                        payloadRow("Generation", "\(payload.generation)")
                        payloadRow("Mode", engine.payloadModeSummary)
                        payloadRow("Live Nodes", "\(engine.store.nodeCount)")
                        if let req = payload.requiredPrimitives, !req.isEmpty {
                            payloadRow("Required", req.joined(separator: ", "))
                        }
                        if case let .interactive(code, _, refs) = payload.body {
                            payloadRow("JS Bytes", "\(code.utf8.count)")
                            if let refs, !refs.isEmpty {
                                ForEach(refs.keys.sorted(), id: \.self) { name in
                                    if let ref = refs[name] {
                                        payloadRow(
                                            "Ref \(name)",
                                            "\(ref.version ?? "-") · \(ref.resolution?.rawValue ?? "exact-hash") · \(ref.hash.prefix(10))…"
                                        )
                                    }
                                }
                            }
                        }
                    }
                    .padding(10)
                    .background(
                        Color.primary.opacity(preferences.isDarkMode ? 0.06 : 0.035),
                        in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                    )

                    Text(preferences.isEnglish ? "Live Exported Markdown" : "实时导出 Markdown")
                        .font(.system(size: 11.5, weight: .semibold))
                        .foregroundStyle(.secondary)

                    Text(engine.store.hasValidTree ? engine.store.exportMarkdown() : engine.fallbackMarkdown)
                        .font(.system(size: 11.5, design: .monospaced))
                        .textSelection(.enabled)
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(
                            Color.primary.opacity(preferences.isDarkMode ? 0.06 : 0.035),
                            in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                        )
                }
            }
            .padding(12)
        }
    }

    private var eventsLogTab: some View {
        VStack(spacing: 0) {
            if engine.actionLog.isEmpty {
                VStack(spacing: 8) {
                    Image(systemName: "bolt.horizontal")
                        .font(.system(size: 22))
                        .foregroundStyle(.tertiary)
                    Text(
                        preferences.isEnglish
                            ? "Interact with buttons, citations, or links to inspect ActionEnvelopes."
                            : "点击预览画布中的按钮、链接、引用或表单以实时观察 ActionEnvelope。"
                    )
                    .font(.system(size: 12))
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 24)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        ForEach(engine.actionLog) { entry in
                            VStack(alignment: .leading, spacing: 4) {
                                HStack {
                                    Text(entry.action.type)
                                        .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                        .foregroundStyle(.primary)
                                    Spacer()
                                    Text(entry.timestamp, style: .time)
                                        .font(.system(size: 10.5).monospacedDigit())
                                        .foregroundStyle(.tertiary)
                                }
                                if let payload = entry.action.payload, !payload.isEmpty {
                                    Text(String(describing: payload))
                                        .font(.system(size: 11, design: .monospaced))
                                        .foregroundStyle(.secondary)
                                        .textSelection(.enabled)
                                }
                            }
                            .padding(9)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(
                                Color.primary.opacity(preferences.isDarkMode ? 0.06 : 0.04),
                                in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                            )
                        }
                    }
                    .padding(12)
                }

                Divider()
                HStack {
                    Spacer()
                    Button(preferences.isEnglish ? "Clear Events" : "清空事件") {
                        engine.clearActions()
                    }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
            }
        }
    }

    private func payloadRow(_ key: String, _ value: String) -> some View {
        HStack(alignment: .top) {
            Text(key)
                .font(.system(size: 11, weight: .medium))
                .foregroundStyle(.secondary)
                .frame(width: 82, alignment: .leading)
            Text(value)
                .font(.system(size: 11, design: .monospaced))
                .textSelection(.enabled)
            Spacer(minLength: 0)
        }
    }

    private func tabLabel(for tab: InspectorTab) -> String {
        switch tab {
        case .source:
            return preferences.isEnglish ? "Source" : "源码"
        case .payload:
            return "Payload"
        case .events:
            let base = preferences.isEnglish ? "Events" : "事件"
            return engine.actionLog.isEmpty ? base : "\(base) (\(engine.actionLog.count))"
        }
    }

    private func copySource() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(editorText, forType: .string)
        copiedFeedback = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 1.4) {
            copiedFeedback = false
        }
    }

    private func importMdxFile() {
        let panel = NSOpenPanel()
        panel.allowedContentTypes = [.plainText, UTType(filenameExtension: "mdx") ?? .plainText]
        panel.allowsMultipleSelection = false
        if panel.runModal() == .OK, let url = panel.url,
           let content = try? String(contentsOf: url, encoding: .utf8) {
            editorText = content
            onApplySource()
        }
    }

    private func exportMdxFile() {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = "\(selectedComponent?.tag ?? selectedScene?.id ?? "snippet").mdx"
        if panel.runModal() == .OK, let url = panel.url {
            try? editorText.write(to: url, atomically: true, encoding: .utf8)
        }
    }
}

/// Native macOS `NSTextView` monospace editor with smart quotes, smart dashes, and spellcheck disabled.
public struct CodeTextView: NSViewRepresentable {
    @Binding public var text: String
    public let isDarkMode: Bool

    public func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    public func makeNSView(context: Context) -> NSScrollView {
        let scrollView = NSScrollView()
        scrollView.hasVerticalScroller = true
        scrollView.hasHorizontalScroller = false
        scrollView.drawsBackground = false

        let textView = NSTextView()
        textView.delegate = context.coordinator
        textView.isRichText = false
        textView.isEditable = true
        textView.isSelectable = true
        textView.allowsUndo = true
        textView.isAutomaticQuoteSubstitutionEnabled = false
        textView.isAutomaticDashSubstitutionEnabled = false
        textView.isAutomaticTextReplacementEnabled = false
        textView.isAutomaticSpellingCorrectionEnabled = false
        textView.isContinuousSpellCheckingEnabled = false
        textView.isGrammarCheckingEnabled = false
        textView.usesFindBar = true
        textView.textContainerInset = NSSize(width: 10, height: 10)
        textView.font = NSFont.monospacedSystemFont(ofSize: 12.2, weight: .regular)
        textView.isVerticallyResizable = true
        textView.isHorizontallyResizable = false
        textView.autoresizingMask = [.width]
        textView.textContainer?.widthTracksTextView = true

        applyColors(to: textView)
        textView.string = text
        scrollView.documentView = textView
        return scrollView
    }

    public func updateNSView(_ scrollView: NSScrollView, context: Context) {
        guard let textView = scrollView.documentView as? NSTextView else { return }
        applyColors(to: textView)
        if textView.string != text {
            context.coordinator.isUpdatingFromSwiftUI = true
            textView.string = text
            context.coordinator.isUpdatingFromSwiftUI = false
        }
    }

    private func applyColors(to textView: NSTextView) {
        textView.backgroundColor = isDarkMode
            ? NSColor(red: 0.082, green: 0.082, blue: 0.088, alpha: 1)
            : NSColor(red: 0.996, green: 0.996, blue: 0.996, alpha: 1)
        textView.textColor = isDarkMode ? NSColor(white: 0.92, alpha: 1) : NSColor(white: 0.12, alpha: 1)
        textView.insertionPointColor = textView.textColor ?? .labelColor
    }

    public final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: CodeTextView
        var isUpdatingFromSwiftUI = false

        init(_ parent: CodeTextView) {
            self.parent = parent
        }

        public func textDidChange(_ notification: Notification) {
            guard !isUpdatingFromSwiftUI, let textView = notification.object as? NSTextView else { return }
            parent.text = textView.string
        }
    }
}

private struct FlowChipWrap: Layout {
    let spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let maxW = proposal.width ?? 320
        var x: CGFloat = 0
        var y: CGFloat = 0
        var lineH: CGFloat = 0
        for sub in subviews {
            let sz = sub.sizeThatFits(.unspecified)
            if x > 0 && x + sz.width > maxW {
                x = 0
                y += lineH + spacing
                lineH = 0
            }
            x += sz.width + spacing
            lineH = max(lineH, sz.height)
        }
        return CGSize(width: maxW, height: y + lineH)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var x = bounds.minX
        var y = bounds.minY
        var lineH: CGFloat = 0
        for sub in subviews {
            let sz = sub.sizeThatFits(.unspecified)
            if x > bounds.minX && x + sz.width > bounds.maxX {
                x = bounds.minX
                y += lineH + spacing
                lineH = 0
            }
            sub.place(at: CGPoint(x: x, y: y), proposal: ProposedViewSize(sz))
            x += sz.width + spacing
            lineH = max(lineH, sz.height)
        }
    }
}
#endif
