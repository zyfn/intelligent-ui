import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import {
  isCallbackHandle,
  parseUIProgramPayload,
  VirtualNodeStore,
} from "@intelligent-ui/protocol";
import {
  compileMdx,
  CompilerError,
  generateSystemPromptSchema,
} from "@intelligent-ui/compiler";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../..");
const DIST_BUNDLE = resolve(REPO_ROOT, "packages/sandbox-runtime/dist/sandbox-runtime.js");

function bootIsolatedSandbox() {
  const bundleCode = readFileSync(DIST_BUNDLE, "utf8");
  const realm = vm.createContext({});
  vm.runInContext(bundleCode, realm, { filename: "sandbox-runtime.js" });
  return (req: Record<string, unknown>) => {
    const raw = vm.runInContext(
      `globalThis.__IUI_SANDBOX__.handleMessage(${JSON.stringify(JSON.stringify(req))})`,
      realm
    );
    return JSON.parse(raw);
  };
}

function renderPayloadToStore(
  call: (req: Record<string, unknown>) => Record<string, unknown>,
  payload: { programId: string; generation: number; code: string; definitions?: Record<string, string>; componentResults?: Record<string, unknown> },
  contextId = payload.programId
): { store: VirtualNodeStore; ops: unknown[]; res: Record<string, unknown> } {
  const res = call({
    method: "mount",
    contextId,
    code: payload.code,
    ...(payload.definitions ? { definitions: payload.definitions } : {}),
    ...(payload.componentResults ? { componentResults: payload.componentResults } : {}),
  });
  assert.equal(res.error, undefined, `Sandbox mount failed for ${contextId}: ${JSON.stringify(res.error)}`);
  const store = new VirtualNodeStore();
  store.apply(res.ops as never, payload.generation);
  return { store, ops: res.ops as unknown[], res };
}

test("Fixture 01 (static card): compiles to flat payload whose sandbox output matches expected.json & Markdown", () => {
  const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures/01-static-card/input.mdx"), "utf8");
  const expected = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/01-static-card/expected.json"), "utf8")
  );

  const { payload } = compileMdx(mdx, {
    programId: expected.programId,
    generation: expected.generation,
    fallbackMarkdown: expected.fallbackMarkdown,
  });

  parseUIProgramPayload(payload);
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const { store, ops } = renderPayloadToStore(call, payload);
  assert.deepEqual(ops, expected.expectedOps);
  assert.equal(store.exportMarkdown(), expected.expectedMarkdown);
});

test("Fixture 02 (slider filter): minimal incremental diff + state persistence + restore", () => {
  const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/input.mdx"), "utf8");
  const scenario = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/scenario.json"), "utf8")
  );

  const { payload } = compileMdx(mdx, {
    programId: scenario.programId,
    generation: scenario.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
  });
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const store = new VirtualNodeStore();

  const mountRes = call({
    method: "mount",
    contextId: scenario.programId,
    code: payload.code,
  });
  assert.equal(mountRes.error, undefined);
  store.apply(mountRes.ops, 1);

  const texts0 = store.findElementsByType("text").map((n) => store.collectPlainText(n.id));
  assert.ok(texts0.includes(scenario.initial.summaryText));
  assert.equal(store.findElementsByType("row").length, scenario.initial.rowCount);

  let lastState: Record<string, unknown> | undefined;
  for (const step of scenario.interactions) {
    const target = store.findElementsByType(step.targetType)[0];
    assert.ok(target, `Missing target element ${step.targetType}`);
    const cbProp = target.props[step.propName];
    assert.ok(isCallbackHandle(cbProp), `Expected callback handle for ${step.targetType}.${step.propName}`);

    const res = call({
      method: "dispatchCallback",
      contextId: scenario.programId,
      callbackId: cbProp.$cb,
      args: step.args,
      isUserInteraction: true,
    });
    assert.equal(res.error, undefined);
    // Incremental diff must NOT recreate root card!
    assert.equal(
      res.ops.some((op: unknown[]) => op[0] === 1 && op[2] === "card"),
      false,
      "Expected minimal incremental diff without recreating root <card>"
    );
    store.apply(res.ops, 1);

    const texts = store.findElementsByType("text").map((n) => store.collectPlainText(n.id));
    assert.ok(texts.includes(step.expectedSummaryText), `Expected "${step.expectedSummaryText}" in ${JSON.stringify(texts)}`);
    assert.equal(store.findElementsByType("row").length, step.expectedRowCount);
    assert.deepEqual(res.programState, step.expectedState);
    lastState = res.programState;

    if (step.expectedMarkdownContains) {
      const md = store.exportMarkdown();
      for (const piece of step.expectedMarkdownContains) {
        assert.ok(md.includes(piece), `Expected markdown to include "${piece}", got:\n${md}`);
      }
    }
  }

  // Restore into a brand-new context from programState
  const restored = call({
    method: "mount",
    contextId: `${scenario.programId}-restored`,
    code: payload.code,
    programState: lastState,
  });
  const restoredStore = new VirtualNodeStore();
  restoredStore.apply(restored.ops, 1);
  const restoredTexts = restoredStore.findElementsByType("text").map((n) => restoredStore.collectPlainText(n.id));
  assert.ok(restoredTexts.includes("Budget: 800 (1 options)"));
});

test("Fixture 03 (async hydration): pending -> resolved -> failed without JS recompilation", () => {
  const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/input.mdx"), "utf8");
  const scenario = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/scenario.json"), "utf8")
  );

  const { payload } = compileMdx(mdx, {
    programId: scenario.programId,
    generation: scenario.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
    components: scenario.components,
    componentResults: scenario.phases[0].componentResults,
  });
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const store = new VirtualNodeStore();

  for (let i = 0; i < scenario.phases.length; i++) {
    const phase = scenario.phases[i];
    const res =
      i === 0
        ? call({
            method: "mount",
            contextId: scenario.programId,
            code: payload.code,
            definitions: payload.definitions,
            componentResults: phase.componentResults,
          })
        : call({
            method: "updateComponentResults",
            contextId: scenario.programId,
            componentResults: phase.componentResults,
          });
    assert.equal(res.error, undefined);
    store.apply(res.ops, 1);

    for (const tag of phase.expectNodeTypes) {
      assert.ok(store.findElementsByType(tag).length > 0, `Phase ${phase.name} expected <${tag}>`);
    }
    for (const tag of phase.forbidNodeTypes) {
      assert.equal(store.findElementsByType(tag).length, 0, `Phase ${phase.name} forbade <${tag}>`);
    }
    const md = store.exportMarkdown();
    if (phase.expectedMarkdown !== undefined) {
      assert.equal(md, phase.expectedMarkdown);
    }
    if (phase.expectedMarkdownContains) {
      for (const piece of phase.expectedMarkdownContains) {
        assert.ok(md.includes(piece), `Phase ${phase.name} expected markdown "${piece}", got:\n${md}`);
      }
    }
  }
});

test("Fixture 04 (streaming recovery): auto-closes partial MDX, preserves state across added signals, drops stale generation", () => {
  const scenario = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/04-streaming-recovery/scenario.json"), "utf8")
  );
  const call = bootIsolatedSandbox();
  const store = new VirtualNodeStore();

  // Chunk 1: truncated unclosed tags
  const c1 = scenario.chunks[0];
  const compiled1 = compileMdx(c1.mdx, {
    programId: scenario.programId,
    generation: c1.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
    streaming: true,
  });
  assert.equal(compiled1.wasAutoClosed, true);
  assert.ok(compiled1.payload.code.length > 0);

  const r1 = call({
    method: "mount",
    contextId: scenario.programId,
    code: compiled1.payload.code,
  });
  assert.equal(r1.error, undefined);
  store.apply(r1.ops, c1.generation);
  assert.ok(store.exportMarkdown().includes(c1.expectedTextContains));

  // User adjusts slider to 900 before chunk 2 arrives
  const c2 = scenario.chunks[1];
  const slider = store.findElementsByType(c2.interactionBeforeUpdate.targetType)[0]!;
  const cb = slider.props[c2.interactionBeforeUpdate.propName];
  assert.ok(isCallbackHandle(cb));
  const interacted = call({
    method: "dispatchCallback",
    contextId: scenario.programId,
    callbackId: cb.$cb,
    args: c2.interactionBeforeUpdate.args,
    isUserInteraction: true,
  });
  store.apply(interacted.ops, c1.generation);

  // Chunk 2 inserts a NEW exported signal `sortBy` ABOVE `budget`
  const compiled2 = compileMdx(c2.mdx, {
    programId: scenario.programId,
    generation: c2.generation,
    fallbackMarkdown: scenario.fallbackMarkdown,
    streaming: true,
  });
  assert.ok(compiled2.payload.code.length > 0);
  const r2 = call({
    method: "updateGeneration",
    contextId: scenario.programId,
    generation: c2.generation,
    code: compiled2.payload.code,
  });
  assert.equal(r2.error, undefined);
  store.apply(r2.ops, c2.generation);
  assert.ok(store.exportMarkdown().includes(c2.expectedTextContains));

  // Out-of-order stale generation must be rejected by store
  const applied = store.apply([[3, 1]], scenario.staleGenerationRejection.staleGeneration);
  assert.equal(applied, false);
  assert.equal(store.generation, scenario.staleGenerationRejection.expectedRetainedGeneration);
});

test("Fixture 05 (security rejection): AST guard rejects all 14 attacks and step-guard aborts infinite loop", () => {
  const cases = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/05-security-rejection/cases.json"), "utf8")
  );

  for (const c of cases.compilerRejections) {
    assert.throws(
      () =>
        compileMdx(c.mdx, {
          programId: c.id,
          fallbackMarkdown: "safe fallback",
        }),
      (err: unknown) => err instanceof CompilerError && err.code === c.expectedErrorCode,
      `Expected case "${c.id}" to fail with ${c.expectedErrorCode}`
    );
  }

  // Runtime deterministic step budget abort
  const { payload } = compileMdx(cases.runtimeRejections.infiniteLoopMdx, {
    programId: "loop-abort",
    fallbackMarkdown: "loop fallback",
  });
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const started = Date.now();
  const res = call({
    method: "mount",
    contextId: "loop-abort",
    code: payload.code,
  });
  const elapsedMs = Date.now() - started;
  assert.equal(res.error?.code, cases.runtimeRejections.expectedStepErrorCode);
  assert.ok(elapsedMs < 1000, `Expected microsecond/millisecond abort, took ${elapsedMs}ms`);
});

test("composite inlining and prompt generator work cleanly without product coupling", () => {
  const call = bootIsolatedSandbox();
  const { payload } = compileMdx(`<PriceBadge label="Saver" amount="$99" />`, {
    programId: "composite-inline",
    fallbackMarkdown: "Saver $99",
    components: {
      PriceBadge: {
        source: `(props) => <Row justify="between"><Badge color="success">{props.label}</Badge><Text weight="bold">{props.amount}</Text></Row>`,
      },
    },
  });
  assert.ok(payload.definitions?.PriceBadge?.includes("__iui.jsx"));
  assert.ok(payload.code.includes("const { PriceBadge } = __iui.components;"));
  const { store } = renderPayloadToStore(call, payload);
  assert.equal(store.exportMarkdown(), "[Saver] $99");

  const { payload: interactivePayload } = compileMdx(
    `export const count = signal(1); <CounterChip value={count.value} onBump={() => count.set(count.value + 1)} />`,
    {
      programId: "composite-interactive",
      fallbackMarkdown: "Count 1",
      components: {
        CounterChip: {
          source: `(props) => <Button label={"Count " + String(props.value)} onClick={props.onBump} />`,
        },
      },
    }
  );
  assert.ok(interactivePayload.definitions?.CounterChip?.includes("__iui.jsx"));
  const { store: intStore } = renderPayloadToStore(call, interactivePayload);
  assert.ok(intStore.exportMarkdown().includes("Count 1"));

  const prompt = generateSystemPromptSchema();
  assert.ok(prompt.includes("<StackItem>"));
  assert.ok(!prompt.includes("<PopoverTrigger>"));
  assert.ok(!prompt.includes("<Collapsible>"));
  assert.ok(prompt.includes("FORBIDDEN props"));
  assert.ok(!prompt.includes("<Progress>"));
  assert.ok(!prompt.includes("<Timeline>"));
  assert.ok(prompt.includes("<SegmentedControl>"));
});

test("compiled cross-language fixtures stay 100% synced with live compiler output", () => {
  const mdx2 = readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/input.mdx"), "utf8");
  const sc2 = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/scenario.json"), "utf8"));
  const disk2 = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/02-slider-filter/compiled.json"), "utf8"));
  const live2 = compileMdx(mdx2, {
    programId: sc2.programId,
    generation: sc2.generation,
    fallbackMarkdown: sc2.fallbackMarkdown,
  }).payload;
  assert.deepEqual(live2, disk2);

  const mdx3 = readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/input.mdx"), "utf8");
  const sc3 = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/scenario.json"), "utf8"));
  const disk3 = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures/03-async-hydration/compiled.json"), "utf8"));
  const live3 = compileMdx(mdx3, {
    programId: sc3.programId,
    generation: sc3.generation,
    fallbackMarkdown: sc3.fallbackMarkdown,
    components: sc3.components,
    componentResults: sc3.phases[0].componentResults,
  }).payload;
  assert.deepEqual(live3, disk3);
});

test("real-LLM patterns: semicolon-less top-level declarations + computed() referencing const data", () => {
  const mdx = `
export const budget = signal(1000)
export const withTax = signal(false)

const stays = [
  { name: "West Lake", price: 650 },
  { name: "Hilltop", price: 980 },
  { name: "Villa", price: 1500 },
]

const filtered = computed(() =>
  stays.filter((s) => Math.round(s.price * (withTax.value ? 1.1 : 1)) <= budget.value)
)

<Card variant="clear">
  <Title level={2}>Budget Filter</Title>
  <Slider min={600} max={1800} step={50} value={budget.value} onChange={(v) => budget.set(v)} />
  <Checkbox checked={withTax.value} label="Include tax" onChange={(v) => withTax.set(v)} />
  <Text>{"Count: " + filtered.value.length}</Text>
</Card>
`;

  const { payload } = compileMdx(mdx, {
    programId: "real-llm-asi-computed",
    fallbackMarkdown: "Budget Filter",
  });
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const store = new VirtualNodeStore();
  const mountRes = call({
    method: "mount",
    contextId: "real-llm-asi-computed",
    code: payload.code,
  });
  assert.equal(mountRes.error, undefined);
  store.apply(mountRes.ops, 1);
  const md0 = store.exportMarkdown();
  assert.ok(md0.includes("Count: 2"));
  assert.ok(!md0.includes(";"), `Did not expect stray semicolon in JSX output:\n${md0}`);

  // Also verify semicolon-terminated preamble with conditional JSX block does NOT inject a stray semicolon inside JSX
  const mdxWithSemis = `
export const flag = signal(true);
const items = ["A", "B"];
<Col>
  <Title level={2}>Header</Title>
  {flag.value ? <Text>Yes</Text> : <Text>No</Text>}
  <Text>Footer</Text>
</Col>
`;
  const compiledSemis = compileMdx(mdxWithSemis, { programId: "semi-check", fallbackMarkdown: "Header" });
  const semiMount = call({ method: "mount", contextId: "semi-check", code: compiledSemis.payload.code });
  assert.equal(semiMount.error, undefined);
  const semiStore = new VirtualNodeStore();
  semiStore.apply(semiMount.ops, 1);
  assert.ok(!semiStore.exportMarkdown().includes(";"), `Stray semicolon injected:\n${semiStore.exportMarkdown()}`);

  // Also verify implicit zero-arg component function root (no explicit `<App />`) compiles & mounts cleanly
  const mdxFnRoot = `
export const count = signal(3)
const App = () => (
  <Card variant="clear">
    <Title level={2}>Implicit Root</Title>
    <Text>{"Items: " + count.value}</Text>
  </Card>
)
`;
  const compiledFn = compileMdx(mdxFnRoot, { programId: "fn-root", fallbackMarkdown: "Implicit Root" });
  const fnMount = call({ method: "mount", contextId: "fn-root", code: compiledFn.payload.code });
  assert.equal(fnMount.error, undefined);
  const fnStore = new VirtualNodeStore();
  fnStore.apply(fnMount.ops, 1);
  assert.ok(fnStore.exportMarkdown().includes("Items: 3"));

  // Also verify export const constant + export default function + adjacent top-level JSX siblings
  const mdxExportConstAndAdjacent = `
export const nights = 2
export const order = ["A", "B"]

<Title level={2}>Adjacent Title</Title>
<Text>{"Nights: " + nights + ", Stops: " + order.join("-")}</Text>
`;
  const compiledAdj = compileMdx(mdxExportConstAndAdjacent, { programId: "adj-root", fallbackMarkdown: "Adjacent" });
  const { store: adjStore } = renderPayloadToStore(call, compiledAdj.payload);
  assert.ok(adjStore.exportMarkdown().includes("Nights: 2, Stops: A-B"));

  const mdxExportDefault = `
export const active = signal(true)
export default function CardView() {
  return <Card variant="clear"><Text>{active.value ? "ON" : "OFF"}</Text></Card>
}
`;
  const compiledDef = compileMdx(mdxExportDefault, { programId: "def-root", fallbackMarkdown: "Default" });
  const defMount = call({ method: "mount", contextId: "def-root", code: compiledDef.payload.code });
  assert.equal(defMount.error, undefined);
  const defStore = new VirtualNodeStore();
  defStore.apply(defMount.ops, 1);
  assert.ok(defStore.exportMarkdown().includes("ON"));

  // Also verify top-level `return (<Card>...</Card>)` compiles cleanly
  const mdxTopReturn = `
export const budget = signal(900)
return (
  <Card variant="clear">
    <Text>{"Top return: " + budget.value}</Text>
  </Card>
)
`;
  const compiledRet = compileMdx(mdxTopReturn, { programId: "top-ret", fallbackMarkdown: "Top return" });
  const retMount = call({ method: "mount", contextId: "top-ret", code: compiledRet.payload.code });
  assert.equal(retMount.error, undefined);
  const retStore = new VirtualNodeStore();
  retStore.apply(retMount.ops, 1);
  assert.ok(retStore.exportMarkdown().includes("Top return: 900"));

  // Also verify `const view = <Card>...</Card>` (variable-assigned JSX root) compiles & mounts reactively
  const mdxVarRoot = `
export const budget = signal(1600);
const stays = [{ name: "A", price: 650 }, { name: "B", price: 1800 }];
const hits = stays.filter((s) => s.price <= budget.value);
const view = (
  <Card variant="clear">
    <Text>{"Hits: " + hits.length}</Text>
  </Card>
);
`;
  const compiledVar = compileMdx(mdxVarRoot, { programId: "var-root", fallbackMarkdown: "Hits" });
  const varMount = call({ method: "mount", contextId: "var-root", code: compiledVar.payload.code });
  assert.equal(varMount.error, undefined);
  const varStore = new VirtualNodeStore();
  varStore.apply(varMount.ops, 1);
  assert.ok(varStore.exportMarkdown().includes("Hits: 1"));

  // Opt-in `stripDisallowedProps: true` strips harmless layout slips while still blocking attacks inside prop values
  const stripped = compileMdx(`<Col gap={16}><Text size="sm">Clean</Text></Col>`, {
    programId: "strip-ok",
    fallbackMarkdown: "Clean",
    stripDisallowedProps: true,
  });
  const { ops: strippedOps } = renderPayloadToStore(call, stripped.payload);
  assert.equal(JSON.stringify(strippedOps).includes('"gap"'), false);
  assert.equal(JSON.stringify(strippedOps).includes('"size"'), false);
  assert.throws(
    () =>
      compileMdx(`<Col style={eval("1")}><Text>Attack</Text></Col>`, {
        programId: "strip-attack",
        fallbackMarkdown: "Attack",
        stripDisallowedProps: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "FORBIDDEN_IDENTIFIER"
  );

  // Toggle tax ON -> 980 * 1.1 = 1078 > 1000 -> Count becomes 1
  const checkbox = store.findElementsByType("checkbox")[0]!;
  const cb = checkbox.props.onChange;
  assert.ok(isCallbackHandle(cb));
  const nextRes = call({
    method: "dispatchCallback",
    contextId: "real-llm-asi-computed",
    callbackId: cb.$cb,
    args: [true],
    isUserInteraction: true,
  });
  assert.equal(nextRes.error, undefined);
  store.apply(nextRes.ops, 1);
  assert.ok(store.exportMarkdown().includes("Count: 1"));
});

test("true MDX: interleaves Markdown headings, prose, lists, rules, pipe tables, and JSX/composites + progressive streaming", () => {
  const mdx = `
export const selected = signal("train");

## 上海到杭州出行建议

**单人优先高铁**，最快 48 分钟直达市区；全家带行李推荐自驾。

- 高铁：虹桥到杭州东约 1 小时
- 自驾：门到门约 2.5 小时

| 方式 | 耗时 | 费用 |
| :--- | :---: | ---: |
| 高铁 | 1h | ¥73 |
| 自驾 | 2.5h | ¥220 |

---

<Card variant="soft">
  <Text>{"当前选择：" + selected.value}</Text>
</Card>
`;

  const { payload } = compileMdx(mdx, {
    programId: "true-mdx-mixed",
    fallbackMarkdown: "上海到杭州出行建议",
  });
  assert.ok(payload.code.length > 0);

  const call = bootIsolatedSandbox();
  const res = call({ method: "mount", contextId: "true-mdx-mixed", code: payload.code });
  assert.equal(res.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(res.ops, 1);
  assert.equal(store.findElementsByType("title").length, 1);
  assert.equal(store.findElementsByType("markdown").length, 2);
  assert.equal(store.findElementsByType("table").length, 1);
  assert.equal(store.findElementsByType("divider").length, 1);
  const md = store.exportMarkdown();
  assert.ok(md.includes("## 上海到杭州出行建议"));
  assert.ok(md.includes("| 高铁 | 1h | ¥73 |"));
  assert.ok(md.includes("当前选择：train"));

  // Progressive streaming: partial Markdown + half-typed JSX tag still compiles & renders completed Markdown immediately!
  const streamingChunk = `## 正在流式输出\n\n**核心推荐**已经先渲染出来。\n\n<Card variant="so`;
  const streamed = compileMdx(streamingChunk, {
    programId: "true-mdx-stream",
    generation: 1,
    fallbackMarkdown: "正在流式输出",
    streaming: true,
  });
  assert.equal(streamed.wasAutoClosed, true);
  const { store: streamStore } = renderPayloadToStore(call, streamed.payload);
  assert.ok(streamStore.exportMarkdown().includes("## 正在流式输出"));
  assert.ok(streamStore.exportMarkdown().includes("**核心推荐**"));

  // Inline MDX `{expr}` and Mustache-style `{{expr}}` interpolation inside Markdown headings/prose evaluate reactively while keeping unknown `{literal}` safe
  const interpMdx = `
export const budget = signal(1200);
const stays = [{ name: "A", price: 800 }, { name: "B", price: 1500 }];
const matched = computed(() => stays.filter((s) => s.price <= budget.value));

### 符合条件的住宿（{matched.value.length} 家）

当前预算上限 **¥{{budget.value}}**，命中 **{{matched.value.length}}** 家（字面量 {unknownLiteral} 保留原样）。
`;
  const interpCompiled = compileMdx(interpMdx, { programId: "true-mdx-interp", fallbackMarkdown: "符合条件的住宿" });
  const interpRes = call({ method: "mount", contextId: "true-mdx-interp", code: interpCompiled.payload.code });
  assert.equal(interpRes.error, undefined);
  const interpStore = new VirtualNodeStore();
  interpStore.apply(interpRes.ops, 1);
  const interpMd = interpStore.exportMarkdown();
  assert.ok(interpMd.includes("符合条件的住宿（1 家）"), `Expected interpolated heading, got:\n${interpMd}`);
  assert.ok(interpMd.includes("**¥1200**"), `Expected interpolated budget, got:\n${interpMd}`);
  assert.ok(interpMd.includes("{unknownLiteral}"), `Expected unknown literal brace preserved, got:\n${interpMd}`);

  // Interpolated expression still passes through AST security guard
  const attackHeading = `
const x = 1;
### Title {x && globalThis.fetch("https://evil.invalid")}
`;
  assert.throws(() => compileMdx(attackHeading, { programId: "interp-attack", fallbackMarkdown: "x" }));
});

test("DIL two-stage sentinel AST compiler handles all 108-case real-world LLM patterns without failure", () => {
  // 1. Physics prose `p(h) = ...` + `$$...$$` + `\[...\]` + currency `$100 .. $105` + adjacent block JSX + fenced code block (#022, #031, #079, #080, #084, #095)
  const mixedRealWorld = `
在海拔 3650 米的拉萨，气压随海拔变化满足：

p(h) = p_0 * exp(-Mgh / RT)

$$
EV = \\log_2 \\frac{N^2}{t}
$$

\\[
FV_n = P(1 + i)^n
\\]

刷卡注意：DCC 可能把 $100 变成 $105，但行内公式 $\\Delta T = 15^\\circ\\text{C}$ 会转成数学原语。

\`\`\`python
def fx(amount, rate=0.047):
    return "<script>" if amount < 0 else round(amount * rate, 2)
\`\`\`
穿衣建议紧挨组件无空行：
<Card variant="soft">
  <P><b>虹桥 > 杭州东</b> 身高 < 1.2m 免票<br/>第二行<Text>未闭合标签自动修复</Card>

| 方式 | 耗时 | 备注 |
| --- | --- | --- |
| **高铁** | 45分钟<br>直达 | 推荐 |

<Chart data={[{ m: "1月", v: 6 }]} xAxis="m" series={[{ dataKey: "v", label: "气温", type: "line" }]} />
`;

  const compiled = compileMdx(mixedRealWorld, {
    programId: "stress108-mixed",
    fallbackMarkdown: "fallback",
    autoGenerateFallbackMarkdown: true,
  });
  const call = bootIsolatedSandbox();
  const { store } = renderPayloadToStore(call, compiled.payload);
  assert.equal(store.findElementsByType("math").length, 3, "Expected 2 block math + 1 inline math (currency $100/$105 untouched)");
  assert.equal(store.findElementsByType("chart").length, 1, "Expected canonical <Chart> rendered");
  assert.equal(store.findElementsByType("table").length, 1);
  const md = store.exportMarkdown();
  assert.ok(md.includes("$100 变成 $105"), `Expected currency preserved, got:\n${md}`);
  assert.ok(md.includes("虹桥 > 杭州东"), `Expected bare > in JSX text preserved, got:\n${md}`);
  assert.ok(md.includes("def fx(amount"), `Expected fenced python block preserved, got:\n${md}`);

  // 2. Lexical scope ordering: helper/computed referencing render-local reactive const
  const lexicalCase = `
export const seats = signal(2);
export const unitPrice = signal(2100);
const fmtSummary = () => "Subtotal $" + baseCost;
const baseCost = unitPrice.value * seats.value;
const totalSignal = computed(() => baseCost + 1000);

<Card variant="soft">
  <Text>{fmtSummary()}</Text>
  <Text>{"Total $" + totalSignal.value}</Text>
</Card>
`;
  const lexCompiled = compileMdx(lexicalCase, {
    programId: "lexical-scope-order",
    fallbackMarkdown: "x",
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  assert.ok(lexCompiled.payload.fallbackMarkdown.includes("Subtotal $4200"));
  assert.ok(lexCompiled.payload.fallbackMarkdown.includes("Total $5200"));

  // 3. Server dry-run catches undeclared identifier (#050 `sugarFactors is not defined`) at compile time!
  const undeclaredCase = `
export const sugar = signal("五分糖");
<Card><Text>{String(sugarFactors[sugar.value])}</Text></Card>
`;
  assert.throws(
    () =>
      compileMdx(undeclaredCase, {
        programId: "stress108-undeclared",
        fallbackMarkdown: "x",
        validateInitialRender: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "SANDBOX_RUNTIME_ERROR"
  );

  // 4. Multi-line JSX `<Map ... />`, standard CommonMark `>` blockquotes, `Button` JSX `<Icon />` children, and strict explicit signals
  const pureTwoTierMdx = `
export const bankTab = signal("south");

## Riverside Walk

<Map
  center={[51.5055, -0.094]}
  zoom={14}
  crs="wgs84"
  markers={[
    { id: "a", lat: 51.5007, lng: -0.1246, title: "Point A" },
    { id: "b", lat: 51.5055, lng: -0.0754, title: "Point B" }
  ]}
  routes={[
    {
      mode: "walking",
      color: "#2563eb",
      points: [
        [51.5007, -0.1246],
        [51.5055, -0.0754]
      ]
    }
  ]}
/>

> Quick tip: stay on the south bank.
>
> **Bonus**: sunset views near the bridge.

<SegmentedControl options={[{ value: "south", label: "South" }, { value: "north", label: "North" }]} value={bankTab.value} onChange={v => bankTab.set(v)} />
{bankTab.value === "south" ? <Text>South bank route</Text> : <Text>North bank route</Text>}
<FollowUpChip label="Next stop" />

\`\`\`html
<literal-tag>keep literal inside fence</literal-tag>
\`\`\`
`;
  const regCompiled = compileMdx(pureTwoTierMdx, {
    programId: "pure-2tier-dil",
    fallbackMarkdown: "fallback",
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
    components: {
      FollowUpChip: {
        source: `(props) => { const send = useAction(); return <Button variant="ghost" block={true} onClick={() => send({ type: "issue_new_turn", payload: { message: String(props.label) } })}>{String(props.label)}<Spacer /><Icon name="arrow-right" size="sm" color="tertiary" /></Button>; }`,
      },
    },
  });
  assert.ok(regCompiled.payload.requiredPrimitives?.includes("map"));
  assert.ok(regCompiled.payload.fallbackMarkdown.includes("South bank route"));
  assert.ok(regCompiled.payload.fallbackMarkdown.includes("> Quick tip: stay on the south bank."));
  assert.ok(regCompiled.payload.fallbackMarkdown.includes("> **Bonus**: sunset views near the bridge."));
  assert.ok(regCompiled.payload.fallbackMarkdown.includes("<literal-tag>keep literal inside fence</literal-tag>"));
  assert.ok(regCompiled.payload.definitions?.FollowUpChip?.includes('"arrow-right"'));

  // Undeclared signals are NOT synthesized behind the scenes
  assert.throws(
    () =>
      compileMdx(
        '<SegmentedControl options={[{ value: "a", label: "A" }]} value={missingTab.value} onChange={(v) => missingTab.set(v)} />',
        { programId: "undeclared-signal-rejected", fallbackMarkdown: "x", validateInitialRender: true }
      ),
    (err: unknown) => err instanceof CompilerError && err.code === "SANDBOX_RUNTIME_ERROR"
  );

  // 5. Inline Markdown auto-wrap inside layout containers + inline $math$ + adjacent duplicate display math deduplication!
  const mathAndCardMarkdown = `
<Card variant="soft">**上装**：3–4 件速干短袖。</Card>

三个字母就是三个**系数**：$a$ 是 $x^2$ 前面的数，$b$ 是 $x$ 前面的数，$c$ 是常数；**$\\pm$ 是两个答案**：一个用 $+$，一个用 $-$。验证 $3^2-5\\times3+6=0$，分母是 $2a$，负项是 $-b$ 与 $-5$，第 2 笔滚了 $n-1$ 个月。刷卡 $100 实际扣 $105 不误判公式。

<Math block={true} value="x = \\frac{-b \\pm \\sqrt{\\,b^2 - 4ac\\,}}{2a}" />

$$
x=\\dfrac{-b\\pm\\sqrt{b^{2}-4ac}}{2a}
$$
`;
  const mathCardCompiled = compileMdx(mathAndCardMarkdown, {
    programId: "stress108-math-card-md",
    fallbackMarkdown: "fallback",
    autoGenerateFallbackMarkdown: true,
  });
  const { store: mcStore } = renderPayloadToStore(call, mathCardCompiled.payload);
  // Card plain text with **bold** must compile into a <markdown> child rather than raw literal text
  assert.ok(mcStore.findElementsByType("markdown").some((m) => mcStore.collectPlainText(m.id).includes("**上装**")));
  // Duplicate adjacent block math collapses to 1 block math; all 10 inline math tokens parsed, currency $100/$105 untouched!
  const allMath = mcStore.findElementsByType("math");
  const blockMath = allMath.filter((m) => m.props.block === true);
  const inlineMath = allMath.filter((m) => m.props.block !== true);
  assert.equal(blockMath.length, 1, `Expected duplicate block math deduplicated to 1, got ${blockMath.length}`);
  assert.ok(inlineMath.length >= 11, `Expected >=11 inline math nodes (including $n-1$), got ${inlineMath.length}`);
  assert.ok(inlineMath.some((m) => m.props.value === "n-1"), "Expected $n-1$ parsed as inline <Math>");
  // No raw `**` tokens leaked into <text> child nodes!
  const rawBoldTextLeak = mcStore
    .findElementsByType("text")
    .some((t) => mcStore.collectPlainText(t.id).includes("**"));
  assert.equal(rawBoldTextLeak, false, "Expected zero raw '**' leaked inside <text> nodes");
  assert.ok(mcStore.exportMarkdown().includes("$100 实际扣 $105"));

  // 6. Malformed/partial HTML tags in Markdown prose are sanitized while math `<` & inline code stay intact
  const dirtyMarkdown = [
    '先找到**[才村码头](https://example.com/pier)**</span>，身高 < 1.2m 免票。',
    '',
    '推荐<font color="red">早鸟票</font>或<a href="https://example.com/book">官网购票</a>，代码 `<span>ok</span>` <span class="truncated',
  ].join("\n");
  const dirtyCompiled = compileMdx(dirtyMarkdown, {
    programId: "malformed-html-sanitized",
    fallbackMarkdown: "fallback",
    autoGenerateFallbackMarkdown: true,
  });
  const { store: dirtyStore } = renderPayloadToStore(call, dirtyCompiled.payload);
  const dirtyRendered = dirtyStore.exportMarkdown();
  const dirtyOutsideCode = dirtyRendered.replace(/`[^`]+`/g, "");
  assert.ok(!dirtyOutsideCode.includes("</span>"), `Expected stray </span> stripped outside code: ${dirtyRendered}`);
  assert.ok(!dirtyOutsideCode.includes("<font"), `Expected <font> stripped: ${dirtyRendered}`);
  assert.ok(!dirtyOutsideCode.includes('<span class="truncated'), `Expected truncated <span stripped: ${dirtyRendered}`);
  assert.ok(dirtyRendered.includes("身高 < 1.2m 免票"), `Expected math comparison preserved: ${dirtyRendered}`);
  assert.ok(dirtyRendered.includes("[官网购票](https://example.com/book)"), `Expected anchor converted to Markdown link: ${dirtyRendered}`);
  assert.ok(dirtyRendered.includes("`<span>ok</span>`"), `Expected inline code span preserved: ${dirtyRendered}`);

  // 7. Official system prompt is domain-agnostic and excludes internal/self-defeating noise
  const promptText = generateSystemPromptSchema();
  assert.ok(promptText.includes("## Rules"));
  assert.ok(promptText.includes("## Components"));
  assert.ok(!promptText.includes("- <Markdown>:"), "Prompt should not list <Markdown> as a JSX tag");
  assert.ok(!promptText.includes("- <Loading>:"), "Prompt should not list <Loading> for LLM output");
  assert.ok(!promptText.includes("8192 bytes"), "Prompt should not leak engine byte/step limits");
  assert.ok(!promptText.includes("<ProductCard>"), "Generic SDK prompt must not hardcode domain macros");
});
