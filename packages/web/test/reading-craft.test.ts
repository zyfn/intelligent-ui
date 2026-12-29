import assert from "node:assert/strict";
import test from "node:test";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { compileMdx } from "@intelligent-ui/compiler";
import {
  WebProgramSessionController,
  renderStoreToHtml,
  renderStoreToVNode,
  DARK_WEB_THEME_TOKENS,
} from "../dist-ts/index.js";

function sample(source: string) {
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "markdown"],
      [4, 1, 0, 0],
      [5, 1, "children", source],
    ],
    1,
  );
  return store;
}

test("Generated reading passages survive compilation, sandboxing and HTML presentation", async () => {
  const body =
    "## 一个小实验\n\n第一轮 **9 人**选了 X，第二轮 **6 人**选了 X。\n\n> 一次只改变一个条件。\n\n1. 调平音量。\n2. 比较。\n\n保留 `sample_id`。";
  const { payload } = compileMdx(body, { programId: "passage", fallbackMarkdown: body });
  const session = new WebProgramSessionController("passage");
  try {
    await session.load(payload);
    const html = renderStoreToHtml(session.store);
    assert.equal(html.match(/<strong\b/g)?.length, 2);
    assert.equal(html.match(/<li\b/g)?.length, 2);
    assert.match(html, /<ol\b/);
    assert.match(html, /<blockquote\b/);
    assert.match(html, /<code[^>]*>sample_id<\/code>/);
    assert.doesNotMatch(html, /\*\*|&gt; 一次/);
  } finally {
    await session.unmount();
  }
});

test("Measurement spans do not rewrite values, code, whitespace or labels", () => {
  const store = sample("**06:08 → 07:38** · ¥1,280/晚 · 4 km/h · `¥74.50`");
  const html = renderStoreToHtml(store);
  assert.equal(html.match(/white-space:nowrap/g)?.length, 3);
  assert.match(html, /<code[^>]*>¥74\.50<\/code>/);
  assert.match(html, />06:08 → 07:38<\/span>/);
  assert.match(html, />¥1,280\/晚<\/span>/);
  store.apply([[5, 1, "children", "换成 **第二份**"]], 2);
  const changed = renderStoreToHtml(store, { tokens: DARK_WEB_THEME_TOKENS });
  assert.ok(changed.includes(DARK_WEB_THEME_TOKENS.textPrimary));
  assert.match(changed, />第二份<\/strong>/);
  assert.doesNotMatch(changed, /06:08/);
});

test("Only validated host actions are emitted from a link, and code stays literal", () => {
  const store = sample(
    "[条件](/offer) [无效](javascript:alert(1))\n\n![说明](https://example.com/image.png)\n\n<img src=x>\n\n`<input>`",
  );
  const html = renderStoreToHtml(store, { baseUrl: "https://example.com/", emitInteractiveAttributes: true });
  assert.equal(html.match(/data-iui-action=/g)?.length, 1);
  assert.match(html, /https:\/\/example.com\/offer/);
  assert.match(html, /&lt;input&gt;/);
  assert.match(html, /说明/);
  assert.doesNotMatch(html, /\shref=|<img|javascript:|image\.png/);
  const callbacks: (() => void)[] = [];
  const dispatched: unknown[] = [];
  function h(tag: string, props: Record<string, unknown> | null, ...children: unknown[]) {
    if (typeof props?.onClick === "function") callbacks.push(props.onClick as () => void);
    return { tag, children };
  }
  renderStoreToVNode(store, h, { baseUrl: "https://example.com/", onAction: (a) => dispatched.push(a) });
  assert.equal(dispatched.length, 0);
  assert.equal(callbacks.length, 1);
  callbacks[0]!();
  assert.deepEqual(dispatched, [{ type: "open_url", payload: { url: "https://example.com/offer" } }]);
});

test("GFM tables and task lists render as semantic elements, checkmarks are read-only", () => {
  const html = renderStoreToHtml(sample("|班次|价格|\n|---|---:|\n|周六|¥74.50|\n\n- [x] 车票\n- [ ] ~~旧计划~~"));
  assert.match(html, /<table\b/);
  assert.match(html, /scope="row"/);
  assert.equal(html.match(/type="checkbox"/g)?.length, 2);
  assert.equal(html.match(/disabled/g)?.length, 2);
  assert.match(html, /<del[^>]*>旧计划<\/del>/);
});

test("Brief adjustments and unit prices stay intact without binding the adjacent description", () => {
  const html = renderStoreToHtml(sample("每场 240 元 − 优惠 30 元。房费 ¥1,280/晚含双早。"));
  assert.match(html, />240 元<\/span>/);
  assert.match(html, />− 优惠 30 元<\/span>/);
  assert.match(html, />¥1,280\/晚<\/span>含双早/);
});
