import { personalExamples } from "../shared/personal-examples.mjs";
/**
 * Zero-Key Demo Mode scenarios for examples/chat-agent.
 * Every scenario streams real Restricted MDX chunks through @intelligent-ui/compiler
 * so users experience progressive static & interactive UI generation with zero API key.
 */

export const STARTER_PROMPTS = [
  {
    id: "budget",
    label: "Interactive budget slider",
    prompt: "Build an interactive weekend trip budget estimator with sliders, breakdown table, and chart",
  },
  {
    id: "itinerary",
    label: "2-leg flight & map",
    prompt: "Plan a 2-leg flight from San Francisco to Kyoto with a Day 1 timeline and walking map",
  },
  {
    id: "products",
    label: "Compare studio products",
    prompt: "I have $300 for my studio. I read more often than I listen to music. Which item should I buy?",
  },
  {
    id: "weather",
    label: "A day for the waterfront",
    prompt: "Which day in the San Francisco weather outlook would you pick for a waterfront walk?",
  },
  ...personalExamples.map(({id, label, prompt})=>({id,label,prompt,language:"zh"})),
];

export const DEMO_SCENARIOS = {
  ...Object.fromEntries(personalExamples.map(({id,mdx,status})=>[id,{mdx,status}])),
  budget: {
    status: "Preparing interactive budget estimator...",
    demoTools: [
      {
        name: "search_wikipedia",
        startSummary: "Checking weekend travel cost benchmarks",
        endSummary: "Reference averages loaded",
        ok: true,
      },
    ],
    mdx: `export const travelers = signal(2);
export const nights = signal(3);
export const nightlyRate = signal(210);

const lodging = computed(() => nights.value * nightlyRate.value);
const dining = computed(() => travelers.value * nights.value * 65);
const transit = computed(() => travelers.value * 145);
const total = computed(() => lodging.value + dining.value + transit.value);
const perPerson = computed(() => Math.round(total.value / travelers.value));

## Weekend Budget Estimator

The estimate uses $65 for food per guest per night and $145 for transit per guest. Lodging is shared.

<Card variant="default">
  <Row justify="between" align="baseline">
    <Col>
      <Text variant="caption" color="secondary">Estimated Total</Text>
      <Text variant="number-lg" weight="bold" tabularNums={true}>{"$" + String(total.value)}</Text>
      <Text variant="caption" color="secondary">{"$" + String(perPerson.value) + " per person"}</Text>
    </Col>
    <Badge color="secondary" variant="soft" pill={true}>{String(travelers.value) + " guests · " + String(nights.value) + " nights"}</Badge>
  </Row>
  <Divider />
  <Col>
    <Row justify="between" align="center">
      <Text variant="caption" weight="medium">Travelers</Text>
      <Text variant="number-sm" tabularNums={true}>{String(travelers.value)}</Text>
    </Row>
    <Slider min={1} max={6} step={1} value={travelers.value} marks={[1, 2, 4, 6]} onChange={(v) => travelers.set(v)} />
  </Col>
  <Col>
    <Row justify="between" align="center">
      <Text variant="caption" weight="medium">Nights</Text>
      <Text variant="number-sm" tabularNums={true}>{String(nights.value) + " nights"}</Text>
    </Row>
    <Slider min={1} max={7} step={1} value={nights.value} marks={[1, 3, 5, 7]} onChange={(v) => nights.set(v)} />
  </Col>
  <Col>
    <Row justify="between" align="center">
      <Text variant="caption" weight="medium">Nightly Rate</Text>
      <Text variant="number-sm" tabularNums={true}>{"$" + String(nightlyRate.value)}</Text>
    </Row>
    <Slider min={100} max={450} step={10} value={nightlyRate.value} marks={["$100", "$220", "$340", "$450"]} onChange={(v) => nightlyRate.set(v)} />
  </Col>
</Card>

<Table
  columns={[
    { key: "category", label: "Category" },
    { key: "basis", label: "Basis" },
    { key: "amount", label: "Subtotal", align: "end" },
  ]}
  rows={[
    { category: "Lodging", basis: String(nights.value) + " nights × $" + String(nightlyRate.value), amount: "$" + String(lodging.value) },
    { category: "Dining", basis: String(travelers.value) + " × " + String(nights.value) + "d × $65", amount: "$" + String(dining.value) },
    { category: "Transit & Rail", basis: String(travelers.value) + " travelers × $145", amount: "$" + String(transit.value) },
  ]}
/>

<Chart
  xAxis="category"
  showValues={true}
  data={[
    { category: "Lodging", amount: lodging.value },
    { category: "Dining", amount: dining.value },
    { category: "Transit", amount: transit.value },
  ]}
  series={[{ type: "bar", dataKey: "amount", label: "USD" }]}
/>

<FollowUp value="Plan a 2-leg flight from San Francisco to Kyoto with a map" />
`,
  },

  itinerary: {
    status: "Assembling 2-leg itinerary & walking route...",
    demoTools: [
      {
        name: "search_places",
        startSummary: "Looking up Kyoto Higashiyama landmarks",
        endSummary: "4 WGS84 coordinates found",
        ok: true,
      },
    ],
    componentResults: {
      f1: {
        status: "resolved",
        state: { id: "f1", route: "SFO -> NRT -> KIX", price: 890 },
        meta: {
          carrierName: "ANA · All Nippon Airways",
          segments: [
            {
              mode: "flight",
              from: { name: "San Francisco (SFO)", time: "12:15", date: "Oct 12" },
              to: { name: "Tokyo Narita (NRT)", time: "15:25", date: "Oct 13", dayOffset: 1 },
              duration: "11h 10m",
              tag: "outbound",
              details: "NH 7 · Boeing 777 · Economy",
            },
            {
              mode: "flight",
              from: { name: "Tokyo Narita (NRT)", time: "17:40", date: "Oct 13" },
              to: { name: "Osaka Kansai (KIX)", time: "19:10", date: "Oct 13" },
              duration: "1h 30m",
              tag: "transfer",
              details: "NH 2179 · Baggage checked through",
            },
          ],
          bookingDetails: ["2×23kg checked bags · Free seat selection"],
          price: { amount: 890, currency: "$", subtext: "Estimated round-trip fare" },
          action: {
            label: "Estimate trip budget",
            message: "Build an interactive weekend trip budget estimator with sliders",
          },
        },
      },
    },
    mdx: `## San Francisco to Kyoto · 2-Leg Itinerary

Arrive in Japan the next day. The second flight lands at Kansai, so allow for the onward transfer to Kyoto. This sample fare and timetable are illustrative.

<TransportCard id="f1" />

<Timeline
  title="Day 1 · Higashiyama Walking Loop"
  subtitle="A flexible first morning after arrival"
  items={[
    {
      time: "08:00",
      title: "Kiyomizu-dera Terrace",
      description: "Arrive right after gates open for clear valley light along Sannenzaka.",
      tags: ["90 min", "Early entry"],
    },
    {
      time: "10:15",
      title: "Ninenzaka Coffee Pause",
      description: "Quiet cedar-lined side lanes with hand-poured roast.",
      tags: ["45 min"],
    },
    {
      time: "12:00",
      title: "Nanzen-ji & Philosopher's Path",
      description: "Brick aqueduct courtyard and canal-side cedar stroll.",
      tags: ["2 hrs", "Flat walk"],
    },
    {
      time: "17:30",
      title: "Pontocho Alley Dinner",
      description: "Seasonal obanzai plates overlooking the Kamo River.",
      tags: ["Reserve ahead"],
    },
  ]}
/>

<Map
  crs="wgs84"
  center={[35.0045, 135.7805]}
  zoom={13}
  markers={[
    { id: "kiyomizu", lat: 34.9949, lng: 135.7850, title: "Kiyomizu-dera", subtitle: "08:00 Start" },
    { id: "ninenzaka", lat: 34.9977, lng: 135.7807, title: "Ninenzaka", subtitle: "10:15 Coffee" },
    { id: "nanzenji", lat: 35.0112, lng: 135.7936, title: "Nanzen-ji", subtitle: "12:00 Canal" },
    { id: "pontocho", lat: 35.0063, lng: 135.7711, title: "Pontocho", subtitle: "17:30 Dinner" },
  ]}
  routes={[
    {
      mode: "walking",
      points: [
        [34.9949, 135.7850],
        [34.9977, 135.7807],
        [35.0112, 135.7936],
        [35.0063, 135.7711],
      ],
    },
  ]}
/>

<FollowUp value="Build an interactive weekend trip budget estimator with sliders" />
`,
  },

  products: {
    status: "Comparing the three studio options…",
    demoTools: [{name: "search_images", startSummary: "Opening the sample catalog", endSummary: "Three illustrative photos", ok:true}],
    componentResults: {
      "prod-lamp": {
        status: "resolved",
        state: { title: "Brass reading lamp" },
        meta: {
          subtitle: "2700 K · Rotary dimmer",
          image: { src: "https://gallery.intelligent-ui.local/media/brass-lamp", alt: "An open book under a brass shade" },
          price: { amount: 189, currency: "$", original: 239, subtext: "Shipping included" },
        },
      },
      "prod-phones": {
        status:"resolved", state:{title:"Open-back headphones"},
        meta:{
          subtitle:"Let sound escape", renderAs:"leading",
          image:{src:"https://gallery.intelligent-ui.local/media/headset",alt:"Silver grilles on dark velour ear pads"},
          price:{amount:279,currency:"$"}
        },
      },
      "prod-brewer": {
        status:"resolved", state:{title:"Espresso machine"},
        meta:{
          subtitle:"24 cm wide", renderAs:"leading",
          image:{src:"https://gallery.intelligent-ui.local/media/espresso",alt:"Single-cup machine on a narrow counter"},
          price:{amount:349,currency:"$"}
        },
      },
    },
    mdx: `## Choose the reading lamp

You read most evenings. The shade directs light onto the page, and the lamp leaves **$111** of your $300 budget.

<ProductCard id="prod-lamp" />

### Two alternatives

<Carousel>
  <ProductCard id="prod-phones" />
  <ProductCard id="prod-brewer" />
</Carousel>

The headphones leave $21 but leak sound into the room. The espresso machine is $49 over budget.

<FollowUp value="See the lamp in daylight and after dark" />`,
  },

  lightStudy: {
    status:"Opening the light study…",
    mdx:`export const scene = signal("day");

## Watch the shadow of the cup

<Tabs value={scene.value} options={[{value:"day",label:"Daylight"},{value:"night",label:"After dark"}]} onChange={s=>scene.set(s)} />

<Image src={scene.value==="day"?"https://gallery.intelligent-ui.local/media/day-lamp":"https://gallery.intelligent-ui.local/media/brass-lamp"} alt="One lamp, a cup of tea and an open book" aspectRatio={16/9} />

<Text variant="caption" color="secondary">{scene.value==="day"?"The cup casts a long shadow to the right.":"The pool of light falls on the open book."}</Text>`,
  },

  weather: {
    status: "Checking the four-day outlook…",
    demoTools: [
      {
        name: "get_weather",
        startSummary: "Fetching weather for San Francisco",
        endSummary: "San Francisco: 18°C Partly Cloudy",
        ok: true,
      },
    ],
    componentResults: {
      w1: {
        status: "resolved",
        state: {
          ok: true,
          id: "w1",
          city: "San Francisco",
          date: "4-Day Outlook",
          condition: "Partly Cloudy",
          temp: "18°C",
          tempRange: "12° – 19°C",
        },
        meta: {
          city: "San Francisco",
          date: "4-Day Outlook",
          condition: "Partly Cloudy",
          temp: "18°C",
          tempRange: "12° – 19°C",
          humidity: "Humidity 64%",
          wind: "NW 14 km/h",
          tip: "Clear midday sun along the bay; carry a light windproof layer after 17:00.",
          daily: [
            { day: "Thu", condition: "Partly Cloudy", low: 12, high: 18, rainProb: "10%" },
            { day: "Fri", condition: "Clear", low: 13, high: 20, rainProb: "5%" },
            { day: "Sat", condition: "Morning Fog", low: 11, high: 17, rainProb: "15%" },
            { day: "Sun", condition: "Sunny", low: 12, high: 19, rainProb: "5%" },
          ],
        },
      },
    },
    mdx: `## Friday looks best for a walk

Friday has the warmest afternoon in this sample outlook, with a high of **20°C**. Sunday is the weekend choice if you want to avoid Saturday morning fog.

<WeatherCard id="w1" />

For a late return, bring a light layer for the wind.`,
  },
};

export function matchDemoScenario(messages) {
  const lastUser = [...(Array.isArray(messages) ? messages : [])]
    .reverse()
    .find((m) => m && m.role === "user" && typeof m.content === "string");
  const prompt = (lastUser?.content ?? "").trim();
  const lower = prompt.toLowerCase();
  const exact = STARTER_PROMPTS.find(starter=>starter.prompt===prompt);
  if (exact) return DEMO_SCENARIOS[exact.id];
  if (lower.includes("lamp in daylight")) return DEMO_SCENARIOS.lightStudy;
  for (const [pattern,id] of [
    [/清单|随身|出发前/,"packing"],[/客房|住几晚|湖景|酒店/,"rooms"],[/开会|拖堂|会后|评审/,"agenda"],
    [/汤面|两个人吃|晚餐/,"supper"],[/杯影|灯光|白天和晚上/,"study"],[/入金|账户|收益/,"flows"],
  ]) if(pattern.test(prompt))return DEMO_SCENARIOS[id];

  if (/(budget|slider|calc|estimat|cost|split|预算|滑块|计算|试算)/i.test(lower)) {
    return DEMO_SCENARIOS.budget;
  }
  if (/(flight|train|rail|itinerary|kyoto|tokyo|map|timeline|route|trip|航班|高铁|行程|地图|路线|京都)/i.test(lower)) {
    return DEMO_SCENARIOS.itinerary;
  }
  if (/(weather|forecast|chart|trend|spend|coffee|天气|图表|趋势)/i.test(lower)) {
    return DEMO_SCENARIOS.weather;
  }
  if (/(product|studio|lamp|chair|camera|espresso|compare|shop|hotel|商品|对比|推荐|酒店|台灯)/i.test(lower)) {
    return DEMO_SCENARIOS.products;
  }

  const safePrompt = prompt.replace(/[`<>{}"]/g, "").slice(0, 80) || "Generative UI Walkthrough";
  return {
    status: "Composing interactive demo overview...",
    demoTools: [
      {
        name: "search_wikipedia",
        startSummary: `Reading background on "${safePrompt.slice(0, 32)}"`,
        endSummary: "Overview context ready",
        ok: true,
      },
    ],
    mdx: `## ${safePrompt}

Running in **Zero-Key Demo Mode** — this response streamed chunk-by-chunk through \`@intelligent-ui/compiler\` into a native \`UIProgramPayload\`. Connect any Chat Completions API key in Settings (or \`LLM_API_KEY\` in \`examples/chat-agent/.env\`) for live LLM generation.

<Timeline
  title="What Happens Under the Hood"
  items={[
    { step: "1", title: "Restricted MDX Stream", description: "Assistant prose and semantic primitives stream without outer code fences." },
    { step: "2", title: "Unified Sandbox Diff", description: "Server-compiled Tier-2 host components stream into the singleton sandbox with incremental PatchOp diffs (~150 ms ticks)." },
    { step: "3", title: "Native & Web Rendering", description: "SwiftUI and @intelligent-ui/web replay the same virtual tree with adaptive Light & Dark tokens." },
  ]}
/>

<FollowUp value="Build an interactive weekend trip budget estimator with sliders" />
<FollowUp value="Plan a 2-leg flight from San Francisco to Kyoto with a map" />
<FollowUp value="Compare curated minimalist studio products" />
<FollowUp value="Show San Francisco weather forecast and spend chart" />`,
  };
}

/**
 * Splits MDX into realistic streaming chunks (~18 chunks) so progressive
 * `ui_program` compilation is visibly smooth over ~1.4 seconds.
 */
export function chunkMdxForStreaming(mdx) {
  const lines = mdx.split("\n");
  const chunks = [];
  const targetChunkCount = 16;
  const linesPerChunk = Math.max(1, Math.ceil(lines.length / targetChunkCount));
  for (let i = 0; i < lines.length; i += linesPerChunk) {
    const slice = lines.slice(i, i + linesPerChunk).join("\n");
    chunks.push(i + linesPerChunk < lines.length ? slice + "\n" : slice);
  }
  return chunks;
}
