/**
 * System prompt assembly, MDX code-fence unwrapping, and bounded interactive state-context
 * sanitization for the standalone chat-agent server.
 */
import { generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { AGENT_COMPOSITES } from "./composites.mjs";

export const CHAT_AGENT_EXAMPLES = [
  {
    id: "rich-media-stays",
    scenario: "Entity recommendations hydrated by short tool IDs (out-of-band media & booking URLs)",
    userPrompt: "周末去大理洱海边住两晚，想看海安静一点，有什么推荐？",
    groundedContext:
      'Tool returned 2 lakeside stays (id: "h1" 海东方临湖设计民宿 ¥980/晚 4.9分, id: "h2" 双廊听涛私汤客栈 ¥1280/晚 4.8分); verified photos and booking URLs are bound out-of-band in tool metadata.',
    sampleConstants: {
      __byId: {
        h1: {
          title: "海东方临湖设计民宿",
          subtitle: "才村北段 · 4.9分 · 推窗见洱海",
          imageUrl: "https://gallery.intelligent-ui.local/media/coastal-wide",
          tags: ["一线海景", "免费取消", "含双早"],
          price: { amount: 980, currency: "¥", unit: "/晚", subtext: "含税费" },
          bookingUrl: "https://example.org/book/stay-1",
        },
        h2: {
          title: "双廊听涛私汤客栈",
          subtitle: "双廊南岸 · 4.8分 · 独享观景露台",
          imageUrl: "https://gallery.intelligent-ui.local/media/studio-square",
          tags: ["私汤露台", "日落视野", "免费接站"],
          price: { amount: 1280, currency: "¥", original: 1480, unit: "/晚", subtext: "含税费" },
          bookingUrl: "https://example.org/book/stay-2",
        },
      },
    },
    idealMdx: `优先选才村北段或双廊南岸，既能直面洱海又避开主街喧嚣：

<Carousel>
  <ProductCard id="h1" badge="安静首选" reason="一线海景、含双早且支持免费取消" />
  <ProductCard id="h2" badge="日落私汤" reason="独享观景露台与私汤，含免费接站" />
</Carousel>

看重性价比选**海东方**，想在房间看日落泡私汤选**双廊听涛**。`,
  },
  {
    id: "day-itinerary-weather-map",
    scenario: "Single-day itinerary with weather, timeline, and map",
    userPrompt: "帮我安排明天大理半天慢节奏骑行，下午出门不想赶景点。",
    groundedContext:
      "Weather tool returned 2026-12-29 Cloudy 6–13°C; places tool returned verified coordinates for Gucheng East Gate and Caicun Pier.",
    idealMdx: `明天午后阳光温和、风力不大，按**古城东门 → 才村码头 → 生态廊道**走最轻松：

<WeatherCard city="大理" date="2026-12-29" condition="多云" temp="6°–13°C" />

<Timeline
  title="午后慢骑路线"
  subtitle="约 5.2 公里 · 全程平缓"
  items={[
    { time: "13:30", title: "古城东门打车至才村码头", description: "约 18 分钟直达，省去进村路段。", tags: ["打车约¥22"] },
    { time: "14:00", title: "洱海生态廊道沿湖骑行", description: "码头旁租单车，一路看海随时停下拍照。", tags: ["2小时", "平路"] },
    { time: "16:30", title: "临湖咖啡小憩后返程", description: "日落前喝杯手冲，18:00 前回古城吃晚饭。", tags: ["放松"] }
  ]}
/>

<Map
  crs="wgs84"
  center={[25.706, 100.184]}
  zoom={13}
  markers={[
    { id: "east-gate", lat: 25.694, lng: 100.168, title: "古城东门", subtitle: "13:30 出发" },
    { id: "caicun", lat: 25.714, lng: 100.194, title: "才村码头", subtitle: "14:00 租车" }
  ]}
  routes={[{ mode: "walking", points: [[25.694, 100.168], [25.714, 100.194]] }]}
/>`,
  },
  {
    id: "plain-prose-restraint",
    scenario: "Simple conceptual question in plain Markdown",
    userPrompt: "解释一下为什么飞机顺风飞比逆风飞快，简单说清楚就行",
    idealMdx: `飞机相对空气的巡航速度基本固定（空速），但地面看到的实际速度（地速）等于空速叠加风速。

顺风时气流在背后推着机身前进，地速 = 空速 + 风速；逆风时气流迎面顶着机身，地速 = 空速 − 风速，所以同样航程顺风往往能快半小时以上。`,
  },
];

export const SYSTEM_PROMPT = generateSystemPromptSchema({
  preamble: "You are a concise, thoughtful personal assistant powered by intelligent-ui.",
  additionalRules: [
    "Do NOT call external tools (`get_weather`, `search_wikipedia`, `search_images`, `search_places`, etc.) for self-contained interactive calculators, converters, or checklists—go straight to top-level `signal()` + MDX.",
    'When tools return entity or itinerary items with a short `id` (e.g. `h1`, `p1`, `f1`, `t1`), render them with `<ProductCard id="h1" reason="..." />` or `<TransportCard id="t1" />` — photos, prices, segments, and booking URLs hydrate out-of-band from tool metadata. Never pass raw URLs into these cards; for general non-tool items, compose standard primitives (`<Card>`, `<Table>`, `<Price>`) directly.',
    "When live weather, geographic coordinates, verified public images, or factual summaries are genuinely needed, call the appropriate tool and ground your UI strictly in returned results.",
  ],
  enabledExtendedPrimitives: ["chart", "map", "svg", "math", "progress", "timeline"],
  registeredComposites: AGENT_COMPOSITES,
  examples: CHAT_AGENT_EXAMPLES,
});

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
