import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_BUNDLE = resolve(__dirname, "../dist/sandbox-runtime.js");

function bootIsolatedSandbox() {
  const bundleCode = readFileSync(DIST_BUNDLE, "utf8");
  const realm = vm.createContext({});
  vm.runInContext(bundleCode, realm, { filename: "sandbox-runtime.js" });

  const call = (req: Record<string, unknown>) => {
    const raw = vm.runInContext(
      `globalThis.__IUI_SANDBOX__.handleMessage(${JSON.stringify(JSON.stringify(req))})`,
      realm
    );
    return JSON.parse(raw);
  };
  return { realm, call };
}

test("embedded sandbox-runtime.js hardens realm: blocks all 4 function constructors and freezes 33 built-ins", () => {
  const { realm, call } = bootIsolatedSandbox();
  const report = call({ method: "hardenReport" });
  assert.equal(report.blockedFunctionConstructors, 4);
  assert.equal(report.frozenBuiltins, 33);

  // All 4 function constructors must throw inside the hardened realm
  const escapeProbes = [
    `Function("return 1")()`,
    `({}).constructor.constructor("return 1")()`,
    `(() => {}).constructor("return 1")()`,
    `(async () => {}).constructor("return 1")()`,
    `(function* () {}).constructor("return 1")()`,
    `(async function* () {}).constructor("return 1")()`,
    `eval("1+1")`,
  ];
  for (const probe of escapeProbes) {
    assert.throws(
      () => vm.runInContext(probe, realm),
      /blocked/i,
      `Expected probe to be blocked: ${probe}`
    );
  }

  // Prototype pollution must fail in strict mode
  assert.throws(() => vm.runInContext(`"use strict"; Object.prototype.polluted = 1;`, realm));
  assert.throws(() => vm.runInContext(`"use strict"; Array.prototype.polluted = 1;`, realm));
});

test("mdx-signals preserves named state across streaming signal insertion and gates effect() until ready", () => {
  const { call } = bootIsolatedSandbox();

  const gen1Code = `
    const { signal, effect } = DIL;
    const effectLog = [];
    const budget = signal(500, "budget");
    effect(() => {
      effectLog.push("budget=" + budget.value);
    });
    DIL.render(() => DIL.jsx("text", null, effectLog.join(",") + "|v=" + budget.value));
  `;

  const mounted = call({
    method: "mount",
    contextId: "ctx-signals",
    code: gen1Code,
    savedState: { "mdx-signals": { budget: 900 } },
  });
  assert.equal(mounted.error, undefined);
  // Effect ran ONCE after hydration (with hydrated value 900, NOT initial 500!)
  const textOp = mounted.ops.find((op: unknown[]) => op[0] === 2);
  assert.equal(textOp[2], "budget=900|v=900");

  // Streaming update adds a brand-new `sortBy` signal BEFORE `budget` — `budget` MUST stay 900!
  const gen2Code = `
    const { signal } = DIL;
    const sortBy = signal("rating", "sortBy");
    const budget = signal(500, "budget");
    DIL.render(() => DIL.jsx("text", null, sortBy.value + ":" + budget.value));
  `;
  const updated = call({
    method: "updateGeneration",
    contextId: "ctx-signals",
    generation: 2,
    code: gen2Code,
  });
  assert.equal(updated.error, undefined);
  const setTextOp = updated.ops.find((op: unknown[]) => op[0] === 6);
  assert.equal(setTextOp[2], "rating:900");
  assert.deepEqual(updated.stateSnapshot, { "mdx-signals": { budget: 900, sortBy: "rating" } });
});

test("sandbox enforces gesture gate on sensitive actions, cyclic fallbackAction rejection, and node error isolation", () => {
  const { call } = bootIsolatedSandbox();

  // Sensitive action inside render/effect (non-user gesture) MUST be blocked
  const nonGestureRes = call({
    method: "mount",
    contextId: "ctx-gesture",
    code: `
      const dispatch = DIL.useAction();
      DIL.render(() => {
        dispatch({ type: "open_url", payload: { url: "https://example.com" } });
        return DIL.jsx("text", null, "hi");
      });
    `,
  });
  assert.equal(nonGestureRes.error?.code, "ACTION_GESTURE_REQUIRED");

  // Sensitive action inside user click callback MUST succeed, while cyclic fallbackAction MUST fail
  const clickCode = `
    const dispatch = DIL.useAction();
    DIL.render(() => DIL.jsx("col", null,
      DIL.jsx("button", { label: "Open", onClick: () => dispatch({ type: "open_url", payload: { url: "https://example.com" } }) }),
      DIL.jsx("button", { label: "Cycle", onClick: () => {
        const a = { type: "copy_text" };
        a.fallbackAction = a;
        dispatch(a);
      }})
    ));
  `;
  const m = call({ method: "mount", contextId: "ctx-click", code: clickCode });
  assert.equal(m.error, undefined);
  const cbOps = m.ops.filter((op: unknown[]) => op[0] === 5 && op[2] === "onClick");
  const openCbId = cbOps[0][3].$cb;
  const cycleCbId = cbOps[1][3].$cb;

  const okDispatch = call({
    method: "dispatchCallback",
    contextId: "ctx-click",
    callbackId: openCbId,
    args: [],
    isUserInteraction: true,
  });
  assert.equal(okDispatch.error, undefined);
  assert.equal(okDispatch.emittedActions?.[0]?.type, "open_url");

  const cycleDispatch = call({
    method: "dispatchCallback",
    contextId: "ctx-click",
    callbackId: cycleCbId,
    args: [],
    isUserInteraction: true,
  });
  assert.equal(cycleDispatch.error?.code, "ACTION_CYCLE");

  // Node-level composite error isolation: BrokenWidget fails without killing sibling Text
  const isolated = call({
    method: "mount",
    contextId: "ctx-isolation",
    code: `
      const BrokenWidget = () => { throw new Error("boom"); };
      DIL.render(() => DIL.jsx("col", null,
        DIL.jsx(BrokenWidget, null),
        DIL.jsx("text", null, "Sibling survives")
      ));
    `,
  });
  assert.equal(isolated.error, undefined);
  assert.equal(isolated.nodeErrors?.length, 1);
  assert.equal(isolated.nodeErrors?.[0]?.component, "BrokenWidget");
  assert.ok(isolated.ops.some((op: unknown[]) => op[0] === 2 && op[2] === "Sibling survives"));
});

test("sandbox enforces LRU eviction at 32 contexts", () => {
  const { call } = bootIsolatedSandbox();
  const trivial = `DIL.render(() => DIL.jsx("text", null, "ok"));`;
  for (let i = 0; i < 35; i++) {
    call({ method: "mount", contextId: `ctx-${i}`, code: trivial });
  }
  const info = call({ method: "getContextCount" });
  assert.equal(info.count, 32);
  assert.equal(info.ids.includes("ctx-0"), false);
  assert.equal(info.ids.includes("ctx-2"), false);
  assert.equal(info.ids.includes("ctx-34"), true);
});

test("updateHostContext updates theme, breakpoint, and locale reactively without resetting signals", () => {
  const { call } = bootIsolatedSandbox();
  const code = `
    const { signal, theme, breakpoint, locale } = DIL;
    const count = signal(7, "count");
    DIL.render(() =>
      DIL.jsx("text", null, count.value + ":" + theme.value + ":" + breakpoint.value + ":" + locale.value)
    );
  `;
  const mounted = call({
    method: "mount",
    contextId: "ctx-host-ctx",
    code,
    hostContext: { theme: "light", breakpoint: "compact", locale: "en-US" },
  });
  assert.equal(mounted.error, undefined);
  assert.equal(mounted.ops.find((op: unknown[]) => op[0] === 2)[2], "7:light:compact:en-US");

  const darkRes = call({
    method: "updateHostContext",
    contextId: "ctx-host-ctx",
    hostContext: { theme: "dark" },
  });
  assert.equal(darkRes.error, undefined);
  assert.equal(darkRes.ops.find((op: unknown[]) => op[0] === 6)[2], "7:dark:compact:en-US");
  assert.deepEqual(darkRes.stateSnapshot, { "mdx-signals": { count: 7 } });

  const wideRes = call({
    method: "updateHostContext",
    contextId: "ctx-host-ctx",
    hostContext: { breakpoint: "expanded", locale: "fr-FR" },
  });
  assert.equal(wideRes.error, undefined);
  assert.equal(wideRes.ops.find((op: unknown[]) => op[0] === 6)[2], "7:dark:expanded:fr-FR");
});

test("exportStateSnapshot returns live persisted signal state and runtime reports render anomalies without blanking tree", () => {
  const { call } = bootIsolatedSandbox();
  const code = `
    const { signal } = DIL;
    const packed = signal(false, "packed");
    const denom = signal(2, "denom");
    DIL.render(() =>
      DIL.jsx("col", null,
        DIL.jsx("button", {
          label: "Toggle",
          onClick: () => { packed.set(true); denom.set(0); }
        }),
        DIL.jsx("text", null, "Ratio: " + (0 / denom.value))
      )
    );
  `;
  const mounted = call({ method: "mount", contextId: "ctx-snap", code });
  assert.equal(mounted.error, undefined);
  assert.equal(mounted.anomalies, undefined);
  assert.deepEqual(call({ method: "exportStateSnapshot", contextId: "ctx-snap" }), {
    state: { "mdx-signals": { packed: false, denom: 2 } },
  });

  const setPropOp = mounted.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick");
  const cbId = (setPropOp[3] as { $cb: number }).$cb;
  const updated = call({ method: "dispatchCallback", contextId: "ctx-snap", callbackId: cbId, args: [] });
  assert.equal(updated.error, undefined);
  assert.ok(Array.isArray(updated.anomalies) && updated.anomalies.length === 1);
  assert.equal(updated.anomalies[0].pattern, "NaN");
  assert.ok(updated.ops.length > 0, "Stale-While-Error: ops still emitted cleanly alongside anomaly metadata");
  assert.deepEqual(call({ method: "exportStateSnapshot", contextId: "ctx-snap" }), {
    state: { "mdx-signals": { packed: true, denom: 0 } },
  });
});
