import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { compileMdx } from "@intelligent-ui/compiler";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { AGENT_COMPOSITES, AGENT_MACRO_NAMES } from "../composites.mjs";
import { DEMO_SCENARIOS } from "../demo-scenarios.mjs";
import { adaptFlyaiResult, createFlyaiExecutor, flyaiCommandArguments } from "../flyai-tools.mjs";
import { formatFriendlyModelLabel, loadModelCatalog, resolveModelExecution } from "../model-catalog.mjs";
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

test("all 7 agent composite macros and all 4 demo scenarios compile cleanly", () => {
  assert.deepEqual(AGENT_MACRO_NAMES, [
    "Price",
    "ProductCard",
    "TransportCard",
    "Timeline",
    "WeatherCard",
    "Progress",
    "FollowUpBar",
  ]);

  for (const [key, scenario] of Object.entries(DEMO_SCENARIOS)) {
    const { payload } = compileMdx(scenario.mdx, {
      programId: `demo-${key}`,
      generation: 1,
      fallbackMarkdown: scenario.mdx,
      composites: AGENT_COMPOSITES,
      stripDisallowedProps: true,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
    });
    assert.equal(payload.version, 1);
    assert.equal(payload.body.mode, key === "budget" ? "interactive" : "static");
    assert.ok(payload.fallbackMarkdown.length > 20);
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
    LLM_MODEL: "dashscope/deepseek-v4.1-flash-1017",
  });
  assert.equal(liveCatalog.defaultModelId, "llm-default");
  assert.equal(liveCatalog.models.find((m) => m.id === "llm-default")?.label, "DeepSeek V4.1");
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
  assert.equal(compiled.payload.body.mode, "interactive");
  assert.ok(compiled.payload.body.code.includes('"row"'));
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
  assert.equal(weatherCompiled.payload.body.mode, "static");
  const weatherText = JSON.stringify(weatherCompiled.payload.body.ops);
  assert.ok(weatherText.includes("0°C"));
  assert.ok(!weatherText.includes("°C°"), `Double degree detected in WeatherCard ops: ${weatherText}`);
  assert.ok(!weatherText.includes("°°"), `Double degree detected in WeatherCard ops: ${weatherText}`);

  // 3. Open-Meteo 7-day forecast formatting & compliant Wikimedia User-Agent
  assert.ok(PUBLIC_TOOL_USER_AGENT.includes("IntelligentUI-ChatAgent/1.0"));
  const formatted = formatOpenMeteoForecast(
    { name: "Kyoto", country: "Japan", latitude: 35.01, longitude: 135.76 },
    {
      current: { temperature_2m: 3.2, relative_humidity_2m: 62, wind_speed_10m: 8.4, weather_code: 0 },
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

  // 4. Visual craft macro polish: FollowUpBar hairline ghost rows, ProductCard max 3 tags, Progress dark-safe track
  const polishMdx = `
<ProductCard title="Studio Chair" tags={["Oak", "Wool", "Handmade", "ExtraTag4", "ExtraTag5"]} price={{ amount: 640 }} />
<Progress value={50} label="Build" />
<FollowUpBar items={["First follow-up", "Second follow-up"]} />
`;
  const polishCompiled = compileMdx(polishMdx, {
    programId: "macro-visual-polish",
    generation: 1,
    fallbackMarkdown: "polish",
    composites: AGENT_COMPOSITES,
    stripDisallowedProps: true,
    validateInitialRender: true,
  });
  const polishStore = new VirtualNodeStore();
  polishStore.apply(polishCompiled.payload.body.ops, 1);
  const polishOpsJson = JSON.stringify(polishCompiled.payload.body.ops);
  assert.ok(polishOpsJson.includes("Handmade") && !polishOpsJson.includes("ExtraTag4"), "ProductCard should cap tags to <= 3");
  assert.ok(polishOpsJson.includes("rgba(142,142,147,0.22)"), "Progress track should use adaptive dark-safe fill");
  const followUpButtons = polishStore.findElementsByType("button").filter((b) => b.props.variant === "ghost");
  assert.equal(followUpButtons.length, 2, "FollowUpBar should render 2 hairline ghost buttons");
  assert.equal(followUpButtons[0]?.props.block, true);
  assert.equal(followUpButtons[0]?.props.iconEnd, "arrow-right");
  assert.ok(polishStore.findElementsByType("divider").length >= 1, "FollowUpBar should insert hairline dividers between rows");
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
  assert.equal(doneEv?.uiProgram?.body?.mode, "static");
  assert.equal(doneEv?.toolEvents?.length, 1);

  // 4. Verify Session List, Detail, and Cold Disk Reload Persistence
  const listRes = await (await fetch(`${base}/api/sessions`)).json();
  assert.equal(listRes.sessions.length, 1);
  assert.equal(listRes.sessions[0].id, sessionId);
  assert.equal(listRes.sessions[0].messageCount, 2);
  assert.ok(listRes.sessions[0].title.includes("Plan a 2-leg flight"));

  const detailRes = await (await fetch(`${base}/api/sessions/${sessionId}`)).json();
  assert.equal(detailRes.session.messages.length, 2);
  assert.equal(detailRes.session.messages[1].uiProgram.body.mode, "static");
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
  assert.equal(budgetDone?.uiProgram?.body?.mode, "interactive");

  const initialRender = await (await fetch(`${base}/api/render-html`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ uiProgram: budgetDone.uiProgram }),
  })).json();
  assert.ok(initialRender.html.includes("Estimated Total"));
  assert.ok(initialRender.html.includes("$1310"));
  assert.ok(initialRender.html.includes("data-iui-action="));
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
  assert.ok(updatedRender.html.includes("$1990"));
});
