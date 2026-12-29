#if os(macOS)
#if canImport(GalleryShared)
import GalleryShared
#endif
import SwiftUI

public struct SidebarView: View {
    public let catalog: GalleryCatalog
    @Bindable public var preferences: GalleryPreferences
    @Binding public var sidebarMode: GallerySidebarMode
    @Binding public var searchText: String
    @Binding public var selectedComponentTag: String
    @Binding public var selectedHostComponentTag: String
    @Binding public var selectedSceneId: String
    @Binding public var selectedSpecSection: DesignSpecSection

    private var query: String {
        searchText.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
    }

    private var searchPlaceholder: String {
        switch sidebarMode {
        case .components: return preferences.isEnglish ? "Search primitives" : "搜索原语"
        case .hostComponents: return preferences.isEnglish ? "Search host components" : "搜索宿主组件"
        case .scenes: return preferences.isEnglish ? "Search scenes" : "搜索场景"
        case .designSpec: return ""
        }
    }

    public var body: some View {
        VStack(spacing: 0) {
            // Brand Header (with top inset clearing traffic-light buttons under hiddenTitleBar)
            HStack(spacing: 9) {
                BrandEmblemView(isDarkMode: preferences.isDarkMode)
                Text("IUIGallery")
                    .font(.system(size: 14.5, weight: .bold))
                Spacer()
                Text(catalog.hostComponents.isEmpty ? "\(catalog.components.count)" : "\(catalog.components.count)+\(catalog.hostComponents.count)")
                    .font(.system(size: 10.5, weight: .semibold, design: .monospaced))
                    .foregroundStyle(.secondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.primary.opacity(0.06), in: Capsule())
            }
            .padding(.top, 34)
            .padding(.horizontal, 14)
            .padding(.bottom, 12)

            // 4 Top Navigation Tabs
            VStack(spacing: 3) {
                sidebarModeButton(
                    mode: .scenes,
                    icon: "square.stack.3d.up",
                    title: preferences.isEnglish ? "Scenes" : "场景库",
                    count: "\(catalog.scenes.count)"
                )
                sidebarModeButton(
                    mode: .components,
                    icon: "cube",
                    title: preferences.isEnglish ? "Primitives" : "原语库",
                    count: "\(catalog.components.count)"
                )
                sidebarModeButton(
                    mode: .hostComponents,
                    icon: "puzzlepiece.extension",
                    title: preferences.isEnglish ? "Components" : "宿主组件",
                    count: "\(catalog.hostComponents.count)"
                )
                sidebarModeButton(
                    mode: .designSpec,
                    icon: "paintpalette",
                    title: preferences.isEnglish ? "Design Spec" : "设计规范",
                    count: nil
                )
            }
            .padding(.horizontal, 10)
            .padding(.bottom, 10)

            // Search Field (shown for scenes, primitives & host components)
            if sidebarMode != .designSpec {
                HStack(spacing: 6) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 12))
                        .foregroundStyle(.secondary)
                    TextField(searchPlaceholder, text: $searchText)
                    .textFieldStyle(.plain)
                    .font(.system(size: 12.5))

                    if !searchText.isEmpty {
                        Button {
                            searchText = ""
                        } label: {
                            Image(systemName: "xmark.circle.fill")
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                        .buttonStyle(.plain)
                    }
                }
                .padding(.horizontal, 9)
                .padding(.vertical, 6)
                .background(
                    Color.primary.opacity(preferences.isDarkMode ? 0.08 : 0.05),
                    in: RoundedRectangle(cornerRadius: 8, style: .continuous)
                )
                .padding(.horizontal, 12)
                .padding(.bottom, 8)
            }

            Divider()

            // Grouped Scrollable List
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    switch sidebarMode {
                    case .components:
                        groupedDocsList(groups: catalog.componentGroups(), selectedTag: $selectedComponentTag)
                    case .hostComponents:
                        groupedDocsList(groups: catalog.hostComponentGroups(), selectedTag: $selectedHostComponentTag)
                    case .scenes:
                        scenesList
                    case .designSpec:
                        designSpecList
                    }
                }
                .padding(.horizontal, 10)
                .padding(.vertical, 10)
            }
        }
        .background(
            preferences.isDarkMode
                ? Color(red: 0.0902, green: 0.0902, blue: 0.0902)
                : Color(red: 0.9686, green: 0.9686, blue: 0.9725)
        )
    }

    private func sidebarModeButton(
        mode: GallerySidebarMode,
        icon: String,
        title: String,
        count: String?
    ) -> some View {
        let active = sidebarMode == mode
        return Button {
            sidebarMode = mode
        } label: {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 12.5, weight: .medium))
                    .foregroundStyle(active ? .primary : .secondary)
                    .frame(width: 16)
                Text(title)
                    .font(.system(size: 13, weight: active ? .semibold : .medium))
                    .foregroundStyle(active ? .primary : .secondary)
                Spacer()
                if let count {
                    Text(count)
                        .font(.system(size: 11.5, weight: .medium).monospacedDigit())
                        .foregroundStyle(active ? .primary : .secondary)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6.5)
            .background(
                active
                    ? (preferences.isDarkMode ? Color.white.opacity(0.10) : Color.black.opacity(0.07))
                    : Color.clear,
                in: RoundedRectangle(cornerRadius: 8, style: .continuous)
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    private func groupedDocsList(
        groups: [(id: String, titleZh: String, titleEn: String, items: [GalleryComponentDoc])],
        selectedTag: Binding<String>
    ) -> some View {
        ForEach(groups, id: \.id) { group in
            let filtered = group.items.filter { comp in
                guard !query.isEmpty else { return true }
                return comp.tag.lowercased().contains(query)
                    || comp.jsxName.lowercased().contains(query)
                    || comp.titleZh.lowercased().contains(query)
                    || comp.titleEn.lowercased().contains(query)
            }
            if !filtered.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text(preferences.isEnglish ? group.titleEn : group.titleZh)
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Text("\(filtered.count)")
                            .font(.system(size: 10.5).monospacedDigit())
                            .foregroundStyle(.tertiary)
                    }
                    .padding(.horizontal, 8)
                    .padding(.bottom, 3)

                    ForEach(filtered) { comp in
                        let selected = selectedTag.wrappedValue == comp.tag
                        Button {
                            selectedTag.wrappedValue = comp.tag
                        } label: {
                            HStack(spacing: 6) {
                                Text(comp.jsxName)
                                    .font(.system(size: 12.5, weight: selected ? .semibold : .medium))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                Spacer(minLength: 4)
                                Text(comp.localizedTitle(isEnglish: preferences.isEnglish))
                                    .font(.system(size: 11.5))
                                    .foregroundStyle(selected ? Color.primary.opacity(0.75) : Color.secondary)
                                    .lineLimit(1)
                            }
                            .padding(.horizontal, 9)
                            .padding(.vertical, 6)
                            .background(
                                selected
                                    ? (preferences.isDarkMode ? Color.white.opacity(0.10) : Color.black.opacity(0.07))
                                    : Color.clear,
                                in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var scenesList: some View {
        ForEach(catalog.sections) { section in
            let filtered = catalog.items(in: section.id).filter { item in
                guard !query.isEmpty else { return true }
                return item.id.lowercased().contains(query)
                    || item.titleZh.lowercased().contains(query)
                    || item.titleEn.lowercased().contains(query)
                    || item.primitives.contains { $0.lowercased().contains(query) }
            }
            if !filtered.isEmpty {
                VStack(alignment: .leading, spacing: 2) {
                    HStack {
                        Text(section.localizedTitle(isEnglish: preferences.isEnglish))
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(.secondary)
                        Spacer()
                        Text("\(filtered.count)")
                            .font(.system(size: 10.5).monospacedDigit())
                            .foregroundStyle(.tertiary)
                    }
                    .padding(.horizontal, 8)
                    .padding(.bottom, 3)

                    ForEach(filtered) { item in
                        let selected = selectedSceneId == item.id
                        Button {
                            selectedSceneId = item.id
                        } label: {
                            HStack(spacing: 6) {
                                Text(item.indexBadge)
                                    .font(.system(size: 10, weight: .semibold, design: .monospaced))
                                    .foregroundStyle(selected ? .primary : .secondary)
                                    .frame(width: 25, alignment: .leading)
                                Text(item.localizedTitle(isEnglish: preferences.isEnglish))
                                    .font(.system(size: 12.5, weight: selected ? .semibold : .regular))
                                    .foregroundStyle(.primary)
                                    .lineLimit(1)
                                Spacer(minLength: 2)
                            }
                            .padding(.horizontal, 8)
                            .padding(.vertical, 6)
                            .background(
                                selected
                                    ? (preferences.isDarkMode ? Color.white.opacity(0.10) : Color.black.opacity(0.07))
                                    : Color.clear,
                                in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                            )
                            .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private var designSpecList: some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(preferences.isEnglish ? "SYSTEM TOKENS" : "规范目录")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(.secondary)
                .padding(.horizontal, 8)
                .padding(.bottom, 3)

            ForEach(DesignSpecSection.allCases) { section in
                let selected = selectedSpecSection == section
                Button {
                    selectedSpecSection = section
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: section.iconName)
                            .font(.system(size: 12))
                            .foregroundStyle(selected ? .primary : .secondary)
                            .frame(width: 16)
                        Text(section.localizedTitle(isEnglish: preferences.isEnglish))
                            .font(.system(size: 12.5, weight: selected ? .semibold : .regular))
                            .foregroundStyle(.primary)
                        Spacer()
                    }
                    .padding(.horizontal, 9)
                    .padding(.vertical, 7)
                    .background(
                        selected
                            ? (preferences.isDarkMode ? Color.white.opacity(0.10) : Color.black.opacity(0.07))
                            : Color.clear,
                        in: RoundedRectangle(cornerRadius: 7, style: .continuous)
                    )
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
    }
}

private struct BrandEmblemView: View {
    let isDarkMode: Bool

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 6, style: .continuous)
                .fill(isDarkMode ? Color(red: 0.957, green: 0.957, blue: 0.961) : Color(red: 0.094, green: 0.094, blue: 0.106))
                .frame(width: 22, height: 22)
            Image(systemName: "square.3.layers.3d.top.filled")
                .font(.system(size: 11.5, weight: .semibold))
                .foregroundStyle(isDarkMode ? Color(red: 0.051, green: 0.051, blue: 0.051) : Color.white)
        }
    }
}
#endif
