import test from "node:test";
import assert from "node:assert/strict";
import { VirtualNodeStore, type PatchOp, type PropValue } from "@intelligent-ui/protocol";
import {
  COMPACT_WEB_SPACING,
  DARK_WEB_THEME_TOKENS,
  DEFAULT_WEB_THEME_TOKENS,
  RELAXED_WEB_SPACING,
  renderStoreToVNode,
  withWebSpacing,
  type WebThemeTokens,
} from "../dist-ts/index.js";

interface Node {
  tag: string;
  style: Record<string, unknown>;
  children: Node[];
}

function render(ops: PatchOp[], tokens: WebThemeTokens = DEFAULT_WEB_THEME_TOKENS): Node {
  const store = new VirtualNodeStore();
  assert.ok(store.apply(ops, 1));
  return renderStoreToVNode<Node>(store, (tag, props, ...children) => ({
    tag,
    style: (props?.style ?? {}) as Record<string, unknown>,
    children: children.filter((c): c is Node => !!c && typeof c !== "string"),
  }), { tokens });
}

test("Title and Text use logical alignment across the full line, including after a gap", () => {
  for (const align of ["start", "center", "end"]) {
    const tree = render([
      [1, 1, "title"], [5, 1, "textAlign", align], [4, 1, 0, 0],
      [1, 2, "text"], [5, 2, "textAlign", align], [4, 2, 0, 1],
      [1, 3, "text"], [5, 3, "textAlign", "end"], [4, 3, 2, 0],
    ]);
    const [title, gap] = tree.children;
    const text = gap!.children[0]!;
    assert.equal(gap!.style.alignSelf, "stretch");
    for (const node of [title!, text]) {
      assert.equal(node.style.textAlign, align);
      assert.equal(node.style.width, "100%");
      assert.equal(node.style.display, "block");
    }
    assert.equal(text.children[0]!.style.width, undefined);
  }
  const row = render([
    [1, 1, "row"], [4, 1, 0, 0],
    [1, 2, "text"], [5, 2, "textAlign", "end"], [4, 2, 1, 0],
    [1, 3, "title"], [5, 3, "textAlign", "center"], [4, 3, 1, 1],
  ]).children[0]!;
  for (const child of row.children) assert.equal(child.style.width, undefined);
});

test("Row and Col preserve themed insets, media edges, clip and explicit host overrides", () => {
  for (const tag of ["row", "col"]) {
    for (const tokens of [DEFAULT_WEB_THEME_TOKENS, DARK_WEB_THEME_TOKENS,
      withWebSpacing(DEFAULT_WEB_THEME_TOKENS, COMPACT_WEB_SPACING),
      withWebSpacing(DEFAULT_WEB_THEME_TOKENS, RELAXED_WEB_SPACING)]) {
      const box = (props: Record<string, PropValue>, child = "text") => render([
        [1, 1, "title"], [4, 1, 0, 0],
        [1, 2, tag], [4, 2, 0, 1],
        ...Object.entries(props).map(([key, value]): PatchOp => [5, 2, key, value]),
        [1, 3, child], [4, 3, 2, 0],
      ], tokens).children[1]!;
      const gap = box({surface:"subtle", radius:"lg"});
      const {style} = gap.children[0]!;
      assert.equal(gap.style.alignSelf, "stretch");
      assert.equal(style.background, tokens.cardSoftSurface);
      assert.equal(style.padding, tokens.spacing.md+"px");
      assert.equal(style.borderRadius, tokens.radiusLarge+"px");
      assert.equal(style.boxSizing, "border-box");
      assert.equal(box({surface:"elevated"}).children[0]!.style.background, tokens.cardSurface);
      assert.equal(box({surface:"subtle", padding:"none"}).children[0]!.style.padding, "0px");
      assert.equal(box({surface:"subtle", padding:"xs"}).children[0]!.style.padding, tokens.spacing.xs+"px");
      assert.equal(box({surface:"clear"}).children[0]!.style.padding, undefined);
      const media = box({surface:"subtle", clip:true, radius:"none"}, "image").children[0]!;
      assert.equal(media.style.padding, undefined);
      assert.equal(media.style.overflow, "hidden");
      assert.equal(media.style.borderRadius, "0px");
    }
  }
});

test("A stretched column distributes all three children", () => {
  for (const value of ["between","around","evenly"]) {
    const tree = render([
      [1, 1, "row"], [5, 1, "align", "stretch"], [4, 1, 0, 0],
      [1, 2, "col"], [5, 2, "justify", value], [4, 2, 1, 0],
      [1, 3, "text"], [4, 3, 2, 0], [1, 4, "text"], [4, 4, 2, 1], [1, 5, "text"], [4, 5, 2, 2],
    ]);
    const row = tree.children[0]!;
    assert.equal(row.style.alignItems, "stretch");
    const column = row.children[0]!;
    assert.equal(column.style.justifyContent, "space-"+value);
    assert.equal(column.children.length, 3);
  }
});
