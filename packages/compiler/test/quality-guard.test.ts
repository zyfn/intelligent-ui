import assert from "node:assert/strict";
import test from "node:test";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import {
  CompilerError,
  DEFAULT_PROMPT_EXAMPLES,
  closeStreamingMdx,
  compileMdx,
  compileWithRepair,
  createUISession,
  defineComponent,
  generateSystemPromptSchema,
} from "../dist-ts/index.js";

test("domain-agnostic 3-section prompt schema renders cleanly with priority-ordered host components and optional examples", () => {
  const prompt = generateSystemPromptSchema({
    components: {
      LowPriority: defineComponent({
        priority: 3,
        description: "Optional follow-up",
        source: `() => <Text>next</Text>`,
      }),
      HighPriority: defineComponent({
        priority: 1,
        description: "Entity stay card hydrated by short tool id",
        props: {
          id: { type: "string", required: true },
        },
        source: `(props) => <Card><Text>{String(props.id)}</Text></Card>`,
      }),
    },
  });

  // 100% domain-agnostic: zero hardcoded travel components when unregistered
  assert.ok(!prompt.includes("<ProductCard>"), "SDK prompt must not hardcode unregistered <ProductCard>");
  assert.ok(!prompt.includes("<TransportCard>"), "SDK prompt must not hardcode unregistered <TransportCard>");
  assert.ok(!prompt.includes("<WeatherCard>"), "SDK prompt must not hardcode unregistered <WeatherCard>");
  assert.ok(!prompt.includes("<FollowUp"), "SDK prompt must not hardcode unregistered <FollowUp>");
  assert.ok(!prompt.includes("Component Selection & Visual Rhythm"), "SDK prompt must omit Design Principles prose block");

  // Clean 4-part SSOT-driven structure: Rules -> Components -> Actions -> Examples
  assert.ok(prompt.includes('columns="sm|md|lg" — Equal-width grid (sm=3 cols, md=2 cols, lg=1 col)'));
  assert.ok(prompt.includes("scatter"), "Prompt should document scatter chart series");
  assert.ok(prompt.includes('layout="vertical|horizontal"'));
  assert.ok(prompt.includes("showValueLabels"));
  assert.ok(prompt.includes("stacked"));
  assert.ok(prompt.includes("## Actions"), "Prompt should document unified Action envelope");
  assert.ok(prompt.includes("issue_new_turn"), "Prompt should document issue_new_turn action");
  assert.ok(prompt.includes("context?"), "Prompt should document issue_new_turn context payload");
  assert.ok(!prompt.includes("open_url"), "LLM prompt must not expose server-only open_url internals");
  assert.ok(!prompt.includes("useComponentResult"), "LLM prompt must not leak internal useComponentResult API");
  assert.ok(!prompt.includes("image?, url?"), "LLM map markers prompt must not expose image/url URL fields");
  // SSOT enum sync checks: never drift from PRIMITIVES[].enumProps
  assert.ok(prompt.includes("center-center"), "StackItem placement must use SSOT 'center-center' enum");
  assert.ok(prompt.includes('align="start|center|end|stretch|baseline"'), "Row.align must include SSOT 'baseline'");
  assert.ok(prompt.includes('surface="clear|subtle|elevated"'), "Row/Col surface enum must be auto-emitted from SSOT");
  assert.ok(prompt.includes('fit="cover|contain"'), "Image.fit enum must be auto-emitted from SSOT");
  assert.ok(prompt.includes('inputType="text|number|email"'), "Input.inputType enum must be auto-emitted from SSOT");
  assert.ok(!prompt.includes("<Popover"), "Removed Popover primitives must not appear in prompt");
  assert.ok(!prompt.includes("<Collapsible>"), "Removed Collapsible primitive must not appear in prompt");
  assert.ok(!prompt.includes("<Loading"), "Host-only Loading primitive and skeleton sizing props must stay hidden from LLM prompt");
  assert.ok(prompt.includes("Lucide kebab-case"), "Icon prompt should use concise Lucide naming without dumping 52 icon strings");
  assert.ok(!prompt.includes("arrow-right|arrow-left|arrow-up"), "Icon prompt must not bloat context with 52 hardcoded icon names");
  assert.ok(prompt.includes('YYYY-MM-DD'), "DatePicker must state YYYY-MM-DD format");
  assert.ok(prompt.includes("Props: id: string"));
  assert.ok(prompt.indexOf("- <HighPriority>:") < prompt.indexOf("- <LowPriority>:"));
  assert.ok(prompt.indexOf("## Rules") < prompt.indexOf("## Components"));
  assert.ok(prompt.indexOf("### Host Components") < prompt.indexOf("### Data & Visualization"));
  assert.ok(prompt.indexOf("### Data & Visualization") < prompt.indexOf("### Layout"));
  assert.ok(prompt.indexOf("### Layout") < prompt.indexOf("### Content"));
  assert.ok(prompt.indexOf("### Content") < prompt.indexOf("### Actions"));
  assert.ok(prompt.indexOf("### Actions") < prompt.indexOf("### Interactive Controls & State"));
  assert.ok(prompt.indexOf("### Interactive Controls & State") < prompt.indexOf("\n## Actions\n"));
  assert.ok(prompt.indexOf("\n## Actions\n") < prompt.indexOf("\n## Examples\n"));

  // Host customization hooks (`preamble` + `additionalRules`)
  const customizedPrompt = generateSystemPromptSchema({
    preamble: "You are a financial analyst assistant.",
    additionalRules: ["Always cite filing quarter for revenue figures."],
    examples: false,
  });
  assert.ok(customizedPrompt.startsWith("You are a financial analyst assistant.\n\n# intelligent-ui Restricted MDX"));
  assert.ok(customizedPrompt.includes("- Always cite filing quarter for revenue figures."));

  // Built-in examples are domain-agnostic pure-primitive cases and compile cleanly
  assert.equal(DEFAULT_PROMPT_EXAMPLES.length, 2);
  for (const ex of DEFAULT_PROMPT_EXAMPLES) {
    assert.ok(prompt.includes(ex.userPrompt), `Expected universal example ${ex.id} in default prompt`);
    const compiledEx = compileMdx(ex.idealMdx, {
      programId: `default-example-${ex.id}`,
      fallbackMarkdown: ex.idealMdx,
      validateInitialRender: true,
    });
    assert.ok(compiledEx.payload.code.length > 0);
  }

  // Optional few-shot disable (`examples: false`) & read-only mode (`includeInteractiveForms: false`)
  const noExamplesPrompt = generateSystemPromptSchema({ examples: false, includeInteractiveForms: false });
  assert.ok(!noExamplesPrompt.includes("## Examples"), "examples: false must omit examples section");
  assert.ok(!noExamplesPrompt.includes("### Host Components"), "No host components section when none registered");
  assert.ok(!noExamplesPrompt.includes("### Interactive Controls & State"), "includeInteractiveForms: false hides controls & state");
  assert.ok(!noExamplesPrompt.includes("- <Slider>"), "includeInteractiveForms: false hides form controls");
  assert.ok(!noExamplesPrompt.includes("local `useState()` updates"), "includeInteractiveForms: false hides reactive state docs");
  assert.ok(noExamplesPrompt.includes("useAction()"), "useAction() remains available for Button/Pressable onClick");

  // Interactive example auto-filters when includeInteractiveForms is false
  const readOnlyWithExamples = generateSystemPromptSchema({ includeInteractiveForms: false });
  assert.ok(readOnlyWithExamples.includes("Plan A vs Plan B"));
  assert.ok(!readOnlyWithExamples.includes("Annual Savings Estimator"));

  const customExamplesPrompt = generateSystemPromptSchema({
    examples: [
      {
        id: "custom-case",
        scenario: "Custom host benchmark",
        userPrompt: "Show my custom summary",
        idealMdx: "Concise custom summary.",
      },
    ],
  });
  assert.ok(customExamplesPrompt.includes("Custom host benchmark"));
  assert.ok(customExamplesPrompt.includes("Concise custom summary."));
});

test("quality guard scrubs RESIDUAL_TOOL_MARKUP", () => {
  const scrubbed = compileMdx(
    `<Card><Title level={2}>Clean Title</Title></Card>\n<｜DSML｜function_calls><｜DSML｜invoke name="get_weather" /></｜DSML｜function_calls>\n<tool_call>{"name":"foo"}</tool_call>`,
    {
      programId: "q-tool-markup",
      fallbackMarkdown: "Clean Title",
      validateInitialRender: true,
    }
  );
  assert.ok(scrubbed.payload.code.length > 0);
  assert.ok(
    scrubbed.diagnostics?.some((d) => d.code === "RESIDUAL_TOOL_MARKUP"),
    "Expected RESIDUAL_TOOL_MARKUP warning diagnostic"
  );
});

test("render-time RENDER_ANOMALY fails compilation cleanly on static and interactive NaN", () => {
  assert.throws(
    () =>
      compileMdx(`<Card><Text>{"预计 " + Number("bad") + "小时" + Number("bad") + "分"}</Text></Card>`, {
        programId: "q-static-nan",
        fallbackMarkdown: "fallback",
        validateInitialRender: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "RENDER_ANOMALY"
  );

  assert.throws(
    () =>
      compileMdx(`const [rate] = useState(0);\n<Card><Text>{"¥" + (0 / rate)}</Text></Card>`, {
        programId: "q-interactive-nan",
        fallbackMarkdown: "fallback",
        validateInitialRender: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "RENDER_ANOMALY"
  );

  // When failOnRenderAnomaly is false, anomalies are reported as diagnostics instead of throwing
  const softOut = compileMdx(`<Card><Text>{"¥" + Number("oops")}</Text></Card>`, {
    programId: "q-soft-nan",
    fallbackMarkdown: "fallback",
    validateInitialRender: true,
    failOnRenderAnomaly: false,
  });
  assert.ok(softOut.diagnostics?.some((d) => d.code === "RENDER_ANOMALY"));
});

test("compileWithRepair executes 1 bounded repair round and falls back cleanly on unrecoverable failure", async () => {
  let repairCalls = 0;
  const repaired = await compileWithRepair(
    `<Card><Text>{"¥" + Number("bad")}</Text></Card>`,
    {
      programId: "q-repair-ok",
      fallbackMarkdown: "Price: ¥180",
      validateInitialRender: true,
    },
    async (diagnostics) => {
      repairCalls++;
      assert.equal(diagnostics[0]?.code, "RENDER_ANOMALY");
      return `<Card><Text>¥180</Text></Card>`;
    }
  );
  assert.equal(repairCalls, 1);
  assert.equal(repaired.repaired, true);
  assert.equal(repaired.fellBackToMarkdown, false);
  assert.ok(repaired.payload.code.length > 0);

  let failCalls = 0;
  const fellBack = await compileWithRepair(
    `<Card><UnknownComponent /></Card>`,
    {
      programId: "q-repair-fallback",
      fallbackMarkdown: "Safe markdown summary",
      validateInitialRender: true,
    },
    async () => {
      failCalls++;
      return `<Card><StillUnknown /></Card>`;
    }
  );
  assert.equal(failCalls, 1, "Must execute strictly 1 bounded repair round");
  assert.equal(fellBack.repaired, false);
  assert.equal(fellBack.fellBackToMarkdown, true);
  assert.ok(fellBack.payload.code.length > 0);
  assert.equal(fellBack.payload.fallbackMarkdown, "Safe markdown summary");
});

test("chart primitive accepts layout=horizontal, stacked=true, showValueLabels, and scatter series", () => {
  const { payload } = compileMdx(
    `<Chart xAxis="team" layout="horizontal" stacked={true} showValueLabels={true} data={[{ team: "A", a: 10, b: 20 }]} series={[{ type: "bar", dataKey: "a" }, { type: "scatter", dataKey: "b" }]} />`,
    {
      programId: "q-chart-extended",
      fallbackMarkdown: "Chart",
      validateInitialRender: true,
    }
  );
  assert.ok(payload.code.length > 0);
  assert.ok(payload.requiredPrimitives?.includes("chart"));
});

test("raw_jsx_leak catches malformed leaked JSX tags and triggers compileWithRepair without false positives in code spans", async () => {
  const hostComponents = {
    SummaryCard: defineComponent({
      props: { title: { type: "string", required: true } },
      source: `(props) => <Card><Text>{String(props.title)}</Text></Card>`,
    }),
  };
  const brokenMacro = `## Report\n\n<SummaryCard title="Q4" items={[{ label: "A", val: 12 }] />`;
  assert.throws(
    () =>
      compileMdx(brokenMacro, {
        programId: "q-raw-jsx-leak-component",
        fallbackMarkdown: "Report",
        components: hostComponents,
        validateInitialRender: true,
      }),
    (err: unknown) =>
      err instanceof CompilerError && err.code === "RENDER_ANOMALY" && err.message.includes("raw_jsx_leak")
  );

  // Native primitive leak is also caught with zero registered components
  const brokenPrimitive = `## Overview\n\n<Card variant="default" data={[{ a: 1 }] />`;
  assert.throws(
    () =>
      compileMdx(brokenPrimitive, {
        programId: "q-raw-jsx-leak-primitive",
        fallbackMarkdown: "Overview",
        validateInitialRender: true,
      }),
    (err: unknown) =>
      err instanceof CompilerError && err.code === "RENDER_ANOMALY" && err.message.includes("raw_jsx_leak")
  );

  // Backticked documentation of `<SummaryCard />` or `<Card />` must NOT trigger raw_jsx_leak
  const docOut = compileMdx(
    'Use `<SummaryCard />` or `<Card />` for layouts.\n\n```jsx\n<SummaryCard title="Demo" />\n```\n\n<Card><Text>Clean</Text></Card>',
    {
      programId: "q-code-span-ok",
      fallbackMarkdown: "Clean",
      components: hostComponents,
      validateInitialRender: true,
    }
  );
  assert.ok(docOut.payload.code.length > 0);

  // compileWithRepair automatically repairs a raw_jsx_leak typo in 1 shot
  let attempts = 0;
  const fixed = await compileWithRepair(
    brokenMacro,
    {
      programId: "q-raw-jsx-repair",
      fallbackMarkdown: "Report",
      components: hostComponents,
      validateInitialRender: true,
    },
    async (diags) => {
      attempts++;
      assert.equal(diags[0]?.code, "RENDER_ANOMALY");
      return `## Report\n\n<SummaryCard title="Q4" />`;
    }
  );
  assert.equal(attempts, 1);
  assert.equal(fixed.repaired, true);
  assert.equal(fixed.fellBackToMarkdown, false);
});

test("row.scrollable is an internalProp (rejected in raw LLM MDX, allowed in trusted host components)", () => {
  assert.throws(
    () =>
      compileMdx(`<Row scrollable={true}><Text>A</Text></Row>`, {
        programId: "internal-prop-row-scrollable",
        fallbackMarkdown: "A",
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "INTERNAL_PROP_DISALLOWED"
  );

  const compCompiled = compileMdx(`<MiniWeatherStrip />`, {
    programId: "internal-prop-trusted-ok",
    fallbackMarkdown: "Weather",
    validateInitialRender: true,
    components: {
      MiniWeatherStrip: defineComponent({
        source: `() => (
          <Row scrollable={true}>
            <Col align="center" surface="subtle" radius="lg"><Text>Mon</Text></Col>
            <Col align="center"><Text>Tue</Text></Col>
          </Row>
        )`,
      }),
    },
  });
  assert.ok(compCompiled.payload.code.length > 0);
});

test("progressive partial-JSX streaming salvages rows, array items, and text props mid-tag without waiting for />", () => {
  const host = createSandboxHost({ maxContexts: 1 });
  // 1. Table streams row-by-row as `rows={[ ...` arrives
  const partialTable = `<Table columns={[{ key: "city", label: "City" }, { key: "ms", label: "P50" }]} rows={[{ city: "Tokyo", ms: "14ms" }, { city: "Zurich", ms: "17ms" }, { city: "Syd`;
  const closedTable = closeStreamingMdx(partialTable);
  assert.equal(closedTable.wasAutoClosed, true);
  assert.ok(closedTable.closed.includes("<Table"));
  const compiledTable = compileMdx(partialTable, {
    programId: "stream-table-progressive",
    fallbackMarkdown: "Table",
    streaming: true,
    validateInitialRender: true,
  });
  const tableMount = host.mount("stream-table-progressive", compiledTable.payload.code);
  host.unmount("stream-table-progressive");
  assert.equal(tableMount.error, undefined);
  const tableOpsJson = JSON.stringify(tableMount.ops);
  assert.ok(tableOpsJson.includes("Tokyo") && tableOpsJson.includes("Zurich"), "Table must render already-streamed rows mid-tag");

  // 2. Host component (Timeline) streams title, completed steps, AND partially-typed description live
  const timelineDef = defineComponent({
    source: `(props) => (
      <Card>
        {props.title ? <Title level={3}>{String(props.title)}</Title> : null}
        {(Array.isArray(props.items) ? props.items : []).map((it, i) => (
          <Col key={String(i)}>
            <Text weight="semibold">{String(it.title || "")}</Text>
            {it.description ? <Text variant="caption">{String(it.description)}</Text> : null}
          </Col>
        ))}
      </Card>
    )`,
  });
  const partialTimeline = `<Timeline title="Day 1 · Kyoto" items={[{ title: "Kiyomizu-dera", description: "Early morning light." }, { title: "Ninenzaka", description: "Stone-paved all`;
  const compiledTimeline = compileMdx(partialTimeline, {
    programId: "stream-timeline-progressive",
    fallbackMarkdown: "Timeline",
    streaming: true,
    components: { Timeline: timelineDef },
    validateInitialRender: true,
  });
  const timelineMount = host.mount(
    "stream-timeline-progressive",
    compiledTimeline.payload.code,
    compiledTimeline.payload.definitions
  );
  host.unmount("stream-timeline-progressive");
  assert.equal(timelineMount.error, undefined);
  const timelineOpsJson = JSON.stringify(timelineMount.ops);
  assert.ok(timelineOpsJson.includes("Day 1 · Kyoto"));
  assert.ok(timelineOpsJson.includes("Kiyomizu-dera"));
  assert.ok(timelineOpsJson.includes("Ninenzaka"));
  assert.ok(timelineOpsJson.includes("Stone-paved all"), "Currently typing description inside partial array item should stream live");

  // 3. Partial atomic Image URL and partial container Badge enum are safely trimmed (never flash broken 404 or invalid enum)
  const partialImage = `<Card><Title level={2}>Gallery</Title><Image src="https://example.com/par`;
  const closedImage = closeStreamingMdx(partialImage);
  assert.ok(!closedImage.closed.includes("<Image"), "Partial Image URL must stay trimmed until complete");
  assert.ok(closedImage.closed.includes("<Title level={2}>Gallery</Title>"));

  const partialBadge = `<Card><Text>Hello</Text><Badge color="su`;
  const closedBadge = closeStreamingMdx(partialBadge);
  assert.ok(!closedBadge.closed.includes("<Badge"), "Partial container enum tag must stay trimmed until opening > closes");
});

test("enum tolerance: strict mode rejects invalid enum, stripDisallowedProps normalizes direction & drops bad enum with warning", () => {
  const badDirectionMdx = `<RadioGroup direction="horizontal" options={[{ value: "a", label: "A" }]} defaultValue="a" />`;
  assert.throws(
    () => compileMdx(badDirectionMdx, { programId: "enum-strict-dir", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "INVALID_PROP_VALUE"
  );

  const host = createSandboxHost({ maxContexts: 2 });
  const normalized = compileMdx(badDirectionMdx, {
    programId: "enum-tolerant-dir",
    fallbackMarkdown: "x",
    stripDisallowedProps: true,
  });
  const normMount = host.mount("enum-tolerant-dir", normalized.payload.code);
  assert.equal(normMount.error, undefined);
  const dirStore = new VirtualNodeStore();
  dirStore.apply(normMount.ops, 1);
  assert.equal(dirStore.findElementsByType("radio-group")[0]?.props.direction, "row");
  assert.ok(normalized.diagnostics?.some((d) => d.severity === "warning" && d.code === "NORMALIZED_PROP_VALUE"));

  const badVariantMdx = `<Card variant="floating"><Text color="neon">Hello</Text></Card>`;
  assert.throws(
    () => compileMdx(badVariantMdx, { programId: "enum-strict-var", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "INVALID_PROP_VALUE"
  );
  const dropped = compileMdx(badVariantMdx, {
    programId: "enum-tolerant-var",
    fallbackMarkdown: "x",
    stripDisallowedProps: true,
  });
  const dropMount = host.mount("enum-tolerant-var", dropped.payload.code);
  assert.equal(dropMount.error, undefined);
  const varStore = new VirtualNodeStore();
  varStore.apply(dropMount.ops, 1);
  assert.equal(varStore.findElementsByType("card")[0]?.props.variant, undefined);
  assert.equal(varStore.findElementsByType("text")[0]?.props.color, undefined);
  assert.equal(dropped.diagnostics?.filter((d) => d.code === "DROPPED_INVALID_ENUM_PROP").length, 2);
});

test("singleTilde disabled: numeric ranges (-1~3℃, 800~1500元) never become strikethrough while ~~strike~~ still works", () => {
  const { payload } = compileMdx("最低 -1~3℃，最高 11~14℃；预算 800~1500元，~~原价 2000~~。\n\n<Badge>ok</Badge>", {
    programId: "single-tilde-range",
    fallbackMarkdown: "x",
  });
  const host = createSandboxHost({ maxContexts: 1 });
  const mounted = host.mount("single-tilde-range", payload.code);
  assert.equal(mounted.error, undefined);
  const json = JSON.stringify(mounted.ops);
  assert.ok(json.includes("-1~3℃") && json.includes("11~14℃") && json.includes("800~1500元"));
  assert.ok(!json.includes("-1~~3℃"), "Single-tilde temperature range must not turn into ~~strikethrough~~");
  assert.ok(json.includes("~~原价 2000~~"), "Explicit double-tilde strikethrough must be preserved");
});

test("P0-1/P0-3/P1-5/P1-11: constructor escapes, ReDoS/default-param recursion, useState persistence, and Svg/component spread safety", () => {
  // P0-1: Destructuring constructor & computed ["con"+"structor"] escapes must fail closed
  const destructureExploit = `const { constructor: F } = () => {};\nconst leak = F("return typeof process")();\n<Text>{leak}</Text>`;
  assert.throws(
    () => compileMdx(destructureExploit, { programId: "p0-1-destructure", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_IDENTIFIER"
  );

  const computedExploit = `const fn = () => {};\nconst F = fn["con" + "structor"];\n<Text>{String(F("return typeof process")())}</Text>`;
  assert.throws(
    () =>
      compileMdx(computedExploit, {
        programId: "p0-1-computed",
        fallbackMarkdown: "x",
        autoGenerateFallbackMarkdown: true,
        validateInitialRender: true,
      }),
    (err: unknown) => err instanceof CompilerError
  );

  // P0-3: Regex literal & RegExp constructor rejected in untrusted MDX
  assert.throws(
    () => compileMdx(`const ok = /(a+)+$/.test("aaaa!");\n<Text>{String(ok)}</Text>`, { programId: "p0-3-regex", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_SYNTAX"
  );
  assert.throws(
    () => compileMdx(`const r = new RegExp("(a+)+$");\n<Text>{String(r)}</Text>`, { programId: "p0-3-regexp-ctor", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_IDENTIFIER"
  );

  // P0-3: Default-parameter recursion (both exponential tree & linear with tight budget) cannot bypass step-guard
  const defaultParamLoop = `const f = (n, a = n > 0 ? f(n - 1) : 0, b = n > 0 ? f(n - 1) : 0) => a + b;\nconst out = f(25);\n<Text>{String(out)}</Text>`;
  const compiledLoop = compileMdx(defaultParamLoop, {
    programId: "p0-3-default-param",
    fallbackMarkdown: "x",
    autoGenerateFallbackMarkdown: false,
    validateInitialRender: false,
  });
  const loopHost = createSandboxHost({ maxContexts: 2 });
  const loopRes = loopHost.mount("p0-3-default-param", compiledLoop.payload.code);
  assert.equal(loopRes.error?.code, "STEP_LIMIT_EXCEEDED");

  const linearDefaultLoop = compileMdx(`const f = (a = f()) => 0;\nconst out = f();\n<Text>{String(out)}</Text>`, {
    programId: "p0-3-default-param-linear",
    fallbackMarkdown: "x",
    maxSteps: 100,
    autoGenerateFallbackMarkdown: false,
    validateInitialRender: false,
  });
  assert.equal(loopHost.mount("p0-3-default-param-linear", linearDefaultLoop.payload.code).error?.code, "STEP_LIMIT_EXCEEDED");

  // P1-5: const [count, setCount] = useState(0) persists across clicks with a single stable key
  const { payload: useStatePayload } = compileMdx(
    `const [count, setCount] = useState(0);\n<Col><Text>{"Count=" + count}</Text><Button label="+" onClick={() => setCount(count + 1)} /></Col>`,
    { programId: "p1-5-usestate", fallbackMarkdown: "Count=0", validateInitialRender: true }
  );
  const stateHost = createSandboxHost({ maxContexts: 2 });
  const mounted = stateHost.mount("p1-5-usestate", useStatePayload.code);
  assert.equal(mounted.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(mounted.ops, 1);
  assert.ok(store.exportMarkdown().includes("Count=0"));
  for (let i = 1; i <= 5; i++) {
    const btn = store.findElementsByType("button")[0]!;
    const cbId = (btn.props.onClick as { $cb: number }).$cb;
    const step = stateHost.dispatchCallback("p1-5-usestate", cbId, []);
    assert.equal(step.error, undefined);
    store.apply(step.ops, i + 1);
    assert.ok(store.exportMarkdown().includes(`Count=${i}`), `Expected Count=${i}, got ${store.exportMarkdown()}`);
  }
  const snap = stateHost.exportProgramState("p1-5-usestate") as Record<string, unknown>;
  assert.deepEqual(Object.keys(snap ?? {}), ["count"]);

  // P1-11: Spread on <Svg> child & disallowed SVG child attr & spread on prop-less component throw CompilerError (not TypeError)
  assert.throws(
    () => compileMdx(`<Svg viewBox="0 0 20 20"><rect {...{ x: 1 }} /></Svg>`, { programId: "p1-11-svg-spread", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_SYNTAX"
  );
  assert.throws(
    () => compileMdx(`<Svg viewBox="0 0 20 20"><rect ONMOUSEOVER="alert(1)" /></Svg>`, { programId: "p1-11-svg-attr", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PROP"
  );
  assert.throws(
    () =>
      compileMdx(`<ZeroPropComp {...{ a: 1 }} />`, {
        programId: "p1-11-comp-spread",
        fallbackMarkdown: "x",
        components: {
          ZeroPropComp: defineComponent({ source: `() => <Text>ok</Text>` }),
        },
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_SYNTAX"
  );
});

test("Internal layout props remain restricted to trusted host components and custom layout enums are removed", () => {
  const options = {programId:"scope",fallbackMarkdown:"",stripDisallowedProps:false};
  for (const input of ['<Row grow={true} />','<Col grow={true} />','<Image src="https://example.com/a.jpg" size="thumb" />']) {
    assert.throws(() => compileMdx(input,options), (e:unknown) =>
      e instanceof CompilerError && e.code === "INTERNAL_PROP_DISALLOWED");
  }
  for (const input of ['<Row layout="balanced" />','<Col layout="columns" />','<Card layout="split" />']) {
    assert.throws(() => compileMdx(input,options), (e:unknown) =>
      e instanceof CompilerError && e.code === "UNKNOWN_PROP");
  }
  const components = { Sample: defineComponent({
    source: '() => <Card><Row gap="sm"><Col grow={true}><Text>A</Text></Col><Col><Text>B</Text></Col><Col grow={true}><Text>C</Text></Col></Row></Card>'
  }) };
  const {payload}=compileMdx("<Sample />",{...options,components,validateInitialRender:true});
  assert.ok(payload.definitions?.Sample);
});

test("Terminal strict validation rejects function-as-child and zero-visible-output programs while keeping streaming and non-text visuals valid", async () => {
  // 1. Parameterized helper function with JSX is never promoted to a broken implicit root (`return __iui.jsx(Fragment, null, preset)`)
  const fnHelperOnly = `const [n, setN] = useState(1);
const preset = (v) => <Button label={String(v)} onClick={() => setN(v)} />;`;
  assert.throws(
    () =>
      compileMdx(fnHelperOnly, {
        programId: "fn-helper-no-root",
        fallbackMarkdown: "",
        validateInitialRender: true,
        failOnRenderAnomaly: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "MISSING_JSX_ROOT"
  );

  // 2. Explicit function child, default-exported function identifier, null/empty fragment, empty container, or separator-only tree fail strict terminal validation with EMPTY_RENDER_OUTPUT
  const emptyCases = [
    `const [n] = useState(1);\nconst preset = () => <Text>{n}</Text>;\n<>{preset}</>`,
    `const [n] = useState(1);\nconst preset = (v) => <Button label={String(v)} />;\nexport default preset;`,
    `const [show] = useState(false);\n<>{show ? <Card><Text>Hi</Text></Card> : null}</>`,
    `<Col>{false ? <Text>Hi</Text> : null}</Col>`,
    `<MessageBreak />`,
    `<Divider />`,
    `<Image src="" alt="broken" />`,
    `<Icon name="" />`,
  ];
  for (const mdx of emptyCases) {
    assert.throws(
      () =>
        compileMdx(mdx, {
          programId: "empty-strict",
          fallbackMarkdown: "",
          validateInitialRender: true,
          failOnRenderAnomaly: true,
        }),
      (err: unknown) => err instanceof CompilerError && err.code === "EMPTY_RENDER_OUTPUT",
      `Expected EMPTY_RENDER_OUTPUT for: ${mdx}`
    );

    // Streaming compilation remains compatible and does not run terminal empty-output failure
    const streamingOut = compileMdx(mdx, {
      programId: "empty-streaming",
      fallbackMarkdown: "",
      streaming: true,
      validateInitialRender: true,
      failOnRenderAnomaly: true,
    });
    assert.ok(streamingOut.payload.code.length > 0);

    // Non-fatal mode surfaces structured EMPTY_RENDER_OUTPUT warning diagnostic
    const warned = compileMdx(mdx, {
      programId: "empty-warn",
      fallbackMarkdown: "",
      validateInitialRender: true,
      failOnRenderAnomaly: false,
    });
    assert.ok(
      warned.diagnostics?.some((d) => d.code === "EMPTY_RENDER_OUTPUT"),
      `Expected EMPTY_RENDER_OUTPUT warning diagnostic for: ${mdx}`
    );
  }

  // 3. UISession: streaming incomplete stays compatible; terminal finish/finishFrame/repair handles EMPTY_RENDER_OUTPUT deterministically
  const emptySession = createUISession({
    programId: "empty-session",
    throttleMs: 0,
    fallbackOnError: false,
    validateInitialRender: true,
    failOnRenderAnomaly: true,
  });
  // Streaming push does NOT fail on an empty conditional branch
  assert.ok(emptySession.push(`const [show] = useState(false);\n<>{show ? <Text>Hi</Text> : null}</>`));
  assert.equal(emptySession.finish(), null);
  assert.equal((emptySession.lastError as CompilerError)?.code, "EMPTY_RENDER_OUTPUT");

  // Streaming helper-before-root stays compatible once root JSX arrives later in the stream
  const progressiveHelper = createUISession({
    programId: "progressive-helper",
    throttleMs: 0,
    onlyWhenRichUI: true,
    validateInitialRender: true,
    failOnRenderAnomaly: true,
  });
  assert.equal(
    progressiveHelper.pushFrame(`const [n, setN] = useState(1);\nconst preset = (v) => <Button label={String(v)} onClick={() => setN(v)} />;\n`),
    null
  );
  const completedFrame = progressiveHelper.pushFrame(`<Card><Row>{preset(1)}{preset(2)}</Row></Card>`);
  assert.equal(completedFrame?.type, "ui_program");
  const progressiveFinal = progressiveHelper.finishFrame();
  assert.equal(progressiveFinal?.type, "ui_program");
  if (progressiveFinal?.type === "ui_program") {
    assert.equal(progressiveFinal.fellBack, false);
  }

  // Default fallbackOnError: true on finishFrame marks fellBack and records EMPTY_RENDER_OUTPUT in lastError
  const fallbackFrameSession = createUISession({
    programId: "empty-finish-frame-fallback",
    throttleMs: 0,
    onlyWhenRichUI: true,
    validateInitialRender: true,
    failOnRenderAnomaly: true,
  });
  fallbackFrameSession.pushFrame(`const [n] = useState(1);\nconst preset = () => <Text>{n}</Text>;\n<>{preset}</>`);
  const fallbackFinal = fallbackFrameSession.finishFrame();
  assert.equal(fallbackFinal?.type, "markdown");
  if (fallbackFinal?.type === "markdown") {
    assert.equal(fallbackFinal.fellBack, true);
  }
  assert.equal((fallbackFrameSession.lastError as CompilerError)?.code, "EMPTY_RENDER_OUTPUT");

  const repairSession = createUISession({
    programId: "empty-repair",
    throttleMs: 0,
    onlyWhenRichUI: true,
    validateInitialRender: true,
    failOnRenderAnomaly: true,
  });
  repairSession.pushFrame(`const [n] = useState(1);\nconst preset = () => <Text>{n}</Text>;\n<>{preset}</>`);
  let seenDiagCode = "";
  const repaired = await repairSession.finishFrameWithRepair(async (diags) => {
    seenDiagCode = diags[0]?.code ?? "";
    return `const [n] = useState(1);\n<Card><Text>{"Value " + n}</Text></Card>`;
  });
  assert.equal(seenDiagCode, "EMPTY_RENDER_OUTPUT");
  assert.equal(repaired?.type, "ui_program");
  if (repaired?.type === "ui_program") {
    assert.equal(repaired.repaired, true);
    assert.equal(repaired.fellBack, false);
  }

  // 4. Legitimate non-text & visual-only primitives (including empty fallbackMarkdown / no alt) MUST pass strict validation
  const LoadingCard = defineComponent({
    props: { id: { type: "string", required: true } },
    source: `(props) => {
      const env = useComponentResult(props.id);
      if (env.status === "pending") return <Loading variant="skeleton" />;
      return <Text>{String(env.state?.title || "")}</Text>;
    }`,
  });

  const validNonTextCases = [
    `<Map markers={[{ id: "p1", lat: 30.25, lng: 120.15 }]} />`,
    `<Image src="https://example.com/photo.jpg" aspectRatio={1.5} />`,
    `<Svg viewBox="0 0 100 100"><circle cx={50} cy={50} r={40} fill="#111" /></Svg>`,
    `<Chart xAxis="x" data={[{ x: "A", v: 10 }]} series={[{ type: "bar", dataKey: "v" }]} />`,
    `<Icon name="sun" />`,
    `<Slider min={1} max={5} value={3} />`,
    `<Button><Icon name="plus" /></Button>`,
  ];
  for (const mdx of validNonTextCases) {
    const ok = compileMdx(mdx, {
      programId: "valid-non-text",
      fallbackMarkdown: "",
      validateInitialRender: true,
      failOnRenderAnomaly: true,
    });
    assert.ok(ok.payload.code.length > 0, `Expected non-text primitive to pass: ${mdx}`);
  }

  // Pending host component rendering <Loading variant="skeleton" /> passes strict validation
  const pendingOk = compileMdx('<LoadingCard id="h1" />', {
    programId: "valid-pending-skeleton",
    fallbackMarkdown: "",
    components: { LoadingCard },
    componentResults: { h1: { status: "pending" } },
    validateInitialRender: true,
    failOnRenderAnomaly: true,
  });
  assert.ok(pendingOk.payload.code.length > 0);
});
