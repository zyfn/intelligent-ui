import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { VirtualNodeStore, type PropValue } from "@intelligent-ui/protocol";
import { renderStoreToHtml, DEFAULT_WEB_THEME_TOKENS, DARK_WEB_THEME_TOKENS } from "../dist-ts/index.js";

function render(type: string, data: Record<string, PropValue>[], extra: Record<string, PropValue> = {}) {
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "chart"],
      [4, 1, 0, 0],
      [5, 1, "data", data],
      [5, 1, "xAxis", "x"],
      [5, 1, "series", [{ type, dataKey: "y", label: "Observed" }]],
      [5, 1, "showValues", true],
      [5, 1, "valuePrefix", "¥"],
    ],
    1,
  );
  for (const [k, v] of Object.entries(extra)) store.apply([[5, 1, k, v]], 2);
  const html = renderStoreToHtml(store);
  assert.doesNotMatch(html, /NaN|Infinity|undefined/);
  return html;
}

test("Signed bars share a zero line, retain cents and distinguish missing from zero", () => {
  const rows = [
    { x: "Q1", y: -74.5 },
    { x: "Q2", y: 25.5 },
    { x: "Q3", y: 0 },
    { x: "Q4", y: null },
  ];
  const html = render("bar", rows);
  assert.match(html, /−¥74.50/);
  const rects = Array.from(html.matchAll(/<rect .*?y="([\d.]+)".*?height="([\d.]+)"/g));
  assert.equal(rects.length, 3);
  const [neg, pos, zero] = rects.map((m) => ({ y: Number(m[1]), height: Number(m[2]) }));
  assert.ok(neg!.height > pos!.height);
  assert.equal(zero!.height, 0);
  assert.ok(Math.abs(neg!.y - pos!.y - pos!.height) < 1e-6);
  const horizontal = render("bar", rows, { orientation: "horizontal", stacked: true });
  assert.match(horizontal, /−¥74.50/);
  assert.match(horizontal, /Observed —/);
  assert.doesNotMatch(horizontal, /width:-/);
});

test("Missing points break a path, area fills close and a pie exposes totals and category labels", () => {
  const data = [
    { x: "A", y: 3 },
    { x: "B", y: 5 },
    { x: "C", y: null },
    { x: "D", y: -1 },
    { x: "E", y: 0 },
  ];
  assert.equal(render("line", data).match(/<path /g)?.length, 2);
  assert.equal(render("area", data).match(/ Z"/g)?.length, 2);
  assert.equal(render("scatter", data).match(/<circle /g)?.length, 4);
  const pie = render("pie", data.slice(0, 2));
  assert.equal(pie.match(/stroke-dashoffset=/g)?.length, 2);
  assert.match(pie, /38%/);
  assert.match(pie, /62%/);
  assert.match(pie, /¥8/);
  assert.match(pie, /A ¥3/);
});

test("Core and web chart palettes stay aligned with both documented presets", () => {
  const { presets } = JSON.parse(
    readFileSync(new URL("../../../spec/schema/theme-tokens.schema.json", import.meta.url), "utf8"),
  );
  for (const [variant, tokens] of [
    ["light", DEFAULT_WEB_THEME_TOKENS],
    ["dark", DARK_WEB_THEME_TOKENS],
  ] as const) {
    assert.deepEqual(tokens.chartPalette, presets[variant].chartPalette);
    for (const k of ["textPrimary", "textSecondary", "textTertiary", "cardSurface", "tableHeaderSurface"] as const)
      assert.equal(tokens[k], presets[variant][k]);
    const expected = variant === "light"
      ? ["#E6B94C", "#C28B37", "#7D9B8B", "#6982A0", "#B97A6B", "#9A9082"]
      : ["#F6D477", "#E6B260", "#86C2A3", "#8AB4E8", "#E39B8B", "#BEB5A8"];
    assert.deepEqual(tokens.chartPalette, expected);
  }
});

test("Scale finite extremes before computing geometry or totals", () => {
  const m = Number.MAX_VALUE;
  const rows = [
    { x: -m, y: m },
    { x: m, y: -m },
    { x: 0, y: m },
  ];
  for (const type of ["bar", "line", "area", "scatter", "pie"]) render(type, rows);
  render("bar", rows, {
    orientation: "horizontal",
    stacked: true,
    series: [
      { type: "bar", dataKey: "y" },
      { type: "bar", dataKey: "x" },
    ],
  });
  assert.match(render("pie", rows), /50%/);
});

test("The expandable table preserves repeated categories, raw precision, negative amounts and missing observations", () => {
  const html = render("line", [
    { x: "first", y: 0 },
    { x: "first", y: -73.5 },
    { x: "<label>", y: null },
    { x: "fourth", y: 1.000025, hidden: "unplotted property" },
  ]);
  const detailsStart = html.indexOf("<details");
  const svgEnd = html.indexOf("</svg>");
  assert.ok(svgEnd > 0 && svgEnd < detailsStart, "Chart SVG must sit outside <details><summary> so interaction and a11y stay intact");
  const details = html.slice(detailsStart);
  assert.match(details, /data-iui="chart-values"/);
  assert.match(details, /<summary[^>]*>View data \(4\)<\/summary>/);
  assert.match(details, /<\/summary>.*<table/s);
  assert.equal((details.match(/scope="row"/g) ?? []).length, 4);
  for (const ink of ["¥0", "−¥73.50", "¥1.000025", "—", "&lt;label&gt;", "A dash means no value."]) {
    assert.ok(details.includes(ink), ink);
  }
  assert.doesNotMatch(details, /unplotted property/);
});

test("A malformed chart observation retains its position without making the whole reply unreadable", () => {
  const html = render("line", [], {
    data: [{ x: "one", y: 2 }, null, { x: "three", y: 4 }],
    series: [null, { type: "line", dataKey: "y", label: "Valid" }],
  });
  assert.match(html, /View data \(3\)/);
  assert.match(html, />—<\/td>/);
  assert.doesNotMatch(html, /<path /);
});

test("Stacked areas accumulate independently of bars and bar labels contrast their fill", () => {
  const rows = [{ x: "A", y: 2, z: 2 }, { x: "B", y: 2, z: 2 }];
  const series = ["y", "z"].map(dataKey => ({ dataKey, type: "area" }));
  const html = render("area", rows, { stacked: true, series });
  const ordinates = [...html.matchAll(/<circle [^>]*cy="([\d.]+)"/g)].map(m => Number(m[1]));
  assert.equal(ordinates.length, 4);
  assert.ok(ordinates[2]! < ordinates[0]!);
  assert.match(render("bar", rows, { stacked: true }), /<text [^>]*fill="#000000"/);
});
