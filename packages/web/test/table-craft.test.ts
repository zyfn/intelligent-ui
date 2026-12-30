import { test } from "node:test";
import assert from "node:assert/strict";
import { VirtualNodeStore, type PropValue } from "@intelligent-ui/protocol";
import { renderStoreToHtml, DARK_WEB_THEME_TOKENS } from "../dist-ts/index.js";

function specimen(rows: PropValue[]) {
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "table"],
      [4, 1, 0, 0],
      [
        5,
        1,
        "columns",
        [
          { key: "id", label: "路线" },
          { key: "a", label: "区间" },
          { key: "b", label: "总价", align: "end" },
        ],
      ],
      [5, 1, "rows", rows],
      [5, 1, "stickyHeader", true],
      [5, 1, "emptyLabel", "等待数据"],
    ],
    1,
  );
  return renderStoreToHtml(store, { tokens: DARK_WEB_THEME_TOKENS });
}
test("Wide tables keep labeled axes, opaque row headers and readable numeric values", () => {
  const html = specimen(
    Array.from({ length: 8 }, (_, i) => ({ id: "第" + i + "班", a: "06:08 → 07:38", b: "¥1,280/晚" })),
  );
  assert.equal(html.match(/scope="col"/g)?.length, 3);
  assert.equal(html.match(/scope="row"/g)?.length, 8);
  assert.equal(html.match(/position:sticky/g)?.length, 11);
  assert.equal(html.match(/white-space:nowrap/g)?.length, 16);
  assert.match(html, /max-height:320px/);
  assert.ok(html.includes("background:" + DARK_WEB_THEME_TOKENS.cardSurface));
  const empty = specimen([]);
  assert.match(empty, /等待数据/);
  assert.doesNotMatch(empty, /max-height:320px/);
});

test("A long first-column description can scroll away instead of occupying a fixed strip", () => {
  const html = specimen([{ id: "A full line of explanatory prose", a: "A", b: "B" }]);
  assert.doesNotMatch(html, /position:sticky/);
});
