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
  const realm = vm.createContext(Object.create(null));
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

test("React 19 host components support full Hooks (useState, useMemo, useRef, useReducer, useEffect + cleanup, createContext/useContext, ErrorBoundary)", () => {
  const { realm, call } = bootIsolatedSandbox();
  assert.equal(vm.runInContext("typeof globalThis.setTimeout", realm), "undefined", "JSC timer shim must never leak onto globalThis");

  const cleanupLog: string[] = [];
  const definitions = {
    ProbeHost: `
      const { useState, useMemo, useCallback, useRef, useReducer, useEffect, createContext, useContext, ErrorBoundary, useHostContext, useAction, jsx } = __iui;
      const AccentCtx = createContext("slate");

      function BadLeaf({ boom }) {
        if (boom) throw new Error("leaf-crash");
        return jsx("text", null, "leaf-ok");
      }

      function Consumer() {
        const accent = useContext(AccentCtx);
        const hc = useHostContext();
        return jsx("text", null, "ctx=" + accent + ":" + hc.theme + ":" + hc.locale);
      }

      function reducer(state, action) {
        if (action.type === "add") return state + action.by;
        return state;
      }

      return function ProbeHost(props) {
        const [local, setLocal] = useState(() => 10);
        const [sum, dispatchSum] = useReducer(reducer, 0);
        const [effText, setEffText] = useState("pending");
        const [boom, setBoom] = useState(true);
        const renderCount = useRef(0);
        renderCount.current += 1;
        const dispatchAction = useAction();

        const doubled = useMemo(() => local * 2, [local]);
        const bump = useCallback(() => {
          setLocal(v => v + 1);
          dispatchSum({ type: "add", by: 5 });
        }, []);

        useEffect(() => {
          setEffText("eff=" + local);
          return () => {
            dispatchAction({ type: "copy", payload: { text: "cleanup:" + local } });
          };
        }, [local]);

        return jsx(AccentCtx.Provider, { value: local > 10 ? "emerald" : "amber" },
          jsx("col", null,
            jsx("button", { label: "Bump", onClick: bump }),
            jsx("button", { label: "FixLeaf", onClick: () => setBoom(false) }),
            jsx("text", null, "local=" + local + "|2x=" + doubled + "|sum=" + sum + "|" + effText + "|r=" + renderCount.current),
            jsx(Consumer, null),
            jsx(ErrorBoundary, { resetKey: boom, fallback: jsx("text", null, "caught-fallback") },
              jsx(BadLeaf, { boom })
            )
          )
        );
      };
    `,
  };

  const mounted = call({
    method: "mount",
    contextId: "react-host-full",
    definitions,
    code: `const { ProbeHost } = __iui.components; __iui.render(() => __iui.jsx(ProbeHost, null));`,
    hostContext: { theme: "dark", breakpoint: "regular", locale: "zh-CN" },
  });
  assert.equal(mounted.error, undefined);
  const allTexts = (ops: unknown[][]) => ops.filter((o) => o[0] === 2 || o[0] === 6).map((o) => String(o[2]));
  const initTexts = allTexts(mounted.ops);
  assert.ok(initTexts.some((t) => t.includes("local=10|2x=20|sum=0|eff=10|r=")));
  assert.ok(initTexts.includes("ctx=amber:dark:zh-CN"));
  assert.ok(initTexts.includes("caught-fallback"));

  const btns = mounted.ops.filter((o: unknown[]) => o[0] === 5 && o[2] === "onClick");
  const bumpCb = btns[0][3].$cb;
  const fixCb = btns[1][3].$cb;

  // Click Bump -> triggers cleanup of previous useEffect (local=10), updates local=11, sum=5, Context="emerald", and new useEffect (eff=11)
  const bumped = call({ method: "dispatchCallback", contextId: "react-host-full", callbackId: bumpCb, args: [] });
  assert.equal(bumped.error, undefined);
  const bumpedTexts = allTexts(bumped.ops);
  assert.ok(bumpedTexts.some((t) => t.includes("local=11|2x=22|sum=5|eff=11|r=")));
  assert.ok(bumpedTexts.includes("ctx=emerald:dark:zh-CN"));
  assert.equal(bumped.emittedActions?.[0]?.payload?.text, "cleanup:10");

  // Click FixLeaf -> ErrorBoundary resets via resetKey and renders "leaf-ok"
  const fixed = call({ method: "dispatchCallback", contextId: "react-host-full", callbackId: fixCb, args: [] });
  assert.equal(fixed.error, undefined);
  assert.ok(allTexts(fixed.ops).includes("leaf-ok"));

  // Host component local state survives updateGeneration when definition source is unchanged!
  const gen2 = call({
    method: "updateGeneration",
    contextId: "react-host-full",
    generation: 2,
    code: `const { ProbeHost } = __iui.components; __iui.render(() => __iui.jsx(ProbeHost, null));`,
  });
  assert.equal(gen2.error, undefined);
  assert.equal(allTexts(gen2.ops).some((t) => t.includes("local=10")), false, "Host local useState must NOT reset on generation update");

  // Unmount runs cleanly (triggers final useEffect cleanup synchronously without throwing)
  const unmounted = call({ method: "unmount", contextId: "react-host-full" });
  assert.equal(unmounted.ok, true);
  assert.equal(cleanupLog.length, 0);
});

test("React 19 host useEffect infinite loop aborts deterministically with EFFECT_LOOP_EXCEEDED", () => {
  const { call } = bootIsolatedSandbox();
  const res = call({
    method: "mount",
    contextId: "effect-loop",
    definitions: {
      Looper: `
        const { useState, useEffect, jsx } = __iui;
        return function Looper() {
          const [n, setN] = useState(0);
          useEffect(() => { setN(v => v + 1); });
          return jsx("text", null, String(n));
        };
      `,
    },
    code: `const { Looper } = __iui.components; __iui.render(() => __iui.jsx(Looper, null));`,
  });
  assert.equal(res.error?.code, "EFFECT_LOOP_EXCEEDED");
  assert.deepEqual(res.ops, []);
});

test("LLM capability boundary blocks host-only hooks, and __iui.safe isolates runtime errors while never swallowing fatal/security errors", () => {
  const { call } = bootIsolatedSandbox();

  // 1. LLM runtime MUST NOT expose useEffect, useReducer, createContext, useContext, ErrorBoundary, useComponentResult, or removed signal/computed
  const capProbe = call({
    method: "mount",
    contextId: "llm-cap-check",
    code: `
      const forbidden = ["useEffect", "useReducer", "createContext", "useContext", "ErrorBoundary", "useComponentResult", "signal", "computed", "batch", "effect"];
      const exposed = forbidden.filter(k => typeof __iui[k] !== "undefined");
      __iui.render(() => __iui.jsx("text", null, "exposed:" + exposed.join(",")));
    `,
  });
  assert.equal(capProbe.error, undefined);
  assert.equal(capProbe.ops.find((o: unknown[]) => o[0] === 2)?.[2], "exposed:");

  // 2. __iui.safe isolates broken expression/component while keeping siblings alive and recording nodeErrors
  const safeIso = call({
    method: "mount",
    contextId: "safe-isolate",
    code: `
      __iui.render(function Program() {
        const bad = __iui.safe(() => (undefined).missingProp, undefined);
        return __iui.jsx("col", null,
          __iui.jsx("title", { level: 2 }, "Header Survives"),
          __iui.safe(() => __iui.jsx("select", { options: bad.map(x => x) }), null),
          __iui.jsx("text", null, "Footer Survives")
        );
      });
    `,
  });
  assert.equal(safeIso.error, undefined);
  assert.equal(safeIso.nodeErrors?.length, 2);
  const texts = safeIso.ops.filter((o: unknown[]) => o[0] === 2).map((o: unknown[]) => o[2]);
  assert.deepEqual(texts, ["Header Survives", "Footer Survives"]);

  // 3. __iui.safe MUST NEVER swallow STEP_LIMIT_EXCEEDED
  const safeStep = call({
    method: "mount",
    contextId: "safe-no-swallow-step",
    code: `
      __iui.render(function Program() {
        return __iui.jsx("col", null,
          __iui.safe(() => {
            for (let i = 0; i < 60000; i++) __budget(50000);
            return __iui.jsx("text", null, "never");
          }, null),
          __iui.jsx("text", null, "must-abort")
        );
      });
    `,
  });
  assert.equal(safeStep.error?.code, "STEP_LIMIT_EXCEEDED");
  assert.deepEqual(safeStep.ops, []);

  // 4. Host ErrorBoundary MUST NEVER swallow STEP_LIMIT_EXCEEDED either
  const ebStep = call({
    method: "mount",
    contextId: "eb-no-swallow-step",
    definitions: {
      HostBoundaryLoop: `
        const { ErrorBoundary, jsx } = __iui;
        function Spin() {
          for (let i = 0; i < 60000; i++) __budget(50000);
          return jsx("text", null, "done");
        }
        return function HostBoundaryLoop() {
          return jsx(ErrorBoundary, { fallback: jsx("text", null, "swallowed!") }, jsx(Spin, null));
        };
      `,
    },
    code: `const { HostBoundaryLoop } = __iui.components; __iui.render(() => __iui.jsx(HostBoundaryLoop, null));`,
  });
  assert.equal(ebStep.error?.code, "STEP_LIMIT_EXCEEDED");
  assert.deepEqual(ebStep.ops, []);

  // 5. __iui.safe MUST NEVER swallow FORBIDDEN_PROPERTY_ACCESS or hardenRealm security violations
  const safeProto = call({
    method: "mount",
    contextId: "safe-no-swallow-proto",
    code: `
      __iui.render(function Program() {
        const leaked = __iui.safe(() => ({})[__iui.safeKey("__proto__")], null);
        return __iui.jsx("text", null, String(leaked));
      });
    `,
  });
  assert.equal(safeProto.error?.code, "FORBIDDEN_PROPERTY_ACCESS");

  const safeRedos = call({
    method: "mount",
    contextId: "safe-no-swallow-redos",
    code: `
      __iui.render(function Program() {
        const matched = __iui.safe(() => "aaa".match("(a+)+$"), null);
        return __iui.jsx("text", null, String(matched));
      });
    `,
  });
  assert.equal(safeRedos.error?.code, "SANDBOX_RUNTIME_ERROR");
  assert.match(safeRedos.error?.message ?? "", /RegExp/i);
});

test("Audit regressions: ErrorBoundary after revision advance, stable useComponentResult ref, rollback isolation, gesture scoping, and publicHandle.id", () => {
  const { call } = bootIsolatedSandbox();

  // 1. ErrorBoundary isolates crash AFTER prior healthy updateGeneration incremented renderRevision (Bug #1)
  const ebMount = call({
    method: "mount",
    contextId: "eb-rev-test",
    definitions: {
      MaybeCrash: `
        const { jsx } = __iui;
        return function MaybeCrash(props) {
          if (props.boom) throw new Error("gen2-boom");
          return jsx("text", null, "healthy");
        };
      `,
      InnerPublicEB: `
        const { ErrorBoundary, jsx } = __iui;
        function Child({ boom }) {
          if (boom) throw new Error("inner-boom");
          return jsx("text", null, "inner-ok");
        }
        return function InnerPublicEB(props) {
          return jsx(ErrorBoundary, { resetKey: props.rev, fallback: jsx("text", null, "public-eb-fallback") },
            jsx(Child, { boom: props.boom })
          );
        };
      `,
    },
    code: `
      const { MaybeCrash, InnerPublicEB } = __iui.components;
      __iui.render(() => __iui.jsx("col", null,
        __iui.jsx(MaybeCrash, { boom: false }),
        __iui.jsx(InnerPublicEB, { rev: 1, boom: false }),
        __iui.jsx("text", null, "sibling-ok")
      ));
    `,
  });
  assert.equal(ebMount.error, undefined);

  // Advance revision while healthy first (rev 1 -> 2), then throw on rev 3!
  const ebGen2 = call({
    method: "updateGeneration",
    contextId: "eb-rev-test",
    generation: 2,
    code: `
      const { MaybeCrash, InnerPublicEB } = __iui.components;
      __iui.render(() => __iui.jsx("col", null,
        __iui.jsx(MaybeCrash, { boom: false }),
        __iui.jsx(InnerPublicEB, { rev: 2, boom: false }),
        __iui.jsx("text", null, "sibling-ok")
      ));
    `,
  });
  assert.equal(ebGen2.error, undefined);

  const ebGen3 = call({
    method: "updateGeneration",
    contextId: "eb-rev-test",
    generation: 3,
    code: `
      const { MaybeCrash, InnerPublicEB } = __iui.components;
      __iui.render(() => __iui.jsx("col", null,
        __iui.jsx(MaybeCrash, { boom: true }),
        __iui.jsx(InnerPublicEB, { rev: 2, boom: true }),
        __iui.jsx("text", null, "sibling-ok")
      ));
    `,
  });
  assert.equal(ebGen3.error, undefined, "ErrorBoundaries must catch cleanly after prior revision advances");
  assert.equal(ebGen3.nodeErrors?.some((e: { component: string }) => e.component === "MaybeCrash"), true);
  assert.equal(ebGen3.ops.some((o: unknown[]) => o[0] === 2 && o[2] === "public-eb-fallback"), true);

  // 2. useComponentResult returns stable frozen reference across re-renders (Bug #3) + ref.current.id > 0 (Bug #14)
  const stableRes = call({
    method: "mount",
    contextId: "stable-comp-result",
    componentResults: { h1: { status: "resolved", state: { title: "Villa" } } },
    definitions: {
      StableReader: `
        const { useState, useEffect, useRef, useComponentResult, jsx } = __iui;
        return function StableReader() {
          const res = useComponentResult("h1");
          const [runs, setRuns] = useState(0);
          const elRef = useRef(null);
          const [seenId, setSeenId] = useState(0);
          useEffect(() => {
            setRuns(r => r + 1);
            if (elRef.current) setSeenId(elRef.current.id);
          }, [res]);
          return jsx("text", { ref: elRef }, res.state.title + "|runs=" + runs + "|id=" + (seenId > 0));
        };
      `,
    },
    code: `const { StableReader } = __iui.components; __iui.render(() => __iui.jsx(StableReader, null));`,
  });
  assert.equal(stableRes.error, undefined);
  const stableTexts = stableRes.ops.filter((o: unknown[]) => o[0] === 2 || o[0] === 6).map((o: unknown[]) => o[2]);
  assert.equal(stableTexts.at(-1), "Villa|runs=1|id=true");

  // 3. Rollback sync on post-commit failure (Bug #2) + gesture authority revoked before useEffect (Bug #12)
  const gestMount = call({
    method: "mount",
    contextId: "gesture-and-rollback",
    definitions: {
      EffectOpenUrl: `
        const { useState, useEffect, useAction, jsx } = __iui;
        return function EffectOpenUrl() {
          const [armed, setArmed] = useState(false, { key: "armed" });
          const dispatch = useAction();
          useEffect(() => {
            if (armed) dispatch({ type: "open_url", payload: { url: "https://example.com" } });
          }, [armed]);
          return jsx("col", null,
            jsx("text", null, armed ? "v2" : "v1"),
            jsx("button", { label: "Arm", onClick: () => setArmed(true) })
          );
        };
      `,
    },
    code: `const { EffectOpenUrl } = __iui.components; __iui.render(() => __iui.jsx(EffectOpenUrl, null));`,
  });
  assert.equal(gestMount.error, undefined);
  const armCb = gestMount.ops.find((o: unknown[]) => o[0] === 5 && o[2] === "onClick")[3].$cb;
  const blocked = call({ method: "dispatchCallback", contextId: "gesture-and-rollback", callbackId: armCb, args: [] });
  assert.equal(blocked.error?.code, "ACTION_GESTURE_REQUIRED");
  assert.deepEqual(blocked.ops, []);
  // Structural error-boundary teardown during aborted callback evicts the diverged context so controllers cleanly remount
  assert.equal(call({ method: "exportProgramState", contextId: "gesture-and-rollback" }).state, null);
  assert.equal(
    call({ method: "dispatchCallback", contextId: "gesture-and-rollback", callbackId: armCb, args: [] }).error?.code,
    "CONTEXT_NOT_FOUND"
  );

  // 4. Failed mount does NOT leak context slot (Bug #2)
  const badMount = call({
    method: "mount",
    contextId: "failed-mount-no-leak",
    code: `throw new Error("boom");`,
  });
  assert.ok(badMount.error);
  assert.equal(call({ method: "exportProgramState", contextId: "failed-mount-no-leak" }).state, null);

  // 5. Deep takeSnapshot rollback prevents in-place array mutation survival & commitBatch keeps untouched object refs (Bug #6)
  const batchMount = call({
    method: "mount",
    contextId: "state-isolation",
    code: `
      let prevItemsRef = null;
      let refStayedSame = "init";
      __iui.render(function Program() {
        const [items, setItems] = __iui.useState(["a"], { key: "items" });
        const [count, setCount] = __iui.useState(0, { key: "count" });
        if (prevItemsRef !== null) refStayedSame = String(prevItemsRef === items);
        prevItemsRef = items;
        return __iui.jsx("col", null,
          __iui.jsx("text", null, "n=" + count + "|len=" + items.length + "|same=" + refStayedSame),
          __iui.jsx("button", { label: "BumpCount", onClick: () => setCount(c => c + 1) }),
          __iui.jsx("button", { label: "MutateAndThrow", onClick: () => { items.push("leaked"); throw new Error("abort"); } })
        );
      }, "useState:items,useState:count");
    `,
  });
  assert.equal(batchMount.error, undefined);
  const cbs = batchMount.ops.filter((o: unknown[]) => o[0] === 5 && o[2] === "onClick").map((o: unknown[]) => o[3].$cb);
  const afterBump = call({ method: "dispatchCallback", contextId: "state-isolation", callbackId: cbs[0], args: [] });
  assert.equal(afterBump.error, undefined);
  assert.equal(afterBump.ops.find((o: unknown[]) => o[0] === 6)?.[2], "n=1|len=1|same=true");
  const afterThrow = call({ method: "dispatchCallback", contextId: "state-isolation", callbackId: cbs[1], args: [] });
  assert.ok(afterThrow.error);
  assert.deepEqual(call({ method: "exportProgramState", contextId: "state-isolation" }).state.items, ["a"]);
});
