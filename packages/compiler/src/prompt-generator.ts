import {
  FORBIDDEN_PROPS,
  PRIMITIVES,
  resolvePrimitiveTag,
  SVG_ALLOWED_TAGS,
  type PrimitiveSpec,
} from "@intelligent-ui/protocol";
import {
  INTERACTIVE_FORM_PRIMITIVE_TAGS,
  resolveCompilerCapabilities,
  type CompilerCapabilities,
  type ResolvedCompilerCapabilities,
} from "./capabilities.js";
import type { ComponentDefinition, ComponentRegistry } from "./component-resolver.js";
import {
  DEFAULT_PROMPT_EXAMPLES,
  filterApplicablePromptExamples,
  formatPromptExamplesSection,
  type PromptExample,
} from "./prompt-examples.js";

export interface PromptGeneratorOptions {
  /** Optional host role or intro prepended before the SDK schema. */
  readonly preamble?: string;
  /** Optional host-specific rules appended to `## Rules`. */
  readonly additionalRules?: readonly string[];
  /**
   * Unified generation & compilation capability policy shared with `compileMdx` and `createUISession`.
   * Controls per-primitive enable/disable, `allowStateHooks`, and `allowActions` for LLM-authored MDX.
   */
  readonly capabilities?: CompilerCapabilities;
  readonly enabledExtendedPrimitives?: readonly string[];
  readonly components?: ComponentRegistry;
  /**
   * Optional concrete few-shot examples.
   * - `undefined` (default): includes domain-agnostic `DEFAULT_PROMPT_EXAMPLES` filtered to active capabilities.
   * - `false` or `[]`: omits the `## Examples` section completely.
   * - `PromptExample[]`: injects the host's custom cases verbatim.
   */
  readonly examples?: readonly PromptExample[] | false;
  /**
   * Shorthand preset disabling interactive form controls (`Input`, `Textarea`, `Checkbox`, `RadioGroup`,
   * `Select`, `Slider`, `DatePicker`) and `allowStateHooks`. Defaults to `true`.
   * Prefer `capabilities` for fine-grained primitive & hook control shared with `compileMdx` / `createUISession`.
   */
  readonly includeInteractiveForms?: boolean;
}

/** Primitives intentionally omitted from LLM prompts (write Markdown directly; loading spinners are host-owned). */
const PROMPT_HIDDEN_CORE_TAGS: ReadonlySet<string> = new Set(["markdown", "loading"]);

const DATA_VISUAL_CORE_TAGS: ReadonlySet<string> = new Set(["table", "carousel", "grid"]);
const LAYOUT_CORE_TAGS: ReadonlySet<string> = new Set([
  "row",
  "col",
  "card",
  "divider",
  "message-break",
  "spacer",
  "stack",
  "stack-item",
]);
const CONTENT_CORE_TAGS: ReadonlySet<string> = new Set(["title", "text", "badge", "image", "icon"]);
const ACTION_CORE_TAGS: ReadonlySet<string> = new Set([
  "button",
  "pressable",
  "segmented-control",
]);
const INTERACTIVE_FORM_TAGS: ReadonlySet<string> = new Set(INTERACTIVE_FORM_PRIMITIVE_TAGS);

/**
 * Non-enum structured/format prop shapes (`"<tag>.<prop>"`).
 * Enum props are NEVER hand-written here; they are derived directly from `PRIMITIVES[].enumProps`
 * (minus `internalProps`) so the prompt can never drift from the protocol SSOT.
 */
const STRUCTURED_PROP_SHAPES: Readonly<Record<string, string>> = {
  "table.columns": 'columns=[{ key, label, align?: "start"|"center"|"end" }]',
  "table.rows": "rows=[{ [key]: string|number }]",
  "radio-group.options": "options=[{ value, label, disabled? }]",
  "segmented-control.options": "options=[{ value, label, disabled? }]",
  "select.options": "options=[{ value, label, disabled? }]",
  "slider.marks": "marks?: (number | string | { value, label? })[]",
  "image.aspectRatio": "aspectRatio: number",
  "icon.name": "name: string (Lucide kebab-case)",
  "date-picker.value": 'value: "YYYY-MM-DD"',
  "date-picker.defaultValue": 'defaultValue: "YYYY-MM-DD"',
  "date-picker.min": 'min: "YYYY-MM-DD"',
  "date-picker.max": 'max: "YYYY-MM-DD"',
  "chart.data": "data=[{ [xAxis]: string|number, [dataKey]: number }]",
  "chart.series": 'series=[{ type: "line"|"bar"|"area"|"pie"|"scatter", dataKey, label?, color?, yAxis?: "left"|"right" }]',
  "map.markers": "markers=[{ id, lat?, lng?, title?, subtitle?, group? }]",
  "map.routes": 'routes=[{ points?: [[lat, lng], ...], mode?: "line"|"walking"|"driving" (default "line"), group?, color? }]',
  "map.center": "center=[lat, lng]",
};

/**
 * Concise semantic descriptions: state what prop types alone cannot (semantics, pairing,
 * Markdown shortcuts, or key constraints) without repeating the prop types.
 */
const PRIMITIVE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  chart: "Native chart for a pattern or trend. Use named numeric series, consistent units and real observations. Leave missing samples absent.",
  map: "Interactive map. Supply markers with id, lat, lng, title, optional subtitle/group, and CRS. Use pins alone when route geometry is unknown.",
  svg: `Script-free inline vector graphic using standard SVG JSX children (${[...SVG_ALLOWED_TAGS].join(", ")})`,
  math: "LaTeX math (default inline block=false; inline `$...$` and display `$$...$$` also work in Markdown)",
  grid: "Equal-width grid (sm=3 cols, md=2 cols, lg=1 col). Counts are approximate. Pair comparable items that also read well stacked.",
  carousel: "Horizontal swipeable strip of sibling cards",
  table: "Data table (Markdown pipe tables also compile to <Table>). Put row names first and right-align measures. Omit redundant prose.",
  row: "Horizontal flex layout. Best for a short label and value. Keep an amount, currency and unit together.",
  col: "Vertical flex layout. Keep an image and its caption in the same column.",
  stack: "Overlay container (place base content first, then <StackItem> overlays)",
  "stack-item": "Positioned overlay layer inside <Stack>",
  spacer: "Flexible gap filler inside <Row>",
  card: "Bounded container surface (never nest). Reserve for an independent entity or task. Leave ordinary prose unboxed.",
  divider: "Visual separator",
  "message-break": "Optional boundary between complete ideas. Never start, finish or repeat a boundary. Keep a question with its controls.",
  title: "Section or card heading",
  text: "Styled text or tabular metric",
  badge: "Compact status or category pill for a meaningful difference",
  image: "Remote/asset image (e.g. aspectRatio={16/9}). Never invent URLs. Preserve the full subject if a crop would hide evidence.",
  icon: "Lucide icon",
  button: "Clickable action button (accepts label prop or text/<Icon> children)",
  pressable: "Clickable wrapper around child content",
  "segmented-control": "Segmented control bar (self-closing; no child elements)",
  input: "Single-line input. Keep the field label visible and explain invalid entries.",
  textarea: "Multi-line text input",
  checkbox: "Boolean toggle with label",
  "radio-group": "Single-choice option group",
  select: "Dropdown single-select menu",
  slider: "Numeric range slider. Show its live value, range and result together.",
  "date-picker": "Calendar date input (YYYY-MM-DD)",
};

function formatComponentProps(def: ComponentDefinition): string | undefined {
  if (def.propsSummary) return def.propsSummary;
  if (!def.props) return undefined;
  const entries = Object.entries(def.props).map(([name, spec]) => {
    const opt = spec.required ? "" : "?";
    const typePart = spec.type ? `: ${spec.type}` : "";
    const descPart = spec.description ? ` (${spec.description})` : "";
    return `${name}${opt}${typePart}${descPart}`;
  });
  return entries.length > 0 ? entries.join(", ") : undefined;
}

function formatEnumProp(propName: string, values: readonly (string | number)[]): string {
  const allNumbers = values.every((v) => typeof v === "number");
  if (allNumbers) {
    return `${propName}=${values.join("|")}`;
  }
  return `${propName}="${values.join("|")}"`;
}

function formatPrimitiveLine(p: PrimitiveSpec, caps: ResolvedCompilerCapabilities): string {
  const hiddenProps = new Set<string>(["key", ...(p.internalProps ?? [])]);
  if (!caps.allowStateHooks) {
    hiddenProps.add("onChange");
    hiddenProps.add("onMarkerClick");
    if (!caps.allowActions) {
      hiddenProps.add("onClick");
    }
  }

  const formattedProps: string[] = [];
  for (const propName of p.allowedProps) {
    if (hiddenProps.has(propName)) continue;

    const structured = STRUCTURED_PROP_SHAPES[`${p.tag}.${propName}`];
    if (structured) {
      formattedProps.push(structured);
      continue;
    }

    const rawEnums = p.enumProps?.[propName];
    if (rawEnums && rawEnums.length > 0) {
      formattedProps.push(formatEnumProp(propName, rawEnums));
      continue;
    }

    formattedProps.push(propName);
  }

  const signature = formattedProps.length > 0 ? formattedProps.join(", ") : "(no props)";
  const desc = PRIMITIVE_DESCRIPTIONS[p.tag];
  return desc ? `- <${p.jsxName}>: ${signature} — ${desc}` : `- <${p.jsxName}>: ${signature}`;
}

/**
 * Generates a deterministic, 100% domain-agnostic Restricted MDX schema prompt derived directly
 * from the protocol SSOT (`PRIMITIVES`, `FORBIDDEN_PROPS`, `SVG_ALLOWED_TAGS`),
 * host-registered components, and optional concrete few-shot cases (`options.examples`).
 *
 * Structure:
 * 1. Optional host `preamble` + Format & Rules (+ optional `additionalRules`)
 * 2. Components (Host Components -> Data & Visualization -> Layout / Content / Actions -> Interactive Controls & State)
 * 3. Actions
 * 4. Examples (optional)
 */
export function generateSystemPromptSchema(options: PromptGeneratorOptions = {}): string {
  const caps = resolveCompilerCapabilities(options.capabilities, {
    enabledExtendedPrimitives: options.enabledExtendedPrimitives,
    includeInteractiveForms: options.includeInteractiveForms,
  });
  const components = options.components;
  const rawNames = components
    ? Object.keys(components).filter((name) => {
        if (components[name]?.internal) return false;
        const wrapped = resolvePrimitiveTag(name);
        if (wrapped && wrapped.jsxName === name && caps.disabledPrimitives.has(wrapped.tag)) {
          return false;
        }
        return true;
      })
    : [];
  const componentNames = components
    ? [...rawNames].sort((a, b) => (components[a]?.priority ?? 2) - (components[b]?.priority ?? 2))
    : rawNames;
  const registeredComponentSet = new Set(componentNames);
  const hasExamples = options.examples !== false;

  const lines: string[] = [];

  if (options.preamble && options.preamble.trim().length > 0) {
    lines.push(options.preamble.trim(), "");
  }

  const cardEnabled = !caps.disabledPrimitives.has("card");
  const segmentedEnabled = !caps.disabledPrimitives.has("segmented-control");
  const structureClauses: string[] = [];
  if (cardEnabled) structureClauses.push("Never nest `<Card>`");
  if (segmentedEnabled) structureClauses.push("`<SegmentedControl />` is self-closing (no child elements)");
  structureClauses.push("omit unavailable optional fields instead of fabricating values");
  const structureRule =
    structureClauses[0]!.charAt(0).toUpperCase() +
    structureClauses[0]!.slice(1) +
    (structureClauses.length > 1 ? `; ${structureClauses.slice(1).join("; ")}` : "") +
    ".";

  // 1. Format & Contract Rules (domain-agnostic)
  lines.push(
    "# intelligent-ui Restricted MDX",
    "",
    "Interleave standard Markdown directly with the JSX components below (write Markdown directly; do not wrap prose in `<Markdown>`).",
    "Match the user's language in every visible string.",
    "",
    "## Rules",
    caps.allowStateHooks
      ? "- Emit UI JSX and top-level `useState()` directly — NEVER wrap UI tags or hooks in ```jsx / ```mdx code fences (use fenced code blocks only for non-UI programming snippets)."
      : "- Emit UI JSX directly — NEVER wrap UI tags in ```jsx / ```mdx code fences (use fenced code blocks only for non-UI programming snippets); do NOT declare `useState()` or other React state hooks.",
    `- FORBIDDEN props: ${[...FORBIDDEN_PROPS].sort().join(", ")}.`,
    "- FORBIDDEN syntax: `import`, `require`, `eval`, `Function`, `while`, `do-while`, `async/await`, raw HTML (`<div>`, `<span>`, `<font>`, `<br>`, `<b>`, `<script>`, `<style>`).",
    `- ${structureRule}`
  );

  for (const extraRule of options.additionalRules ?? []) {
    const trimmed = extraRule.trim();
    if (trimmed.length > 0) {
      lines.push(trimmed.startsWith("- ") ? trimmed : `- ${trimmed}`);
    }
  }

  // 2. Component Signatures (100% SSOT-driven)
  lines.push("", "## Components");

  if (componentNames.length > 0) {
    lines.push("", "### Host Components");
    for (const name of componentNames) {
      const def = components?.[name];
      const formattedProps = def ? formatComponentProps(def) : undefined;
      if (def && (def.description || formattedProps)) {
        lines.push(def.description ? `- <${name}>: ${def.description}` : `- <${name}>`);
        if (formattedProps) lines.push(`  Props: ${formattedProps}`);
      } else {
        lines.push(`- <${name}>`);
      }
    }
  }

  const isEnabledPrimitive = (item: PrimitiveSpec): boolean =>
    !caps.disabledPrimitives.has(item.tag) && !registeredComponentSet.has(item.jsxName);

  const activeExtended = PRIMITIVES.filter((item) => item.tier === "extended" && isEnabledPrimitive(item));
  const dataVisualCore = PRIMITIVES.filter(
    (item) => item.tier === "core" && DATA_VISUAL_CORE_TAGS.has(item.tag) && isEnabledPrimitive(item)
  );
  if (activeExtended.length > 0 || dataVisualCore.length > 0) {
    lines.push("", "### Data & Visualization");
    for (const p of [...activeExtended, ...dataVisualCore]) {
      lines.push(formatPrimitiveLine(p, caps));
    }
  }

  const usableCore = PRIMITIVES.filter(
    (item) =>
      item.tier === "core" &&
      !PROMPT_HIDDEN_CORE_TAGS.has(item.tag) &&
      !DATA_VISUAL_CORE_TAGS.has(item.tag) &&
      !INTERACTIVE_FORM_TAGS.has(item.tag) &&
      isEnabledPrimitive(item)
  );
  const layoutPrims = usableCore.filter((p) => LAYOUT_CORE_TAGS.has(p.tag));
  const contentPrims = usableCore.filter((p) => CONTENT_CORE_TAGS.has(p.tag));
  const actionPrims = usableCore.filter((p) => ACTION_CORE_TAGS.has(p.tag));
  const otherPrims = usableCore.filter(
    (p) =>
      !LAYOUT_CORE_TAGS.has(p.tag) &&
      !CONTENT_CORE_TAGS.has(p.tag) &&
      !ACTION_CORE_TAGS.has(p.tag)
  );

  if (layoutPrims.length > 0 || otherPrims.length > 0) {
    lines.push("", "### Layout");
    for (const p of [...layoutPrims, ...otherPrims]) {
      lines.push(formatPrimitiveLine(p, caps));
    }
  }

  if (contentPrims.length > 0) {
    lines.push("", "### Content");
    for (const p of contentPrims) {
      lines.push(formatPrimitiveLine(p, caps));
    }
  }

  if (actionPrims.length > 0) {
    lines.push("", "### Actions");
    for (const p of actionPrims) {
      lines.push(formatPrimitiveLine(p, caps));
    }
  }

  const formPrims = PRIMITIVES.filter(
    (item) => item.tier === "core" && INTERACTIVE_FORM_TAGS.has(item.tag) && isEnabledPrimitive(item)
  );
  if (caps.allowStateHooks || formPrims.length > 0) {
    lines.push("", "### Interactive Controls & State");
    if (caps.allowStateHooks) {
      lines.push(
        "Declare interactive state with standard React hooks at the top level: `const [x, setX] = useState(init);` and plain derived `const y = ...;` (optional `useMemo`, `useCallback`, `useRef`, `useHostContext()` for `{ theme, breakpoint, locale }`; no `import` or `export default`). Read `x` directly and update via `setX(next)` or `setX(prev => next)`."
      );
    }
    for (const p of formPrims) {
      lines.push(formatPrimitiveLine(p, caps));
    }
  }

  // 3. Actions contract
  const actionTriggerTags: string[] = [];
  if (!caps.disabledPrimitives.has("button")) actionTriggerTags.push("`<Button>`");
  if (!caps.disabledPrimitives.has("pressable")) actionTriggerTags.push("`<Pressable>`");
  const showHostActionRule = caps.allowActions && actionTriggerTags.length > 0;
  if (showHostActionRule || caps.allowStateHooks) {
    lines.push("", "## Actions");
    if (showHostActionRule) {
      lines.push(
        `- Use \`onClick={() => useAction()({ type: "issue_new_turn", payload: { message, context? } })}\` on ${actionTriggerTags.join(" or ")} to send a follow-up turn (also supports \`{ type: "copy", payload: { text } }\` and \`{ type: "share", payload: { title?, text?, url? } }\`).`
      );
    }
    if (caps.allowStateHooks) {
      lines.push(
        "- Use `onClick={() => ...}` for local `useState()` updates, and pass live state values in `context` when calling `issue_new_turn`."
      );
    }
  }

  // 4. Optional Few-Shot Examples
  if (hasExamples) {
    const isCustom = Array.isArray(options.examples);
    const sourceExamples = isCustom ? options.examples : DEFAULT_PROMPT_EXAMPLES;
    const selected = filterApplicablePromptExamples(
      sourceExamples,
      registeredComponentSet,
      caps.disabledPrimitives,
      caps.allowStateHooks,
      !isCustom
    );
    lines.push(...formatPromptExamplesSection(selected));
  }

  return lines.join("\n");
}
