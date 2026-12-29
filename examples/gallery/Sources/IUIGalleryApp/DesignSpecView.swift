#if os(macOS)
#if canImport(GalleryShared)
import GalleryShared
#endif
import IntelligentUICore
import SwiftUI

public struct DesignSpecView: View {
    @Bindable public var preferences: GalleryPreferences
    @Binding public var selectedSection: DesignSpecSection

    private var backdrop: Color {
        preferences.isDarkMode
            ? Color(red: 0.0784, green: 0.0902, blue: 0.1255)
            : Color(red: 0.9608, green: 0.9608, blue: 0.9529)
    }

    private var cardBg: Color {
        preferences.isDarkMode
            ? Color(red: 0.1412, green: 0.1569, blue: 0.2039)
            : Color.white
    }

    public var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(selectedSection.localizedTitle(isEnglish: preferences.isEnglish))
                    .font(.system(size: 14, weight: .semibold))
                Spacer()
                Button {
                    preferences.isDarkMode.toggle()
                } label: {
                    Image(systemName: preferences.isDarkMode ? "sun.max.fill" : "moon.fill")
                        .font(.system(size: 12.5))
                        .frame(width: 28, height: 26)
                        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                }
                .buttonStyle(.plain)

                Button {
                    preferences.isEnglish.toggle()
                } label: {
                    Text(preferences.isEnglish ? "EN" : "中")
                        .font(.system(size: 11.5, weight: .semibold))
                        .frame(width: 28, height: 26)
                        .background(Color.primary.opacity(0.06), in: RoundedRectangle(cornerRadius: 7, style: .continuous))
                }
                .buttonStyle(.plain)
            }
            .padding(.horizontal, 18)
            .frame(height: 46)
            .background(cardBg)

            Divider()

            ScrollView {
                VStack(alignment: .leading, spacing: 18) {
                    switch selectedSection {
                    case .colors:
                        colorsSection
                    case .typography:
                        typographySection
                    case .spacing:
                        spacingSection
                    case .architecture:
                        architectureSection
                    }
                }
                .padding(24)
                .frame(maxWidth: 880, alignment: .leading)
                .frame(maxWidth: .infinity)
            }
            .background(backdrop)
        }
    }

    private var colorsSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            specCard(title: preferences.isEnglish ? "Semantic Surfaces & Accents (Light vs Dark)" : "语义表面与强调色（浅色 vs 暗色）") {
                HStack(alignment: .top, spacing: 16) {
                    tokenSwatchColumn(label: "ThemeTokens.light", tokens: .light)
                    tokenSwatchColumn(label: "ThemeTokens.dark", tokens: .dark)
                }
            }

            specCard(title: preferences.isEnglish ? "Liquid Sphere Warm Gold Chart Palette" : "Liquid Sphere 暖金协调图表色板") {
                VStack(alignment: .leading, spacing: 10) {
                    paletteRow(label: "Light", colors: ThemeTokens.light.chartPalette)
                    paletteRow(label: "Dark", colors: ThemeTokens.dark.chartPalette)
                }
            }
        }
    }

    private func tokenSwatchColumn(label: String, tokens: ThemeTokens) -> some View {
        let rows: [(String, SemanticRGBA)] = [
            ("cardSurface", tokens.cardSurface),
            ("cardSoftSurface", tokens.cardSoftSurface),
            ("accentColor", tokens.accentColor),
            ("onAccentColor", tokens.onAccentColor),
            ("linkColor", tokens.linkColor ?? tokens.infoColor),
            ("infoColor", tokens.infoColor),
            ("successColor", tokens.successColor),
            ("warningColor", tokens.warningColor),
            ("dangerColor", tokens.dangerColor),
        ]
        return VStack(alignment: .leading, spacing: 7) {
            Text(label)
                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                .foregroundStyle(.secondary)
            ForEach(rows, id: \.0) { name, rgba in
                HStack(spacing: 10) {
                    RoundedRectangle(cornerRadius: 5, style: .continuous)
                        .fill(Color(red: rgba.r, green: rgba.g, blue: rgba.b, opacity: rgba.a))
                        .frame(width: 24, height: 18)
                        .overlay {
                            RoundedRectangle(cornerRadius: 5, style: .continuous)
                                .strokeBorder(Color.primary.opacity(0.14), lineWidth: 0.5)
                        }
                    Text(name)
                        .font(.system(size: 11.5, design: .monospaced))
                    Spacer()
                    Text(hexString(rgba))
                        .font(.system(size: 10.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func paletteRow(label: String, colors: [SemanticRGBA]) -> some View {
        HStack(spacing: 10) {
            Text(label)
                .font(.system(size: 11.5, weight: .semibold))
                .frame(width: 44, alignment: .leading)
                .foregroundStyle(.secondary)
            ForEach(Array(colors.enumerated()), id: \.offset) { _, rgba in
                VStack(spacing: 4) {
                    RoundedRectangle(cornerRadius: 7, style: .continuous)
                        .fill(Color(red: rgba.r, green: rgba.g, blue: rgba.b, opacity: rgba.a))
                        .frame(height: 28)
                    Text(hexString(rgba))
                        .font(.system(size: 9.5, design: .monospaced))
                        .foregroundStyle(.secondary)
                }
            }
        }
    }

    private var typographySection: some View {
        let t = ThemeTokens.default
        let rows: [(String, Double, Font.Weight, String)] = preferences.isEnglish ? [
            ("title1", t.title1Size, .semibold, "Primary Response Heading"),
            ("title2", t.title2Size, .semibold, "Section Heading"),
            ("title3", t.title3Size, .semibold, "Entity & Card Title"),
            ("body", t.bodySize, .regular, "Body copy scales cleanly with Dynamic Type and natural line rhythm."),
            ("caption", t.captionSize, .regular, "Secondary metadata, helper text, and table headers"),
            ("micro", t.microSize, .medium, "MICRO CAPTION · COMPACT LABELS & UNITS"),
            ("number-lg", t.numberLgSize, .bold, "$1,280.00"),
            ("number-md", t.numberMdSize, .bold, "98.4%"),
            ("number-sm", t.numberSmSize, .semibold, "+12.6%"),
        ] : [
            ("title1", t.title1Size, .semibold, "Intelligent UI 一级标题"),
            ("title2", t.title2Size, .semibold, "Section Heading 二级标题"),
            ("title3", t.title3Size, .semibold, "Card Title 三级标题"),
            ("body", t.bodySize, .regular, "Body copy正文排版，支持动态字体缩放与清晰行高。"),
            ("caption", t.captionSize, .regular, "Secondary metadata · 辅助说明与标签文案"),
            ("micro", t.microSize, .medium, "MICRO CAPTION · 极小角标与单位"),
            ("number-lg", t.numberLgSize, .bold, "$1,280.00"),
            ("number-md", t.numberMdSize, .bold, "98.4%"),
            ("number-sm", t.numberSmSize, .semibold, "+12.6%"),
        ]
        return specCard(title: preferences.isEnglish ? "Typography Scale (Dynamic Type Ready)" : "字体阶梯（支持系统 Dynamic Type 缩放）") {
            VStack(alignment: .leading, spacing: 12) {
                ForEach(rows, id: \.0) { name, size, weight, sample in
                    HStack(alignment: .firstTextBaseline, spacing: 14) {
                        Text(name)
                            .font(.system(size: 11.5, weight: .medium, design: .monospaced))
                            .foregroundStyle(.secondary)
                            .frame(width: 82, alignment: .leading)
                        Text(String(format: "%.1f pt", size))
                            .font(.system(size: 11, design: .monospaced))
                            .foregroundStyle(.tertiary)
                            .frame(width: 52, alignment: .trailing)
                        Text(sample)
                            .font(.system(size: CGFloat(size), weight: weight))
                            .monospacedDigit()
                        Spacer()
                    }
                    if name != rows.last?.0 {
                        Divider()
                    }
                }
            }
        }
    }

    private var spacingSection: some View {
        let t = ThemeTokens.default
        let s = t.spacing
        let radii: [(String, Double, String)] = [
            ("sm", t.radiusSmall, preferences.isEnglish ? "Tags" : "小标签"),
            ("md", t.radiusMedium, preferences.isEnglish ? "Controls" : "控件"),
            ("lg", t.radiusLarge, preferences.isEnglish ? "Inputs" : "输入框"),
            ("xl / media", t.radiusMedia, preferences.isEnglish ? "Artwork" : "图片/浮层"),
            ("card / table", t.radiusCard, preferences.isEnglish ? "Cards & Tables" : "卡片与表格"),
        ]
        let scaleRows: [(String, Double, String)] = [
            ("xs", s.xs, preferences.isEnglish ? "Tight intra-group (metadata, icon tracks)" : "组内紧贴（时间/日期、价格明细、虚线轨）"),
            ("sm", s.sm, preferences.isEnglish ? "Compact inline & 8pt card media inset" : "紧凑行内间距、标题到正文、卡片封面 8pt 边距"),
            ("md", s.md, preferences.isEnglish ? "Default stack rhythm, list items & soft cards" : "默认块内间距、列表项、软底卡片内边距"),
            ("lg", s.lg, preferences.isEnglish ? "Paragraphs, dividers & default card padding" : "段落呼吸、分割线留白、默认卡片内边距"),
            ("xl", s.xl, preferences.isEnglish ? "Section breaks & major visual blocks" : "区块分隔、独立卡片/图表/地图上下留白"),
        ]
        return VStack(alignment: .leading, spacing: 16) {
            specCard(title: preferences.isEnglish ? "Liquid Sphere Continuous Corner Radii" : "Liquid Sphere 连续圆角规范") {
                HStack(spacing: 12) {
                    ForEach(radii, id: \.0) { name, r, usage in
                        VStack(spacing: 5) {
                            RoundedRectangle(cornerRadius: CGFloat(r), style: .continuous)
                                .fill(Color.primary.opacity(0.05))
                                .overlay {
                                    RoundedRectangle(cornerRadius: CGFloat(r), style: .continuous)
                                        .strokeBorder(Color.primary.opacity(0.22), lineWidth: 1)
                                }
                                .frame(height: 44)
                            Text("\(name) · \(Int(r))pt")
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundStyle(.primary)
                            Text(usage)
                                .font(.system(size: 10))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }

            specCard(title: preferences.isEnglish ? "5-Step Linear Spacing Scale" : "5 档线性间距标尺（单一真源）") {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(scaleRows, id: \.0) { name, pts, usage in
                        HStack(spacing: 12) {
                            Text(name)
                                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                .frame(width: 34, alignment: .leading)
                            Text("\(Int(pts)) pt")
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .frame(width: 44, alignment: .trailing)
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(Color.primary.opacity(0.75))
                                .frame(width: max(8, CGFloat(pts) * 5), height: 8)
                            Text(usage)
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                            Spacer()
                        }
                    }

                    Divider()
                        .padding(.vertical, 4)

                    Text(
                        preferences.isEnglish
                            ? "Reading Line Spacing: body \(Int(s.bodyLineSpacing))pt · caption \(Int(s.captionLineSpacing))pt  |  Density Presets: .compact (4/6/8/12/18) · .standard (4/8/12/16/24) · .relaxed (6/10/16/20/28)"
                            : "统一行距：正文 \(Int(s.bodyLineSpacing))pt · 说明 \(Int(s.captionLineSpacing))pt  |  密度预设：.compact (4/6/8/12/18) · .standard (4/8/12/16/24) · .relaxed (6/10/16/20/28)"
                    )
                    .font(.system(size: 11.5, design: .monospaced))
                    .foregroundStyle(.secondary)
                }
            }
        }
    }

    private var architectureSection: some View {
        VStack(alignment: .leading, spacing: 16) {
            specCard(title: preferences.isEnglish ? "Card Usage Guidelines (Flat-First Response Canvas)" : "Card 使用原则（默认扁平画布）") {
                let rules: [(String, String)] = [
                    (
                        preferences.isEnglish ? "Flat by default" : "默认扁平渲染",
                        preferences.isEnglish
                            ? "Keep conversational prose, headings, lists, Markdown, tables, charts, maps, SVG, math, and standalone controls directly in <Col>/<Row> with no outer <Card>."
                            : "正文、标题、列表、Markdown、表格、图表、地图、SVG、公式与独立表单控件直接置于 <Col>/<Row>，不套外层 <Card>。"
                    ),
                    (
                        preferences.isEnglish ? "Discrete entity objects" : "独立实体对象",
                        preferences.isEnglish
                            ? "Use <Card> for scannable domain entities (products, tickets, weather widgets) and peer items inside <Carousel> or <Grid>."
                            : "仅对可独立扫描的实体对象（商品卡、行程票、天气单元）以及 <Carousel>/<Grid> 中的并列卡片使用 <Card>。"
                    ),
                    (
                        preferences.isEnglish ? "Bounded interactive mini-apps" : "有界交互微应用",
                        preferences.isEnglish
                            ? "Group a self-contained multi-control calculator inside a single <Card> boundary—never double-box cards inside another card."
                            : "将多控件联动的自包含估算器收纳于单一 <Card> 边界内，绝不出现双层套卡。"
                    ),
                    (
                        preferences.isEnglish ? "Recessed soft panels" : "轻度内凹分组",
                        preferences.isEnglish
                            ? "Use <Card variant=\"soft\"> for quiet secondary grouping such as metric tiles or tab panel content."
                            : "使用 <Card variant=\"soft\"> 承接指标小卡或标签页内容面板等安静的次级分组。"
                    ),
                ]
                VStack(alignment: .leading, spacing: 9) {
                    ForEach(rules, id: \.0) { heading, desc in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(heading)
                                .font(.system(size: 12.5, weight: .semibold))
                            Text(desc)
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }

            specCard(title: preferences.isEnglish ? "Two-Level Compiler Visibility (LLM-Strict, Host-Component Open)" : "两层编译器可见性（对 LLM 严控，对宿主组件开放）") {
                VStack(alignment: .leading, spacing: 10) {
                    Text(
                        preferences.isEnglish
                            ? "28 Core + 5 Extended = 33 zero-redundancy pure native primitives. Internal layout props are hidden from LLM prompts and rejected unless compiled inside host-registered Tier-2 components."
                            : "28 个核心原语 + 5 个扩展原语 = 33 个零冗余纯原生原语。内部布局属性对 LLM 隐藏拦截，仅对宿主审计注册的 Tier-2 组件开放。"
                    )
                    .font(.system(size: 12.5))
                    .foregroundStyle(.secondary)

                    ForEach(PrimitiveRegistry.internalPropsByTag.keys.sorted(), id: \.self) { tag in
                        let props = (PrimitiveRegistry.internalPropsByTag[tag] ?? []).sorted().joined(separator: ", ")
                        HStack {
                            Text("<\(tag)>")
                                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                .frame(width: 96, alignment: .leading)
                            Text("internalProps: [\(props)]")
                                .font(.system(size: 11.5, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                            Spacer()
                        }
                    }
                    ForEach(PrimitiveRegistry.internalEnumValuesByProp.keys.sorted(), id: \.self) { key in
                        let vals = (PrimitiveRegistry.internalEnumValuesByProp[key] ?? []).joined(separator: ", ")
                        HStack {
                            Text(key)
                                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                .frame(width: 132, alignment: .leading)
                            Text("internalEnumValues: [\(vals)]")
                                .font(.system(size: 11.5, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                            Spacer()
                        }
                    }
                }
            }

            specCard(title: preferences.isEnglish ? "Unified Single-Path Compilation Pipeline" : "统一单链路服务端编译管道") {
                let tiers: [(String, String)] = [
                    ("1. Server Component Definitions (Zero App Releases)", preferences.isEnglish ? "Every Tier-2 host component lives on the server as a real .jsx module and ships as deduplicated UIProgramPayload.definitions over the 33 pure native primitives — visual updates take effect immediately with zero client release." : "所有 Tier-2 宿主组件以真实 .jsx 文件留在服务端，通过去重 UIProgramPayload.definitions 基于 33 个纯原生原语下发，服务端改版即刻全端生效、零发版。"),
                    ("2. Singleton Sandbox & Incremental Tree Diff", preferences.isEnglish ? "Every streaming frame runs in the pre-warmed singleton JSC sandbox (~1 ms) and emits minimal 6-op PatchOp[] diffs against the live virtual tree — zero flicker and preserved local signals." : "每一帧流式输出都在预热单例 JSC 沙箱中执行（约 1 ms），对当前虚拟树计算最小 6-op PatchOp[] 增量补丁，零闪屏且保留本地状态。"),
                ]
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(tiers, id: \.0) { heading, desc in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(heading)
                                .font(.system(size: 12.5, weight: .semibold))
                            Text(desc)
                                .font(.system(size: 12))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }
        }
    }

    private func specCard<Content: View>(title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(title)
                .font(.system(size: 13.5, weight: .semibold))
            content()
        }
        .padding(18)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(cardBg, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .overlay {
            RoundedRectangle(cornerRadius: 14, style: .continuous)
                .strokeBorder(Color.primary.opacity(0.07), lineWidth: 0.75)
        }
    }

    private func hexString(_ c: SemanticRGBA) -> String {
        let r = Int(round(max(0, min(1, c.r)) * 255))
        let g = Int(round(max(0, min(1, c.g)) * 255))
        let b = Int(round(max(0, min(1, c.b)) * 255))
        return String(format: "#%02X%02X%02X", r, g, b)
    }
}
#endif
