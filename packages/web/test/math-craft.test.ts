import assert from "node:assert/strict";
import { test } from "node:test";
import { VirtualNodeStore } from "@intelligent-ui/protocol";
import { parseMathLatex, renderStoreToHtml } from "../dist-ts/index.js";

test("Accents survive parsing without exposing command names in equation content", () => {
  const input = String.raw`\bar{x}=\frac{1}{n}\sum_{i=1}^n x_i\qquad\vec{v}=\sqrt[3]{8}`;
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "math"],
      [4, 1, 0, 0],
      [5, 1, "value", input],
      [5, 1, "block", true],
    ],
    1,
  );
  const html = renderStoreToHtml(store);
  assert.match(html, /data-math-node="bar"/);
  assert.match(html, /data-math-node="vector"/);
  assert.match(html, /data-math-node="sqrt"/);
  assert.match(html, /<sup\b[^>]*>3<\/sup>/);
  assert.doesNotMatch(html, />(bar|vec|sqrt|overline)</);
  assert.deepEqual(parseMathLatex("\\bar{x}"), {
    kind: "seq",
    accent: "bar",
    children: [{ kind: "text", value: "x" }],
  });
  assert.ok(JSON.stringify(parseMathLatex("\\sqrt".repeat(20000) + "x")).length < 2048);
  assert.deepEqual(parseMathLatex("{".repeat(20000)), { kind: "text", value: "…" });
});
