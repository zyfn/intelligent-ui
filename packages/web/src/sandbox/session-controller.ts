import { CallbackHandles } from "./callbacks.js";
import {
  type ComponentResultEnvelope,
  type PartialHostContext,
  type PropValue,
  type UIProgramPayload,
  VirtualNodeStore,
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

interface PendingLoadRequest {
  payload: UIProgramPayload;
  programState?: Record<string, unknown>;
  ticket: number;
}

/**
 * Web session controller running every compiled `UIProgramPayload` through a single unified
 * sandbox path with automatic incremental Tree Diff (`PatchOp[]`), Stale-While-Error retention,
 * queue tail coalescing for streaming bursts, per-owner timeout circuit breaking, and transparent
 * auto-remount on LRU eviction / Worker recycle (`CONTEXT_NOT_FOUND`).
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
  private programState: Record<string, unknown> | undefined;
  private readonly callbacks = new CallbackHandles();
  private serial: Promise<void> = Promise.resolve();
  private host: PartialHostContext | undefined;

  // Tail-coalescing state for queued operations arriving while the sandbox is busy.
  private pendingLoad: PendingLoadRequest | null = null;
  private loadTicketSeq = 0;
  private pendingHostContext: PartialHostContext | null = null;
  private hostContextTicketSeq = 0;
  private pendingComponentResults: Record<string, ComponentResultEnvelope> | null = null;
  private componentResultsTicketSeq = 0;
  private pendingProgramState: Record<string, unknown> | null = null;
  private programStateTicketSeq = 0;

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

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.serial.then(operation);
    this.serial = result.then(() => {}, () => {});
    return result;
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
    const ticket = ++this.loadTicketSeq;
    const prev = this.pendingLoad;
    if (prev && prev.payload.programId === payload.programId) {
      // Coalesce queued streaming frames while preserving deduplicated definitions & componentResults.
      const mergedDefinitions = mergeOptionalDefinitions(prev.payload.definitions, payload.definitions);
      const mergedResults = mergeOptionalComponentResults(prev.payload.componentResults, payload.componentResults);
      const winningPayload: UIProgramPayload =
        payload.generation >= prev.payload.generation
          ? {
              ...payload,
              ...(mergedDefinitions ? { definitions: mergedDefinitions } : {}),
              ...(mergedResults ? { componentResults: mergedResults } : {}),
            }
          : {
              ...prev.payload,
              ...(mergedDefinitions ? { definitions: mergedDefinitions } : {}),
              ...(mergedResults ? { componentResults: mergedResults } : {}),
            };
      this.pendingLoad = {
        payload: winningPayload,
        programState: programState ?? prev.programState,
        ticket,
      };
    } else {
      this.pendingLoad = { payload, programState, ticket };
    }

    return this.enqueue(() => {
      const current = this.pendingLoad;
      if (!current || current.ticket !== ticket) {
        return Promise.resolve({ ops: [] });
      }
      this.pendingLoad = null;
      return this.loadOrdered(current.payload, current.programState);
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
      this.mounted = false;
      this.permanentlyFailed = false;
      this.failedProgramId = null;
      this.lastPayload = null;
      this.lastDefinitions = undefined;
      this.lastComponentResults = undefined;
      this.programState = undefined;
      this.callbacks.active.clear();
      this.store.reset();
    }
    if (this.permanentlyFailed) return this.failedResult();
    if (this.mounted && payload.generation < this.store.generation) return { ops: [] };
    if (programState) this.programState = programState;

    const candidateDefinitions = mergeOptionalDefinitions(this.lastDefinitions, payload.definitions);
    const candidateResults = mergeOptionalComponentResults(this.lastComponentResults, payload.componentResults);

    const commitCache = () => {
      this.lastPayload = payload;
      this.lastDefinitions = candidateDefinitions;
      this.lastComponentResults = candidateResults;
    };

    if (!this.mounted) {
      const mounted = await this.mountPayload(payload, candidateDefinitions, candidateResults, false);
      if (!mounted.error) commitCache();
      return mounted;
    }
    const result = await this.sandbox.updateGeneration(
      this.contextId,
      payload.generation,
      payload.code,
      payload.definitions,
      payload.componentResults
    );
    if (result.error?.code === "CONTEXT_NOT_FOUND") {
      this.mounted = false;
      const recovered = await this.mountPayload(payload, candidateDefinitions, candidateResults, true);
      if (!recovered.error) commitCache();
      return recovered;
    }
    if (!result.error) commitCache();
    return this.publish(result, payload.generation);
  }

  updateComponentResults(componentResults: Record<string, ComponentResultEnvelope>): Promise<WebSandboxStepResult> {
    const ticket = ++this.componentResultsTicketSeq;
    this.pendingComponentResults = mergeComponentResults(this.pendingComponentResults ?? {}, componentResults);
    return this.enqueue(async () => {
      if (ticket !== this.componentResultsTicketSeq || !this.pendingComponentResults) {
        return { ops: [] };
      }
      const batch = this.pendingComponentResults;
      this.pendingComponentResults = null;
      if (this.permanentlyFailed) return this.failedResult();
      this.lastComponentResults = mergeComponentResults(this.lastComponentResults ?? {}, batch);
      if (!this.mounted) return { ops: [] };
      const result = await this.sandbox.updateComponentResults(this.contextId, batch);
      if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
      return this.publish(result);
    });
  }

  dispatchCallback(
    callbackId: number,
    args: readonly PropValue[],
    isUserInteraction = true
  ): Promise<WebSandboxStepResult> {
    return this.enqueue(async () => {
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
    });
  }

  updateHostContext(hostContext: PartialHostContext): Promise<WebSandboxStepResult> {
    const ticket = ++this.hostContextTicketSeq;
    this.pendingHostContext = { ...(this.pendingHostContext ?? {}), ...hostContext };
    return this.enqueue(async () => {
      if (ticket !== this.hostContextTicketSeq || !this.pendingHostContext) {
        return { ops: [] };
      }
      const merged = this.pendingHostContext;
      this.pendingHostContext = null;
      if (this.permanentlyFailed) return this.failedResult();
      this.host = { ...this.host, ...merged };
      if (!this.mounted) return { ops: [] };
      const result = await this.sandbox.updateHostContext(this.contextId, merged);
      if (result.error?.code === "CONTEXT_NOT_FOUND") return this.mountCached(true);
      return this.publish(result);
    });
  }

  /**
   * Pushes an external `programState` snapshot into a live mounted program without remounting
   * the sandbox. Useful for cross-device sync or host-triggered state resets.
   */
  updateProgramState(programState: Record<string, unknown>): Promise<WebSandboxStepResult> {
    const ticket = ++this.programStateTicketSeq;
    this.pendingProgramState = programState;
    return this.enqueue(async () => {
      if (ticket !== this.programStateTicketSeq || !this.pendingProgramState) {
        return { ops: [] };
      }
      const nextState = this.pendingProgramState;
      this.pendingProgramState = null;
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
    });
  }

  exportProgramState(): Promise<Record<string, unknown>> {
    return this.enqueue(async () => {
      if (!this.mounted || this.permanentlyFailed) return this.programState ?? {};
      const live = await this.sandbox.exportProgramState(this.contextId);
      if (live !== null) this.programState = live;
      return this.programState ?? {};
    });
  }

  unmount(): Promise<void> {
    this.pendingLoad = null;
    this.pendingHostContext = null;
    this.pendingComponentResults = null;
    this.pendingProgramState = null;
    return this.enqueue(async () => {
      if (this.mounted) await this.sandbox.unmount(this.contextId);
      this.mounted = false;
      this.permanentlyFailed = false;
      this.failedProgramId = null;
      this.callbacks.active.clear();
    });
  }
}
