#if os(iOS)
#if canImport(GalleryShared)
import GalleryShared
#endif
import IntelligentUIComponents
import IntelligentUICore
import SwiftUI

@main
struct IUIGalleryiOSApp: App {
    @State private var preferences = GalleryPreferences()
    private let catalogResult: Result<GalleryCatalog, Error>

    init() {
        do {
            self.catalogResult = .success(try GalleryCatalogLoader.load())
        } catch {
            self.catalogResult = .failure(error)
        }
    }

    var body: some Scene {
        WindowGroup {
            Group {
                switch catalogResult {
                case let .success(catalog):
                    GalleryiOSHomeView(catalog: catalog, preferences: preferences)
                case let .failure(error):
                    ContentUnavailableView(
                        "Catalog Unavailable",
                        systemImage: "exclamationmark.triangle",
                        description: Text(error.localizedDescription)
                    )
                }
            }
            .preferredColorScheme(preferences.colorScheme)
            .dynamicTypeSize(preferences.dynamicTypePreset.dynamicTypeSize)
        }
    }
}

public struct GalleryiOSHomeView: View {
    public let catalog: GalleryCatalog
    @Bindable public var preferences: GalleryPreferences

    @State private var activeTab: Int = 0 // 0 = Scenes, 1 = Primitives, 2 = Components
    @State private var searchText = ""

    public init(catalog: GalleryCatalog, preferences: GalleryPreferences) {
        self.catalog = catalog
        self.preferences = preferences
    }

    private var query: String {
        searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    public var body: some View {
        NavigationStack {
            List {
                Section {
                    coverageHeaderCard
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                        .listRowBackground(Color.clear)
                        .listRowSeparator(.hidden)
                }

                if activeTab == 0 {
                    scenarioSections
                } else if activeTab == 1 {
                    docSections(groups: catalog.componentGroups())
                } else {
                    docSections(groups: catalog.hostComponentGroups())
                }
            }
            .listStyle(.insetGrouped)
            .navigationTitle(preferences.isEnglish ? "IUIGallery" : "IUIGallery 展廊")
            .searchable(
                text: $searchText,
                prompt: preferences.isEnglish ? "Search scenes, primitives, or components..." : "搜索场景、原语或宿主组件…"
            )
            .toolbar {
                ToolbarItemGroup(placement: .topBarTrailing) {
                    Button {
                        preferences.isDarkMode.toggle()
                    } label: {
                        Image(systemName: preferences.isDarkMode ? "sun.max.fill" : "moon.fill")
                    }
                    Button {
                        preferences.isEnglish.toggle()
                    } label: {
                        Text(preferences.isEnglish ? "中文" : "EN")
                            .font(.subheadline.weight(.semibold))
                    }
                    Menu {
                        ForEach(GalleryDynamicTypePreset.allCases) { preset in
                            Button {
                                preferences.dynamicTypePreset = preset
                            } label: {
                                if preferences.dynamicTypePreset == preset {
                                    Label("Dynamic Type \(preset.rawValue)", systemImage: "checkmark")
                                } else {
                                    Text("Dynamic Type \(preset.rawValue)")
                                }
                            }
                        }
                    } label: {
                        Text(preferences.dynamicTypePreset.rawValue)
                            .font(.caption.weight(.bold))
                            .padding(.horizontal, 6)
                            .padding(.vertical, 3)
                            .background(Color.secondary.opacity(0.14), in: Capsule())
                    }
                }
            }
        }
    }

    private var coverageHeaderCard: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 8) {
                Label(
                    preferences.isEnglish
                        ? "\(catalog.scenes.count) Scenes · \(catalog.components.count) Primitives · \(catalog.hostComponents.count) Components"
                        : "\(catalog.scenes.count) 个场景 · \(catalog.components.count) 个原语 · \(catalog.hostComponents.count) 个宿主组件",
                    systemImage: "checkmark.seal.fill"
                )
                .font(.caption.weight(.semibold))
                .foregroundStyle(preferences.isDarkMode ? Color(red: 0.051, green: 0.051, blue: 0.051) : Color.white)
                .padding(.horizontal, 10)
                .padding(.vertical, 5)
                .background(
                    preferences.isDarkMode ? Color(red: 0.957, green: 0.957, blue: 0.961) : Color(red: 0.094, green: 0.094, blue: 0.106),
                    in: Capsule()
                )
                Spacer()
            }

            Picker("Mode", selection: $activeTab) {
                Text(preferences.isEnglish ? "Scenes" : "场景库").tag(0)
                Text(preferences.isEnglish ? "Primitives" : "原语库").tag(1)
                Text(preferences.isEnglish ? "Components" : "宿主组件").tag(2)
            }
            .pickerStyle(.segmented)
        }
        .padding(14)
        .background(Color(uiColor: .secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 16, style: .continuous))
    }

    @ViewBuilder
    private var scenarioSections: some View {
        ForEach(catalog.sections) { section in
            let items = catalog.items(in: section.id).filter { item in
                guard !query.isEmpty else { return true }
                return item.id.lowercased().contains(query)
                    || item.titleZh.lowercased().contains(query)
                    || item.titleEn.lowercased().contains(query)
                    || item.primitives.contains { $0.lowercased().contains(query) }
            }
            if !items.isEmpty {
                Section(section.localizedTitle(isEnglish: preferences.isEnglish)) {
                    ForEach(items) { item in
                        NavigationLink {
                            GalleryiOSDetailView(item: item, preferences: preferences)
                        } label: {
                            VStack(alignment: .leading, spacing: 5) {
                                HStack(spacing: 8) {
                                    Text(item.indexBadge)
                                        .font(.caption.monospacedDigit().weight(.bold))
                                        .foregroundStyle(.secondary)
                                    Text(item.localizedTitle(isEnglish: preferences.isEnglish))
                                        .font(.body.weight(.semibold))
                                        .lineLimit(1)
                                    Spacer()
                                    Text(item.variants?.isEmpty == false
                                        ? (preferences.isEnglish ? "\(item.presets.count) examples" : "\(item.presets.count) 种示例")
                                        : item.modeBadge(for: item.payload))
                                        .font(.caption2.weight(.medium))
                                        .foregroundStyle(.secondary)
                                        .padding(.horizontal, 7)
                                        .padding(.vertical, 2)
                                        .background(Color.primary.opacity(0.06), in: Capsule())
                                }
                                Text(item.localizedSubtitle(isEnglish: preferences.isEnglish))
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                                    .lineLimit(2)
                            }
                            .padding(.vertical, 2)
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func docSections(
        groups: [(id: String, titleZh: String, titleEn: String, items: [GalleryComponentDoc])]
    ) -> some View {
        ForEach(groups, id: \.id) { group in
            let comps = group.items.filter { comp in
                guard !query.isEmpty else { return true }
                return comp.tag.lowercased().contains(query)
                    || comp.jsxName.lowercased().contains(query)
                    || comp.titleZh.lowercased().contains(query)
                    || comp.titleEn.lowercased().contains(query)
            }
            if !comps.isEmpty {
                Section(preferences.isEnglish ? group.titleEn : group.titleZh) {
                    ForEach(comps) { comp in
                        NavigationLink {
                            GalleryiOSComponentDetailView(component: comp, preferences: preferences)
                        } label: {
                            HStack {
                                Text(comp.jsxName)
                                    .font(.body.weight(.semibold))
                                Spacer()
                                Text(comp.localizedTitle(isEnglish: preferences.isEnglish))
                                    .font(.subheadline)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                }
            }
        }
    }
}

private struct GalleryiOSDetailView: View {
    let item: GalleryItem
    @Bindable var preferences: GalleryPreferences

    @Environment(\.horizontalSizeClass) private var horizontalSizeClass
    @StateObject private var engine = GallerySceneEngine()
    @State private var lightboxItem: GalleryiOSLightboxItem?
    @State private var selectedPreset = 0

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                if item.presets.count > 1 {
                    Picker(preferences.isEnglish ? "Example" : "示例", selection: $selectedPreset) {
                        ForEach(Array(item.presets.enumerated()), id: \.element.id) { index, preset in
                            Text(preset.localizedLabel(isEnglish: preferences.isEnglish)).tag(index)
                        }
                    }
                    .pickerStyle(.segmented)
                }
                let config = IntelligentUIRenderConfig(
                    theme: .standard,
                    strings: preferences.strings,
                    imageLoader: GalleryDemoImageLoader.shared,
                    mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true),
                    enabledExtendedPrimitives: item.enabledExtendedPrimitives,
                    onCallback: { [weak engine] cbId, args in
                        Task { @MainActor in engine?.dispatchCallback(callbackId: cbId, args: args) }
                    },
                    onAction: { [weak engine] action in
                        Task { @MainActor in
                            engine?.recordAction(action)
                            if action.type == "open_image_lightbox",
                               let src = action.payload?["src"]?.stringValue,
                               let url = URL(string: src) {
                                lightboxItem = GalleryiOSLightboxItem(url: url, alt: action.payload?["alt"]?.stringValue ?? "")
                            }
                        }
                    }
                )
                IntelligentUISurfaceView(store: engine.store, fallbackMarkdown: engine.fallbackMarkdown, config: config)
            }
            .padding(16)
        }
        .sheet(item: $lightboxItem) { item in
            GalleryiOSLightboxSheet(item: item)
                .preferredColorScheme(.dark)
        }
        .background(
            (preferences.isDarkMode
                ? Color(red: 0.1294, green: 0.1294, blue: 0.1294)
                : Color.white).ignoresSafeArea()
        )
        .navigationTitle(item.localizedTitle(isEnglish: preferences.isEnglish))
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { sync() }
        .onChange(of: selectedPreset) { _, _ in sync() }
        .onChange(of: preferences.isDarkMode) { _, _ in updateContext() }
        .onChange(of: preferences.isEnglish) { _, _ in updateContext() }
        .onDisappear { engine.teardown() }
    }

    private func sync() {
        let preset = item.presets[selectedPreset]
        engine.mountPrecompiled(
            payload: preset.payload,
            contextKey: preset.id,
            enabledExtended: item.enabledExtendedPrimitives,
            hostContext: preferences.hostContext(breakpointOverride: horizontalSizeClass == .regular ? .regular : .compact)
        )
    }

    private func updateContext() {
        engine.updateHostContextIfNeeded(
            preferences.hostContext(breakpointOverride: horizontalSizeClass == .regular ? .regular : .compact)
        )
    }
}

private struct GalleryiOSComponentDetailView: View {
    let component: GalleryComponentDoc
    @Bindable var preferences: GalleryPreferences

    @StateObject private var engine = GallerySceneEngine()
    @State private var presetIndex = 0
    @State private var lightboxItem: GalleryiOSLightboxItem?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 14) {
                Text(component.localizedSummary(isEnglish: preferences.isEnglish))
                    .font(.footnote)
                    .foregroundStyle(.secondary)

                if component.presets.count > 1 {
                    Picker("Preset", selection: $presetIndex) {
                        ForEach(Array(component.presets.enumerated()), id: \.element.id) { idx, preset in
                            Text(preset.localizedLabel(isEnglish: preferences.isEnglish)).tag(idx)
                        }
                    }
                    .pickerStyle(.segmented)
                }

                let config = IntelligentUIRenderConfig(
                    theme: .standard,
                    strings: preferences.strings,
                    imageLoader: GalleryDemoImageLoader.shared,
                    mediaUrlPolicy: DefaultMediaUrlPolicy(allowExternalMedia: true),
                    enabledExtendedPrimitives: component.enabledExtendedPrimitives,
                    onCallback: { [weak engine] cbId, args in
                        Task { @MainActor in engine?.dispatchCallback(callbackId: cbId, args: args) }
                    },
                    onAction: { [weak engine] action in
                        Task { @MainActor in
                            engine?.recordAction(action)
                            if action.type == "open_image_lightbox",
                               let src = action.payload?["src"]?.stringValue,
                               let url = URL(string: src) {
                                lightboxItem = GalleryiOSLightboxItem(url: url, alt: action.payload?["alt"]?.stringValue ?? "")
                            }
                        }
                    }
                )
                IntelligentUISurfaceView(store: engine.store, fallbackMarkdown: engine.fallbackMarkdown, config: config)
            }
            .padding(16)
        }
        .sheet(item: $lightboxItem) { item in
            GalleryiOSLightboxSheet(item: item)
                .preferredColorScheme(.dark)
        }
        .background(
            (preferences.isDarkMode
                ? Color(red: 0.1294, green: 0.1294, blue: 0.1294)
                : Color.white).ignoresSafeArea()
        )
        .navigationTitle("\(component.jsxName) · \(component.localizedTitle(isEnglish: preferences.isEnglish))")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear { sync() }
        .onChange(of: presetIndex) { _, _ in sync() }
        .onChange(of: preferences.isDarkMode) { _, _ in updateContext() }
        .onChange(of: preferences.isEnglish) { _, _ in updateContext() }
        .onDisappear { engine.teardown() }
    }

    private func sync() {
        guard !component.presets.isEmpty else { return }
        let idx = min(max(0, presetIndex), component.presets.count - 1)
        let preset = component.presets[idx]
        engine.mountPrecompiled(
            payload: preset.payload,
            contextKey: "ios-comp::\(component.tag)::\(preset.id)",
            enabledExtended: component.enabledExtendedPrimitives,
            hostContext: preferences.hostContext(breakpointOverride: .compact),
            preserveOnSameKey: false
        )
    }

    private func updateContext() {
        engine.updateHostContextIfNeeded(preferences.hostContext(breakpointOverride: .compact))
    }
}

private struct GalleryiOSLightboxItem: Identifiable {
    let id: String
    let url: URL
    let alt: String

    init(url: URL, alt: String) {
        self.id = url.absoluteString
        self.url = url
        self.alt = alt
    }
}

private struct GalleryiOSLightboxSheet: View {
    let item: GalleryiOSLightboxItem
    @Environment(\.dismiss) private var dismiss
    @State private var loaded: UIImage?
    @State private var failed = false

    var body: some View {
        NavigationStack {
            ZStack {
                Color.black.ignoresSafeArea()
                if let loaded {
                    SwiftUI.Image(uiImage: loaded)
                        .resizable()
                        .scaledToFit()
                        .padding(16)
                } else if failed {
                    SwiftUI.Image(systemName: "photo")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                } else {
                    ProgressView().tint(.white)
                }
            }
            .navigationTitle(item.alt.isEmpty ? "Preview" : item.alt)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") { dismiss() }
                }
            }
            .task(id: item.url) {
                do {
                    let data = try await GalleryDemoImageLoader.shared.loadImageData(from: item.url)
                    if let decoded = UIImage(data: data) {
                        loaded = decoded
                    } else {
                        failed = true
                    }
                } catch {
                    failed = true
                }
            }
        }
    }
}
#endif
