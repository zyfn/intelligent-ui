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
            ? Color(red: 0.071, green: 0.071, blue: 0.078)
            : Color(red: 0.953, green: 0.953, blue: 0.961)
    }

    private var cardBg: Color {
        preferences.isDarkMode
            ? Color(red: 0.110, green: 0.110, blue: 0.118)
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

            specCard(title: preferences.isEnglish ? "6-Color High-Contrast Chart Palettes" : "6 色高对比图表色板") {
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
            ("infoColor", tokens.infoColor),
            ("successColor", tokens.successColor),
            ("warningColor", tokens.warningColor),
            ("dangerColor", tokens.dangerColor),
            ("discoveryColor", tokens.discoveryColor),
            ("highlightColor", tokens.highlightColor),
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
        let radii: [(String, Double)] = [
            ("sm", t.radiusSmall),
            ("md", t.radiusMedium),
            ("lg", t.radiusLarge),
            ("xl", t.radiusXL),
            ("card", t.radiusCard),
            ("media", t.radiusMedia),
            ("table", t.radiusTable),
        ]
        let matrix: [(String, Double)] = [
            ("card → card (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "card", nextType: "card")),
            ("title → card (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "card")),
            ("title → text (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "title", nextType: "text")),
            ("text → button (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "button")),
            ("button → button (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "button", nextType: "button")),
            ("image → text (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "image", nextType: "text")),
            ("text → divider (vertical)", AutoSpacingResolver.verticalSpacing(previousType: "text", nextType: "divider")),
            ("badge → badge (horizontal)", AutoSpacingResolver.horizontalSpacing(previousType: "badge", nextType: "badge")),
            ("button → button (horizontal)", AutoSpacingResolver.horizontalSpacing(previousType: "button", nextType: "button")),
            ("icon → icon (horizontal)", AutoSpacingResolver.horizontalSpacing(previousType: "icon", nextType: "icon")),
        ]
        return VStack(alignment: .leading, spacing: 16) {
            specCard(title: preferences.isEnglish ? "Continuous Corner Radii" : "连续圆角规范") {
                HStack(spacing: 12) {
                    ForEach(radii, id: \.0) { name, r in
                        VStack(spacing: 6) {
                            RoundedRectangle(cornerRadius: CGFloat(r), style: .continuous)
                                .fill(Color.primary.opacity(0.05))
                                .overlay {
                                    RoundedRectangle(cornerRadius: CGFloat(r), style: .continuous)
                                        .strokeBorder(Color.primary.opacity(0.22), lineWidth: 1)
                                }
                                .frame(height: 44)
                            Text("\(name) · \(Int(r))pt")
                                .font(.system(size: 10.5, design: .monospaced))
                                .foregroundStyle(.secondary)
                        }
                    }
                }
            }

            specCard(title: preferences.isEnglish ? "Contextual Auto-Spacing Matrix (Zero Margin Props)" : "上下文自动间距矩阵（零 margin/padding 样式属性）") {
                VStack(alignment: .leading, spacing: 8) {
                    Text(
                        preferences.isEnglish
                            ? "Card Padding: default \(Int(s.cardDefaultPadding))pt · soft \(Int(s.cardSoftPadding))pt · clear \(Int(s.cardClearPadding))pt"
                            : "卡片内边距：default \(Int(s.cardDefaultPadding))pt · soft \(Int(s.cardSoftPadding))pt · clear \(Int(s.cardClearPadding))pt"
                    )
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(.secondary)
                    .padding(.bottom, 4)

                    ForEach(matrix, id: \.0) { pair, pts in
                        HStack(spacing: 12) {
                            Text(pair)
                                .font(.system(size: 11.5, design: .monospaced))
                                .frame(width: 220, alignment: .leading)
                            RoundedRectangle(cornerRadius: 3, style: .continuous)
                                .fill(Color.primary.opacity(0.72))
                                .frame(width: max(4, CGFloat(pts) * 8), height: 10)
                            Text("\(Int(pts)) pt")
                                .font(.system(size: 11, design: .monospaced))
                                .foregroundStyle(.secondary)
                            Spacer()
                        }
                    }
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
                            ? "Use <Card> for scannable domain entities (products, tickets, weather/progress widgets) and peer items inside <Carousel> or <Grid>."
                            : "仅对可独立扫描的实体对象（商品卡、行程票、天气/进度单元）以及 <Carousel>/<Grid> 中的并列卡片使用 <Card>。"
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

            specCard(title: preferences.isEnglish ? "Two-Level Compiler Visibility (LLM-Strict, Macro-Open)" : "两层编译器可见性（对 LLM 严控，对宿主宏开放）") {
                VStack(alignment: .leading, spacing: 10) {
                    Text(
                        preferences.isEnglish
                            ? "30 Core + 5 Extended = 35 zero-redundancy primitives. Micro-layout tuning props are hidden from LLM prompts and rejected with MACRO_ONLY_PROP unless compiled inside host-audited Tier-2 macros."
                            : "30 个核心原语 + 5 个扩展原语 = 35 个零冗余原语。底层布局微调属性对 LLM 隐藏并以 MACRO_ONLY_PROP 拦截，仅对宿主审计注册的 Tier-2 动态业务宏开放。"
                    )
                    .font(.system(size: 12.5))
                    .foregroundStyle(.secondary)

                    ForEach(PrimitiveRegistry.macroOnlyPropsByTag.keys.sorted(), id: \.self) { tag in
                        let props = (PrimitiveRegistry.macroOnlyPropsByTag[tag] ?? []).sorted().joined(separator: ", ")
                        HStack {
                            Text("<\(tag)>")
                                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                .frame(width: 96, alignment: .leading)
                            Text("macroOnlyProps: [\(props)]")
                                .font(.system(size: 11.5, design: .monospaced))
                                .foregroundStyle(.secondary)
                                .padding(.horizontal, 7)
                                .padding(.vertical, 2)
                                .background(Color.primary.opacity(0.05), in: RoundedRectangle(cornerRadius: 5, style: .continuous))
                            Spacer()
                        }
                    }
                    ForEach(PrimitiveRegistry.macroOnlyEnumValuesByProp.keys.sorted(), id: \.self) { key in
                        let vals = (PrimitiveRegistry.macroOnlyEnumValuesByProp[key] ?? []).joined(separator: ", ")
                        HStack {
                            Text(key)
                                .font(.system(size: 12, weight: .semibold, design: .monospaced))
                                .frame(width: 132, alignment: .leading)
                            Text("macroOnlyEnumValues: [\(vals)]")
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

            specCard(title: preferences.isEnglish ? "Hybrid Macro Distribution Negotiation" : "混合宏分发协商机制") {
                let tiers: [(String, String)] = [
                    ("1. Default Static Fold / Inline", preferences.isEnglish ? "Zero client setup — stateless macros fold to mode: static ops; interactive macros inline cleanly." : "零客户端配置 — 无状态宏静态折叠为 static ops，交互宏自动内联，永不破坏老版本。"),
                    ("2. Prebundled (client-latest)", preferences.isEnglish ? "Zero macro bandwidth — historical messages evolve automatically when client binary updates." : "零宏传输带宽 — 客户端升级预置宏后，历史消息自动以新版本渲染（见场景 #18）。"),
                    ("3. SHA-256 Hash Cache", preferences.isEnglish ? "Exact-hash zero-network hit backed by ClientMacroStore memory + atomic disk cache." : "基于 ClientMacroStore 内存与磁盘缓存的精确哈希零网络命中，读取时二次校验 SHA-256。"),
                    ("4. Remote CDN Ref + Fallback", preferences.isEnglish ? "Verified via CryptoKit SHA-256; tampered or unresolved refs fail closed to fallbackMarkdown." : "远程拉取经 CryptoKit SHA-256 验签，篡改或缺失时 fail-closed 优雅降级为 Markdown。"),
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
