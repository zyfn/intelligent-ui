#if os(macOS)
#if canImport(GalleryShared)
import GalleryShared
#endif
import IntelligentUIComponents
import IntelligentUICore
import SwiftUI

public struct CanvasStageView: View {
    public let title: String
    public let sidebarMode: GallerySidebarMode
    public let primitiveCount: Int
    public let macroCount: Int
    public let selectedComponent: GalleryComponentDoc?
    @Binding public var selectedPresetIndex: Int
    public let selectedScene: GalleryItem?
    @Binding public var useEvolvedV2: Bool
    public let enabledExtended: Set<PrimitiveTag>
    @Bindable public var preferences: GalleryPreferences
    @ObservedObject public var engine: GallerySceneEngine
    public let onPlayToggle: () -> Void
    public let onOpenEvents: () -> Void
    public let onPreviewImage: (URL, String) -> Void

    private var responseCanvasBackground: Color {
        preferences.isDarkMode
            ? Color(red: 0.1294, green: 0.1294, blue: 0.1294)
            : Color.white
    }

    private var toolbarBackground: Color {
        preferences.isDarkMode
            ? Color(red: 0.094, green: 0.094, blue: 0.102)
            : Color(red: 0.984, green: 0.984, blue: 0.988)
    }

    private var guideLineColor: Color {
        Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.06)
    }

    public var body: some View {
        VStack(spacing: 0) {
            topToolbar
            Divider()
            canvasArea
            Divider()
            bottomStatusBar
        }
    }

    private var topToolbar: some View {
        HStack(spacing: 8) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .lineLimit(1)

            Spacer(minLength: 12)

            // Usage disclosure toggle (ⓘ)
            Button {
                withAnimation(.easeInOut(duration: 0.18)) {
                    preferences.showUsage.toggle()
                    if preferences.showUsage {
                        preferences.showInspector = true
                    }
                }
            } label: {
                Image(systemName: "info.circle")
                    .font(.system(size: 13.5, weight: .medium))
                    .foregroundStyle(preferences.showUsage ? .primary : .secondary)
                    .frame(width: 28, height: 26)
                    .background(
                        preferences.showUsage ? Color.primary.opacity(preferences.isDarkMode ? 0.12 : 0.09) : Color.clear,
                        in: RoundedRectangle(cornerRadius: 6, style: .continuous)
                    )
            }
            .buttonStyle(.plain)
            .help(preferences.isEnglish ? "Toggle Component Usage" : "显示/隐藏组件用法")

            // Streaming playback split control (▶ 播放 ∨)
            HStack(spacing: 0) {
                Button(action: onPlayToggle) {
                    HStack(spacing: 5) {
                        Image(systemName: engine.isStreaming ? "stop.fill" : "play.fill")
                            .font(.system(size: 10.5))
                        Text(
                            engine.isStreaming
                                ? (preferences.isEnglish ? "Stop" : "停止")
                                : (preferences.isEnglish ? "Play" : "播放")
                        )
                        .font(.system(size: 12, weight: .medium))
                    }
                    .padding(.leading, 9)
                    .padding(.trailing, 6)
                    .frame(height: 26)
                }
                .buttonStyle(.plain)

                Divider().frame(height: 14)

                Menu {
                    ForEach(GalleryPlaybackSpeed.allCases) { speed in
                        Button {
                            preferences.playbackSpeed = speed
                        } label: {
                            if preferences.playbackSpeed == speed {
                                Label(
                                    preferences.isEnglish ? "Speed \(speed.label)" : "流式倍速 \(speed.label)",
                                    systemImage: "checkmark"
                                )
                            } else {
                                Text(preferences.isEnglish ? "Speed \(speed.label)" : "流式倍速 \(speed.label)")
                            }
                        }
                    }
                } label: {
                    Image(systemName: "chevron.down")
                        .font(.system(size: 9.5, weight: .semibold))
                        .padding(.horizontal, 6)
                        .frame(height: 26)
                }
                .menuStyle(.borderlessButton)
                .menuIndicator(.hidden)
                .fixedSize()
            }
            .background(
                engine.isStreaming
                    ? Color.primary.opacity(preferences.isDarkMode ? 0.16 : 0.11)
                    : Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.05),
                in: RoundedRectangle(cornerRadius: 7, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
            }

            // Viewport width picker (390 pt ⌄)
            Menu {
                ForEach(GalleryViewportWidth.allCases) { width in
                    Button {
                        preferences.viewportWidth = width
                    } label: {
                        if preferences.viewportWidth == width {
                            Label(width.localizedLabel(isEnglish: preferences.isEnglish), systemImage: "checkmark")
                        } else {
                            Text(width.localizedLabel(isEnglish: preferences.isEnglish))
                        }
                    }
                }
            } label: {
                Text(preferences.viewportWidth.localizedLabel(isEnglish: preferences.isEnglish))
                    .font(.system(size: 12, weight: .medium).monospacedDigit())
            }
            .menuStyle(.borderlessButton)
            .fixedSize()
            .padding(.horizontal, 9)
            .frame(height: 26)
            .background(
                Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.05),
                in: RoundedRectangle(cornerRadius: 7, style: .continuous)
            )
            .overlay {
                RoundedRectangle(cornerRadius: 7, style: .continuous)
                    .strokeBorder(Color.primary.opacity(0.08), lineWidth: 0.5)
            }

            // Light / Dark toggle
            Button {
                preferences.isDarkMode.toggle()
            } label: {
                Image(systemName: preferences.isDarkMode ? "sun.max.fill" : "moon.fill")
                    .font(.system(size: 12.5))
                    .foregroundStyle(.primary.opacity(0.78))
                    .frame(width: 28, height: 26)
                    .background(
                        Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.05),
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
            }
            .buttonStyle(.plain)
            .help(preferences.isDarkMode ? "Switch to Light Mode" : "Switch to Dark Mode")

            // ZH / EN toggle
            Button {
                preferences.isEnglish.toggle()
            } label: {
                Text(preferences.isEnglish ? "EN" : "中")
                    .font(.system(size: 11.5, weight: .semibold))
                    .foregroundStyle(.primary.opacity(0.78))
                    .frame(width: 28, height: 26)
                    .background(
                        Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.05),
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
            }
            .buttonStyle(.plain)
            .help("Toggle Chinese / English")

            // Inspector toggle (◫)
            Button {
                withAnimation(.easeInOut(duration: 0.18)) {
                    preferences.showInspector.toggle()
                }
            } label: {
                Image(systemName: "sidebar.right")
                    .font(.system(size: 13.5))
                    .foregroundStyle(preferences.showInspector ? .primary : .secondary)
                    .frame(width: 28, height: 26)
                    .background(
                        preferences.showInspector ? Color.primary.opacity(preferences.isDarkMode ? 0.12 : 0.09) : Color.clear,
                        in: RoundedRectangle(cornerRadius: 6, style: .continuous)
                    )
            }
            .buttonStyle(.plain)
            .help(preferences.isEnglish ? "Toggle Inspector" : "显示/隐藏右侧检查器")
        }
        .padding(.horizontal, 16)
        .frame(height: 46)
        .background(toolbarBackground)
    }

    private var canvasArea: some View {
        ZStack(alignment: .topLeading) {
            responseCanvasBackground

            VStack(spacing: 0) {
                canvasSubBar

                GeometryReader { proxy in
                    ScrollView {
                        HStack(spacing: 0) {
                            Spacer(minLength: 16)
                            flatResponseColumn(minHeight: proxy.size.height)
                            Spacer(minLength: 16)
                        }
                        .frame(maxWidth: .infinity, minHeight: proxy.size.height, alignment: .top)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var canvasSubBar: some View {
        let hasPresets = (sidebarMode == .components || sidebarMode == .macros) && (selectedComponent?.presets.count ?? 0) > 1
        let hasEvolution = sidebarMode == .scenes
            && (selectedScene?.supportsMacroEvolutionToggle == true)
            && (selectedScene?.evolvedPayload != nil)

        if hasPresets || hasEvolution || engine.isStreaming {
            HStack(spacing: 10) {
                if hasPresets, let comp = selectedComponent {
                    Text(preferences.isEnglish ? "Example" : "示例")
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(.secondary)

                    let currentIdx = min(max(0, selectedPresetIndex), comp.presets.count - 1)
                    Menu {
                        ForEach(Array(comp.presets.enumerated()), id: \.element.id) { idx, preset in
                            Button {
                                selectedPresetIndex = idx
                            } label: {
                                if idx == selectedPresetIndex {
                                    Label(preset.localizedLabel(isEnglish: preferences.isEnglish), systemImage: "checkmark")
                                } else {
                                    Text(preset.localizedLabel(isEnglish: preferences.isEnglish))
                                }
                            }
                        }
                    } label: {
                        Text(comp.presets[currentIdx].localizedLabel(isEnglish: preferences.isEnglish))
                            .font(.system(size: 12, weight: .medium))
                    }
                    .menuStyle(.borderlessButton)
                    .fixedSize()
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4.5)
                    .background(
                        Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.045),
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
                    .overlay {
                        RoundedRectangle(cornerRadius: 7, style: .continuous)
                            .strokeBorder(Color.primary.opacity(0.09), lineWidth: 0.5)
                    }
                }

                if hasEvolution {
                    Picker("", selection: $useEvolvedV2) {
                        Text(preferences.isEnglish ? "v1 Server Inline" : "v1 服务端内联").tag(false)
                        Text(preferences.isEnglish ? "v2 Client-Latest" : "v2 客户端预置演进").tag(true)
                    }
                    .pickerStyle(.segmented)
                    .labelsHidden()
                    .frame(maxWidth: 320)
                }

                Spacer()

                if engine.isStreaming {
                    HStack(spacing: 6) {
                        ProgressView(value: engine.streamingProgress)
                            .progressViewStyle(.linear)
                            .frame(width: 84)
                        Text("\(Int(engine.streamingProgress * 100))%")
                            .font(.system(size: 11, weight: .medium).monospacedDigit())
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .padding(.horizontal, 18)
            .padding(.vertical, 10)
            .overlay(alignment: .bottom) {
                Rectangle()
                    .fill(guideLineColor)
                    .frame(height: 0.5)
            }
        }
    }

    private func flatResponseColumn(minHeight: CGFloat) -> some View {
        let config = IntelligentUIRenderConfig(
            theme: .standard,
            strings: preferences.strings,
            imageLoader: GalleryDemoImageLoader.shared,
            mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true),
            enabledExtendedPrimitives: enabledExtended,
            onCallback: { [weak engine] callbackId, args in
                Task { @MainActor in
                    engine?.dispatchCallback(callbackId: callbackId, args: args)
                }
            },
            onAction: { [weak engine] action in
                Task { @MainActor in
                    engine?.recordAction(action)
                }
            },
            onImagePreview: { url, alt in
                Task { @MainActor in
                    onPreviewImage(url, alt)
                }
            }
        )

        return IntelligentUISurfaceView(
            store: engine.store,
            fallbackMarkdown: engine.fallbackMarkdown,
            config: config
        )
        .padding(.horizontal, 16)
        .padding(.vertical, 24)
        .frame(
            width: preferences.viewportWidth.points,
            alignment: .leading
        )
        .frame(
            maxWidth: preferences.viewportWidth.points == nil ? 760 : nil,
            alignment: .leading
        )
        .frame(minHeight: minHeight, alignment: .topLeading)
        .overlay(alignment: .leading) {
            if preferences.viewportWidth.points != nil {
                Rectangle().fill(guideLineColor).frame(width: 0.5)
            }
        }
        .overlay(alignment: .trailing) {
            if preferences.viewportWidth.points != nil {
                Rectangle().fill(guideLineColor).frame(width: 0.5)
            }
        }
    }

    private var bottomStatusBar: some View {
        HStack(spacing: 10) {
            HStack(spacing: 6) {
                Image(systemName: preferences.viewportWidth == .auto ? "macwindow" : "iphone")
                    .font(.system(size: 11))
                    .foregroundStyle(.secondary)
                Text("\(preferences.viewportWidth.localizedLabel(isEnglish: preferences.isEnglish)) · 100% · \(engine.payloadModeSummary)")
                    .font(.system(size: 11).monospacedDigit())
                    .foregroundStyle(.secondary)
                if let ms = engine.lastCompileMs {
                    Text(String(format: "· %.0f ms", ms))
                        .font(.system(size: 11).monospacedDigit())
                        .foregroundStyle(.tertiary)
                }
            }

            Spacer(minLength: 8)

            if let summary = engine.lastActionSummary {
                Button(action: onOpenEvents) {
                    HStack(spacing: 4) {
                        Image(systemName: "bolt.fill")
                            .font(.system(size: 9.5))
                        Text(summary)
                            .font(.system(size: 10.5, design: .monospaced))
                            .lineLimit(1)
                    }
                    .foregroundStyle(.primary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 2.5)
                    .background(Color.primary.opacity(0.07), in: Capsule())
                }
                .buttonStyle(.plain)
            }

            Spacer(minLength: 8)

            Text(
                preferences.isEnglish
                    ? "Standard · \(primitiveCount) primitives · \(macroCount) macros"
                    : "Standard · \(primitiveCount) 原语 · \(macroCount) 宏组件"
            )
                .font(.system(size: 11))
                .foregroundStyle(.secondary)
        }
        .padding(.horizontal, 14)
        .frame(height: 29)
        .background(toolbarBackground)
    }
}
#endif
