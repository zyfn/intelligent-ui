/**
 * System prompt assembly, MDX code-fence unwrapping, and bounded interactive state-context
 * sanitization for the standalone chat-agent server.
 */
import { generateSystemPromptSchema, unwrapMdxFences as compilerUnwrapMdxFences } from "@intelligent-ui/compiler";
import { AGENT_COMPOSITES } from "./composites.mjs";

export const CHAT_AGENT_EXAMPLES = [
  {
    id: "rich-media-stays",
    scenario: "Entity recommendations by short tool ID",
    userPrompt: "周末去大理洱海边住两晚，想看海安静一点，有什么推荐？",
    groundedContext:
      'Tool returned 2 lakeside stays (id: "h1" 海东方临湖设计民宿 ¥980/晚 4.9分, id: "h2" 双廊听涛私汤客栈 ¥1280/晚 4.8分).',
    sampleComponentResults: {
      h1: {
        status: "resolved",
        state: {
          title: "海东方临湖设计民宿",
          subtitle: "才村北段 · 4.9分 · 推窗见洱海",
          badge: "安静首选",
          description: "一线海景、含双早且支持免费取消",
          tags: ["一线海景", "免费取消", "含双早"],
          price: { amount: 980, currency: "¥", unit: "/晚", subtext: "含税费" },
        },
        meta: {
          imageUrl: "https://gallery.intelligent-ui.local/media/coastal-wide",
          bookingUrl: "https://example.org/book/stay-1",
        },
      },
      h2: {
        status: "resolved",
        state: {
          title: "双廊听涛私汤客栈",
          subtitle: "双廊南岸 · 4.8分 · 独享观景露台",
          badge: "日落私汤",
          description: "独享观景露台与私汤，含免费接站",
          tags: ["私汤露台", "日落视野", "免费接站"],
          price: { amount: 1280, currency: "¥", original: 1480, unit: "/晚", subtext: "含税费" },
        },
        meta: {
          imageUrl: "https://gallery.intelligent-ui.local/media/studio-square",
          bookingUrl: "https://example.org/book/stay-2",
        },
      },
    },
    idealMdx: `优先选才村北段或双廊南岸，既能直面洱海又避开主街喧嚣：

<Carousel>
  <ProductCard id="h1" />
  <ProductCard id="h2" />
</Carousel>

看重性价比选**海东方**（一线海景且含双早），想在房间看日落泡私汤选**双廊听涛**。`,
  },
  {
    id: "day-itinerary-weather-map",
    scenario: "Single-day itinerary with weather, timeline, and map",
    userPrompt: "帮我安排明天大理半天慢节奏骑行，下午出门不想赶景点。",
    groundedContext:
      'Weather tool returned id "w1" (2026-12-29 Cloudy 6–13°C); places tool returned verified coordinates for Gucheng East Gate and Caicun Pier.',
    sampleComponentResults: {
      w1: {
        status: "resolved",
        state: {
          city: "大理",
          date: "2026-12-29",
          condition: "多云",
          temp: "6°–13°C",
        },
      },
    },
    idealMdx: `明天午后阳光温和、风力不大，按**古城东门 → 才村码头 → 生态廊道**走最轻松：

<WeatherCard id="w1" />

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
/>

<FollowUp value="推荐才村码头附近口碑好的临湖咖啡馆" />
<FollowUp value="如果明天下午突然下雨，换成室内备选方案" />`,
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
    "Do NOT call external tools for self-contained calculators, converters, or checklists—write top-level `signal()` + MDX directly.",
    'When tools return items with a short `id`, render `<ProductCard id="..." />`, `<TransportCard id="..." />`, or `<WeatherCard id="..." />` directly and write your recommendations in Markdown around them. Never fabricate IDs or URLs.',
    "Call tools when live weather, places, images, or travel inventory are genuinely needed, and ground every detail in returned results.",
  ],
  enabledExtendedPrimitives: ["chart", "map", "svg", "math", "timeline"],
  registeredComposites: AGENT_COMPOSITES,
  examples: CHAT_AGENT_EXAMPLES,
});

export function unwrapMdxFences(text) {
  return compilerUnwrapMdxFences(text, AGENT_COMPOSITES);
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
