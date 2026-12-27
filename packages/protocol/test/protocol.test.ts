import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  CORE_PRIMITIVE_TAGS,
  EXTENDED_PRIMITIVE_TAGS,
  hasLoneSurrogate,
  isGestureRequiredAction,
  parseUIProgramPayload,
  PRIMITIVES,
  validateActionEnvelope,
  validateStateSnapshot,
  VirtualNodeStore,
  type ActionEnvelope,
} from "@intelligent-ui/protocol";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(__dirname, "../../..");

test("35 primitives match spec/schema/primitives.schema.json 1:1", () => {
  const spec = JSON.parse(readFileSync(resolve(REPO_ROOT, "spec/schema/primitives.schema.json"), "utf8"));
  assert.equal(CORE_PRIMITIVE_TAGS.length, 30);
  assert.equal(EXTENDED_PRIMITIVE_TAGS.length, 5);
  assert.equal(PRIMITIVES.length, 35);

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
  assert.equal(validateStateSnapshot({ "mdx-signals": { budget: 800, ok: true } }).ok, true);

  // > 8192 bytes
  assert.equal(
    validateStateSnapshot({ "mdx-signals": { big: "a".repeat(9000) } }).code,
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
    validateStateSnapshot({ "mdx-signals": { bad: "hi\uD800" } }).code,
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
  const b: { type: string; fallbackAction?: ActionEnvelope } = { type: "copy_text", fallbackAction: a };
  a.fallbackAction = b;

  assert.equal(validateActionEnvelope(a).code, "ACTION_CYCLE");
  assert.equal(isGestureRequiredAction("open_url"), true);
  assert.equal(isGestureRequiredAction("copy_text"), false);
});

test("parseUIProgramPayload accepts valid static payload and rejects malformed ones", () => {
  const parsed = parseUIProgramPayload({
    version: 1,
    programId: "p1",
    generation: 1,
    body: { mode: "static", ops: [[1, 1, "card"], [4, 1, 0, 0]] },
    fallbackMarkdown: "fallback",
  });
  assert.equal(parsed.body.mode, "static");

  assert.throws(() => parseUIProgramPayload({ version: 2 }));
  assert.throws(() =>
    parseUIProgramPayload({
      version: 1,
      programId: "p1",
      generation: -1,
      body: { mode: "static", ops: [] },
      fallbackMarkdown: "",
    })
  );
});
