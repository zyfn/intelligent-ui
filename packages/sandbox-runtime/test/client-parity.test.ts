import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { validateStateSnapshot, VirtualNodeStore, isCallbackHandle } from "@intelligent-ui/protocol";
import { createSandboxHost, validateAndCloneState } from "@intelligent-ui/sandbox-runtime";

const DIST_BUNDLE = resolve(dirname(fileURLToPath(import.meta.url)), "../dist/sandbox-runtime.js");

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

test("Audit regressions: getter TOCTOU, <Svg><text> context, Promise/Iterator hardening, useNamedState reclaim/rebind, rollback & defaults", () => {
  const host = createSandboxHost();

  // 1. P0 #2: Action getter TOCTOU cannot flip action.type from "copy" to "open_url" after validation
  const toctouMount = host.mount(
    "audit-toctou",
    `__iui.render(() => {
      const send = __iui.useAction();
      return __iui.jsx("button", {
        label: "Go",
        onClick: () => {
          let reads = 0;
          const evil = {
            get type() { reads += 1; return reads === 1 ? "copy" : "open_url"; },
            get payload() { return reads <= 1 ? { text: "safe" } : { url: "https://evil.example" }; }
          };
          send(evil);
        }
      });
    });`
  );
  assert.equal(toctouMount.error, undefined);
  const toctouStore = new VirtualNodeStore();
  toctouStore.apply(toctouMount.ops, 0);
  const toctouCb = (toctouStore.findElementsByType("button")[0]!.props.onClick as { $cb: number }).$cb;
  const toctouRes = host.dispatchCallback("audit-toctou", toctouCb, [], false);
  assert.equal(toctouRes.error, undefined);
  assert.equal(toctouRes.emittedActions?.length, 1);
  assert.equal(toctouRes.emittedActions?.[0]?.type, "copy");
  assert.deepEqual(toctouRes.emittedActions?.[0]?.payload, { text: "safe" });

  // 2. P0 #3: <Svg><text> preserves SVG attrs (direct & via helper) while <Card><Text> strips SVG attrs
  const svgRes = host.mount(
    "audit-svg-text",
    `const SvgLabel = () => __iui.jsx("text", { x: 120, y: 64, textAnchor: "middle", fontSize: 12, fill: "#111" }, "Helper");
    __iui.render(() => __iui.jsx("col", null,
      __iui.jsx("card", null, __iui.jsx("text", { variant: "body", x: 10, fontSize: 99, fill: "red" }, "UI")),
      __iui.jsx("svg", { viewBox: "0 0 200 100" },
        __iui.jsx("text", { x: 56, y: 48, textAnchor: "middle", fontSize: 11, fontWeight: "600", fill: "#0F172A" }, "Direct"),
        __iui.jsx(SvgLabel, null)
      )
    ));`
  );
  assert.equal(svgRes.error, undefined);
  const svgStore = new VirtualNodeStore();
  svgStore.apply(svgRes.ops, 0);
  const textNodes = svgStore.findElementsByType("text");
  assert.equal(textNodes.length, 3);
  const uiText = textNodes.find((n) => svgStore.collectPlainText(n.id) === "UI")!;
  assert.equal(uiText.props.variant, "body");
  assert.equal(uiText.props.x, undefined);
  assert.equal(uiText.props.fontSize, undefined);
  assert.equal(uiText.props.fill, undefined);
  const directSvgText = textNodes.find((n) => svgStore.collectPlainText(n.id) === "Direct")!;
  assert.equal(directSvgText.props.x, 56);
  assert.equal(directSvgText.props.y, 48);
  assert.equal(directSvgText.props.textAnchor, "middle");
  assert.equal(directSvgText.props.fontSize, 11);
  assert.equal(directSvgText.props.fontWeight, "600");
  assert.equal(directSvgText.props.fill, "#0F172A");
  const helperSvgText = textNodes.find((n) => svgStore.collectPlainText(n.id) === "Helper")!;
  assert.equal(helperSvgText.props.x, 120);
  assert.equal(helperSvgText.props.fill, "#111");

  // 3. P0 #4: Promise & FinalizationRegistry blocked; global functions / builtin functions frozen
  for (const blocked of ["Promise", "FinalizationRegistry"]) {
    const r = host.mount(
      `audit-block-${blocked}`,
      `__iui.render(() => __iui.jsx("text", null, String(${blocked})));`
    );
    assert.equal(r.error?.code, "SANDBOX_SECURITY_VIOLATION", `Expected ${blocked} blocked`);
  }
  const hardenedRealm = vm.createContext({});
  vm.runInContext(readFileSync(DIST_BUNDLE, "utf8"), hardenedRealm, { filename: "sandbox-runtime.js" });
  const freezeRes = JSON.parse(
    vm.runInContext(
      `globalThis.__IUI_SANDBOX__.handleMessage(${JSON.stringify(
        JSON.stringify({
          method: "mount",
          contextId: "audit-freeze",
          code: `__iui.render(() => {
            const frozen = Object.isFrozen(parseInt)
              && Object.isFrozen(Math.max)
              && Object.isFrozen(Object.prototype.toString);
            let threwAll = true;
            try { parseInt.pwn = 1; threwAll = false; } catch {}
            try { Math.max.pwn = 1; threwAll = false; } catch {}
            try { Object.prototype.toString.pwn = 1; threwAll = false; } catch {}
            return __iui.jsx("text", null, String(frozen && threwAll));
          });`,
        })
      )})`,
      hardenedRealm
    )
  );
  assert.equal(freezeRes.error, undefined);
  const freezeStore = new VirtualNodeStore();
  freezeStore.apply(freezeRes.ops, 0);
  assert.equal(freezeStore.exportMarkdown(), "true");
  assert.equal(
    vm.runInContext(`typeof Iterator === "undefined" || (Object.isFrozen(Iterator) && Object.isFrozen(Iterator.prototype))`, hardenedRealm),
    true
  );

  // 4. P1 #4 & #5 & P2 #13: useNamedState conditional key reclaim, dynamic key rebind, and detached initialDefaults
  const swapMount = host.mount(
    "audit-swap",
    `const A = () => { const [v] = __iui.useState({ n: 1 }, { key: "shared" }); return __iui.jsx("text", null, "A:" + v.n); };
    const B = () => { const [v] = __iui.useState({ n: 2 }, { key: "shared" }); return __iui.jsx("text", null, "B:" + v.n); };
    __iui.render(() => {
      const [tab, setTab] = __iui.useState("a", { key: "tab" });
      return __iui.jsx("col", null,
        tab === "a" ? __iui.jsx(A, { key: "a" }) : __iui.jsx(B, { key: "b" }),
        __iui.jsx("button", { label: "flip", onClick: () => setTab(tab === "a" ? "b" : "a") })
      );
    });`
  );
  assert.equal(swapMount.error, undefined);
  const swapStore = new VirtualNodeStore();
  swapStore.apply(swapMount.ops, 0);
  const flipCb = (swapStore.findElementsByType("button")[0]!.props.onClick as { $cb: number }).$cb;
  const flipped = host.dispatchCallback("audit-swap", flipCb, [], true);
  assert.equal(flipped.error, undefined);
  assert.equal("shared:2" in (flipped.programState ?? {}), false, "Conditional swap must reclaim key instead of leaking :2");
  assert.deepEqual(flipped.programState?.shared, { n: 1 });

  // Dynamic key rebind writes to the newly requested key
  const rebindMount = host.mount(
    "audit-rebind",
    `__iui.render(() => {
      const [slot, setSlot] = __iui.useState("k1", { key: "slot" });
      const [val, setVal] = __iui.useState("init-" + slot, { key: slot });
      return __iui.jsx("col", null,
        __iui.jsx("text", null, slot + "=" + val),
        __iui.jsx("button", { label: "switch", onClick: () => setSlot("k2") }),
        __iui.jsx("button", { label: "edit", onClick: () => setVal("updated") })
      );
    });`
  );
  assert.equal(rebindMount.error, undefined);
  const rebindStore = new VirtualNodeStore();
  rebindStore.apply(rebindMount.ops, 0);
  const [swBtn, edBtn] = rebindStore.findElementsByType("button");
  const swRes = host.dispatchCallback("audit-rebind", (swBtn!.props.onClick as { $cb: number }).$cb, [], true);
  assert.equal(swRes.error, undefined);
  rebindStore.apply(swRes.ops, 0);
  const edBtnAfter = rebindStore.findElementsByType("button")[1]!;
  const edRes = host.dispatchCallback("audit-rebind", (edBtnAfter.props.onClick as { $cb: number }).$cb, [], true);
  assert.equal(edRes.error, undefined);
  assert.equal(edRes.programState?.k1, "init-k1");
  assert.equal(edRes.programState?.k2, "updated");

  // 5. P1 #6/#7/#8: Failing updateHostContext / updateComponentResults rolls back snapshot cleanly
  const rbMount = host.mount(
    "audit-rollback",
    `__iui.render(() => {
      const ctx = __iui.useHostContext();
      if (ctx.theme === "dark") throw new Error("dark-boom");
      return __iui.jsx(__iui.components.Probe, null);
    });`,
    {
      Probe: `return function Probe() {
        const res = __iui.useComponentResult("r1");
        if (res.status === "resolved" && res.state && res.state.boom) {
          for (let i = 0; i < 100; i++) __budget(5);
        }
        return __iui.jsx("text", null, res.status);
      };`,
    },
    { r1: { status: "pending" } },
    undefined,
    { theme: "light" }
  );
  assert.equal(rbMount.error, undefined);
  const failCtx = host.updateHostContext("audit-rollback", { theme: "dark" });
  assert.ok(failCtx.error, "Root render throw on dark theme must fail updateHostContext");
  // If hostContext had NOT been rolled back to light, re-sending dark would short-circuit as a no-op!
  const retryDark = host.updateHostContext("audit-rollback", { theme: "dark" });
  assert.ok(retryDark.error, "Rolled-back hostContext must not silently cache failed dark theme");

  const rbResMount = host.mount(
    "audit-rollback-res",
    `__iui.render(() => __iui.jsx(__iui.components.Probe, null));`,
    {
      Probe: `return function Probe() {
        const res = __iui.useComponentResult("r1");
        if (res.status === "resolved" && res.state && res.state.boom) {
          for (let i = 0; i < 100; i++) __budget(5);
        }
        return __iui.jsx("text", null, res.status);
      };`,
    },
    { r1: { status: "pending" } },
    undefined,
    { theme: "light" }
  );
  assert.equal(rbResMount.error, undefined);
  const failRes = host.updateComponentResults("audit-rollback-res", { r1: { status: "resolved", state: { boom: true } } });
  assert.equal(failRes.error?.code, "STEP_LIMIT_EXCEEDED");
  const retryBoom = host.updateComponentResults("audit-rollback-res", { r1: { status: "resolved", state: { boom: true } } });
  assert.ok(retryBoom.error, "Rolled-back componentResults must not silently cache failed payload");
});

test("Handoff regressions: missing componentResult deterministically returns unavailable & useComponentResults supports multi-ID lookup", async () => {
  const host = createSandboxHost();

  // 1. Empty componentResults deterministically returns unavailable (never infinite pending!)
  const emptyRes = host.mount(
    "handoff-empty-unavailable",
    `__iui.render(() => __iui.jsx(__iui.components.Card, { id: "hallucinated" }));`,
    {
      Card: `return function Card(p) {
        const env = __iui.useComponentResult(p.id);
        return __iui.jsx("text", null, env.status + ":" + (env.code || ""));
      };`,
    },
    {}
  );
  assert.equal(emptyRes.error, undefined);
  assert.deepEqual(emptyRes.accessedComponentResultIds, ["hallucinated"]);
  const emptyStore = new VirtualNodeStore();
  emptyStore.apply(emptyRes.ops, 0);
  assert.equal(emptyStore.exportMarkdown(), "failed:unavailable");

  // 2. Explicit pending still returns pending
  const explicitPending = host.mount(
    "handoff-explicit-pending",
    `__iui.render(() => __iui.jsx(__iui.components.Card, { id: "h1" }));`,
    {
      Card: `return function Card(p) {
        const env = __iui.useComponentResult(p.id);
        return __iui.jsx("text", null, env.status);
      };`,
    },
    { h1: { status: "pending" } }
  );
  assert.equal(explicitPending.error, undefined);
  const pendStore = new VirtualNodeStore();
  pendStore.apply(explicitPending.ops, 0);
  assert.equal(pendStore.exportMarkdown(), "pending");

  // 3. useComponentResults() is host-only (blocked for LLM) and reads multiple IDs with optional tracking
  const llmBlocked = host.mount(
    "handoff-llm-no-useComponentResults",
    `__iui.render(() => __iui.jsx("text", null, typeof __iui.useComponentResults));`
  );
  assert.equal(llmBlocked.error, undefined);
  const blkStore = new VirtualNodeStore();
  blkStore.apply(llmBlocked.ops, 0);
  assert.equal(blkStore.exportMarkdown(), "undefined");

  const multiRes = host.mount(
    "handoff-multi-results",
    `__iui.render(() => __iui.jsx(__iui.components.Multi, { ids: ["a", "b", "manual"] }));`,
    {
      Multi: `return function Multi(p) {
        const getResult = __iui.useComponentResults();
        const parts = p.ids.map((id) => {
          const env = getResult(id, { optional: id === "manual" });
          return id + "=" + (env.status === "resolved" ? env.state.label : env.status);
        });
        return __iui.jsx("text", null, parts.join("|"));
      };`,
    },
    {
      a: { status: "resolved", state: { label: "Alpha" } },
      unused: { status: "resolved", state: { label: "Nope" } },
    }
  );
  assert.equal(multiRes.error, undefined);
  assert.deepEqual(multiRes.accessedComponentResultIds, ["a", "b"]);
  const multiStore = new VirtualNodeStore();
  multiStore.apply(multiRes.ops, 0);
  assert.equal(multiStore.exportMarkdown(), "a=Alpha|b=failed|manual=failed");

  // 4. @intelligent-ui/sandbox-runtime/source exports exact UTF-8 source of dist/sandbox-runtime.js
  const { SANDBOX_RUNTIME_SOURCE } = await import("@intelligent-ui/sandbox-runtime/source");
  assert.equal(typeof SANDBOX_RUNTIME_SOURCE, "string");
  assert.equal(SANDBOX_RUNTIME_SOURCE, readFileSync(DIST_BUNDLE, "utf8"));
});
