export type PrimitiveTier = "core" | "extended";

export type PrimitiveCategory =
  | "layout"
  | "typography"
  | "interactive"
  | "media_overlay"
  | "extended";

export type CopySemantics =
  | "inline_join"
  | "block_join"
  | "transparent"
  | "omit"
  | "markdown_table"
  | "heading"
  | "text"
  | "badge"
  | "markdown_raw"
  | "label_omit_decorative"
  | "input_value"
  | "checkbox_task"
  | "selected_option"
  | "slider_value"
  | "image_alt"
  | "chart_summary"
  | "map_markers"
  | "math_raw"
  | "progress_summary"
  | "timeline_list"
  | "collapsible";

export interface PrimitiveSpec {
  readonly tag: string;
  readonly jsxName: string;
  readonly aliases?: readonly string[];
  readonly tier: PrimitiveTier;
  readonly category: PrimitiveCategory;
  readonly copySemantics: CopySemantics;
  readonly allowedProps: readonly string[];
  readonly enumProps?: Readonly<Record<string, readonly (string | number)[]>>;
  readonly macroOnlyProps?: readonly string[];
  readonly macroOnlyEnumValues?: Readonly<Record<string, readonly (string | number)[]>>;
  readonly defaultEnabled?: boolean;
}

export const FORBIDDEN_PROPS: ReadonlySet<string> = new Set([
  "gap",
  "padding",
  "paddingTop",
  "paddingBottom",
  "paddingLeft",
  "paddingRight",
  "margin",
  "density",
  "fontSize",
  "lineHeight",
  "width",
  "height",
  "size",
  "style",
  "className",
]);

export const SVG_ALLOWED_TAGS: ReadonlySet<string> = new Set([
  "path",
  "circle",
  "rect",
  "line",
  "polyline",
  "polygon",
  "g",
  "text",
]);

export const ICON_ALLOWLIST: ReadonlySet<string> = new Set([
  "arrow-right",
  "arrow-left",
  "arrow-up",
  "arrow-down",
  "bus",
  "calendar",
  "car",
  "check",
  "check-circle",
  "chevron-down",
  "chevron-left",
  "chevron-right",
  "chevron-up",
  "circle",
  "clock",
  "close",
  "cloud",
  "cloud-bolt",
  "cloud-rain",
  "cloud-snow",
  "cloud-sun",
  "copy",
  "droplets",
  "external-link",
  "filter",
  "flame",
  "globe",
  "heart",
  "info",
  "link",
  "list",
  "location",
  "mail",
  "map-pin",
  "menu",
  "minus",
  "more",
  "phone",
  "plane",
  "plus",
  "refresh",
  "search",
  "settings",
  "share",
  "ship",
  "sparkles",
  "star",
  "sun",
  "tag",
  "train",
  "trash",
  "trending-up",
  "user",
  "warning",
  "wind",
]);

export const PRIMITIVES: readonly PrimitiveSpec[] = [
  // Core: Layout (10)
  {
    tag: "row",
    jsxName: "Row",
    tier: "core",
    category: "layout",
    copySemantics: "inline_join",
    allowedProps: ["align", "justify", "wrap", "grow", "scrollable", "gap", "padding", "border", "surface", "radius", "clip", "key"],
    macroOnlyProps: ["grow", "scrollable", "gap", "padding", "border"],
    enumProps: {
      align: ["start", "center", "end", "stretch", "baseline"],
      justify: ["start", "center", "end", "between", "around", "evenly"],
      wrap: ["nowrap", "wrap"],
      gap: ["none", "xs", "sm", "md", "lg", "xl"],
      padding: ["none", "xs", "sm", "md", "lg"],
      border: ["none", "subtle"],
      surface: ["clear", "subtle", "elevated"],
      radius: ["none", "sm", "md", "lg", "xl", "full"],
    },
  },
  {
    tag: "col",
    jsxName: "Col",
    tier: "core",
    category: "layout",
    copySemantics: "block_join",
    allowedProps: ["align", "justify", "grow", "gap", "padding", "border", "surface", "radius", "clip", "key"],
    macroOnlyProps: ["grow", "gap", "padding", "border"],
    enumProps: {
      align: ["start", "center", "end", "stretch"],
      justify: ["start", "center", "end", "between", "around", "evenly"],
      gap: ["none", "xs", "sm", "md", "lg", "xl"],
      padding: ["none", "xs", "sm", "md", "lg"],
      border: ["none", "subtle"],
      surface: ["clear", "subtle", "elevated"],
      radius: ["none", "sm", "md", "lg", "xl", "full"],
    },
  },
  {
    tag: "stack",
    jsxName: "Stack",
    tier: "core",
    category: "layout",
    copySemantics: "block_join",
    allowedProps: ["block", "key"],
  },
  {
    tag: "stack-item",
    jsxName: "StackItem",
    tier: "core",
    category: "layout",
    copySemantics: "transparent",
    allowedProps: ["placement", "decorative", "key"],
    enumProps: {
      placement: [
        "top-start", "top-center", "top-end",
        "center-start", "center-center", "center-end",
        "bottom-start", "bottom-center", "bottom-end",
      ],
    },
  },
  {
    tag: "spacer",
    jsxName: "Spacer",
    tier: "core",
    category: "layout",
    copySemantics: "omit",
    allowedProps: ["key"],
  },
  {
    tag: "card",
    jsxName: "Card",
    tier: "core",
    category: "layout",
    copySemantics: "block_join",
    allowedProps: ["variant", "key"],
    enumProps: {
      variant: ["default", "soft", "clear"],
    },
  },
  {
    tag: "grid",
    jsxName: "Grid",
    tier: "core",
    category: "layout",
    copySemantics: "block_join",
    allowedProps: ["columns", "key"],
    enumProps: {
      columns: ["sm", "md", "lg"],
    },
  },
  {
    tag: "carousel",
    jsxName: "Carousel",
    tier: "core",
    category: "layout",
    copySemantics: "block_join",
    allowedProps: ["activeIndex", "snap", "snapAlign", "onChange", "key"],
    enumProps: {
      snap: ["proximity", "mandatory"],
      snapAlign: ["start", "center", "end"],
    },
  },
  {
    tag: "table",
    jsxName: "Table",
    tier: "core",
    category: "layout",
    copySemantics: "markdown_table",
    allowedProps: ["columns", "rows", "dividers", "stickyHeader", "emptyLabel", "key"],
  },
  {
    tag: "divider",
    jsxName: "Divider",
    tier: "core",
    category: "layout",
    copySemantics: "omit",
    allowedProps: ["orientation", "variant", "key"],
    enumProps: {
      orientation: ["horizontal", "vertical"],
      variant: ["solid", "dashed"],
    },
  },
  {
    tag: "message-break",
    jsxName: "MessageBreak",
    aliases: ["message_break"],
    tier: "core",
    category: "layout",
    copySemantics: "omit",
    allowedProps: ["key"],
  },

  // Core: Typography (4)
  {
    tag: "title",
    jsxName: "Title",
    tier: "core",
    category: "typography",
    copySemantics: "heading",
    allowedProps: ["level", "maxLines", "truncate", "tabularNums", "textAlign", "key"],
    enumProps: {
      level: [1, 2, 3],
      textAlign: ["start", "center", "end"],
    },
  },
  {
    tag: "text",
    jsxName: "Text",
    tier: "core",
    category: "typography",
    copySemantics: "text",
    allowedProps: [
      "variant",
      "color",
      "weight",
      "strong",
      "italic",
      "strikethrough",
      "maxLines",
      "minLines",
      "truncate",
      "textAlign",
      "tabularNums",
      "key",
    ],
    enumProps: {
      variant: ["body", "caption", "micro", "number-sm", "number-md", "number-lg"],
      color: ["default", "secondary", "tertiary", "success", "warning", "danger", "info", "highlight"],
      weight: ["normal", "medium", "semibold", "bold"],
      textAlign: ["start", "center", "end"],
    },
  },
  {
    tag: "badge",
    jsxName: "Badge",
    tier: "core",
    category: "typography",
    copySemantics: "badge",
    allowedProps: ["color", "variant", "pill", "key"],
    enumProps: {
      color: ["secondary", "success", "danger", "warning", "info", "discovery"],
      variant: ["soft", "solid"],
    },
  },
  {
    tag: "markdown",
    jsxName: "Markdown",
    tier: "core",
    category: "typography",
    copySemantics: "markdown_raw",
    allowedProps: ["children", "key"],
  },

  // Core: Interactive (11)
  {
    tag: "button",
    jsxName: "Button",
    tier: "core",
    category: "interactive",
    copySemantics: "label_omit_decorative",
    allowedProps: ["variant", "color", "pill", "block", "label", "iconStart", "iconEnd", "disabled", "loading", "action", "onClick", "key"],
    macroOnlyProps: ["iconEnd"],
    enumProps: {
      variant: ["solid", "soft", "outline", "ghost"],
      color: ["primary", "secondary", "danger"],
    },
  },
  {
    tag: "pressable",
    jsxName: "Pressable",
    tier: "core",
    category: "interactive",
    copySemantics: "transparent",
    allowedProps: ["action", "onClick", "disabled", "ariaLabel", "key"],
  },
  {
    tag: "input",
    jsxName: "Input",
    tier: "core",
    category: "interactive",
    copySemantics: "input_value",
    allowedProps: ["value", "defaultValue", "placeholder", "inputType", "invalid", "disabled", "onChange", "key"],
    enumProps: {
      inputType: ["text", "number", "email"],
    },
  },
  {
    tag: "textarea",
    jsxName: "Textarea",
    tier: "core",
    category: "interactive",
    copySemantics: "input_value",
    allowedProps: [
      "value",
      "defaultValue",
      "placeholder",
      "rows",
      "maxRows",
      "autoResize",
      "invalid",
      "disabled",
      "onChange",
      "key",
    ],
  },
  {
    tag: "checkbox",
    jsxName: "Checkbox",
    tier: "core",
    category: "interactive",
    copySemantics: "checkbox_task",
    allowedProps: ["checked", "defaultChecked", "label", "lineThrough", "disabled", "onChange", "key"],
  },
  {
    tag: "radio-group",
    jsxName: "RadioGroup",
    tier: "core",
    category: "interactive",
    copySemantics: "selected_option",
    allowedProps: ["options", "direction", "value", "defaultValue", "disabled", "onChange", "key"],
    enumProps: {
      direction: ["row", "col"],
    },
  },
  {
    tag: "tabs",
    jsxName: "Tabs",
    tier: "core",
    category: "interactive",
    copySemantics: "selected_option",
    allowedProps: ["options", "value", "defaultValue", "block", "disabled", "onChange", "key"],
  },
  {
    tag: "select",
    jsxName: "Select",
    tier: "core",
    category: "interactive",
    copySemantics: "selected_option",
    allowedProps: [
      "options",
      "value",
      "defaultValue",
      "placeholder",
      "clearable",
      "searchable",
      "disabled",
      "onChange",
      "key",
    ],
  },
  {
    tag: "slider",
    jsxName: "Slider",
    tier: "core",
    category: "interactive",
    copySemantics: "slider_value",
    allowedProps: ["min", "max", "step", "marks", "value", "defaultValue", "disabled", "onChange", "key"],
  },
  {
    tag: "date-picker",
    jsxName: "DatePicker",
    tier: "core",
    category: "interactive",
    copySemantics: "input_value",
    allowedProps: ["value", "defaultValue", "min", "max", "placeholder", "clearable", "disabled", "onChange", "key"],
  },
  {
    tag: "collapsible",
    jsxName: "Collapsible",
    tier: "core",
    category: "interactive",
    copySemantics: "collapsible",
    allowedProps: ["title", "subtitle", "open", "defaultOpen", "onOpenChange", "key"],
  },

  // Core: Media & Overlay (6)
  {
    tag: "image",
    jsxName: "Image",
    tier: "core",
    category: "media_overlay",
    copySemantics: "image_alt",
    allowedProps: ["src", "alt", "size", "aspectRatio", "fit", "radius", "fallback", "hideOnFailure", "key"],
    macroOnlyProps: ["size"],
    enumProps: {
      size: ["thumb", "sm", "md", "lg", "full"],
      fit: ["cover", "contain"],
      radius: ["none", "sm", "md", "lg", "xl", "full"],
    },
  },
  {
    tag: "icon",
    jsxName: "Icon",
    tier: "core",
    category: "media_overlay",
    copySemantics: "omit",
    allowedProps: ["name", "size", "color", "key"],
    macroOnlyProps: ["size"],
    enumProps: {
      size: ["xs", "sm", "md", "lg"],
      color: ["default", "secondary", "tertiary", "success", "warning", "danger", "info"],
    },
  },
  {
    tag: "loading",
    jsxName: "Loading",
    tier: "core",
    category: "media_overlay",
    copySemantics: "omit",
    allowedProps: ["variant", "label", "key"],
    enumProps: {
      variant: ["skeleton", "spinner"],
    },
  },
  {
    tag: "popover",
    jsxName: "Popover",
    tier: "core",
    category: "media_overlay",
    copySemantics: "transparent",
    allowedProps: ["open", "onOpenChange", "key"],
  },
  {
    tag: "popover-trigger",
    jsxName: "PopoverTrigger",
    tier: "core",
    category: "media_overlay",
    copySemantics: "transparent",
    allowedProps: ["ariaLabel", "key"],
  },
  {
    tag: "popover-content",
    jsxName: "PopoverContent",
    tier: "core",
    category: "media_overlay",
    copySemantics: "block_join",
    allowedProps: ["side", "key"],
    enumProps: {
      side: ["top", "right", "bottom", "left"],
    },
  },

  // Extended (7)
  {
    tag: "chart",
    jsxName: "Chart",
    tier: "extended",
    category: "extended",
    copySemantics: "chart_summary",
    allowedProps: [
      "data",
      "xAxis",
      "series",
      "orientation",
      "stacked",
      "showValues",
      "valuePrefix",
      "valueSuffix",
      "key",
    ],
    enumProps: {
      orientation: ["vertical", "horizontal"],
    },
  },
  {
    tag: "map",
    jsxName: "Map",
    tier: "extended",
    category: "extended",
    copySemantics: "map_markers",
    allowedProps: ["markers", "routes", "center", "zoom", "crs", "onMarkerClick", "key"],
    enumProps: {
      crs: ["gcj02", "wgs84"],
    },
  },
  {
    tag: "svg",
    jsxName: "Svg",
    tier: "extended",
    category: "extended",
    copySemantics: "image_alt",
    allowedProps: ["viewBox", "alt", "elements", "key"],
  },
  {
    tag: "math",
    jsxName: "Math",
    tier: "extended",
    category: "extended",
    copySemantics: "math_raw",
    allowedProps: ["value", "block", "key"],
  },
  {
    tag: "progress",
    jsxName: "Progress",
    tier: "extended",
    category: "extended",
    copySemantics: "progress_summary",
    allowedProps: ["value", "max", "label", "subtext", "key"],
  },
  {
    tag: "timeline",
    jsxName: "Timeline",
    tier: "extended",
    category: "extended",
    copySemantics: "timeline_list",
    allowedProps: ["title", "subtitle", "items", "key"],
  },
];

export const PRIMITIVE_BY_TAG: ReadonlyMap<string, PrimitiveSpec> = new Map(
  PRIMITIVES.map((p) => [p.tag, p])
);

export const PRIMITIVE_BY_JSX_NAME: ReadonlyMap<string, PrimitiveSpec> = new Map(
  PRIMITIVES.flatMap((p) => [
    [p.jsxName, p] as const,
    [p.tag, p] as const,
    ...(p.aliases ?? []).map((alias) => [alias, p] as const),
  ])
);

export const CORE_PRIMITIVE_TAGS: readonly string[] = PRIMITIVES.filter(
  (p) => p.tier === "core"
).map((p) => p.tag);

export const EXTENDED_PRIMITIVE_TAGS: readonly string[] = PRIMITIVES.filter(
  (p) => p.tier === "extended"
).map((p) => p.tag);

export function resolvePrimitiveTag(name: string): PrimitiveSpec | undefined {
  return PRIMITIVE_BY_JSX_NAME.get(name);
}
