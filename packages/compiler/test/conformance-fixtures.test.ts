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
  closeStreamingMdx,
  compileMdx,
  CompilerError,
  defineComponent,
  generateSystemPromptSchema,
  type ComponentRegistry,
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

const SHOWCASE_MACROS: ComponentRegistry = {
  ShowcaseCard: defineComponent({
    version: "1.2.0",
    description: "Host card using orthogonal macro-only layout props",
    props: {
      title: { type: "string", required: true },
      imageUrl: { type: "string", required: true },
      ctaLabel: { type: "string", required: true },
    },
    source: `(props) => {
      const dispatch = useAction();
      return (
        <Card variant="default">
          <Row align="stretch">
            <Image src={String(props.imageUrl)} alt={String(props.title)} size="thumb" aspectRatio={0.67} radius="md" />
            <Col grow={true} justify="between">
              <Col>
                <Title level={3}>{String(props.title)}</Title>
                <Row grow={true} align="center">
                  <Icon name="circle" size="xs" color="secondary" />
                  <Divider variant="dashed" />
                  <Icon name="sparkles" size="sm" color="info" />
                  <Divider variant="dashed" />
                  <Icon name="circle" size="xs" color="secondary" />
                </Row>
              </Col>
              <Button
                variant="solid"
                color="primary"
                pill={true}
                onClick={() => dispatch({ type: "issue_new_turn", payload: { message: String(props.ctaLabel) } })}
              >
                {String(props.ctaLabel)}
                <Icon name="arrow-right" size="sm" />
              </Button>
            </Col>
          </Row>
        </Card>
      );
    }`,
  }),
};

const NESTED_MACROS: ComponentRegistry = {
  MetricRow: defineComponent({
    version: "1.0.0",
    description: "Key-value metric row",
    props: {
      label: { type: "string", required: true, description: "Metric label" },
      value: { type: "string", required: true, description: "Formatted metric value" },
    },
    source: `(props) => (
      <Row justify="between" align="center">
        <Text color="secondary">{String(props.label)}</Text>
        <Text weight="semibold">{String(props.value)}</Text>
      </Row>
    )`,
  }),
  SummaryCard: defineComponent({
    version: "1.0.0",
    description: "Card composing MetricRow",
    props: {
      heading: { type: "string", required: true },
      metricLabel: { type: "string", required: true },
      metricValue: { type: "string", required: true },
    },
    source: `(props) => (
      <Card variant="default">
        <Title level={3}>{String(props.heading)}</Title>
        <MetricRow label={props.metricLabel} value={props.metricValue} />
      </Card>
    )`,
  }),
};

test("Golden conformance fixtures 06–16 compile, validate, execute, and export Markdown cleanly", () => {
  const staticFixtures = [
    "06-markdown-blockquote",
    "07-table-comparison",
    "08-chart-series",
    "09-map-routes",
    "10-svg-vector",
    "11-math-latex",
    "15-orthogonal-layout-buttons",
  ];

  const call = bootIsolatedSandbox();

  for (const dir of staticFixtures) {
    const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "input.mdx"), "utf8");
    const sc = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "scenario.json"), "utf8"));
    const { payload } = compileMdx(mdx, {
      programId: sc.programId,
      generation: sc.generation,
      fallbackMarkdown: "fallback",
      autoGenerateFallbackMarkdown: true,
      components: sc.usesShowcaseMacro ? SHOWCASE_MACROS : undefined,
    });
    parseUIProgramPayload(payload);
    assert.ok(payload.code.length > 0, `Fixture ${dir} code`);
    if (sc.expectedRequiredPrimitives) {
      assert.deepEqual(payload.requiredPrimitives, sc.expectedRequiredPrimitives, `Fixture ${dir} requiredPrimitives`);
    }
    const mounted = call({
      method: "mount",
      contextId: sc.programId,
      code: payload.code,
      ...(payload.definitions ? { definitions: payload.definitions } : {}),
    });
    assert.equal(mounted.error, undefined, `Fixture ${dir} mount failed: ${JSON.stringify(mounted.error)}`);
    const store = new VirtualNodeStore();
    store.apply(mounted.ops, payload.generation);
    for (const tag of sc.expectedNodeTypes as string[]) {
      assert.ok(store.findElementsByType(tag).length > 0, `Fixture ${dir} expected <${tag}>`);
    }
    const md = store.exportMarkdown();
    for (const piece of sc.expectedMarkdownContains as string[]) {
      assert.ok(md.includes(piece), `Fixture ${dir} expected markdown "${piece}", got:\n${md}`);
    }
  }

  const interactiveFixtures = [
    "12-tabs-panel",
    "13-select-datepicker",
    "16-nested-macros-host-context",
  ];

  for (const dir of interactiveFixtures) {
    const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "input.mdx"), "utf8");
    const sc = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "scenario.json"), "utf8"));
    const { payload } = compileMdx(mdx, {
      programId: sc.programId,
      generation: sc.generation,
      fallbackMarkdown: "fallback",
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
      components: dir === "16-nested-macros-host-context" ? NESTED_MACROS : undefined,
    });
    parseUIProgramPayload(payload);
    assert.ok(payload.code.length > 0, `Fixture ${dir} expected compiled code`);

    const store = new VirtualNodeStore();
    const mounted = call({
      method: "mount",
      contextId: sc.programId,
      code: payload.code,
      ...(payload.definitions ? { definitions: payload.definitions } : {}),
    });
    assert.equal(mounted.error, undefined, `Fixture ${dir} mount failed: ${JSON.stringify(mounted.error)}`);
    store.apply(mounted.ops, sc.generation);
    for (const tag of sc.expectedNodeTypes as string[]) {
      assert.ok(store.findElementsByType(tag).length > 0, `Fixture ${dir} expected <${tag}>`);
    }
    const initMd = store.exportMarkdown();
    for (const piece of sc.initialMarkdownContains as string[]) {
      assert.ok(initMd.includes(piece), `Fixture ${dir} expected initial "${piece}", got:\n${initMd}`);
    }

    if (sc.interaction) {
      const target = store.findElementsByType(sc.interaction.targetType)[0];
      assert.ok(target, `Fixture ${dir} missing target ${sc.interaction.targetType}`);
      const cb = target.props[sc.interaction.propName];
      assert.ok(isCallbackHandle(cb));
      const res = call({
        method: "dispatchCallback",
        contextId: sc.programId,
        callbackId: cb.$cb,
        args: sc.interaction.args,
        isUserInteraction: true,
      });
      assert.equal(res.error, undefined);
      store.apply(res.ops, sc.generation);
      const nextMd = store.exportMarkdown();
      for (const piece of sc.interaction.expectedMarkdownContains as string[]) {
        assert.ok(nextMd.includes(piece), `Fixture ${dir} expected post-interaction "${piece}", got:\n${nextMd}`);
      }
    }

    if (sc.hostContextUpdate) {
      const res = call({
        method: "updateHostContext",
        contextId: sc.programId,
        hostContext: sc.hostContextUpdate,
      });
      assert.equal(res.error, undefined);
      store.apply(res.ops, sc.generation);
      const ctxMd = store.exportMarkdown();
      for (const piece of sc.updatedMarkdownContains as string[]) {
        assert.ok(ctxMd.includes(piece), `Fixture ${dir} expected post-context "${piece}", got:\n${ctxMd}`);
      }
      assert.deepEqual(res.programState, { "mdx-signals": { count: 2 } });
    }
  }
});

test("Delta 2: two-level compiler visibility (LLM-strict rejects/strips macro-only props; host macros allow them with pinpoint line:col errors)", () => {
  const sc17 = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/17-macro-only-visibility/scenario.json"), "utf8")
  );
  // 1. All internal props/enums MUST be rejected in LLM-authored MDX with INTERNAL_PROP_DISALLOWED or FORBIDDEN_PROP + line/col
  for (const mdx of sc17.internalPropRejections as string[]) {
    assert.throws(
      () => compileMdx(mdx, { programId: "llm-strict", fallbackMarkdown: "x" }),
      (err: unknown) =>
        err instanceof CompilerError &&
        (err.code === "INTERNAL_PROP_DISALLOWED" || err.code === "FORBIDDEN_PROP") &&
        err.line === 1,
      `Expected INTERNAL_PROP_DISALLOWED/FORBIDDEN_PROP for LLM MDX: ${mdx}`
    );
    // And stripDisallowedProps: true gracefully strips them instead of dropping the whole card
    const stripped = compileMdx(mdx, {
      programId: "llm-strip",
      fallbackMarkdown: "x",
      stripDisallowedProps: true,
    });
    const call = bootIsolatedSandbox();
    const mounted = call({ method: "mount", contextId: "llm-strip", code: stripped.payload.code });
    assert.equal(mounted.error, undefined);
    const serialized = JSON.stringify(mounted.ops);
    assert.equal(serialized.includes('"grow"'), false);
    assert.equal(serialized.includes('"scrollable"'), false);
    assert.equal(serialized.includes('"gap"'), false);
    assert.equal(serialized.includes('"size"'), false);
  }

  // 2. Prompt generator hides all macro-only props from LLM
  const prompt = generateSystemPromptSchema({ components: NESTED_MACROS });
  assert.ok(!prompt.includes("iconEnd"));
  assert.ok(!prompt.includes("scrollable"));
  assert.ok(!prompt.includes("grow"));
  assert.ok(!prompt.includes("visibleItems"));
  assert.ok(!prompt.includes("columnSizing"));
  assert.ok(prompt.includes("label: string (Metric label)"));
  assert.ok(prompt.includes("## Rules"));

  // 3. Invalid enum values on both LLM MDX and host macros fail with INVALID_PROP_VALUE + pinpoint (line, col)
  assert.throws(
    () => compileMdx('<Card>\n  <Button variant="neon" label="Go" />\n</Card>', { programId: "enum-1", fallbackMarkdown: "x" }),
    (err: unknown) => err instanceof CompilerError && err.code === "INVALID_PROP_VALUE" && err.line === 2 && typeof err.column === "number"
  );
  assert.throws(
    () =>
      compileMdx('<BrokenMacro />', {
        programId: "broken-macro",
        fallbackMarkdown: "x",
        components: {
          BrokenMacro: defineComponent({
            source: `(props) => (\n  <Card>\n    <Icon name="circle" size="huge" />\n  </Card>\n)`,
          }),
        },
      }),
    (err: unknown) =>
      err instanceof CompilerError &&
      err.code === "INVALID_PROP_VALUE" &&
      err.line === 3 &&
      err.message.includes('Component "<BrokenMacro>"')
  );

  // 4. Pruned props & required macro props still enforced
  for (const mdx of [
    '<Carousel visibleItems={2}><Card><Text>A</Text></Card></Carousel>',
    '<Carousel showArrows={true}><Card><Text>A</Text></Card></Carousel>',
    '<Table columnSizing="equal" columns={[]} rows={[]} />',
    '<Markdown streaming={true}>{"hi"}</Markdown>',
  ]) {
    assert.throws(
      () => compileMdx(mdx, { programId: "pruned-prop", fallbackMarkdown: "x" }),
      (err: unknown) => err instanceof CompilerError && err.code === "UNKNOWN_PROP"
    );
  }
  assert.throws(
    () =>
      compileMdx('<MetricRow label="Latency" />', {
        programId: "missing-macro-prop",
        fallbackMarkdown: "x",
        components: NESTED_MACROS,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "MISSING_REQUIRED_PROP" && err.line === 1
  );
});

test("Server macro compilation inlines macros into unified sandbox payloads and protects fenced streaming code", () => {
  const mdx17 = readFileSync(
    resolve(REPO_ROOT, "spec/fixtures/17-macro-only-visibility/input.mdx"),
    "utf8"
  );
  const call = bootIsolatedSandbox();

  // Interactive macro inlines directly into step-guarded ES2020 code with zero client macro store
  const interactiveOut = compileMdx(mdx17, {
    programId: "macro-interactive-inline",
    fallbackMarkdown: "fallback",
    components: SHOWCASE_MACROS,
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  parseUIProgramPayload(interactiveOut.payload);
  assert.ok(interactiveOut.payload.definitions?.ShowcaseCard);
  assert.ok(interactiveOut.payload.fallbackMarkdown.includes("Active Plan"));

  // Stateless component compiles cleanly through the exact same single path
  const statelessOut = compileMdx(
    '<ShowcaseCard title="Stateless Macro" imageUrl="https://example.com/a.jpg" ctaLabel="Go" />',
    {
      programId: "macro-stateless",
      fallbackMarkdown: "Stateless Macro",
      components: SHOWCASE_MACROS,
    }
  );
  parseUIProgramPayload(statelessOut.payload);
  assert.ok(statelessOut.payload.definitions?.ShowcaseCard);

  // Host components can use semantic Row/Col gap/padding/border tokens; raw pixel numbers fail even inside components
  const macroTokensOut = compileMdx('<TokenBox title="Compact" />', {
    programId: "macro-layout-tokens",
    fallbackMarkdown: "Compact",
    components: {
      TokenBox: defineComponent({
        source: `(props) => (
          <Col gap="sm" padding="md" border="subtle" radius="md">
            <Row gap="xs" align="center">
              <Text weight="semibold">{String(props.title)}</Text>
              <Button variant="outline"><Icon name="sparkles" size="sm" />Go</Button>
            </Row>
            <Text variant="caption" color="secondary">Free cancellation</Text>
          </Col>
        )`,
      }),
    },
  });
  const tokenMount = call({
    method: "mount",
    contextId: "macro-layout-tokens",
    code: macroTokensOut.payload.code,
    definitions: macroTokensOut.payload.definitions,
  });
  assert.equal(tokenMount.error, undefined);
  const tokenStore = new VirtualNodeStore();
  tokenStore.apply(tokenMount.ops, 1);
  assert.ok(tokenStore.exportMarkdown().includes("Compact"));
  assert.ok(tokenStore.exportMarkdown().includes("Free cancellation"));

  assert.throws(
    () =>
      compileMdx('<BadMacro />', {
        programId: "macro-raw-px-rejected",
        fallbackMarkdown: "x",
        components: {
          BadMacro: defineComponent({ source: `() => <Col gap={16}><Text>No</Text></Col>` }),
        },
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "INVALID_PROP_VALUE"
  );

  // Stream-closer protects fenced code blocks (`<` inside streamed code block never dropped)
  const streamedCode = "```html\n<div class=\"box\"><span";
  const closed = closeStreamingMdx(streamedCode);
  assert.equal(closed.wasAutoClosed, true);
  assert.equal(closed.unclosedTags.length, 0);
  assert.ok(closed.closed.includes('<div class="box"><span'));
  assert.ok(closed.closed.endsWith("```"));
});
