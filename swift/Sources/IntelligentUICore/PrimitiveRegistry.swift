import Foundation

/// Exact 32 Core + 6 Extended = 38 pure native primitives aligned with `spec/schema/primitives.schema.json`.
public enum PrimitiveTag: String, CaseIterable, Sendable, Hashable, Codable {
    // Core: Layout (11)
    case row = "row"
    case col = "col"
    case stack = "stack"
    case stackItem = "stack-item"
    case spacer = "spacer"
    case card = "card"
    case grid = "grid"
    case carousel = "carousel"
    case table = "table"
    case divider = "divider"
    case messageBreak = "message-break"

    // Core: Typography (4)
    case title = "title"
    case text = "text"
    case badge = "badge"
    case markdown = "markdown"

    // Core: Interactive (11)
    case button = "button"
    case pressable = "pressable"
    case input = "input"
    case textarea = "textarea"
    case checkbox = "checkbox"
    case radioGroup = "radio-group"
    case tabs = "tabs"
    case select = "select"
    case slider = "slider"
    case datePicker = "date-picker"
    case collapsible = "collapsible"

    // Core: Media & Overlay (6)
    case image = "image"
    case icon = "icon"
    case loading = "loading"
    case popover = "popover"
    case popoverTrigger = "popover-trigger"
    case popoverContent = "popover-content"

    // Extended (6)
    case chart = "chart"
    case map = "map"
    case svg = "svg"
    case math = "math"
    case progress = "progress"
    case timeline = "timeline"
}

public enum PrimitiveTier: String, Sendable, Equatable {
    case core
    case extended
}

public enum CopySemantics: String, Sendable, Equatable {
    case inlineJoin = "inline_join"
    case blockJoin = "block_join"
    case transparent = "transparent"
    case omit = "omit"
    case markdownTable = "markdown_table"
    case heading = "heading"
    case text = "text"
    case badge = "badge"
    case markdownRaw = "markdown_raw"
    case labelOmitDecorative = "label_omit_decorative"
    case inputValue = "input_value"
    case checkboxTask = "checkbox_task"
    case selectedOption = "selected_option"
    case sliderValue = "slider_value"
    case imageAlt = "image_alt"
    case chartSummary = "chart_summary"
    case mapMarkers = "map_markers"
    case mathRaw = "math_raw"
    case progressSummary = "progress_summary"
    case timelineList = "timeline_list"
    case collapsible = "collapsible"
}

public struct PrimitiveDescriptor: Sendable, Equatable {
    public let tag: PrimitiveTag
    public let tier: PrimitiveTier
    public let copySemantics: CopySemantics
    public let defaultEnabled: Bool

    public init(
        tag: PrimitiveTag,
        tier: PrimitiveTier,
        copySemantics: CopySemantics,
        defaultEnabled: Bool = true
    ) {
        self.tag = tag
        self.tier = tier
        self.copySemantics = copySemantics
        self.defaultEnabled = defaultEnabled
    }
}

public enum PrimitiveRegistry {
    public static let descriptors: [PrimitiveTag: PrimitiveDescriptor] = {
        let list: [PrimitiveDescriptor] = [
            // Core: Layout (11)
            .init(tag: .row, tier: .core, copySemantics: .inlineJoin),
            .init(tag: .col, tier: .core, copySemantics: .blockJoin),
            .init(tag: .stack, tier: .core, copySemantics: .blockJoin),
            .init(tag: .stackItem, tier: .core, copySemantics: .transparent),
            .init(tag: .spacer, tier: .core, copySemantics: .omit),
            .init(tag: .card, tier: .core, copySemantics: .blockJoin),
            .init(tag: .grid, tier: .core, copySemantics: .blockJoin),
            .init(tag: .carousel, tier: .core, copySemantics: .blockJoin),
            .init(tag: .table, tier: .core, copySemantics: .markdownTable),
            .init(tag: .divider, tier: .core, copySemantics: .omit),
            .init(tag: .messageBreak, tier: .core, copySemantics: .omit),

            // Core: Typography (4)
            .init(tag: .title, tier: .core, copySemantics: .heading),
            .init(tag: .text, tier: .core, copySemantics: .text),
            .init(tag: .badge, tier: .core, copySemantics: .badge),
            .init(tag: .markdown, tier: .core, copySemantics: .markdownRaw),

            // Core: Interactive (11)
            .init(tag: .button, tier: .core, copySemantics: .labelOmitDecorative),
            .init(tag: .pressable, tier: .core, copySemantics: .transparent),
            .init(tag: .input, tier: .core, copySemantics: .inputValue),
            .init(tag: .textarea, tier: .core, copySemantics: .inputValue),
            .init(tag: .checkbox, tier: .core, copySemantics: .checkboxTask),
            .init(tag: .radioGroup, tier: .core, copySemantics: .selectedOption),
            .init(tag: .tabs, tier: .core, copySemantics: .selectedOption),
            .init(tag: .select, tier: .core, copySemantics: .selectedOption),
            .init(tag: .slider, tier: .core, copySemantics: .sliderValue),
            .init(tag: .datePicker, tier: .core, copySemantics: .inputValue),
            .init(tag: .collapsible, tier: .core, copySemantics: .collapsible),

            // Core: Media & Overlay (6)
            .init(tag: .image, tier: .core, copySemantics: .imageAlt),
            .init(tag: .icon, tier: .core, copySemantics: .omit),
            .init(tag: .loading, tier: .core, copySemantics: .omit),
            .init(tag: .popover, tier: .core, copySemantics: .transparent),
            .init(tag: .popoverTrigger, tier: .core, copySemantics: .transparent),
            .init(tag: .popoverContent, tier: .core, copySemantics: .blockJoin),

            // Extended (6)
            .init(tag: .chart, tier: .extended, copySemantics: .chartSummary),
            .init(tag: .map, tier: .extended, copySemantics: .mapMarkers),
            .init(tag: .svg, tier: .extended, copySemantics: .imageAlt),
            .init(tag: .math, tier: .extended, copySemantics: .mathRaw),
            .init(tag: .progress, tier: .extended, copySemantics: .progressSummary),
            .init(tag: .timeline, tier: .extended, copySemantics: .timelineList),
        ]
        return Dictionary(uniqueKeysWithValues: list.map { ($0.tag, $0) })
    }()

    /// Machine-checked allowed prop names synced 1:1 with `spec/schema/primitives.schema.json`.
    public static let allowedPropsByTag: [String: Set<String>] = [
        "row": ["align", "justify", "wrap", "grow", "gap", "padding", "border", "surface", "radius", "clip", "scrollable"],
        "col": ["align", "justify", "grow", "gap", "padding", "border", "surface", "radius", "clip"],
        "stack": ["block"],
        "stack-item": ["placement", "decorative"],
        "spacer": [],
        "card": ["variant"],
        "grid": ["columns"],
        "carousel": ["activeIndex", "snap", "snapAlign", "onChange"],
        "table": ["columns", "rows", "dividers", "stickyHeader", "emptyLabel"],
        "divider": ["orientation", "variant"],
        "message-break": [],
        "title": ["level", "maxLines", "truncate", "tabularNums", "textAlign"],
        "text": ["variant", "color", "weight", "strong", "italic", "strikethrough", "maxLines", "minLines", "truncate", "textAlign", "tabularNums"],
        "badge": ["color", "variant", "pill"],
        "markdown": ["children"],
        "button": ["variant", "color", "pill", "block", "label", "iconStart", "iconEnd", "disabled", "loading", "action", "onClick"],
        "pressable": ["action", "onClick", "disabled", "ariaLabel"],
        "input": ["value", "defaultValue", "placeholder", "inputType", "invalid", "disabled", "onChange"],
        "textarea": ["value", "defaultValue", "placeholder", "rows", "maxRows", "autoResize", "invalid", "disabled", "onChange"],
        "checkbox": ["checked", "defaultChecked", "label", "lineThrough", "disabled", "onChange"],
        "radio-group": ["options", "direction", "value", "defaultValue", "disabled", "onChange"],
        "tabs": ["options", "value", "defaultValue", "block", "disabled", "onChange"],
        "select": ["options", "value", "defaultValue", "placeholder", "clearable", "searchable", "disabled", "onChange"],
        "slider": ["min", "max", "step", "marks", "value", "defaultValue", "disabled", "onChange"],
        "date-picker": ["value", "defaultValue", "min", "max", "placeholder", "clearable", "disabled", "onChange"],
        "collapsible": ["title", "subtitle", "open", "defaultOpen", "onOpenChange"],
        "image": ["src", "alt", "aspectRatio", "fit", "size", "radius", "fallback", "hideOnFailure"],
        "icon": ["name", "color", "size"],
        "loading": ["variant", "label"],
        "popover": ["open", "onOpenChange"],
        "popover-trigger": ["ariaLabel"],
        "popover-content": ["side"],
        "chart": ["data", "xAxis", "series", "showValues", "valuePrefix", "valueSuffix", "orientation", "stacked"],
        "map": ["markers", "routes", "center", "zoom", "crs", "onMarkerClick"],
        "svg": ["viewBox", "alt", "elements"],
        "math": ["value", "block"],
        "progress": ["value", "max", "label", "subtext"],
        "timeline": ["title", "subtitle", "items"],
    ]

    /// Machine-checked enum values synced 1:1 with `spec/schema/primitives.schema.json`.
    public static let enumValuesByProp: [String: [String]] = [
        "row.align": ["start", "center", "end", "stretch", "baseline"],
        "row.justify": ["start", "center", "end", "between", "around", "evenly"],
        "row.wrap": ["nowrap", "wrap"],
        "row.gap": ["none", "xs", "sm", "md", "lg", "xl"],
        "row.padding": ["none", "xs", "sm", "md", "lg"],
        "row.border": ["none", "subtle"],
        "row.surface": ["clear", "subtle", "elevated"],
        "row.radius": ["none", "sm", "md", "lg", "xl", "full"],
        "col.align": ["start", "center", "end", "stretch"],
        "col.justify": ["start", "center", "end", "between", "around", "evenly"],
        "col.gap": ["none", "xs", "sm", "md", "lg", "xl"],
        "col.padding": ["none", "xs", "sm", "md", "lg"],
        "col.border": ["none", "subtle"],
        "col.surface": ["clear", "subtle", "elevated"],
        "col.radius": ["none", "sm", "md", "lg", "xl", "full"],
        "stack-item.placement": [
            "top-start", "top-center", "top-end",
            "center-start", "center-center", "center-end",
            "bottom-start", "bottom-center", "bottom-end",
        ],
        "card.variant": ["default", "soft", "clear"],
        "grid.columns": ["sm", "md", "lg"],
        "carousel.snap": ["proximity", "mandatory"],
        "carousel.snapAlign": ["start", "center", "end"],
        "divider.orientation": ["horizontal", "vertical"],
        "divider.variant": ["solid", "dashed"],
        "title.level": ["1", "2", "3"],
        "title.textAlign": ["start", "center", "end"],
        "text.variant": ["body", "caption", "micro", "number-sm", "number-md", "number-lg"],
        "text.color": ["default", "secondary", "tertiary", "success", "warning", "danger", "info", "highlight"],
        "text.weight": ["normal", "medium", "semibold", "bold"],
        "text.textAlign": ["start", "center", "end"],
        "badge.color": ["secondary", "success", "danger", "warning", "info", "discovery"],
        "badge.variant": ["soft", "solid"],
        "button.variant": ["solid", "soft", "outline", "ghost"],
        "button.color": ["primary", "secondary", "danger"],
        "input.inputType": ["text", "number", "email"],
        "radio-group.direction": ["row", "col"],
        "image.fit": ["cover", "contain"],
        "image.size": ["thumb", "sm", "md", "lg", "full"],
        "image.radius": ["none", "sm", "md", "lg", "xl", "full"],
        "icon.color": ["default", "secondary", "tertiary", "success", "warning", "danger", "info"],
        "icon.size": ["xs", "sm", "md", "lg"],
        "loading.variant": ["skeleton", "spinner"],
        "popover-content.side": ["top", "right", "bottom", "left"],
        "chart.orientation": ["vertical", "horizontal"],
        "map.crs": ["gcj02", "wgs84"],
    ]

    /// Layout micro-tuning props open to host-audited macros but hidden from LLM output.
    /// Machine-checked 1:1 with `spec/schema/primitives.schema.json`.
    public static let macroOnlyPropsByTag: [String: Set<String>] = [
        "row": ["grow", "scrollable", "gap", "padding", "border"],
        "col": ["grow", "gap", "padding", "border"],
        "icon": ["size"],
        "image": ["size"],
        "button": ["iconEnd"],
    ]

    /// Enum values open to host-audited macros but hidden from LLM output.
    /// Machine-checked 1:1 with `spec/schema/primitives.schema.json`.
    public static let macroOnlyEnumValuesByProp: [String: [String]] = [:]

    public static let coreTags: Set<PrimitiveTag> = Set(
        descriptors.values.filter { $0.tier == .core }.map(\.tag)
    )

    public static let extendedTags: Set<PrimitiveTag> = Set(
        descriptors.values.filter { $0.tier == .extended }.map(\.tag)
    )

    public static let defaultEnabledExtendedTags: Set<PrimitiveTag> = Set(
        descriptors.values.filter { $0.tier == .extended && $0.defaultEnabled }.map(\.tag)
    )

    public static let buttonVariants: Set<String> = Set(enumValuesByProp["button.variant"] ?? [])
    public static let iconSizes: Set<String> = Set(enumValuesByProp["icon.size"] ?? [])
    public static let imageSizes: Set<String> = Set(enumValuesByProp["image.size"] ?? [])

    public static let iconAllowlist: Set<String> = [
        "arrow-right", "arrow-left", "arrow-up", "arrow-down",
        "bus", "calendar", "car", "check", "check-circle",
        "chevron-down", "chevron-left", "chevron-right", "chevron-up",
        "circle", "clock", "close", "cloud", "cloud-bolt", "cloud-rain",
        "cloud-snow", "cloud-sun", "copy", "droplets", "external-link", "filter", "flame",
        "globe", "heart", "info", "link", "list", "location", "mail",
        "map-pin", "menu", "minus", "more", "phone", "plane", "plus", "refresh",
        "search", "settings", "share", "ship", "sparkles", "star", "sun", "tag",
        "train", "trash", "trending-up", "user", "warning", "wind",
    ]

    public static let svgAllowedTags: Set<String> = [
        "path", "circle", "rect", "line", "polyline", "polygon", "g", "text",
    ]

    public static func allowedProps(for tag: PrimitiveTag) -> Set<String> {
        allowedPropsByTag[tag.rawValue] ?? []
    }

    public static func macroOnlyProps(for tag: PrimitiveTag) -> Set<String> {
        macroOnlyPropsByTag[tag.rawValue] ?? []
    }

    public static func llmVisibleProps(for tag: PrimitiveTag) -> Set<String> {
        allowedProps(for: tag).subtracting(macroOnlyProps(for: tag))
    }

    public static func copySemantics(for tagName: String) -> CopySemantics {
        guard let tag = PrimitiveTag(rawValue: tagName), let desc = descriptors[tag] else {
            return .blockJoin
        }
        return desc.copySemantics
    }

    public static func missingCapabilities(
        requiredPrimitives: [String]?,
        enabledExtended: Set<PrimitiveTag> = defaultEnabledExtendedTags
    ) -> [String] {
        guard let requiredPrimitives, !requiredPrimitives.isEmpty else { return [] }
        let supported = Set(coreTags.map(\.rawValue)).union(enabledExtended.map(\.rawValue))
        return requiredPrimitives.filter { !supported.contains($0) }
    }
}
