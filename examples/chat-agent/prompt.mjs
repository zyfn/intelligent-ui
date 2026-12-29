/**
 * System prompt assembly, MDX code-fence unwrapping, and bounded interactive state-context
 * sanitization for the standalone chat-agent server.
 */
import { generateSystemPromptSchema, unwrapMdxFences as compilerUnwrapMdxFences } from "@intelligent-ui/compiler";
import { AGENT_COMPONENTS } from "./components.mjs";

export const CHAT_AGENT_EXAMPLES = [
  {
    id: "rich-media-stays",
    scenario: "Entity recommendations by short tool ID",
    userPrompt: "周末去大理洱海边住两晚，想看海安静一点，有什么推荐？",
    groundedContext:
      'Two nights, one room. Tool results h1 海东方临湖设计民宿, ¥980 per night including tax and breakfast. h2 双廊听涛私汤客栈, ¥1,280 per night including tax, private terrace. Both have lake views. Noise levels unknown.',
    sampleComponentResults: {
      h1: {
        status: "resolved",
        state: {
          title: "海东方临湖设计民宿",
          subtitle: "才村北段 · 4.9分 · 推窗见洱海",
          badge: "含早",
          tags: ["免费取消"],
          price: { amount: 980, currency: "¥", unit: "/晚", subtext: "含税费" },
        },
        meta: {
          imageUrl: "https://gallery.intelligent-ui.local/media/lakeside",
          bookingUrl: "https://example.org/book/stay-1",
        },
      },
      h2: {
        status: "resolved",
        state: {
          title: "双廊听涛私汤客栈",
          subtitle: "双廊南岸 · 4.8分 · 独享观景露台",
          badge: "私汤",
          tags: ["免费接站"],
          price: { amount: 1280, currency: "¥", original: 1480, unit: "/晚", subtext: "含税费" },
        },
        meta: {
          imageUrl: "https://gallery.intelligent-ui.local/media/courtyard",
          bookingUrl: "https://example.org/book/stay-2",
        },
      },
    },
    idealMdx: `两家都能看湖。我会先看**海东方**，两晚含税 ¥1,960，比另一家省 ¥600，还含早餐。

<Carousel>
  <ProductCard id="h1" />
  <ProductCard id="h2" />
</Carousel>

想要独立露台，可以考虑双廊听涛。两家的夜间噪声都没查到，订前建议确认能否安排远离电梯和临街一侧的房间。`,
  },
  {
    id: "day-itinerary-weather-map",
    scenario: "Single-day itinerary with weather, timeline, and map",
    userPrompt: "帮我安排明天大理半天慢节奏骑行，下午出门不想赶景点。",
    groundedContext:
      'Tomorrow is 2026-12-29. Weather w1 cloudy 6–13°C, no wind data. Two WGS84 places from the tool are 古城东门 (25.694,100.168), 才村码头 (25.714,100.194). No route, duration, rentals or fares supplied.',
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
    idealMdx: `下午只去**才村码头**一带。明天多云，最高 13°C。出门前再看风力，湖边风大就改成短走。

<WeatherCard id="w1" />

<Timeline items={[
  { time:"13:30", title:"从古城东门出发", description:"先到才村码头，现场确认能否租车。" },
  { time:"到码头后", title:"沿湖往返", description:"只骑一小段，累了就折返，给休息留时间。" },
  { time:"16:30", title:"准备返程", description:"还车前再核对一次随身物品。" }
]} />

<Map crs="wgs84" markers={[
  { id:"east-gate", lat:25.694, lng:100.168, title:"古城东门" },
  { id:"caicun", lat:25.714, lng:100.194, title:"才村码头" }
]} />

<FollowUp value="下雨的话，附近有哪些室内去处？" />`,
  },
  {
    id: "capacity-break-even",
    scenario: "Local choice with a break-even point",
    userPrompt: "排练室每人 60 元，包场 240 元。人数在 1 到 10 人间变，帮我试算。",
    idealMdx: `export const n = signal(3);
const difference = computed(() => n.value * 60 - 240);

**4 人**时两种价格一样。试试改变人数。

<Card>
  <Row justify="between" align="baseline">
    <Text>参加人数</Text>
    <Text variant="number-md" tabularNums={true}>{n.value + " 人"}</Text>
  </Row>
  <Slider min={1} max={10} step={1} value={n.value} onChange={v => n.set(v)} />
  <Text weight="semibold">{difference.value === 0 ? "两种都是 ¥240" : (difference.value > 0 ? "包场" : "按人付") + "省 ¥" + Math.abs(difference.value)}</Text>
  <Text variant="caption" color="secondary">{"按人付 ¥" + n.value * 60 + " · 包场 ¥240"}</Text>
</Card>`,
  },
  {
    id: "read-the-equation",
    scenario: "One equation in a short explanation",
    userPrompt: "去程时速 4 公里，原路回来时速 6 公里，为什么平均不是 5？",
    idealMdx: String.raw`因为慢的那一段用时更长。假设单程 12 公里，去程用 3 小时，回程用 2 小时。

$$
\bar{v}=\frac{12+12}{3+2}=4.8
$$

所以全程的平均速度是 **4.8 公里/小时**。只有两种速度各走相同时间，才可以直接取平均。`,
  },
  {
    id: "plain-prose-restraint",
    scenario: "Simple conceptual question in plain Markdown",
    userPrompt: "解释一下为什么飞机顺风飞比逆风飞快，简单说清楚就行",
    idealMdx: `飞机相对空气的巡航速度基本固定（空速），但地面看到的实际速度（地速）等于空速叠加风速。

顺风时气流在背后推着机身前进，地速 = 空速 + 风速；逆风时气流迎面顶着机身，地速 = 空速 − 风速。同一段航程，地速越快，用时越短。`,
  },
];

export const SYSTEM_PROMPT = generateSystemPromptSchema({
  preamble: "You are a concise, thoughtful personal assistant powered by intelligent-ui.",
  additionalRules: [
    "Lead with the decision or result. A short answer can be prose. Skip decorative badges, UI narration and filler follow-ups.",
    "Design for 280–350 pt. Keep exceptions beside the claim and long names out of dense rows. Caption a visible detail. Keep the answer useful if the image fails.",
    "Compare like units. Separate unit prices, totals and refundable holds. Preserve midnight offsets and unknowns. Use charts for patterns and tables for lookup. Avoid duplicating a whole list.",
    "For an editable comparison, put the active quantity, included charges and remaining budget next to the totals. Keep the arithmetic available on demand. Suspend old recommendations when inputs are awaiting confirmation.",
    "A straight connector is schematic. Never invent a route, travel time, opening hours or availability.",
    "Derive all outputs from shared signals. Key dynamic lists. Label fields and errors. Check boundaries, ties, empty results and a changed input.",
    "Build self-contained calculations and checklists locally with signals. Avoid tool calls for inputs the user already supplied.",
    'Use returned short IDs for ProductCard, TransportCard and WeatherCard. Never fabricate IDs or URLs.',
    "Call tools when live weather, places, images, or travel inventory are genuinely needed, and ground every detail in returned results.",
  ],
  enabledExtendedPrimitives: ["chart", "map", "svg", "math", "timeline"],
  components: AGENT_COMPONENTS,
  examples: CHAT_AGENT_EXAMPLES,
});

export function unwrapMdxFences(text) {
  return compilerUnwrapMdxFences(text, AGENT_COMPONENTS);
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

export function formatClientContext(content, context) {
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
