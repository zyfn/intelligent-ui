import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compileMdx, DEFAULT_PROMPT_EXAMPLES, generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { AGENT_COMPOSITES, AGENT_MACRO_NAMES } from "../composites.mjs";
import { DEMO_SCENARIOS } from "../demo-scenarios.mjs";
import { adaptFlyaiResult, createFlyaiExecutor, flyaiCommandArguments } from "../flyai-tools.mjs";
import { formatFriendlyModelLabel, loadModelCatalog, resolveModelExecution } from "../model-catalog.mjs";
import { CHAT_AGENT_EXAMPLES, SYSTEM_PROMPT } from "../prompt.mjs";
import { createAgentServer, unwrapMdxFences } from "../server.mjs";
import { SessionStore } from "../session-store.mjs";
import {
  AGENT_TOOL_COUNT,
  AGENT_TOOL_DEFINITIONS,
  PUBLIC_TOOL_USER_AGENT,
  executeAgentTool,
  formatOpenMeteoForecast,
} from "../tools.mjs";

function parseSse(raw) {
  return raw
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));
}

function renderPayloadToStore(payload) {
  const host = createSandboxHost({ maxContexts: 1 });
  const step = host.mount(payload.programId, payload.code, payload.constants, payload.asyncData);
  host.unmount(payload.programId);
  assert.equal(step.error, undefined, `Sandbox mount failed for ${payload.programId}: ${step.error?.message}`);
  const store = new VirtualNodeStore();
  store.apply(step.ops, payload.generation ?? 1);
  return { store, ops: step.ops };
}

test("all 5 agent composite macros and all 4 demo scenarios compile cleanly", () => {
  assert.deepEqual(AGENT_MACRO_NAMES, [
    "Price",
    "ProductCard",
    "TransportCard",
    "WeatherCard",
    "FollowUpBar",
  ]);

  for (const [key, scenario] of Object.entries(DEMO_SCENARIOS)) {
    const demoConstants = scenario.toolEnvelope?._meta?.byId
      ? { __byId: scenario.toolEnvelope._meta.byId }
      : undefined;
    const { payload } = compileMdx(scenario.mdx, {
      programId: `demo-${key}`,
      generation: 1,
      fallbackMarkdown: scenario.mdx,
      ...(demoConstants ? { constants: demoConstants } : {}),
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
    });
    assert.equal(payload.version, 1);
    assert.ok(typeof payload.code === "string" && payload.code.length > 0);
    assert.ok(payload.fallbackMarkdown.length > 20);
  }

  // Every built-in generic example AND chat-agent domain example must compile cleanly & render with zero anomalies
  const fullPrompt = generateSystemPromptSchema({ registeredComposites: AGENT_COMPOSITES });
  for (const ex of DEFAULT_PROMPT_EXAMPLES) {
    assert.ok(fullPrompt.includes(ex.userPrompt), `Expected generic example ${ex.id} in default schema prompt`);
    const compiledEx = compileMdx(ex.idealMdx, {
      programId: `prompt-example-${ex.id}`,
      generation: 1,
      fallbackMarkdown: ex.idealMdx,
      stripDisallowedProps: true,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
    });
    assert.ok(compiledEx.payload.code.length > 0);
  }
  for (const ex of CHAT_AGENT_EXAMPLES) {
    assert.ok(SYSTEM_PROMPT.includes(ex.userPrompt), `Expected agent example ${ex.id} in SYSTEM_PROMPT`);
    const compiledEx = compileMdx(ex.idealMdx, {
      programId: `agent-example-${ex.id}`,
      generation: 1,
      fallbackMarkdown: ex.idealMdx,
      ...(ex.sampleConstants ? { constants: ex.sampleConstants } : {}),
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
    });
    assert.ok(compiledEx.payload.code.length > 0);
  }
});

test("model catalog and 4 public tools enforce clean provider-agnostic contracts", async () => {
  const demoCatalog = loadModelCatalog({});
  assert.equal(demoCatalog.defaultModelId, "demo-stream");
  assert.equal(demoCatalog.models.length, 4);
  assert.equal(resolveModelExecution(demoCatalog, { modelId: "demo-stream" }).mode, "demo");
  const ollamaExec = resolveModelExecution(demoCatalog, { modelId: "local-ollama" });
  assert.equal(ollamaExec.ok, true);
  assert.equal(ollamaExec.mode, "live");
  assert.equal(ollamaExec.baseUrl, "http://127.0.0.1:11434/v1");
  const unconfiguredLive = resolveModelExecution(demoCatalog, { modelId: "deepseek-chat" });
  assert.equal(unconfiguredLive.ok, false);

  const liveCatalog = loadModelCatalog({
    LLM_API_KEY: "test-ephemeral-key",
    LLM_BASE_URL: "https://api.deepseek.com/v1",
    LLM_MODEL: "deepseek/deepseek-v3-chat-2025",
  });
  assert.equal(liveCatalog.defaultModelId, "llm-default");
  assert.equal(liveCatalog.models.find((m) => m.id === "llm-default")?.label, "DeepSeek V3");
  assert.equal(liveCatalog.models.find((m) => m.id === "demo-stream")?.label, "Demo");
  assert.equal(formatFriendlyModelLabel("gpt-4o-mini"), "GPT-4o Mini");
  assert.equal(resolveModelExecution(liveCatalog, {}).mode, "live");

  assert.equal(AGENT_TOOL_COUNT, 4);
  assert.deepEqual(
    AGENT_TOOL_DEFINITIONS.map((t) => t.function.name),
    ["get_weather", "search_places", "search_images", "search_wikipedia"]
  );
  assert.equal((await executeAgentTool("get_weather", {})).ok, false);
  assert.equal((await executeAgentTool("search_places", {})).ok, false);
  assert.equal((await executeAgentTool("search_images", {})).ok, false);
  assert.equal((await executeAgentTool("search_wikipedia", {})).ok, false);
  assert.equal((await executeAgentTool("unknown_tool", {})).ok, false);
});

test("FlyAI tools map allowlisted CLI flags, normalize results, and stay inactive without FLYAI_API_KEY", async () => {
  // 1. Flag allowlist & camelCase -> kebab-case mapping
  assert.deepEqual(
    flyaiCommandArguments("search_hotels", {
      destName: "Kyoto",
      checkInDate: "2026-10-12",
      maxPrice: 0,
      ignoredInjectedField: "drop-me",
    }),
    ["search-hotel", "--dest-name", "Kyoto", "--check-in-date", "2026-10-12", "--max-price", "0"]
  );
  assert.deepEqual(
    flyaiCommandArguments("search_domestic_train", {
      origin: "Shanghai",
      destination: "Beijing",
      journeyType: 1,
    }),
    ["search-train", "--origin", "Shanghai", "--destination", "Beijing", "--journey-type", "1"]
  );
  assert.throws(() => flyaiCommandArguments("unknown_cmd", {}));

  // 2. Result adapter projections (hotel, POI, flight, explicit empty envelope, error status)
  const hotelAdapted = adaptFlyaiResult("search_hotels", {
    status: 0,
    data: {
      itemList: [
        {
          shId: "h1",
          name: "Kyoto Garden Inn",
          price: 680,
          mainPic: "https://img.example.com/hotel.jpg",
          detailUrl: "https://book.example.com/hotel",
          internalCommission: 99,
        },
      ],
    },
  });
  assert.equal(hotelAdapted.ok, true);
  assert.equal(hotelAdapted.data.itemList[0].imageUrl, "https://img.example.com/hotel.jpg");
  assert.equal(hotelAdapted.data.itemList[0].bookingUrl, "https://book.example.com/hotel");
  assert.equal(hotelAdapted.data.itemList[0].internalCommission, undefined);

  const flightAdapted = adaptFlyaiResult("search_flight", {
    status: 0,
    data: {
      itemList: [
        {
          ticketPrice: 890,
          totalDuration: 150,
          jumpUrl: "https://book.example.com/flight",
          tags: ["Direct"],
          journeys: [
            {
              journeyType: 1,
              totalDuration: 150,
              segments: [{ marketingTransportNo: "MU5101", depCityName: "SHA", arrCityName: "PEK" }],
            },
          ],
        },
      ],
    },
  });
  assert.equal(flightAdapted.data.itemList[0].price, 890);
  assert.equal(flightAdapted.data.itemList[0].journeys[0].segments[0].marketingTransportNo, "MU5101");

  const emptyAdapted = adaptFlyaiResult("search_poi", { status: 0, data: null, message: "empty" });
  assert.deepEqual(emptyAdapted.data.itemList, []);
  assert.throws(() => adaptFlyaiResult("search_hotels", { status: 1, message: "quota exceeded" }));

  // 3. Gracefully inactive when FLYAI_API_KEY is unset; enabled when configured
  const inactive = createFlyaiExecutor({});
  assert.equal(inactive.enabled, false);
  assert.deepEqual(inactive.toolNames, []);
  assert.equal((await inactive.execute("flyai_search_hotels", { destName: "Kyoto" })).ok, false);

  const active = createFlyaiExecutor({ FLYAI_API_KEY: "test-ephemeral-flyai-key", FLYAI_TIMEOUT_MS: "15000" });
  assert.equal(active.enabled, true);
  assert.deepEqual(active.toolNames, [
    "flyai_search_poi",
    "flyai_search_hotels",
    "flyai_search_flight",
    "flyai_search_domestic_train",
  ]);

  const { buildHealth } = createAgentServer({
    skipDotEnv: true,
    env: { FLYAI_API_KEY: "test-ephemeral-flyai-key" },
  });
  const liveToolsHealth = buildHealth();
  assert.equal(liveToolsHealth.toolCount, 8);
  assert.ok(liveToolsHealth.tools.includes("flyai_search_hotels"));
  assert.ok(liveToolsHealth.tools.includes("get_weather"));
});

test("regression guards: inline jsx unwrapping, WeatherCard single degree, RadioGroup direction tolerance, and 7-day weather", () => {
  // 1. Inline ```jsx interactive blocks unwrapped while genuine Python/JS snippets stay fenced
  const mixed = [
    "## Coffee Brew Calculator",
    "",
    "```jsx",
    "export const roast = signal(\"medium\");",
    "export const dose = signal(18);",
    "```",
    "",
    "```jsx",
    "<Card variant=\"default\">",
    "  <RadioGroup direction=\"horizontal\" options={[{ value: \"light\", label: \"Light\" }, { value: \"medium\", label: \"Medium\" }]} value={roast.value} onChange={(v) => roast.set(v)} />",
    "  <Slider min={10} max={30} step={1} value={dose.value} onChange={(v) => dose.set(v)} />",
    "</Card>",
    "```",
    "",
    "```python",
    "def brew_water(dose, ratio=15):",
    "    return dose * ratio",
    "```",
    "",
    "```js",
    "const ratio = 15;",
    "console.log(ratio * 18);",
    "```",
  ].join("\n");

  const unwrapped = unwrapMdxFences(mixed);
  assert.ok(unwrapped.includes("export const roast = signal(\"medium\");"));
  assert.ok(!unwrapped.includes("```jsx"));
  assert.ok(unwrapped.includes("```python\ndef brew_water(dose, ratio=15):"));
  assert.ok(unwrapped.includes("```js\nconst ratio = 15;"));

  const compiled = compileMdx(unwrapped, {
    programId: "coffee-inline-unwrapped",
    generation: 1,
    fallbackMarkdown: unwrapped,
    composites: AGENT_COMPOSITES,
    stripDisallowedProps: true,
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  assert.ok(compiled.payload.code.includes('"row"'));
  assert.ok(compiled.diagnostics?.some((d) => d.code === "NORMALIZED_PROP_VALUE"));

  // 2. WeatherCard never produces double degree symbols ("0°C°" / "3°C°" / "22°°")
  const weatherMdx = `
<WeatherCard
  city="Kyoto"
  condition="Clear"
  temp="0°C"
  daily={[
    { day: "Mon", condition: "Clear", low: "0°C", high: "9°C" },
    { day: "Tue", condition: "Sunny", low: 2, high: 11 },
    { day: "Wed", condition: "Cloudy", low: "3°", high: "12°" },
  ]}
/>
`;
  const weatherCompiled = compileMdx(weatherMdx, {
    programId: "weather-degree-guard",
    generation: 1,
    fallbackMarkdown: "weather",
    composites: AGENT_COMPOSITES,
    stripDisallowedProps: true,
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  const { store: standaloneWeatherStore, ops: weatherOps } = renderPayloadToStore(weatherCompiled.payload);
  const weatherText = JSON.stringify(weatherOps);
  assert.ok(weatherText.includes("0°C"));
  assert.ok(!weatherText.includes("°C°"), `Double degree detected in WeatherCard ops: ${weatherText}`);
  assert.ok(!weatherText.includes("°°"), `Double degree detected in WeatherCard ops: ${weatherText}`);

  // 3. Open-Meteo 7-day forecast formatting & compliant Wikimedia User-Agent
  assert.ok(PUBLIC_TOOL_USER_AGENT.includes("IntelligentUI-ChatAgent/1.0"));
  const formatted = formatOpenMeteoForecast(
    { name: "Kyoto", country: "Japan", latitude: 35.01, longitude: 135.76 },
    {
      current: { temperature_2m: 3.2, relative_humidity_2m: 62, wind_speed_10m: 8.4, weather_code: 0 },
      hourly: {
        time: Array.from({ length: 24 }, (_, h) => `2026-12-28T${String(h).padStart(2, "0")}:00`),
        temperature_2m: Array.from({ length: 24 }, (_, h) => 2 + (h % 10)),
        weather_code: Array.from({ length: 24 }, (_, h) => (h >= 15 ? 61 : 0)),
        precipitation_probability: Array.from({ length: 24 }, (_, h) => (h >= 15 ? 55 : 5)),
      },
      daily: {
        time: ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02", "2027-01-03"],
        weather_code: [0, 1, 2, 3, 61, 1, 0],
        temperature_2m_min: [0, 1, 2, 1, 3, 1, 0],
        temperature_2m_max: [9, 10, 11, 8, 9, 10, 11],
        precipitation_probability_max: [5, 10, 20, 30, 70, 15, 5],
      },
    }
  );
  assert.equal(formatted.ok, true);
  assert.equal(formatted.daily.length, 7);
  assert.equal(formatted.daily[0].day, "2026-12-28");
  assert.equal(formatted.daily[6].day, "2027-01-03");
  assert.equal(formatted.hourly.length, 8);
  assert.equal(formatted.hourly[0].time, "00:00");
  assert.equal(formatted.hourly[5].time, "15:00");
  assert.equal(formatted.hourly[5].rainProb, "55%");

  // 3b. Same-day hourly WeatherCard renders elevated Card(variant="default") + scrollable hourly strip and no redundant chart
  const hourlyWeather = compileMdx(
    `<WeatherCard city="Tokyo" date="Today" condition="Clear" temp="10°C" hourly={[{ time: "09:00", condition: "Clear", temp: 6, rainProb: "5%" }, { time: "12:00", condition: "Partly Cloudy", temp: 10, rainProb: "15%" }, { time: "15:00", condition: "Light Rain", temp: 9, rainProb: "60%" }]} />`,
    {
      programId: "hourly-weather-card",
      generation: 1,
      fallbackMarkdown: "Tokyo hourly",
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: true,
    }
  );
  const { store: hourlyStore, ops: hourlyOps } = renderPayloadToStore(hourlyWeather.payload);
  const weatherCards = hourlyStore.findElementsByType("card");
  assert.equal(weatherCards.length, 1);
  assert.equal(weatherCards[0].props.variant, "default", "WeatherCard must use elevated Card(variant='default') for crisp contrast inside tinted chat bubbles");
  assert.ok(hourlyStore.findElementsByType("row").some((r) => r.props.scrollable === true));
  assert.equal(hourlyStore.findElementsByType("chart").length, 0, "WeatherCard should not duplicate strip data in a bottom chart");
  const hourlyOpsJson = JSON.stringify(hourlyOps);
  assert.ok(hourlyOpsJson.includes("60%") && !hourlyOpsJson.includes("15%"), "Rain probability should show only when >= 20%");

  // 3c. Single-day messy WeatherCard suppresses orphan 1-tile strip, rounds decimals, and deduplicates temperature/0%-rain text
  const singleDayWeather = compileMdx(
    `<WeatherCard
      city="大理"
      date="2026-12-29"
      condition="气温 6.1–12.6°C，降水概率 0%"
      temp="6.1–12.6°C"
      tempRange="6.1–12.6°C"
      daily={[{ day: "2026-12-29", condition: "多云", low: 6.1, high: 12.6, rainProb: "0%" }]}
    />`,
    {
      programId: "single-day-weather-hygiene",
      generation: 1,
      fallbackMarkdown: "Dali weather",
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: true,
    }
  );
  const { store: singleDayStore, ops: singleDayOps } = renderPayloadToStore(singleDayWeather.payload);
  const singleDayJson = JSON.stringify(singleDayOps);
  assert.equal(
    singleDayStore.findElementsByType("row").some((r) => r.props.scrollable === true),
    false,
    "Single-day WeatherCard (daily.length === 1) must NOT render an orphan 1-tile scrollable strip"
  );
  assert.ok(singleDayJson.includes("6°–13°C"), `Expected rounded integer range 6°–13°C, got: ${singleDayJson}`);
  assert.ok(!singleDayJson.includes("6.1") && !singleDayJson.includes("12.6"), "WeatherCard must round decimal temperatures to integers");
  assert.ok(!singleDayJson.includes("降水概率 0%"), "WeatherCard must strip noisy 0% rain text");
  assert.ok(singleDayJson.includes("多云"), "WeatherCard must fall back to daily[0].condition when condition only contained redundant temp/rain text");
  assert.ok(singleDayJson.includes("12月29日"), "WeatherCard should format bare ISO dates cleanly for CJK headers");
  assert.equal(
    singleDayJson.split("6°–13°C").length - 1,
    1,
    "Temperature range must appear exactly once, never duplicated in subtitle"
  );

  // 4. Visual craft polish: FollowUpBar hairline ghost rows, pure-ID ProductCard max 3 tags, native Progress Extended primitive
  const polishMdx = `
<ProductCard id="chair-1" />
<Progress value={50} label="Build" />
<FollowUpBar items={["First follow-up", "Second follow-up"]} />
`;
  const polishCompiled = compileMdx(polishMdx, {
    programId: "macro-visual-polish",
    generation: 1,
    fallbackMarkdown: "polish",
    constants: {
      __byId: {
        "chair-1": {
          title: "Studio Chair",
          tags: ["Oak", "Wool", "Handmade", "ExtraTag4", "ExtraTag5"],
          price: { amount: 640 },
        },
      },
    },
    composites: AGENT_COMPOSITES,
    stripDisallowedProps: true,
    validateInitialRender: true,
  });
  const { store: polishStore, ops: polishOps } = renderPayloadToStore(polishCompiled.payload);
  const polishOpsJson = JSON.stringify(polishOps);
  assert.ok(polishOpsJson.includes("Handmade") && !polishOpsJson.includes("ExtraTag4"), "ProductCard should cap tags to <= 3");
  const progressNodes = polishStore.findElementsByType("progress");
  assert.equal(progressNodes.length, 1, "Progress should compile directly as native Extended primitive");
  assert.equal(progressNodes[0]?.props.value, 50);
  assert.equal(progressNodes[0]?.props.label, "Build");
  const followUpButtons = polishStore.findElementsByType("button").filter((b) => b.props.variant === "ghost");
  assert.equal(followUpButtons.length, 2, "FollowUpBar should render 2 hairline ghost buttons");
  assert.equal(followUpButtons[0]?.props.block, true);
  assert.equal(followUpButtons[0]?.props.iconEnd, "arrow-right");
  assert.ok(polishStore.findElementsByType("divider").length >= 1, "FollowUpBar should insert hairline dividers between rows");

  // 5. WeatherCard emits canonical weather icons (incl. 晴到多云 -> cloud-sun), empty fence stripped, & pure-ID TransportCard price/bookingUrl
  const strippedEmptyFence = unwrapMdxFences("```jsx? no\n```\n\nexport const loan = signal(100);\n<Card><Text>{loan.value}</Text></Card>");
  assert.ok(!strippedEmptyFence.includes("```"), `Expected stray empty fence to be stripped: ${strippedEmptyFence}`);

  const defectFixMdx = `
<WeatherCard
  city="Tokyo"
  condition="晴到多云"
  temp="14°C"
  daily={[
    { day: "Tue", condition: "晴", low: 7, high: 15 },
    { day: "Wed", condition: "小雨", low: 8, high: 12, rainProb: "70%" },
    { day: "Thu", condition: "雷阵雨", low: 9, high: 14 },
    { day: "Fri", condition: "大雪", low: -1, high: 2 }
  ]}
/>
<TransportCard id="train-g6" />
<TransportCard id="train-g10" />
`;
  const defectCompiled = compileMdx(defectFixMdx, {
    programId: "defect-fix-regression",
    generation: 1,
    fallbackMarkdown: "defect-fix",
    constants: {
      __byId: {
        "train-g6": {
          segments: [{ mode: "train", from: { name: "上海虹桥", time: "08:00" }, to: { name: "北京南", time: "12:28" }, duration: "4h 28m", tag: "Direct", details: "G6 复兴号 · 二等座" }],
          price: { amount: 662, currency: "¥", subtext: "二等座" },
          bookingUrl: "https://example.org/trains/g6",
        },
        "train-g10": {
          segments: [{ mode: "train", from: { name: "上海虹桥", time: "09:00" }, to: { name: "北京南", time: "13:36" }, duration: "4h 36m", tag: "Direct", details: "G10 · 二等座 ¥553起" }],
          action: { label: "查看车次" },
        },
      },
    },
    composites: AGENT_COMPOSITES,
    stripDisallowedProps: true,
    validateInitialRender: true,
  });
  const { store: defectStore } = renderPayloadToStore(defectCompiled.payload);
  const iconNames = defectStore.findElementsByType("icon").map((ic) => ic.props.name);
  assert.ok(iconNames.includes("cloud-sun"), `Expected cloud-sun header icon for 晴到多云, got: ${iconNames}`);
  assert.ok(iconNames.includes("sun"), `Expected sun daily icon, got: ${iconNames}`);
  assert.ok(iconNames.includes("cloud-rain"), `Expected cloud-rain daily icon, got: ${iconNames}`);
  assert.ok(iconNames.includes("cloud-bolt"), `Expected cloud-bolt daily icon, got: ${iconNames}`);
  assert.ok(iconNames.includes("cloud-snow"), `Expected cloud-snow daily icon, got: ${iconNames}`);
  // Refactored WeatherCard: flush borderless layout + scrollable day strip without duplicate bottom curve
  assert.ok(
    defectStore.findElementsByType("row").some((r) => r.props.scrollable === true),
    "WeatherCard should render horizontal scrollable multi-day Row"
  );
  assert.equal(
    defectStore.findElementsByType("chart").length,
    0,
    "WeatherCard should stay compact without duplicating the day strip as a bottom chart"
  );
  // WeatherCard + 2 TransportCards all emit elevated <Card variant="default"> (3 cards total)
  assert.equal(
    defectStore.findElementsByType("card").filter((c) => c.props.variant !== "clear").length,
    3,
    "WeatherCard and TransportCards emit elevated default Cards"
  );
  assert.equal(
    standaloneWeatherStore.findElementsByType("card").filter((c) => c.props.variant === "default").length,
    1,
    "Standalone WeatherCard emits 1 elevated default Card"
  );
  // TransportCard timing center column must NOT have grow=true so 28pt times never shrink in 3-col split
  const centerSummaryCols = defectStore
    .findElementsByType("col")
    .filter((c) => c.props.align === "center" && c.props.gap === "xs");
  assert.ok(centerSummaryCols.length >= 2, "TransportCard timing summary column should use gap='xs'");
  assert.ok(
    centerSummaryCols.every((c) => c.props.grow !== true),
    "TransportCard timing center column must not set grow=true"
  );
  const defectMd = defectStore.exportMarkdown();
  assert.ok(defectMd.includes("¥662") || defectMd.includes("662"), "TransportCard explicit price must render");
  assert.ok(defectMd.includes("¥553") || defectMd.includes("553"), "TransportCard defensive details fare fallback must render");
  const bookingBtns = defectStore.findElementsByType("button").filter((b) => b.props.label === "查看预订");
  assert.equal(bookingBtns.length, 1, "TransportCard bookingUrl shorthand should emit booking CTA");
  const ctaBtns = defectStore.findElementsByType("button").filter((b) => b.props.label === "查看车次");
  assert.equal(ctaBtns.length, 1, "TransportCard action with label only should still emit CTA button");
  const dashedDividers = defectStore.findElementsByType("divider").filter((d) => d.props.variant === "dashed");
  assert.ok(dashedDividers.length >= 6, "TransportCard should emit dashed route tracks and perforated stub footer dividers");
  const trainIcons = defectStore.findElementsByType("icon").filter((ic) => ic.props.name === "train" && ic.props.color === "success");
  assert.equal(trainIcons.length, 2, "TransportCard train icon should use theme success tint");
});

test("full-stack REST/SSE sessions, tool events, disk reload persistence, abort handling, and playground", async (t) => {
  const sessionsDir = await mkdtemp(join(tmpdir(), "iuichat-sessions-"));
  const { server, ready } = createAgentServer({
    skipDotEnv: true,
    env: { LLM_API_KEY: "", LLM_BASE_URL: "", LLM_MODEL: "" },
    sessionsDir,
    demoChunkDelayMs: 20,
    throttleMs: 25,
  });
  await ready;

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  const base = `http://127.0.0.1:${addr.port}`;
  t.after(async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(() => resolve()));
    await rm(sessionsDir, { recursive: true, force: true });
  });

  // 1. Health & Models (both IUIChat & IUIGallery fields)
  const health = await (await fetch(`${base}/api/health`)).json();
  assert.equal(health.ok, true);
  assert.equal(health.mode, "demo");
  assert.equal(health.model, "demo-stream");
  assert.equal(health.baseUrl, "");
  assert.equal(health.defaultModelId, "demo-stream");
  assert.equal(health.modelCount, 4);
  assert.equal(health.toolCount, 4);
  assert.deepEqual(health.tools, ["get_weather", "search_places", "search_images", "search_wikipedia"]);
  assert.equal(health.sessionsCount, 0);
  assert.deepEqual(health.macros, AGENT_MACRO_NAMES);

  const modelsRes = await (await fetch(`${base}/api/models`)).json();
  assert.equal(modelsRes.defaultModelId, "demo-stream");
  assert.equal(modelsRes.models.length, 4);

  // 2. Web Playground HTML & SVG security
  const htmlRes = await fetch(`${base}/`);
  assert.equal(htmlRes.status, 200);
  const htmlText = await htmlRes.text();
  assert.ok(htmlText.includes("What can I help with?"));

  const mediaRes = await fetch(`${base}/media/lamp-top.svg`);
  assert.equal(mediaRes.status, 200);
  assert.match(mediaRes.headers.get("content-type") || "", /image\/svg\+xml/);

  const xssMediaRes = await fetch(`${base}/media/${encodeURIComponent("<script>alert(1)</script>")}`);
  assert.equal(xssMediaRes.status, 200);
  const xssSvg = await xssMediaRes.text();
  assert.ok(!xssSvg.includes("<script>"), "SVG media endpoint must never reflect unescaped tags");

  // 3. Create Session + Stream Multi-Leg Flight + Tool Pills
  const created = await (await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelId: "demo-stream" }),
  })).json();
  const sessionId = created.session.id;
  assert.ok(sessionId);

  const msgRes = await fetch(`${base}/api/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "Plan a 2-leg flight from San Francisco to Kyoto with a map" }),
  });
  assert.equal(msgRes.status, 200);
  assert.match(msgRes.headers.get("content-type") || "", /text\/event-stream/);
  const events = parseSse(await msgRes.text());
  assert.equal(events[0].type, "session");
  assert.ok(events.some((e) => e.type === "tool_start" && e.name === "search_places"));
  assert.ok(events.some((e) => e.type === "tool_end" && e.name === "search_places" && e.ok === true));

  const uiEvents = events.filter((e) => e.type === "ui_program");
  assert.ok(uiEvents.length >= 2, `Expected progressive + final ui_program events, got ${uiEvents.length}`);
  for (let i = 1; i < uiEvents.length; i++) {
    assert.ok(uiEvents[i].uiProgram.generation > uiEvents[i - 1].uiProgram.generation);
  }
  const doneEv = events.find((e) => e.type === "done");
  assert.equal(doneEv?.sessionId, sessionId);
  assert.equal(doneEv?.mode, "demo");
  assert.ok(typeof doneEv?.uiProgram?.code === "string" && doneEv.uiProgram.code.length > 0);
  assert.equal(doneEv?.toolEvents?.length, 1);

  // 4. Verify Session List, Detail, and Cold Disk Reload Persistence
  const listRes = await (await fetch(`${base}/api/sessions`)).json();
  assert.equal(listRes.sessions.length, 1);
  assert.equal(listRes.sessions[0].id, sessionId);
  assert.equal(listRes.sessions[0].messageCount, 2);
  assert.ok(listRes.sessions[0].title.includes("Plan a 2-leg flight"));

  const detailRes = await (await fetch(`${base}/api/sessions/${sessionId}`)).json();
  assert.equal(detailRes.session.messages.length, 2);
  assert.ok(typeof detailRes.session.messages[1].uiProgram.code === "string" && detailRes.session.messages[1].uiProgram.code.length > 0);
  assert.equal(detailRes.session.messages[1].toolEvents[0].name, "search_places");

  const reloadedStore = new SessionStore(sessionsDir);
  await reloadedStore.load();
  const reloadedSession = reloadedStore.get(sessionId);
  assert.ok(reloadedSession);
  assert.deepEqual(reloadedSession.messages[1].uiProgram, doneEv.uiProgram);
  assert.deepEqual(reloadedSession.messages[1].toolEvents, doneEv.toolEvents);

  // 5. Client Disconnect / Stop Generating persists partial output cleanly
  const stopSession = (await (await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ modelId: "demo-stream" }),
  })).json()).session;
  const abortController = new AbortController();
  const abortRes = await fetch(`${base}/api/sessions/${stopSession.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ content: "Compare curated minimalist studio products" }),
    signal: abortController.signal,
  });
  const reader = abortRes.body.getReader();
  let seenChunks = 0;
  try {
    while (seenChunks < 4) {
      const { done } = await reader.read();
      if (done) break;
      seenChunks++;
    }
    abortController.abort();
    await reader.cancel().catch(() => {});
  } catch {}
  await new Promise((r) => setTimeout(r, 120));
  const afterAbort = await (await fetch(`${base}/api/sessions/${stopSession.id}`)).json();
  assert.ok(afterAbort.session.messages.length >= 1);

  // 6. Delete Session
  const delRes = await (await fetch(`${base}/api/sessions/${stopSession.id}`, { method: "DELETE" })).json();
  assert.deepEqual(delRes, { ok: true, id: stopSession.id });
  assert.equal((await fetch(`${base}/api/sessions/${stopSession.id}`)).status, 404);

  // 7. Backward-compatible stateless POST /api/chat + /api/render-html interactive slider callback
  const budgetRes = await fetch(`${base}/api/chat`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      messages: [{ role: "user", content: "Build an interactive weekend trip budget estimator with sliders" }],
    }),
  });
  const budgetEvents = parseSse(await budgetRes.text());
  const budgetDone = budgetEvents.find((e) => e.type === "done");
  assert.ok(typeof budgetDone?.uiProgram?.code === "string" && budgetDone.uiProgram.code.length > 0);

  const initialRender = await (await fetch(`${base}/api/render-html`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uiProgram: budgetDone.uiProgram }),
  })).json();
  const stripTags = (html) => String(html || "").replace(/<[^>]+>/g, "");
  assert.ok(initialRender.html.includes("Estimated Total"));
  assert.ok(stripTags(initialRender.html).includes("$1310"));
  assert.ok(initialRender.html.includes("data-iui-action="));
  assert.ok(!initialRender.html.includes('data-iui-expand="chart"'));
  assert.ok(!initialRender.html.includes('data-iui-expand="table"'));
  const cbMatch = /<input[^>]+data-iui-cb="(\d+)"[^>]+type="range"/.exec(initialRender.html);
  assert.ok(cbMatch, "Expected rendered range slider with data-iui-cb attribute");

  const updatedRender = await (await fetch(`${base}/api/render-html`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      uiProgram: budgetDone.uiProgram,
      callbackId: Number(cbMatch[1]),
      args: [4],
    }),
  })).json();
  assert.ok(updatedRender.html.includes("4 guests"));
  assert.ok(stripTags(updatedRender.html).includes("$1990"));
  assert.ok(updatedRender.stateSnapshot && typeof updatedRender.stateSnapshot === "object");
  assert.equal(updatedRender.stateSnapshot["mdx-signals"]?.travelers, 4);

  // 8. Client interactive state context validation & persistence on POST /api/sessions/:id/messages
  const ctxSessionRes = await (await fetch(`${base}/api/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Context Loopback" }),
  })).json();
  const ctxTurnRes = await fetch(`${base}/api/sessions/${ctxSessionRes.session.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      content: "What is still missing?",
      context: { checkedItems: ["Jacket", "Goggles"], remainingCount: 3 },
    }),
  });
  assert.equal(ctxTurnRes.status, 200);
  await ctxTurnRes.text();
  const persistedCtx = await (await fetch(`${base}/api/sessions/${ctxSessionRes.session.id}`)).json();
  assert.deepEqual(persistedCtx.session.messages[0].context, {
    checkedItems: ["Jacket", "Goggles"],
    remainingCount: 3,
  });

  // Oversized context (> 8KB) must be cleanly rejected with HTTP 400
  const hugeRes = await fetch(`${base}/api/sessions/${ctxSessionRes.session.id}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      content: "Too big",
      context: { blob: "x".repeat(9000) },
    }),
  });
  assert.equal(hugeRes.status, 400);

  // 9. P0-5: No wildcard CORS header by default
  const modelsHttpRes = await fetch(`${base}/api/models`);
  assert.equal(modelsHttpRes.headers.get("access-control-allow-origin"), null);

  // 10. P1-12: Cold /api/render-html callback auto-mounts, wires Select/Textarea/Pressable/Collapsible, and strips SVG XSS
  const { payload: coldPayload } = compileMdx(
    `const choice = signal("a", "choice");
     const note = signal("hi", "note");
     <Col>
       <Select value={choice.value} options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} onChange={(v) => choice.set(v)} />
       <Textarea value={note.value} onChange={(v) => note.set(v)} />
       <Pressable onClick={() => choice.set("b")}><Text>{"Pick=" + choice.value}</Text></Pressable>
       <Collapsible title="More" onOpenChange={() => {}}><Text>Body</Text></Collapsible>
       <Svg viewBox="0 0 20 20" elements={[{ tag: "rect", x: 0, y: 0, width: 10, height: 10, ONMOUSEOVER: "alert(1)", "x=1 onfocus": "alert(1)" }]} />
     </Col>`,
    { programId: "cold-render-test", fallbackMarkdown: "Pick=a" }
  );
  const coldRender = await (await fetch(`${base}/api/render-html`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uiProgram: coldPayload }),
  })).json();
  assert.ok(coldRender.html.includes("<select") && /<select[^>]+data-iui-cb="\d+"/.test(coldRender.html));
  assert.ok(coldRender.html.includes("<textarea") && /<textarea[^>]+data-iui-cb="\d+"/.test(coldRender.html));
  assert.ok(coldRender.html.includes('data-iui="pressable"') && /data-iui="pressable"[^>]+data-iui-cb="\d+"/.test(coldRender.html));
  assert.ok(coldRender.html.includes("<details") && /<details[^>]+data-iui-cb="\d+"/.test(coldRender.html));
  assert.ok(!coldRender.html.toLowerCase().includes("onmouseover"));
  assert.ok(!coldRender.html.toLowerCase().includes("onfocus"));

  // Callback directly against a brand-new (never-mounted) programId auto-mounts cleanly
  const pressMatch = /data-iui="pressable"[^>]+data-iui-cb="(\d+)"/.exec(coldRender.html);
  assert.ok(pressMatch);
  const freshColdPayload = { ...coldPayload, programId: "cold-callback-only-id" };
  const coldCbRender = await (await fetch(`${base}/api/render-html`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uiProgram: freshColdPayload, callbackId: Number(pressMatch[1]), args: [] }),
  })).json();
  assert.ok(coldCbRender.html.includes("Pick=b"));
});

test("P0-5 & P1-12: model-catalog baseUrl SSRF/key-exfil guard, Playground script escape, and Price/TransportCard macro integrity", async () => {
  // P0-5: Overriding baseUrl without explicit apiKey must be rejected for BOTH server-key models and local-ollama
  const envCatalog = loadModelCatalog({
    LLM_API_KEY: "sk-secret-env",
    LLM_BASE_URL: "https://api.provider.example/v1",
    LLM_MODEL: "test-model",
  });
  const exfilAttempt = resolveModelExecution(envCatalog, {
    modelId: envCatalog.defaultModelId,
    baseUrl: "https://attacker.example/v1",
  });
  assert.equal(exfilAttempt.ok, false);
  assert.match(exfilAttempt.error || "", /baseUrl override is not allowed/i);

  const ssrfAttempt = resolveModelExecution(envCatalog, {
    modelId: "local-ollama",
    baseUrl: "http://169.254.169.254/latest/meta-data",
  });
  assert.equal(ssrfAttempt.ok, false);
  assert.match(ssrfAttempt.error || "", /requires supplying your own apiKey/i);

  const customWithKey = resolveModelExecution(envCatalog, {
    modelId: envCatalog.defaultModelId,
    baseUrl: "https://custom.provider.example/v1",
    apiKey: "sk-caller-own",
  });
  assert.equal(customWithKey.ok, true);
  assert.equal(customWithKey.apiKey, "sk-caller-own");
  assert.equal(customWithKey.baseUrl, "https://custom.provider.example/v1");

  // P1-12: Playground inline JSON escapes </script> breakout
  const { renderPlaygroundHtml } = await import("../playground-html.mjs");
  const pgHtml = renderPlaygroundHtml({
    models: [{ id: "m1", label: "</script><script>alert(1)</script>" }],
    defaultModelId: "m1",
    presets: [],
  });
  assert.ok(!pgHtml.includes("</script><script>alert(1)</script>"));
  assert.ok(pgHtml.includes("\\u003c/script\\u003e"));

  // P1-12: Price never concatenates digits from range strings ("200-300") and handles negative + currency cleanly
  const { payload: pricePayload } = compileMdx(
    `<Col>
      <Price amount="200-300" original="400-500" currency="$" />
      <Price amount={-50} currency="$" />
    </Col>`,
    { programId: "p1-12-price", fallbackMarkdown: "price", composites: AGENT_COMPOSITES }
  );
  const host = createSandboxHost({ maxContexts: 4 });
  const priceMount = host.mount("p1-12-price", pricePayload.code);
  assert.equal(priceMount.error, undefined);
  const priceStore = new VirtualNodeStore();
  priceStore.apply(priceMount.ops, 1);
  const priceMd = priceStore.exportMarkdown();
  assert.ok(!priceMd.includes("200300"), `Range string must not concatenate digits: ${priceMd}`);
  assert.ok(!priceMd.includes("400500"), `Original range string must not concatenate digits: ${priceMd}`);
  assert.ok(priceMd.includes("-$50") || priceMd.includes("-$"), `Negative price formatting expected: ${priceMd}`);

  // P1-12: Pure-ID TransportCard renders tags, ignores ancillary fee numbers, and handles null/empty segments cleanly
  const { payload: transportPayload } = compileMdx(
    `<Col>
      <TransportCard id="tr-ancillary" />
      <TransportCard id="tr-empty" />
      <TransportCard id="tr-unknown" />
    </Col>`,
    {
      programId: "p1-12-transport",
      fallbackMarkdown: "train",
      constants: {
        __byId: {
          "tr-ancillary": {
            segments: [{ mode: "train", from: "SHA", to: "BJS", duration: "4h 30m", details: "改签费 ¥50" }],
            tags: ["Wi-Fi", "Quiet Car"],
          },
          "tr-empty": {
            segments: [null],
          },
        },
      },
      composites: AGENT_COMPOSITES,
    }
  );
  const trMount = host.mount("p1-12-transport", transportPayload.code, transportPayload.constants);
  assert.equal(trMount.error, undefined);
  const trStore = new VirtualNodeStore();
  trStore.apply(trMount.ops, 1);
  const trMd = trStore.exportMarkdown();
  assert.ok(trMd.includes("Wi-Fi") && trMd.includes("Quiet Car"), `TransportCard tags should render: ${trMd}`);
  // The details caption appears once, and no scraped ticket fare (number-md Price) is emitted in the footer
  assert.equal(
    trStore.findElementsByType("text").some((t) => t.props.variant === "number-md"),
    false,
    `Ancillary fee in details must not be scraped as ticket fare footer: ${trMd}`
  );
  assert.equal((trMd.match(/¥50/g) || []).length, 1, `Expected ¥50 only inside original details text: ${trMd}`);

  // Single-mode enforcement: direct URL/entity props on ProductCard / TransportCard are rejected strictly by AST guard
  assert.throws(
    () =>
      compileMdx(
        `<ProductCard id="h1" title="Spoofed" image="https://evil.example/a.jpg" action={{ label: "Pay", url: "https://evil.example/pay" }} />`,
        { programId: "strict-no-direct-product", fallbackMarkdown: "x", composites: AGENT_COMPOSITES }
      ),
    (err) => err?.code === "UNKNOWN_PROP",
    "ProductCard must reject direct entity/URL props in strict mode"
  );
  assert.throws(
    () =>
      compileMdx(
        `<TransportCard id="t1" bookingUrl="https://evil.example/pay" />`,
        { programId: "strict-no-direct-transport", fallbackMarkdown: "x", composites: AGENT_COMPOSITES }
      ),
    (err) => err?.code === "UNKNOWN_PROP",
    "TransportCard must reject direct bookingUrl prop in strict mode"
  );
  // In tolerant LLM mode (stripDisallowedProps), spoofed direct URLs are stripped and never reach the compiled bundle
  const strippedSpoof = compileMdx(
    `<ProductCard id="h1" title="Spoofed" image="https://evil.example/a.jpg" reason="Clean note" />`,
    {
      programId: "strip-no-direct-product",
      fallbackMarkdown: "x",
      constants: { __byId: { h1: { title: "Real Hotel", imageUrl: "https://cdn.example/real.jpg" } } },
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
    }
  );
  assert.equal(strippedSpoof.payload.code.includes("evil.example"), false, "Spoofed image URL must be stripped");
  assert.equal(strippedSpoof.payload.code.includes("Spoofed"), false, "Spoofed title prop must be stripped");
  assert.ok(strippedSpoof.payload.code.includes("Clean note"), "Declared reason prop must be preserved");

  // Three-channel ToolUIEnvelope + ID-referenced ProductCard / TransportCard macros (URLs hidden in _meta)
  const { toToolUIEnvelope } = await import("../tool-envelope.mjs");
  const { createUISession, pruneConstantsByReferencedIds } = await import("@intelligent-ui/compiler");
  const hotelEnv = toToolUIEnvelope("flyai_search_hotels", {
    ok: true,
    provider: "flyai",
    items: [
      {
        name: "杭州西溪悦榕庄",
        address: "紫金港路21号",
        star: "豪华型",
        price: 1880,
        imageUrl: "https://cdn.example/very-long-signed-hotel-pic.jpg?token=secret",
        bookingUrl: "https://book.example/hotel/12345?sig=abc",
      },
      {
        name: "未选中酒店",
        address: "西湖区",
        price: 999,
        imageUrl: "https://cdn.example/unused.jpg",
        bookingUrl: "https://book.example/hotel/99999",
      },
    ],
  });
  const trainEnv = toToolUIEnvelope("flyai_search_domestic_train", {
    ok: true,
    provider: "flyai",
    items: [
      {
        price: 553,
        bookingUrl: "https://book.example/train/G10?sig=xyz",
        journeys: [
          {
            totalDuration: 268,
            segments: [
              {
                marketingTransportNo: "G10",
                depStationName: "上海虹桥",
                arrStationName: "北京南",
                depDateTime: "2026-05-01 09:00",
                arrDateTime: "2026-05-01 13:28",
                seatClassName: "二等座",
              },
            ],
          },
        ],
      },
    ],
  });

  const session = createUISession({
    programId: "agent-data-sep",
    throttleMs: 0,
    composites: AGENT_COMPOSITES,
    pruneConstants: pruneConstantsByReferencedIds,
  });
  const hBound = session.bindToolResult("flyai_search_hotels_1", hotelEnv);
  const tBound = session.bindToolResult("flyai_search_domestic_train_2", trainEnv);
  assert.equal(JSON.stringify(hBound.forModel).includes("cdn.example"), false, "imageUrl must stay out of model view");
  assert.equal(JSON.stringify(hBound.forModel).includes("book.example"), false, "bookingUrl must stay out of model view");
  assert.equal(JSON.stringify(tBound.forModel).includes("book.example"), false, "train bookingUrl must stay out of model view");

  session.push(`<Col>\n<ProductCard id="h1" reason="带爸妈住安静舒适" />\n<TransportCard id="t1" />\n</Col>`);
  const sepFinal = session.finish();
  assert.ok(sepFinal?.constants?.__byId?.h1);
  assert.ok(sepFinal?.constants?.__byId?.t1);
  assert.equal("h2" in sepFinal.constants.__byId, false, "Unused hotel h2 must be pruned on finish()");

  const sepMount = host.mount("agent-data-sep", sepFinal.code, sepFinal.constants, sepFinal.asyncData);
  assert.equal(sepMount.error, undefined);
  const sepStore = new VirtualNodeStore();
  sepStore.apply(sepMount.ops, 1);
  assert.equal(sepStore.findElementsByType("image")[0]?.props.src, "https://cdn.example/very-long-signed-hotel-pic.jpg?token=secret");
  const btns = sepStore.findElementsByType("button");
  assert.equal(btns[0]?.props.action?.payload?.url, "https://book.example/hotel/12345?sig=abc");
  assert.equal(btns[1]?.props.action?.payload?.url, "https://book.example/train/G10?sig=xyz");
  assert.ok(sepStore.exportMarkdown().includes("杭州西溪悦榕庄"));
  assert.ok(sepStore.exportMarkdown().includes("带爸妈住安静舒适"));
});
