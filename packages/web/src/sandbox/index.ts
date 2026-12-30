import {
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type PartialHostContext,
  type PatchOp,
  type PropValue,
  type RenderAnomaly,
} from "@intelligent-ui/protocol";
import {
  buildScopedRunnerBody,
  createSandboxHost,
  SANDBOX_SCOPE_PARAM,
  type SandboxHost,
} from "@intelligent-ui/sandbox-runtime";
import { VisibilityAwareWatchdog } from "./watchdog.js";

export { IframeSandboxHost, type IframeSandboxHostOptions } from "./iframe-host.js";
export {
  WebInteractionCapabilityGate,
  type BrowserGestureEventLike,
  type WebInteractionToken,
} from "./interaction.js";
export { WebProgramSessionController } from "./session-controller.js";
export { VisibilityAwareWatchdog } from "./watchdog.js";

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
    programState?: Record<string, unknown>,
    hostContext?: PartialHostContext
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
  updateProgramState?(
    contextId: string,
    programState: Record<string, unknown>
  ): Promise<WebSandboxStepResult>;
  dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction?: boolean
  ): Promise<WebSandboxStepResult>;
  exportProgramState(contextId: string): Promise<Record<string, unknown> | null>;
  unmount(contextId: string): Promise<void>;
  prewarm?(): Promise<void>;
}

interface NodeVmBridge {
  registerPrecompiled(
    runner: (...args: unknown[]) => unknown,
    definitions?: Record<string, (...args: unknown[]) => unknown>
  ): void;
  handleMessage(rawJson: string): string;
}

interface NodeVmHandle {
  readonly vm: {
    createContext: (sandbox: object, opts?: Record<string, unknown>) => object;
    runInContext: (code: string, ctx: object, opts?: { timeout?: number; filename?: string }) => unknown;
    compileFunction: (
      code: string,
      params?: readonly string[],
      opts?: { parsingContext?: object; filename?: string }
    ) => (...args: unknown[]) => unknown;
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
  private bridge: NodeVmBridge;
  private rpcSeq = 0;

  constructor(handle: NodeVmHandle, timeoutMs = 5000) {
    this.handle = handle;
    this.timeoutMs = timeoutMs;
    const booted = this.bootContext();
    this.vmCtx = booted.ctx;
    this.bridge = booted.bridge;
  }

  private bootContext(): { ctx: object; bridge: NodeVmBridge } {
    const ctx = this.handle.vm.createContext(Object.create(null), {
      codeGeneration: { strings: false, wasm: false },
    });
    this.handle.script.runInContext(ctx, { timeout: this.timeoutMs });
    const bridge = this.handle.vm.runInContext(
      "(() => { const b = globalThis.__IUI_SANDBOX__; delete globalThis.__IUI_SANDBOX__; return b; })()",
      ctx,
      { timeout: this.timeoutMs, filename: "web-sandbox-detach.js" }
    ) as NodeVmBridge;
    return { ctx, bridge };
  }

  private invokeHandleMessage(reqJson: string): unknown {
    const slot = `__iui_rpc_${++this.rpcSeq}__`;
    Object.defineProperty(this.vmCtx, slot, {
      value: () => this.bridge.handleMessage(reqJson),
      configurable: true,
      enumerable: false,
    });
    try {
      return this.handle.vm.runInContext(
        `(() => { const fn = globalThis[${JSON.stringify(slot)}]; delete globalThis[${JSON.stringify(slot)}]; return fn(); })()`,
        this.vmCtx,
        { timeout: this.timeoutMs, filename: "web-sandbox-rpc.js" }
      );
    } finally {
      try {
        delete (this.vmCtx as Record<string, unknown>)[slot];
      } catch {}
    }
  }

  private sendRpc(
    payload: Record<string, unknown>,
    precompileCode?: string,
    precompileDefinitions?: Record<string, string>
  ): WebSandboxStepResult {
    try {
      if (precompileCode !== undefined) {
        const compileScoped = (source: string, filename: string) => {
          this.handle.vm.compileFunction(`"use strict";\n${source}`, [], {
            parsingContext: this.vmCtx,
            filename,
          });
          return this.handle.vm.compileFunction(buildScopedRunnerBody(source), [SANDBOX_SCOPE_PARAM], {
            parsingContext: this.vmCtx,
            filename,
          });
        };
        const runner = compileScoped(precompileCode, "web-sandbox-program.js");
        const defsEntries = Object.entries(precompileDefinitions ?? {});
        const compiledDefs: Record<string, (...args: unknown[]) => unknown> | undefined =
          defsEntries.length > 0 ? Object.create(null) : undefined;
        if (compiledDefs) {
          for (const [name, src] of defsEntries) {
            compiledDefs[name] = compileScoped(src, `web-sandbox-def-${name}.js`);
          }
        }
        this.bridge.registerPrecompiled(runner, compiledDefs);
      }
      const reqJson = JSON.stringify(payload);
      const rawOut = this.invokeHandleMessage(reqJson);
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
        const booted = this.bootContext();
        this.vmCtx = booted.ctx;
        this.bridge = booted.bridge;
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
    programState?: Record<string, unknown>,
    hostContext?: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc(
      { method: "mount", contextId, code: "__precompiled__", definitions, componentResults, programState, hostContext },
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

  async updateProgramState(
    contextId: string,
    programState: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateProgramState", contextId, programState });
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "dispatchCallback", contextId, callbackId, args, isUserInteraction });
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown> | null> {
    try {
      const reqJson = JSON.stringify({ method: "exportProgramState", contextId });
      const rawOut = this.invokeHandleMessage(reqJson);
      if (typeof rawOut !== "string") return null;
      const parsed = JSON.parse(rawOut) as { state?: Record<string, unknown> | null };
      return parsed.state && typeof parsed.state === "object" ? parsed.state : null;
    } catch {
      return null;
    }
  }

  async prewarm(): Promise<void> {
    // VM context is already booted eagerly during construction.
  }

  async unmount(contextId: string): Promise<void> {
    this.sendRpc({ method: "unmount", contextId });
  }
}

/**
 * Browser Web Worker sandbox host running the bundled hardened `sandbox-runtime.js` off the UI
 * thread with a visibility-aware watchdog that pauses while hidden and respawns wedged Workers cleanly.
 */
export class WebWorkerSandboxHost implements WebSandboxHostContract {
  private readonly workerScriptUrl: string;
  private readonly timeoutMs: number;
  private readonly ownsBlobUrl: boolean;
  private readonly watchdog = new VisibilityAwareWatchdog();
  private worker: Worker | null = null;
  private disposed = false;
  private nextReqId = 1;
  private pending = new Map<number, { resolve: (val: unknown) => void; timerId: number }>();

  constructor(workerScriptUrl: string, timeoutMs = 5000, ownsBlobUrl = false) {
    this.workerScriptUrl = workerScriptUrl;
    this.timeoutMs = timeoutMs;
    this.ownsBlobUrl = ownsBlobUrl;
  }

  /** Creates a Blob-URL Web Worker from a bundled `sandbox-runtime.js` source string. */
  static fromBundleSource(runtimeSource: string, timeoutMs = 5000): WebWorkerSandboxHost {
    const workerGlue = `${runtimeSource}\n(function() {\n  var bridge = globalThis.__IUI_SANDBOX__;\n  try { delete globalThis.__IUI_SANDBOX__; } catch (e) {}\n  self.onmessage = function(ev) {\n    var msg = ev.data || {};\n    var out = bridge.handleMessage(msg.json || "{}");\n    self.postMessage({ id: msg.id, json: out });\n  };\n})();\n`;
    const blob = new Blob([workerGlue], { type: "application/javascript" });
    return new WebWorkerSandboxHost(URL.createObjectURL(blob), timeoutMs, true);
  }

  async prewarm(): Promise<void> {
    if (this.disposed) return;
    await this.sendRpc({ method: "getContextCount" });
  }

  dispose(): void {
    this.disposed = true;
    this.recycleWorker({ ops: [], error: { code: "WORKER_DISPOSED", message: "Web Worker sandbox host was disposed" } });
    this.watchdog.dispose();
    if (this.ownsBlobUrl) {
      try {
        URL.revokeObjectURL(this.workerScriptUrl);
      } catch {}
    }
  }

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(this.workerScriptUrl);
    w.onmessage = (ev: MessageEvent) => {
      const data = ev.data as { id?: number; json?: string } | undefined;
      if (!data || typeof data.id !== "number") return;
      const entry = this.pending.get(data.id);
      if (!entry) return;
      this.watchdog.cancel(entry.timerId);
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
      this.watchdog.cancel(entry.timerId);
      entry.resolve(failurePayload);
    }
    this.pending.clear();
  }

  private sendRpc<T = WebSandboxStepResult>(payload: Record<string, unknown>): Promise<T> {
    if (this.disposed) {
      return Promise.resolve({
        ops: [],
        error: { code: "WORKER_DISPOSED", message: "Web Worker sandbox host was disposed" },
      } as T);
    }
    return new Promise((resolve) => {
      const w = this.ensureWorker();
      const id = this.nextReqId++;
      const timerId = this.watchdog.schedule(this.timeoutMs, () => {
        this.recycleWorker({
          ops: [],
          error: { code: "SANDBOX_TIMEOUT", message: `Web Worker timed out after ${this.timeoutMs}ms` },
        });
      });
      this.pending.set(id, { resolve: resolve as (val: unknown) => void, timerId });
      w.postMessage({ id, json: JSON.stringify(payload) });
    });
  }

  async mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>,
    hostContext?: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "mount", contextId, code, definitions, componentResults, programState, hostContext });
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

  async updateProgramState(
    contextId: string,
    programState: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "updateProgramState", contextId, programState });
  }

  async dispatchCallback(
    contextId: string,
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.sendRpc({ method: "dispatchCallback", contextId, callbackId, args, isUserInteraction });
  }

  async exportProgramState(contextId: string): Promise<Record<string, unknown> | null> {
    const res = await this.sendRpc<{ state?: Record<string, unknown> | null }>({
      method: "exportProgramState",
      contextId,
    });
    return res?.state && typeof res.state === "object" ? res.state : null;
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
    programState?: Record<string, unknown>,
    hostContext?: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.mount(contextId, code, definitions, componentResults, programState, hostContext);
    const resolvedHost = hostContext
      ? {
          theme: hostContext.theme ?? "light",
          breakpoint: hostContext.breakpoint ?? "compact",
          locale: hostContext.locale ?? "en-US",
        }
      : undefined;
    const res = this.fallbackHost!.mount(contextId, code, definitions, componentResults, programState, resolvedHost);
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

  async updateProgramState(
    contextId: string,
    programState: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    if (this.isolatedVm) return this.isolatedVm.updateProgramState(contextId, programState);
    const res = this.fallbackHost!.updateProgramState(contextId, programState);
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

  async exportProgramState(contextId: string): Promise<Record<string, unknown> | null> {
    if (this.isolatedVm) return this.isolatedVm.exportProgramState(contextId);
    return this.fallbackHost!.exportProgramState(contextId);
  }

  async prewarm(): Promise<void> {
    if (this.isolatedVm) await this.isolatedVm.prewarm();
  }

  async unmount(contextId: string): Promise<void> {
    if (this.isolatedVm) return this.isolatedVm.unmount(contextId);
    this.fallbackHost!.unmount(contextId);
  }
}
