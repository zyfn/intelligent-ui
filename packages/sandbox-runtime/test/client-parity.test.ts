import assert from "node:assert/strict";
import test from "node:test";
import { validateStateSnapshot, VirtualNodeStore, isCallbackHandle } from "@intelligent-ui/protocol";
import { createSandboxHost, validateAndCloneState } from "@intelligent-ui/sandbox-runtime";

test("G1: 55-intrinsic whitelist Proxy blocks host globals, read-only writes, and syntax breakout while allowing pure ES intrinsics", () => {
  const host = createSandboxHost();

  // Blocked host/web/node globals fail with SANDBOX_SECURITY_VIOLATION even inside __iui.safe
  for (const dangerous of [
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "navigator",
    "location",
    "localStorage",
    "indexedDB",
    "document",
    "window",
    "self",
    "globalThis",
    "process",
    "Function",
    "eval",
    "setTimeout",
  ]) {
    const res = host.mount(
      `g1-block-${dangerous}`,
      `__iui.render(() => __iui.safe(() => __iui.jsx("text", null, String(${dangerous})), null));`
    );
    assert.equal(res.error?.code, "SANDBOX_SECURITY_VIOLATION", `Expected ${dangerous} to be blocked`);
  }

  // Undeclared write hits read-only Proxy set trap
  const writeRes = host.mount(
    "g1-readonly",
    `__iui.render(() => { leakedGlobal = 123; return __iui.jsx("text", null, "bad"); });`
  );
  assert.equal(writeRes.error?.code, "SANDBOX_SECURITY_VIOLATION");

  // Raw syntax breakout attempt trying to close `with (__scope)` is rejected before wrapping
  const breakoutRes = host.mount(
    "g1-breakout",
    `}).call(undefined); } globalThis.__pwn = 1; { (function () { __iui.render(() => null);`
  );
  assert.ok(breakoutRes.error, "Expected syntax breakout to fail");

  // Pure ES intrinsics + streaming partial variable inside __iui.safe work cleanly
  const okRes = host.mount(
    "g1-ok",
    `__iui.render(() => {
      const n = Math.round(Number.parseFloat("41.6"));
      const m = new Map([["a", n]]);
      const partial = __iui.safe(() => notYetStreamedVar, "fallback");
      return __iui.jsx("text", null, m.get("a") + ":" + partial);
    });`
  );
  assert.equal(okRes.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(okRes.ops, 0);
  assert.equal(store.exportMarkdown(), "42:fallback");
});

test("G2: one-shot user interaction capability allows at most 1 privileged action per click and blocks fallback privilege escalation", () => {
  const host = createSandboxHost();

  // Single click emitting two `share` actions fails on the second call and rolls back cleanly
  const doubleMount = host.mount(
    "g2-double",
    `__iui.render(() => {
      const send = __iui.useAction();
      return __iui.jsx("button", {
        label: "Double",
        onClick: () => {
          send({ type: "share", payload: { text: "first" } });
          send({ type: "share", payload: { text: "second" } });
        }
      });
    });`
  );
  assert.equal(doubleMount.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(doubleMount.ops, 0);
  const btn = store.findElementsByType("button")[0]!;
  assert.ok(isCallbackHandle(btn.props.onClick));
  const clickRes = host.dispatchCallback("g2-double", btn.props.onClick.$cb, [], true);
  assert.equal(clickRes.error?.code, "ACTION_GESTURE_REQUIRED");
  assert.equal(clickRes.emittedActions, undefined);

  // Non-privileged action (`copy`) falling back to privileged (`share`) is blocked with ACTION_PRIVILEGE_ESCALATION
  const escMount = host.mount(
    "g2-escalate",
    `__iui.render(() => {
      const send = __iui.useAction();
      return __iui.jsx("button", {
        label: "Escalate",
        onClick: () => {
          send({
            type: "copy",
            payload: { text: "hi" },
            fallbackAction: { type: "share", payload: { text: "escalated" } }
          });
        }
      });
    });`
  );
  assert.equal(escMount.error, undefined);
  const escStore = new VirtualNodeStore();
  escStore.apply(escMount.ops, 0);
  const escBtn = escStore.findElementsByType("button")[0]!;
  assert.ok(isCallbackHandle(escBtn.props.onClick));
  const escRes = host.dispatchCallback("g2-escalate", escBtn.props.onClick.$cb, [], true);
  assert.equal(escRes.error?.code, "ACTION_PRIVILEGE_ESCALATION");
});

test("G3: runtime strictly allowlists props per primitive and SVG child, stripping unknown and internal props", () => {
  const host = createSandboxHost();

  const res = host.mount(
    "g3-allowlist",
    `__iui.render(() => __iui.jsx("col", {
      gap: "lg",
      unknownFoo: "strip-me",
      dangerouslySetInnerHTML: { __html: "<img onerror=alert(1)>" }
    },
      __iui.jsx("text", { variant: "body", evilProp: 42 }, "Safe"),
      __iui.jsx("svg", { viewBox: "0 0 10 10", evilSvgProp: "no" },
        __iui.jsx("path", { d: "M0 0 L10 10", onload: "alert(1)", stroke: "currentColor" })
      )
    ));`
  );
  assert.equal(res.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(res.ops, 0);

  const col = store.findElementsByType("col")[0]!;
  assert.equal(col.props.gap, undefined, "LLM must not receive internal Row/Col gap prop");
  assert.equal(col.props.unknownFoo, undefined);
  assert.equal(col.props.dangerouslySetInnerHTML, undefined);

  const text = store.findElementsByType("text")[0]!;
  assert.equal(text.props.variant, "body");
  assert.equal(text.props.evilProp, undefined);

  const path = store.findElementsByType("path")[0]!;
  assert.equal(path.props.d, "M0 0 L10 10");
  assert.equal(path.props.stroke, "currentColor");
  assert.equal(path.props.onload, undefined);
});

test("G5: duplicate useState({ key }) auto-disambiguates sibling instances and oD6d validation enforces entry counts & Reflect.ownKeys", () => {
  const host = createSandboxHost();
  const mountRes = host.mount(
    "g5-disambiguate",
    `const Counter = (props) => {
      const [n, setN] = __iui.useState(props.init, { key: "count" });
      return __iui.jsx("button", { label: props.tag + ":" + n, onClick: () => setN(n + 1) });
    };
    __iui.render(() => __iui.jsx("col", null,
      __iui.jsx(Counter, { key: "a", tag: "A", init: 1 }),
      __iui.jsx(Counter, { key: "b", tag: "B", init: 10 })
    ));`
  );
  assert.equal(mountRes.error, undefined);
  assert.deepEqual(mountRes.programState, { count: 1, "count:2": 10 });

  const store = new VirtualNodeStore();
  store.apply(mountRes.ops, 0);
  const buttons = store.findElementsByType("button");
  assert.equal(buttons.length, 2);
  const secondCb = buttons[1]!.props.onClick;
  assert.ok(isCallbackHandle(secondCb));

  const step = host.dispatchCallback("g5-disambiguate", secondCb.$cb, [], true);
  assert.equal(step.error, undefined);
  assert.deepEqual(step.programState, { count: 1, "count:2": 11 });

  // oD6d validation parity: null-prototype allowed; sparse/expando arrays, Symbol keys, and >128 array elements rejected
  const nullProto = Object.assign(Object.create(null), { ok: 1 });
  assert.equal(validateAndCloneState(nullProto).ok, true);
  assert.equal(validateStateSnapshot(nullProto).ok, true);

  // eslint-disable-next-line no-sparse-arrays
  const sparse = { list: [1, , 3] };
  assert.equal(validateAndCloneState(sparse).code, "STATE_NON_PLAIN_ARRAY");
  assert.equal(validateStateSnapshot(sparse).code, "STATE_NON_PLAIN_ARRAY");

  const expandoArr: unknown[] & { extra?: number } = [1, 2];
  expandoArr.extra = 99;
  assert.equal(validateAndCloneState({ list: expandoArr }).code, "STATE_NON_PLAIN_ARRAY");
  assert.equal(validateStateSnapshot({ list: expandoArr }).code, "STATE_NON_PLAIN_ARRAY");

  const withSym: Record<PropertyKey, unknown> = { a: 1, [Symbol("secret")]: 2 };
  assert.equal(validateAndCloneState(withSym).code, "STATE_FORBIDDEN_KEY");
  assert.equal(validateStateSnapshot(withSym).code, "STATE_FORBIDDEN_KEY");

  const tooManyEntries = { items: Array.from({ length: 128 }, (_, i) => i) }; // 1 key + 128 elements = 129 > 128
  assert.equal(validateAndCloneState(tooManyEntries).code, "STATE_MAX_KEYS");
  assert.equal(validateStateSnapshot(tooManyEntries).code, "STATE_MAX_KEYS");
});

test("G9: updateHostContext and updateComponentResults skip redundant React renders when values are unchanged", () => {
  const host = createSandboxHost();
  const res = host.mount(
    "g9-skip",
    `let renders = 0;
    __iui.render(() => {
      renders += 1;
      const ctx = __iui.useHostContext();
      return __iui.jsx("text", null, ctx.theme + ":" + renders);
    });`,
    undefined,
    { r1: { status: "resolved", state: { v: 1 } } },
    undefined,
    { theme: "light", breakpoint: "compact", locale: "en-US" }
  );
  assert.equal(res.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(res.ops, 0);
  assert.equal(store.exportMarkdown(), "light:1");

  // Identical host context skips render completely
  const noopCtx = host.updateHostContext("g9-skip", { theme: "light", breakpoint: "compact", locale: "en-US" });
  assert.equal(noopCtx.error, undefined);
  assert.deepEqual(noopCtx.ops, []);

  // Identical component results skip render completely
  const noopRes = host.updateComponentResults("g9-skip", { r1: { status: "resolved", state: { v: 1 } } });
  assert.equal(noopRes.error, undefined);
  assert.deepEqual(noopRes.ops, []);

  // Actual change triggers render #2 (proving the previous two were skipped!)
  const realChange = host.updateHostContext("g9-skip", { theme: "dark" });
  assert.equal(realChange.error, undefined);
  store.apply(realChange.ops, 0);
  assert.equal(store.exportMarkdown(), "dark:2");
});

test("G10: updateProgramState syncs & resets live mounted state without remounting and useId exposes deterministic React 19 IDs", () => {
  const host = createSandboxHost();
  const mountRes = host.mount(
    "g10-live-state",
    `let renders = 0;
    __iui.render(() => {
      renders += 1;
      const idA = __iui.useId();
      const idB = __iui.useId();
      const [amount] = __iui.useState(100, { key: "amount" });
      const [years] = __iui.useState(30, { key: "years" });
      return __iui.jsx("text", null, [amount, years, renders, typeof idA === "string" && idA.length > 0 && idA !== idB].join("|"));
    });`
  );
  assert.equal(mountRes.error, undefined);
  const store = new VirtualNodeStore();
  store.apply(mountRes.ops, 0);
  assert.equal(store.exportMarkdown(), "100|30|1|true");

  // 1. Live external state push updates mounted tree in-place without remounting
  const synced = host.updateProgramState("g10-live-state", { amount: 250, years: 20 });
  assert.equal(synced.error, undefined);
  assert.deepEqual(synced.programState, { amount: 250, years: 20 });
  store.apply(synced.ops, 0);
  assert.equal(store.exportMarkdown(), "250|20|2|true");

  // 2. Identical external snapshot skips redundant re-render
  const noop = host.updateProgramState("g10-live-state", { amount: 250, years: 20 });
  assert.equal(noop.error, undefined);
  assert.deepEqual(noop.ops, []);

  // 3. Invalid external state is rejected cleanly without mutating live state
  const bad = host.updateProgramState("g10-live-state", { amount: Number.NaN });
  assert.equal(bad.error?.code, "STATE_NON_FINITE");
  assert.deepEqual(host.exportProgramState("g10-live-state"), { amount: 250, years: 20 });

  // 4. Empty external snapshot resets active keyed states back to their recorded initial defaults
  const reset = host.updateProgramState("g10-live-state", {});
  assert.equal(reset.error, undefined);
  assert.deepEqual(reset.programState, { amount: 100, years: 30 });
  store.apply(reset.ops, 0);
  assert.equal(store.exportMarkdown(), "100|30|3|true");
});
