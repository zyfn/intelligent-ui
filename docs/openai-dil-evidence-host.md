# OpenAI DIL 客户端源码证据汇编（下）：宿主渲染、交互门控与 Valdi 调度

> **来源**：离线静态解包自 `ChatGPT.app`（`26.1218.102019`，Build `49173`）内 `webview.asar`。
> **保真原则**：全部代码片段均严格对照原始 rspack 模块 AST 原文摘录，保留原始模块 ID、类/函数与变量结构，仅作换行缩进以便阅读。返回主研究文档：[openai-dil-research.md](openai-dil-research.md)。

---

## B1. 一次性用户交互能力令牌与捕获签发（`780372 / jxgo.js` & `456825 / FUwc.js`）

> 证明 OpenAI 如何杜绝“非用户手势触发敏感动作”与“单次点击弹窗轰炸”：签发校验 `isTrusted && navigator.userActivation.isActive`，消费时一次即失效（`consumed = true`）。

### B1.1 交互能力令牌模块（`780372 / jxgo.js` 完整 11 行原文）

```js
// 780372 / jxgo.js (完整模块)
jxgo(e, r, t) {
  let s, o = Symbol("DilInteractionCapability"), i = new WeakMap, n = null;
  t.d(r, {}, {
    // B: 是否已被消费
    B: function (e) { return i.get(e)?.consumed === !0; },
    // O: 吊销/删除令牌
    O: function (e) { i.delete(e); },
    // U: 一次性消费令牌（首次返回 true 并置 consumed=true，二次调用必返 false）
    U: function () {
      if (null == n) return !1;
      let e = i.get(n);
      return !!e && !e.consumed && (e.consumed = !0, !0);
    },
    // t: 仅在可信浏览器事件且处于用户激活窗口时签发不可伪造令牌
    t: function (e) {
      if (e.isTrusted && "u" > typeof navigator && navigator.userActivation?.isActive === !0) {
        let e = Object.freeze({ [o]: !0 });
        return i.set(e, { consumed: !1 }), e;
      }
    },
    // v: 读取当前交互来源节点
    v: function () { return n && i.has(n) ? s : void 0; },
    // y: 读取当前激活令牌
    y: function () { return n; },
    // z: 在受控作用域内绑定当前令牌执行回调
    z: function (e, r, t) {
      if (!i.has(e)) return r();
      let o = n, a = s;
      n = e; s = t;
      try { return r(); }
      finally { n = o; s = a; }
    }
  });
}
```

### B1.2 Web 宿主捕获阶段签发与被动回调剔除（`456825 / FUwc.js`）

```js
// 456825 / FUwc.js (L131-145) — 根容器 onClickCapture / onKeyDownCapture / onPointerUpCapture
let v = (0, h.useCallback)(e => {
  if (i.getNodeAccessories && e.target instanceof Element && e.target.closest("[data-dil-host-accessory]"))
    return;
  let t = e.nativeEvent, n = u.t(t); // 校验 isTrusted + navigator.userActivation.isActive
  if (!n) return;
  let r = b.current,
    a = r?.target === t.target
      || r?.target instanceof Node && t.target instanceof Node
        && (r.target.contains(t.target) || t.target.contains(r.target)),
    o = "click" === t.type && r && a,
    l = o ? r.interaction : { capability: n, claimed: !1 };
  if (o) {
    u.O(n), clearTimeout(r.timeout), b.current = null;
  } else if ("pointerup" === t.type) {
    r && (clearTimeout(r.timeout), r.interaction.claimed || u.O(r.interaction.capability));
    let e = {
      interaction: l,
      target: t.target,
      timeout: setTimeout(() => {
        b.current === e && (b.current = null);
        l.claimed || u.O(l.capability);
      }, 0)
    };
    b.current = e;
  }
  T.o(l.capability, t.target);
  g.current = l;
  setTimeout(() => {
    g.current === l && (g.current = null);
    l.claimed || b.current?.interaction === l || u.O(l.capability);
  }, 0);
}, [i.getNodeAccessories]);

// 456825 / FUwc.js (L184-187) — 被动生命周期回调显式不授予交互能力令牌
let d = "onVisible" === r
  || "onViewportImpression" === r
  || "onLoad" === r
  || "onError" === r
  || "onResultsAnimationChange" === r
  ? void 0
  : i.getInteractionCapability();
return d
  ? i.runner.triggerWithInteraction(t, { capability: d, source: n }, a, ...s)
  : a ? i.runner.triggerWithError(t, ...s) : i.runner.trigger(t, ...s);
```

---

## B2. Web 宿主 `hasPendingEvent` 乐观输入门控（`612470 / Oiso.js` & `Slider`/`Textarea`）

> 证明 OpenAI 如何在异步 Worker 往返期间彻底消除 Web 端滑块回弹与输入框跳光标，以及精确的容器响应式断点阈值。

```js
// 612470 / Oiso.js (L41-64) — 修订号门控 eventStore (M) 与消费 Hook (q)
function M() {
  let e = new Map, t = new Map, n = new Map,
    r = e => { for (let t of n.get(e) ?? []) t(); };
  return {
    begin(e) {
      let n = (t.get(e) ?? 0) + 1;
      return t.set(e, n), r(e), { revision: n, sourceId: e };
    },
    complete({ revision: t, sourceId: a }) {
      !n.has(a) || t <= (e.get(a) ?? 0) || (e.set(a, t), r(a));
    },
    hasPendingEvent: n => (e.get(n) ?? 0) < (t.get(n) ?? 0),
    subscribe(r, a) {
      let l = n.get(r) ?? new Set;
      return l.add(a), n.set(r, l), () => {
        l.delete(a), 0 === l.size && (n.delete(r), e.delete(r), t.delete(r));
      };
    }
  };
}
function q(e, t) {
  let n = (0, r.useContext)(k),
    a = (0, r.useCallback)(e => n?.subscribe(t, e) ?? (() => void 0), [t, n]),
    l = (0, r.useCallback)(() => n?.hasPendingEvent(t) ?? !1, [t, n]);
  return {
    dispatch: (...r) => { let a = e?.[x]; a && n ? a(n.begin(t), ...r) : e?.(...r); },
    hasPendingEvent: (0, r.useSyncExternalStore)(a, l, l)
  };
}

// 456825 / FUwc.js (L188-192) — 宿主回调包装器在异步 Promise settle 后调用 eventStore.complete
return I.Z(I.M(a, (e, ...t) => {
  let n;
  try { n = a(...t); }
  catch (t) { throw i.eventStore.complete(e), t; }
  return Promise.resolve(n).then(
    () => i.eventStore.complete(e),
    () => i.eventStore.complete(e)
  ), n;
}), ...);

// 612470 / SVen.js (Slider 原文：y=受控 value，j=本地 state，z=(null!=y)，M=hasPendingEvent，T=dispatch)
let [j, L] = (0, o.useState)(() => { var t; return c(e ?? (t = N) + (R - t) / 2, { max: R, min: N }); }),
  z = null != y,
  { dispatch: T, hasPendingEvent: M } = i.$(v, C),
  P = c(z && !M ? y : j, { max: R, min: N });
// onValueChange:
onValueChange: e => { let t; L(t = c(e[0], { max: R, min: N })), T(t); }

// 612470 / us5h.js (Textarea 原文：x=受控 value，N=本地 state，j=hasPendingEvent，R=dispatch)
let [N, S] = (0, l.useState)(n),
  { dispatch: R, hasPendingEvent: j } = i.$(m, k),
  L = null == x || j ? N : x;
// onChange:
onChange: e => { var t; T.current = !1, S(t = e.currentTarget.value), R(t); }

// 612470 / ICLL.js — 容器响应式断点阈值（完整原文）
let a = Object.entries({ xs: 380, sm: 576, md: 768, lg: 1024, xl: 1280, "2xl": 1536 }),
  l = e => {
    if (null == e) return [];
    let t = Math.round(e);
    return a.filter(([, e]) => t >= e).map(([e]) => e);
  };
```

---

## B3. Valdi 单例 `DILSandboxWorker` 调度、合帧与局部熔断重放（`594327 / OcZs.js`）

> 对应文件：`webview/assets/async/594327.5bbd5e225e.js`（`sha256:dd48a8ea0073189d`），展示移动端单例 Worker 的队列合帧、后台态暂停看门狗、单次交互消费、超时局部熔断 + 其余健康上下文无损重放，以及对服务端 `recoveryDiagnostics` 的直接消费。

```js
// 594327 / OcZs.js (L46-52) — 后台暂停感知看门狗 class N
class N {
  constructor(e, t, i) { this.onTimeout = e, this.timeoutMs = t, this.disposed = !1, this.setBackgrounded(i); }
  setBackgrounded(e) {
    !this.disposed && (
      clearTimeout(this.timeoutId),
      this.timeoutId = void 0,
      e || (this.timeoutId = O.r(() => setTimeout(() => { this.dispose(), this.onTimeout(); }, this.timeoutMs)))
    );
  }
  dispose() { this.disposed = !0, clearTimeout(this.timeoutId), this.timeoutId = void 0; }
}

// 594327 / OcZs.js (L601-614) — 队列尾连续 kind=3 (Render/appData) 自动合帧
enqueueMessage(e, t, i, r, o) {
  let n = this.contexts.get(e.contextId),
    s = n?.messages[n.messages.length - 1];
  if (void 0 !== s && s !== n?.messages[0] && 3 === s.message.kind && 3 === e.kind) {
    let t = JSON.stringify(e.appData), i = JSON.stringify(e.constants);
    return s.message = {
      ...s.message, ...e,
      ..."requiredComponents" in e ? { requiredComponents: e.requiredComponents?.slice() } : {}
    }, s.serializedAppData = t, s.serializedConstants = i, s;
  }
  // ... 否则入队并 dispatchNextMessage()
}

// 594327 / OcZs.js (L710) — 每次用户回调至多允许派发 1 次特权宿主动作
acceptInteraction(e, t) {
  let i = this.activeHostMessage, r = i?.queued.message;
  return void 0 !== i
    && !i.hostActionDispatched
    && r?.kind === 6 && r.contextId === e && r.interactionId === t
    && !!F.O(t)
    && (i.hostActionDispatched = !0, !0);
}

// 594327 / OcZs.js (L755-792) — 超时后仅永久熔断肇事 owner，健康上下文全量重放
restartWorkerAfterTimeout(e, t, i) {
  let r = _.v(),
    o = i?.message.kind === 11 ? i : void 0,
    n = this.detachCurrentWorker(e, o?.messageId),
    s = this.prepareWorkerRestart(n.cancelledMessages, t, e);
  this.startWorker();
  this.collectTimedOutWorkerTraces(n, e, r, s, o);
}
prepareWorkerRestart(e, t, i) {
  // 1. 仅标记肇事 owner 永久失败并清理其全部 context
  let r = void 0 !== t && this.failOwner(t, i) ? t : void 0;
  // 2. 其余健康上下文清屏准备重建
  for (let e of this.contexts.values()) {
    e.lastInputCommand = void 0;
    try { e.context.prepareForWorkerRestart(); } catch {}
  }
  // 3. 重新下发全部 elementRegistry (kind=0) 与各健康上下文的 replayMessages() (kind=1 + kind=3)
  let o = [];
  this.elementRegistries.forEachRegistration((e, t) => {
    o.push(this.makeQueuedMessage({ kind: 0, contextId: 0, registryId: e, elements: t }, 1e4, void 0, void 0));
  });
  this.controlMessages.unshift(...o);
  for (let e of this.contexts.values()) {
    let i = e.context.replayMessages().map(t => this.makeQueuedMessage(t, e.owner.messageTimeoutMs, e.owner, void 0));
    e.messages.unshift(...i);
  }
  this.readyContexts.length = 0;
  this.readyContexts.push(...this.contexts.values());
  return r;
}

// 594327 / OcZs.js (L778-792 & L808-824) — failOwner 永久熔断与后台监听暂停看门狗（原文）
failOwner(e, t) {
  let i = !1;
  try { i = e.markPermanentlyFailed(); } catch (e) { console.error("Failed to mark a DIL sandbox owner as failed.", e); }
  for (let [i, r] of this.contexts)
    if (r.owner === e) {
      this.contexts.delete(i), this.cancelContextMessages(r);
      try { r.context.failPermanently(t); } catch (e) { console.error("Failed to clear a timed-out DIL sandbox context.", e); }
    }
  return i;
}
observeApplicationBackground() {
  if (H.x(195))
    return this.isBackgrounded = 3 === B.l.getState(),
      B.l.observeState(e => { this.updateWatchdogsForBackground(3 === e); });
  let e = B.l.observeEnteredBackground(() => { this.updateWatchdogsForBackground(!0); }),
    t = B.l.observeEnteredForeground(() => { this.updateWatchdogsForBackground(!1); });
  return { cancel: () => { e.cancel(), t.cancel(); } };
}
updateWatchdogsForBackground(e) {
  if (this.isBackgrounded !== e)
    for (let t of (this.isBackgrounded = e,
      this.activeInitialization?.timeout.setBackgrounded(e),
      this.activeHostMessage?.timeout.setBackgrounded(e),
      this.contexts.values()))
      for (let i of (t.preparationTimeout?.setBackgrounded(e), t.messages))
        i.completion?.setBackgrounded(e);
}

// 594327 / OcZs.js (L1207) — 客户端消费服务端流式恢复诊断 recoveryDiagnostics
this.appDirectiveSequenceActive = !!ti(s = this.dilJson)
  && null == s.programFailure
  && (!0 === s.appDirectiveSequenceActive
    || Array.isArray(s.recoveryDiagnostics)
      && s.recoveryDiagnostics.some(e =>
        ti(e)
        && "recovered_parse" === e.action
        && "unterminated_braced_value" === e.code
        && ("body" === e.directive || "module" === e.directive)
      ));
```

---

## B4. Valdi 动作安全网关、防提权与服务端状态防抖同步（`594327 / F1zM.js`）

```js
// 594327 / F1zM.js (L908-914) — 模型生成 UI 默认硬拦截服务端写动作
if (this.options.securityPolicy?.isModelWrittenDIL === !0) {
  if ("server" === e.handler && (e.type === eD.s || "genui.run_plugin_tool" === e.type))
    return this.dispatchModelToolAction(e, e.type, this.options.securityPolicy);
  let t = this.options.registeredServerActionHandler;
  if (void 0 !== t && void 0 !== e.nativeWidgetResolutionId && void 0 !== e.componentName
      && this.options.isRegisteredWidgetAction?.(e) === !0)
    return t(e).catch(...);
  throw new r6("server actions are unavailable to model-written DIL.", ["DIL host action"]);
}

// 594327 / F1zM.js (L1272-1276 & L1305) — fallbackAction 深度上限 3 + 严禁非特权动作降级提权
resolveClientAction(e, t) {
  if (t > 0 && this.isDotAnswerLink(e))
    throw new r6("A Dot answer link cannot be a fallback.", ["DIL client action"]);
  if (this.isClientActionAdmitted(e))
    return { action: e, fallbackDepth: t };
  if (void 0 === e.fallbackAction)
    throw new r6(`unsupported type "${e.type}".`, ["DIL client action"]);
  if (t >= 3)
    throw new r6(`fallback action depth exceeded for type "${e.type}".`, ["DIL client action"]);
  let i = this.resolveClientAction(e.fallbackAction, t + 1);
  if (eN.Z(e.type, "client") && !eN.Z(i.action.type, "client"))
    throw new r6("non-consuming actions cannot fall back to privileged actions.", ["DIL client action", e.type ?? ""]);
  return i;
}
function oa(e, t) {
  if (!e.consumeUserInteraction(t))
    throw new r6("requires a fresh user interaction.", ["DIL client action", t]);
}

// 594327 / F1zM.js (L1453-1522 节选原文) — 服务端视图状态 250ms 防抖持久化同步 (class oF)
rootStateChanged(e) {
  if (this.isDisposed || !this.synchronizationEnabled) return;
  let t = oH(e);
  if (void 0 === t) return;
  this.hasUnsavedLocalState || (this.hasUnsavedLocalState = void 0 === this.conversationId);
  if (e !== this.pendingRootState?.serializedState
    && (void 0 !== this.pendingRootState || this.activeStateInvalidated || e !== this.activeRootState?.serializedState)
    && (void 0 !== this.pendingRootState || void 0 !== this.activeRootState || e !== this.lastPersistedState)) {
    this.recentLocalRootStates.push(t);
    this.recentLocalRootStates.length > 128 && this.recentLocalRootStates.shift();
    this.failedPersistenceAttempts = 0;
    this.pendingRootState = { clientUpdateId: oU("update"), serializedState: e, state: t };
    this.latestLocalUpdateId = this.pendingRootState.clientUpdateId;
    this.rememberUpdateId(this.pendingRootState.clientUpdateId);
    void 0 === this.flushOperation && void 0 === this.widgetUpdateHandoff && this.scheduleFlush(250);
  }
}
// drainPendingRootState() 请求路径与退避原文：
// path: `/backend-api/conversation/${encodeURIComponent(i)}/message/${encodeURIComponent(r)}/dil/view_state`
// jsonBody: { client_session_id: this.clientSessionId, updates: [{ client_update_id: o.clientUpdateId, scope: void 0 === this.widgetId ? "root" : "widget", ...void 0 === this.widgetId ? {} : { ref_id: this.widgetId }, state: o.state }] }
// 瞬态失败退避：
// if (!this.isDisposed && this.failedPersistenceAttempts < 5) {
//   let e = Math.min(1e3 * 2 ** (this.failedPersistenceAttempts - 1), 8e3);
//   this.scheduleFlush(e);
// }
```

---

## B5. Web 宿主 Props 白名单、Stale-While-Error 与逐节点 `ErrorBoundary`（`456825 / FUwc.js`）

```js
// 456825 / FUwc.js (L5-6) — 通用 ARIA 白名单 o + 原语级 Props 白名单校验函数 c()
let o = {
  id: !0, role: !0, "aria-label": !0, "aria-labelledby": !0,
  "aria-describedby": !0, "aria-hidden": !0, "aria-pressed": !0, "aria-expanded": !0
};
function d(e, t) { return Object.hasOwn(s, e) ? s[e] : t && Object.hasOwn(t, e) ? t[e] : void 0; }
function c(e, t) { return Object.hasOwn(o, t) || void 0 !== e && Object.hasOwn(e, t) && !0 === e[t]; }

// 456825 / FUwc.js (L175-184) — Stale-While-Error：仅无有效树且有错时降级
if (H.error && null == H.tree)
  return p ?? (0, n.jsx)("div", { role: "alert", children: H.error.message });
if (null != f && !(R instanceof u.z) && 0 === H.version && null == H.tree)
  return f;

// 456825 / FUwc.js (L181-194) — 宿主节点物化时严格按白名单剥离未知属性
for (let a of Object.keys(e.props))
  ("data" !== a || n?.data === !0) && (c(n, a) ? r[a] = ... : (i ??= []).push(a));
i && console.error(`Ignored unknown DIL props on <${e.type}>: ${i.join(", ")}`);

// 456825 / FUwc.js (L195-218) — 逐节点 ErrorBoundary (class G) + failureTracker (class J)
class G extends h.Component {
  static contextType = I.u;
  state = { failed: !1, probing: !1 };
  static getDerivedStateFromError() { return { failed: !0 }; }
  componentDidMount() {
    this.props.failureTracker?.commit(this);
    this.updateAuthoredId();
    this.state.failed && this.props.failureTracker?.fail(this);
  }
  componentDidCatch(e) {
    this.props.failureTracker?.fail(this);
    try { this.props.onError?.(e, this.props.component); } catch {}
  }
  componentDidUpdate(e, t) {
    this.props.failureTracker?.commit(this);
    this.updateAuthoredId();
    if (e.failureTracker !== this.props.failureTracker) {
      e.failureTracker?.forget(this);
      this.state.failed && this.props.failureTracker?.fail(this);
    } else if (t.failed && !this.state.failed) {
      this.props.failureTracker?.recover(this);
    }
    // 树节点变更 (resetKey 变更) 后自动尝试复位恢复
    this.state.failed && e.resetKey !== this.props.resetKey && this.setState({ failed: !1 });
  }
  componentWillUnmount() {
    this.region?.dispose();
    this.region = void 0;
    this.props.failureTracker?.forget(this);
  }
  render() {
    if (this.state.failed) return null;
    // ... 渲染子节点与可选 host accessory
  }
}

class J {
  mountedNodes = new Map;
  failedNodes = new Set;
  commit(e) { this.mountedNodes.set(e, e.props.resetKey); }
  getMountedNodes() {
    let e = new Set;
    for (let [t, i] of this.mountedNodes) this.failedNodes.has(t) || e.add(i);
    return e;
  }
  fail(e) { let t = 0 === this.failedNodes.size; this.failedNodes.add(e), t && this.listener?.(!0); }
  recover(e) { this.failedNodes.delete(e) && 0 === this.failedNodes.size && this.listener?.(!1); }
  forget(e) { this.failedNodes.delete(e), this.mountedNodes.delete(e); }
}

// 456825 / DICe.js (L2) — 默认聊天原语集显式剥离 html-view / read-only-html-view
let { "html-view": b, markdown: v, "read-only-html-view": y, ...w } = n.p;
```

---

## B6. 远端跨源 Frame 客户端、预热、`MessagePort` RPC 与可见性看门狗（`572478 / dzQo.js`、`546424 / b9Ln.js` & `780372 / lQPB.js`）

```js
// 546424 / b9Ln.js + qz0U.js — 远端跨源 runner 地址与协议版本 15
let m = `https://cdn.platform.openai.com/deployments/dil/v${15}/runner.html`;

// 572478 / dzQo.js (L1491-1495, L1613-1620) — 强校验跨源 + 无 allow-same-origin iframe + 预热
function e4(e) {
  let t = new URL(e, window.location.href);
  if (t.origin === window.location.origin)
    throw Error("The DIL runner frame must use a different origin");
  return t;
}
// class e1.createFrame():
let e = document.createElement("iframe");
e.hidden = !0;
e.referrerPolicy = "no-referrer";
e.sandbox.add("allow-scripts"); // 故意不含 allow-same-origin
e.src = t.href;
e.tabIndex = -1;
e.title = "DIL execution sandbox";

// prewarmDilFrame (e3, L1615-1620): 提前引导隐藏跨源 Frame + Worker（原文）
function e3(e, t = {}) {
  let r, n, i,
    s = function (e, t = {}) {
      let r = e2(e4(e), "prewarm", t.diagnostics), n = !1;
      return {
        ready: r.ready,
        get isReusable() { return !n && r.isReusable; },
        release() { n || (n = !0, r.release()); }
      };
    }(e, t);
  try {
    r = new e6("DIL.render(null);", { frameUrl: e, ...t }, "prewarm");
  } catch (e) {
    throw s.release(), e;
  }
  return {
    ready: new Promise((e, t) => {
      i = () => t(Error("DIL worker prewarm was released"));
      n = r.subscribe(() => {
        let n = r.getSnapshot();
        n.error ? r.getLifecycleSnapshot().frameRecovering || t(n.error) : n.version > 0 && e();
      });
    }).then(
      () => { n?.(), r.dispose(), i = void 0; },
      e => { throw n?.(), r.dispose(), s.release(), i = void 0, e; }
    ),
    get isReusable() { return s.isReusable; },
    release() { i?.(), n?.(), r.dispose(), s.release(); }
  };
}

// 572478 / dzQo.js (L1866) — 可见性感知看门狗 e7（标签页隐藏即暂停计时，切回重计）
function e7(e, t, r, n = "frame_timer", i, s, a) {
  let o = null, l = null, u = null, c = 0, d = 0, f = !1, h = !1,
    p = () => {
      null != o && window.clearTimeout(o);
      null != l && window.clearTimeout(l);
      null != u && window.clearTimeout(u);
      r?.record(n, "cancelled", { runnerId: s });
      document.removeEventListener("visibilitychange", m);
    },
    m = () => {
      null != o && window.clearTimeout(o);
      null != l && window.clearTimeout(l);
      null != u && window.clearTimeout(u);
      o = null;
      if (document.hidden) {
        r?.record(n, "paused", { runnerId: s, hidden: !0, budgetMs: t });
      } else {
        c = r?.now() ?? 0;
        r?.record(n, 0 == d++ ? "armed" : "rearmed", { runnerId: s, budgetMs: t, deadlineMs: c + t, hidden: !1 });
        r && i && !f && (l = window.setTimeout(() => { f = !0; i(); }, t / 2));
        r && a && !h && (u = window.setTimeout(() => { h = !0; document.hidden || r.now() >= c + t || a(); }, .9 * t));
        o = window.setTimeout(() => { p(); e(); }, t);
      }
    };
  return document.addEventListener("visibilitychange", m), m(), p;
}

// 780372 / lQPB.js (L1-72) — Web 跨源 Frame 与宿主间 MessageChannel 双向 RPC 协议
class Z {
  disposed = !1;
  commandIndex = 0;
  eventListeners = new Map;
  handlers;
  pendingCommands = new Map;
  port;
  constructor({ handlers: e, port: r, diagnostics: t, diagnosticContext: o }) {
    this.handlers = e; this.port = r; this.diagnostics = t; this.diagnosticContext = o;
    s.V(this.port, "message", this.handleMessage);
    this.port.start();
  }
  commands = new Proxy(Object.create(null), {
    get: (e, r) => {
      if ("string" == typeof r && "then" !== r) return e => this.sendCommand(r, e);
    }
  });
  emit(e, r) { this.send({ __oaiDilMessage: !0, data: r, event: String(e), kind: "event" }); }
  on(e, r) {
    let t = String(e), s = this.eventListeners.get(t) ?? new Set;
    return s.add(r), this.eventListeners.set(t, s), () => { s.delete(r), 0 === s.size && this.eventListeners.delete(t); };
  }
  sendCommand(e, r) {
    if (this.disposed) return Promise.reject(Error("DIL frame messenger is disposed"));
    let t = `command_${this.commandIndex}`;
    this.commandIndex += 1;
    return new Promise((s, o) => {
      this.pendingCommands.set(t, { reject: o, resolve: s });
      try { this.send({ __oaiDilMessage: !0, command: e, data: r, id: t, kind: "command" }); }
      catch (r) { this.pendingCommands.delete(t), o(r); }
    });
  }
  handleMessage = e => {
    let r = e.data;
    if (null == r || "object" != typeof r || !0 !== r.__oaiDilMessage) return;
    switch (r.kind) {
      case "ack": break;
      case "command": this.handleCommand(r); break;
      case "event": for (let e of this.eventListeners.get(r.event) ?? []) e(r.data); break;
      case "response": {
        let e = this.pendingCommands.get(r.id);
        if (!e) return;
        this.pendingCommands.delete(r.id);
        r.error ? e.reject(o(r.error)) : e.resolve(r.result);
      }
    }
  };
  async handleCommand(e) {
    let s = Object.prototype.hasOwnProperty.call(this.handlers, e.command) ? this.handlers[e.command] : void 0;
    if (!s) return void this.sendResponseError(e.id, Error(`Unknown DIL frame command "${e.command}"`));
    try {
      let i = s(e.data);
      e.acknowledge && !this.disposed && this.send({ __oaiDilMessage: !0, id: e.id, kind: "ack" });
      let n = await i;
      if (this.disposed) return;
      this.send({ __oaiDilMessage: !0, id: e.id, kind: "response", result: n });
    } catch (s) {
      this.disposed || this.sendResponseError(e.id, s);
    }
  }
  sendResponseError(e, r) {
    this.send({
      __oaiDilMessage: !0,
      error: r instanceof Error ? { message: r.message, name: r.name } : { message: String(r), name: "Error" },
      id: e,
      kind: "response"
    });
  }
}
```
