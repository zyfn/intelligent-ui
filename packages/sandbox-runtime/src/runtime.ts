import type {
  ActionEnvelope,
  AsyncDataEnvelope,
  HostContext,
  PartialHostContext,
  PropValue,
  SandboxStepResult,
} from "@intelligent-ui/protocol";
import { scanPatchOpAnomalies } from "./anomaly-scan.js";
import { captureFunctionConstructor } from "./harden.js";
import { FRAGMENT_TYPE, jsx, Reconciler, type VNodeChild } from "./reconciler.js";
import { createSignalContext, type SignalContext } from "./signals.js";

const DEFAULT_MAX_CONTEXTS = 32;
const DEFAULT_MAX_STEPS = 50000;
const GESTURE_REQUIRED_ACTIONS = new Set([
  "open_url",
  "request_permission",
  "share",
  "voice_input",
  "payment",
]);

interface StepBudget {
  steps: number;
  limit: number;
  abort(): never;
}

interface MountedContext {
  readonly contextId: string;
  generation: number;
  code: string;
  constants: Record<string, unknown>;
  asyncData: Record<string, AsyncDataEnvelope>;
  hostContext: HostContext;
  signals: SignalContext;
  reconciler: Reconciler;
  renderFn: (() => VNodeChild) | null;
  budget: StepBudget;
  pendingActions: ActionEnvelope[];
  isUserInteraction: boolean;
}

function validateActionChain(action: ActionEnvelope): { ok: boolean; code?: string; message?: string } {
  const seen = new Set<ActionEnvelope>();
  let cur: ActionEnvelope | undefined = action;
  let depth = 0;
  while (cur !== undefined) {
    if (seen.has(cur)) {
      return { ok: false, code: "ACTION_CYCLE", message: "Cyclic fallbackAction chain detected" };
    }
    if (depth > 8) {
      return { ok: false, code: "ACTION_MAX_DEPTH", message: "Action fallback chain exceeded max depth" };
    }
    if (typeof cur.type !== "string" || cur.type.length === 0) {
      return { ok: false, code: "ACTION_INVALID", message: "Action type must be non-empty" };
    }
    seen.add(cur);
    cur = cur.fallbackAction;
    depth++;
  }
  return { ok: true };
}

export interface SandboxHost {
  mount(
    contextId: string,
    code: string,
    constants?: Record<string, unknown>,
    asyncData?: Record<string, AsyncDataEnvelope>,
    savedState?: Record<string, unknown>,
    hostContext?: HostContext
  ): SandboxStepResult;
  updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    constants?: Record<string, unknown>,
    hostContext?: HostContext
  ): SandboxStepResult;
  updateAsyncData(contextId: string, asyncData: Record<string, AsyncDataEnvelope>): SandboxStepResult;
  updateHostContext(contextId: string, hostContext: PartialHostContext): SandboxStepResult;
  dispatchCallback(
    contextId: string,
    callbackId: number,
    args?: readonly PropValue[],
    isUserInteraction?: boolean
  ): SandboxStepResult;
  unmount(contextId: string): { ok: boolean };
  getContextCount(): number;
  getContextIds(): string[];
  inspectState(contextId: string): Record<string, unknown> | null;
  exportStateSnapshot(contextId: string): Record<string, unknown>;
}

export function createSandboxHost(options: { maxContexts?: number; maxSteps?: number } = {}): SandboxHost {
  const maxContexts = options.maxContexts ?? DEFAULT_MAX_CONTEXTS;
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const contexts = new Map<string, MountedContext>();
  const compileFactory = captureFunctionConstructor();

  const touchLru = (ctx: MountedContext): void => {
    contexts.delete(ctx.contextId);
    contexts.set(ctx.contextId, ctx);
    while (contexts.size > maxContexts) {
      const oldestKey = contexts.keys().next().value;
      if (oldestKey !== undefined) {
        const oldest = contexts.get(oldestKey);
        oldest?.reconciler.clear();
        contexts.delete(oldestKey);
      }
    }
  };

  const makeBudget = (): StepBudget => ({
    steps: 0,
    limit: maxSteps,
    abort(): never {
      const err = new Error("STEP_LIMIT_EXCEEDED") as Error & { code?: string };
      err.code = "STEP_LIMIT_EXCEEDED";
      throw err;
    },
  });

  const buildRuntimeApi = (ctx: MountedContext) => {
    let capturedRender: (() => VNodeChild) | null = null;
    const dil = {
      jsx,
      Fragment: FRAGMENT_TYPE,
      signal: ctx.signals.signal,
      computed: ctx.signals.computed,
      batch: ctx.signals.batch,
      effect: ctx.signals.effect,
      useState: ctx.signals.useState,
      theme: ctx.signals.theme,
      breakpoint: ctx.signals.breakpoint,
      locale: ctx.signals.locale,
      constants: ctx.constants,
      useAppData(key: string): AsyncDataEnvelope {
        return ctx.asyncData[key] ?? { status: "pending" };
      },
      useAction() {
        return (action: ActionEnvelope): { ok: boolean; code?: string; message?: string } => {
          const check = validateActionChain(action);
          if (!check.ok) {
            throw Object.assign(new Error(check.message ?? "Invalid action"), { code: check.code });
          }
          if (GESTURE_REQUIRED_ACTIONS.has(action.type) && !ctx.isUserInteraction) {
            throw Object.assign(
              new Error(`Action "${action.type}" requires a direct user interaction gesture`),
              { code: "ACTION_GESTURE_REQUIRED" }
            );
          }
          ctx.pendingActions.push(action);
          return { ok: true };
        };
      },
      render(fnOrTree: (() => VNodeChild) | VNodeChild): void {
        capturedRender = typeof fnOrTree === "function" ? (fnOrTree as () => VNodeChild) : () => fnOrTree;
      },
    };
    return {
      dil,
      getRenderFn: () => capturedRender,
    };
  };

  const evaluateAndCommit = (ctx: MountedContext, recompileModule: boolean): SandboxStepResult => {
    ctx.budget.steps = 0;
    ctx.pendingActions = [];

    try {
      if (recompileModule) {
        ctx.signals.beginModuleHydration();
        const { dil, getRenderFn } = buildRuntimeApi(ctx);
        const runner = compileFactory(
          "DIL",
          "__budget",
          "globalThis",
          "window",
          "self",
          "Function",
          `"use strict";\n${ctx.code}`
        );
        runner(dil, ctx.budget, undefined, undefined, undefined, undefined);
        ctx.renderFn = getRenderFn();
        ctx.signals.markReady();
      }

      if (!ctx.renderFn) {
        return {
          ops: [],
          error: { code: "NO_RENDER_OUTPUT", message: "Compiled program did not call DIL.render(...)" },
        };
      }

      const tree = ctx.renderFn();
      const { ops, nodeErrors } = ctx.reconciler.commit(tree);
      ctx.signals.clearDirtyRender();
      const anomalies = scanPatchOpAnomalies(ops);

      const stateResult = ctx.signals.exportSnapshot();
      if (!stateResult.ok) {
        return {
          ops,
          error: {
            code: stateResult.code ?? "STATE_VALIDATION_FAILED",
            message: stateResult.message ?? "State snapshot violated hard quota",
          },
          ...(anomalies.length > 0 ? { anomalies } : {}),
        };
      }

      return {
        ops,
        stateSnapshot: stateResult.snapshot,
        emittedActions: ctx.pendingActions.length > 0 ? [...ctx.pendingActions] : undefined,
        nodeErrors: nodeErrors.length > 0 ? nodeErrors : undefined,
        ...(anomalies.length > 0 ? { anomalies } : {}),
      };
    } catch (err) {
      const e = err as Error & { code?: string };
      const code =
        e?.code ?? (e?.message === "STEP_LIMIT_EXCEEDED" ? "STEP_LIMIT_EXCEEDED" : "SANDBOX_RUNTIME_ERROR");
      return {
        ops: [],
        error: {
          code,
          message: e?.message ?? String(err),
        },
      };
    }
  };

  return {
    mount(
      contextId,
      code,
      constants = {},
      asyncData = {},
      savedState,
      hostContext = { theme: "light", breakpoint: "compact" }
    ) {
      const existing = contexts.get(contextId);
      if (existing) {
        existing.reconciler.clear();
      }

      const resolvedHostContext: HostContext = {
        theme: hostContext?.theme ?? "light",
        breakpoint: hostContext?.breakpoint ?? "compact",
        locale: hostContext?.locale ?? "en-US",
      };
      const ctx: MountedContext = {
        contextId,
        generation: 0,
        code,
        constants,
        asyncData: { ...asyncData },
        hostContext: resolvedHostContext,
        signals: createSignalContext(savedState, resolvedHostContext),
        reconciler: new Reconciler(),
        renderFn: null,
        budget: makeBudget(),
        pendingActions: [],
        isUserInteraction: false,
      };

      touchLru(ctx);
      return evaluateAndCommit(ctx, true);
    },

    updateGeneration(contextId, generation, code, constants = {}, hostContext) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      if (generation < ctx.generation) {
        return { ops: [] };
      }
      touchLru(ctx);
      ctx.generation = generation;
      ctx.code = code;
      ctx.constants = constants;
      if (hostContext) {
        ctx.hostContext = hostContext;
        ctx.signals.updateHostContext(hostContext);
      }
      return evaluateAndCommit(ctx, true);
    },

    updateAsyncData(contextId, asyncData) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      touchLru(ctx);
      ctx.asyncData = { ...ctx.asyncData, ...asyncData };
      // Re-render without recompiling module JS!
      return evaluateAndCommit(ctx, false);
    },

    updateHostContext(contextId, hostContext) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      touchLru(ctx);
      ctx.hostContext = {
        theme: hostContext.theme ?? ctx.hostContext.theme,
        breakpoint: hostContext.breakpoint ?? ctx.hostContext.breakpoint,
        locale: hostContext.locale ?? ctx.hostContext.locale ?? "en-US",
      };
      ctx.signals.updateHostContext(hostContext);
      // Re-render reactively without recompiling module JS or resetting signals!
      return evaluateAndCommit(ctx, false);
    },

    dispatchCallback(contextId, callbackId, args = [], isUserInteraction = true) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      touchLru(ctx);
      const cb = ctx.reconciler.getCallback(callbackId);
      if (!cb) {
        return {
          ops: [],
          error: { code: "CALLBACK_NOT_FOUND", message: `Callback #${callbackId} not found` },
        };
      }

      ctx.budget.steps = 0;
      ctx.pendingActions = [];
      ctx.isUserInteraction = isUserInteraction;

      try {
        ctx.signals.batch(() => {
          cb(...args);
        });
      } catch (err) {
        const e = err as Error & { code?: string };
        const code =
          e?.code ?? (e?.message === "STEP_LIMIT_EXCEEDED" ? "STEP_LIMIT_EXCEEDED" : "CALLBACK_RUNTIME_ERROR");
        return {
          ops: [],
          error: { code, message: e?.message ?? String(err) },
        };
      } finally {
        ctx.isUserInteraction = false;
      }

      const emittedFromCallback = [...ctx.pendingActions];
      const stepResult = evaluateAndCommit(ctx, false);
      if (emittedFromCallback.length > 0) {
        return {
          ...stepResult,
          emittedActions: [...emittedFromCallback, ...(stepResult.emittedActions ?? [])],
        };
      }
      return stepResult;
    },

    unmount(contextId) {
      const ctx = contexts.get(contextId);
      if (ctx) {
        ctx.reconciler.clear();
        contexts.delete(contextId);
      }
      return { ok: true };
    },

    getContextCount() {
      return contexts.size;
    },

    getContextIds() {
      return [...contexts.keys()];
    },

    inspectState(contextId) {
      const ctx = contexts.get(contextId);
      if (!ctx) return null;
      const res = ctx.signals.exportSnapshot();
      return res.ok ? (res.snapshot ?? null) : null;
    },

    exportStateSnapshot(contextId) {
      const ctx = contexts.get(contextId);
      if (!ctx) return {};
      const res = ctx.signals.exportSnapshot();
      if (!res.ok || !res.snapshot) return {};
      try {
        return JSON.parse(JSON.stringify(res.snapshot)) as Record<string, unknown>;
      } catch {
        return {};
      }
    },
  };
}
