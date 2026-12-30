import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CORE_PRIMITIVE_TAGS,
  EXTENDED_PRIMITIVE_TAGS,
  detectRenderAnomalies,
  hasLoneSurrogate,
  isGestureRequiredAction,
  mergeUIProgramPayload,
  parseStandardAction,
  parseUIProgramPayload,
  PatchOpCode,
  patchOp,
  PRIMITIVES,
  PRIMITIVE_BY_TAG,
  validateActionEnvelope,
  validateStateSnapshot,
  VirtualNodeStore,
  type ActionEnvelope,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";

const __dirname = dirname(fileURLToPath(import.meta.url));

test("Moving children never duplicates a node or changes the source of an invalid move", () => {
  const path = resolve(__dirname, "../../../spec/fixtures/04-streaming-recovery/reorder.json");
  const store = new VirtualNodeStore();
  for (const [generation, frame] of JSON.parse(readFileSync(path, "utf8")).entries()) {
    assert.ok(store.apply(frame.ops, generation));
    assert.deepEqual(store.rootIds, frame.roots);
    for (const [id, children] of [[1, frame.first], [5, frame.second]] as const) {
      const parent = store.getNode(id);
      assert.ok(parent?.kind === "element");
      assert.deepEqual(parent.children, children);
      for (const child of parent.children) assert.equal(store.getNode(child)?.parentId, id);
    }
  }
});
const REPO_ROOT = resolve(__dirname, "../../..");

test("32 primitives match spec/schema/primitives.schema.json 1:1", () => {
  const spec = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/schema/primitives.schema.json"), "utf8"));
  assert.equal(CORE_PRIMITIVE_TAGS.length, 28);
  assert.equal(EXTENDED_PRIMITIVE_TAGS.length, 4);
  assert.equal(PRIMITIVES.length, 32);

  const specTags = spec.primitives.map((p: { tag: string }) => p.tag).sort();
  const codeTags = PRIMITIVES.map((p) => p.tag).sort();
  assert.deepEqual(codeTags, specTags);
});

test("VirtualNodeStore enforces monotonic generation and exports live Markdown", () => {
  const fixture = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/fixtures/01-static-card/expected.json"), "utf8")
  );
  const store = new VirtualNodeStore();
  assert.equal(store.apply(fixture.expectedOps, 2), true);
  assert.equal(store.exportMarkdown(), fixture.expectedMarkdown);

  // Stale generation 1 must be ignored without corrupting state
  assert.equal(store.apply([[3, 1]], 1), false);
  assert.equal(store.generation, 2);
  assert.equal(store.exportMarkdown(), fixture.expectedMarkdown);
});

test("validateStateSnapshot enforces hard quotas (8KB, depth 8, keys 128, lone surrogate, accessors, non-finite)", () => {
  assert.equal(validateStateSnapshot({ budget: 800, ok: true }).ok, true);

  // > 8192 bytes
  assert.equal(
    validateStateSnapshot({ big: "a".repeat(9000) }).code,
    "STATE_MAX_BYTES"
  );

  // depth > 8
  let deep: Record<string, unknown> = { leaf: 1 };
  for (let i = 0; i < 10; i++) deep = { nested: deep };
  assert.equal(validateStateSnapshot(deep).code, "STATE_MAX_DEPTH");

  // keys > 128
  const many: Record<string, number> = {};
  for (let i = 0; i < 130; i++) many[`k${i}`] = i;
  assert.equal(validateStateSnapshot(many).code, "STATE_MAX_KEYS");

  // UTF-16 lone surrogate
  assert.equal(hasLoneSurrogate("\uD800"), true);
  assert.equal(hasLoneSurrogate("😀"), false);
  assert.equal(
    validateStateSnapshot({ bad: "hi\uD800" }).code,
    "STATE_LONE_SURROGATE"
  );

  // Accessor getter
  const withGetter: Record<string, unknown> = {};
  Object.defineProperty(withGetter, "evil", {
    enumerable: true,
    get() {
      return 1;
    },
  });
  assert.equal(validateStateSnapshot(withGetter).code, "STATE_ACCESSOR_FORBIDDEN");

  // Non-plain object
  class Custom {
    x = 1;
  }
  assert.equal(validateStateSnapshot({ c: new Custom() }).code, "STATE_NON_PLAIN_OBJECT");

  // Non-finite number
  assert.equal(validateStateSnapshot({ n: Number.NaN }).code, "STATE_NON_FINITE");
  assert.equal(validateStateSnapshot({ n: Number.POSITIVE_INFINITY }).code, "STATE_NON_FINITE");
});

test("validateActionEnvelope detects fallback cycles and gesture requirements", () => {
  const a: { type: string; fallbackAction?: ActionEnvelope } = { type: "open_url" };
  const b: { type: string; fallbackAction?: ActionEnvelope } = { type: "copy", fallbackAction: a };
  a.fallbackAction = b;

  assert.equal(validateActionEnvelope(a).code, "ACTION_CYCLE");
  assert.equal(isGestureRequiredAction("open_url"), true);
  assert.equal(isGestureRequiredAction("share"), true);
  assert.equal(isGestureRequiredAction("copy"), false);
});

test("parseUIProgramPayload accepts valid flat payload and rejects malformed ones", () => {
  const parsed = parseUIProgramPayload({
    version: 1,
    programId: "p1",
    generation: 1,
    code: '__iui.render(() => __iui.jsx("card", null));',
    fallbackMarkdown: "fallback",
  });
  assert.equal(parsed.code, '__iui.render(() => __iui.jsx("card", null));');

  assert.throws(() => parseUIProgramPayload({ version: 2 }));
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "p1",
      generation: -1,
      code: '__iui.render(() => __iui.jsx("card", null));',
      fallbackMarkdown: "",
    })
  );
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "p1",
      generation: 1,
      code: "",
      fallbackMarkdown: "",
    })
  );
});

test("detectRenderAnomalies catches malformed runtime text without false positives on normal prose", () => {
  const cleanStore = new VirtualNodeStore();
  cleanStore.apply(
    [
      [1, 1, "col"],
      [1, 2, "text"],
      [2, 3, "Fresh banana smoothie by the Rooftop Infinity Pool; avoid undefined behavior in C++."],
      [4, 3, 2, 0],
      [4, 2, 1, 0],
      [4, 1, 0, 0],
    ],
    1
  );
  assert.deepEqual(detectRenderAnomalies(cleanStore), []);

  const dirtyStore = new VirtualNodeStore();
  dirtyStore.apply(
    [
      [1, 1, "col"],
      [1, 2, "text"],
      [2, 3, "预计耗时 NaN小时NaN分"],
      [4, 3, 2, 0],
      [1, 4, "text"],
      [2, 5, "¥NaN"],
      [4, 5, 4, 0],
      [1, 6, "text"],
      [2, 7, "[object Object]"],
      [4, 7, 6, 0],
      [1, 8, "text"],
      [2, 9, "undefined"],
      [4, 9, 8, 0],
      [1, 10, "text"],
      [2, 11, "Total: -Infinity"],
      [4, 11, 10, 0],
      [4, 2, 1, 0],
      [4, 4, 1, 1],
      [4, 6, 1, 2],
      [4, 8, 1, 3],
      [4, 10, 1, 4],
      [4, 1, 0, 0],
    ],
    1
  );
  const anomalies = detectRenderAnomalies(dirtyStore);
  assert.equal(anomalies.length, 5);
  assert.deepEqual(
    anomalies.map((a) => a.pattern),
    ["NaN", "NaN", "[object Object]", "undefined", "Infinity"]
  );

  const chartSpec = PRIMITIVE_BY_TAG.get("chart");
  assert.ok(chartSpec?.allowedProps.includes("layout"));
  assert.ok(chartSpec?.allowedProps.includes("showValueLabels"));
  assert.ok(chartSpec?.allowedProps.includes("stacked"));
  assert.deepEqual(chartSpec?.enumProps?.layout, ["vertical", "horizontal"]);
  assert.equal(PRIMITIVE_BY_TAG.get("timeline"), undefined);
  assert.ok(PRIMITIVE_BY_TAG.get("segmented-control"));
  assert.equal(PRIMITIVE_BY_TAG.get("image")?.allowedProps.includes("id"), false);
  assert.ok(PRIMITIVE_BY_TAG.get("text")?.allowedProps.includes("lineThrough"));
  assert.equal(PRIMITIVE_BY_TAG.get("svg")?.allowedProps.includes("elements"), false);
});

test("P1 security & integrity: forbidden state keys, action URL scheme allowlist, and VirtualNodeStore cycle/duplicate guards", () => {
  // P1-3: Own __proto__ / constructor / prototype keys must be rejected
  const protoSnap = JSON.parse('{"__proto__":{"polluted":true}}');
  assert.equal(validateStateSnapshot(protoSnap).code, "STATE_FORBIDDEN_KEY");
  assert.equal(validateStateSnapshot({ nested: { constructor: 1 } }).code, "STATE_FORBIDDEN_KEY");
  assert.equal(validateStateSnapshot({ nested: { prototype: 1 } }).code, "STATE_FORBIDDEN_KEY");

  // P1-2: Action URL scheme allowlist across primary & fallback chains + null/blank guards
  assert.equal(validateActionEnvelope(null as unknown as ActionEnvelope).code, "ACTION_INVALID_TYPE");
  assert.equal(validateActionEnvelope({ type: "   " }).code, "ACTION_INVALID_TYPE");
  for (const badUrl of [
    "javascript:alert(1)",
    "JAVASCRIPT:alert(1)",
    "file:///etc/passwd",
    "tel:+1234567890",
    "//evil.example/phish",
    "/\\evil.example/phish",
    "https://ok.example/\nSet-Cookie:a=1",
  ]) {
    assert.equal(
      validateActionEnvelope({ type: "open_url", payload: { url: badUrl } }).code,
      "ACTION_UNSAFE_URL",
      `Expected ACTION_UNSAFE_URL for ${badUrl}`
    );
    assert.equal(
      validateActionEnvelope({
        type: "issue_new_turn",
        payload: { message: "hi" },
        fallbackAction: { type: "open_url", payload: { url: badUrl } },
      }).code,
      "ACTION_UNSAFE_URL",
      `Expected fallback ACTION_UNSAFE_URL for ${badUrl}`
    );
  }
  assert.equal(validateActionEnvelope({ type: "open_url", payload: { url: "https://example.com/a" } }).ok, true);
  assert.equal(validateActionEnvelope({ type: "open_url", payload: { url: "/api/redir/hotel-1" } }).ok, true);

  // Built-in open_image_lightbox validates src and optional images entries
  assert.equal(
    validateActionEnvelope({
      type: "open_image_lightbox",
      payload: {
        src: "https://cdn.example.com/hotel.jpg",
        alt: "Hotel",
        images: [{ src: "/media/room-1.jpg", alt: "Room" }, "https://cdn.example.com/pool.jpg"],
      },
    }).ok,
    true
  );
  assert.equal(
    validateActionEnvelope({ type: "open_image_lightbox", payload: { src: "javascript:alert(1)" } }).code,
    "ACTION_UNSAFE_URL"
  );
  assert.equal(
    validateActionEnvelope({
      type: "open_image_lightbox",
      payload: { src: "https://cdn.example.com/ok.jpg", images: [{ src: "file:///etc/passwd" }] },
    }).code,
    "ACTION_UNSAFE_URL"
  );

  // P1-7: VirtualNodeStore duplicate ID overwrite & cyclic MoveNode never leak or overflow stack
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "col"],
      [1, 2, "col"],
      [2, 3, "Old child"],
      [4, 3, 2, 0],
      [4, 2, 1, 0],
      [4, 1, 0, 0],
    ],
    1
  );
  // Attempt self-parent & ancestor cycle (move parent 1 under its own descendant 2)
  store.apply(
    [
      [4, 1, 1, 0],
      [4, 1, 2, 0],
    ],
    2
  );
  assert.equal(store.exportMarkdown(), "Old child");
  assert.deepEqual(store.rootIds, [1]);

  // Duplicate element ID 2 must destroy old subtree (including orphan text node 3)
  store.apply(
    [
      [1, 2, "text"],
      [2, 4, "Fresh text"],
      [4, 4, 2, 0],
      [4, 2, 1, 0],
    ],
    3
  );
  assert.equal(store.getNode(3), undefined);
  assert.equal(store.exportMarkdown(), "Fresh text");
});

test("MessageBreak partitions top-level segments, ignores empty groups, keeps Divider visual, and resolves aliases", () => {
  assert.equal(PRIMITIVE_BY_TAG.get("message-break")?.tier, "core");
  assert.equal(PRIMITIVE_BY_TAG.get("message-break")?.category, "layout");

  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "card"],
      [5, 1, "variant", "clear"],
      [1, 2, "message-break"],
      [1, 3, "markdown"],
      [5, 3, "children", "推荐以下两家酒店。"],
      [1, 4, "message-break"],
      [1, 5, "message-break"],
      [1, 6, "text"],
      [2, 7, "   "],
      [4, 7, 6, 0],
      [1, 8, "card"],
      [1, 9, "divider"],
      [1, 10, "card"],
      [1, 11, "message-break"],
      [1, 12, "markdown"],
      [5, 12, "children", "我更推荐第一家。"],
      [1, 13, "message-break"],
      [4, 2, 1, 0],
      [4, 3, 1, 1],
      [4, 4, 1, 2],
      [4, 5, 1, 3],
      [4, 8, 1, 4],
      [4, 9, 1, 5],
      [4, 10, 1, 6],
      [4, 11, 1, 7],
      [4, 12, 1, 8],
      [4, 13, 1, 9],
      [4, 1, 0, 0],
    ],
    1
  );

  const segments = store.getMessageSegments();
  assert.equal(segments.length, 3);
  assert.deepEqual(segments[0], { index: 0, nodeIds: [3] });
  assert.deepEqual(segments[1], { index: 1, nodeIds: [8, 9, 10] });
  assert.deepEqual(segments[2], { index: 2, nodeIds: [12] });
  // Empty-only store yields zero segments
  const emptyBreakStore = new VirtualNodeStore();
  emptyBreakStore.apply([[1, 1, "message-break"], [4, 1, 0, 0]], 1);
  assert.deepEqual(emptyBreakStore.getMessageSegments(), []);
  emptyBreakStore.apply([
    [1,2,"col"], [4,2,0,1], [1,3,"text"], [4,3,2,0], [2,4,"   "], [4,4,3,0],
    [1,5,"spacer"], [4,5,2,1], [1,6,"message-break"], [4,6,0,2],
  ],2);
  assert.deepEqual(emptyBreakStore.getMessageSegments(), []);
  emptyBreakStore.apply([[6,4,"Ready"]],3);
  assert.deepEqual(emptyBreakStore.getMessageSegments(), [{index:0,nodeIds:[2]}]);

  // ComponentResultEnvelope resolved carries flat UI state only (rejects legacy meta) & definitions
  const withResolved = parseUIProgramPayload({
    version: 1,
    programId: "resolved-payload",
    generation: 1,
    code: '__iui.render(() => __iui.jsx("text", null, "ok"));',
    definitions: { SampleCard: 'return () => __iui.jsx("card", null);' },
    componentResults: {
      hotels: { status: "resolved", state: { count: 1, secretUrl: "https://book.example/1" } },
    },
    fallbackMarkdown: "ok",
  });
  const hotelsEnv = withResolved.componentResults?.hotels;
  assert.equal(hotelsEnv?.status, "resolved");
  if (hotelsEnv?.status === "resolved") assert.equal(hotelsEnv.state.secretUrl, "https://book.example/1");
  assert.ok(withResolved.definitions?.SampleCard?.includes("__iui.jsx"));
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "bad-envelope-meta",
      generation: 1,
      code: '__iui.render(() => __iui.jsx("text", null, "ok"));',
      componentResults: { hotels: { status: "resolved", state: {}, meta: { extra: 1 } } },
      fallbackMarkdown: "ok",
    })
  );

  // Named PatchOpCode constants, patchOp builders, and strongly-typed StandardAction parsing
  assert.deepEqual(patchOp.createElement(1, "card"), [PatchOpCode.CreateElement, 1, "card"]);
  assert.deepEqual(patchOp.setProp(1, "variant", "default"), [PatchOpCode.SetProp, 1, "variant", "default"]);
  const parsedOpen = parseStandardAction({ type: "open_url", payload: { url: "https://example.com" } });
  assert.deepEqual(parsedOpen, { type: "open_url", url: "https://example.com" });
  const parsedLightbox = parseStandardAction({
    type: "open_image_lightbox",
    payload: { src: "https://cdn.example.com/a.jpg", alt: "Hero" },
  });
  assert.deepEqual(parsedLightbox, { type: "open_image_lightbox", src: "https://cdn.example.com/a.jpg", alt: "Hero" });
  const parsedCustom = parseStandardAction({ type: "host.pin_item", payload: { id: "h1" } });
  assert.deepEqual(parsedCustom, { type: "custom", actionType: "host.pin_item", payload: { id: "h1" } });
});

test("Protocol edge hardening: SetProp forbidden keys, Markdown export formatting/escaping, raw_jsx_leak on Markdown children, and strict envelope keys", () => {
  // 1. VirtualNodeStore.apply ignores forbidden prototype-polluting prop keys
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "card"],
      [5, 1, "__proto__", { polluted: true }],
      [5, 1, "constructor", "bad"],
      [5, 1, "variant", "default"],
      [4, 1, 0, 0],
    ],
    1
  );
  const card = store.getNode(1);
  assert.ok(card && card.kind === "element");
  assert.equal(Object.prototype.hasOwnProperty.call(card.props, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(card.props, "constructor"), false);
  assert.equal(card.props.variant, "default");

  // 2. exportMarkdown composes strong/italic/lineThrough, falls back on empty Button label, escapes GFM table pipes/newlines, and extracts Svg text
  const mdStore = new VirtualNodeStore();
  mdStore.apply(
    [
      [1, 1, "col"],
      [1, 2, "text"],
      [2, 3, "Was "],
      [1, 4, "text"],
      [5, 4, "lineThrough", true],
      [2, 5, "$100"],
      [2, 6, " now "],
      [1, 7, "text"],
      [5, 7, "strong", true],
      [5, 7, "italic", true],
      [2, 8, "$80"],
      [1, 9, "button"],
      [5, 9, "label", ""],
      [2, 10, "Book Now"],
      [1, 11, "table"],
      [5, 11, "columns", [{ key: "k", label: "A|B" }]],
      [5, 11, "rows", [{ k: "x|y\nz" }]],
      [1, 12, "svg"],
      [1, 13, "text"],
      [2, 14, "Diagram Label"],
      [4, 5, 4, 0],
      [4, 8, 7, 0],
      [4, 3, 2, 0],
      [4, 4, 2, 1],
      [4, 6, 2, 2],
      [4, 7, 2, 3],
      [4, 10, 9, 0],
      [4, 14, 13, 0],
      [4, 13, 12, 0],
      [4, 2, 1, 0],
      [4, 9, 1, 1],
      [4, 11, 1, 2],
      [4, 12, 1, 3],
      [4, 1, 0, 0],
    ],
    1
  );
  const md = mdStore.exportMarkdown();
  assert.ok(md.includes("Was ~~$100~~ now ***$80***"), `Got:\n${md}`);
  assert.ok(md.includes("Book Now"));
  assert.ok(md.includes("| A\\|B |"));
  assert.ok(md.includes("| x\\|y z |"));
  assert.ok(md.includes("Diagram Label"));

  // 3. detectRenderAnomalies checks raw_jsx_leak on <Markdown children="..." /> prop
  const leakStore = new VirtualNodeStore();
  leakStore.apply(
    [
      [1, 1, "markdown"],
      [5, 1, "children", "Look at <Card>raw tag</Card>"],
      [4, 1, 0, 0],
    ],
    1
  );
  const leakAnomalies = detectRenderAnomalies(leakStore);
  assert.equal(leakAnomalies.some((a) => a.pattern === "raw_jsx_leak" && a.prop === "children"), true);

  // 4. parseUIProgramPayload rejects extra keys on pending/failed envelopes and forbidden definition keys
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "bad-pending",
      generation: 1,
      code: '__iui.render(() => __iui.jsx("text", null, "ok"));',
      componentResults: { x: { status: "pending", extra: 1 } },
      fallbackMarkdown: "ok",
    })
  );
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "bad-def-proto",
      generation: 1,
      code: '__iui.render(() => __iui.jsx("text", null, "ok"));',
      definitions: JSON.parse('{"__proto__":"return () => null;"}'),
      fallbackMarkdown: "ok",
    })
  );
});

test("mergeUIProgramPayload merges definitions/componentResults monotonically, guards generation order, and filters prototype keys", () => {
  const p2: UIProgramPayload = {
    version: 1,
    programId: "prog-1",
    generation: 2,
    code: "gen2",
    definitions: { A: "defA" },
    componentResults: {
      r1: { status: "resolved", state: { v: 1 } },
      r2: { status: "pending" },
    },
    requiredPrimitives: ["map"],
    fallbackMarkdown: "fb2",
  };

  // Null prior or switched programId returns incoming verbatim
  assert.equal(mergeUIProgramPayload(null, p2), p2);
  assert.equal(mergeUIProgramPayload(undefined, p2), p2);
  const switched: UIProgramPayload = { version: 1, programId: "prog-2", generation: 1, code: "other", fallbackMarkdown: "other" };
  assert.equal(mergeUIProgramPayload(p2, switched), switched);

  // Stale generation returns prior untouched
  const stale: UIProgramPayload = { version: 1, programId: "prog-1", generation: 1, code: "stale", fallbackMarkdown: "stale" };
  assert.equal(mergeUIProgramPayload(p2, stale), p2);

  // Same programId >= generation merges definitions safely and never downgrades resolved -> pending
  const incoming: UIProgramPayload = {
    version: 1,
    programId: "prog-1",
    generation: 3,
    code: "gen3",
    definitions: JSON.parse('{"B":"defB","__proto__":"bad","constructor":"bad"}'),
    componentResults: JSON.parse('{"r1":{"status":"pending"},"r2":{"status":"resolved","state":{"v":2}},"prototype":{"status":"pending"}}'),
    fallbackMarkdown: "",
  };
  const merged = mergeUIProgramPayload(p2, incoming);
  assert.equal(merged.generation, 3);
  assert.equal(merged.code, "gen3");
  assert.deepEqual(merged.definitions, { A: "defA", B: "defB" });
  assert.equal(Object.prototype.hasOwnProperty.call(merged.definitions, "__proto__"), false);
  assert.equal(Object.prototype.hasOwnProperty.call(merged.definitions, "constructor"), false);
  assert.deepEqual(merged.componentResults, {
    r1: { status: "resolved", state: { v: 1 } },
    r2: { status: "resolved", state: { v: 2 } },
  });
  assert.deepEqual(merged.requiredPrimitives, ["map"]);
  assert.equal(merged.fallbackMarkdown, "fb2");
});
