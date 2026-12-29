import { test } from "node:test";
import assert from "node:assert/strict";
import {
  resolveSemanticColor,
  DEFAULT_WEB_THEME_TOKENS as light,
  DARK_WEB_THEME_TOKENS as dark,
} from "../dist-ts/core/index.js";

function rgb(hex: string) {
  return [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255);
}
function y(rgb: number[]) {
  return rgb
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
}
function ratio(a: number[], b: number[]) {
  const p = y(a),
    q = y(b);
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
}

test("Every semantic text role remains legible on a card and a tinted badge", () => {
  for (const t of [light, dark]) {
    const base = rgb(t.cardSurface);
    for (const name of ["info", "warning", "success", "danger", "discovery", "highlight", "link"]) {
      const rendered = rgb(resolveSemanticColor(name, t));
      const tinted = base.map((v, i) => v + ((rendered[i]! - v) * 31) / 255);
      assert.ok(ratio(rendered, tinted) >= 4.5, name);
      assert.ok(ratio(rendered, base) >= 4.5, name);
      assert.ok(ratio(rendered, rgb(t.onAccentColor)) >= 4.5, name);
    }
  }
  assert.equal(resolveSemanticColor("link", { ...light, linkColor: "var(--my-link)" }), "var(--my-link)");
  assert.equal(resolveSemanticColor("success", dark), dark.successColor);
});
