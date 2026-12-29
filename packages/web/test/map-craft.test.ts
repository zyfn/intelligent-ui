import assert from "node:assert/strict";
import { test } from "node:test";
import { type PropValue, VirtualNodeStore } from "@intelligent-ui/protocol";
import { renderStoreToHtml } from "../dist-ts/index.js";
function render(markers: PropValue[], routes: PropValue[]) {
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "map"],
      [4, 1, 0, 0],
      [5, 1, "markers", markers],
      [5, 1, "routes", routes],
      [5, 1, "onMarkerClick", { $cb: 4 }],
    ],
    1,
  );
  return { html: renderStoreToHtml(store, { emitInteractiveAttributes: true }), copy: store.exportMarkdown() };
}

test("Coincident markers share one drawing and retain independent explicit activations", () => {
  const stops = ["a", "b", "c", "d"].map((id, i) => ({
    id,
    title: "Place " + id,
    lat: [30, 30.01, 30.01, 30.02][i]!,
    lng: 120,
    group: i > 1 ? "PM" : "AM",
  }));
  const { html } = render(stops, [
    { mode: "line", group: "AM" },
    { mode: "line", group: "PM" },
  ]);
  assert.match(html, /data-routes="2"/);
  assert.match(html, /data-stops="2,3"/);
  assert.equal(html.match(/data-iui-cb="4"/g)?.length, 4);
  assert.equal(html.match(/data-iui="map-poi"/g)?.length, 4);
  assert.equal(html.match(/<polyline/g)?.length, 2);
});

test("Route-only fallback never exposes source and never joins malformed coordinates", () => {
  const { html, copy } = render(
    [],
    [
      {
        mode: "line",
        points: [
          [10, 179.9],
          [10, -179.9],
          [10, -179.7],
        ],
      },
      {
        mode: "line",
        points: [
          [30, 100],
          [300, 120],
          [32, 100],
        ],
      },
    ],
  );
  assert.match(html, /data-routes="1"/);
  assert.match(html, /stroke-dasharray="5 5"/);
  assert.doesNotMatch(html, /NaN|Infinity/);
  assert.equal(copy, "Map");
  const points = html
    .match(/points="([^"]+)"/)![1]!
    .split(" ")
    .map((x) => parseFloat(x));
  assert.ok(points[0]! < points[1]! && points[1]! < points[2]!);
});
