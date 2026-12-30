# OpenAI DIL（`model_dil_v2`）客户端源码实证深度研究与 1:1 对齐扫描

> **研究定位**：本文基于对 ChatGPT macOS 桌面客户端（`ChatGPT.app` `26.1218.102019`，Build `49173`）内置 `webview.asar` 的离线静态解包与逐行源码研读，系统还原 OpenAI Declarative Interface Language（DIL v2）客户端完整工程架构，并在此基础上对 `intelligent-ui` 现有客户端实现（排除 UI 原语视觉体系与已拍板架构决策）进行逐子系统 1:1 深度对拍。
>
> **完整源码证据附录**（逐模块对照 `webview.asar` 原文保真摘录，零伪造）：
> - [附录 A：沙箱内核、React 19 Reconciler、状态配额与 `qS01` 二进制协议实证源码](openai-dil-evidence-runtime.md)
> - [附录 B：Web 宿主渲染器、交互门控与 Valdi 跨端 Worker 调度/安全网关实证源码](openai-dil-evidence-host.md)

---

## 一、证据来源、版本指纹与真实性边界声明

严谨的架构对齐必须先划清**第一手源码实证**、**客户端源码间接互证**与**外部样本/不可见边界**，绝不把推断写成事实：

| 证据类别 | 精确来源与文件/SHA-256 指纹 | 可直接证明的范围 |
| :--- | :--- | :--- |
| **一、第一手客户端源码实证**（直接解包自 `ChatGPT.app` `26.1218.102019` Build `49173` `webview.asar`） | • `webview/assets/async/572478.566e618484.js`（`231,605 B`，`sha256:9e39b6daaf0d8164`）：模块 `jKpG`、`dzQo`、`oD6d`、`qS01`、`uhzb`、`suin`<br/>• `webview/assets/async/780372.b5e9ec94b4.js`（`42,451 B`）：模块 `jxgo`、`lQPB`、`Akxn`、`LdRg`<br/>• `webview/assets/async/456825.2cb9b10340.js`（`59,898 B`，`sha256:7afd93d1139c206b`）：模块 `FUwc`、`DICe`<br/>• `webview/assets/async/612470.f3e5d5e6b3.js`（`59,012 B`，`sha256:d1bf30b0b4732e74`）：模块 `Oiso`、`ICLL` 及表单原语<br/>• `webview/assets/async/594327.5bbd5e225e.js`（`1,526,185 B`，`sha256:dd48a8ea0073189d`）：模块 `OcZs`、`F1zM`（Valdi 跨端底座）<br/>• `webview/assets/async/546424.3ba6c02ad2.js`：模块 `b9Ln`、`qz0U`（`runnerUrl` 与 `protocolVersion = 15`）<br/>• `webview/assets/async/197755.8a9008156f.js`（`sha256:1858b504ffa25f9e`）<br/>• `webview/assets/async/832293.0e1fbf5344.js`（75 个默认原语 `ne`）与 `670562.88a47fc258.js`（344 个 `.dil.tsx` 业务组件表） | **客户端侧 100% 实证**：React 19 `react-reconciler` 宿主配置、同步刷盘、`DIL.useState` 命名状态与碰撞消歧、`oD6d` 8KB 校验、`DataStore`/`TimeStore`、`hardenRealm()` + 55 白名单 `Proxy`/`with(scope)` 隔离、远端跨源 Frame (`protocolVersion: 15`)、`prewarmDilFrame`、`qS01` 二进制协议、一次性手势能力令牌 (`jxgo`)、`hasPendingEvent` 乐观门控 (`Oiso`)、Props 白名单与逐节点 `ErrorBoundary` (`FUwc`)、Valdi 单例 Worker 队列合帧/后台暂停看门狗/局部熔断重放 (`OcZs`)、动作安全网关与持久化同步 (`F1zM`)。 |
| **二、客户端源码间接互证的服务端契约** | • `572478/dzQo.js`（`DIL.useState(init, { key })` 与 `createSignalModule` 兼容检测）<br/>• `197755`（替换注入 `const __dilConstants=DIL.useConstants();`）<br/>• `594327/OcZs.js`（读取 `dilJson.recoveryDiagnostics` 中 `action === "recovered_parse"` 与 `code`/`directive`） | 证明服务端编译产物真实使用带 `{ key }` 的 `DIL.useState`、`DIL.useConstants()` 常量表、以及流式语法恢复诊断字段 `recoveryDiagnostics`；同时存在历史兼容期的 `__dil.createSignalModule` 注入路径。 |
| **三、外部样本与静态不可见边界（明确标注，绝不编造）** | • 服务端编译器源码本身不在客户端 `webview.asar` 内（`__dilSafe(evaluate, fallback)` 包装函数来自外部 SSE 抓包分析样本，未出现在客户端包中）<br/>• 远端跨源页 `https://cdn.platform.openai.com/deployments/dil/v15/runner.html` 及其 Worker 源码按 URL 在线加载，不在本地 `webview.asar` 内<br/>• Valdi `nativeWorker = K.createWorker(j, "dil_sandbox/src/DILSandboxWorker")` 在 iOS/Android 底层绑定的原生 JS 引擎（JSC / QuickJS / V8）无法从纯 JS 包直接确定 | 上述三项均如实标为外部样本或静态不可见；本文及 1:1 客户端对齐仅以**第一手客户端源码实证**为硬依据。 |

---

## 二、OpenAI DIL 客户端全景拓扑（双路径同构设计）

从 `572478/dzQo.js` 与 `594327/OcZs.js` 可以看出，OpenAI 在客户端并不是用一套粗糙的脚本 eval，而是围绕**同一套 React 19 虚拟树内核 + 同一套 `qS01` 二进制增量协议**，构建了 **Web/Desktop** 与 **Valdi 移动端** 两条同构执行路径：

```mermaid
flowchart TB
  subgraph Server["服务端编译载荷 (metadata.model_dil_v2)"]
    P["code (编译后 JS) + constants + requiredComponents + fallbackMarkdown + recoveryDiagnostics"]
    A["appData.opGenui (componentResults 三态信封 / inlineTools / supportedClientActions)"]
  end

  subgraph WebPath["路径 A：Web / Desktop 客户端 (572478 + 456825 + 612470 + 780372)"]
    W0["主路径 class e1 + e6：隐藏跨源 iframe (cdn.platform.openai.com/deployments/dil/v15/runner.html)\nsandbox='allow-scripts' (无 allow-same-origin) + MessageChannel (protocolVersion=15)"]
    W1["降级/同构内核 class ej + class A：隐藏 srcdoc iframe (CSP nonce) + hardenRealm() + 55 白名单 Proxy"]
    W2["React 19.0.0 react-reconciler (jKpG) + DataStore (u) + StateRuntime (m) + TimeStore (ew)"]
    W3["qS01 二进制解码器 → 树回放器 (class eQ) → Web 宿主渲染器 (FUwc)"]
    W4["安全与交互闭环：jxgo 一次性能力令牌 + Oiso hasPendingEvent 门控 + Props 白名单 + 逐节点 ErrorBoundary (G)"]
    W0 --> W3 --> W4
    W1 --> W2 --> W3
  end

  subgraph ValdiPath["路径 B：iOS / Android Valdi 跨端客户端 (594327)"]
    V0["单例调度器 class ek (DILSandboxWorker) + MessageChannel + 多 contextId 复用"]
    V1["队列合帧 (kind=3) + 后台暂停看门狗 (class N) + 超时局部熔断 failOwner + 健康上下文 replayMessages"]
    V2["qS01 二进制解码 → class eb 节点映射 → elementsMap (ValdiDIL* / com.openai.valdi.*)"]
    V3["安全网关 class r9 (动作白名单/降级防提权/consumeUserInteraction) + 状态防抖同步 class oF (/dil/view_state)"]
    V0 --> V1 --> V2 --> V3
  end

  P --> W0
  A --> W0
  P --> V0
  A --> V0
```

**三个一眼看透的设计本质**：
1. **内核是真 React 19，而不是自研玩具 VDOM**：`572478/jKpG.js` 打包的是完整 `react-reconciler.production.js`（React 19.0.0 兼容版本）。一切组件树协调、Hook 链表、Context、`useSyncExternalStore`、`discreteUpdates` 全部由官方 React 驱动；沙箱里**完全不碰真实 DOM**。
2. **安全隔离靠“三层硬边界”，不是黑名单修补**：跨源无同源 iframe（阻断存储与 Cookie）+ `hardenRealm()` 封锁 4 类函数构造器与冻结全部内建原型 + 55 个内建全局白名单 `Proxy` + `with (scope)`（任何未授权全局标识符访问直接抛错）+ 跨 Realm 双向膜（拦截非纯对象、accessor getter/setter 与本地 Symbol）。
3. **跨端容错默认假设“流式半成品 + 异步回包 + 单卡会死循环”**：宿主永远保留上一棵合法树（`H.error && null == H.tree` 才退回 fallback）；交互控件在异步往返期间用 `hasPendingEvent` 锁住本地乐观态；单例 Worker 遇到单卡死循环时只熔断肇事 `owner`，其余健康卡片静默重放恢复，且切后台时暂停看门狗避免误杀。

---

## 三、客户端 8 大核心机制源码级深度拆解

以下 8 节每一条结论均对应 `webview.asar` 实证源码，完整原文摘录见[附录 A](openai-dil-evidence-runtime.md)与[附录 B](openai-dil-evidence-host.md)。

### 3.1 React 19 `react-reconciler` 定制宿主与原子提交模型

- **证据定位**：`572478/dzQo.js`（`ez`、`eD`、`class ej`），完整原文见[附录 A §1](openai-dil-evidence-runtime.md#a1-react-19-reconciler-hostconfig-与原子提交内核572478--dzqojs)。
- **核心设计**：
  1. **非主渲染器（`isPrimaryRenderer: false`）+ Mutation 模式（`supportsMutation: true`）**：`ez` 创建的宿主节点仅是极简 JS 结构（元素节点 `{ children, elementPropName, hidden, key, metadata, props, type }` 与文本节点 `{ hidden, text }`），`resetAfterCommit(container)` 触发 `container.onCommit()` 将整棵容器树物化为不可变快照 `J(container.children)`。
  2. **同步确定性刷盘**：更新容器优先调用 `ez.updateContainerSync(element, root, null, null)` 后立即 `ez.flushSyncWork?.()`；回调执行包裹在 `ez.discreteUpdates(...)` 中（保证交互引起的多个 `setState` 同步合批并在返回前刷盘）。
  3. **错误与新树提交的原子事务（`updateContainer`）**：进入更新前设置 `isUpdatingContainer = true` 并用两个哨兵符号 `eO`（无错误）、`eN`（无树）缓冲期间的所有 `onCommit` 和 `setError`。结束后统一裁决：若捕获错误，**丢弃本次 `pendingRenderedElement`，恢复旧 `renderedElement`，不覆盖 `snapshot.tree`**（保留上一棵合法树），仅将 `snapshot.error` 置位并递增 `version`；同时立即 `pruneCallbacks(snapshot.tree)` 释放失效回调闭包防内存泄漏。
  4. **双层组件隔离注入**：`setCompiledDil` 先在隔离 Realm 内用完整 `DIL`（含带 `widgetId` 的 `useState`）求值预置业务组件 `dilComponents`，再将剥离了 `widgetId` 的根级 `DIL`（`useState: (init, opts) => stateRuntime.useState(init, { key: opts?.key, widgetId: undefined })`）注入模型生成代码执行。

### 3.2 `DIL.useState` 命名状态、碰撞消歧、`oD6d` 8KB 配额与 Signals 兼容桥

- **证据定位**：`572478/dzQo.js`（`function m`、`let T`）与 `572478/oD6d.js`，完整原文见[附录 A §2](openai-dil-evidence-runtime.md#a2-dilusestate-命名状态运行时与-od6d-8kb-安全校验572478--dzqojs--od6djs) 与 [附录 A §6](openai-dil-evidence-runtime.md#a6-遗留-signals-兼容桥-createsignalmodule-与常量表互证572478--dzqojs--197755)。
- **核心设计**：
  1. **React 原生状态 + 命名槽位碰撞消歧（`function m`）**：
     - 状态键强校验：传入 `options.key` 时必须为非空字符串，否则抛 `DIL state keys must be nonempty strings`。
     - 同一 runner 内若多个组件实例请求了相同的 `{ key: "open" }`，通过双向映射表 `u (slotId -> stateKey)` 与 `c (stateKey -> slotId)` 自动消歧为 `"open"`、`"open:2"`、`"open:3"`，并在非身份托管节点卸载时通过 `useLayoutEffect` 清理归还键名。
     - 根元素类型或 `key` 变更时（`wrap()`），清空槽位表防跨组件污染。
  2. **外部状态推送修订号机制（`setStateSnapshot`）**：
     - 状态仓维护递增 `revision`。当宿主通过 `setStateSnapshot(nextState, widgetId?)` 推送来自多端同步/服务端恢复的状态时，若序列化结果不同则 `revision += 1`；下次渲染中各 `useState` 对比 `R.current !== m.revision` 自动原地同步新值，**无需卸载重建沙箱上下文**。
  3. **延迟持久化与严格配额校验（`oD6d.js`）**：
     - 持久化规则（根状态 `maxEntries = 128`，命名 Widget `maxEntries = 512`）：
       - 序列化 UTF-8 字节 `<= 8,192 B`；最大嵌套深度 `<= 8`；
       - **对象键 + 数组元素总数**均计入 `entries <= maxEntries`；
       - 仅允许原型为 `Object.prototype` 或 `null` 的纯对象，以及原型为 `Array.prototype` 且无稀疏空洞/无额外扩充属性的纯数组（`Reflect.ownKeys(e).length === e.length + 1`）；
       - 使用 `Reflect.ownKeys` 遍历并要求每个属性描述符 `enumerable && "value" in desc`（彻底阻断 getter/setter 与 Symbol 键）；
       - 拒绝 `NaN`/`Infinity`、循环引用（`WeakSet`）与孤立 UTF-16 代理对（`55296..57343` 配对检查）。
     - 初始默认状态写入仅在 `commitContainerTree` 成功后才通过 `commitStateSnapshot()` 落盘（防止渲染失败脏写持久化）。
  4. **历史 Signals 兼容桥的真实定位**：
     - `dzQo.js` 仍保留了 `createSignalModule`（内嵌 `@preact/signals-core 1.13.0`），但**仅当源码包含 `"__dil.createSignalModule("` 时才按需注入**（`_(source)` 检测），其底层持久化直接复用 `const [saved, save] = DIL.useState({}, { key: "mdx-signals" })`。这印证了 OpenAI 从早期 Signals 编译形态演进为原生 `DIL.useState(init, { key })` 的完整路径。

### 3.3 `DataStore` 选择器订阅与 `TimeStore` 共享时钟

- **证据定位**：`572478/dzQo.js`（`class u`、`function c`、`class ew`），完整原文见[附录 A §3](openai-dil-evidence-runtime.md#a3-datastore-选择器订阅与-timestore572478--dzqojs)。
- **核心设计**：
  1. **`DataStore`（`class u`）**：将 `appData`、`constants`、`theme`、`activeBreakpoints`、`isMobile` 统一托管在外部存储中，经由 `React.useSyncExternalStore` 暴露 `useAppData(selector)`、`useConstants(selector)`、`useTheme()`、`useBreakpoint(name)`、`useIsMobile()`。
  2. **浅比较跳过无变更重渲染**：`setData(next)` 逐字段浅比较（`c()` 支持数组与纯对象），无实际变化直接返回 `false`、**零重渲染、零 `flushSyncWork`**。每个 `useData(selector)` 内部还对 `(snapshot, result)` 做单槽位 `Object.is` 记忆化，避免 selector 在同快照下重复计算。
  3. **响应式断点阈值实证（`612470/ICLL.js`）**：`{ xs: 380, sm: 576, md: 768, lg: 1024, xl: 1280, "2xl": 1536 }`，按容器实测宽度计算全部激活断点数组。
  4. **`TimeStore`（`class ew`）**：`DIL.useNow(enabled = true, intervalMs = 1000)` 强制校验布尔与有限数并钳位下限 `Math.max(50, intervalMs)`，同周期订阅者共享单个 `setInterval`，无人订阅或 `dispose()` 时立刻回收。

### 3.4 三道纵深沙箱隔离：跨源 iframe + `hardenRealm()` + 55 白名单 `Proxy`

- **证据定位**：`572478/dzQo.js`（`j`、`class A`、`hardenRealm()`、`evaluate()`、`toHost`/`toSandbox`、`U()`、`class e1`、`e4()`），完整原文见[附录 A §4](openai-dil-evidence-runtime.md#a4-沙箱-realm-加固55-白名单作用域与跨-realm-膜572478--dzqojs)。
- **核心设计**：
  1. **主路径强制跨源（`e4()` + `class e1`）**：
     - `if (t.origin === window.location.origin) throw Error("The DIL runner frame must use a different origin")`——**硬禁止同源执行**。
     - 生产 URL 指向 `https://cdn.platform.openai.com/deployments/dil/v15/runner.html`（`546424/b9Ln.js` + `qz0U.js`）。
     - `<iframe hidden referrerpolicy="no-referrer" sandbox="allow-scripts">`——**故意不给 `allow-same-origin`**，使其落入不透明源（opaque origin），即便突破 JS 也读不到主站 Cookie/Storage/DOM。
  2. **降级同构路径（`class A`）**：
     - 隐藏 `<iframe srcdoc="...Content-Security-Policy: default-src 'none'; script-src 'nonce-...'; base-uri 'none'; form-action 'none'">`。
     - `hardenRealm()` 封锁全部 4 个动态函数构造器原型（`Function`、`AsyncFunction`、`GeneratorFunction`、`AsyncGeneratorFunction`）的 `.constructor` 为抛错函数并冻结，随后 `Object.freeze` 冻结全部内建构造器与原型（`Object`、`Array`、`Promise`、全部 Error、全部 TypedArray、`Reflect`、`JSON`、`Math`、`Atomics`、`Intl`、`Proxy` 等）。
  3. **55 个内建全局白名单 `Proxy` + `with (scope)`**：
     - **不是黑名单**，而是正向白名单数组 `j`（55 个纯 ES 内建标识符，不含任何 Web/Node/Host I/O API：`fetch`、`XMLHttpRequest`、`WebSocket`、`navigator`、`document`、`window`、`self`、`localStorage`、`indexedDB`、`Worker`、`setTimeout` 等全部不存在）。
     - 包装为只读 `Proxy`（`has: () => true`，`set`/`defineProperty`/`deleteProperty` 抛 `DIL global scope is read-only`，`get` 未命中白名单直接抛 `DIL global "<name>" is not available`），放入 `with (scope) { return (function() { "use strict"; ... }).call(this); }` 中执行。
  4. **跨 Realm 双向膜（`toHost` / `toSandbox`）**：
     - 只允许纯对象（原型为 `null` 或 `Object.prototype`）、纯数组、原始值、全局 Symbol（`Symbol.keyFor`）、Promise 与受控函数代理跨越边界；遇到 accessor getter/setter（`U()`）或非纯对象（`H()`）或本地 Symbol 立刻抛错。

### 3.5 单例 Worker 调度：预热、队列合帧、后台暂停看门狗与局部熔断重放

- **证据定位**：`572478/dzQo.js`（`e3` `prewarmDilFrame`、`class e1`、`e7` 看门狗）与 `594327/OcZs.js`（`class N`、`class ek`），完整原文见[附录 B §6](openai-dil-evidence-host.md#b6-远端跨源-frame-客户端预热messageport-rpc-与可见性看门狗572478--dzqojs546424--b9lnjs--780372--lqpbjs) 与 [附录 B §3](openai-dil-evidence-host.md#b3-valdi-单例-dilsandboxworker-调度合帧与局部熔断重放594327--oczsjs)。
- **核心设计**：
  1. **零冷启动预热（`prewarmDilFrame`）**：启动时提前挂载隐藏跨源 Frame 并执行空壳程序 `"DIL.render(null);"`，将网络拉取、iframe 启动、Worker 引导与 React 初始化全部前置到首条消息之前。
  2. **队列合帧（`OcZs.js` `ek.enqueueMessage`）**：对同一 `contextId`，若队尾已有尚未出队执行的 `kind === 3`（Render / `appData` / `constants`）消息，新来的 `kind === 3` 直接原地覆盖合并（`s.message = { ...s.message, ...e }`），避免高速流式更新把 Worker 队列积压成过时帧。
  3. **后台/不可见态暂停看门狗**：
     - Web 端 `e7()` 监听 `document.visibilitychange`，标签页隐藏时清除定时器进入 `paused` 状态，切回前台再重新计时（默认 10,000 ms）；且在 50% / 90% 时点发出 `diagnosticProbe`。
     - Valdi 端 `class N` + `observeApplicationBackground()` 在 App 退入后台时挂起所有初始化/消息/组件加载看门狗，回到前台再恢复，彻底消除“锁屏 5 秒误杀健康卡片”。
  4. **超时局部熔断 + 健康上下文无损重放（`OcZs.js` `restartWorkerAfterTimeout` + `prepareWorkerRestart` + `failOwner`）**：
     - 一旦某个请求超时：先 `detachCurrentWorker` 分离卡死 Worker（并尝试最多 5 秒异步采集 `timedOutWorkers` 里的 polyfilled traces 供排障）；
     - 调用 `failOwner(timedOutOwner)` **仅永久熔断肇事卡片**（`permanentlyFailed = true`，防止其再毒化新 Worker）；
     - 对同一单例 Worker 上共存的所有**其他健康上下文**，调用 `prepareForWorkerRestart()` 并自动将 `replayMessages()`（含最新 `source`、`sourceGeneration`、`stateSnapshot`、`widgetStateSnapshots`、`appData`、`constants`）重新压回新 Worker 队列无缝恢复！
  5. **Pre-Ready Frame 自动重试一次（`dzQo.js` `e1.fail`）**：远端 iframe 就绪前若遇非 403 且非 `policyDenied` 的加载错误或超时，自动静默销毁并重建一次（`retriedPreReadyFrame` 限 1 次）。

### 3.6 `qS01` 二进制虚拟树协议与宿主树回放器

- **证据定位**：`572478/qS01.js`（完整 102 行）与 `572478/dzQo.js`（`class eQ`），完整原文见[附录 A §5](openai-dil-evidence-runtime.md#a5-qs01-二进制虚拟树协议与宿主回放器572478--qs01js--dzqojs)。
- **核心设计**：
  - **8 条小端 `Uint32` 操作码**：`1 CreateElement(nodeId, typeId)`、`2 CreateText(nodeId, strIdx)`、`3 DestroyNode(nodeId)`、`4 MoveNode(nodeId, parentId, index)`、`5 SetProp(nodeId, propStrIdx, Value)`、`6 SetText(nodeId, strIdx)`、`7 SetOpaqueChildren(nodeId, arr)`、`8 SetAuthoredIds(nodeId, ids)`，外加独立数组 `interactionScopes`。
  - **13 种属性值编码 Tag**：`0 undefined` / `1 null` / `2 false` / `3 true`（零附加字节）、`4 Float64`、`5 string(attachedIdx)`、`6 Array`、`7 Object`、`8 Callback(callbackId)`、`9 InlineElement`、`10 Fragment`、`11 AttachedValue`、`12 HtmlViewMessenger(channelId)`。
  - **宿主增量回放（`class eQ` / Valdi `class eb`）**：维护 `nodes` / `parents` / `callbacks` 映射表，只对增量字节做 `O(ops)` 原地修改；同时在 Web 端用 `WeakMap` 隔离私有属性（`__oaiDilWebElementProps` 同步删键、`\0dil-authored-id` 等私有元数据不混入普通 props）。

### 3.7 交互安全与零回弹闭环：一次性能力令牌 + `hasPendingEvent` + 动作防提权

- **证据定位**：`780372/jxgo.js`、`456825/FUwc.js`、`612470/Oiso.js`、`594327/OcZs.js`、`594327/F1zM.js`，完整原文见[附录 B §1](openai-dil-evidence-host.md#b1-一次性用户交互能力令牌与捕获签发780372--jxgojs--456825--fuwcjs)、[附录 B §2](openai-dil-evidence-host.md#b2-web-宿主-haspendingevent-乐观输入门控612470--oisojs--slidertextarea) 与 [附录 B §4](openai-dil-evidence-host.md#b4-valdi-动作安全网关防提权与服务端状态防抖同步594327--f1zmjs)。
- **核心设计**：
  1. **不可伪造、一次性消费的用户交互能力令牌（`780372/jxgo.js`）**：
     - 宿主在根节点 `onClickCapture` / `onKeyDownCapture` / `onPointerUpCapture` 阶段调用 `jxgo.t(nativeEvent)`：仅当 `event.isTrusted && navigator.userActivation?.isActive === true` 时才签发一枚由私有 `WeakMap` 托管的不可伪造令牌 `{ consumed: false }`，并在下一轮 `setTimeout(..., 0)` 自动吊销未认领令牌。
     - `onVisible` / `onViewportImpression` / `onLoad` / `onError` 等被动生命周期回调**显式不授予令牌**（`FUwc.js`）。
     - 跨 Worker 调用时经 `interactionCapabilities` Map 用随机 UUID 绑定，且页面隐藏（`setVisible(false)`）立即清空全部未消费令牌。
     - 敏感动作执行时调用 `jxgo.U()`（或 Valdi `OcZs.js` `acceptInteraction` 检查 `!activeHostMessage.hostActionDispatched`）：**首次消费即置 `consumed = true` / `hostActionDispatched = true`，单次点击绝不能连续触发多条敏感宿主动作**。
  2. **输入控件零回弹修订号门控（`612470/Oiso.js` `M()` + `q()`）**：
     - 每个受控交互原语（`Slider`、`Input`、`Textarea`、`ChipInput`）以唯一 `sourceId` 注册到宿主 `eventStore`。
     - 每次本地输入先更新本地 React state，再 `begin(sourceId)` 递增 `revision` 并派发异步 Worker 回调；待 Promise `then/finally` 回调完成后调用 `complete({ revision, sourceId })`。
     - 只要 `hasPendingEvent(sourceId)` 为 `true`（`completedRevision < latestRevision`），渲染层**直接显示本地乐观值**，忽略途中返回的所有过时沙箱回声；直到最后一笔异步回调落盘后才切回受控 prop。
  3. **动作安全网关与降级防提权（`594327/F1zM.js` `class r9`）**：
     - `isModelWrittenDIL === true` 时默认硬禁止所有 `server` 写动作（仅放行显式白名单的插件工具或已注册组件动作）。
     - `resolveClientAction` 限制 `fallbackAction` 最大深度为 3，且**硬规则拦截权限提升**：`if (isNonConsuming(action) && !isNonConsuming(fallback)) throw "non-consuming actions cannot fall back to privileged actions."`。
     - 服务端状态同步（`class oF`）：以 250 ms 防抖向 `/backend-api/conversation/:cid/message/:mid/dil/view_state` 持久化，记录 `client_session_id` + `client_update_id` 避免自己回读覆盖本地最新编辑，4xx 永久失败自动停止同步，瞬态失败指数退避（1s..8s，最多 5 次）。

### 3.8 宿主渲染韧性：Props 白名单契约、Stale-While-Error 与逐节点 `ErrorBoundary`

- **证据定位**：`456825/FUwc.js`（`s`、`c()`、`P()`、`K()`、`class G`、`class J`），完整原文见[附录 B §5](openai-dil-evidence-host.md#b5-web-宿主-props-白名单stale-while-error-与逐节点-errorboundary456825--fuwcjs)。
- **核心设计**：
  1. **Props 严格白名单契约**：`FUwc.js` 在宿主物化每个原语前对照静态白名单表 `s[tag]` 与通用 ARIA 白名单 `o`（`id`/`role`/`aria-*`）过滤属性；任何未在契约中登记的属性直接丢弃并 `console.error("Ignored unknown DIL props...")`，绝不盲目透传至宿主组件。
  2. **Stale-While-Error**：渲染函数仅在 `H.error && null == H.tree` 时渲染 `errorFallback`；只要已有合法 `H.tree`（因为 `ej.updateContainer` 报错不清空旧树），瞬态错误绝不引发整卡白屏闪烁。
  3. **逐节点 `ErrorBoundary`（`class G`）+ `failureTracker`（`class J`）**：每个宿主节点外层包裹独立的 React `Component` 错误边界，报错只丢弃该单节点（`render() { if (this.state.failed) return null; }`），并通过 `resetKey` 在下一帧自动尝试恢复，同时通知 `failureTracker` 追踪当前已成功挂载的节点集合。

---

## 四、服务端编译产物契约与客户端源码互证

基于客户端源码 + 外部 SSE 抓包样本，可清晰勾勒服务端到客户端的精确契约边界：

| 机制 | 实证级别 | 客户端源码互证证据 |
| :--- | :---: | :--- |
| **顶层 `useState` 注入命名 `{ key }`** | **客户端一手法证** | `572478/dzQo.js` `function m` 原生接收 `DIL.useState(init, { key })` 并校验非空字符串、持久化到 `"dil:state"` |
| **静态文案常量表 `DIL.useConstants()`** | **客户端一手法证** | `197755` 明确匹配替换服务端产物中的 `"const __dilConstants=DIL.useConstants();"`；`dzQo.js` `class u` 提供 `useConstants(selector)` |
| **流式容错恢复诊断 `recoveryDiagnostics`** | **客户端一手法证** | `594327/OcZs.js` `class e5` 明确消费 `dilJson.recoveryDiagnostics`（`action: "recovered_parse"`, `code`, `directive`）判断未闭合指令序列状态 |
| **表达式与动态元素保护罩 `__dilSafe`** | **外部 SSE 抓包样本** | 服务端编译器内联于下发 JS 顶部（`function __dilSafe(evaluate, fallback) { try { return evaluate() } catch { return fallback } }`），仅包裹含动态表达式的派生变量与动态 JSX 节点，纯静态元素不包；客户端本身不内置该函数 |
| **老版 `createSignalModule` 兼容** | **客户端一手法证** | `572478/dzQo.js` 检测到源码含 `__dil.createSignalModule(` 时，动态注入 `@preact/signals-core 1.13.0` 包装器并映射到 `DIL.useState({}, { key: "mdx-signals" })` |

---

## 五、`intelligent-ui` 客户端全量 1:1 对照扫描报告

本节严格排除**我们自研的 32 原语视觉/排版体系**与**已明确拍板的架构选型**（见下表 §5.2），对其余所有客户端内核与宿主子系统对照上述 OpenAI 一手源码逐项体检。

### 5.1 已实现 1:1 对齐的客户端能力

| 子系统 | 对齐状态 | `intelligent-ui` 对应实现 |
| :--- | :---: | :--- |
| **官方 React 19 + `react-reconciler` 零自研内核** | ✅ 已对齐 | `packages/sandbox-runtime/src/react-host.ts`（`react@19.3.1` + `react-reconciler@0.34.0` production 单文件 IIFE，同步 `flushSyncFromReconciler` + 有界 `flushPassiveEffects`） |
| **扁平 `DIL.useState(init, { key })` 持久化状态** | ✅ 核心已对齐 | `packages/sandbox-runtime/src/state-store.ts`（`useSyncExternalStore` + 扁平 `programState` + 8KB/深度8/128键校验 + 失败原子回滚） |
| **`hardenRealm()` 4 函数构造器封锁 + 内建原型冻结** | ✅ 已对齐且更强 | `packages/sandbox-runtime/src/harden.ts`（封锁全部 4 个函数构造器、冻结 33 个核心内建 + TypedArray/Intl/隐藏迭代器原型 + 拦截 `String.prototype.{match,matchAll,search}` 隐式字符串正则 ReDoS） |
| **单调 `generation` 防乱序 + 失败状态/树回滚 + Stale-While-Error** | ✅ 已对齐 | `packages/sandbox-runtime/src/runtime.ts`、`packages/protocol/src/node-store.ts`、`swift/Sources/IntelligentUICore/VirtualNodeStore.swift`、`ProgramSessionController.swift` |
| **Swift 原生端乐观输入门控 (`hasPendingEvent` 语义)** | ✅ 已对齐 | `swift/Sources/IntelligentUICore/ControlReceipt.swift` + `swift/Sources/IntelligentUIComponents/ControlFeedback.swift`（`OptimisticControlState` + 修订号异步回执） |
| **沙箱内组件级 `ErrorBoundary` 与动态表达式 `__iui.safe`** | ✅ 已对齐 | `packages/sandbox-runtime/src/react-boundaries.ts` + `runtime-facades.ts`（且强制放行 `STEP_LIMIT_EXCEEDED` 与安全/配额致命错误） |
| **跨语言实时交互态复制语义 (`copySemantics`)** | ✅ 已对齐 | `VirtualNodeStore.exportMarkdown()`（TS 与 Swift 双向一致） |
| **缓存失效后的安全句柄映射 (`CallbackHandles`)** | ✅ 已对齐 | `packages/web/src/sandbox/callbacks.ts` + `swift/Sources/IntelligentUISandbox/CallbackHandles.swift`（句柄永不复用旧 VM 原始编号，恢复后禁止自动重放宿主动作） |

### 5.2 已明确拍板的架构差异（不在 1:1 补齐范围内）

1. **Tier-1 原语集**：保持 28 Core + 4 Extended = 32 个纯原生零 WebView 原语，不引入 `html-view` / `read-only-html-view` / `popover*` / v1 遗留控制流 / 硬编码垂类大卡。
2. **协议编码格式**：保持 6 条扁平 JSON `PatchOp` 元组 + `{ "$cb": id }`（含版本字段可平滑演进二进制），不照搬 `qS01` 二进制编码。
3. **数据/UI 分离契约**：采用标准 MCP `CallToolResult`（`content` 给模型，`structuredContent` 经 `componentResults` + `useComponentResult` 给宿主组件），客户端通过 `definitions` 按需下发/缓存，不预置 344 个 ChatGPT 私有 `.dil.tsx` 业务组件。
4. **同步死循环防护**：因 Apple `JavaScriptCore` 无公开硬杀 API，额外在服务端编译器做确定性 AST 步数插桩（`50,000` 步微秒级熔断），作为 `hardenRealm` + 看门狗的增强层。
5. **移动端渲染底座与断点简化**：采用原生 SwiftUI（替代 Valdi），`HostContext.breakpoint` 保持 `compact | regular | expanded` 语义分档；不引入 `__dilConstants` 常量表与 ChatGPT 私有语音听写/TTS/音乐服务。
6. **状态超限策略**：保持硬失败并回滚本次交互（满足既有 L10 确定性安全测试契约），而非 OpenAI 的“内存放行、持久化静默丢键”。

---

### 5.3 客户端 1:1 差距清零状态（G1–G10 全部 10/10 落地）

对照 `webview.asar` 原文源码逐文件扫描出的 10 项客户端 1:1 差距已**全部 10/10 落地并通过跨语言回归验证**：

| 编号 | 优先级 | 状态 | 差距项 | OpenAI 实证源码行为 | `intelligent-ui` 落地实现 |
| :-: | :-: | :-: | :--- | :--- | :--- |
| **G1** | **P0 安全** | ✅ 已对齐 | **55 内建全局白名单 `Proxy` + `with(__scope)`** | `572478/dzQo.js` 55 个纯 ES 内建白名单 `j` + 只读 `Proxy` + `with(scope)` | `packages/sandbox-runtime/src/runtime-guards.ts` (`ALLOWED_INTRINSIC_GLOBALS`, `createSandboxedScopeProxy`, `buildScopedRunnerBody`) 与 `runtime.ts`、`dry-run.ts`、`IsolatedNodeVmSandboxHost` 全链路统一启用（含独立 FunctionBody 语法预检防闭合逃逸） |
| **G2** | **P0 安全** | ✅ 已对齐 | **一次性手势能力令牌 + 动作降级防提权** | Web `780372/jxgo.js` + Valdi `594327/OcZs.js:710` 单次消费 + `F1zM.js:2446` 禁普通动作 fallback 提权 | `runtime.ts`/`runtime-facades.ts`/`runtime-guards.ts` 单次消费 `InteractionCapability` + TS/Swift 双端 `ACTION_PRIVILEGE_ESCALATION` 阻断 + Web `packages/web/src/sandbox/interaction.ts` (`WebInteractionCapabilityGate` 校验 `isTrusted`/`userActivation` 与不可见态撤权) |
| **G3** | **P0 安全** | ✅ 已对齐 | **运行时原语 Props 严格白名单过滤** | `456825/FUwc.js` `c(n, a)` 按原语白名单剥离未知属性 | `runtime-guards.ts` `sanitizeAndHydrateJsx` 严格按 `ALLOWED_PROPS_LLM` / `ALLOWED_PROPS_ALL` / `SVG_ALLOWED_ATTRS` 白名单放行并剥离全部未知属性 |
| **G4** | **P0 安全** | ✅ 已对齐 | **Web 无 `allow-same-origin` 隔离 iframe 宿主** | `572478/dzQo.js` `e4()` 跨源校验 + `sandbox="allow-scripts"` + `MessageChannel` | 新增 `packages/web/src/sandbox/iframe-host.ts` (`IframeSandboxHost.fromRunnerUrl` 强制跨源 & `fromBundleSource` 不透明源 `srcdoc` CSP `default-src 'none'` + `MessageChannel`)，并在 `examples/chat-agent` Web 端默认启用 |
| **G5** | **P1 状态** | ✅ 已对齐 | **`useState({ key })` 重名消歧 + `oD6d` 校验对齐** | `572478/dzQo.js` `m()` 消歧 `key:2`/`key:3` + `oD6d.js` 允许 `null` 原型、`Reflect.ownKeys` 拦稀疏/扩充数组与 Symbol 键、数组元素计入 128 | `state-store.ts` 基于 `useId()` + `slotToKey`/`keyToSlot` 自动消歧与卸载释放；`state-guard.ts`、`validators.ts`、`ProgramStateValidator.swift` 三端统一计入数组元素并完成 `oD6d` 校验对齐 |
| **G6** | **P1 交互** | ✅ 已对齐 | **Web 表单控件 `hasPendingEvent` 乐观门控** | `612478/Oiso.js` `M()`/`q()` 修订号乐观输入门控 | 新增 `packages/web/src/components/control-events.ts` (`WebControlEventStore`) 接入 `form-controls.ts` 与 `AssistantMessageView.tsx`，与 Swift `OptimisticControlState` 双端一致 |
| **G7** | **P1 容错** | ✅ 已对齐 | **超时局部永久熔断 + 后台/可见性暂停看门狗** | `594327/OcZs.js` `failOwner` 局部熔断 + Web `e7()` / Valdi `class N` 后台暂停看门狗 | `ProgramSessionController.swift` 与 `WebProgramSessionController` 超时置 `isPermanentlyFailed` 隔离肇事卡片；Web `VisibilityAwareWatchdog` 与 Swift `SandboxWatchdog` 后台/不可见态自动挂起与恢复计时 |
| **G8** | **P1 容错** | ✅ 已对齐 | **Web 宿主逐节点 `ErrorBoundary`** | `456825/FUwc.js` `class G` + `class J` `failureTracker` | 新增 `packages/web/src/components/error-boundary.ts` (`createNodeErrorBoundary` + `NodeFailureTracker`) 与 `renderNode` 同步 `try/catch` 隔离，接入 `AssistantMessageView.tsx` |
| **G9** | **P2 性能** | ✅ 已对齐 | **队列合帧、`DataStore` 浅比较防抖与 `prewarm()`** | `594327/OcZs.js` 队尾合帧、`572478/dzQo.js` `class u` 浅比较跳过、`e3` 预热 | 双端 Controller 排队合帧（保留合并 `definitions`/`componentResults`）；`runtime.ts` `updateHostContext`/`updateComponentResults` 无变化跳过重渲染；双端沙箱提供显式 `prewarm()` |
| **G10** | **P2 完备** | ✅ 已对齐 | **运行态外部状态同步 (`updateProgramState`) 与 `useId`** | `572478/dzQo.js` `setStateSnapshot` + `DIL.useId` | `state-store.ts` (`applyExternalSnapshot`) + `runtime.ts`/`entry.ts` + Web/Swift 全链路 `updateProgramState`（原地同步/清空复位默认/无变化跳过重渲染，零强制服务端依赖）；`runtime-facades.ts` 与编译器双层暴露标准 `useId` |

---

## 六、证据文档导航

- 需逐行核对 **React 19 Reconciler HostConfig、`DIL.useState`、`oD6d`、`DataStore`/`TimeStore`、`hardenRealm()`、55 白名单 `Proxy`、跨源 Frame `e1`/`e6`、`qS01` 二进制协议与 `createSignalModule`** 原文源码：见 [openai-dil-evidence-runtime.md](openai-dil-evidence-runtime.md)。
- 需逐行核对 **一次性交互能力令牌 `jxgo`、Web `hasPendingEvent` 门控 `Oiso`、Web 宿主 Props 白名单与 `ErrorBoundary` `FUwc`、Valdi 单例 `DILSandboxWorker` 调度与局部熔断重放 `OcZs`、动作安全网关与持久化同步 `F1zM`** 原文源码：见 [openai-dil-evidence-host.md](openai-dil-evidence-host.md)。
