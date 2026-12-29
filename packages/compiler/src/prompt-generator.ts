import {
  FORBIDDEN_PROPS,
  ICON_ALLOWLIST,
  PRIMITIVES,
  SVG_ALLOWED_TAGS,
  type PrimitiveSpec,
} from "@intelligent-ui/protocol";
import type { CompositeDefinition, CompositeRegistry } from "./composite-inliner.js";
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
  readonly enabledExtendedPrimitives?: readonly string[];
  readonly registeredCompositeNames?: readonly string[];
  readonly registeredComposites?: CompositeRegistry;
  /**
   * Optional concrete few-shot examples.
   * - `undefined` (default): includes domain-agnostic `DEFAULT_PROMPT_EXAMPLES` filtered to active capabilities.
   * - `false` or `[]`: omits the `## Examples` section completely.
   * - `PromptExample[]`: injects the host's custom cases verbatim.
   */
  readonly examples?: readonly PromptExample[] | false;
  /**
   * Whether to include interactive form controls (`Input`, `Textarea`, `Checkbox`, `RadioGroup`,
   * `Select`, `Slider`, `DatePicker`) and reactive `signal()` / `computed()` / `useAction()` docs.
   * Defaults to `true`.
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
const ACTION_DISCLOSURE_CORE_TAGS: ReadonlySet<string> = new Set([
  "button",
  "pressable",
  "tabs",
  "collapsible",
  "popover",
  "popover-trigger",
  "popover-content",
]);
const INTERACTIVE_FORM_TAGS: ReadonlySet<string> = new Set([
  "input",
  "textarea",
  "checkbox",
  "radio-group",
  "select",
  "slider",
  "date-picker",
]);

/**
 * Non-enum structured/format prop shapes (`"<tag>.<prop>"`).
 * Enum props are NEVER hand-written here; they are derived directly from `PRIMITIVES[].enumProps`
 * (minus `macroOnlyProps` and `macroOnlyEnumValues`) so the prompt can never drift from the protocol SSOT.
 */
const STRUCTURED_PROP_SHAPES: Readonly<Record<string, string>> = {
  "table.columns": 'columns=[{ key, label, align?: "start"|"center"|"end" }]',
  "table.rows": "rows=[{ [key]: string|number }]",
  "button.action": "action: Action",
  "button.iconStart": "iconStart: iconName",
  "pressable.action": "action: Action",
  "radio-group.options": "options=[{ value, label, disabled? }]",
  "tabs.options": "options=[{ value, label, disabled? }]",
  "select.options": "options=[{ value, label, disabled? }]",
  "image.aspectRatio": "aspectRatio: number",
  "icon.name": `name: "${[...ICON_ALLOWLIST].join("|")}"`,
  "date-picker.value": 'value: "YYYY-MM-DD"',
  "date-picker.defaultValue": 'defaultValue: "YYYY-MM-DD"',
  "date-picker.min": 'min: "YYYY-MM-DD"',
  "date-picker.max": 'max: "YYYY-MM-DD"',
  "chart.data": "data=[{ [xAxis]: string|number, [dataKey]: number }]",
  "chart.series": 'series=[{ type: "line"|"bar"|"area"|"pie"|"scatter", dataKey, label?, color? }]',
  "map.markers": "markers=[{ id, lat, lng, title, subtitle?, group?, image?, url? }]",
  "map.routes": 'routes=[{ points?: [[lat, lng], ...], mode?: "walking"|"driving"|"line", group?, color? }]',
  "map.center": "center=[lat, lng]",
  "svg.elements": `elements (tags: ${[...SVG_ALLOWED_TAGS].join(", ")})`,
  "progress.max": "max?=100",
  "timeline.items": "items=[{ time?, step?, title, subtitle?, description?, tags?: string[] }]",
};

/**
 * Concise OpenUI-style descriptions: state what prop types alone cannot (semantics, pairing,
 * Markdown shortcuts, or key constraints) without repeating the prop types.
 */
const PRIMITIVE_DESCRIPTIONS: Readonly<Record<string, string>> = {
  chart: "Native chart",
  map: "Interactive map with markers and routes",
  svg: "Script-free inline vector graphic",
  math: "LaTeX math (inline `$...$` and display `$$...$$` also work in Markdown)",
  progress: "Determinate progress bar (0..max)",
  timeline: "Chronological or numbered step sequence",
  grid: "Equal-width grid (sm=3 cols, md=2 cols, lg=1 col)",
  carousel: "Horizontal swipeable strip of sibling cards",
  table: "Data table (Markdown pipe tables also compile to <Table>)",
  row: "Horizontal flex layout",
  col: "Vertical flex layout",
  stack: "Overlay container (children must be <StackItem>)",
  "stack-item": "Positioned overlay layer inside <Stack>",
  spacer: "Flexible gap filler inside <Row>",
  card: "Bounded container surface (never nest)",
  divider: "Visual separator",
  "message-break": "Structural boundary splitting a response into separate message segments",
  title: "Section or card heading",
  text: "Styled text or tabular metric",
  badge: "Compact status or category pill",
  image: "Remote/asset image (e.g. aspectRatio={16/9})",
  icon: "Vector icon from allowed kebab-case names",
  button: "Clickable action button",
  pressable: "Clickable wrapper around child content",
  tabs: "Segmented tab bar (self-closing; no <Tab> child)",
  collapsible: "Expandable disclosure section",
  popover: "Contextual popover (children: <PopoverTrigger> + <PopoverContent>)",
  "popover-trigger": "Trigger element inside <Popover>",
  "popover-content": "Panel content inside <Popover>",
  input: "Single-line input",
  textarea: "Multi-line text input",
  checkbox: "Boolean toggle with label",
  "radio-group": "Single-choice option group",
  select: "Dropdown single-select menu",
  slider: "Numeric range slider",
  "date-picker": "Calendar date input (YYYY-MM-DD)",
};

function formatCompositeProps(def: CompositeDefinition): string | undefined {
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

function formatPrimitiveLine(p: PrimitiveSpec, includeInteractiveForms: boolean): string {
  const hiddenProps = new Set<string>(["key", ...(p.macroOnlyProps ?? [])]);
  if (!includeInteractiveForms) {
    hiddenProps.add("onClick");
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
      const hiddenEnumVals = new Set<string | number>(p.macroOnlyEnumValues?.[propName] ?? []);
      const visibleEnums = rawEnums.filter((v) => !hiddenEnumVals.has(v));
      if (visibleEnums.length > 0) {
        formattedProps.push(formatEnumProp(propName, visibleEnums));
        continue;
      }
    }

    formattedProps.push(propName);
  }

  const signature = formattedProps.length > 0 ? formattedProps.join(", ") : "(no props)";
  const desc = PRIMITIVE_DESCRIPTIONS[p.tag];
  return desc ? `- <${p.jsxName}>: ${signature} — ${desc}` : `- <${p.jsxName}>: ${signature}`;
}

/**
 * Generates a deterministic, 100% domain-agnostic Restricted MDX schema prompt derived directly
 * from the protocol SSOT (`PRIMITIVES`, `FORBIDDEN_PROPS`, `ICON_ALLOWLIST`, `SVG_ALLOWED_TAGS`),
 * host-registered macros, and optional concrete few-shot cases (`options.examples`).
 *
 * Structure:
 * 1. Optional host `preamble` + Format & Rules (+ optional `additionalRules`)
 * 2. Components (Host Components -> Data & Visualization -> Layout / Content / Actions -> Interactive Controls & State)
 * 3. Actions
 * 4. Examples (optional)
 */
export function generateSystemPromptSchema(options: PromptGeneratorOptions = {}): string {
  const enabledExtended = new Set(
    options.enabledExtendedPrimitives ?? ["chart", "map", "svg", "math", "progress", "timeline"]
  );
  const includeInteractiveForms = options.includeInteractiveForms !== false;
  const composites = options.registeredComposites;
  const rawNames = composites
    ? Object.keys(composites)
    : [...(options.registeredCompositeNames ?? [])];
  const compositeNames = composites
    ? [...rawNames].sort((a, b) => (composites[a]?.priority ?? 2) - (composites[b]?.priority ?? 2))
    : rawNames;
  const registeredCompositeSet = new Set(compositeNames);
  const hasExamples = options.examples !== false;

  const lines: string[] = [];

  if (options.preamble && options.preamble.trim().length > 0) {
    lines.push(options.preamble.trim(), "");
  }

  // 1. Format & Contract Rules (domain-agnostic)
  lines.push(
    "# intelligent-ui Restricted MDX",
    "",
    "Interleave standard Markdown directly with the JSX components below (write Markdown directly; do not wrap prose in `<Markdown>`).",
    "Match the user's language in every visible string.",
    "",
    "## Rules",
    "- Emit UI JSX and top-level `signal()` directly — NEVER wrap UI tags or signals in ```jsx / ```mdx code fences (use fenced code blocks only for non-UI programming snippets).",
    `- FORBIDDEN props: ${[...FORBIDDEN_PROPS].sort().join(", ")}.`,
    "- FORBIDDEN syntax: `import`, `require`, `eval`, `Function`, `while`, `do-while`, `async/await`, raw HTML (`<div>`, `<span>`, `<font>`, `<br>`, `<b>`, `<script>`, `<style>`).",
    "- Never nest `<Card>`; `<Tabs />` is self-closing (no `<Tab>` child); omit unavailable optional fields instead of fabricating values."
  );

  for (const extraRule of options.additionalRules ?? []) {
    const trimmed = extraRule.trim();
    if (trimmed.length > 0) {
      lines.push(trimmed.startsWith("- ") ? trimmed : `- ${trimmed}`);
    }
  }

  // 2. Component Signatures (100% SSOT-driven)
  lines.push("", "## Components");

  if (compositeNames.length > 0) {
    lines.push("", "### Host Components");
    for (const name of compositeNames) {
      const def = composites?.[name];
      const formattedProps = def ? formatCompositeProps(def) : undefined;
      if (def && (def.description || formattedProps || def.whenToUse)) {
        const summary = def.description || def.whenToUse || "";
        lines.push(`- <${name}>: ${summary}`);
        const notes: string[] = [];
        if (def.whenToUse && def.whenToUse !== summary) notes.push(`When: ${def.whenToUse}`);
        if (def.whenNotToUse) notes.push(`Avoid: ${def.whenNotToUse}`);
        if (def.requiredDecisionFields && def.requiredDecisionFields.length > 0) {
          notes.push(`Required: ${def.requiredDecisionFields.join(", ")}`);
        }
        if (def.fallbackGuidance) notes.push(`Fallback: ${def.fallbackGuidance}`);
        if (notes.length > 0) lines.push(`  ${notes.join(" | ")}`);
        if (formattedProps) lines.push(`  Props: ${formattedProps}`);
      } else {
        lines.push(`- <${name}>`);
      }
    }
  }

  const activeExtended = PRIMITIVES.filter(
    (item) => item.tier === "extended" && enabledExtended.has(item.tag)
  );
  const dataVisualCore = PRIMITIVES.filter(
    (item) => item.tier === "core" && DATA_VISUAL_CORE_TAGS.has(item.tag)
  );
  lines.push("", "### Data & Visualization");
  for (const p of [...activeExtended, ...dataVisualCore]) {
    lines.push(formatPrimitiveLine(p, includeInteractiveForms));
  }

  const usableCore = PRIMITIVES.filter(
    (item) =>
      item.tier === "core" &&
      !PROMPT_HIDDEN_CORE_TAGS.has(item.tag) &&
      !DATA_VISUAL_CORE_TAGS.has(item.tag) &&
      !INTERACTIVE_FORM_TAGS.has(item.tag)
  );
  const layoutPrims = usableCore.filter((p) => LAYOUT_CORE_TAGS.has(p.tag));
  const contentPrims = usableCore.filter((p) => CONTENT_CORE_TAGS.has(p.tag));
  const actionPrims = usableCore.filter((p) => ACTION_DISCLOSURE_CORE_TAGS.has(p.tag));
  const otherPrims = usableCore.filter(
    (p) =>
      !LAYOUT_CORE_TAGS.has(p.tag) &&
      !CONTENT_CORE_TAGS.has(p.tag) &&
      !ACTION_DISCLOSURE_CORE_TAGS.has(p.tag)
  );

  lines.push("", "### Layout");
  for (const p of [...layoutPrims, ...otherPrims]) {
    lines.push(formatPrimitiveLine(p, includeInteractiveForms));
  }

  lines.push("", "### Content");
  for (const p of contentPrims) {
    lines.push(formatPrimitiveLine(p, includeInteractiveForms));
  }

  lines.push("", "### Actions & Disclosure");
  for (const p of actionPrims) {
    lines.push(formatPrimitiveLine(p, includeInteractiveForms));
  }

  if (includeInteractiveForms) {
    const formPrims = PRIMITIVES.filter(
      (item) => item.tier === "core" && INTERACTIVE_FORM_TAGS.has(item.tag)
    );
    lines.push(
      "",
      "### Interactive Controls & State",
      "Declare top-level `export const x = signal(init);` and optional `const y = computed(() => ...);` (no `import` or `export default`). Read signals ONLY via `.value` (never on plain values); update via `.set(next)`."
    );
    for (const p of formPrims) {
      lines.push(formatPrimitiveLine(p, includeInteractiveForms));
    }
  }

  // 3. Actions contract
  lines.push(
    "",
    "## Actions",
    '- `action` prop accepts `{ type: "open_url", payload: { url } }` (external link) or `{ type: "continue_conversation", payload: { message, context? } }` (follow-up turn with optional structured data).'
  );
  if (includeInteractiveForms) {
    lines.push(
      '- Use `onClick={() => ...}` for local `signal()` updates; call `useAction()({ type: "continue_conversation", payload: { message, context } })` inside `onClick` to forward live signal state to the next turn.'
    );
  }

  // 4. Optional Few-Shot Examples
  if (hasExamples) {
    const isCustom = Array.isArray(options.examples);
    const sourceExamples = isCustom ? options.examples : DEFAULT_PROMPT_EXAMPLES;
    const selected = filterApplicablePromptExamples(
      sourceExamples,
      registeredCompositeSet,
      enabledExtended,
      includeInteractiveForms,
      !isCustom
    );
    lines.push(...formatPromptExamplesSection(selected));
  }

  return lines.join("\n");
}
