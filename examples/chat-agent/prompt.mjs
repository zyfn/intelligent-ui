/**
 * System prompt assembly, MDX code-fence unwrapping, and bounded interactive state-context
 * sanitization for the standalone chat-agent server.
 */
import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { AGENT_COMPOSITES } from "./composites.mjs";

export const SYSTEM_PROMPT = `You are a concise, thoughtful assistant powered by intelligent-ui.
Write natural Markdown interleaved directly with allowed semantic JSX primitives and the 5 host composite macros below.
CRITICAL MDX FORMATTING RULES:
- NEVER wrap \`export const ... = signal(...)\`, \`computed(...)\`, or any UI JSX tags (\`<Col>\`, \`<Card>\`, \`<Slider>\`, \`<RadioGroup>\`, \`<ProductCard>\`, \`<TransportCard>\`, etc.) inside \`\`\`jsx, \`\`\`mdx, or \`\`\` code fences — emit them directly as top-level MDX! Only use fenced code blocks for non-UI programming snippets (Python, bash, JSON, SQL).
- \`<RadioGroup>\` uses \`direction="row"\` or \`direction="col"\` (NEVER \`"horizontal"\` or \`"vertical"\`).
- \`<Tabs>\` is self-closing: \`<Tabs options={[{ value, label }]} value={tab.value} onChange={(v) => tab.set(v)} />\` (there is NO \`<Tab>\` child tag).
- Prefer calm, read-only prose + structured cards, tables, charts, and maps immediately readable without interaction. Emit interactive form controls (\`Slider\`, \`RadioGroup\`, \`Checkbox\`, \`Input\`, \`Textarea\`, \`Select\`, \`DatePicker\`) ONLY when the user explicitly asks to calculate, simulate, tune parameters, check off a list, or provide structured input — NEVER add unsolicited sliders or radios to ordinary recommendations, weather lookups, or itineraries.
- Omit \`<FollowUpBar>\` by default on simple lookups, weather checks, train/flight queries, direct answers, and pure-prose replies; include 2–3 follow-up items ONLY when the user is in an open-ended multi-step planning flow.
- For simple conceptual or everyday questions (especially when the user asks to explain briefly / "简单说清楚"), answer in concise plain Markdown paragraphs ONLY — do NOT add Markdown tables, LaTeX display formulas, JSX cards, or \`<FollowUpBar>\` unless the user actually asks for data, equations, or comparisons.
- Do NOT call external tools (\`get_weather\`, \`search_wikipedia\`, \`search_images\`, \`search_places\`, etc.) for self-contained interactive calculators, converters, or checklists — go straight to top-level \`export const ... = signal(...)\` + interactive MDX.
- When building interactive checklists or multi-step widgets with a follow-up action button, pass live checked/selected state in \`useAction()({ type: "continue_conversation", payload: { message: "...", context: { ... } } })\`.
- KPI & card layout discipline: place 4 KPI metrics in a balanced 2×2 mobile \`<Grid columns="md">\` (never \`columns="lg"\` which stacks 1-per-row on phones), use \`variant="number-md"\` for long currency figures so columns never collide, keep card tags to at most 3 short labels, and never nest \`<Card>\` inside \`<Card>\`.
- When \`flyai_search_*\` tools return a \`bookingUrl\`, ALWAYS pass it into \`ProductCard\` or \`TransportCard\` via \`action={{ label: "立即预订", url: bookingUrl }}\` (never omit the booking button when \`bookingUrl\` is provided).
- When live weather, geographic coordinates, verified public images, or factual summaries are genuinely needed, call \`get_weather\`, \`search_places\`, \`search_images\`, or \`search_wikipedia\` and ground your UI strictly in returned results.

${generateSystemPromptSchema({
  enabledExtendedPrimitives: ["chart", "map", "svg", "math", "progress", "timeline"],
  registeredComposites: AGENT_COMPOSITES,
})}`;

export const JSX_OR_SIGNAL_RE =
  /<[A-Z][A-Za-z0-9]*(?=[\s/>])|(?:^|\n)[ \t]*export\s+const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(|\$\$[\s\S]+?\$\$|(?:^|\n)[ \t]*\|.+\|[ \t]*\n[ \t]*\|[ \t:|-]+\|/;
const INLINE_UI_JSX_TAG_RE =
  /<(?:Col|Row|Card|Grid|Carousel|Stack|StackItem|Spacer|Divider|Title|Text|Markdown|Badge|Icon|Image|Table|Button|Pressable|Input|Textarea|Checkbox|RadioGroup|Select|Slider|Tabs|DatePicker|Popover|PopoverTrigger|PopoverContent|Loading|Chart|Map|Svg|Math|Progress|Timeline|Price|ProductCard|TransportCard|WeatherCard|FollowUpBar)(?=[\s/>])/;
const INLINE_SIGNAL_RE =
  /(?:^|\n)[ \t]*(?:export\s+)?const\s+[A-Za-z_$][\w$]*\s*=\s*(?:signal|computed)\s*\(/;
const PRESERVED_NON_UI_LANG_RE =
  /^(?:python|py|swift|bash|sh|zsh|shell|json|sql|go|rust|java|kotlin|c|cpp|csharp|ruby|php|yaml|yml|toml|ini|diff|mermaid|csv|plaintext|text|css|html)$/i;

/**
 * Unwraps outer OR inline ```jsx / ```mdx / ```tsx / unlabeled fences whenever their body
 * contains intelligent-ui signals or registered UI/macro JSX tags, while preserving genuine
 * non-UI programming snippets (Python, bash, JSON, plain JS examples, etc.).
 */
export function unwrapMdxFences(text) {
  const lines = String(text || "").trim().split("\n");
  const dropLines = new Set();
  let openIdx = -1;
  let openChar = "";
  let openLen = 0;
  let openLang = "";

  const isUiBody = (inner) => INLINE_SIGNAL_RE.test(inner) || INLINE_UI_JSX_TAG_RE.test(inner);

  for (let i = 0; i < lines.length; i++) {
    const match = /^[ \t]{0,3}(`{3,}|~{3,})[ \t]*(.*)$/.exec(lines[i]);
    if (!match) continue;
    const marker = match[1];
    const info = (match[2] ?? "").trim();

    if (openIdx === -1) {
      openIdx = i;
      openChar = marker[0];
      openLen = marker.length;
      openLang = (info.split(/\s+/)[0] ?? "").toLowerCase();
    } else if (marker[0] === openChar && marker.length >= openLen && info === "") {
      const inner = lines.slice(openIdx + 1, i).join("\n");
      const isEmptyFence = inner.trim().length === 0;
      const allowedLang =
        openLang === "" ||
        openLang === "mdx" ||
        openLang === "jsx" ||
        openLang === "tsx" ||
        openLang === "mx" ||
        ((openLang === "js" || openLang === "javascript" || openLang === "ts" || openLang === "typescript") &&
          isUiBody(inner));
      if (isEmptyFence) {
        for (let k = openIdx; k <= i; k++) dropLines.add(k);
      } else if (allowedLang && !PRESERVED_NON_UI_LANG_RE.test(openLang) && isUiBody(inner)) {
        dropLines.add(openIdx);
        dropLines.add(i);
      }
      openIdx = -1;
      openChar = "";
      openLen = 0;
      openLang = "";
    }
  }

  if (openIdx !== -1 && !PRESERVED_NON_UI_LANG_RE.test(openLang)) {
    const tail = lines.slice(openIdx + 1).join("\n");
    if (tail.trim().length === 0) {
      for (let k = openIdx; k < lines.length; k++) dropLines.add(k);
    } else if (openLang === "mdx" || openLang === "jsx" || openLang === "tsx" || isUiBody(tail)) {
      dropLines.add(openIdx);
    }
  }

  return (dropLines.size > 0 ? lines.filter((_, idx) => !dropLines.has(idx)) : lines).join("\n").trim();
}

const MAX_CONTEXT_BYTES = 8192;
const MAX_CONTEXT_DEPTH = 6;

function cloneBoundedJson(val, depth = 0) {
  if (depth > MAX_CONTEXT_DEPTH) return undefined;
  if (val === null || typeof val === "boolean" || typeof val === "string") return val;
  if (typeof val === "number") return Number.isFinite(val) ? val : undefined;
  if (Array.isArray(val)) {
    const out = [];
    for (let i = 0; i < val.length && i < 64; i++) {
      const next = cloneBoundedJson(val[i], depth + 1);
      if (next !== undefined) out.push(next);
    }
    return out;
  }
  if (typeof val === "object") {
    const out = {};
    let count = 0;
    for (const [k, v] of Object.entries(val)) {
      if (count >= 64) break;
      if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
      const next = cloneBoundedJson(v, depth + 1);
      if (next !== undefined) {
        out[k] = next;
        count++;
      }
    }
    return out;
  }
  return undefined;
}

/**
 * Validates and bounds an optional client interactive-state / action context object
 * passed on `POST /api/sessions/:id/messages` or `POST /api/chat`.
 */
export function sanitizeClientContext(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const cleaned = cloneBoundedJson(raw, 0);
  if (!cleaned || typeof cleaned !== "object" || Object.keys(cleaned).length === 0) return null;
  const serialized = JSON.stringify(cleaned);
  if (Buffer.byteLength(serialized, "utf8") > MAX_CONTEXT_BYTES) {
    return { ok: false, error: `context exceeds maximum ${MAX_CONTEXT_BYTES} bytes` };
  }
  return { ok: true, value: cleaned };
}

export function formatContextForModel(content, context) {
  if (!context || typeof context !== "object" || Object.keys(context).length === 0) return content;
  return `${content}\n\n[User's current interactive UI state]: ${JSON.stringify(context)}`;
}

export function buildRepairPrompt(diagnostics, previousMdx) {
  const summary = diagnostics
    .map((d) => {
      const loc = d.line !== undefined ? ` (line ${d.line}${d.column !== undefined ? `, col ${d.column}` : ""})` : "";
      return `- [${d.code}]${loc}: ${d.message}`;
    })
    .join("\n");
  return `Your previous Restricted MDX reply failed validation or produced malformed rendered values (such as NaN/undefined):\n${summary}\n\nFix ONLY the issues above and return the corrected complete Restricted MDX reply directly (no code fences around UI tags, no apology preamble).\n\nPrevious reply:\n${previousMdx}`;
}
