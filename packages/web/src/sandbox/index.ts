import { CallbackHandles } from "./callbacks.js";
import {
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type PartialHostContext,
  type PatchOp,
  type PropValue,
  type RenderAnomaly,
  type UIProgramPayload,
  VirtualNodeStore,
} from "@intelligent-ui/protocol";
import { createSandboxHost, type SandboxHost } from "@intelligent-ui/sandbox-runtime";

export interface WebSandboxStepResult {
  readonly ops: readonly PatchOp[];
  readonly programState?: Record<string, unknown>;
  readonly accessedComponentResultIds?: readonly string[];
  readonly emittedActions?: readonly ActionEnvelope[];
  readonly anomalies?: readonly RenderAnomaly[];
  readonly error?: { readonly code: string; readonly message: string };
}

/**
 * Singleton Web sandbox contract (isolated JS engine / Web Worker / hardened Node VM).
 * Mirrors `IntelligentUISandbox` on iOS and `:sandbox` on Android.
 */
export interface WebSandboxHostContract {
  mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult>;
  updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult>;
  updateComponentResults(
    contextId: string,
    componentResults: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult>;
  updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult>;
  dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction?: boolean
  ): Promise<WebSandboxStepResult>;
  exportProgramState(contextId: string): Promise<Record<string, unknown>>;
  unmount(contextId: string): Promise<void>;
}

interface NodeVmHandle {
  readonly vm: {
    createContext: (sandbox: object, opts?: Record<string, unknown>) => object;
    runInContext: (code: string, ctx: object, opts?: { timeout?: number; filename?: string }) => unknown;
    Script: new (code: string, opts?: { filename?: string }) => {
      runInContext: (ctx: object, opts?: { timeout?: number }) => unknown;
    };
  };
  readonly script: { runInContext: (ctx: object, opts?: { timeout?: number }) => unknown };
}

let cachedWebNodeVm: NodeVmHandle | null | undefined;

function getNodeVmHandle(): NodeVmHandle | null {
  if (cachedWebNodeVm !== undefined) return cachedWebNodeVm;
  try {
    const proc = (
      globalThis as {
        process?: { getBuiltinModule?: (id: string) => unknown };
      }
    ).process;
    if (!proc || typeof proc.getBuiltinModule !== "function") {
      cachedWebNodeVm = null;
      return null;
    }
    const vmMod = proc.getBuiltinModule("node:vm") as NodeVmHandle["vm"] | undefined;
    const fsMod = proc.getBuiltinModule("node:fs") as { readFileSync: (p: string, enc: string) => string } | undefined;
    const modUtil = proc.getBuiltinModule("node:module") as
      | { createRequire: (url: string) => { resolve: (id: string) => string } }
      | undefined;
    if (!vmMod || !fsMod || !modUtil) {
      cachedWebNodeVm = null;
      return null;
    }
    const req = modUtil.createRequire(import.meta.url);
    const bundlePath = req.resolve("@intelligent-ui/sandbox-runtime/bundle");
    const bundleSrc = fsMod.readFileSync(bundlePath, "utf8");
    const script = new vmMod.Script(bundleSrc, { filename: "sandbox-runtime.js" });
    cachedWebNodeVm = { vm: vmMod, script };
    return cachedWebNodeVm;
  } catch {
    cachedWebNodeVm = null;
    return null;
  }
}

/**
 * Isolated V8 `node:vm` sandbox host for Node.js/SSR servers (`codeGeneration.strings=false`,
 * full `hardenRealm()`, zero host-realm objects crossing the JSON boundary, and hard timeout).
 */
export class IsolatedNodeVmSandboxHost implements WebSandboxHostContract {
  private readonly handle: NodeVmHandle;
  private readonly timeoutMs: number;
  private vmCtx: object;

  constructor(handle: NodeVmHandle, timeoutMs = 5000) {
    this.handle = handle;
    this.timeoutMs = timeoutMs;
    this.vmCtx = this.bootContext();
  }

  private bootContext(): object {
    const ctx = this.handle.vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    this.handle.script.runInContext(ctx, { timeout: this.timeoutMs });
    return ctx;
  }

  private sendRpc(
    payload: Record<string, unknown>,
    precompileCode?: string,
    precompileDefinitions?: Record<string, string>
  ): WebSandboxStepResult {
    try {
      if (precompileCode !== undefined) {
        const defEntries = Object.entries(precompileDefinitions ?? {});
        const defsExpr =
          defEntries.length > 0
            ? `{${defEntries
                .map(
                  ([name, src]) =>
                    `${JSON.stringify(name)}: function(__iui, __budget, globalThis, window, self, Function) {"use strict";\n${src}\n}`
                )
                .join(",\n")}}`
            : "undefined";
        this.handle.vm.runInContext(
          `__IUI_SANDBOX__.registerPrecompiled(function(__iui, __budget, globalThis, window, self, Function) {"use strict";\n${precompileCode}\n}, ${defsExpr});`,
          this.vmCtx,
          { timeout: this.timeoutMs, filename: "web-sandbox-program.js" }
        );
      }
      const reqJson = JSON.stringify(payload);
      const rawOut = this.handle.vm.runInContext(
        `__IUI_SANDBOX__.handleMessage(${JSON.stringify(reqJson)})`,
        this.vmCtx,
        { timeout: this.timeoutMs, filename: "web-sandbox-rpc.js" }
      );
      if (typeof rawOut !== "string") {
        return { ops: [], error: { code: "SANDBOX_RUNTIME_ERROR", message: "Sandbox returned non-string response" } };
      }
      const parsed = JSON.parse(rawOut) as WebSandboxStepResult;
      return {
        ops: parsed.ops ?? [],
        programState: parsed.programState,
        accessedComponentResultIds: parsed.accessedComponentResultIds,
        emittedActions: parsed.emittedActions,
        anomalies: parsed.anomalies,
        error: parsed.error,
      };
    } catch (err) {
      const e = err as Error & { code?: string };
      if (e?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(e?.message ?? "")) {
        this.vmCtx = this.bootContext();
        return {
          ops: [],
          error: { code: "SANDBOX_TIMEOUT", message: `Sandbox execution timed out after ${this.timeoutMs}ms` },
        };
      }
      return {
        ops: [],
        error: { code: e?.code ?? "SANDBOX_RUNTIME_ERROR", message: e?.message ?? String(err) },
      };
    }
  }

  async mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc(
      { method: "mount", contextId, code: "__precompiled__", definitions, componentResults, programState },
      code,
      definitions
    );
  }

  async updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc(
      { method: "updateGeneration", contextId, generation, code: "__precompiled__", definitions, componentResults },
      code,
      definitions
    );
  }

  async updateComponentResults(
    contextId: string,
    componentResults: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateComponentResults", contextId, componentResults });
  }

  async updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateHostContext", contextId, hostContext });
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "dispatchCallback", contextId, callbackId, args, isUserInteraction });
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown>> {
    try {
      const reqJson = JSON.stringify({ method: "exportProgramState", contextId });
      const rawOut = this.handle.vm.runInContext(
        `__IUI_SANDBOX__.handleMessage(${JSON.stringify(reqJson)})`,
        this.vmCtx,
        { timeout: this.timeoutMs }
      );
      if (typeof rawOut !== "string") return {};
      const parsed = JSON.parse(rawOut) as { state?: Record<string, unknown> };
      return parsed.state && typeof parsed.state === "object" ? parsed.state : {};
    } catch {
      return {};
    }
  }

  async unmount(contextId: string): Promise<void> {
    this.sendRpc({ method: "unmount", contextId });
  }
}

/**
 * Browser Web Worker sandbox host running the bundled hardened `sandbox-runtime.js` off the UI
 * thread with a 5s watchdog that terminates and respawns wedged Workers cleanly.
 */
export class WebWorkerSandboxHost implements WebSandboxHostContract {
  private readonly workerScriptUrl: string;
  private readonly timeoutMs: number;
  private worker: Worker | null = null;
  private nextReqId = 1;
  private pending = new Map<
    number,
    { resolve: (val: unknown) => void; timer: ReturnType<typeof setTimeout> }
  >();

  constructor(workerScriptUrl: string, timeoutMs = 5000) {
    this.workerScriptUrl = workerScriptUrl;
    this.timeoutMs = timeoutMs;
  }

  /** Creates a Blob-URL Web Worker from a bundled `sandbox-runtime.js` source string. */
  static fromBundleSource(runtimeSource: string, timeoutMs = 5000): WebWorkerSandboxHost {
    const workerGlue = `${runtimeSource}\nself.onmessage = function(ev) {\n  var msg = ev.data || {};\n  var out = globalThis.__IUI_SANDBOX__.handleMessage(msg.json || "{}");\n  self.postMessage({ id: msg.id, json: out });\n};\n`;
    const blob = new Blob([workerGlue], { type: "application/javascript" });
    return new WebWorkerSandboxHost(URL.createObjectURL(blob), timeoutMs);
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(this.workerScriptUrl);
    w.onmessage = (ev: MessageEvent) => {
      const data = ev.data as { id?: number; json?: string } | undefined;
      if (!data || typeof data.id !== "number") return;
      const entry = this.pending.get(data.id);
      if (!entry) return;
      clearTimeout(entry.timer);
      this.pending.delete(data.id);
      try {
        entry.resolve(JSON.parse(data.json || "{}"));
      } catch {
        entry.resolve({ ops: [], error: { code: "RPC_DECODE_FAILED", message: "Invalid JSON from Worker" } });
      }
    };
    w.onerror = (err) => {
      this.recycleWorker({ ops: [], error: { code: "WORKER_ERROR", message: err.message || "Worker crashed" } });
    };
    this.worker = w;
    return w;
  }

  private recycleWorker(failurePayload: WebSandboxStepResult): void {
    const old = this.worker;
    this.worker = null;
    try {
      old?.terminate();
    } catch {}
    for (const [, entry] of this.pending) {
      clearTimeout(entry.timer);
      entry.resolve(failurePayload);
    }
    this.pending.clear();
  }

  private sendRpc<T = WebSandboxStepResult>(payload: Record<string, unknown>): Promise<T> {
    return new Promise((resolve) => {
      const w = this.ensureWorker();
      const id = this.nextReqId++;
      const timer = setTimeout(() => {
        this.recycleWorker({
          ops: [],
          error: { code: "SANDBOX_TIMEOUT", message: `Web Worker timed out after ${this.timeoutMs}ms` },
        });
      }, this.timeoutMs);
      this.pending.set(id, { resolve: resolve as (val: unknown) => void, timer });
      w.postMessage({ id, json: JSON.stringify(payload) });
    });
  }

  async mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "mount", contextId, code, definitions, componentResults, programState });
  }

  async updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateGeneration", contextId, generation, code, definitions, componentResults });
  }

  async updateComponentResults(
    contextId: string,
    componentResults: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateComponentResults", contextId, componentResults });
  }

  async updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateHostContext", contextId, hostContext });
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "dispatchCallback", contextId, callbackId, args, isUserInteraction });
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown>> {
    const res = await this.sendRpc<{ state?: Record<string, unknown> }>({
      method: "exportProgramState",
      contextId,
    });
    return res?.state && typeof res.state === "object" ? res.state : {};
  }

  async unmount(contextId: string): Promise<void> {
    await this.sendRpc({ method: "unmount", contextId });
  }
}

/**
 * Default Web sandbox host: automatically uses an isolated hardened Node `vm` realm when running
 * on Node.js (zero host-realm execution, `codeGeneration.strings=false`, hard 5s timeout),
 * or falls back to an in-process sandbox host only in browser test environments without a Worker.
 * Production browser apps should pass `WebWorkerSandboxHost` to run untrusted code off-thread.
 */
export class EmbeddedWebSandboxHost implements WebSandboxHostContract {
  private readonly isolatedVm: IsolatedNodeVmSandboxHost | null;
  private readonly fallbackHost: SandboxHost | null;

  constructor(maxContexts = 32, maxSteps = 50_000, options: { allowInProcessBrowserHost?: boolean } = {}) {
    const vmHandle = getNodeVmHandle();
    if (vmHandle) {
      this.isolatedVm = new IsolatedNodeVmSandboxHost(vmHandle, 5000);
      this.fallbackHost = null;
    } else {
      if (typeof window !== "undefined" && !options.allowInProcessBrowserHost) {
        throw new Error(
          "EmbeddedWebSandboxHost refuses unisolated execution in a browser window; pass WebWorkerSandboxHost or explicitly set allowInProcessBrowserHost: true for local tests."
        );
      }
      this.isolatedVm = null;
      this.fallbackHost = createSandboxHost({ maxContexts, maxSteps });
    }
  }

  async mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.mount(contextId, code, definitions, componentResults, programState);
    const res = this.fallbackHost!.mount(contextId, code, definitions, componentResults, programState);
    return {
      ops: res.ops,
      programState: res.programState,
      accessedComponentResultIds: res.accessedComponentResultIds,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.updateGeneration(contextId, generation, code, definitions, componentResults);
    const res = this.fallbackHost!.updateGeneration(contextId, generation, code, definitions, undefined, componentResults);
    return {
      ops: res.ops,
      programState: res.programState,
      accessedComponentResultIds: res.accessedComponentResultIds,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateComponentResults(
    contextId: string,
    componentResults: Record<string, ComponentResultEnvelope>
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.updateComponentResults(contextId, componentResults);
    const res = this.fallbackHost!.updateComponentResults(contextId, componentResults);
    return {
      ops: res.ops,
      programState: res.programState,
      accessedComponentResultIds: res.accessedComponentResultIds,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.updateHostContext(contextId, hostContext);
    const res = this.fallbackHost!.updateHostContext(contextId, hostContext);
    return {
      ops: res.ops,
      programState: res.programState,
      accessedComponentResultIds: res.accessedComponentResultIds,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.dispatchCallback(contextId, callbackId, args, isUserInteraction);
    const res = this.fallbackHost!.dispatchCallback(contextId, callbackId, args, isUserInteraction);
    return {
      ops: res.ops,
      programState: res.programState,
      accessedComponentResultIds: res.accessedComponentResultIds,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown>> {
    if (this.isolatedVm) return this.isolatedVm.exportProgramState(contextId);
    return this.fallbackHost!.exportProgramState(contextId);
  }

  async unmount(contextId: string): Promise<void> {
    if (this.isolatedVm) return this.isolatedVm.unmount(contextId);
    this.fallbackHost!.unmount(contextId);
  }
}

/**
 * Web session controller running every compiled `UIProgramPayload` through a single unified
 * sandbox path with automatic incremental Tree Diff (`PatchOp[]`), Stale-While-Error retention,
 * and transparent auto-remount on LRU eviction / Worker recycle (`CONTEXT_NOT_FOUND`).
 */
export class WebProgramSessionController {
  readonly store = new VirtualNodeStore();
  private readonly sandbox: WebSandboxHostContract;
  private readonly contextId: string;
  private mounted = false;
  private lastPayload: UIProgramPayload | null = null;
  private lastDefinitions: Record<string, string> | undefined;
  private lastComponentResults: Record<string, ComponentResultEnvelope> | undefined;
  private programState: Record<string, unknown> | undefined;

  constructor(contextId: string, sandbox: WebSandboxHostContract = new EmbeddedWebSandboxHost()) {
    this.contextId = contextId;
    this.sandbox = sandbox;
  }

  get isMounted(): boolean {
    return this.mounted;
  }

  private readonly callbacks = new CallbackHandles();
  private serial: Promise<void> = Promise.resolve();
  private host: PartialHostContext | undefined;

  // Keep a remount, handler translation and publication in the same FIFO.
  // An exception in one request must not poison the next operation.
  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.serial.then(operation);
    this.serial = result.then(() => {}, () => {});
    return result;
  }

  private publish(result: WebSandboxStepResult, generation = this.store.generation): WebSandboxStepResult {
    if (result.error) return result;
    if (result.programState) this.programState = result.programState;
    const ops = this.callbacks.apply(this.store, result.ops, generation);
    return ops === result.ops ? result : { ...result, ops };
  }

  private async mountCached(recovery: boolean): Promise<WebSandboxStepResult> {
    const payload = this.lastPayload!;
    this.mounted = false;
    this.callbacks.active.clear();
    const mounted = await this.sandbox.mount(
      this.contextId, payload.code, this.lastDefinitions, this.lastComponentResults, this.programState
    );
    if (mounted.error) return mounted;
    this.mounted = true;
    this.store.reset();
    let result = this.publish(mounted, payload.generation);
    if (this.host) {
      const update = this.publish(await this.sandbox.updateHostContext(this.contextId, this.host));
      if (update.error) return update;
      result = { ...result, ...update, ops: [...result.ops, ...update.ops] };
    }
    return recovery ? { ...result, emittedActions: [] } : result;
  }

  load(payload: UIProgramPayload, programState?: Record<string, unknown>): Promise<WebSandboxStepResult> {
    return this.enqueue(() => this.loadOrdered(payload, programState));
  }

  private async loadOrdered(payload: UIProgramPayload, programState?: Record<string, unknown>): Promise<WebSandboxStepResult> {
    if (this.lastPayload && payload.programId !== this.lastPayload.programId) {
      if (this.mounted) await this.sandbox.unmount(this.contextId);
      this.mounted = false;
      this.lastDefinitions = undefined;
      this.lastComponentResults = undefined;
      this.programState = undefined;
      this.callbacks.active.clear();
      this.store.reset();
    }
    if (this.mounted && payload.generation < this.store.generation) return { ops: [] };
    if (programState) this.programState = programState;
    this.lastPayload = payload;
    if (payload.definitions !== undefined) {
      this.lastDefinitions = { ...(this.lastDefinitions ?? {}), ...payload.definitions };
    }
    if (payload.componentResults !== undefined) {
      const merged = { ...(this.lastComponentResults ?? {}) };
      for (const [k, v] of Object.entries(payload.componentResults)) {
        if (v?.status === "pending" && merged[k] && merged[k]!.status !== "pending") {
          continue;
        }
        merged[k] = v;
      }
      this.lastComponentResults = merged;
    }
    if (!this.mounted) return this.mountCached(false);
    const result = await this.sandbox.updateGeneration(
      this.contextId, payload.generation, payload.code, payload.definitions, payload.componentResults
    );
    if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
    return this.publish(result, payload.generation);
  }

  updateComponentResults(componentResults: Record<string, ComponentResultEnvelope>): Promise<WebSandboxStepResult> {
    return this.enqueue(async () => {
      this.lastComponentResults = { ...this.lastComponentResults, ...componentResults };
      if (!this.mounted) return { ops: [] };
      const result = await this.sandbox.updateComponentResults(this.contextId, componentResults);
      if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
      return this.publish(result);
    });
  }

  dispatchCallback(callbackId: number, args: readonly PropValue[]): Promise<WebSandboxStepResult> {
    return this.enqueue(async () => {
      const target = this.callbacks.active.get(callbackId);
      const stale = { ops: [], error: { code: "CALLBACK_NOT_FOUND", message: "The rendered control has expired" } };
      if (!this.mounted || !target) return stale;
      const result = await this.sandbox.dispatchCallback(this.contextId, target.wire, args, true);
      if (result.error?.code !== "CONTEXT_NOT_FOUND") return this.publish(result);
      const previous = this.callbacks.localIdentity(this.store, this.programState);
      const restored = await this.mountCached(true);
      if (restored.error) return restored;
      if (!previous || previous !== this.callbacks.localIdentity(this.store, this.programState)) {
        return { ...restored, error: stale.error };
      }
      // Only a verified local state transition can be resumed. The restored
      // closure never inherits permission to dispatch actions on a host.
      const update = this.publish(await this.sandbox.dispatchCallback(this.contextId, target.wire, args, false));
      const blocked = update.error?.code === "ACTION_GESTURE_REQUIRED" || !!update.emittedActions?.length;
      return { ...update, ops: [...restored.ops, ...update.ops], emittedActions: [],
        ...(blocked ? { error: stale.error } : {}) };
    });
  }

  updateHostContext(hostContext: PartialHostContext): Promise<WebSandboxStepResult> {
    return this.enqueue(async () => {
      this.host = { ...this.host, ...hostContext };
      if (!this.mounted) return { ops: [] };
      const result = await this.sandbox.updateHostContext(this.contextId, hostContext);
      if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
      return this.publish(result);
    });
  }

  exportProgramState(): Promise<Record<string, unknown>> {
    return this.enqueue(async () => {
      if (!this.mounted) return this.programState ?? {};
      const live = await this.sandbox.exportProgramState(this.contextId);
      if (live && Object.keys(live).length > 0) this.programState = live;
      return this.programState ?? {};
    });
  }

  unmount(): Promise<void> {
    return this.enqueue(async () => {
      if (this.mounted) await this.sandbox.unmount(this.contextId);
      this.mounted = false;
      this.callbacks.active.clear();
    });
  }
}
