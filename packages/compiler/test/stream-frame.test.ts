import assert from "node:assert/strict";
import test from "node:test";
import {
  compileMdx,
  CompilerError,
  createUISession,
  defineComponent,
  type RichUIDetectionPolicy,
} from "@intelligent-ui/compiler";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { VirtualNodeStore } from "@intelligent-ui/protocol";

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

test("nested outer mdx + inner jsx fences with a single closing fence recover into a live UI program across streaming and finishFrame", () => {
  const nestedSample = [
    "```mdx",
    "# 预算滑块",
    "```jsx",
    "const [n,setN]=useState(2);",
    "<Slider min={1} max={5} value={n} onChange={setN}/>",
    "```",
  ].join("\n");

  const doubleClosedSample = `${nestedSample}\n\`\`\``;
  const withOuterProse = `请拖动下方滑块：\n\n${nestedSample}\n\n可随时调整。`;

  const chunkPlans = [
    (s: string) => [...s], // 1-char streaming
    (s: string) => s.match(/.{1,7}/gs) ?? [s], // arbitrary mid-token chunks
    (s: string) => s.split("\n").map((line, i, arr) => (i < arr.length - 1 ? `${line}\n` : line)), // line-by-line
    (s: string) => [s], // single shot
  ];

  for (const doc of [nestedSample, doubleClosedSample, withOuterProse]) {
    for (const onlyWhenRichUI of [true, false] as const) {
      for (const split of chunkPlans) {
        const ui = createUISession({
          programId: "nested-fence-repro",
          onlyWhenRichUI,
          throttleMs: 0,
        });
        let leakedSource = false;
        for (const chunk of split(doc)) {
          const frame = ui.pushFrame(chunk);
          if (frame?.type === "markdown") {
            if (/```(?:mdx|jsx)|const\s*\[n|useState|<Slider/.test(frame.text)) {
              leakedSource = true;
            }
          } else if (frame?.type === "ui_program") {
            // Live streaming frames must never wrap the UI source in a markdown code block
            assert.doesNotMatch(frame.payload.code, /```jsx/);
          }
        }
        assert.equal(leakedSource, false, `Streaming leaked UI source for onlyWhenRichUI=${onlyWhenRichUI}`);

        const final = ui.finishFrame();
        assert.equal(final?.type, "ui_program", `Expected real ui_program (not code block) for onlyWhenRichUI=${onlyWhenRichUI}`);
        if (final?.type === "ui_program") {
          assert.equal(final.hasRichUI, true);
          assert.equal(final.fellBack, false);
          assert.doesNotMatch(final.payload.code, /```jsx|```mdx/);

          // Mount in real sandbox & verify interactive Slider actually works (not echoed code!)
          const host = createSandboxHost();
          const mounted = host.mount("nested-fence-mount", final.payload.code, final.payload.definitions);
          assert.equal(mounted.error, undefined);
          const store = new VirtualNodeStore();
          store.apply(mounted.ops, final.payload.generation);
          const sliders = store.findElementsByType("slider");
          assert.equal(sliders.length, 1);
          assert.equal(sliders[0]!.props.value, 2);
          const onChange = sliders[0]!.props.onChange as { $cb: number };
          const updated = host.dispatchCallback("nested-fence-mount", onChange.$cb, [4], true);
          assert.equal(updated.error, undefined);
          store.apply(updated.ops, final.payload.generation + 1);
          assert.equal(store.findElementsByType("slider")[0]!.props.value, 4);
          assert.match(store.exportMarkdown(), /预算滑块/);
          assert.doesNotMatch(store.exportMarkdown(), /```jsx|const \[n/);
        }
      }
    }
  }
});

test("unrecoverable nested or unclosed UI fences fall back safely without echoing raw UI code", () => {
  const unrecoverableCases = [
    // Syntax-broken Slider inside nested mdx + jsx fences
    ["```mdx", "# 预算滑块", "```jsx", "const [n,setN]=useState(2);", "<Slider min={1} max={5} broken={{{", "```"].join("\n"),
    // Truncated mid-hook declaration inside nested mdx + jsx fences (no closing fence)
    ["```mdx", "# 预算滑块", "```jsx", "const [n,set"].join("\n"),
    // Closed nested mdx + jsx fences with truncated JS declaration (no useState yet)
    ["```mdx", "# 预算滑块", "```jsx", "const [n,set", "```"].join("\n"),
    // Closed single mdx fence with broken non-hook JS statement
    ["```mdx", "# 预算滑块", "const [n,setN]=broken(((", "```"].join("\n"),
  ];

  for (const sample of unrecoverableCases) {
    for (const onlyWhenRichUI of [true, false] as const) {
      const ui = createUISession({
        programId: "nested-fence-fallback",
        onlyWhenRichUI,
        fallbackOnError: true,
        throttleMs: 0,
      });
      for (const ch of sample) {
        const frame = ui.pushFrame(ch);
        if (frame?.type === "markdown") {
          assert.doesNotMatch(frame.text, /```|const \[n|useState|<Slider/);
        }
      }
      const final = ui.finishFrame();
      assert.ok(final);
      assert.equal(final.fellBack, true, `Expected safe fallback for: ${sample}`);
      const visible = final.type === "markdown" ? final.text : final.payload.fallbackMarkdown;
      assert.match(visible, /预算滑块/);
      assert.doesNotMatch(visible, /```|const \[n|useState|<Slider|broken/);
    }
  }

  // Unclosed UI fence directly in compileMdx (when unwrapFences is bypassed) is caught by quality guard
  assert.throws(
    () =>
      compileMdx("# 预算滑块\n```jsx\nconst [n,setN]=useState(2);\n<Slider min={1} max={5} value={n} onChange={setN}/>", {
        programId: "direct-unclosed-ui-fence",
        fallbackMarkdown: "预算滑块",
        validateInitialRender: true,
        failOnRenderAnomaly: true,
      }),
    (err: unknown) => err instanceof CompilerError && err.code === "RENDER_ANOMALY"
  );
});

test("nested UI fence recovery preserves ordinary programming examples, inline code, and non-UI code blocks", () => {
  // 1. Regular React tutorial with `import` / `<div>` / `className=` inside ```jsx stays literal Markdown
  const reactTutorial = [
    "这是一个标准 React 示例：",
    "",
    "```jsx",
    'import { useState } from "react";',
    "export default function Counter() {",
    "  const [count, setCount] = useState(0);",
    '  return <div className="counter"><button onClick={() => setCount(c => c + 1)}>{count}</button></div>;',
    "}",
    "```",
  ].join("\n");

  // 2. Documentation block using 4-backtick ````markdown around ```jsx UI sample stays literal Markdown
  const markdownDocBlock = [
    "写法参考：",
    "",
    "````markdown",
    "```jsx",
    "const [n,setN]=useState(2);",
    "<Slider min={1} max={5} value={n} onChange={setN}/>",
    "```",
    "````",
  ].join("\n");

  // 3. Inline code spans and Python / HTML code blocks stay literal Markdown
  const inlineAndPython = [
    "请勿直接输出 `<Slider min={1} max={5} />` 或 `const [n,setN]=useState(2);`。",
    "",
    "```python",
    'print("<Slider />")',
    "```",
    "",
    "```html",
    "<Card><Text>demo</Text></Card>",
    "```",
  ].join("\n");

  for (const doc of [reactTutorial, markdownDocBlock, inlineAndPython]) {
    const { frames, accMarkdown, final } = runCharByChar(doc, { onlyWhenRichUI: true, throttleMs: 0 });
    assert.ok(frames.every((f) => f.type === "markdown"), `Programming example must stay markdown: ${doc.slice(0, 40)}`);
    assert.equal(final?.type, "markdown");
    if (final?.type === "markdown") {
      assert.equal(final.fellBack, false);
      assert.equal(accMarkdown + final.delta, doc);
      assert.equal(final.text, doc);
    }
  }

  // 4. Outer ```mdx containing a legitimate ```python snippet AND real UI <Card> preserves Python and renders <Card>
  const outerMdxWithPython = [
    "```mdx",
    "# Python 示例",
    "```python",
    'print("<Card>")',
    "```",
    "<Card><Text>运行成功</Text></Card>",
    "```",
  ].join("\n");

  const ui = createUISession({ programId: "mdx-with-python", onlyWhenRichUI: true, throttleMs: 0 });
  for (const ch of outerMdxWithPython) ui.pushFrame(ch);
  const final = ui.finishFrame();
  assert.equal(final?.type, "ui_program");
  if (final?.type === "ui_program") {
    assert.equal(final.hasRichUI, true);
    assert.equal(final.fellBack, false);
    const host = createSandboxHost();
    const mounted = host.mount("mdx-with-python", final.payload.code);
    assert.equal(mounted.error, undefined);
    const store = new VirtualNodeStore();
    store.apply(mounted.ops, final.payload.generation);
    assert.equal(store.findElementsByType("card").length, 1);
    const md = store.exportMarkdown();
    assert.match(md, /```python[\s\S]*print\("<Card>"\)[\s\S]*```/);
    assert.match(md, /运行成功/);
  }
});
