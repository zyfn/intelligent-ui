import { CallbackHandles } from "./callbacks.js";
import {
  PRIMITIVE_BY_TAG,
  VirtualNodeStore,
  type ComponentResultEnvelope,
  type PartialHostContext,
  type PropValue,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";
import { mergeComponentResults } from "@intelligent-ui/sandbox-runtime";
import { EmbeddedWebSandboxHost, type WebSandboxHostContract, type WebSandboxStepResult } from "./index.js";

function mergeOptionalDefinitions(
  base: Record<string, string> | undefined,
  incoming: Record<string, string> | undefined
): Record<string, string> | undefined {
  if (!incoming) return base;
  return { ...(base ?? {}), ...incoming };
}

function mergeOptionalComponentResults(
  base: Record<string, ComponentResultEnvelope> | undefined,
  incoming: Record<string, ComponentResultEnvelope> | undefined
): Record<string, ComponentResultEnvelope> | undefined {
  if (!incoming) return base;
  return mergeComponentResults(base ?? {}, incoming);
}

type PendingOp =
  | {
      readonly kind: "load";
      payload: UIProgramPayload;
      programState?: Record<string, unknown>;
      readonly resolvers: Array<(r: WebSandboxStepResult) => void>;
    }
  | {
      readonly kind: "componentResults";
      batch: Record<string, ComponentResultEnvelope>;
      readonly resolvers: Array<(r: WebSandboxStepResult) => void>;
    }
  | {
      readonly kind: "hostContext";
      patch: PartialHostContext;
      readonly resolvers: Array<(r: WebSandboxStepResult) => void>;
    }
  | {
      readonly kind: "programState";
      state: Record<string, unknown>;
      readonly resolvers: Array<(r: WebSandboxStepResult) => void>;
    }
  | {
      readonly kind: "callback";
      readonly callbackId: number;
      readonly args: readonly PropValue[];
      readonly isUserInteraction: boolean;
      readonly resolvers: Array<(r: WebSandboxStepResult) => void>;
    }
  | {
      readonly kind: "exportState";
      readonly resolvers: Array<(r: Record<string, unknown>) => void>;
    }
  | {
      readonly kind: "unmount";
      readonly resolvers: Array<() => void>;
    };

/**
 * Web session controller running every compiled `UIProgramPayload` through a single unified
 * sandbox path with automatic incremental Tree Diff (`PatchOp[]`), Stale-While-Error retention,
 * barrier-safe adjacent queue coalescing, per-owner timeout circuit breaking, and transparent
 * auto-remount on LRU eviction / frame recycle (`CONTEXT_NOT_FOUND`).
 */
export class WebProgramSessionController {
  readonly store = new VirtualNodeStore();
  private readonly sandbox: WebSandboxHostContract;
  private readonly contextId: string;
  private mounted = false;
  private permanentlyFailed = false;
  private failedProgramId: string | null = null;
  private lastPayload: UIProgramPayload | null = null;
  private lastDefinitions: Record<string, string> | undefined;
  private lastComponentResults: Record<string, ComponentResultEnvelope> | undefined;
  private unsyncedDefinitions: Record<string, string> | undefined;
  private unsyncedComponentResults: Record<string, ComponentResultEnvelope> | undefined;
  private programState: Record<string, unknown> | undefined;
  private readonly callbacks = new CallbackHandles();
  private host: PartialHostContext | undefined;
  private readonly queue: PendingOp[] = [];
  private draining = false;

  constructor(contextId: string, sandbox: WebSandboxHostContract = new EmbeddedWebSandboxHost()) {
    this.contextId = contextId;
    this.sandbox = sandbox;
  }

  get isMounted(): boolean {
    return this.mounted;
  }

  get isPermanentlyFailed(): boolean {
    return this.permanentlyFailed;
  }

  private pump(): void {
    if (this.draining) return;
    this.draining = true;
    void (async () => {
      try {
        while (this.queue.length > 0) {
          const op = this.queue.shift()!;
          switch (op.kind) {
            case "load": {
              const res = await this.loadOrdered(op.payload, op.programState);
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "componentResults": {
              const res = await this.runComponentResults(op.batch);
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "hostContext": {
              const res = await this.runHostContext(op.patch);
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "programState": {
              const res = await this.runProgramState(op.state);
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "callback": {
              const res = await this.runCallback(op.callbackId, op.args, op.isUserInteraction);
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "exportState": {
              const res = await this.runExportState();
              for (const resolve of op.resolvers) resolve(res);
              break;
            }
            case "unmount": {
              await this.runUnmount();
              for (const resolve of op.resolvers) resolve();
              break;
            }
          }
        }
      } finally {
        this.draining = false;
        if (this.queue.length > 0) this.pump();
      }
    })();
  }

  private failedResult(): WebSandboxStepResult {
    return {
      ops: [],
      error: {
        code: "SANDBOX_TIMEOUT",
        message: "Program session was quarantined after a sandbox timeout",
      },
    };
  }

  private recordTerminalFailure(result: WebSandboxStepResult, programId?: string): WebSandboxStepResult {
    if (result.error?.code === "SANDBOX_TIMEOUT") {
      this.permanentlyFailed = true;
      this.failedProgramId = programId ?? this.lastPayload?.programId ?? this.failedProgramId;
      this.mounted = false;
      this.callbacks.active.clear();
    }
    return result;
  }

  private publish(result: WebSandboxStepResult, generation = this.store.generation): WebSandboxStepResult {
    if (result.error) return this.recordTerminalFailure(result);
    if (result.programState) this.programState = result.programState;
    const ops = this.callbacks.apply(this.store, result.ops, generation);
    return ops === result.ops ? result : { ...result, ops };
  }

  private clearSessionState(): void {
    this.mounted = false;
    this.permanentlyFailed = false;
    this.failedProgramId = null;
    this.lastPayload = null;
    this.lastDefinitions = undefined;
    this.lastComponentResults = undefined;
    this.unsyncedDefinitions = undefined;
    this.unsyncedComponentResults = undefined;
    this.programState = undefined;
    this.callbacks.active.clear();
    this.store.reset();
  }

  private async mountPayload(
    payload: UIProgramPayload,
    definitions: Record<string, string> | undefined,
    componentResults: Record<string, ComponentResultEnvelope> | undefined,
    recovery: boolean
  ): Promise<WebSandboxStepResult> {
    const mounted = await this.sandbox.mount(
      this.contextId,
      payload.code,
      definitions,
      componentResults,
      this.programState,
      this.host
    );
    if (mounted.error) return this.recordTerminalFailure(mounted, payload.programId);
    this.mounted = true;
    this.callbacks.active.clear();
    this.store.reset();
    const result = this.publish(mounted, payload.generation);
    return recovery ? { ...result, emittedActions: [] } : result;
  }

  private async mountCached(recovery: boolean): Promise<WebSandboxStepResult> {
    const payload = this.lastPayload!;
    this.mounted = false;
    return this.mountPayload(payload, this.lastDefinitions, this.lastComponentResults, recovery);
  }

  load(payload: UIProgramPayload, programState?: Record<string, unknown>): Promise<WebSandboxStepResult> {
    return new Promise<WebSandboxStepResult>((resolve) => {
      const tail = this.queue[this.queue.length - 1];
      if (tail && tail.kind === "load" && tail.payload.programId === payload.programId) {
        // Coalesce adjacent streaming frames for the same program without crossing barriers.
        const mergedDefinitions = mergeOptionalDefinitions(tail.payload.definitions, payload.definitions);
        const mergedResults = mergeOptionalComponentResults(tail.payload.componentResults, payload.componentResults);
        tail.payload =
          payload.generation >= tail.payload.generation
            ? {
                ...payload,
                ...(mergedDefinitions ? { definitions: mergedDefinitions } : {}),
                ...(mergedResults ? { componentResults: mergedResults } : {}),
              }
            : {
                ...tail.payload,
                ...(mergedDefinitions ? { definitions: mergedDefinitions } : {}),
                ...(mergedResults ? { componentResults: mergedResults } : {}),
              };
        if (programState !== undefined) tail.programState = programState;
        tail.resolvers.push(resolve);
      } else {
        this.queue.push({ kind: "load", payload, programState, resolvers: [resolve] });
      }
      this.pump();
    });
  }

  private async loadOrdered(
    payload: UIProgramPayload,
    programState?: Record<string, unknown>
  ): Promise<WebSandboxStepResult> {
    const switchedProgram =
      (this.lastPayload && payload.programId !== this.lastPayload.programId) ||
      (this.failedProgramId !== null && payload.programId !== this.failedProgramId);
    if (switchedProgram) {
      if (this.mounted) await this.sandbox.unmount(this.contextId);
      this.clearSessionState();
    }
    if (this.permanentlyFailed) return this.failedResult();
    if (this.mounted && payload.generation < this.store.generation) return { ops: [] };

    if (payload.requiredPrimitives?.length) {
      const unsupported = payload.requiredPrimitives.filter((tag) => !PRIMITIVE_BY_TAG.has(tag));
      if (unsupported.length > 0) {
        return {
          ops: [],
          error: {
            code: "UNSUPPORTED_PRIMITIVE",
            message: `Unsupported required primitive(s): ${unsupported.join(", ")}`,
          },
        };
      }
    }

    if (programState) this.programState = programState;

    const candidateDefinitions = mergeOptionalDefinitions(this.lastDefinitions, payload.definitions);
    const candidateResults = mergeOptionalComponentResults(this.lastComponentResults, payload.componentResults);
    const deltaDefinitions = mergeOptionalDefinitions(this.unsyncedDefinitions, payload.definitions);
    const deltaResults = mergeOptionalComponentResults(this.unsyncedComponentResults, payload.componentResults);

    const commitCache = () => {
      this.lastPayload = payload;
      this.lastDefinitions = candidateDefinitions;
      this.lastComponentResults = candidateResults;
      this.unsyncedDefinitions = undefined;
      this.unsyncedComponentResults = undefined;
    };

    const retainDeduplicatedDeltasOnError = () => {
      // Preserve server-deduplicated definitions/results across mid-stream failed frames so the
      // next valid frame (which omits previously transmitted keys) still mounts/updates cleanly.
      this.lastDefinitions = candidateDefinitions;
      this.lastComponentResults = candidateResults;
      this.unsyncedDefinitions = deltaDefinitions;
      this.unsyncedComponentResults = deltaResults;
    };

    if (!this.mounted) {
      const mounted = await this.mountPayload(payload, candidateDefinitions, candidateResults, false);
      if (!mounted.error) commitCache();
      else if (mounted.error.code !== "SANDBOX_TIMEOUT") retainDeduplicatedDeltasOnError();
      return mounted;
    }
    const result = await this.sandbox.updateGeneration(
      this.contextId,
      payload.generation,
      payload.code,
      deltaDefinitions,
      deltaResults
    );
    if (result.error?.code === "CONTEXT_NOT_FOUND") {
      this.mounted = false;
      const recovered = await this.mountPayload(payload, candidateDefinitions, candidateResults, true);
      if (!recovered.error) commitCache();
      else if (recovered.error.code !== "SANDBOX_TIMEOUT") retainDeduplicatedDeltasOnError();
      return recovered;
    }
    if (!result.error) commitCache();
    else if (result.error.code !== "SANDBOX_TIMEOUT") retainDeduplicatedDeltasOnError();
    return this.publish(result, payload.generation);
  }

  updateComponentResults(componentResults: Record<string, ComponentResultEnvelope>): Promise<WebSandboxStepResult> {
    return new Promise<WebSandboxStepResult>((resolve) => {
      const tail = this.queue[this.queue.length - 1];
      if (tail && tail.kind === "componentResults") {
        tail.batch = mergeComponentResults(tail.batch, componentResults);
        tail.resolvers.push(resolve);
      } else {
        this.queue.push({ kind: "componentResults", batch: { ...componentResults }, resolvers: [resolve] });
      }
      this.pump();
    });
  }

  private async runComponentResults(batch: Record<string, ComponentResultEnvelope>): Promise<WebSandboxStepResult> {
    if (this.permanentlyFailed) return this.failedResult();
    this.lastComponentResults = mergeComponentResults(this.lastComponentResults ?? {}, batch);
    if (!this.mounted) {
      this.unsyncedComponentResults = mergeOptionalComponentResults(this.unsyncedComponentResults, batch);
      return { ops: [] };
    }
    const result = await this.sandbox.updateComponentResults(this.contextId, batch);
    if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
    return this.publish(result);
  }

  dispatchCallback(
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return new Promise<WebSandboxStepResult>((resolve) => {
      this.queue.push({ kind: "callback", callbackId, args, isUserInteraction, resolvers: [resolve] });
      this.pump();
    });
  }

  private async runCallback(
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction: boolean
  ): Promise<WebSandboxStepResult> {
    if (this.permanentlyFailed) return this.failedResult();
    const target = this.callbacks.active.get(callbackId);
    const stale = { ops: [], error: { code: "CALLBACK_NOT_FOUND", message: "The rendered control has expired" } };
    if (!this.mounted || !target) return stale;
    const result = await this.sandbox.dispatchCallback(this.contextId, target.wire, args, isUserInteraction);
    if (result.error?.code !== "CONTEXT_NOT_FOUND") return this.publish(result);
    const previous = this.callbacks.localIdentity(this.store, this.programState);
    const restored = await this.mountCached(true);
    if (restored.error) return restored;
    if (!previous || previous !== this.callbacks.localIdentity(this.store, this.programState)) {
      return { ...restored, error: stale.error };
    }
    // Only a verified local state transition can be resumed. The restored
    // closure never inherits permission to dispatch actions on a host.
    const replay = await this.sandbox.dispatchCallback(this.contextId, target.wire, args, false);
    const blocked = replay.error?.code === "ACTION_GESTURE_REQUIRED" || !!replay.emittedActions?.length;
    if (blocked) {
      const clean = await this.mountCached(true);
      return { ...clean, emittedActions: [], error: stale.error };
    }
    const update = this.publish(replay);
    return { ...update, ops: [...restored.ops, ...update.ops], emittedActions: [] };
  }

  updateHostContext(hostContext: PartialHostContext): Promise<WebSandboxStepResult> {
    return new Promise<WebSandboxStepResult>((resolve) => {
      const tail = this.queue[this.queue.length - 1];
      if (tail && tail.kind === "hostContext") {
        tail.patch = { ...tail.patch, ...hostContext };
        tail.resolvers.push(resolve);
      } else {
        this.queue.push({ kind: "hostContext", patch: { ...hostContext }, resolvers: [resolve] });
      }
      this.pump();
    });
  }

  private async runHostContext(merged: PartialHostContext): Promise<WebSandboxStepResult> {
    if (this.permanentlyFailed) return this.failedResult();
    this.host = { ...this.host, ...merged };
    if (!this.mounted) return { ops: [] };
    const result = await this.sandbox.updateHostContext(this.contextId, merged);
    if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
    return this.publish(result);
  }

  /**
   * Pushes an external `programState` snapshot into a live mounted program without remounting
   * the sandbox. Useful for cross-device sync or host-triggered state resets.
   */
  updateProgramState(programState: Record<string, unknown>): Promise<WebSandboxStepResult> {
    return new Promise<WebSandboxStepResult>((resolve) => {
      const tail = this.queue[this.queue.length - 1];
      if (tail && tail.kind === "programState") {
        tail.state = programState;
        tail.resolvers.push(resolve);
      } else {
        this.queue.push({ kind: "programState", state: programState, resolvers: [resolve] });
      }
      this.pump();
    });
  }

  private async runProgramState(nextState: Record<string, unknown>): Promise<WebSandboxStepResult> {
    if (this.permanentlyFailed) return this.failedResult();
    if (!this.mounted) {
      this.programState = nextState;
      return { ops: [] };
    }
    if (!this.sandbox.updateProgramState) {
      this.programState = nextState;
      return this.mountCached(true);
    }
    const result = await this.sandbox.updateProgramState(this.contextId, nextState);
    if (result.error?.code === "CONTEXT_NOT_FOUND") {
      this.programState = nextState;
      return this.mountCached(true);
    }
    if (!result.error && !result.programState) {
      this.programState = nextState;
    }
    return this.publish(result);
  }

  exportProgramState(): Promise<Record<string, unknown>> {
    return new Promise<Record<string, unknown>>((resolve) => {
      this.queue.push({ kind: "exportState", resolvers: [resolve] });
      this.pump();
    });
  }

  private async runExportState(): Promise<Record<string, unknown>> {
    if (!this.mounted || this.permanentlyFailed) return this.programState ?? {};
    const live = await this.sandbox.exportProgramState(this.contextId);
    if (live !== null) this.programState = live;
    return this.programState ?? {};
  }

  unmount(): Promise<void> {
    return new Promise<void>((resolve) => {
      this.queue.push({ kind: "unmount", resolvers: [resolve] });
      this.pump();
    });
  }

  private async runUnmount(): Promise<void> {
    if (this.mounted) await this.sandbox.unmount(this.contextId);
    this.clearSessionState();
  }
}
