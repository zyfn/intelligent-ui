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
  computeCompositeHash,
  defineComposite,
  generateSystemPromptSchema,
  type CompositeRegistry,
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

const SHOWCASE_MACROS: CompositeRegistry = {
  ShowcaseCard: defineComposite({
    version: "1.2.0",
    allowClientUpgrade: true,
    url: "https://cdn.example.com/macros/showcase-card-1.2.0.js",
    description: "Host card using orthogonal macro-only layout props",
    props: {
      title: { type: "string", required: true },
      imageUrl: { type: "string", required: true },
      ctaLabel: { type: "string", required: true },
    },
    source: `(props) => (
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
              variant="elevated"
              color="secondary"
              pill={true}
              iconEnd="arrow-right"
              label={String(props.ctaLabel)}
              action={{ type: "continue_conversation", payload: { message: String(props.ctaLabel) } }}
            />
          </Col>
        </Row>
      </Card>
    )`,
  }),
};

const NESTED_MACROS: CompositeRegistry = {
  MetricRow: defineComposite({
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
  SummaryCard: defineComposite({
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

  for (const dir of staticFixtures) {
    const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "input.mdx"), "utf8");
    const sc = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "scenario.json"), "utf8"));
    const { payload } = compileMdx(mdx, {
      programId: sc.programId,
      generation: sc.generation,
      fallbackMarkdown: "fallback",
      autoGenerateFallbackMarkdown: true,
      composites: sc.usesShowcaseMacro ? SHOWCASE_MACROS : undefined,
    });
    parseUIProgramPayload(payload);
    assert.equal(payload.body.mode, sc.expectedMode, `Fixture ${dir} mode`);
    assert.equal(payload.body.mode, "static");
    if (sc.expectedRequiredPrimitives) {
      assert.deepEqual(payload.requiredPrimitives, sc.expectedRequiredPrimitives, `Fixture ${dir} requiredPrimitives`);
    }
    const store = new VirtualNodeStore();
    store.apply(payload.body.ops, payload.generation);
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
    "14-popover-overlay",
    "16-nested-macros-host-context",
  ];
  const call = bootIsolatedSandbox();

  for (const dir of interactiveFixtures) {
    const mdx = readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "input.mdx"), "utf8");
    const sc = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/fixtures", dir, "scenario.json"), "utf8"));
    const { payload } = compileMdx(mdx, {
      programId: sc.programId,
      generation: sc.generation,
      fallbackMarkdown: "fallback",
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: true,
      composites: dir === "16-nested-macros-host-context" ? NESTED_MACROS : undefined,
    });
    parseUIProgramPayload(payload);
    assert.equal(payload.body.mode, "interactive", `Fixture ${dir} expected interactive`);

    const store = new VirtualNodeStore();
    const mounted = call({
      method: "mount",
      contextId: sc.programId,
      code: payload.body.code,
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
      assert.deepEqual(res.stateSnapshot, { "mdx-signals": { count: 2 } });
    }
  }
});

test("Delta 2: two-level compiler visibility (LLM-strict rejects/strips macro-only props; host macros allow them with pinpoint line:col errors)", () => {
  const sc17 = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/17-macro-only-and-hybrid-refs/scenario.json"), "utf8")
  );
  // 1. All 6 macro-only props/enums MUST be rejected in LLM-authored MDX with MACRO_ONLY_PROP + line/col
  for (const mdx of sc17.macroOnlyRejections as string[]) {
    assert.throws(
      () => compileMdx(mdx, { programId: "llm-strict", fallbackMarkdown: "x" }),
      (err: unknown) => err instanceof CompilerError && err.code === "MACRO_ONLY_PROP" && err.line === 1,
      `Expected MACRO_ONLY_PROP for LLM MDX: ${mdx}`
    );
    // And stripDisallowedProps: true gracefully strips them instead of dropping the whole card
    const stripped = compileMdx(mdx, {
      programId: "llm-strip",
      fallbackMarkdown: "x",
      stripDisallowedProps: true,
    });
    assert.equal(stripped.payload.body.mode, "static");
    const serialized = JSON.stringify(stripped.payload.body.ops);
    assert.equal(serialized.includes('"grow"'), false);
    assert.equal(serialized.includes('"iconEnd"'), false);
    assert.equal(serialized.includes('"elevated"'), false);
    assert.equal(serialized.includes('"size"'), false);
  }

  // 2. Prompt generator hides all macro-only props & enum values from LLM
  const prompt = generateSystemPromptSchema({ registeredComposites: NESTED_MACROS });
  assert.ok(!prompt.includes("iconEnd"));
  assert.ok(!prompt.includes("elevated"));
  assert.ok(!prompt.includes("grow"));
  assert.ok(!prompt.includes("visibleItems"));
  assert.ok(!prompt.includes("columnSizing"));
  assert.ok(prompt.includes("label: string (Metric label)"));
  assert.ok(prompt.includes("Runtime limits:"));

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
        composites: {
          BrokenMacro: defineComposite({
            source: `(props) => (\n  <Card>\n    <Icon name="circle" size="huge" />\n  </Card>\n)`,
          }),
        },
      }),
    (err: unknown) =>
      err instanceof CompilerError &&
      err.code === "INVALID_PROP_VALUE" &&
      err.line === 3 &&
      err.message.includes('Macro "<BrokenMacro>"')
  );

  // 4. Pruned props & required macro props still enforced
  for (const mdx of [
    '<Carousel visibleItems={2}><Card><Text>A</Text></Card></Carousel>',
    '<Carousel showArrows={true}><Card><Text>A</Text></Card></Carousel>',
    '<Table columnSizing="equal" columns={[]} rows={[]} />',
    '<Markdown streaming={true}>{"hi"}</Markdown>',
    '<Popover><PopoverContent align="start"><Text>x</Text></PopoverContent></Popover>',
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
        composites: NESTED_MACROS,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "MISSING_REQUIRED_PROP" && err.line === 1
  );
});

test("Delta 3: hybrid macro distribution (default static/inline, prebundled client-latest, hash-cache hit, remote CDN ref, legacy fallback)", () => {
  const mdx17 = readFileSync(
    resolve(REPO_ROOT, "spec/fixtures/17-macro-only-and-hybrid-refs/input.mdx"),
    "utf8"
  );
  const showcaseHash = computeCompositeHash(SHOWCASE_MACROS.ShowcaseCard!.source);
  assert.equal(SHOWCASE_MACROS.ShowcaseCard!.hash, showcaseHash);

  // Case 1: Default (no clientCapabilities) -> inlines macro directly for interactive / static-folds stateless
  const defaultOut = compileMdx(mdx17, {
    programId: "hybrid-default",
    fallbackMarkdown: "fallback",
    composites: SHOWCASE_MACROS,
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  parseUIProgramPayload(defaultOut.payload);
  assert.equal(defaultOut.payload.body.mode, "interactive");
  assert.equal(defaultOut.payload.body.componentRefs, undefined);
  assert.ok(defaultOut.payload.body.code.includes("const ShowcaseCard ="));

  // Case 2: Pre-bundled client macro hit -> omits macro body, emits resolution: "client-latest", server dry-run still works!
  const prebundledOut = compileMdx(mdx17, {
    programId: "hybrid-prebundled",
    fallbackMarkdown: "fallback",
    composites: SHOWCASE_MACROS,
    clientCapabilities: { prebundledMacros: ["ShowcaseCard"] },
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  parseUIProgramPayload(prebundledOut.payload);
  assert.equal(prebundledOut.payload.body.mode, "interactive");
  assert.equal(prebundledOut.payload.body.code.includes("const ShowcaseCard ="), false);
  assert.deepEqual(prebundledOut.payload.body.componentRefs?.ShowcaseCard, {
    hash: showcaseHash,
    version: "1.2.0",
    resolution: "client-latest",
    url: "https://cdn.example.com/macros/showcase-card-1.2.0.js",
  });
  assert.ok(prebundledOut.payload.fallbackMarkdown.includes("Active Plan"));

  // Case 3: Hash-cache hit (array or record, with or without `sha256:` prefix) -> omits macro body, resolution: "exact-hash"
  const rawHex = showcaseHash.replace(/^sha256:/, "");
  const cacheHitOut = compileMdx(mdx17, {
    programId: "hybrid-cache-hit",
    fallbackMarkdown: "fallback",
    composites: SHOWCASE_MACROS,
    clientCapabilities: { cachedHashes: [rawHex] },
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  parseUIProgramPayload(cacheHitOut.payload);
  assert.equal(cacheHitOut.payload.body.mode, "interactive");
  assert.equal(cacheHitOut.payload.body.code.includes("const ShowcaseCard ="), false);
  assert.equal(cacheHitOut.payload.body.componentRefs?.ShowcaseCard?.resolution, "exact-hash");
  assert.equal(cacheHitOut.payload.body.componentRefs?.ShowcaseCard?.hash, showcaseHash);

  // Case 4: Remote CDN ref hit (> maxInlineBytes + supportsRemoteRefs: true + url present)
  const pad = " ".repeat(8300);
  const bigRegistry: CompositeRegistry = {
    BigCard: defineComposite({
      version: "2.0.0",
      source: `(props) => { /*${pad}*/ return <Card><Text>{String(props.label)}</Text></Card>; }`,
      url: "https://cdn.example.com/big-card.js",
    }),
  };
  const inlinedDefault = compileMdx('<BigCard label="Safe" />', {
    programId: "big-default-inline",
    fallbackMarkdown: "Safe",
    composites: bigRegistry,
  });
  assert.equal(inlinedDefault.payload.body.mode, "static");

  const remoteRefOut = compileMdx('<BigCard label="Remote" />', {
    programId: "big-remote-ref",
    fallbackMarkdown: "Remote",
    composites: bigRegistry,
    clientCapabilities: { supportsRemoteRefs: true, maxInlineBytes: 8192 },
    validateInitialRender: true,
    autoGenerateFallbackMarkdown: true,
  });
  parseUIProgramPayload(remoteRefOut.payload);
  assert.equal(remoteRefOut.payload.body.mode, "interactive");
  assert.equal(remoteRefOut.payload.body.code.includes("const BigCard ="), false);
  assert.equal(remoteRefOut.payload.body.componentRefs?.BigCard?.url, "https://cdn.example.com/big-card.js");
  assert.equal(remoteRefOut.payload.body.componentRefs?.BigCard?.resolution, "exact-hash");
  assert.ok(remoteRefOut.payload.fallbackMarkdown.includes("Remote"));

  // Case 5: Cache miss / legacy client -> falls back cleanly to static folding with zero error!
  const legacyMissOut = compileMdx('<ShowcaseCard title="Legacy" imageUrl="https://example.com/a.jpg" ctaLabel="Go" />', {
    programId: "hybrid-legacy-miss",
    fallbackMarkdown: "Legacy",
    composites: SHOWCASE_MACROS,
    clientCapabilities: { cachedHashes: ["0".repeat(64)], prebundledMacros: ["OtherMacro"] },
  });
  assert.equal(legacyMissOut.payload.body.mode, "static");

  // Stream-closer protects fenced code blocks (`<` inside streamed code block never dropped)
  const streamedCode = "```html\n<div class=\"box\"><span";
  const closed = closeStreamingMdx(streamedCode);
  assert.equal(closed.wasAutoClosed, true);
  assert.equal(closed.unclosedTags.length, 0);
  assert.ok(closed.closed.includes('<div class="box"><span'));
  assert.ok(closed.closed.endsWith("```"));
});
