# OpenAI DIL 客户端源码证据汇编（上）：内核、状态、隔离与 `qS01` 协议

> **来源**：离线静态解包自 `ChatGPT.app`（`26.1218.102019`，Build `49173`）内 `webview.asar`。
> **保真原则**：以下全部代码片段均严格对照原始 rspack 模块 AST 原文摘录，保留原始模块 ID、函数/类名与变量名，仅作换行与缩进排版便于阅读，**零改写语义、零虚构逻辑**。返回主研究文档：[openai-dil-research.md](openai-dil-research.md)。

---

## A1. React 19 Reconciler HostConfig 与原子提交内核（`572478 / dzQo.js`）

> 对应文件：`webview/assets/async/572478.566e618484.js`（`sha256:9e39b6daaf0d8164`），`jKpG` 模块内嵌 `react-reconciler.production.js`（React `19.0.0`），`dzQo` 模块实现定制宿主与原子事务提交。

### A1.1 自定义 `react-reconciler` HostConfig（`ez`）与同步刷盘（`eD`）

```js
// 572478 / dzQo.js (L1154-1155)
let ex = {}, eR = {}, eC = 16,
  eP = "function" == typeof queueMicrotask
    ? queueMicrotask
    : e => { Promise.resolve().then(e); },
  ez = eE()({
    supportsMutation: !0,
    supportsPersistence: !1,
    supportsHydration: !1,
    isPrimaryRenderer: !1,
    supportsMicrotasks: !0,
    scheduleMicrotask: eP,
    scheduleTimeout: setTimeout,
    cancelTimeout: clearTimeout,
    noTimeout: -1,
    createInstance(e, t, r) {
      let n = eL(e, t),
        i = () => r.isComponentData?.(e) ?? !0;
      return {
        children: [],
        isComponentData: i,
        elementPropName: n,
        hidden: !1,
        key: ep(t),
        metadata: el.get(t),
        props: null == n ? q(t, r.registerCallback, i()) : {},
        registerCallback: r.registerCallback,
        type: e
      };
    },
    createTextInstance: e => ({ hidden: !1, text: e }),
    appendInitialChild(e, t) { V(e.children, t); },
    finalizeInitialChildren: () => !1,
    shouldSetTextContent: () => !1,
    getRootHostContext: () => eR,
    getChildHostContext: () => eR,
    getPublicInstance: e => e,
    prepareForCommit: () => null,
    resetAfterCommit(e) { e.onCommit(); },
    preparePortalMount() {},
    appendChild(e, t) { V(e.children, t); },
    appendChildToContainer(e, t) { V(e.children, t); },
    insertBefore(e, t, r) { Q(e.children, t, r); },
    insertInContainerBefore(e, t, r) { Q(e.children, t, r); },
    removeChild(e, t) { G(e.children, t); },
    removeChildFromContainer(e, t) { G(e.children, t); },
    clearContainer(e) { e.children = []; },
    resetTextContent(e) { e.children = []; },
    commitTextUpdate(e, t, r) { e.text = r; },
    commitUpdate(e, t, r, n) {
      let i = eL(t, n);
      e.type = t;
      e.elementPropName = i;
      e.key = ep(n);
      e.metadata = el.get(n);
      e.props = null == i ? q(n, e.registerCallback, e.isComponentData?.() ?? !0) : {};
    },
    hideInstance(e) { e.hidden = !0; },
    hideTextInstance(e) { e.hidden = !0; },
    unhideInstance(e) { e.hidden = !1; },
    unhideTextInstance(e, t) { e.hidden = !1, e.text = t; },
    NotPendingTransition: null,
    HostTransitionContext: n.createContext(null),
    setCurrentUpdatePriority(e) { eC = e; },
    getCurrentUpdatePriority: () => eC,
    resolveUpdatePriority: () => eC || 16,
    shouldAttemptEagerTransition: () => !1,
    maySuspendCommit: () => !1,
    preloadInstance: () => !0,
    waitForCommitToBeReady: () => null
  });

function eD() { ez.flushSyncWork?.(); }
```

### A1.2 执行器 `class ej`：双级 `DIL` 能力注入、离散回调刷盘与原子报错保树

```js
// 572478 / dzQo.js (L1206-1335 节选)
setCompiledDil = (e, t) => {
  let r = this.componentDataTags;
  t && (this.componentDataTags = t.componentDataTags);
  try {
    let o = !1, l = null,
      u = {
        ...this.runtimeExtensions,
        render: e => (
          l = n.createElement(this.RenderRoot, {
            value: e,
            initialElement: this.toReactNode(e),
            initialComponentDataTags: this.componentDataTags
          }),
          o = !0,
          e
        ),
        useDILMessenger: this.useDILMessenger,
        useAppData: this.dataStore.useAppData,
        useConstants: this.dataStore.useConstants,
        useTheme: this.dataStore.useTheme,
        useBreakpoint: this.dataStore.useBreakpoint,
        useIsMobile: this.dataStore.useIsMobile,
        useId: n.useId,
        useNow: this.useNow,
        // 根级模型代码强制剥离 widgetId；预置 dilComponents 保留完整 stateRuntime.useState
        useState: (e, t) => this.stateRuntime.useState(e, { key: t?.key, widgetId: void 0 }),
        useCallback: (e, t) => n.useCallback(e, this.evaluator.normalizeHookDeps(t)),
        useEffect: (e, t) => n.useEffect(e, this.evaluator.normalizeHookDeps(t)),
        useMemo: (e, t) => n.useMemo(e, this.evaluator.normalizeHookDeps(t)),
        useRef: e => this.evaluator.createHostRef(n.useRef(e))
      };
    // 1. 先以完整 DIL（冻结）求值预置组件表 dilComponents
    let d = Object.freeze({ ...u, useState: this.stateRuntime.useState }),
      f = this.evaluator.evaluate(c, { globals: { ...this.globals, DIL: d } });
    // 2. 再以根级 DIL 求值模型编译产物
    this.evaluator.evaluate(e, {
      globals: { ...this.globals, ...f, DIL: { ...u, useSpeechSynthesizer: this.rootSpeech } }
    });
    t && this.dataStore.setData(t);
    o ? this.updateContainer(l) : this.clearRenderedTree();
  } catch (e) {
    this.componentDataTags = r;
    this.setCallbackError(e);
  }
};

triggerCallback(e, t, r, n) {
  let i = this.callbacks.get(e);
  if (!i) {
    let e = Error("Unknown DIL callback reference");
    if (this.setCallbackError(e), r) throw e;
    return;
  }
  try {
    let e = ez.discreteUpdates(() => {
      this.dispatchingCallback = !0;
      try {
        return n ? ek.z(n.capability, () => i(...t), n.source) : i(...t);
      } finally {
        this.dispatchingCallback = !1;
      }
    });
    if (e && "function" == typeof e.then) {
      let t = Promise.resolve(e).then(
        e => (eD(), e),
        e => { if (this.setCallbackError(e), r) throw e; }
      );
      return r || t.catch(this.setCallbackError), eD(), r ? t : void 0;
    }
    return eD(), e;
  } catch (e) {
    if (this.setCallbackError(e), r) throw e;
  }
}

updateContainer(e) {
  this.isUpdatingContainer = !0;
  this.pendingContainerError = eO;
  this.pendingContainerTree = eN;
  this.pendingRenderedElement = e;
  try {
    let t = n.isValidElement(e) && e.type === this.RenderRoot ? e.props.initialElement : e;
    if (ez.updateContainerSync) {
      ez.updateContainerSync(this.stateRuntime.wrap(e, { root: t }), this.root, null, null);
      eD();
    } else {
      ez.updateContainer(this.stateRuntime.wrap(e, { root: t }), this.root, null, null);
    }
  } catch (e) {
    this.pendingContainerError = e;
  } finally {
    this.isUpdatingContainer = !1;
  }
  let t = this.pendingContainerError, r = this.pendingContainerTree;
  this.pendingContainerError = eO;
  this.pendingContainerTree = eN;
  // 报错时恢复旧 renderedElement，不破坏 snapshot.tree（Stale-While-Error 根源）
  if (t !== eO) {
    this.pendingRenderedElement = this.renderedElement;
    this.pruneCallbacks(this.snapshot.tree);
    this.setCallbackError(t);
  } else if ("symbol" != typeof r) {
    this.commitContainerTree(r);
  } else {
    this.renderedElement = this.pendingRenderedElement;
  }
}

commitContainerTree(e) {
  this.renderedElement = this.pendingRenderedElement;
  this.pruneCallbacks(e);
  this.snapshot = { error: null, tree: e, version: this.snapshot.version + 1 };
  this.emit();
  this.stateRuntime.commitStateSnapshot();
}
```

---

## A2. `DIL.useState` 命名状态运行时与 `oD6d` 8KB 安全校验（`572478 / dzQo.js & oD6d.js`）

### A2.1 状态运行时 `function m`：命名键、重名碰撞消歧（`key:2`）与外部修订同步

```js
// 572478 / dzQo.js (L79-129)
let p = n.createContext(void 0);
function m(e, t, r) {
  let i, s, a;
  if (e) try {
    let n = e.getItem(t);
    null !== n && (i = h.L(JSON.parse(n), r) ?? void 0);
  } catch {}
  let o = { revision: 0, state: i }, l = !1, u = new Map, c = new Map, d = 0;
  return {
    commitStateSnapshot() {
      if (l && o.state && e && (l = !1, void 0 === r || !1 !== e.persistInitialWidgetState))
        try { e.setItem(t, o.state.serialized); } catch {}
    },
    setStateSnapshot(t) {
      if (!e) return !1;
      let n = void 0 === t ? void 0 : h.L(t, r);
      return null !== n && n?.serialized !== o.state?.serialized
        && (o = { revision: o.revision + 1, state: n }, !0);
    },
    useState: e ? (i, a) => {
      let f = n.useContext(p), m = o;
      if (void 0 === f) throw Error("DIL state is not available outside its runner");
      let g = n.useId(), y = a?.key;
      if (void 0 !== y && ("string" != typeof y || 0 === y.length))
        throw Error("DIL state keys must be nonempty strings");
      let b = s?.nextStateSlot;
      s && (s.nextStateSlot += 1);
      let v = s ? `${y ?? b}\0${typeof s.key}:${String(s.key)}` : g,
        S = u.get(v);
      if (void 0 === S) {
        if (void 0 === y) {
          do S = String(d), d += 1; while (c.has(S));
        } else {
          // 同名 key 冲突自动消歧为 key:2, key:3 ...
          S = y;
          let e = s?.siblingOrdinal ?? 1;
          for (e > 1 && (S = `${y}:${e}`); c.has(S);) e += 1, S = `${y}:${e}`;
        }
        u.set(v, S);
        c.set(S, v);
      }
      let w = void 0 !== s;
      n.useLayoutEffect(() => {
        if (void 0 !== S && !w)
          return () => { c.get(S) === v && c.delete(S), u.delete(v); };
      }, [w, v, S]);
      let k = n.useRef(void 0),
        [I, E] = n.useState(() => {
          let t = "function" == typeof i ? i() : i;
          k.current = { value: t };
          let n = void 0 !== S && void 0 !== o.state && Object.prototype.hasOwnProperty.call(o.state.state, S)
            ? o.state.state[S] : t;
          if (void 0 !== S && e && !Object.prototype.hasOwnProperty.call(o.state?.state ?? {}, S)) {
            let e = h.L({ ...o.state?.state, [S]: n }, r);
            e && (o = { ...o, state: e }, l = !0);
          }
          return n;
        }),
        x = n.useRef(I),
        R = n.useRef(m.revision);
      // 外部 setStateSnapshot 触发修订号变化时，原地回填状态
      if (R.current !== m.revision && (R.current = m.revision, void 0 !== S)) {
        let e = void 0 !== m.state && Object.prototype.hasOwnProperty.call(m.state.state, S)
          ? m.state.state[S] : k.current?.value;
        Object.is(x.current, e) || (x.current = e, E(e));
      }
      return [I, n.useCallback(n => {
        let i = "function" == typeof n ? n(x.current) : n;
        if (Object.is(x.current, i) || (x.current = i, E(i), void 0 === S || !e)) return;
        let s = o.state?.state ?? {}, a = h.L({ ...s, [S]: i }, r);
        if (!a) {
          if (!Object.prototype.hasOwnProperty.call(s, S)) return;
          let e = { ...s };
          if (delete e[S], !(a = h.L(e, r))) return;
        }
        if (a.serialized !== o.state?.serialized) {
          o = { ...o, state: a };
          try { e.setItem(t, a.serialized); } catch {}
        }
      }, [e, S])];
    } : n.useState,
    withComponentIdentity(e, t, r) {
      let n = s;
      s = { key: e, nextStateSlot: 0, siblingOrdinal: t };
      try { return r(); } finally { s = n; }
    },
    wrap(e, t) {
      let r = t ? t.root : e,
        i = n.isValidElement(r) ? { key: r.key, type: r.type } : void 0;
      if (void 0 !== a && (void 0 === i || a.key !== i.key || a.type !== i.type)) {
        u.clear(), c.clear(), d = 0;
      }
      return a = i, n.createElement(n.Fragment, null, e);
    }
  };
}
```

### A2.2 状态配额与安全校验器（`572478 / oD6d.js` 完整 54 行原文）

```js
// 572478 / oD6d.js (完整模块)
oD6d(e, t, r) {
  let n = "dil:widget-states";
  function i(e, t) {
    try {
      if (!o(e) || !s(e, 0, new WeakSet, { entries: 0, maxEntries: void 0 === t ? 128 : 512 }))
        return null;
      let r = JSON.stringify(e);
      if (new TextEncoder().encode(r).byteLength > 8192) return null;
      let n = JSON.parse(r);
      return o(n) ? { serialized: r, state: n } : null;
    } catch { return null; }
  }
  function s(e, t, r, n) {
    if (t > 8) return !1;
    if (null === e || "boolean" == typeof e) return !0;
    if ("string" == typeof e) return !l(e);
    if ("number" == typeof e) return Number.isFinite(e);
    if ("object" != typeof e || r.has(e)) return !1;
    r.add(e);
    try {
      if (Array.isArray(e)) {
        // 严禁稀疏数组与扩充属性，且数组元素数计入 maxEntries
        if (Object.getPrototypeOf(e) !== Array.prototype
          || e.length > n.maxEntries - n.entries
          || Reflect.ownKeys(e).length !== e.length + 1)
          return !1;
        for (let i = 0; i < e.length; i += 1)
          if (!a(e, String(i), t, r, n)) return !1;
        return !0;
      }
      if (!o(e)) return !1;
      for (let i of Reflect.ownKeys(e))
        if ("string" != typeof i || l(i) || !a(e, i, t, r, n)) return !1;
      return !0;
    } finally { r.delete(e); }
  }
  function a(e, t, r, n, i) {
    let a = Object.getOwnPropertyDescriptor(e, t);
    return !!a && !!a.enumerable && "value" in a
      && (i.entries += 1, i.entries <= i.maxEntries && s(a.value, r + 1, n, i));
  }
  function o(e) {
    if (null == e || "object" != typeof e || Array.isArray(e)) return !1;
    let t = Object.getPrototypeOf(e);
    return t === Object.prototype || null === t;
  }
  function l(e) {
    for (let t = 0; t < e.length; t += 1) {
      let r = e.charCodeAt(t);
      if (r < 55296 || r > 57343) continue;
      if (r > 56319) return !0;
      let n = e.charCodeAt(t + 1);
      if (!(n >= 56320 && n <= 57343)) return !0;
      t += 1;
    }
    return !1;
  }
  r.d(t, {}, {
    I: "dil:state",
    L: i,
    d: function (e) {
      try {
        let t = JSON.parse(e?.getItem(n) ?? "{}");
        if (!o(t)) return {};
        return Object.fromEntries(
          Object.entries(t).flatMap(([e, t]) => { let r = i(t, e); return r ? [[e, r.state]] : []; })
        );
      } catch { return {}; }
    },
    k: e => `dil:widget-state:${e}`,
    y: n
  });
}
```

---

## A3. `DataStore` 选择器订阅与 `TimeStore`（`572478 / dzQo.js`）

```js
// 572478 / dzQo.js (L44-72) — DataStore + 浅比较防抖
class u {
  data;
  listeners = new Set;
  constructor(e) {
    this.data = { appData: {}, constants: {}, theme: "light", activeBreakpoints: [], isMobile: !1, ...e };
  }
  useComponentDataTags = () => this.useData(e => e.componentDataTags);
  useAppData = e => this.useData(t => e ? e(t.appData) : t.appData);
  useConstants = e => this.useData(t => e ? e(t.constants) : t.constants);
  useTheme = () => { let e = this.useData(e => e.theme); return { isDark: "dark" === e, isLight: "light" === e, theme: e }; };
  useBreakpoint = e => this.useData(t => t.activeBreakpoints.includes(e));
  useIsMobile = () => this.useData(e => !0 === e.isMobile);
  useData = e => {
    let t = n.useMemo(() => {
      let t, r, n = !1;
      return () => {
        let i = this.getSnapshot();
        return n && Object.is(t, i) ? r : (n = !0, t = i, r = e ? e(i) : i);
      };
    }, [e]);
    return n.useSyncExternalStore(this.subscribe, t, t);
  };
  getSnapshot = () => this.data;
  setData(e) {
    if (this.data.componentDataTags === e.componentDataTags
      && c(this.data.appData, e.appData)
      && c(this.data.constants, e.constants)
      && c(this.data.activeBreakpoints, e.activeBreakpoints)
      && this.data.theme === e.theme
      && (this.data.isMobile ?? !1) === (e.isMobile ?? !1))
      return !1;
    for (let t of (this.data = e, this.listeners)) t();
    return !0;
  }
  subscribe = e => (this.listeners.add(e), () => { this.listeners.delete(e); });
}
function c(e, t) {
  if (Object.is(e, t)) return !0;
  if (Array.isArray(e) && Array.isArray(t)) {
    if (e.length !== t.length) return !1;
    for (let r = 0; r < e.length; r++) if (!Object.is(e[r], t[r])) return !1;
    return !0;
  }
  let r = Object.keys(e), n = Object.keys(t);
  if (r.length !== n.length) return !1;
  for (let n of r) if (!Object.hasOwn(t, n) || !Object.is(e[n], t[n])) return !1;
  return !0;
}

// 572478 / dzQo.js (L1139-1153 & L1281-1284) — 共享时钟 TimeStore 与 useNow
class ew {
  disposed = !1;
  intervals = new Map;
  now = Date.now();
  getSnapshot = () => this.now;
  subscribe = (e, t = 1e3) => {
    if (this.disposed) return () => {};
    let r = () => e(), n = this.intervals.get(t);
    if (!n) {
      let e = new Set;
      this.now = Date.now();
      n = { handle: ev(() => { for (let t of (this.now = Date.now(), e)) t(); }, t), listeners: e };
      this.intervals.set(t, n);
    }
    let { handle: i, listeners: s } = n;
    return s.add(r), () => { s.delete(r) && 0 === s.size && (eS(i), this.intervals.delete(t)); };
  };
  dispose() {
    for (let { handle: e, listeners: t } of (this.disposed = !0, this.intervals.values()))
      t.clear(), eS(e);
    this.intervals.clear();
  }
}
// useNow = (enabled = true, intervalMs = 1000) => ... Math.max(50, intervalMs)
```

---

## A4. 沙箱 Realm 加固、55 白名单作用域与跨 Realm 膜（`572478 / dzQo.js`）

```js
// 572478 / dzQo.js (L619) — 55 个纯 ES 白名单内建全局
let j = [
  "AggregateError", "Array", "ArrayBuffer", "Atomics", "BigInt",
  "BigInt64Array", "BigUint64Array", "Boolean", "DataView", "Date",
  "Error", "EvalError", "FinalizationRegistry", "Float32Array", "Float64Array",
  "Infinity", "Int16Array", "Int32Array", "Int8Array", "Intl",
  "Iterator", "JSON", "Map", "Math", "NaN", "Number", "Object",
  "Promise", "Proxy", "RangeError", "ReferenceError", "Reflect",
  "RegExp", "Set", "String", "Symbol", "SyntaxError", "TypeError",
  "URIError", "Uint16Array", "Uint32Array", "Uint8Array", "Uint8ClampedArray",
  "WeakMap", "WeakRef", "WeakSet",
  "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent",
  "isFinite", "isNaN", "parseFloat", "parseInt", "undefined"
];

// 572478 / dzQo.js (L779-798) — 只读白名单 Proxy + with(scope) 执行隔离
evaluate = (e, t = {}) => {
  this.assertAlive();
  let r = this.createAllowedGlobals(t.globals ?? {}, e),
    n = new Proxy(Object.create(null), {
      defineProperty: () => { throw this.createRealmError("Error", "DIL global scope is read-only"); },
      deleteProperty: () => { throw this.createRealmError("Error", "DIL global scope is read-only"); },
      get: (e, t) => {
        if (t !== Symbol.unscopables && "string" == typeof t) {
          if (r.has(t)) return r.get(t);
          throw this.createRealmError("Error", `DIL global "${t}" is not available`);
        }
      },
      getOwnPropertyDescriptor: (e, t) => {
        if ("string" == typeof t && r.has(t))
          return { configurable: !0, enumerable: !0, value: r.get(t) };
      },
      has: () => !0,
      ownKeys: () => [...r.keys()],
      set: () => { throw this.createRealmError("Error", "DIL global scope is read-only"); }
    }),
    i = this.runRealmScript(`
      __record.result = function(scope) {
        with (scope) {
          return (function() {
            "use strict";
            ${e}
          }).call(this);
        }
      };
    `, "oai-dil-sandbox.js");
  try { return this.toHost(i.call(this.sandboxThis, n)); }
  catch (e) { throw this.toHostError(e); }
};

// 572478 / dzQo.js (L882-985) — hardenRealm() 完整内联脚本（零删节）
const blockedDynamicCode = function blockedDynamicCode() {
  throw new Error("DIL policy blocked dynamic code evaluation");
};
const constructors = [
  Function,
  (async function () {}).constructor,
  (function* () {}).constructor,
  (async function* () {}).constructor,
];
for (const Constructor of constructors) {
  try {
    Object.defineProperty(Constructor.prototype, "constructor", {
      configurable: false, enumerable: false, value: blockedDynamicCode, writable: false,
    });
  } catch {}
  try { Object.freeze(Constructor); Object.freeze(Constructor.prototype); } catch {}
}
const objectsToFreeze = [
  Object, Object.prototype, Function, Function.prototype, Array, Array.prototype,
  Promise, Promise.prototype, AggregateError, AggregateError.prototype,
  Error, Error.prototype, EvalError, EvalError.prototype, RangeError, RangeError.prototype,
  ReferenceError, ReferenceError.prototype, SyntaxError, SyntaxError.prototype,
  TypeError, TypeError.prototype, URIError, URIError.prototype,
  Boolean, Boolean.prototype, Number, Number.prototype, BigInt, BigInt.prototype,
  String, String.prototype, Symbol, Symbol.prototype, Date, Date.prototype,
  RegExp, RegExp.prototype, Map, Map.prototype, Set, Set.prototype,
  WeakMap, WeakMap.prototype, WeakSet, WeakSet.prototype,
  ArrayBuffer, ArrayBuffer.prototype, DataView, DataView.prototype,
  Int8Array, Int8Array.prototype, Uint8Array, Uint8Array.prototype,
  Uint8ClampedArray, Uint8ClampedArray.prototype, Int16Array, Int16Array.prototype,
  Uint16Array, Uint16Array.prototype, Int32Array, Int32Array.prototype,
  Uint32Array, Uint32Array.prototype, Float32Array, Float32Array.prototype,
  Float64Array, Float64Array.prototype, BigInt64Array, BigInt64Array.prototype,
  BigUint64Array, BigUint64Array.prototype,
  Reflect, JSON, Math, Atomics, Intl, Proxy,
];
for (const value of objectsToFreeze) {
  try { Object.freeze(value); } catch {}
}

// 572478 / dzQo.js (L1057-1062) — 跨 Realm 膜禁 accessor 与非纯对象
function U(e) {
  return Object.entries(Object.getOwnPropertyDescriptors(e))
    .filter(([, e]) => e.enumerable)
    .map(([e, t]) => {
      if (!("value" in t)) throw Error("DIL cannot pass accessor properties across realms");
      return [e, t.value];
    });
}
function H(e) {
  let t = Object.getPrototypeOf(e);
  return null === t || null === Object.getPrototypeOf(t);
}
```

---

## A5. `qS01` 二进制虚拟树协议与宿主回放器（`572478 / qS01.js & dzQo.js`）

```js
// 572478 / qS01.js (完整核心解码器)
class s {
  constructor(e, t, r) {
    this.encoded = e; this.consumer = t; this.valueResolver = r; this.offset = 0;
    let n = e.descriptorSize;
    if (!Number.isInteger(n) || n < 0 || n > e.descriptor.byteLength || n % 4 != 0)
      throw Error("Invalid DIL render operations descriptor size.");
    this.view = new DataView(e.descriptor, 0, n);
  }
  apply() {
    for (; this.offset < this.view.byteLength;) {
      let e = this.readUint32();
      switch (e) {
        case 1: this.consumer.onElementNodeCreated(this.readUint32(), this.readUint32()); break;
        case 2: this.consumer.onTextNodeCreated(this.readUint32(), this.readString()); break;
        case 3: this.consumer.onNodeDestroyed(this.readUint32()); break;
        case 4: this.consumer.onNodeMoved(this.readUint32(), this.readUint32(), this.readUint32()); break;
        case 5: this.consumer.onNodePropChanged(this.readUint32(), this.readString(), this.readValue()); break;
        case 6: this.consumer.onTextNodeChanged(this.readUint32(), this.readString()); break;
        case 7: {
          let id = this.readUint32(), val = this.readValue();
          this.consumer.onNodeOpaqueChildrenChanged(id, val);
          break;
        }
        case 8: {
          let id = this.readUint32(), ids = this.readValue();
          if (void 0 !== ids && !(Array.isArray(ids) && ids.every(x => "string" == typeof x)))
            throw Error("Invalid DIL render operation authored IDs.");
          this.consumer.onNodeAuthoredIdsChanged?.(id, ids);
          break;
        }
        default: throw Error(`Unknown DIL render operation kind ${e}.`);
      }
    }
  }
  readValue() {
    let e = this.readUint32();
    switch (e) {
      case 0: return;
      case 1: return null;
      case 2: return !1;
      case 3: return !0;
      case 4: return this.readFloat64();
      case 5: return this.readString();
      case 6: { let n = this.readUint32(), a = []; for (let i = 0; i < n; i++) a.push(this.readValue()); return a; }
      case 7: { let n = this.readUint32(), o = {}; for (let i = 0; i < n; i++) o[this.readString()] = this.readValue(); return o; }
      case 8: return this.valueResolver.resolveFunction(this.readUint32());
      case 9: return n.S(this.valueResolver.resolveType(this.readUint32()), this.readValue(), this.readValue());
      case 10: return n.S(i.t, void 0, this.readValue());
      case 11: return this.readAttached();
      case 12: return this.valueResolver.resolveHtmlViewMessenger(this.readString());
      default: throw Error(`Unknown DIL render value kind ${e}.`);
    }
  }
  readUint32() { let v = this.view.getUint32(this.offset, !0); return this.offset += 4, v; }
  readFloat64() { let v = this.view.getFloat64(this.offset, !0); return this.offset += 8, v; }
}

// 572478 / dzQo.js (L1389-1431) — Web 宿主二进制树增量回放器 class eQ（原文）
class eQ {
  children = [];
  callbackIds = new WeakMap;
  callbacks = new Map;
  nodes = new Map;
  parents = new Map;
  propValues = new WeakMap;
  privatePropValues = new WeakMap;
  types = [];
  apply(e) {
    return this.types = e.types, eV.k(e, this, {
      resolveFunction: e => {
        let t = this.callbacks.get(e);
        return t || (t = () => void 0, this.callbacks.set(e, t), this.callbackIds.set(t, new d(e))), t;
      },
      resolveHtmlViewMessenger: e => ({ __dilMessenger: "html-view", channelId: e, commands: {}, onEvent: null }),
      resolveType: e => {
        let t = this.types[e - 1];
        if (!t) throw Error(`Unknown DIL element type ${e}`);
        return t;
      }
    }), J(this.children);
  }
  reset() { this.children.length = 0, this.callbacks.clear(), this.nodes.clear(), this.parents.clear(); }
  hasCallback(e) { let t = this.callbacks.get(e.id); return void 0 !== t && this.callbackIds.get(t) === e; }
  onElementNodeCreated(e, t) {
    let r = this.types[t - 1];
    if (!r) throw Error(`Unknown DIL element type ${t}`);
    this.nodes.set(e, {
      children: [], elementPropName: null, hidden: !1, key: e, props: {},
      registerCallback: this.registerCallback, type: r
    });
  }
  onTextNodeCreated(e, t) { this.nodes.set(e, { hidden: !1, text: t }); }
  onNodeDestroyed(e) {
    let t = this.nodes.get(e);
    if (!t) return;
    let r = this.childrenFor(this.parents.get(e) ?? 0), n = r?.indexOf(t) ?? -1;
    -1 !== n && r?.splice(n, 1), this.nodes.delete(e), this.parents.delete(e);
  }
  onNodeMoved(e, t, r) {
    let n = this.nodes.get(e), i = this.childrenFor(t);
    if (!n || !i) throw Error(`Cannot move DIL node ${e} into parent ${t}`);
    let s = this.parents.get(e);
    if (void 0 !== s) {
      let e = this.childrenFor(s), t = e?.indexOf(n) ?? -1;
      -1 !== t && e?.splice(t, 1);
    }
    i.splice(r, 0, n), this.parents.set(e, t);
  }
  onNodePropChanged(e, t, r) {
    let n = this.nodes.get(e);
    if (!n || "text" in n) return;
    let i = this.propValues.get(n) ?? n.props;
    if (this.propValues.set(n, i), "__oaiDilWebElementProps" === t && Array.isArray(r)) {
      let e = new Set(r), t = this.privatePropValues.get(n) ?? {};
      n.metadata = en(Object.fromEntries(et.filter(r => e.has(r) && Object.hasOwn(t, r)).map(e => [e, t[e]])));
      n.props = Object.fromEntries(Object.entries(i).filter(([e]) => r.includes(e)));
      return;
    }
    if (et.includes(t)) {
      let e = this.privatePropValues.get(n) ?? {};
      e[t] = r, this.privatePropValues.set(n, e), n.metadata = en(e);
      return;
    }
    if (n.type === eq.M && t === eq.g) { n.elementPropName = "string" == typeof r ? r : null; return; }
    let s = q({ [t]: r }, this.registerCallback)[t];
    i[t] = s, n.props[t] = s;
  }
  onNodeOpaqueChildrenChanged() {}
  onTextNodeChanged(e, t) { let r = this.nodes.get(e); r && "text" in r && (r.text = t); }
  childrenFor(e) { if (0 === e) return this.children; let t = this.nodes.get(e); return !t || "text" in t ? void 0 : t.children; }
  registerCallback = e => { let t = this.callbackIds.get(e); if (!t) throw Error("Unknown DIL sandbox callback"); return t; };
}
```

---

## A6. 遗留 Signals 兼容桥 `createSignalModule` 与常量表互证（`572478 / dzQo.js` & `197755`）

```js
// 572478 / dzQo.js (L397 & L507-550) — 仅在源码含 __dil.createSignalModule( 时按需注入（原文）
function _(e) { return e.includes("__dil.createSignalModule("); }
// createSignalModule 返回的 useModule 原文：
return function useModule(DIL, createBindings, action, htmlVersion) {
  // Streaming can introduce any binding later. Keep the hooks in stable
  // order across updates and only persist the exported values.
  const snapshot = { theme: DIL.useTheme() };
  for (const name of ["xs", "sm", "md", "lg", "xl", "2xl"]) {
    snapshot["breakpoint:" + name] = DIL.useBreakpoint(name);
  }
  const [saved, save] = DIL.useState({}, { key: "mdx-signals" });
  const id = DIL.useId();
  const tools = DIL.useAppData(data => data.opGenui?.inlineTools);
  const allowed = action ? Object.keys(tools ?? {}).filter(name => tools[name] === "auto_callable").sort() : [];
  const getSession = DIL.useMemo(() => {
    const core = /* @preact/signals-core 1.13.0 */ ...;
    const session = { core };
    if (allowed.length) {
      session.runAction = (name, args) => {
        if (!allowed.includes(name)) throw new Error("Automatic source unavailable");
        return session.action(name, args);
      };
      session.resources = createResourceRuntime({
        core, runAction: session.runAction,
        invalidate: () => save(previous => ({ ...previous })),
      });
    }
    return () => session;
  }, [JSON.stringify(allowed)]);
  const session = getSession();
  session.action = action;
  session.resources?.beginRender();
  DIL.useEffect(() => session.resources?.dispose, [getSession]);
  const getModule = DIL.useMemo(() => {
    const current = initialize(save, snapshot, id, session, createBindings, htmlVersion);
    return () => current;
  }, [useModule, getSession, htmlVersion]);
  const current = getModule();
  current.sync(saved, snapshot);
  DIL.useEffect(() => current.cleanup, [current.cleanup]);
  return htmlVersion ? current : current.bindings;
};

// 197755.8a9008156f.js — 印证服务端产物使用 DIL.useConstants() 常量表（原文）
e = e.replace(
  "const __dilConstants=DIL.useConstants();",
  "const __dilConstants=DIL.useConstants();const __dilPageImages=DIL.useAppData(data=>data.pageImageProps??{});"
);
```
