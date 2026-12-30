import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compileMdx, DEFAULT_PROMPT_EXAMPLES, generateSystemPromptSchema } from "@intelligent-ui/compiler";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { AGENT_COMPONENTS, AGENT_COMPONENT_NAMES } from "../components.mjs";
import { buildModelContext } from "../context-builder.mjs";
import { DEMO_SCENARIOS, STARTER_PROMPTS, matchDemoScenario } from "../demo-scenarios.mjs";
import { adaptFlyaiResult, createFlyaiExecutor, flyaiCommandArguments, projectFlyaiCallToolResult } from "../flyai-tools.mjs";
import { createLocalIdAllocator, extractComponentResults, isCallToolResult, serializeToolResultForContext } from "../mcp-tool-bridge.mjs";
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
  projectImagesCallToolResult,
  projectWeatherCallToolResult,
} from "../tools.mjs";

function parseSse(raw) {
  return raw
    .split("\n")
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice(6)));
}

function renderPayloadToStore(payload) {
  const host = createSandboxHost({ maxContexts: 1 });
  const step = host.mount(payload.programId, payload.code, payload.definitions, payload.componentResults);
  host.unmount(payload.programId);
  assert.equal(step.error, undefined, `Sandbox mount failed for ${payload.programId}: ${step.error?.message}`);
  const store = new VirtualNodeStore();
  store.apply(step.ops, payload.generation ?? 1);
  return { store, ops: step.ops };
}

test("all 4 agent host components and every demo scenario compile cleanly", () => {
  assert.deepEqual(AGENT_COMPONENT_NAMES, [
    "ProductCard",
    "TransportCard",
    "WeatherCard",
    "FollowUp",
  ]);

  for (const starter of STARTER_PROMPTS) {
    const matched = matchDemoScenario([{ role: "user", content: starter.prompt }]);
    assert.equal(matched, DEMO_SCENARIOS[starter.id], `Starter "${starter.id}" must route to DEMO_SCENARIOS.${starter.id}`);
  }

  for (const [key, scenario] of Object.entries(DEMO_SCENARIOS)) {
    const { payload } = compileMdx(scenario.mdx, {
      programId: `demo-${key}`,
      generation: 1,
      fallbackMarkdown: scenario.mdx,
      ...(scenario.componentResults ? { componentResults: scenario.componentResults } : {}),
      components: AGENT_COMPONENTS,
      stripDisallowedProps: true,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
    });
    assert.equal(payload.version, 1);
    assert.ok(typeof payload.code === "string" && payload.code.length > 0);
    assert.ok(payload.fallbackMarkdown.length > 20);
  }

  // Every built-in generic example AND chat-agent domain example must compile cleanly & render with zero anomalies
  const fullPrompt = generateSystemPromptSchema({ components: AGENT_COMPONENTS });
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
      ...(ex.sampleComponentResults ? { componentResults: ex.sampleComponentResults } : {}),
      components: AGENT_COMPONENTS,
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
  assert.equal((await executeAgentTool("get_weather", {})).isError, true);
  assert.equal((await executeAgentTool("search_places", {})).isError, true);
  assert.equal((await executeAgentTool("search_images", {})).isError, true);
  assert.equal((await executeAgentTool("search_wikipedia", {})).isError, true);
  assert.equal((await executeAgentTool("unknown_tool", {})).isError, true);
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
  assert.equal((await inactive.execute("flyai_search_hotels", { destName: "Kyoto" })).isError, true);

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
    components: AGENT_COMPONENTS,
    stripDisallowedProps: true,
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  assert.ok(compiled.payload.code.includes('"row"'));
  assert.ok(compiled.diagnostics?.some((d) => d.code === "NORMALIZED_PROP_VALUE"));

  // 2. WeatherCard never produces double degree symbols ("0°C°" / "3°C°" / "22°°")
  const weatherMdx = `<WeatherCard id="w-kyoto" />`;
  const weatherCompiled = compileMdx(weatherMdx, {
    programId: "weather-degree-guard",
    generation: 1,
    fallbackMarkdown: "weather",
    componentResults: {
      "w-kyoto": {
        status: "resolved",
        state: {
          city: "Kyoto",
          condition: "Clear",
          temp: "0°C",
          daily: [
            { day: "Mon", condition: "Clear", low: "0°C", high: "9°C" },
            { day: "Tue", condition: "Sunny", low: 2, high: 11 },
            { day: "Wed", condition: "Cloudy", low: "3°", high: "12°" },
          ],
        },
      },
    },
    components: AGENT_COMPONENTS,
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
    `<WeatherCard id="w-tokyo-hourly" />`,
    {
      programId: "hourly-weather-card",
      generation: 1,
      fallbackMarkdown: "Tokyo hourly",
      componentResults: {
        "w-tokyo-hourly": {
          status: "resolved",
          state: {
            city: "Tokyo",
            date: "Today",
            condition: "Clear",
            temp: "10°C",
            hourly: [
              { time: "09:00", condition: "Clear", temp: 6, rainProb: "5%" },
              { time: "12:00", condition: "Partly Cloudy", temp: 10, rainProb: "15%" },
              { time: "15:00", condition: "Light Rain", temp: 9, rainProb: "60%" },
            ],
          },
        },
      },
      components: AGENT_COMPONENTS,
      stripDisallowedProps: true,
      validateInitialRender: true,
    }
  );
  const { store: hourlyStore, ops: hourlyOps } = renderPayloadToStore(hourlyWeather.payload);
  const weatherCards = hourlyStore.findElementsByType("card");
  assert.equal(weatherCards.length, 1);
  assert.equal(weatherCards[0].props.variant, "default", "WeatherCard must use elevated Card(variant='default') for crisp contrast inside tinted chat bubbles");
  assert.ok(hourlyStore.findElementsByType("row").some((r) => r.props.scrollable === true));
  assert.ok(
    !hourlyStore.findElementsByType("col").some((c) => c.props.surface === "subtle"),
    "WeatherCard forecast strip must not highlight slot 0 as selected by default"
  );
  assert.equal(hourlyStore.findElementsByType("chart").length, 0, "WeatherCard should not duplicate strip data in a bottom chart");
  const hourlyOpsJson = JSON.stringify(hourlyOps);
  assert.ok(hourlyOpsJson.includes("60%") && !hourlyOpsJson.includes("15%"), "Rain probability should show only when >= 20%");

  // 3c. Single-day WeatherCard suppresses orphan 1-tile strip, rounds decimals, and formats ISO dates cleanly
  const singleDayWeather = compileMdx(
    `<WeatherCard id="w-dali-single" />`,
    {
      programId: "single-day-weather-hygiene",
      generation: 1,
      fallbackMarkdown: "Dali weather",
      componentResults: {
        "w-dali-single": {
          status: "resolved",
          state: {
            city: "大理",
            date: "2026-12-29",
            condition: "多云",
            temp: "6.1–12.6°C",
            tempRange: "6.1–12.6°C",
            daily: [{ day: "2026-12-29", condition: "多云", low: 6.1, high: 12.6, rainProb: "0%" }],
          },
        },
      },
      components: AGENT_COMPONENTS,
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
  assert.ok(singleDayJson.includes("多云"), "WeatherCard must render structured condition");
  assert.ok(singleDayJson.includes("12月29日"), "WeatherCard should format bare ISO dates cleanly for CJK headers");
  assert.equal(
    singleDayJson.split("6°–13°C").length - 1,
    1,
    "Temperature range must appear exactly once, never duplicated in subtitle"
  );

  // 4. Visual craft polish: atomic FollowUp ghost rows, pure-ID ProductCard max 3 tags, native Timeline Extended primitive
  const polishMdx = `
<ProductCard id="chair-1" />
<Timeline title="Build" items={[{ step: "1", title: "Compile" }]} />
<FollowUp value="First follow-up" />
<FollowUp value="Second follow-up" query="Expand second follow-up" />
`;
  const polishCompiled = compileMdx(polishMdx, {
    programId: "macro-visual-polish",
    generation: 1,
    fallbackMarkdown: "polish",
    componentResults: {
      "chair-1": {
        status: "resolved",
        state: {
          title: "Studio Chair",
          tags: ["Oak", "Wool", "Handmade", "ExtraTag4", "ExtraTag5"],
          price: { amount: 640 },
        },
      },
    },
    components: AGENT_COMPONENTS,
    stripDisallowedProps: true,
    validateInitialRender: true,
  });
  const { store: polishStore, ops: polishOps } = renderPayloadToStore(polishCompiled.payload);
  const polishOpsJson = JSON.stringify(polishOps);
  assert.ok(polishOpsJson.includes("Handmade") && !polishOpsJson.includes("ExtraTag4"), "ProductCard should cap tags to <= 3");
  const timelineNodes = polishStore.findElementsByType("timeline");
  assert.equal(timelineNodes.length, 1, "Timeline should compile directly as native Extended primitive");
  assert.equal(timelineNodes[0]?.props.title, "Build");
  const followUpButtons = polishStore.findElementsByType("button").filter((b) => b.props.variant === "ghost");
  assert.equal(followUpButtons.length, 2, "FollowUp should render 2 ghost buttons");
  assert.equal(followUpButtons[0]?.props.block, true);
  assert.equal(followUpButtons[0]?.props.iconEnd, "arrow-right");
  assert.equal(followUpButtons[0]?.props.action?.payload?.message, "First follow-up");
  assert.equal(followUpButtons[1]?.props.action?.payload?.message, "Expand second follow-up");

  // 5. WeatherCard emits canonical weather icons (incl. 晴到多云 -> cloud-sun), empty fence stripped, & pure-ID TransportCard price/bookingUrl
  const strippedEmptyFence = unwrapMdxFences("```jsx? no\n```\n\nexport const loan = signal(100);\n<Card><Text>{loan.value}</Text></Card>");
  assert.ok(!strippedEmptyFence.includes("```"), `Expected stray empty fence to be stripped: ${strippedEmptyFence}`);

  const defectFixMdx = `
<WeatherCard id="w-tokyo-4d" />
<TransportCard id="train-g6" />
<TransportCard id="train-g10" />
`;
  const defectCompiled = compileMdx(defectFixMdx, {
    programId: "defect-fix-regression",
    generation: 1,
    fallbackMarkdown: "defect-fix",
    componentResults: {
      "w-tokyo-4d": {
        status: "resolved",
        state: {
          city: "Tokyo",
          condition: "晴到多云",
          temp: "14°C",
          daily: [
            { day: "Tue", condition: "晴", low: 7, high: 15 },
            { day: "Wed", condition: "小雨", low: 8, high: 12, rainProb: "70%" },
            { day: "Thu", condition: "雷阵雨", low: 9, high: 14 },
            { day: "Fri", condition: "大雪", low: -1, high: 2 },
          ],
        },
      },
      "train-g6": {
        status: "resolved",
        state: {
          segments: [{ mode: "train", from: { name: "上海虹桥", time: "08:00" }, to: { name: "北京南", time: "12:28" }, duration: "4h 28m", tag: "Direct", details: "G6 复兴号 · 二等座" }],
          price: { amount: 662, currency: "¥", subtext: "二等座" },
        },
        meta: { bookingUrl: "https://example.org/trains/g6" },
      },
      "train-g10": {
        status: "resolved",
        state: {
          segments: [{ mode: "train", from: { name: "上海虹桥", time: "09:00" }, to: { name: "北京南", time: "13:36" }, duration: "4h 36m", tag: "Direct", details: "G10 · 二等座" }],
          price: { amount: 553, currency: "¥", subtext: "二等座" },
          action: { label: "查看车次" },
        },
      },
    },
    components: AGENT_COMPONENTS,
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
  assert.ok(defectMd.includes("¥553") || defectMd.includes("553"), "TransportCard structured price must render");
  const bookingBtns = defectStore.findElementsByType("button").filter((b) => b.props.label === "查看预订");
  assert.equal(bookingBtns.length, 1, "TransportCard bookingUrl shorthand should emit booking CTA");
  const ctaBtns = defectStore.findElementsByType("button").filter((b) => b.props.label === "查看车次");
  assert.equal(ctaBtns.length, 1, "TransportCard action with label only should still emit CTA button");
  const dashedDividers = defectStore.findElementsByType("divider").filter((d) => d.props.variant === "dashed");
  assert.ok(dashedDividers.length >= 6, "TransportCard should emit dashed route tracks and perforated stub footer dividers");
  // 6. MCP CallToolResult projection splits get_weather, FlyAI data.itemList, and search_images into structuredContent + _meta.componentResults
  const weatherMcp = projectWeatherCallToolResult(formatted);
  assert.equal(isCallToolResult(weatherMcp), true);
  assert.equal(weatherMcp.structuredContent.id, "w1");
  const weatherResults = extractComponentResults(weatherMcp);
  assert.equal(weatherResults.w1.meta.city, "Kyoto");
  assert.equal(weatherResults.w1.meta.daily.length, 7);

  const flyaiHotelMcp = projectFlyaiCallToolResult(
    "flyai_search_hotels",
    adaptFlyaiResult("search_hotels", {
      status: 0,
      data: {
        itemList: [
          { shId: "10", name: "West Lake Villa", price: 980, mainPic: "https://cdn.example/h.jpg", detailUrl: "https://book.example/h" },
        ],
      },
    })
  );
  assert.equal(flyaiHotelMcp.structuredContent.items[0].id, "h1");
  assert.equal(flyaiHotelMcp.structuredContent.items[0].imageUrl, undefined, "imageUrl must stay stripped from structuredContent");
  const flyaiHotelResults = extractComponentResults(flyaiHotelMcp);
  assert.equal(flyaiHotelResults.h1.meta.imageUrl, "https://cdn.example/h.jpg");
  assert.equal(flyaiHotelResults.h1.meta.bookingUrl, "https://book.example/h");

  const imgMcp = projectImagesCallToolResult({
    ok: true,
    query: "Kyoto",
    images: [{ title: "Kiyomizu", imageUrl: "https://upload.example/k.jpg", attribution: "CC-BY" }],
  });
  assert.equal(extractComponentResults(imgMcp).img1.meta.imageUrl, "https://upload.example/k.jpg");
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
  assert.deepEqual(health.components, AGENT_COMPONENT_NAMES);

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
  for (const name of ["brass-lamp", "day-lamp", "lakeside", "courtyard", "noodle", "espresso", "headset", "cape"]) {
    const image = await fetch(`${base}/media/${name}.jpg`);
    assert.equal(image.headers.get("content-type"),"image/jpeg");
    assert.deepEqual([...new Uint8Array(await image.arrayBuffer()).slice(0,3)],[255,216,255]);
  }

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
  reloadedStore.close();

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
  assert.ok(updatedRender.programState && typeof updatedRender.programState === "object");
  assert.equal(updatedRender.programState["mdx-signals"]?.travelers, 4);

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

  // 10. P1-12: Cold /api/render-html callback auto-mounts, wires Select/Textarea/Pressable, and strips SVG XSS
  const { payload: coldPayload } = compileMdx(
    `const choice = signal("a", "choice");
     const note = signal("hi", "note");
     <Col>
       <Select value={choice.value} options={[{ value: "a", label: "A" }, { value: "b", label: "B" }]} onChange={(v) => choice.set(v)} />
       <Textarea value={note.value} onChange={(v) => note.set(v)} />
       <Pressable onClick={() => choice.set("b")}><Text>{"Pick=" + choice.value}</Text></Pressable>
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

  // A matching callback number alone is never enough to clone a control.
  for (const [id, change, user] of [
    ["different-program", { code: coldPayload.code.replace("Pick=", "New=") }, null],
    ["different-owner", {}, "someone-else"],
    ["different-generation", { generation: 8 }, null],
  ]) {
    const payload = { ...coldPayload, ...change, programId: id };
    const rejected = await (await fetch(`${base}/api/render-html`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(user ? { "x-user-id": user } : {}) },
      body: JSON.stringify({ uiProgram: payload, callbackId: Number(pressMatch[1]), args: [] }),
    })).json();
    assert.equal(rejected.error?.code, "CALLBACK_NOT_FOUND");
    assert.doesNotMatch(rejected.html, /(?:Pick|New)=b/);
    assert.deepEqual(rejected.emittedActions, []);
  }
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

  // P1-12: ProductCard internal price formatter never concatenates range strings ("200-300") and formats negative amounts cleanly
  const { payload: pricePayload } = compileMdx(
    `<Col>
      <ProductCard id="p-range" />
      <ProductCard id="p-neg" />
    </Col>`,
    {
      programId: "p1-12-price",
      fallbackMarkdown: "price",
      componentResults: {
        "p-range": { status: "resolved", state: { title: "Range Item", price: { amount: "200-300", original: "400-500", currency: "$" } } },
        "p-neg": { status: "resolved", state: { title: "Credit Item", price: { amount: -50, currency: "$" } } },
      },
      components: AGENT_COMPONENTS,
    }
  );
  const host = createSandboxHost({ maxContexts: 4 });
  const priceMount = host.mount("p1-12-price", pricePayload.code, pricePayload.definitions, pricePayload.componentResults);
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
      componentResults: {
        "tr-ancillary": {
          status: "resolved",
          state: {
            segments: [{ mode: "train", from: "SHA", to: "BJS", duration: "4h 30m", details: "改签费 ¥50" }],
            tags: ["Wi-Fi", "Quiet Car"],
          },
        },
        "tr-empty": {
          status: "resolved",
          state: { segments: [null] },
        },
      },
      components: AGENT_COMPONENTS,
    }
  );
  const trMount = host.mount("p1-12-transport", transportPayload.code, transportPayload.definitions, transportPayload.componentResults);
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

  // Single-mode enforcement: direct URL/entity/layout props on ProductCard / TransportCard are rejected strictly by AST guard
  assert.throws(
    () =>
      compileMdx(
        `<ProductCard id="h1" title="Spoofed" image="https://evil.example/a.jpg" reason="Extra" />`,
        { programId: "strict-no-direct-product", fallbackMarkdown: "x", components: AGENT_COMPONENTS }
      ),
    (err) => err?.code === "UNKNOWN_PROP",
    "ProductCard must reject direct entity/URL/extra props in strict mode"
  );
  assert.throws(
    () =>
      compileMdx(
        `<TransportCard id="t1" bookingUrl="https://evil.example/pay" />`,
        { programId: "strict-no-direct-transport", fallbackMarkdown: "x", components: AGENT_COMPONENTS }
      ),
    (err) => err?.code === "UNKNOWN_PROP",
    "TransportCard must reject direct bookingUrl prop in strict mode"
  );
  // In tolerant LLM mode (stripDisallowedProps), spoofed direct URLs & extra props are stripped cleanly
  const strippedSpoof = compileMdx(
    `<ProductCard id="h1" title="Spoofed" image="https://evil.example/a.jpg" reason="Stripped" />`,
    {
      programId: "strip-no-direct-product",
      fallbackMarkdown: "x",
      componentResults: {
        h1: {
          status: "resolved",
          state: { title: "Real Hotel" },
          meta: { imageUrl: "https://cdn.example/real.jpg" },
        },
      },
      components: AGENT_COMPONENTS,
      stripDisallowedProps: true,
    }
  );
  assert.equal(strippedSpoof.payload.code.includes("evil.example"), false, "Spoofed image URL must be stripped");
  assert.equal(strippedSpoof.payload.code.includes("Spoofed"), false, "Spoofed title prop must be stripped");
  assert.equal(strippedSpoof.payload.code.includes("Stripped"), false, "Undeclared reason prop must be stripped");

  // Standard MCP CallToolResult (structuredContent + _meta.componentResults) + ID-only ProductCard / TransportCard
  const { createUISession } = await import("@intelligent-ui/compiler");
  const hotelMcp = projectFlyaiCallToolResult("flyai_search_hotels", {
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
  const trainMcp = projectFlyaiCallToolResult("flyai_search_domestic_train", {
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
    components: AGENT_COMPONENTS,
  });
  session.setComponentResults(extractComponentResults(hotelMcp));
  session.setComponentResults(extractComponentResults(trainMcp));
  const hotelContextText = serializeToolResultForContext(hotelMcp);
  const trainContextText = serializeToolResultForContext(trainMcp);
  assert.equal(hotelContextText.includes("cdn.example"), false, "imageUrl must stay out of model context");
  assert.equal(hotelContextText.includes("book.example"), false, "bookingUrl must stay out of model context");
  assert.equal(trainContextText.includes("book.example"), false, "train bookingUrl must stay out of model context");

  session.push(`<Col>\n<ProductCard id="h1" />\n<TransportCard id="t1" />\n</Col>`);
  const sepFinal = session.finish();
  assert.ok(sepFinal?.componentResults?.h1);
  assert.ok(sepFinal?.componentResults?.t1);
  assert.equal("h2" in sepFinal.componentResults, false, "Unused hotel h2 must be pruned on finish()");

  const sepMount = host.mount("agent-data-sep", sepFinal.code, sepFinal.definitions, sepFinal.componentResults);
  assert.equal(sepMount.error, undefined);
  const sepStore = new VirtualNodeStore();
  sepStore.apply(sepMount.ops, 1);
  assert.equal(sepStore.findElementsByType("image")[0]?.props.src, "https://cdn.example/very-long-signed-hotel-pic.jpg?token=secret");
  const btns = sepStore.findElementsByType("button");
  assert.equal(btns[0]?.props.action?.payload?.url, "https://book.example/hotel/12345?sig=abc");
  assert.equal(btns[1]?.props.action?.payload?.url, "https://book.example/train/G10?sig=xyz");
  assert.ok(sepStore.exportMarkdown().includes("杭州西溪悦榕庄"));

  // Three-state useComponentResult(id) async hydration (pending skeleton -> resolved with hidden meta -> failed)
  const asyncCardsCompiled = compileMdx(
    `<Col>
      <ProductCard id="h-async" />
      <TransportCard id="f-async" />
    </Col>`,
    {
      programId: "async-three-state-cards",
      fallbackMarkdown: "loading",
      componentResults: {
        "h-async": { status: "pending" },
        "f-async": { status: "pending" },
      },
      components: AGENT_COMPONENTS,
    }
  );
  const asyncStore = new VirtualNodeStore();
  const pendingMount = host.mount(
    "async-three-state-cards",
    asyncCardsCompiled.payload.code,
    asyncCardsCompiled.payload.definitions,
    asyncCardsCompiled.payload.componentResults
  );
  assert.equal(pendingMount.error, undefined);
  asyncStore.apply(pendingMount.ops, 1);
  assert.equal(asyncStore.findElementsByType("loading").length, 2, "Pending cards must render 2 skeleton placeholders");

  const resolvedStep = host.updateComponentResults("async-three-state-cards", {
    "h-async": {
      status: "resolved",
      state: {
        title: "西子湖四季酒店",
        subtitle: "Four Seasons",
        badge: "奢华首选",
        description: "步行可达西湖，含双早",
        price: { amount: 2680, currency: "¥", unit: "/晚" },
      },
      meta: { imageUrl: "https://cdn.example/fs.jpg", bookingUrl: "https://book.example/fs" },
    },
    "f-async": {
      status: "resolved",
      state: {
        carrierName: "东方航空",
        segments: [{ mode: "flight", from: { name: "上海虹桥", time: "08:30" }, to: { name: "北京首都", time: "10:50" }, duration: "2h 20m" }],
        bookingDetails: ["含 20kg 托运行李"],
        price: { amount: 980, currency: "¥" },
      },
      meta: { bookingUrl: "https://book.example/mu5101" },
    },
  });
  assert.equal(resolvedStep.error, undefined);
  asyncStore.apply(resolvedStep.ops, 2);
  assert.equal(asyncStore.findElementsByType("loading").length, 0, "Resolved entities must replace all loading skeletons in place");
  const resolvedButtons = asyncStore.findElementsByType("button");
  assert.equal(resolvedButtons.length, 2);
  assert.equal(resolvedButtons[0]?.props.action?.payload?.url, "https://book.example/fs");
  assert.equal(resolvedButtons[1]?.props.action?.payload?.url, "https://book.example/mu5101");
  const resolvedMd = asyncStore.exportMarkdown();
  assert.ok(resolvedMd.includes("西子湖四季酒店") && resolvedMd.includes("Four Seasons") && resolvedMd.includes("2,680"));
  assert.ok(resolvedMd.includes("东方航空") && resolvedMd.includes("含 20kg 托运行李"));
});

test("3-table SQLite Agent architecture: multi-turn Pod restart hydration, tenant isolation, monotonic IDs, ContextBuilder, and TTL decoupling", async (t) => {
  const sessionsDir = await mkdtemp(join(tmpdir(), "iui-agent-arch-"));
  t.after(async () => {
    await rm(sessionsDir, { recursive: true, force: true });
  });

  // 1. Store-level checks: 3-table DDL, tenant isolation, monotonic IDs across restarts, TTL expiry, cascade delete
  const storeA = new SessionStore(sessionsDir, { defaultArtifactTtlMs: 60_000 });
  await storeA.load();
  const aliceSession = await storeA.create({ title: "Kyoto Trip", userId: "alice", modelId: "demo-stream" });
  const bobSession = await storeA.create({ title: "Bob Private", userId: "bob", modelId: "demo-stream" });

  assert.equal(storeA.get(aliceSession.id, "bob"), undefined, "Bob must not read Alice's session");
  assert.equal(storeA.listSummaries("alice").length, 1);
  assert.equal(storeA.listSummaries("bob").length, 1);

  assert.deepEqual(storeA.allocateEntityIds(aliceSession.id, "h", 3, "alice"), ["h1", "h2", "h3"]);
  storeA.putArtifacts(
    aliceSession.id,
    {
      h1: { status: "resolved", state: { title: "Hotel Alpha", price: { amount: 980, currency: "¥", unit: "/晚" } }, meta: { imageUrl: "https://cdn.example/h1.jpg", bookingUrl: "https://book.example/h1" } },
      h2: { status: "resolved", state: { title: "Hotel Beta", price: { amount: 620, currency: "¥", unit: "/晚" } }, meta: { imageUrl: "https://cdn.example/h2.jpg", bookingUrl: "https://book.example/h2" } },
      h3: { status: "resolved", state: { title: "Hotel Gamma", price: { amount: 450, currency: "¥", unit: "/晚" } }, meta: { imageUrl: "https://cdn.example/h3.jpg", bookingUrl: "https://book.example/h3" } },
    },
    { userId: "alice", toolCallId: "call_1", toolName: "flyai_search_hotels", now: 1_000_000, ttlMs: 10_000 }
  );
  assert.deepEqual(storeA.getArtifacts(aliceSession.id, { userId: "bob", now: 1_000_500 }), {}, "Bob must not read Alice's tool_artifacts");
  assert.deepEqual(Object.keys(storeA.getArtifacts(aliceSession.id, { userId: "alice", now: 1_000_500 })).sort(), ["h1", "h2", "h3"]);
  storeA.close();

  // Cold restart into a brand-new Store instance (Pod B)
  const storeB = new SessionStore(sessionsDir, { defaultArtifactTtlMs: 60_000 });
  await storeB.load();
  // Monotonic ID allocator continues from h4 (zero collision with Turn 1!)
  assert.deepEqual(storeB.allocateEntityIds(aliceSession.id, "h", 2, "alice"), ["h4", "h5"]);
  // Local allocator for stateless /api/chat also increments monotonically without `_2` suffixes
  const localAlloc = createLocalIdAllocator();
  assert.deepEqual(localAlloc("h", 2), ["h1", "h2"]);
  assert.deepEqual(localAlloc("h", 2), ["h3", "h4"]);
  // TTL expiry filters out expired artifacts and purge sweeps them without touching messages
  assert.deepEqual(storeB.getArtifacts(aliceSession.id, { userId: "alice", now: 1_020_000 }), {});
  assert.equal(storeB.purgeExpiredArtifacts(1_020_000), 3);
  // Deleting Bob's session cascades cleanly and leaves Alice intact
  assert.equal(await storeB.remove(bobSession.id, "alice"), false, "Alice must not delete Bob's session");
  assert.equal(await storeB.remove(bobSession.id, "bob"), true);
  assert.equal(storeB.count(), 1);
  storeB.close();

  // 2. ContextBuilder wire-integrity: keeps paired recent tool exchanges, drops orphans, strips _meta, bounds history
  const builtCtx = buildModelContext(
    [
      { role: "user", content: "Turn 1" },
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "tc_old", type: "function", function: { name: "search", arguments: "{}" } }],
      },
      { role: "tool", toolCallId: "tc_old", content: JSON.stringify({ ok: true, items: [{ id: "h1" }], _meta: { secret: "x" } }) },
      { role: "assistant", content: "<ProductCard id=\"h1\" />" },
      { role: "tool", toolCallId: "orphan_tc", content: "{\"bad\":true}" },
      { role: "user", content: "Turn 2" },
      {
        role: "assistant",
        content: "",
        toolCalls: [{ id: "tc_new", type: "function", function: { name: "search", arguments: "{}" } }],
      },
      { role: "tool", toolCallId: "tc_new", content: JSON.stringify({ ok: true, items: [{ id: "h2" }], _meta: { secret: "leak" } }) },
      { role: "assistant", content: "<ProductCard id=\"h2\" />" },
      { role: "user", content: "Turn 3" },
    ],
    { maxRecentToolExchanges: 1 }
  );
  const toolMsgs = builtCtx.filter((m) => m.role === "tool");
  assert.equal(toolMsgs.length, 1, "Must keep only the latest 1 tool exchange and drop orphan/older tool messages");
  assert.equal(toolMsgs[0].tool_call_id, "tc_new");
  assert.equal(toolMsgs[0].content.includes("leak"), false, "ContextBuilder must strip _meta defense-in-depth");

  // 3. Full HTTP/SSE stateless Pod A -> Pod B restart E2E with a mock Chat Completions upstream server
  const seenUpstreamBodies = [];
  let upstreamStep = 0;
  const mockLlm = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    seenUpstreamBodies.push(body);
    upstreamStep += 1;

    res.writeHead(200, { "content-type": "text/event-stream; charset=utf-8" });
    const sendSse = (delta) => res.write(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\n`);

    if (upstreamStep === 1) {
      // Turn 1 round 1: trigger an unknown/mocked or seed-style tool call — we'll call `search_places` or inspect persisted tool_artifacts.
      // Instead of live external network, call `executeAgentTool("unknown")`? Better: simulate Turn 1 where Pod A has persisted tool_artifacts
      // AND a real tool call (`get_weather` with missing city returns fast offline ok:false), OR directly test Turn 1 tool persistence via
      // `sessionStore` + live LLM round-trip with Turn 2 referencing an UNRENDERED Turn 1 candidate!
      sendSse({
        content: "为您挑出最值得住的一家：\n\n<ProductCard id=\"h1\" />",
      });
    } else if (upstreamStep === 2) {
      // Turn 2 (on Pod B after cold restart!): reference BOTH Turn 1's rendered `h1` AND Turn 1's UNRENDERED `h3`!
      sendSse({
        content: "把第一家和最便宜的那家对比：\n\n<Carousel><ProductCard id=\"h1\" /><ProductCard id=\"h3\" /></Carousel>",
      });
    } else {
      // Turn 3 (after TTL expiry!): reference expired `h3` -> must degrade silently to null without crashing
      sendSse({
        content: "再次查看：<ProductCard id=\"h3\" />",
      });
    }
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise((resolveListen) => mockLlm.listen(0, "127.0.0.1", resolveListen));
  t.after(() => mockLlm.close());
  const mockLlmPort = mockLlm.address().port;
  const liveEnv = {
    LLM_API_KEY: "test-ephemeral-key",
    LLM_BASE_URL: `http://127.0.0.1:${mockLlmPort}/v1`,
    LLM_MODEL: "mock-model",
  };

  // --- Pod A boots ---
  const podA = createAgentServer({ sessionsDir, skipDotEnv: true, throttleMs: 0, env: liveEnv });
  await podA.ready;
  await new Promise((resolveListen) => podA.server.listen(0, "127.0.0.1", resolveListen));
  const baseA = `http://127.0.0.1:${podA.server.address().port}`;

  // Create tenant-scoped session for user "traveler-1" and seed Turn 1 tool_artifacts + tool trajectory
  const createdRes = await (
    await fetch(`${baseA}/api/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-user-id": "traveler-1" },
      body: JSON.stringify({ title: "Hangzhou Hotels" }),
    })
  ).json();
  const sid = createdRes.session.id;

  // Cross-tenant HTTP check: traveler-2 gets 404
  const crossTenantRes = await fetch(`${baseA}/api/sessions/${sid}`, {
    headers: { "x-user-id": "traveler-2" },
  });
  assert.equal(crossTenantRes.status, 404, "Different x-user-id must receive 404");

  // Simulate MCP CallToolResult output persisted in Turn 1 (3 hotels h1..h3; Turn 1 will only render h1!)
  const hotelsMcp = projectFlyaiCallToolResult(
    "flyai_search_hotels",
    {
      ok: true,
      data: {
        itemList: [
          { name: "西湖国宾馆", address: "杨公堤18号", star: "豪华型", price: 1680, imageUrl: "https://cdn.example/h1.jpg", bookingUrl: "https://book.example/h1" },
          { name: "断桥客栈", address: "北山街", star: "舒适型", price: 520, imageUrl: "https://cdn.example/h2.jpg", bookingUrl: "https://book.example/h2" },
          { name: "平价青旅", address: "南山路", star: "经济型", price: 299, imageUrl: "https://cdn.example/h3.jpg", bookingUrl: "https://book.example/h3" },
        ],
      },
    },
    { allocateIds: (prefix, count) => podA.sessionStore.allocateEntityIds(sid, prefix, count, "traveler-1") }
  );
  podA.sessionStore.putArtifacts(sid, extractComponentResults(hotelsMcp), {
    userId: "traveler-1",
    toolCallId: "tc_hotels_1",
    toolName: "flyai_search_hotels",
  });
  podA.sessionStore.appendToolRound(sid, {
    userId: "traveler-1",
    toolCalls: [{ id: "tc_hotels_1", type: "function", function: { name: "flyai_search_hotels", arguments: "{\"destName\":\"杭州\"}" } }],
    toolMessages: [{ toolCallId: "tc_hotels_1", toolName: "flyai_search_hotels", content: serializeToolResultForContext(hotelsMcp) }],
  });

  // Turn 1 on Pod A: renders ONLY h1 (h2 and h3 must be pruned from Turn 1's message.uiProgram!)
  const t1Res = await fetch(`${baseA}/api/sessions/${sid}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "traveler-1" },
    body: JSON.stringify({ content: "推荐杭州酒店" }),
  });
  const t1Events = parseSse(await t1Res.text());
  const t1Done = t1Events.find((e) => e.type === "done");
  assert.deepEqual(Object.keys(t1Done?.uiProgram?.componentResults ?? {}), ["h1"], "Turn 1 persisted uiProgram must keep ONLY h1");

  // --- Pod A SHUTS DOWN COMPLETELY (zero in-process RAM survives!) ---
  await new Promise((resolveClose) => podA.server.close(resolveClose));

  // --- Pod B boots cold against the same SQLite directory ---
  const podB = createAgentServer({ sessionsDir, skipDotEnv: true, throttleMs: 0, env: liveEnv });
  await podB.ready;
  await new Promise((resolveListen) => podB.server.listen(0, "127.0.0.1", resolveListen));
  t.after(() => podB.server.close());
  const baseB = `http://127.0.0.1:${podB.server.address().port}`;

  // Turn 2 on Pod B: references BOTH h1 AND Turn 1's unrendered h3 without re-calling any tool!
  const t2Res = await fetch(`${baseB}/api/sessions/${sid}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "traveler-1" },
    body: JSON.stringify({ content: "把第一家和最便宜的对比" }),
  });
  const t2Events = parseSse(await t2Res.text());
  const t2Done = t2Events.find((e) => e.type === "done");
  assert.deepEqual(
    Object.keys(t2Done?.uiProgram?.componentResults ?? {}).sort(),
    ["h1", "h3"],
    "Turn 2 on cold Pod B must hydrate BOTH h1 and Turn 1's previously unrendered h3 from SQLite tool_artifacts"
  );

  // Verify upstream LLM received Turn 1's sanitized tool result (`structuredContent`) with ZERO _meta URL leak
  const turn2Upstream = seenUpstreamBodies[1];
  const turn2ToolMsg = turn2Upstream.messages.find((m) => m.role === "tool");
  assert.ok(turn2ToolMsg, "Turn 2 LLM context must include Turn 1's sanitized tool result");
  assert.ok(turn2ToolMsg.content.includes("平价青旅"), "Turn 2 LLM must remember unrendered candidate h3");
  assert.equal(turn2ToolMsg.content.includes("cdn.example"), false, "Turn 2 LLM context must NEVER include _meta imageUrl");
  assert.equal(turn2ToolMsg.content.includes("book.example"), false, "Turn 2 LLM context must NEVER include _meta bookingUrl");

  // Verify Turn 2's uiProgram renders real verified images & booking URLs for BOTH h1 and h3 in sandbox
  const { store: t2Store } = renderPayloadToStore(t2Done.uiProgram);
  const t2Imgs = t2Store.findElementsByType("image").map((el) => el.props.src);
  assert.deepEqual(t2Imgs, ["https://cdn.example/h1.jpg", "https://cdn.example/h3.jpg"]);
  const t2Urls = t2Store.findElementsByType("button").map((el) => el.props.action?.payload?.url);
  assert.deepEqual(t2Urls, ["https://book.example/h1", "https://book.example/h3"]);

  // Verify client-facing GET /api/sessions/:id NEVER exposes internal role='tool' rows or tool_artifacts
  const visibleHistory = await (
    await fetch(`${baseB}/api/sessions/${sid}`, { headers: { "x-user-id": "traveler-1" } })
  ).json();
  assert.equal(visibleHistory.session.messages.length, 4, "Client must see only 2 user + 2 assistant messages");
  assert.equal(visibleHistory.session.messages.some((m) => m.role === "tool"), false);
  assert.equal("tool_artifacts" in visibleHistory.session, false);

  // Purge all tool_artifacts (simulating TTL expiry): historical Turn 1 & Turn 2 still render 100% self-contained!
  podB.sessionStore.purgeExpiredArtifacts(Date.now() + 48 * 60 * 60 * 1000);
  const { store: histAfterExpiry } = renderPayloadToStore(visibleHistory.session.messages[3].uiProgram);
  assert.ok(histAfterExpiry.exportMarkdown().includes("平价青旅"));

  // Turn 3 after TTL expiry referencing h3 degrades silently without crashing
  const t3Res = await fetch(`${baseB}/api/sessions/${sid}/messages`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-user-id": "traveler-1" },
    body: JSON.stringify({ content: "再看下平价青旅" }),
  });
  const t3Events = parseSse(await t3Res.text());
  const t3Done = t3Events.find((e) => e.type === "done");
  assert.ok(t3Done?.uiProgram);
  assert.equal(t3Done.uiProgram.componentResults, undefined);
  const { store: t3Store } = renderPayloadToStore(t3Done.uiProgram);
  assert.equal(t3Store.findElementsByType("image").length, 0, "Expired artifact must degrade cleanly to null");
});


test("Overnight connections retain both terminals, while forecasts label units and suppress broken samples", () => {
  const {payload} = compileMdx('<TransportCard id="night" />\n\n<WeatherCard id="week" />', {
    programId:"overnight-handoff", generation:1, components:AGENT_COMPONENTS, fallbackMarkdown:"",
    componentResults:{
      night:{status:"resolved",state:{segments:[{
        from:{name:"上海浦东国际机场 T2",time:"23:50",date:"10 月 16 日"},
        to:{name:"成都天府国际机场 T2",time:"03:05",date:"10 月 17 日",dayOffset:1},
        tag:"direct", duration:"3 小时 15 分"
      }]}},
      week:{status:"resolved",state:{
        city:"杭州",current:{condition:"小雨",tempC:18,humidity:78,windKmh:15},
        daily:[null,{day:"周六",condition:"雨",high:17,low:10,rainProb:60},{day:"周日",condition:"晴",high:23,low:16,rainProb:120}]
      }},
    },
    validateInitialRender:true,
  });
  const {store,ops}=renderPayloadToStore(payload);
  const displayed=JSON.stringify(ops);
  for (const word of ["上海浦东国际机场 T2","成都天府国际机场 T2","+1天","10 月 17 日","直达","2 日预报","最高 / 最低","60%","湿度 78%","风速 15 km/h"]) {
    assert.ok(displayed.includes(word),word);
  }
  const offset = store.findElementsByType("text").filter(node=>store.collectPlainText(node.id)==="+1天");
  assert.equal(offset.length,1);
  assert.equal(offset[0].props.variant,"micro");
  assert.equal(offset[0].props.color,"warning");
  assert.ok(!displayed.includes("120%"));
  assert.equal(store.findElementsByType("chart").length,0);
});


test("Plain previews protect unfinished markup, preserving prices, inline examples and real code fences", async()=>{
  const {visibleAssistantText, StreamSnapshot} = await import("../stream-presentation.mjs");
  for(const body of ["<Row", "<message_b", "$$\\sqrt", "export const state = signal(1);", "| A | B |", "{item.value", "`partial <Row"]) {
    assert.equal(visibleAssistantText("Ready.\n\n"+body),"Ready.",body);
  }
  for(const prose of ["$299/night — [Book](https://example.com/?q=tokyo)", "$100-200 (tax = 10%)", "The value $x^2$ is positive", "let me compare flights", "Flights from $299 — [View](https://example.com/?q=tokyo)", "Deposit: $100 = 20%", "$100 or $105", "Use `<Row />` here", "2 < 10", "Given $x^2$", "```swift\nlet value = 2\n```"]) {
    assert.equal(visibleAssistantText(prose),prose);
  }
  assert.equal(visibleAssistantText("See [details](https://exa"),"See details");
  assert.equal(visibleAssistantText("Keep **these words"),"Keep these words");

  const stream = new StreamSnapshot();
  stream.append({generation:1, definitions:{A:"one"},componentResults:{a:{status:"pending"}}});
  stream.append({generation:2, definitions:{B:"two"},componentResults:{a:{status:"resolved",state:{title:"Ready"}}}});
  stream.append({generation:3, code:"visible"});
  assert.equal(stream.current.generation,3);
  assert.deepEqual(stream.current.definitions,{A:"one",B:"two"});
  assert.equal(stream.current.componentResults.a.state.title,"Ready");
  stream.reset();
  assert.equal(stream.current,null);
});

test("Cold conversation replay via loopback SSE and SQLite restores all ten presentations", async(t)=>{
  const {execFile}=await import("node:child_process");
  const {promisify}=await import("node:util");
  const {fileURLToPath}=await import("node:url");
  const dir=await mkdtemp(join(tmpdir(),"iui-cold-conversations-"));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const root=fileURLToPath(new URL("../../../",import.meta.url));
  const {stdout}=await promisify(execFile)(process.execPath,["examples/chat-agent/test/conversation.mjs","--out",join(dir,"run")],{cwd:root,timeout:45000});
  assert.match(stdout,/Cold replay 10\/10/);
});


test("An in-memory Playground never resolves the SQLite sentinel into a working-directory path", async(t)=>{
  const app=createAgentServer({skipDotEnv:true,sessionsDir:":memory:",
    env:{LLM_API_KEY:"", LLM_BASE_URL:"", LLM_MODEL:""}});
  t.after(()=>app.close());
  await app.ready;
  assert.equal(app.sessionStore.dbPath,":memory:");
});


test("Assistant examples ground costs and trips and demonstrate changed, tied and bounded tool states",()=>{
  function lesson(id) {
    const example=CHAT_AGENT_EXAMPLES.find(e=>e.id===id);
    const {payload}=compileMdx(example.idealMdx,{
      programId:id,components:AGENT_COMPONENTS,componentResults:example.sampleComponentResults,
      fallbackMarkdown:"",validateInitialRender:true,autoGenerateFallbackMarkdown:true
    });
    return payload;
  }
  const stay=lesson("rich-media-stays");
  const h1=stay.componentResults.h1.state.price.amount,h2=stay.componentResults.h2.state.price.amount;
  assert.ok(stay.fallbackMarkdown.includes("¥"+(h1*2).toLocaleString("en-US")));
  assert.ok(stay.fallbackMarkdown.includes("¥"+(h2*2-h1*2)));
  assert.match(stay.fallbackMarkdown,/噪声都没查到/);
  const trip=lesson("day-itinerary-weather-map");
  assert.doesNotMatch(trip.fallbackMarkdown,/阳光温和|风力不大|5.2 公里|18 分钟|¥22/);
  const map=renderPayloadToStore(trip).store.findElementsByType("map")[0];
  assert.equal(map.props.routes,undefined);
  assert.equal(map.props.markers.length,2);
  const formula=renderPayloadToStore(lesson("read-the-equation")).store.findElementsByType("math");
  assert.equal(formula.length,1);
  assert.equal(formula[0].props.block,true);
  const tool=lesson("capacity-break-even"),host=createSandboxHost(), store=new VirtualNodeStore();
  const initial=host.mount(tool.programId,tool.code);
  assert.ok(store.apply(initial.ops,1));
  const id=store.findElementsByType("slider")[0].props.onChange.$cb;
  for(const [people,fact] of [[1,"按人付省 ¥180"],[4,"两种都是 ¥240"],[10,"包场省 ¥360"],[3,"按人付省 ¥60"]]){
    const changed=host.dispatchCallback(tool.programId,id,[people],true);
    assert.equal(changed.error,undefined);
    store.apply(changed.ops,1);
    assert.ok(store.exportMarkdown().includes(fact),fact);
  }
  host.unmount(tool.programId);
});


test("Personal examples recalculate real local edits and preserve results across a fresh mount", async()=>{
  const { personalExamples } = await import("../../shared/personal-examples.mjs");
  const host=createSandboxHost();
  let updates = 0;
  for (const sample of personalExamples) {
    const {payload}=compileMdx(sample.mdx,{programId:sample.id,validateInitialRender:true,autoGenerateFallbackMarkdown:true,fallbackMarkdown:""});
    const store=new VirtualNodeStore();
    const first=host.mount(sample.id,payload.code);
    assert.equal(first.error,undefined);
    store.apply(first.ops,1);
    for(const [tag,event,arg,copy] of sample.checks) {
      const control=store.findElementsByType(tag)[0];
      const step=host.dispatchCallback(sample.id,control.props[event].$cb,arg===null?[]:[arg],true);
      assert.equal(step.error,undefined);
      assert.ok(step.ops.length>0);
      assert.equal(step.emittedActions?.length??0,0);
      store.apply(step.ops,1);
      assert.ok(store.exportMarkdown().includes(copy),sample.id+" "+copy);
      if (sample.id === "rooms" && copy === "收起明细") {
        const rows = store.findElementsByType("table")[0].props.rows;
        assert.deepEqual([...rows.map(item=>item.b)],["¥790","¥2,370","¥110","¥2,480","¥100"]);
        assert.equal(rows.at(-2).fee, "住宿合计");
        assert.ok(store.exportMarkdown().includes("余 ¥220"));
      }
      updates++;
    }
    if (sample.id === "rooms") {
      assert.equal(store.findElementsByType("table").length,0);
      assert.ok(store.exportMarkdown().includes("示例报价 · 1 晚合计 · 含清洁费，到店另备押金"));
      assert.ok(store.exportMarkdown().indexOf("示例报价") < store.exportMarkdown().indexOf("湖景大床房"));
    }
    if(sample.id==="packing"){
      assert.equal(store.findElementsByType("checkbox").length,4);
      assert.equal(store.findElementsByType("button")[0].props.disabled,true);
    }
    const state=host.exportProgramState(sample.id);
    host.unmount(sample.id);
    const fresh=host.mount(sample.id,payload.code,undefined,undefined,state);
    const cold=new VirtualNodeStore();
    cold.apply(fresh.ops,1);
    assert.equal(fresh.error,undefined);
    assert.equal(cold.exportMarkdown(),store.exportMarkdown());
    host.unmount(sample.id);
  }
  assert.equal(updates,15);
});


test("All local starters run in the right scenario and the two room photos resolve inside the Playground", async()=>{
  const {readFileSync} = await import("node:fs");
  const native=readFileSync(new URL("../apple/Sources/IUIChatShared/ChatModels.swift",import.meta.url),"utf8");
  for (const starter of STARTER_PROMPTS.filter(s=>s.language==="zh")) {
    assert.ok(native.includes(starter.prompt),starter.label);
    assert.equal(matchDemoScenario([{role:"user",content:starter.prompt}]),DEMO_SCENARIOS[starter.id]);
  }
  const { renderInteractivePlaygroundHtml }=await import("../playground-renderer.mjs");
  const {payload}=compileMdx(DEMO_SCENARIOS.rooms.mdx,{programId:"room-demo",fallbackMarkdown:"",validateInitialRender:true});
  const html=renderInteractivePlaygroundHtml(renderPayloadToStore(payload).store);
  assert.ok(html.includes('src="/media/lakeside.jpg"') && html.includes('src="/media/courtyard.jpg"'));
  assert.ok(!html.includes("gallery.intelligent-ui.local"));
});

test("Custom HTML serialization keeps field defaults and localizes accessible chart data", async () => {
  const { renderInteractivePlaygroundHtml } = await import("../playground-renderer.mjs");
  const { payload } = compileMdx(
    '<Textarea defaultValue="a & b" />\n\n<Chart data={[{x:"A",v:3}]} xAxis="x" series={[{type:"bar",dataKey:"v"}]} />',
    {programId:"html-fields", fallbackMarkdown:"", validateInitialRender:true}
  );
  const html = renderInteractivePlaygroundHtml(renderPayloadToStore(payload).store, false, "zh-CN");
  assert.match(html, /<textarea[^>]*>a &amp; b<\/textarea>/);
  assert.match(html, /查看数据 \(1\)/);
  assert.doesNotMatch(html, /View data/);
});
