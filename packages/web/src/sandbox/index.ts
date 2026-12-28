import {
  type ActionEnvelope,
  type AsyncDataEnvelope,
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
  readonly stateSnapshot?: Record<string, unknown>;
  readonly emittedActions?: readonly ActionEnvelope[];
  readonly anomalies?: readonly RenderAnomaly[];
  readonly error?: { readonly code: string; readonly message: string };
}

/**
 * Singleton Web sandbox contract (isolated JS engine / Web Worker ready).
 * Mirrors `IntelligentUISandbox` on iOS and `:sandbox` on Android.
 */
export interface WebSandboxHostContract {
  mount(
    contextId: string,
    code: string,
    constants?: Record<string, unknown>,
    asyncData?: Record<string, AsyncDataEnvelope>,
    savedState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult>;
  updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    constants?: Record<string, unknown>
  ): Promise<WebSandboxStepResult>;
  updateAsyncData(
    contextId: string,
    asyncData: Record<string, AsyncDataEnvelope>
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
  exportStateSnapshot(contextId: string): Promise<Record<string, unknown>>;
  unmount(contextId: string): Promise<void>;
}

export class EmbeddedWebSandboxHost implements WebSandboxHostContract {
  private readonly host: SandboxHost;

  constructor(maxContexts = 32, maxSteps = 50_000) {
    this.host = createSandboxHost({ maxContexts, maxSteps });
  }

  async mount(
    contextId: string,
    code: string,
    constants?: Record<string, unknown>,
    asyncData?: Record<string, AsyncDataEnvelope>,
    savedState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    const res = this.host.mount(contextId, code, constants, asyncData, savedState);
    return {
      ops: res.ops,
      stateSnapshot: res.stateSnapshot,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    constants?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    const res = this.host.updateGeneration(contextId, generation, code, constants);
    return {
      ops: res.ops,
      stateSnapshot: res.stateSnapshot,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateAsyncData(
    contextId: string,
    asyncData: Record<string, AsyncDataEnvelope>
  ): Promise<WebSandboxStepResult> {
    const res = this.host.updateAsyncData(contextId, asyncData);
    return {
      ops: res.ops,
      stateSnapshot: res.stateSnapshot,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async updateHostContext(
    contextId: string,
    hostContext: PartialHostContext
  ): Promise<WebSandboxStepResult> {
    const res = this.host.updateHostContext(contextId, hostContext);
    return {
      ops: res.ops,
      stateSnapshot: res.stateSnapshot,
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
    const res = this.host.dispatchCallback(contextId, callbackId, args, isUserInteraction);
    return {
      ops: res.ops,
      stateSnapshot: res.stateSnapshot,
      emittedActions: res.emittedActions,
      anomalies: res.anomalies,
      error: res.error,
    };
  }

  async exportStateSnapshot(contextId: string): Promise<Record<string, unknown>> {
    return this.host.exportStateSnapshot(contextId);
  }

  async unmount(contextId: string): Promise<void> {
    this.host.unmount(contextId);
  }
}

/**
 * Web session controller with synchronous frame-0 fast-path for `mode: "static"` payloads
 * and background sandbox execution for `mode: "interactive"` payloads.
 */
export class WebProgramSessionController {
  readonly store = new VirtualNodeStore();
  private readonly sandbox: WebSandboxHostContract;
  private readonly contextId: string;
  private mounted = false;

  constructor(contextId: string, sandbox: WebSandboxHostContract = new EmbeddedWebSandboxHost()) {
    this.contextId = contextId;
    this.sandbox = sandbox;
  }

  async load(payload: UIProgramPayload, savedState?: Record<string, unknown>): Promise<WebSandboxStepResult> {
    if (payload.body.mode === "static") {
      if (this.mounted) {
        await this.sandbox.unmount(this.contextId);
        this.mounted = false;
      }
      this.store.apply(payload.body.ops, payload.generation);
      return { ops: payload.body.ops };
    }

    const res = this.mounted
      ? await this.sandbox.updateGeneration(this.contextId, payload.generation, payload.body.code, payload.body.constants)
      : await this.sandbox.mount(
          this.contextId,
          payload.body.code,
          payload.body.constants,
          payload.asyncData,
          savedState
        );
    this.mounted = !res.error;
    if (res.ops.length > 0) {
      this.store.apply(res.ops, payload.generation);
    }
    return res;
  }

  async dispatchCallback(callbackId: number, args: readonly PropValue[]): Promise<WebSandboxStepResult> {
    const res = await this.sandbox.dispatchCallback(this.contextId, callbackId, args, true);
    if (res.ops.length > 0) {
      this.store.apply(res.ops, this.store.generation);
    }
    return res;
  }

  async updateHostContext(hostContext: PartialHostContext): Promise<WebSandboxStepResult> {
    if (!this.mounted) return { ops: [] };
    const res = await this.sandbox.updateHostContext(this.contextId, hostContext);
    if (res.ops.length > 0) {
      this.store.apply(res.ops, this.store.generation);
    }
    return res;
  }

  async exportStateSnapshot(): Promise<Record<string, unknown>> {
    if (!this.mounted) return {};
    return this.sandbox.exportStateSnapshot(this.contextId);
  }

  async unmount(): Promise<void> {
    if (this.mounted) {
      await this.sandbox.unmount(this.contextId);
      this.mounted = false;
    }
  }
}
