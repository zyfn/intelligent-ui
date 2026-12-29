#if os(macOS)
import AppKit
#if canImport(GalleryShared)
import GalleryShared
#endif
import IntelligentUIComponents
import IntelligentUICore
import SwiftUI

public enum InspectorTab: String, CaseIterable, Sendable, Identifiable {
    case source
    case payload
    case events

    public var id: String { rawValue }
}

public enum DesignSpecSection: String, CaseIterable, Sendable, Identifiable {
    case colors
    case typography
    case spacing
    case architecture

    public var id: String { rawValue }

    public func localizedTitle(isEnglish: Bool) -> String {
        switch self {
        case .colors: return isEnglish ? "Colors & Surfaces" : "色彩与表面"
        case .typography: return isEnglish ? "Typography" : "字体阶梯"
        case .spacing: return isEnglish ? "Radii & Auto-Spacing" : "圆角与自动间距"
        case .architecture: return isEnglish ? "Architecture & Card Rules" : "两层可见性与卡片规范"
        }
    }

    public var iconName: String {
        switch self {
        case .colors: return "paintpalette"
        case .typography: return "textformat.size"
        case .spacing: return "ruler"
        case .architecture: return "square.stack.3d.forward.dottedline"
        }
    }
}

private struct WorkbenchPreviewImageItem: Identifiable {
    let id = UUID()
    let url: URL
    let alt: String
}

public struct WorkbenchRootView: View {
    public let catalog: GalleryCatalog
    @Bindable public var preferences: GalleryPreferences

    @StateObject private var engine = GallerySceneEngine()
    @State private var sidebarMode: GallerySidebarMode = .scenes
    @State private var searchText = ""
    @State private var selectedComponentTag: String
    @State private var selectedHostComponentTag: String
    @State private var selectedPresetIndex = 0
    @State private var selectedSceneId: String
    @State private var selectedSpecSection: DesignSpecSection = .colors
    @State private var inspectorTab: InspectorTab = .source
    @State private var editorText = ""
    @State private var originalMdx = ""
    @State private var previewImage: WorkbenchPreviewImageItem?
    @State private var didApplyStartupEnv = false
    @State private var didScheduleSnapshot = false

    public init(catalog: GalleryCatalog, preferences: GalleryPreferences) {
        self.catalog = catalog
        self.preferences = preferences
        let defaultTag = catalog.components.first(where: { $0.tag == "col" })?.tag
            ?? catalog.components.first?.tag ?? "col"
        let defaultHostComponent = catalog.hostComponents.first?.tag ?? "ProductCard"
        let env = ProcessInfo.processInfo.environment
        let initialScene = (env["IUI_GALLERY_INITIAL_TAB"] ?? "scenes").lowercased() == "scenes"
            ? env["IUI_GALLERY_INITIAL_ID"].flatMap { catalog.sceneSelection(for: $0) }
            : nil
        _selectedComponentTag = State(initialValue: defaultTag)
        _selectedHostComponentTag = State(initialValue: defaultHostComponent)
        _selectedSceneId = State(initialValue: initialScene?.scene.id ?? catalog.scenes.first?.id ?? "01-surfaces-layout")
        _selectedPresetIndex = State(initialValue: initialScene?.index ?? 0)
    }

    private var selectedComponent: GalleryComponentDoc? {
        catalog.components.first(where: { $0.tag == selectedComponentTag }) ?? catalog.components.first
    }

    private var selectedHostComponent: GalleryComponentDoc? {
        catalog.hostComponents.first(where: { $0.tag == selectedHostComponentTag }) ?? catalog.hostComponents.first
    }

    private var activeComponentDoc: GalleryComponentDoc? {
        switch sidebarMode {
        case .components: return selectedComponent
        case .hostComponents: return selectedHostComponent
        case .scenes, .designSpec: return nil
        }
    }

    private var selectedPreset: GalleryComponentPreset? {
        let presets = sidebarMode == .scenes ? selectedScene?.presets : activeComponentDoc?.presets
        guard let presets else { return nil }
        return presets.indices.contains(selectedPresetIndex) ? presets[selectedPresetIndex] : presets.first
    }

    private var selectedScene: GalleryItem? {
        catalog.scenes.first(where: { $0.id == selectedSceneId }) ?? catalog.scenes.first
    }

    private var activeEnabledExtended: Set<PrimitiveTag> {
        PrimitiveRegistry.defaultEnabledExtendedTags
    }

    private var activeContextKey: String {
        switch sidebarMode {
        case .components:
            let presetId = selectedPreset?.id ?? "default"
            return "comp::\(selectedComponentTag)::\(presetId)"
        case .hostComponents:
            let presetId = selectedPreset?.id ?? "default"
            return "host::\(selectedHostComponentTag)::\(presetId)"
        case .scenes:
            return "scene::\(selectedPreset?.id ?? selectedSceneId)"
        case .designSpec:
            return "design-spec"
        }
    }

    private var stageTitle: String {
        switch sidebarMode {
        case .components, .hostComponents:
            guard let comp = activeComponentDoc else { return "IUIGallery" }
            return "\(comp.jsxName) · \(comp.localizedTitle(isEnglish: preferences.isEnglish))"
        case .scenes:
            guard let scene = selectedScene else { return "IUIGallery" }
            return "#\(scene.indexBadge) · \(scene.localizedTitle(isEnglish: preferences.isEnglish))"
        case .designSpec:
            return selectedSpecSection.localizedTitle(isEnglish: preferences.isEnglish)
        }
    }

    public var body: some View {
        HStack(spacing: 0) {
            SidebarView(
                catalog: catalog,
                preferences: preferences,
                sidebarMode: $sidebarMode,
                searchText: $searchText,
                selectedComponentTag: $selectedComponentTag,
                selectedHostComponentTag: $selectedHostComponentTag,
                selectedSceneId: $selectedSceneId,
                selectedSpecSection: $selectedSpecSection
            )
            .frame(width: 238)

            Divider()

            if sidebarMode == .designSpec {
                DesignSpecView(
                    preferences: preferences,
                    selectedSection: $selectedSpecSection
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                CanvasStageView(
                    title: stageTitle,
                    sidebarMode: sidebarMode,
                    primitiveCount: catalog.components.count,
                    hostComponentCount: catalog.hostComponents.count,
                    selectedComponent: activeComponentDoc,
                    selectedPresetIndex: $selectedPresetIndex,
                    selectedScene: selectedScene,
                    enabledExtended: activeEnabledExtended,
                    preferences: preferences,
                    engine: engine,
                    onPlayToggle: handlePlayToggle,
                    onOpenEvents: {
                        preferences.showInspector = true
                        inspectorTab = .events
                    },
                    onPreviewImage: { url, alt in
                        previewImage = WorkbenchPreviewImageItem(url: url, alt: alt)
                    }
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)

                if preferences.showInspector {
                    Divider()

                    InspectorPaneView(
                        sidebarMode: sidebarMode,
                        selectedComponent: activeComponentDoc,
                        selectedScene: selectedScene,
                        preferences: preferences,
                        engine: engine,
                        inspectorTab: $inspectorTab,
                        editorText: $editorText,
                        originalMdx: originalMdx,
                        onRestoreOriginal: handleRestoreOriginal,
                        onApplySource: handleApplySource
                    )
                    .frame(width: 368)
                }
            }
        }
        .background(Color(nsColor: .windowBackgroundColor))
        .onAppear {
            applyStartupEnvironmentIfNeeded()
            syncSelectionToEngine(resetEditor: true)
            scheduleSnapshotCaptureIfRequested()
        }
        .onChange(of: sidebarMode) { _, _ in selectFirstExample() }
        .onChange(of: selectedComponentTag) { _, _ in selectFirstExample() }
        .onChange(of: selectedHostComponentTag) { _, _ in selectFirstExample() }
        .onChange(of: selectedPresetIndex) { _, _ in
            syncSelectionToEngine(resetEditor: true)
        }
        .onChange(of: selectedSceneId) { _, _ in selectFirstExample() }
        .onChange(of: preferences.isDarkMode) { _, isDark in
            let appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
            for window in NSApplication.shared.windows {
                window.appearance = appearance
            }
            engine.updateHostContextIfNeeded(preferences.hostContext())
        }
        .onChange(of: preferences.isEnglish) { _, _ in
            engine.updateHostContextIfNeeded(preferences.hostContext())
        }
        .onChange(of: preferences.viewportWidth) { _, _ in
            engine.updateHostContextIfNeeded(preferences.hostContext())
        }
        .onDisappear {
            engine.teardown()
        }
        .sheet(item: $previewImage) { preview in
            VStack(spacing: 12) {
                HStack {
                    Text(preview.alt.isEmpty ? "Image Preview" : preview.alt)
                        .font(.headline)
                    Spacer()
                    Button(preferences.strings.selectDone) { previewImage = nil }
                }
                if let img = GalleryDemoImageLoader.shared.swiftUIImage(for: preview.url) {
                    img.resizable().scaledToFit()
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                } else {
                    Image(systemName: "photo")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                }
            }
            .padding(20)
            .frame(minWidth: 520, minHeight: 380)
        }
    }

    private func applyStartupEnvironmentIfNeeded() {
        guard !didApplyStartupEnv else { return }
        didApplyStartupEnv = true
        let env = ProcessInfo.processInfo.environment
        if let tab = env["IUI_GALLERY_INITIAL_TAB"]?.lowercased() {
            switch tab {
            case "scenes": sidebarMode = .scenes
            case "components", "primitives": sidebarMode = .components
            case "host", "hostcomponents": sidebarMode = .hostComponents
            case "design", "designspec": sidebarMode = .designSpec
            default: break
            }
        }
        if let id = env["IUI_GALLERY_INITIAL_ID"], !id.isEmpty {
            if sidebarMode == .components,
               let match = catalog.components.first(where: { $0.tag.caseInsensitiveCompare(id) == .orderedSame || $0.jsxName.caseInsensitiveCompare(id) == .orderedSame }) {
                selectedComponentTag = match.tag
            } else if sidebarMode == .hostComponents,
                      let match = catalog.hostComponents.first(where: { $0.tag.caseInsensitiveCompare(id) == .orderedSame || $0.jsxName.caseInsensitiveCompare(id) == .orderedSame }) {
                selectedHostComponentTag = match.tag
            } else if sidebarMode == .designSpec,
                      let match = DesignSpecSection(rawValue: id.lowercased()) {
                selectedSpecSection = match
            }
        }
    }

    private func scheduleSnapshotCaptureIfRequested() {
        guard !didScheduleSnapshot else { return }
        let env = ProcessInfo.processInfo.environment
        guard let outPath = env["IUI_GALLERY_SNAPSHOT_OUT"]?.trimmingCharacters(in: .whitespacesAndNewlines),
              !outPath.isEmpty else {
            return
        }
        didScheduleSnapshot = true
        let applyMdx = env["IUI_GALLERY_APPLY_MDX"]
        let isDark = preferences.isDarkMode

        Task { @MainActor in
            if let window = NSApplication.shared.windows.first(where: { $0.contentView != nil }) {
                window.appearance = NSAppearance(named: isDark ? .darkAqua : .aqua)
                window.setContentSize(NSSize(width: 1280, height: 820))
                window.layoutIfNeeded()
            }
            try? await Task.sleep(nanoseconds: 1_300_000_000)
            await waitForImagesIdle()

            if let applyMdx, !applyMdx.isEmpty {
                editorText = applyMdx
                handleApplySource()
                try? await Task.sleep(nanoseconds: 900_000_000)
                await waitForImagesIdle()
            }

            if let window = NSApplication.shared.windows.first(where: { $0.contentView != nil }) {
                window.appearance = NSAppearance(named: preferences.isDarkMode ? .darkAqua : .aqua)
                window.setContentSize(NSSize(width: 1280, height: 820))
                window.layoutIfNeeded()
                try? await Task.sleep(nanoseconds: 250_000_000)
                if let contentView = window.contentView {
                    contentView.layoutSubtreeIfNeeded()
                    contentView.displayIfNeeded()
                    let bounds = contentView.bounds
                    if let rep = contentView.bitmapImageRepForCachingDisplay(in: bounds) {
                        contentView.cacheDisplay(in: bounds, to: rep)
                        if let png = rep.representation(using: .png, properties: [:]) {
                            let url = URL(fileURLWithPath: outPath)
                            try? FileManager.default.createDirectory(
                                at: url.deletingLastPathComponent(),
                                withIntermediateDirectories: true
                            )
                            try? png.write(to: url, options: .atomic)
                        }
                    }
                }
            }
            NSApplication.shared.terminate(nil)
        }
    }

    private func waitForImagesIdle() async {
        let deadline = ContinuousClock.now + .seconds(4)
        while IUIImageLoadCoordinator.inFlightCount > 0 && ContinuousClock.now < deadline {
            try? await Task.sleep(nanoseconds: 50_000_000)
        }
        try? await Task.sleep(nanoseconds: 150_000_000)
    }

    private func selectFirstExample() {
        if selectedPresetIndex == 0 {
            syncSelectionToEngine(resetEditor: true)
        } else {
            // The index observer mounts the new item exactly once.
            selectedPresetIndex = 0
        }
    }

    private func syncSelectionToEngine(resetEditor: Bool) {
        switch sidebarMode {
        case .components, .hostComponents, .scenes:
            guard let preset = selectedPreset else { return }
            if resetEditor {
                originalMdx = preset.mdx
                editorText = preset.mdx
            }
            engine.mountPrecompiled(
                payload: preset.payload,
                contextKey: activeContextKey,
                enabledExtended: activeEnabledExtended,
                hostContext: preferences.hostContext(),
                preserveOnSameKey: false
            )
        case .designSpec:
            engine.stopStreaming()
        }
    }

    private func handleRestoreOriginal() {
        editorText = originalMdx
        syncSelectionToEngine(resetEditor: false)
    }

    private func handleApplySource() {
        engine.compileAndApply(
            mdx: editorText,
            contextKey: activeContextKey,
            enabledExtended: activeEnabledExtended,
            hostContext: preferences.hostContext()
        )
    }

    private func handlePlayToggle() {
        if engine.isStreaming {
            engine.stopStreaming()
            syncSelectionToEngine(resetEditor: false)
        } else {
            engine.startStreamingPlayback(
                mdx: editorText,
                contextKey: activeContextKey,
                speed: preferences.playbackSpeed,
                enabledExtended: activeEnabledExtended,
                hostContext: preferences.hostContext()
            )
        }
    }
}
#endif
