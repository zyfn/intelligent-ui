import assert from "node:assert/strict";
import test from "node:test";
import { createUISession, defineComponent, type RichUIDetectionPolicy } from "@intelligent-ui/compiler";

const ItemCard = defineComponent({
  props: { id: { type: "string", required: true } },
  source: `(props) => {
    const env = useComponentResult(props.id);
    if (env.status === "pending") return <Text>Loading...</Text>;
    if (env.status !== "resolved") return <Text>Unavailable</Text>;
    return <Text>{String(env.state.title)}</Text>;
  }`,
});

function runCharByChar(
  source: string,
  opts: {
    readonly onlyWhenRichUI?: RichUIDetectionPolicy;
    readonly throttleMs?: number;
    readonly stepMs?: number;
  } = {}
) {
  let now = 1000;
  const ui = createUISession({
    programId: "frame-test",
    components: { ItemCard },
    componentResults: {
      h1: { status: "resolved", state: { title: "West Lake Villa" } },
    },
    onlyWhenRichUI: opts.onlyWhenRichUI ?? true,
    throttleMs: opts.throttleMs ?? 0,
    now: () => now,
  });

  const frames: Array<NonNullable<ReturnType<typeof ui.pushFrame>>> = [];
  let latched = false;
  let accMarkdown = "";

  for (const ch of source) {
    now += opts.stepMs ?? 0;
    const frame = ui.pushFrame(ch);
    if (!frame) continue;
    frames.push(frame);
    if (frame.type === "markdown") {
      assert.equal(latched, false, `Must never emit markdown after ui_program latched (at "${accMarkdown}")`);
      assert.ok(frame.delta.length > 0, "Markdown frame delta must be non-empty");
      assert.equal(frame.text, accMarkdown + frame.delta, "Markdown stream must be a strict monotonic prefix");
      accMarkdown = frame.text;
    } else {
      latched = true;
    }
  }

  const final = ui.finishFrame();
  return { ui, frames, accMarkdown, final };
}

test("pushFrame/finishFrame: Strategy A streams pure Markdown at 0ms without leaking or truncating normal syntax", () => {
  const plainDocs = [
    "你好！杭州今天天气晴朗，温度 $100 左右，价格 < 500 元。",
    "Use `Array<User>`, `Promise<Response>`, and `<Card>` as inline code examples.",
    "Generics like Array<User>, List<String>, Result<Ok, Err>, x < 5, and <https://example.com> stream cleanly.",
    "confirming your trip.\nlet me compare flights.\nreturn to the hotel.\nexporting data works.\nSet A = {1, 2, 3}.",
    "Here is Python:\n\n```python\nprint('<Card>')\nconst x = 1\n```\n\nDone.",
    "Here is JS:\n\n```js\nfunction fib(n) {\n  return n <= 1 ? n : fib(n - 1) + fib(n - 2);\n}\n```\n\nDone.",
    "Unlabeled block:\n\n```\nplain text < 10\n```\n\nDone.",
    "| standalone line\nNot a table.",
  ];

  for (const doc of plainDocs) {
    // Even with throttleMs: 150 and stepMs: 0 (frozen clock), safe Markdown streams without text throttling!
    const { frames, accMarkdown, final } = runCharByChar(doc, {
      onlyWhenRichUI: true,
      throttleMs: 150,
      stepMs: 0,
    });
    assert.ok(frames.length > 0, `Expected incremental markdown frames for: ${doc}`);
    assert.ok(frames.every((f) => f.type === "markdown"), `Unexpected ui_program for plain doc: ${doc}`);
    assert.ok(final && final.type === "markdown");
    assert.equal(final.fellBack, false);
    assert.equal(accMarkdown + final.delta, final.text);
    assert.equal(final.text, doc);
  }
});

test("pushFrame/finishFrame: Strategy A holds back JSX, hooks, UI fences, math, tables, and tool markup then one-way latches", () => {
  // 1. Prose -> JSX component (char-by-char)
  const jsxDoc = '为您找到一家酒店：\n\n<ItemCard id="h1" />\n\n欢迎预订。';
  const r1 = runCharByChar(jsxDoc, { onlyWhenRichUI: true, throttleMs: 0 });
  assert.equal(r1.accMarkdown, "为您找到一家酒店：\n\n");
  assert.doesNotMatch(r1.accMarkdown, /<ItemCard/);
  assert.ok(r1.frames.some((f) => f.type === "ui_program"));
  assert.equal(r1.final?.type, "ui_program");
  if (r1.final?.type === "ui_program") {
    assert.equal(r1.final.hasRichUI, true);
    assert.equal(r1.final.fellBack, false);
  }

  // 2. Prose -> JS state hooks -> interactive Slider (never leaks `const` or `useState`)
  const hookDoc =
    '预算测算如下：\n\nconst [n, setN] = useState(2);\n\n<Slider min={1} max={10} value={n} onChange={setN} />';
  const r2 = runCharByChar(hookDoc, { onlyWhenRichUI: true, throttleMs: 0 });
  assert.equal(r2.accMarkdown, "预算测算如下：\n\n");
  assert.doesNotMatch(r2.accMarkdown, /const|useState|<Slider/);
  assert.equal(r2.final?.type, "ui_program");

  // 3. Fenced ```mdx block never leaks fence marker or JSX
  const mdxFenceDoc = '推荐卡片：\n\n```mdx\n<ItemCard id="h1" />\n```';
  const r3 = runCharByChar(mdxFenceDoc, { onlyWhenRichUI: true, throttleMs: 0 });
  assert.equal(r3.accMarkdown, "推荐卡片：\n\n");
  assert.doesNotMatch(r3.accMarkdown, /```|<ItemCard/);
  assert.equal(r3.final?.type, "ui_program");

  // 4. Prose + unclosed tag arriving in the SAME chunk streams prose without premature prose-only UIProgram
  const ui = createUISession({ programId: "same-chunk", components: { ItemCard }, onlyWhenRichUI: true, throttleMs: 0 });
  const c1 = ui.pushFrame('Here is your hotel:\n\n<ItemCard id="h1');
  assert.deepEqual(c1, { type: "markdown", delta: "Here is your hotel:\n\n", text: "Here is your hotel:\n\n" });
  const c2 = ui.pushFrame('" />');
  assert.equal(c2?.type, "ui_program");

  // 5. Display math & pipe table respect onlyWhenRichUI config
  const mathTableDoc = "公式与表格：\n\n$$E = mc^2$$\n\n| A | B |\n| --- | --- |\n| 1 | 2 |";
  const upgraded = runCharByChar(mathTableDoc, { onlyWhenRichUI: true });
  assert.equal(upgraded.accMarkdown, "公式与表格：\n\n");
  assert.doesNotMatch(upgraded.accMarkdown, /\$\$|\|/);
  assert.equal(upgraded.final?.type, "ui_program");

  const keptMarkdown = runCharByChar(mathTableDoc, {
    onlyWhenRichUI: { jsx: true, hooks: true, math: false, tables: false },
  });
  assert.ok(keptMarkdown.frames.every((f) => f.type === "markdown"));
  assert.equal(keptMarkdown.final?.type, "markdown");
  if (keptMarkdown.final?.type === "markdown") {
    assert.equal(keptMarkdown.accMarkdown + keptMarkdown.final.delta, mathTableDoc);
  }

  // 6. Residual tool markup never leaks in streaming Markdown and is scrubbed on finishFrame
  const toolLeakDoc = "已完成查询。\n\n<|DSML|call>secret</|DSML|call>";
  const r6 = runCharByChar(toolLeakDoc, { onlyWhenRichUI: true });
  assert.doesNotMatch(r6.accMarkdown, /DSML|secret/);
  assert.equal(r6.final?.type, "markdown");
  if (r6.final?.type === "markdown") {
    assert.equal(r6.final.text, "已完成查询。");
    assert.equal(r6.final.diagnostics[0]?.code, "RESIDUAL_TOOL_MARKUP");
  }
});

test("pushFrame/finishFrame: Strategy B (onlyWhenRichUI: false) streams 100% UIProgram and reports hasRichUI at finish", () => {
  const plain = runCharByChar("纯文本回复，全程不切换渲染器。", { onlyWhenRichUI: false, throttleMs: 0 });
  assert.ok(plain.frames.length > 0);
  assert.ok(plain.frames.every((f) => f.type === "ui_program"), "Strategy B must emit zero markdown frames");
  assert.equal(plain.final?.type, "ui_program");
  if (plain.final?.type === "ui_program") {
    assert.equal(plain.final.hasRichUI, false);
    assert.equal(plain.final.fellBack, false);
    assert.equal(plain.final.payload.fallbackMarkdown, "纯文本回复，全程不切换渲染器。");
  }

  const rich = runCharByChar('看这张卡：\n\n<ItemCard id="h1" />', { onlyWhenRichUI: false, throttleMs: 0 });
  assert.ok(rich.frames.every((f) => f.type === "ui_program"));
  assert.equal(rich.final?.type, "ui_program");
  if (rich.final?.type === "ui_program") {
    assert.equal(rich.final.hasRichUI, true);
    assert.equal(rich.final.fellBack, false);
  }
});

test("finishFrame and finishFrameWithRepair handle fallbackOnError cleanly for both strategies", async () => {
  // Strategy A compile failure -> returns clean markdown fallback (no fake UIProgramPayload)
  const uiA = createUISession({ programId: "fail-a", onlyWhenRichUI: true, fallbackOnError: true, throttleMs: 0 });
  const m1 = uiA.pushFrame("Safe prefix\n\n");
  assert.deepEqual(m1, { type: "markdown", delta: "Safe prefix\n\n", text: "Safe prefix\n\n" });
  uiA.pushFrame("<Card><DisallowedTag /></Card>");
  const finalA = uiA.finishFrame();
  assert.equal(finalA?.type, "markdown");
  if (finalA?.type === "markdown") {
    assert.equal(finalA.fellBack, true);
    assert.equal(finalA.text, "Safe prefix");
    assert.equal(finalA.delta, "");
  }
  assert.equal(uiA.lastFellBackToMarkdown, true);

  // Strategy B compile failure -> stays ui_program with fellBack=true, hasRichUI=false
  const uiB = createUISession({ programId: "fail-b", onlyWhenRichUI: false, fallbackOnError: true, throttleMs: 0 });
  uiB.pushFrame("Safe prefix\n\n<Card><DisallowedTag /></Card>");
  const finalB = uiB.finishFrame();
  assert.equal(finalB?.type, "ui_program");
  if (finalB?.type === "ui_program") {
    assert.equal(finalB.fellBack, true);
    assert.equal(finalB.hasRichUI, false);
    assert.equal(finalB.payload.fallbackMarkdown, "Safe prefix");
  }

  // finishFrameWithRepair skips repair on plain Markdown and succeeds when repairing Rich UI
  let repairCalls = 0;
  const plainRepair = createUISession({ programId: "rep-plain", onlyWhenRichUI: true, throttleMs: 0 });
  plainRepair.pushFrame("Just plain prose.");
  const plainOut = await plainRepair.finishFrameWithRepair(async () => {
    repairCalls += 1;
    return "<Text>Never called</Text>";
  });
  assert.equal(repairCalls, 0);
  assert.equal(plainOut?.type, "markdown");
  assert.equal(plainOut?.repaired, false);

  const richRepair = createUISession({ programId: "rep-rich", onlyWhenRichUI: true, throttleMs: 0 });
  richRepair.pushFrame("Intro\n\n<Card><DisallowedTag /></Card>");
  const repairedOut = await richRepair.finishFrameWithRepair(async () => {
    repairCalls += 1;
    return "Intro\n\n<Card><Text>Fixed</Text></Card>";
  });
  assert.equal(repairCalls, 1);
  assert.equal(repairedOut?.type, "ui_program");
  if (repairedOut?.type === "ui_program") {
    assert.equal(repairedOut.repaired, true);
    assert.equal(repairedOut.fellBack, false);
    assert.equal(repairedOut.hasRichUI, true);
  }
});
