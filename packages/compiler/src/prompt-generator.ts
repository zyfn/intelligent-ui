import { FORBIDDEN_PROPS, PRIMITIVES, STATE_LIMITS, SVG_ALLOWED_TAGS } from "@intelligent-ui/protocol";
import type { CompositeDefinition, CompositeRegistry } from "./composite-inliner.js";

export interface PromptGeneratorOptions {
  readonly enabledExtendedPrimitives?: readonly string[];
  readonly registeredCompositeNames?: readonly string[];
  readonly registeredComposites?: CompositeRegistry;
}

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

/**
 * Generates deterministic LLM schema constraints directly from the 35-primitive SSOT
 * and state limits plus any host-registered server-inlined composite macros.
 * Automatically hides macro-only micro-layout props and enum values from LLM output.
 */
export function generateSystemPromptSchema(options: PromptGeneratorOptions = {}): string {
  const enabledExtended = new Set(options.enabledExtendedPrimitives ?? ["chart", "map", "svg", "math"]);
  const lines: string[] = [
    "# intelligent-ui Restricted MDX Contract",
    "",
    "Write true Restricted MDX: natural Markdown prose (`## Heading`, paragraphs, `**bold**`, `- lists`, `> blockquotes`, `---`, Markdown pipe tables) interleaved freely with allowed semantic primitives and host composite macros below.",
    "Spacing, padding, typography scale, and elevation are renderer-owned via auto-spacing.",
    `FORBIDDEN props (NEVER emit): ${[...FORBIDDEN_PROPS].sort().join(", ")}.`,
    "FORBIDDEN syntax: import, require, eval, Function, while, do-while, async/await, raw HTML tags (<div>, <script>, <style>).",
    `Runtime limits: persisted signal state <= ${STATE_LIMITS.maxBytes} bytes (max depth ${STATE_LIMITS.maxDepth}, max ${STATE_LIMITS.maxKeys} keys); max ${STATE_LIMITS.maxExecutionSteps} execution steps per render.`,
    "Reactive state (STRICT — follow exact syntax):",
    "- Declare at top level: `export const budget = signal(1200);` (NO `import`, NO `export default function`, just top-level declarations followed by Markdown/JSX body).",
    "- ALWAYS read signals with `.value` (e.g. `budget.value`, `includeTax.value ? 1.06 : 1`) — NEVER pass a bare signal object to JSX/props/conditions and NEVER call `budget()`.",
    "- ALWAYS write signals with `.set(next)` (e.g. `onChange={(v) => budget.set(v)}`) — NEVER call `budget(v)`. `onChange` callbacks receive pure values (string/number/boolean, dates as YYYY-MM-DD).",
    "- Optional derived state: `const items = [...]; const filtered = computed(() => items.filter((x) => x.price <= budget.value));` then read `filtered.value`.",
    "- Host context signals (read-only): `theme.value` (\"light\"|\"dark\"), `breakpoint.value` (\"compact\"|\"regular\"|\"expanded\"), `locale.value`.",
    "",
    "## Layout Semantics & Structured Prop Shapes (MUST match exact keys)",
    "- Layout containers: use `<Col>` for vertical lists/stacks, `<Row>` for horizontal rows (`wrap=\"wrap\"` for wrapping tag chips), and `<Stack>` + `<StackItem placement=\"...\">` ONLY for Z-axis overlays.",
    "- card.variant: \"clear\" | \"soft\" | \"default\"",
    "- Card usage: use <Card> only for discrete entity objects (products, tickets, carousel/grid items) or bounded interactive mini-apps; keep prose, tables, charts, maps, and standalone controls flat in <Col>/<Row> without an outer <Card>.",
    "- grid.columns: \"lg\" (2 cols) | \"md\" (3 cols) | \"sm\" (4 cols)",
    "- row/col: align=\"start|center|end|stretch\", justify=\"start|center|end|between|around|evenly\", wrap=\"nowrap|wrap\"",
    "- title.level: 1 | 2 | 3",
    "- text: variant=\"body|caption|micro|number-sm|number-md|number-lg\", color=\"default|secondary|tertiary|success|warning|danger|info|highlight\", weight=\"normal|medium|semibold|bold\", strikethrough={true}",
    "- Color discipline: reserve semantic colors (`success`/`warning`/`danger`/`info`/`discovery`) strictly for status semantics (deltas, alerts, errors, links); keep ordinary titles, prices, KPIs, and control readouts neutral (`default`/`secondary`/`tertiary`).",
    "- divider: orientation=\"horizontal|vertical\", variant=\"solid|dashed\"",
    "- badge: color=\"secondary|success|danger|warning|info|discovery\", variant=\"soft|solid\", pill={true}",
    "- button: variant=\"solid|soft|outline|ghost\", color=\"primary|secondary|danger\", action={{ type: \"open_url\"|\"continue_conversation\", payload: {...} }} (zero-sandbox static action) OR onClick={() => ...}",
    "- table: columns=[{ key, label, align?: \"start\"|\"center\"|\"end\" }], rows=[{ [key]: string|number }]",
    "- radio-group / select: options=[{ value, label, disabled? }]",
    "- tabs (<Tabs />): options=[{ value, label, disabled? }], value={tab.value}, onChange={(v) => tab.set(v)} (self-closing tab bar; render active panel below via {tab.value === \"a\" ? ... : ...}; there is NO <Tab> child tag)",
    "- chart: data=[{ [xAxis]: string, [dataKey]: number }], xAxis=\"month\", series=[{ type: \"line\"|\"bar\"|\"area\"|\"pie\", dataKey, label?, color? }]",
    "- map: markers=[{ id, lat, lng, title, subtitle?, group?, image?, url? }], routes?: [{ points?: [[lat, lng], ...], mode?: \"walking\"|\"driving\"|\"line\", group?, color? }], center?: [lat, lng], zoom?: number, crs?: \"gcj02\"|\"wgs84\"",
    `- svg: child geometry tags strictly limited to ${[...SVG_ALLOWED_TAGS].join(", ")} (no <ellipse> or <defs>)`,
    "",
    "## Core Primitives (30 — always available)",
  ];

  const llmVisibleProps = (p: (typeof PRIMITIVES)[number]): string => {
    const hidden = new Set(p.macroOnlyProps ?? []);
    return p.allowedProps.filter((k) => k !== "key" && !hidden.has(k)).join(", ");
  };

  for (const p of PRIMITIVES.filter((item) => item.tier === "core")) {
    const propsList = llmVisibleProps(p);
    lines.push(`- <${p.jsxName}> (${p.tag}): ${propsList || "(no props)"}`);
  }

  const activeExtended = PRIMITIVES.filter(
    (item) => item.tier === "extended" && enabledExtended.has(item.tag)
  );
  if (activeExtended.length > 0) {
    lines.push("", `## Extended Primitives (${activeExtended.length} enabled)`);
    for (const p of activeExtended) {
      const propsList = llmVisibleProps(p);
      lines.push(`- <${p.jsxName}> (${p.tag}): ${propsList}`);
    }
  }

  const composites = options.registeredComposites;
  const compositeNames = composites
    ? Object.keys(composites)
    : [...(options.registeredCompositeNames ?? [])];
  if (compositeNames.length > 0) {
    lines.push("", "## Host Composite Macros (server-inlined into native primitives — PREFER over raw boilerplate)");
    for (const name of compositeNames) {
      const def = composites?.[name];
      const formattedProps = def ? formatCompositeProps(def) : undefined;
      if (def && (def.description || formattedProps)) {
        lines.push(`- <${name}>: ${def.description ?? ""}`);
        if (formattedProps) lines.push(`  Props: ${formattedProps}`);
        if (def.example) lines.push(`  Example: ${def.example}`);
      } else {
        lines.push(`- <${name}>`);
      }
    }
  }

  return lines.join("\n");
}
