import assert from "node:assert/strict";
import test from "node:test";
import {
  compileMdx,
  CompilerError,
  createUISession,
  defineComponent,
  generateSystemPromptSchema,
  INTERACTIVE_FORM_PRIMITIVE_TAGS,
  type CompilerCapabilities,
} from "@intelligent-ui/compiler";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { VirtualNodeStore } from "@intelligent-ui/protocol";

test("shared CompilerCapabilities keeps prompt schema and AST enforcement 100% aligned", () => {
  const inlineChatCapabilities: CompilerCapabilities = {
    disabledPrimitives: [...INTERACTIVE_FORM_PRIMITIVE_TAGS, "segmented-control"],
    allowStateHooks: false,
  };

  const prompt = generateSystemPromptSchema({
    capabilities: inlineChatCapabilities,
    examples: false,
  });

  // 1. Prompt removes disabled primitives, state hooks section, and stale Rules mentions
  assert.doesNotMatch(prompt, /Emit UI JSX and top-level `useState\(\)` directly/);
  assert.match(prompt, /do NOT declare `useState\(\)` or other React state hooks/);
  assert.doesNotMatch(prompt, /<SegmentedControl \/> is self-closing/);
  assert.doesNotMatch(prompt, /### Interactive Controls & State/);
  for (const hidden of ["<Input>", "<Textarea>", "<Checkbox>", "<RadioGroup>", "<Select>", "<Slider>", "<DatePicker>", "<SegmentedControl>"]) {
    assert.equal(prompt.includes(hidden), false, `Prompt must omit disabled primitive ${hidden}`);
  }
  // Keeps allowed primitives & lightweight actions
  assert.ok(prompt.includes("- <Map>:"));
  assert.ok(prompt.includes("- <Button>:"));
  assert.ok(prompt.includes("- <Pressable>:"));
  assert.ok(prompt.includes("## Actions"));
  assert.ok(prompt.includes("useAction()"));
  assert.equal(prompt.includes("local `useState()` updates"), false);

  // 2. Compiler rejects every disabled primitive and state hook in LLM-authored MDX
  const disallowedCases: Array<[string, string]> = [
    ['<Input placeholder="名字" />', "PRIMITIVE_DISALLOWED"],
    ['<Slider min={1} max={5} value={2} />', "PRIMITIVE_DISALLOWED"],
    ['<SegmentedControl options={[{ label: "A", value: "a" }]} value="a" />', "PRIMITIVE_DISALLOWED"],
    ['const [n, setN] = useState(1);\n<Card><Text>{n}</Text></Card>', "CAPABILITY_DISALLOWED"],
    ['const ref = useRef(0);\n<Card><Text>{String(ref.current)}</Text></Card>', "CAPABILITY_DISALLOWED"],
    ['const v = useMemo(() => 2 + 2, []);\n<Card><Text>{v}</Text></Card>', "CAPABILITY_DISALLOWED"],
    ['const fn = useCallback(() => {}, []);\n<Button label="Go" onClick={fn} />', "CAPABILITY_DISALLOWED"],
  ];

  for (const [mdx, expectedCode] of disallowedCases) {
    assert.throws(
      () =>
        compileMdx(mdx, {
          programId: "cap-reject",
          fallbackMarkdown: "fb",
          capabilities: inlineChatCapabilities,
        }),
      (err: unknown) => err instanceof CompilerError && err.code === expectedCode,
      `Expected ${expectedCode} for: ${mdx}`
    );
  }

  // 3. Allowed lightweight actions and plain const declarations still compile cleanly
  const allowedMdx = `const city = "杭州";\n<Card><Text>{city}</Text><Button label="更多" onClick={() => useAction()({ type: "issue_new_turn", payload: { message: "更多" } })} /></Card>`;
  const ok = compileMdx(allowedMdx, {
    programId: "cap-allow",
    fallbackMarkdown: "fb",
    capabilities: inlineChatCapabilities,
    validateInitialRender: true,
  });
  assert.ok(ok.payload.code.includes('"button"'));
});

test("CompilerCapabilities restricts only LLM-authored code and never restricts trusted host components", () => {
  const StatefulCard = defineComponent({
    description: "Host component with internal state, SegmentedControl, and Slider.",
    props: { title: { type: "string", required: true } },
    source: `(props) => {
      const [tab, setTab] = useState("a");
      const [val, setVal] = useState(3);
      return (
        <Card>
          <Title level={3}>{props.title + ":" + tab + ":" + val}</Title>
          <SegmentedControl options={[{ label: "A", value: "a" }, { label: "B", value: "b" }]} value={tab} onChange={setTab} />
          <Slider min={1} max={5} value={val} onChange={setVal} />
        </Card>
      );
    }`,
  });

  const restrictedCaps: CompilerCapabilities = {
    disabledPrimitives: [...INTERACTIVE_FORM_PRIMITIVE_TAGS, "segmented-control"],
    allowStateHooks: false,
    allowActions: false,
  };

  const compiled = compileMdx('<StatefulCard title="Hotel" />', {
    programId: "host-trusted",
    fallbackMarkdown: "Hotel",
    components: { StatefulCard },
    capabilities: restrictedCaps,
    validateInitialRender: true,
  });

  const host = createSandboxHost();
  const res = host.mount("host-trusted", compiled.payload.code, compiled.payload.definitions);
  assert.equal(res.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(res.ops, 1);
  assert.match(store.exportMarkdown(), /Hotel:a:3/);
  assert.equal(store.findElementsByType("segmented-control").length, 1);
  assert.equal(store.findElementsByType("slider").length, 1);
});

test("A2 same-name primitive wrappers honor disabledPrimitives while non-wrapper host components remain independent", () => {
  const MapWrapper = defineComponent({
    description: "Hydrating Map wrapper.",
    props: { markers: { type: "array", required: true } },
    source: `(props) => <map markers={props.markers} />`,
  });
  const LocationCard = defineComponent({
    description: "Domain card embedding a map.",
    props: { title: { type: "string", required: true } },
    source: `(props) => <Card><Title level={3}>{props.title}</Title><map markers={[{ id: "p1", lat: 30.25, lng: 120.15, title: props.title }]} /></Card>`,
  });

  const noMapCaps: CompilerCapabilities = { disabledPrimitives: ["Map"] };
  const prompt = generateSystemPromptSchema({
    components: { Map: MapWrapper, LocationCard },
    capabilities: noMapCaps,
    examples: false,
  });
  assert.equal(prompt.includes("- <Map>:"), false, "Disabled A2 Map wrapper must be omitted from Host Components");
  assert.ok(prompt.includes("- <LocationCard>:"), "Non-wrapper host component remains visible");

  assert.throws(
    () =>
      compileMdx('<Map markers={[{ id: "p1", lat: 30.25, lng: 120.15, title: "West Lake" }]} />', {
        programId: "a2-disabled",
        fallbackMarkdown: "fb",
        components: { Map: MapWrapper, LocationCard },
        capabilities: noMapCaps,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "PRIMITIVE_DISALLOWED"
  );

  const okDomain = compileMdx('<LocationCard title="West Lake" />', {
    programId: "domain-map-ok",
    fallbackMarkdown: "West Lake",
    components: { Map: MapWrapper, LocationCard },
    capabilities: noMapCaps,
    validateInitialRender: true,
  });
  assert.deepEqual(okDomain.payload.requiredPrimitives, ["map"]);
});

test("enabledPrimitives allowlist, allowActions: false, fail-closed typos, and UISession integration", async () => {
  // 1. Accepts case-insensitive tag/JSX names ("radiogroup" / "datepicker") and fails closed on genuinely unknown names
  const looseCaps: CompilerCapabilities = { disabledPrimitives: ["radiogroup", "datepicker"] };
  assert.throws(
    () =>
      compileMdx('<DatePicker value="2026-05-01" />', {
        programId: "loose-name-reject",
        fallbackMarkdown: "fb",
        capabilities: looseCaps,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "PRIMITIVE_DISALLOWED"
  );
  for (const unknown of ["radio_grp", "slider2", "not-a-primitive"]) {
    assert.throws(
      () => generateSystemPromptSchema({ capabilities: { disabledPrimitives: [unknown] } }),
      (err: unknown) => err instanceof CompilerError && err.code === "INVALID_CAPABILITY"
    );
    assert.throws(
      () => createUISession({ programId: "bad-cap", capabilities: { disabledPrimitives: [unknown] } }),
      (err: unknown) => err instanceof CompilerError && err.code === "INVALID_CAPABILITY"
    );
  }

  // 2. Allowlist mode implicitly keeps prose <Markdown> working while blocking unlisted primitives & useAction
  const readOnlyAllowlist: CompilerCapabilities = {
    enabledPrimitives: ["Card", "Text", "Row", "Col"],
    allowStateHooks: false,
    allowActions: false,
  };
  const readOnlyPrompt = generateSystemPromptSchema({ capabilities: readOnlyAllowlist });
  assert.equal(readOnlyPrompt.includes("## Actions"), false);
  assert.equal(readOnlyPrompt.includes("## Examples"), false, "Built-in examples needing Chart/Table/Slider must auto-filter");

  const okProse = compileMdx("介绍：\n\n<Card><Text>只读内容</Text></Card>", {
    programId: "allowlist-ok",
    fallbackMarkdown: "介绍",
    capabilities: readOnlyAllowlist,
    validateInitialRender: true,
  });
  assert.ok(okProse.payload.code.includes('"card"'));

  assert.throws(
    () =>
      compileMdx("<Card><Badge>Tag</Badge></Card>", {
        programId: "allowlist-bad-prim",
        fallbackMarkdown: "fb",
        capabilities: readOnlyAllowlist,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "PRIMITIVE_DISALLOWED"
  );
  assert.throws(
    () =>
      compileMdx('const send = useAction();\n<Card><Text>{typeof send}</Text></Card>', {
        programId: "allowlist-bad-action",
        fallbackMarkdown: "fb",
        capabilities: readOnlyAllowlist,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "CAPABILITY_DISALLOWED"
  );

  // 3. UISession pushFrame/finishFrame/finishFrameWithRepair enforces capabilities cleanly without leaking JSX
  const sessionCaps: CompilerCapabilities = {
    disabledPrimitives: ["slider", "math", "table"],
    allowStateHooks: false,
  };
  const ui = createUISession({
    programId: "session-cap",
    onlyWhenRichUI: true,
    capabilities: sessionCaps,
    throttleMs: 0,
  });
  const f1 = ui.pushFrame("为您整理：\n\n");
  assert.deepEqual(f1, { type: "markdown", delta: "为您整理：\n\n", text: "为您整理：\n\n" });
  const f2 = ui.pushFrame("<Slider min={1} max={5} value={3} />");
  assert.equal(f2, null, "Disallowed <Slider> must never leak as markdown or compile into ui_program");
  const final = ui.finishFrame();
  assert.equal(final?.type, "markdown");
  if (final?.type === "markdown") {
    assert.equal(final.fellBack, true);
    assert.equal(final.text, "为您整理：");
  }
  assert.equal((ui.lastError as CompilerError)?.code, "PRIMITIVE_DISALLOWED");

  // Repair receives PRIMITIVE_DISALLOWED and succeeds when repaired to allowed primitives
  const repairUi = createUISession({
    programId: "session-cap-repair",
    onlyWhenRichUI: true,
    capabilities: sessionCaps,
    throttleMs: 0,
  });
  repairUi.pushFrame("结果：\n\n<Slider min={1} max={5} value={3} />");
  let sawCode = "";
  const repaired = await repairUi.finishFrameWithRepair(async (diags) => {
    sawCode = diags[0]?.code ?? "";
    return "结果：\n\n<Card><Text>推荐值：3</Text></Card>";
  });
  assert.equal(sawCode, "PRIMITIVE_DISALLOWED");
  assert.equal(repaired?.type, "ui_program");
  if (repaired?.type === "ui_program") {
    assert.equal(repaired.repaired, true);
    assert.equal(repaired.fellBack, false);
  }

  // Plain Markdown math/tables stay plain Markdown when math/table are disabled via capabilities
  const mdUi = createUISession({
    programId: "session-cap-md",
    onlyWhenRichUI: true,
    capabilities: sessionCaps,
    throttleMs: 0,
  });
  mdUi.pushFrame("公式 $$x^2$$ 与表格：\n\n| A | B |\n| --- | --- |\n| 1 | 2 |");
  const mdFinal = mdUi.finishFrame();
  assert.equal(mdFinal?.type, "markdown");
  if (mdFinal?.type === "markdown") {
    assert.equal(mdFinal.fellBack, false);
  }

  // 4. Legacy includeInteractiveForms: false also omits the stale top-level useState() rule
  const legacyPrompt = generateSystemPromptSchema({ includeInteractiveForms: false, examples: false });
  assert.doesNotMatch(legacyPrompt, /Emit UI JSX and top-level `useState\(\)` directly/);
});
