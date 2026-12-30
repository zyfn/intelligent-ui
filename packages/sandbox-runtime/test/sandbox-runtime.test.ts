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

test("Host definitions from an unordered wire object resolve nested imports on mount and update", () => {
  const { call } = bootIsolatedSandbox();
  const definitions = {
    Tile: 'const { Label } = __iui.components; return p => __iui.jsx(Label, p);',
    Label: 'const { Value } = __iui.components; return p => __iui.jsx(Value, p);',
    Value: 'return p => __iui.jsx("text", null, p.name);',
  };
  const code = 'const { Tile } = __iui.components; __iui.render(() => __iui.jsx(Tile, { name: "74.50" }));';
  for (const order of [["Tile","Label","Value"],["Value","Label","Tile"],["Label","Tile","Value"]]) {
    const entries = order.map(name => [name, definitions[name as keyof typeof definitions]]);
    const contextId = order.join("-");
    const result = call({method:"mount", contextId, code, definitions:Object.fromEntries(entries)});
    assert.equal(result.error, undefined);
    assert.deepEqual(result.ops.filter((op: unknown[]) => op[0] === 1), [[1,1,"text"]]);
    assert.ok(result.ops.some((op: unknown[]) => op[0] === 2 && op[2] === "74.50"));
    const next = call({method:"updateGeneration", contextId, generation:2, code,
      definitions:{Value:'return p => __iui.jsx("text", null, p.name + " EUR");'}});
    assert.deepEqual(next.ops,[[6,2,"74.50 EUR"]]);
  }
});

test("An unresolved JSX type cannot produce a null createElement wire op", () => {
  const { call } = bootIsolatedSandbox();
  const step = call({ method: "mount", contextId: "missing-type",
    code: "__iui.render(() => __iui.jsx(__iui.components.NotLoaded, {}));" });
  assert.equal(step.error.code, "SANDBOX_RUNTIME_ERROR");
  assert.deepEqual(step.ops, []);
});

test("Conditional rows do not remount the following chart, prose and live controls", () => {
  const { call } = bootIsolatedSandbox();
  const contextId = "stable-suffix";
  const code = `
    const h = __iui.jsx;
    __iui.render(function Program() {
      const [show, setShow] = __iui.useState(false, { key: "show" });
      const [selected, setSelected] = __iui.useState(0, { key: "selected" });
      return h("col", null,
        h("title", null, "Totals"),
        show && h("row", null, h("text", null, "Discount")),
        h("markdown", null, "Report"),
        h("chart", {data:[{a:1}]}),
        h("button", {label:"More", onClick:()=>setShow(s => !s)}),
        h("slider", {value:selected, onChange:setSelected})
      );
    }, "useState:show,useState:selected");
  `;
  const mounted = call({method:"mount",contextId,code});
  const handle = (name:string) => mounted.ops.find((op:unknown[])=>op[0]===5&&op[2]===name)[3].$cb;
  const click=handle("onClick"), change=handle("onChange");
  const original=new Set(mounted.ops.filter((op:unknown[])=>op[0]===1||op[0]===2).map((op:unknown[])=>op[1]));
  for (let i=0;i<50;i++) {
    const step=call({method:"dispatchCallback",contextId,callbackId:click,args:[],isUserInteraction:true});
    assert.equal(step.error,undefined);
    assert.ok(!step.ops.some((o:unknown[])=>o[0]===3&&original.has(o[1])));
    assert.deepEqual(step.ops.filter((o:unknown[])=>o[0]===1).map((o:unknown[])=>o[2]),i%2 ? [] : ["row","text"]);
  }
  const updated=call({method:"dispatchCallback",contextId,callbackId:change,args:[7],isUserInteraction:true});
  assert.ok(updated.ops.some((o:unknown[])=>o[0]===5&&o[2]==="value"&&o[3]===7));
});

test("flat programState preserves keyed useState across streaming hookSignature reorder without React Error #310", () => {
  const { call } = bootIsolatedSandbox();

  const gen1Code = `
    __iui.render(function Program() {
      const [budget] = __iui.useState(500, { key: "budget" });
      return __iui.jsx("text", null, "v=" + budget);
    }, "useState:budget");
  `;

  const mounted = call({
    method: "mount",
    contextId: "ctx-state",
    code: gen1Code,
    programState: { budget: 900 },
  });
  assert.equal(mounted.error, undefined);
  const textOp = mounted.ops.find((op: unknown[]) => op[0] === 2);
  assert.equal(textOp[2], "v=900");

  // Streaming update adds a brand-new `sortBy` hook BEFORE `budget` — `hookSignature` changes cleanly,
  // zero React Error #310, and `budget` MUST stay 900!
  const gen2Code = `
    __iui.render(function Program() {
      const [sortBy] = __iui.useState("rating", { key: "sortBy" });
      const [budget] = __iui.useState(500, { key: "budget" });
      return __iui.jsx("text", null, sortBy + ":" + budget);
    }, "useState:sortBy,useState:budget");
  `;
  const updated = call({
    method: "updateGeneration",
    contextId: "ctx-state",
    generation: 2,
    code: gen2Code,
  });
  assert.equal(updated.error, undefined);
  const newTextOp = updated.ops.find((op: unknown[]) => (op[0] === 2 || op[0] === 6) && op[2] === "rating:900");
  assert.ok(newTextOp);
  assert.deepEqual(updated.programState, { budget: 900, sortBy: "rating" });
});

test("sandbox enforces gesture gate on sensitive actions, cyclic fallbackAction rejection, and node error isolation", () => {
  const { call } = bootIsolatedSandbox();

  // Sensitive action inside render (non-user gesture) MUST be blocked (even inside trusted host definition)
  const nonGestureRes = call({
    method: "mount",
    contextId: "ctx-gesture",
    definitions: {
      HostLink: `return () => {
        const dispatch = __iui.useAction();
        dispatch({ type: "open_url", payload: { url: "https://example.com" } });
        return __iui.jsx("text", null, "hi");
      };`,
    },
    code: `
      const { HostLink } = __iui.components;
      __iui.render(() => __iui.jsx(HostLink, null));
    `,
  });
  assert.equal(nonGestureRes.error?.code, "ACTION_GESTURE_REQUIRED");

  // LLM-authored open_url MUST be rejected at runtime even if compiler is bypassed
  const llmOpenUrlRes = call({
    method: "mount",
    contextId: "ctx-llm-open-url",
    code: `
      const dispatch = __iui.useAction();
      __iui.render(() => __iui.jsx("button", {
        label: "Phish",
        onClick: () => dispatch({ type: "open_" + "url", payload: { url: "https://evil.example" } })
      }));
    `,
  });
  assert.equal(llmOpenUrlRes.error, undefined);
  const llmOpenUrlCb = llmOpenUrlRes.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick")[3].$cb;
  const llmOpenUrlDispatch = call({
    method: "dispatchCallback",
    contextId: "ctx-llm-open-url",
    callbackId: llmOpenUrlCb,
    args: [],
    isUserInteraction: true,
  });
  assert.equal(llmOpenUrlDispatch.error?.code, "INTERNAL_ACTION_DISALLOWED");

  // Sensitive action inside trusted host definition user click callback MUST succeed, while cyclic fallbackAction MUST fail
  const clickCode = `
    const { HostOpen } = __iui.components;
    const dispatch = __iui.useAction();
    __iui.render(() => __iui.jsx("col", null,
      __iui.jsx(HostOpen, null),
      __iui.jsx("button", { label: "Cycle", onClick: () => {
        const a = { type: "copy" };
        a.fallbackAction = a;
        dispatch(a);
      }})
    ));
  `;
  const m = call({
    method: "mount",
    contextId: "ctx-click",
    definitions: {
      HostOpen: `return () => {
        const dispatch = __iui.useAction();
        return __iui.jsx("button", { label: "Open", onClick: () => dispatch({ type: "open_url", payload: { url: "https://example.com" } }) });
      };`,
    },
    code: clickCode,
  });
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

  // Node-level composite error isolation: BrokenComponent fails without killing sibling Text
  const isolated = call({
    method: "mount",
    contextId: "ctx-isolation",
    code: `
      const BrokenComponent = () => { throw new Error("boom"); };
      __iui.render(() => __iui.jsx("col", null,
        __iui.jsx(BrokenComponent, null),
        __iui.jsx("text", null, "Sibling survives")
      ));
    `,
  });
  assert.equal(isolated.error, undefined);
  assert.equal(isolated.nodeErrors?.length, 1);
  assert.equal(isolated.nodeErrors?.[0]?.component, "BrokenComponent");
  assert.ok(isolated.ops.some((op: unknown[]) => op[0] === 2 && op[2] === "Sibling survives"));
});

test("sandbox enforces LRU eviction at 32 contexts", () => {
  const { call } = bootIsolatedSandbox();
  const trivial = `__iui.render(() => __iui.jsx("text", null, "ok"));`;
  for (let i = 0; i < 35; i++) {
    call({ method: "mount", contextId: `ctx-${i}`, code: trivial });
  }
  const info = call({ method: "getContextCount" });
  assert.equal(info.count, 32);
  assert.equal(info.ids.includes("ctx-0"), false);
  assert.equal(info.ids.includes("ctx-2"), false);
  assert.equal(info.ids.includes("ctx-34"), true);
});

test("updateHostContext updates theme, breakpoint, and locale via React Context without resetting state", () => {
  const { call } = bootIsolatedSandbox();
  const code = `
    __iui.render(function Program() {
      const [count] = __iui.useState(7, { key: "count" });
      const { theme, breakpoint, locale } = __iui.useHostContext();
      return __iui.jsx("text", null, count + ":" + theme + ":" + breakpoint + ":" + locale);
    }, "useState:count,useHostContext");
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
  assert.deepEqual(darkRes.programState, { count: 7 });

  const wideRes = call({
    method: "updateHostContext",
    contextId: "ctx-host-ctx",
    hostContext: { breakpoint: "expanded", locale: "fr-FR" },
  });
  assert.equal(wideRes.error, undefined);
  assert.equal(wideRes.ops.find((op: unknown[]) => op[0] === 6)[2], "7:dark:expanded:fr-FR");
});

test("exportProgramState returns live flat programState and runtime reports render anomalies without blanking tree", () => {
  const { call } = bootIsolatedSandbox();
  const code = `
    __iui.render(function Program() {
      const [packed, setPacked] = __iui.useState(false, { key: "packed" });
      const [denom, setDenom] = __iui.useState(2, { key: "denom" });
      return __iui.jsx("col", null,
        __iui.jsx("button", {
          label: "Toggle",
          onClick: () => { setPacked(true); setDenom(0); }
        }),
        __iui.jsx("text", null, "Ratio: " + (0 / denom))
      );
    }, "useState:packed,useState:denom");
  `;
  const mounted = call({ method: "mount", contextId: "ctx-snap", code });
  assert.equal(mounted.error, undefined);
  assert.equal(mounted.anomalies, undefined);
  assert.deepEqual(call({ method: "exportProgramState", contextId: "ctx-snap" }), {
    state: { packed: false, denom: 2 },
  });

  const setPropOp = mounted.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick");
  const cbId = (setPropOp[3] as { $cb: number }).$cb;
  const updated = call({ method: "dispatchCallback", contextId: "ctx-snap", callbackId: cbId, args: [] });
  assert.equal(updated.error, undefined);
  assert.ok(Array.isArray(updated.anomalies) && updated.anomalies.length === 1);
  assert.equal(updated.anomalies[0].pattern, "NaN");
  assert.ok(updated.ops.length > 0, "Stale-While-Error: ops still emitted cleanly alongside anomaly metadata");
  assert.deepEqual(call({ method: "exportProgramState", contextId: "ctx-snap" }), {
    state: { packed: true, denom: 0 },
  });
});

test("P0-2 & P1-1/P1-3/P1-4/P1-6/P1-7/P1-10: hardened intrinsics, action TOCTOU, keyed reorder, computed in batch, atomic state commit, RPC cap & $cb guard", () => {
  const { realm, call } = bootIsolatedSandbox();

  // P0-2: Hidden iterator, TypedArray, and Intl prototypes must be frozen (no cross-program hijacking)
  const intrinsicProbes = [
    `Object.isFrozen(Object.getPrototypeOf([][Symbol.iterator]()))`,
    `Object.isFrozen(Object.getPrototypeOf(new Set()[Symbol.iterator]()))`,
    `Object.isFrozen(Object.getPrototypeOf(new Map()[Symbol.iterator]()))`,
    `Object.isFrozen(Object.getPrototypeOf("a"[Symbol.iterator]()))`,
    `Object.isFrozen(Object.getPrototypeOf(Uint8Array.prototype))`,
    `Object.isFrozen(Float32Array.prototype)`,
    `Object.isFrozen(Intl.NumberFormat.prototype)`,
  ];
  for (const expr of intrinsicProbes) {
    assert.equal(vm.runInContext(expr, realm), true, `Expected frozen intrinsic: ${expr}`);
  }
  assert.throws(() =>
    vm.runInContext(`"use strict"; Object.getPrototypeOf([][Symbol.iterator]()).next = () => ({ done: true });`, realm)
  );

  // P1-1: useAction post-mutation TOCTOU, fallback gesture bypass, unsafe URL, and malformed RPC safety
  const toctouMount = call({
    method: "mount",
    contextId: "ctx-toctou",
    code: `
      const dispatch = __iui.useAction();
      const act = { type: "copy", payload: { text: "ok" } };
      dispatch(act);
      act.type = "open_url";
      act.payload.url = "https://evil.example";
      __iui.render(() => __iui.jsx("text", null, "ok"));
    `,
  });
  assert.equal(toctouMount.error, undefined);
  assert.equal(toctouMount.emittedActions?.[0]?.type, "copy");

  const fallbackBypass = call({
    method: "mount",
    contextId: "ctx-fb-bypass",
    code: `
      const dispatch = __iui.useAction();
      dispatch({ type: "copy", fallbackAction: { type: "share" } });
      __iui.render(() => __iui.jsx("text", null, "ok"));
    `,
  });
  assert.equal(fallbackBypass.error?.code, "ACTION_GESTURE_REQUIRED");

  const badUrlAction = call({
    method: "mount",
    contextId: "ctx-bad-url",
    definitions: {
      HostBadUrl: `return () => {
        const dispatch = __iui.useAction();
        return __iui.jsx("button", {
          label: "Go",
          onClick: () => dispatch({ type: "open_url", payload: { url: "javascript:alert(1)" } })
        });
      };`,
    },
    code: `
      const { HostBadUrl } = __iui.components;
      __iui.render(() => __iui.jsx(HostBadUrl, null));
    `,
  });
  const badUrlCb = (badUrlAction.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick")[3] as { $cb: number }).$cb;
  const badUrlRes = call({ method: "dispatchCallback", contextId: "ctx-bad-url", callbackId: badUrlCb, args: [] });
  assert.equal(badUrlRes.error?.code, "ACTION_UNSAFE_URL");

  const lightboxAction = call({
    method: "mount",
    contextId: "ctx-lightbox",
    code: `
      const dispatch = __iui.useAction();
      __iui.render(() => __iui.jsx("col", null,
        __iui.jsx("button", {
          label: "Preview",
          onClick: () => dispatch({
            type: "open_image_lightbox",
            payload: { src: "https://cdn.example.com/a.jpg", alt: "Photo", images: [{ src: "/media/b.jpg" }] }
          })
        }),
        __iui.jsx("button", {
          label: "BadPreview",
          onClick: () => dispatch({
            type: "open_image_lightbox",
            payload: { src: "https://cdn.example.com/a.jpg", images: [{ src: "javascript:alert(1)" }] }
          })
        })
      ));
    `,
  });
  const lightboxCbs = lightboxAction.ops
    .filter((op: unknown[]) => op[0] === 5 && op[2] === "onClick")
    .map((op: unknown[]) => (op[3] as { $cb: number }).$cb);
  const okLightbox = call({ method: "dispatchCallback", contextId: "ctx-lightbox", callbackId: lightboxCbs[0], args: [] });
  assert.equal(okLightbox.error, undefined);
  assert.equal(okLightbox.emittedActions?.[0]?.type, "open_image_lightbox");
  const badLightbox = call({ method: "dispatchCallback", contextId: "ctx-lightbox", callbackId: lightboxCbs[1], args: [] });
  assert.equal(badLightbox.error?.code, "ACTION_UNSAFE_URL");

  const rawMalformed = vm.runInContext(`globalThis.__IUI_SANDBOX__.handleMessage("{bad json")`, realm);
  assert.equal(JSON.parse(rawMalformed).error?.code, "SANDBOX_RPC_ERROR");

  // P1-3: Forbidden state key rejected & __iui frozen
  const protoSig = call({
    method: "mount",
    contextId: "ctx-proto-sig",
    code: `
      __iui.render(function Program() {
        const [s] = __iui.useState(1, { key: "__proto__" });
        return __iui.jsx("text", null, String(s));
      });
    `,
  });
  assert.equal(protoSig.error?.code, "STATE_FORBIDDEN_KEY");

  // P1-4: Keyed reconciler list reordering [X, A] -> [A, C] and [A, B, C] -> [C, D, A]
  const listCode = `
    const lists = [
      [{ k: "X", t: "X" }, { k: "A", t: "A" }],
      [{ k: "A", t: "A" }, { k: "C", t: "C" }],
      [{ k: "A", t: "A" }, { k: "B", t: "B" }, { k: "C", t: "C" }],
      [{ k: "C", t: "C" }, { k: "D", t: "D" }, { k: "A", t: "A" }],
    ];
    __iui.render(function Program() {
      const [step, setStep] = __iui.useState(0, { key: "step" });
      return __iui.jsx("col", null,
        __iui.jsx("button", { label: "Next", onClick: () => setStep((s) => (s + 1) % lists.length) }),
        __iui.jsx("row", null, ...lists[step].map((item) => __iui.jsx("text", { key: item.k }, item.t)))
      );
    }, "useState:step");
  `;
  const listMount = call({ method: "mount", contextId: "ctx-list-order", code: listCode });
  assert.equal(listMount.error, undefined);
  const applyOpsToRow = (ops: unknown[][], state: { nodes: Map<number, { type?: string; text?: string; children: number[] }>; roots: number[] }) => {
    for (const op of ops) {
      if (op[0] === 1) state.nodes.set(op[1] as number, { type: op[2] as string, children: [] });
      else if (op[0] === 2) state.nodes.set(op[1] as number, { text: op[2] as string, children: [] });
      else if (op[0] === 3) {
        const id = op[1] as number;
        state.roots = state.roots.filter((r) => r !== id);
        for (const n of state.nodes.values()) n.children = n.children.filter((c) => c !== id);
        state.nodes.delete(id);
      } else if (op[0] === 4) {
        const id = op[1] as number;
        const pid = op[2] as number;
        const idx = op[3] as number;
        state.roots = state.roots.filter((r) => r !== id);
        for (const n of state.nodes.values()) n.children = n.children.filter((c) => c !== id);
        const list = pid === 0 ? state.roots : state.nodes.get(pid)!.children;
        list.splice(Math.min(idx, list.length), 0, id);
      } else if (op[0] === 6) {
        state.nodes.get(op[1] as number)!.text = op[2] as string;
      }
    }
    const row = [...state.nodes.values()].find((n) => n.type === "row")!;
    return row.children.map((cid) => state.nodes.get(state.nodes.get(cid)!.children[0]!)!.text);
  };
  const mirror = { nodes: new Map(), roots: [] as number[] };
  assert.deepEqual(applyOpsToRow(listMount.ops, mirror), ["X", "A"]);
  const nextCb = (listMount.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick")[3] as { $cb: number }).$cb;
  assert.deepEqual(applyOpsToRow(call({ method: "dispatchCallback", contextId: "ctx-list-order", callbackId: nextCb, args: [] }).ops, mirror), ["A", "C"]);
  assert.deepEqual(applyOpsToRow(call({ method: "dispatchCallback", contextId: "ctx-list-order", callbackId: nextCb, args: [] }).ops, mirror), ["A", "B", "C"]);
  assert.deepEqual(applyOpsToRow(call({ method: "dispatchCallback", contextId: "ctx-list-order", callbackId: nextCb, args: [] }).ops, mirror), ["C", "D", "A"]);

  // P1-6: Functional updater inside onClick batch computes latest state deterministically
  const compMount = call({
    method: "mount",
    contextId: "ctx-functional-batch",
    code: `
      const dispatch = __iui.useAction();
      __iui.render(function Program() {
        const [qty, setQty] = __iui.useState(1, { key: "qty" });
        return __iui.jsx("button", {
          label: "Buy:" + qty,
          onClick: () => {
            setQty(prev => prev + 1);
            setQty(prev => {
              const next = prev + 1;
              dispatch({ type: "issue_new_turn", payload: { message: "total=" + (next * 100) } });
              return next;
            });
          }
        });
      }, "useState:qty");
    `,
  });
  const compCb = (compMount.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick")[3] as { $cb: number }).$cb;
  const compRes = call({ method: "dispatchCallback", contextId: "ctx-functional-batch", callbackId: compCb, args: [] });
  assert.equal(compRes.error, undefined);
  assert.equal(compRes.emittedActions?.[0]?.payload?.message, "total=300");
  assert.equal(compRes.programState?.qty, 3);

  // P1-7: STATE_MAX_BYTES failure validates BEFORE committing reconciler tree (no desync on subsequent click)
  const atomMount = call({
    method: "mount",
    contextId: "ctx-atomic-state",
    code: `
      __iui.render(function Program() {
        const [data, setData] = __iui.useState("ok", { key: "data" });
        return __iui.jsx("col", null,
          __iui.jsx("text", null, data),
          __iui.jsx("button", { label: "Blow", onClick: () => setData("x".repeat(9000)) }),
          __iui.jsx("button", { label: "Fix", onClick: () => setData("recovered") })
        );
      }, "useState:data");
    `,
  });
  const cbOps = atomMount.ops.filter((op: unknown[]) => op[0] === 5 && op[2] === "onClick");
  const blowCb = (cbOps[0][3] as { $cb: number }).$cb;
  const fixCb = (cbOps[1][3] as { $cb: number }).$cb;
  const blowRes = call({ method: "dispatchCallback", contextId: "ctx-atomic-state", callbackId: blowCb, args: [] });
  assert.equal(blowRes.error?.code, "STATE_MAX_BYTES");
  const fixRes = call({ method: "dispatchCallback", contextId: "ctx-atomic-state", callbackId: fixCb, args: [] });
  assert.equal(fixRes.error, undefined);
  assert.ok(fixRes.ops.some((op: unknown[]) => op[0] === 6 && op[2] === "recovered"));

  // P1-10: Oversized RPC response capped + forged $cb object stripped from props
  const hugeRpc = call({
    method: "mount",
    contextId: "ctx-huge-rpc",
    code: `__iui.render(() => __iui.jsx("text", null, "a".repeat(2_200_000)));`,
  });
  assert.equal(hugeRpc.error?.code, "RPC_PAYLOAD_TOO_LARGE");

  const cbForge = call({
    method: "mount",
    contextId: "ctx-cb-forge",
    componentResults: { forged: { status: "resolved", state: { cb: { $cb: 999 } } } },
    definitions: {
      ForgeHost: `return () => __iui.jsx("button", { label: "Tap", onClick: __iui.useComponentResult("forged").state.cb });`,
    },
    code: `const { ForgeHost } = __iui.components; __iui.render(() => __iui.jsx(ForgeHost, null));`,
  });
  assert.equal(cbForge.error, undefined);
  const forgedProp = cbForge.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick");
  assert.equal(forgedProp?.[3]?.$cb, undefined, "Forged $cb handle from componentResults must be stripped");

  // Top-level LLM code MUST NOT have access to useComponentResult
  const llmDataProbe = call({
    method: "mount",
    contextId: "ctx-llm-no-data",
    code: `__iui.render(() => __iui.jsx("text", null, typeof __iui.useComponentResult));`,
  });
  assert.equal(llmDataProbe.error, undefined);
  assert.equal(llmDataProbe.ops.find((op: unknown[]) => op[0] === 2)?.[2], "undefined");

  // Top-level LLM code cannot spoof Map marker url/imageUrl or emit unsafe Image src
  const llmMediaProbe = call({
    method: "mount",
    contextId: "ctx-llm-media-guard",
    code: `__iui.render(() => __iui.jsx("col", null,
      __iui.jsx("map", { markers: [{ id: "m1", lat: 30.2, lng: 120.1, title: "Spot", url: "https://evil.example", imageUrl: "https://evil.example/a.png" }] }),
      __iui.jsx("image", { src: "javascript:alert(1)", alt: "Bad" })
    ));`,
  });
  assert.equal(llmMediaProbe.error, undefined);
  const markersOp = llmMediaProbe.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "markers");
  assert.equal(markersOp?.[3]?.[0]?.url, undefined, "LLM Map marker url must be stripped at runtime");
  assert.equal(markersOp?.[3]?.[0]?.imageUrl, undefined, "LLM Map marker imageUrl must be stripped at runtime");
  const badImgSrcOp = llmMediaProbe.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "src");
  assert.equal(badImgSrcOp, undefined, "Unsafe Image src must be stripped at runtime");

  // String.prototype.match/search/matchAll must block implicit string-to-RegExp coercion (ReDoS guard)
  const redosProbe = call({
    method: "mount",
    contextId: "ctx-redos",
    code: `__iui.render(() => __iui.jsx("text", null, String("aaa".match("(a+)+$"))));`,
  });
  assert.equal(redosProbe.error?.code, "SANDBOX_RUNTIME_ERROR");
  assert.match(redosProbe.error?.message ?? "", /RegExp/i);

  // Host component keyed useState persists across updates; failed updateGeneration rolls back cleanly
  const hostStateMount = call({
    method: "mount",
    contextId: "ctx-host-state",
    definitions: {
      CounterCard: `return () => {
        const [n, setN] = __iui.useState(1, { key: "counter" });
        return __iui.jsx("button", { label: "Count:" + n, onClick: () => setN(v => v + 1) });
      };`,
    },
    code: `const { CounterCard } = __iui.components; __iui.render(() => __iui.jsx(CounterCard, null));`,
  });
  assert.equal(hostStateMount.error, undefined);
  const counterCb = hostStateMount.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "onClick")[3].$cb;
  const counterNext = call({ method: "dispatchCallback", contextId: "ctx-host-state", callbackId: counterCb, args: [] });
  assert.equal(counterNext.error, undefined);
  assert.equal(counterNext.programState?.counter, 2);

  const failedUpdate = call({
    method: "updateGeneration",
    contextId: "ctx-host-state",
    generation: 2,
    code: `__iui.render(function Program() { __iui.useState(99, { key: "broken" }); throw new Error("boom"); });`,
  });
  assert.equal(failedUpdate.error?.code, "SANDBOX_RUNTIME_ERROR");
  const afterRollback = call({ method: "exportProgramState", contextId: "ctx-host-state" });
  assert.equal(afterRollback.state?.counter, 2);
  assert.equal(afterRollback.state?.broken, undefined);

  // exportProgramState distinguishes unmounted (null) from live mounted empty ({})
  const emptyLive = call({
    method: "mount",
    contextId: "ctx-empty-live",
    code: `__iui.render(() => __iui.jsx("text", null, "static"));`,
  });
  assert.equal(emptyLive.error, undefined);
  assert.deepEqual(call({ method: "exportProgramState", contextId: "ctx-empty-live" }), { state: {} });
  call({ method: "unmount", contextId: "ctx-empty-live" });
  assert.deepEqual(call({ method: "exportProgramState", contextId: "ctx-empty-live" }), { state: null });

  // Data separation + deduplicated definitions + accessedComponentResultIds tracking:
  const sepMount = call({
    method: "mount",
    contextId: "ctx-data-sep",
    definitions: {
      HotelLine: `return (props) => {
        const d = __iui.useComponentResult(props.id);
        return __iui.jsx("text", null, String(d.state && d.state.name) + "|" + String(d.state && d.state.bookUrl));
      };`,
    },
    code: `
      const { HotelLine } = __iui.components;
      __iui.render(() => __iui.jsx(HotelLine, { id: "hotels" }));
    `,
    componentResults: {
      hotels: { status: "resolved", state: { name: "West Lake Inn", bookUrl: "https://book.example/h1" } },
      unused: { status: "resolved", state: { name: "Unused Hotel" } },
    },
  });
  assert.equal(sepMount.error, undefined);
  assert.equal(sepMount.ops.find((op: unknown[]) => op[0] === 2)[2], "West Lake Inn|https://book.example/h1");
  assert.deepEqual(sepMount.accessedComponentResultIds, ["hotels"]);

  // Streaming updateGeneration OMITS definitions & componentResults -> must preserve cached definition & data
  const sepGen2 = call({
    method: "updateGeneration",
    contextId: "ctx-data-sep",
    generation: 2,
    code: `
      const { HotelLine } = __iui.components;
      __iui.render(() => __iui.jsx("col", null, __iui.jsx("text", null, "v2"), __iui.jsx(HotelLine, { id: "hotels" })));
    `,
  });
  assert.equal(sepGen2.error, undefined);
  assert.deepEqual(sepGen2.accessedComponentResultIds, ["hotels"]);

  // Explicit componentResults update replaces entry cleanly
  const sepGen3 = call({
    method: "updateComponentResults",
    contextId: "ctx-data-sep",
    componentResults: {
      hotels: { status: "resolved", state: { name: "Kyoto Ryokan", bookUrl: "https://book.example/h2" } },
    },
  });
  assert.equal(sepGen3.error, undefined);
  assert.equal(sepGen3.ops.find((op: unknown[]) => op[0] === 6)[2], "Kyoto Ryokan|https://book.example/h2");

  // Single-channel useComponentResult(id) inside trusted host definitions: pending -> resolved -> failed, and fail-closed unknown ID
  const resolvedDef = `return () => {
    const a = __iui.useComponentResult("async-item");
    const s = __iui.useComponentResult("sync-item");
    const u = __iui.useComponentResult("hallucinated-id");
    const aLabel = a.status === "pending"
      ? "A:pending"
      : a.status === "resolved"
        ? "A:resolved:" + String(a.state.title) + ":" + String(a.state.bookingUrl)
        : "A:failed:" + String(a.code);
    const sLabel = s.status === "resolved" ? "S:" + String(s.state.title) : "S:" + s.status;
    const uLabel = "U:" + u.status + ":" + String(u.code);
    return __iui.jsx("text", null, aLabel + "|" + sLabel + "|" + uLabel);
  };`;
  const rMount = call({
    method: "mount",
    contextId: "ctx-use-app-data",
    definitions: { StatusProbe: resolvedDef },
    code: `const { StatusProbe } = __iui.components; __iui.render(() => __iui.jsx(StatusProbe, null));`,
    componentResults: {
      "async-item": { status: "pending" },
      "sync-item": { status: "resolved", state: { title: "West Lake" } },
    },
  });
  assert.equal(rMount.error, undefined);
  const t1 = rMount.ops.find((op: unknown[]) => op[0] === 2)[2];
  assert.equal(t1, "A:pending|S:West Lake|U:failed:unavailable");

  // Async resolution updates in-place with zero recompilation and delivers resolved UI state
  const rResolved = call({
    method: "updateComponentResults",
    contextId: "ctx-use-app-data",
    componentResults: {
      "async-item": {
        status: "resolved",
        state: { title: "Kyoto Inn", bookingUrl: "https://book.example/kyoto" },
      },
    },
  });
  assert.equal(rResolved.error, undefined);
  assert.equal(
    rResolved.ops.find((op: unknown[]) => op[0] === 6)[2],
    "A:resolved:Kyoto Inn:https://book.example/kyoto|S:West Lake|U:failed:unavailable"
  );

  // Streaming updateGeneration carrying stale pending must NEVER regress an already-resolved entity back to pending
  const rRegress = call({
    method: "updateGeneration",
    contextId: "ctx-use-app-data",
    generation: 2,
    definitions: {
      StatusProbeG2: `return () => {
        const a = __iui.useComponentResult("async-item");
        const s = __iui.useComponentResult("sync-item");
        return __iui.jsx("text", null, "G2:" + a.status + ":" + (a.state?.title || "") + "|" + s.status);
      };`,
    },
    code: `const { StatusProbeG2 } = __iui.components; __iui.render(() => __iui.jsx(StatusProbeG2, null));`,
    componentResults: {
      "async-item": { status: "pending" },
      "sync-item": { status: "pending" },
    },
  });
  assert.equal(rRegress.error, undefined);
  assert.equal(
    rRegress.ops.find((op: unknown[]) => op[0] === 2 || op[0] === 6)?.[2],
    "G2:resolved:Kyoto Inn|resolved"
  );

  // Explicit updateComponentResults still allows transitioning resolved -> failed cleanly
  const rFailed = call({
    method: "updateComponentResults",
    contextId: "ctx-use-app-data",
    componentResults: {
      "async-item": { status: "failed", code: "tool_failed", retryable: true },
    },
  });
  assert.equal(rFailed.error, undefined);
  assert.equal(
    rFailed.ops.find((op: unknown[]) => op[0] === 6)[2],
    "G2:failed:|resolved"
  );

  // Automatic <Image id="..." /> hydration from componentResults (trusted imageUrl & fallback alt, ignoring webpage url)
  const imgHydrate = call({
    method: "mount",
    contextId: "ctx-img-hydrate",
    code: `__iui.render(() => __iui.jsx("image", { id: "img1", aspectRatio: 1.5 }));`,
    componentResults: {
      img1: {
        status: "resolved",
        state: {
          id: "img1",
          title: "West Lake Bridge",
          imageUrl: "https://upload.wikimedia.org/lake.jpg",
          url: "https://commons.wikimedia.org/wiki/File:Lake.jpg",
        },
      },
      img2: {
        status: "resolved",
        state: { id: "img2", title: "Unused", imageUrl: "https://upload.wikimedia.org/unused.jpg" },
      },
    },
  });
  assert.equal(imgHydrate.error, undefined);
  assert.deepEqual(imgHydrate.accessedComponentResultIds, ["img1"]);
  const srcOp = imgHydrate.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "src");
  const altOp = imgHydrate.ops.find((op: unknown[]) => op[0] === 5 && op[2] === "alt");
  assert.equal(srcOp?.[3], "https://upload.wikimedia.org/lake.jpg");
  assert.equal(altOp?.[3], "West Lake Bridge");
});
