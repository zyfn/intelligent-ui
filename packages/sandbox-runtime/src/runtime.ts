import "./jsc-shim.js";
import React from "react";
import {
  detectPatchOpAnomalies,
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type HostContext,
  type PartialHostContext,
  type PropValue,
  type SandboxStepResult,
} from "@intelligent-ui/protocol";
import { captureFunctionConstructor } from "./harden.js";
import {
  ComponentResultsCtx,
  HostContextCtx,
  RenderRevisionCtx,
  type ComponentResultsContextValue,
} from "./react-boundaries.js";
import {
  createReactHostSession,
  discardPendingQueues,
  runInSyncBatch,
  type NodeErrorRecord,
  type ReactHostSession,
} from "./react-host.js";
import {
  buildRuntimeFacades,
  freezeHostContext,
  getOrCreateDefinitionWrapper,
  makeStepBudget,
  type CachedDefinitionEntry,
  type CompiledDefinitionRunner,
  type CompiledProgramRunner,
  type ComponentFn,
  type FacadeContext,
  type InternalStepBudget,
} from "./runtime-facades.js";
import {
  buildScopedRunnerBody,
  createSandboxedScopeProxy,
  isEffectLoopError,
  isFatalSandboxError,
  mergeComponentResults,
  mergeSafeDefinitions,
  SANDBOX_SCOPE_PARAM,
} from "./runtime-guards.js";
import { ProgramStateStore } from "./state-store.js";

const DEFAULT_MAX_CONTEXTS = 32;
const DEFAULT_MAX_STEPS = 50000;

export {
  ALLOWED_INTRINSIC_GLOBALS,
  SANDBOX_RUNNER_PARAMS,
  SANDBOX_SCOPE_PARAM,
  buildScopedRunnerBody,
  mergeComponentResults,
} from "./runtime-guards.js";
export type { CompiledDefinitionRunner, CompiledProgramRunner, ComponentFn } from "./runtime-facades.js";

interface MountedContext extends FacadeContext {
  readonly contextId: string;
  generation: number;
  code: string;
  definitions: Record<string, string>;
  definitionCache: Map<string, CachedDefinitionEntry>;
  componentResults: Record<string, ComponentResultEnvelope>;
  hostContext: HostContext;
  reactSession: ReactHostSession;
  readonly ProgramRoot: React.FC<{ revision: number }>;
  renderFn: (() => React.ReactNode) | null;
  hookSignature: string;
  committedHookSignature: string;
  renderRevision: number;
  hasCommittedTree: boolean;
  lastGoodElement: React.ReactNode;
  renderError: unknown;
  nodeErrors: NodeErrorRecord[];
  budget: InternalStepBudget;
  pendingActions: ActionEnvelope[];
}

export interface SandboxHost {
  mount(
    contextId: string,
    code: string,
    definitions?: Record<string, string>,
    componentResults?: Record<string, ComponentResultEnvelope>,
    programState?: Record<string, unknown>,
    hostContext?: HostContext
  ): SandboxStepResult;
  updateGeneration(
    contextId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>,
    hostContext?: HostContext,
    componentResults?: Record<string, ComponentResultEnvelope>
  ): SandboxStepResult;
  updateComponentResults(contextId: string, componentResults: Record<string, ComponentResultEnvelope>): SandboxStepResult;
  updateHostContext(contextId: string, hostContext: PartialHostContext): SandboxStepResult;
  updateProgramState(contextId: string, programState: Record<string, unknown>): SandboxStepResult;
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
  exportProgramState(contextId: string): Record<string, unknown> | null;
  /** Stages a precompiled runner (used in V8 vm contexts with codeGeneration.strings=false). */
  registerPrecompiledRunner?(
    runner: CompiledProgramRunner,
    precompiledDefinitions?: Record<string, CompiledDefinitionRunner>
  ): void;
}

function formatErrorResult(err: unknown, fallbackCode: string): { code: string; message: string } {
  const e = err as Error & { code?: string };
  if (isEffectLoopError(err)) {
    return {
      code: "EFFECT_LOOP_EXCEEDED",
      message: e?.message ?? "Effect update loop exceeded maximum depth",
    };
  }
  const code =
    e?.code ?? (e?.message === "STEP_LIMIT_EXCEEDED" ? "STEP_LIMIT_EXCEEDED" : fallbackCode);
  return {
    code,
    message: e?.message ?? String(err),
  };
}

export function createSandboxHost(options: { maxContexts?: number; maxSteps?: number } = {}): SandboxHost {
  const maxContexts = options.maxContexts ?? DEFAULT_MAX_CONTEXTS;
  const maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
  const contexts = new Map<string, MountedContext>();
  const compileFactory = captureFunctionConstructor();
  let stagedPrecompiledRunner: CompiledProgramRunner | null = null;
  let stagedPrecompiledDefinitions: Record<string, CompiledDefinitionRunner> | null = null;

  const touchLru = (ctx: MountedContext): void => {
    contexts.delete(ctx.contextId);
    contexts.set(ctx.contextId, ctx);
    while (contexts.size > maxContexts) {
      const oldestKey = contexts.keys().next().value;
      if (oldestKey !== undefined) {
        const oldest = contexts.get(oldestKey);
        oldest?.reactSession.unmountSync();
        contexts.delete(oldestKey);
      }
    }
  };

  const buildRootElement = (ctx: MountedContext): React.ReactElement => {
    const resultsCtxVal: ComponentResultsContextValue = {
      results: ctx.componentResults,
      accessedIds: ctx.accessedComponentResultIds,
    };
    return React.createElement(
      RenderRevisionCtx.Provider,
      { value: ctx.renderRevision },
      React.createElement(
        HostContextCtx.Provider,
        { value: ctx.hostContext },
        React.createElement(
          ComponentResultsCtx.Provider,
          { value: resultsCtxVal },
          React.createElement(ctx.ProgramRoot, {
            key: ctx.hookSignature,
            revision: ctx.renderRevision,
          })
        )
      )
    );
  };

  const evaluateAndCommit = (
    ctx: MountedContext,
    recompileModule: boolean,
    pendingHostContext?: HostContext
  ): SandboxStepResult => {
    ctx.budget.reset();
    ctx.pendingActions = [];
    ctx.accessedComponentResultIds.clear();
    ctx.nodeErrors = [];
    ctx.fatalError = null;
    ctx.renderError = null;
    ctx.reactSession.container.uncaughtError = null;
    ctx.reactSession.drainOps();
    discardPendingQueues();

    const prevStateSnap = ctx.stateStore.takeSnapshot();
    const prevRenderFn = ctx.renderFn;
    const prevHookSignature = ctx.hookSignature;
    const prevHostContext = ctx.hostContext;
    const prevDefCache = new Map(ctx.definitionCache);
    const prevComponentsView: Record<string, ComponentFn> = Object.assign(
      Object.create(null),
      ctx.componentsView
    );
    const prevRevision = ctx.renderRevision;

    const restoreAll = (): void => {
      discardPendingQueues();
      const emitted = ctx.reactSession.drainOps();
      const hadUncaught = ctx.reactSession.container.uncaughtError !== null;
      ctx.reactSession.container.uncaughtError = null;
      ctx.stateStore.restoreSnapshot(prevStateSnap);
      ctx.renderFn = prevRenderFn;
      ctx.hookSignature = prevHookSignature;
      ctx.hostContext = prevHostContext;
      ctx.definitionCache = prevDefCache;
      for (const k of Object.keys(ctx.componentsView)) delete ctx.componentsView[k];
      Object.assign(ctx.componentsView, prevComponentsView);
      ctx.renderRevision = prevRevision;

      if (!ctx.hasCommittedTree) return;
      if (emitted.length === 0 && !hadUncaught) return;
      const hasStructural =
        hadUncaught ||
        emitted.some((op) => op[0] === 1 || op[0] === 2 || op[0] === 3 || op[0] === 4);
      if (!hasStructural) {
        // Only prop/text mutations occurred before rollback; reconcile HostContainer silently
        // back to the restored snapshot so node IDs and callback IDs stay 100% in sync.
        ctx.budget.reset();
        ctx.fatalError = null;
        ctx.renderError = null;
        ctx.stateStore.beginRenderPass(false);
        try {
          ctx.reactSession.renderSync(buildRootElement(ctx));
        } catch {
          ctx.reactSession.unmountSync();
          contexts.delete(ctx.contextId);
        } finally {
          ctx.stateStore.endRenderPass(false);
          ctx.reactSession.drainOps();
          discardPendingQueues();
        }
      } else {
        // Structural mutations occurred on the live Fiber tree before rollback; evict so no
        // diverged tree can emit ghost nodes or dead callbacks (controllers auto-remount cleanly).
        ctx.reactSession.unmountSync();
        contexts.delete(ctx.contextId);
      }
    };

    try {
      if (recompileModule) {
        if (pendingHostContext) {
          ctx.hostContext = freezeHostContext(pendingHostContext);
        }

        const precompiledDefs = stagedPrecompiledDefinitions;
        stagedPrecompiledDefinitions = null;

        for (const name of Object.keys(ctx.definitions)) {
          ctx.componentsView[name] = getOrCreateDefinitionWrapper(ctx, name);
        }

        const compileScoped = <T extends CompiledProgramRunner | CompiledDefinitionRunner>(
          source: string
        ): T => {
          // Validate standalone FunctionBody syntax before wrapping inside `with (__scope)`
          // so malformed/hostile source cannot close the outer wrapper block syntactically.
          compileFactory(`"use strict";\n${source}`);
          return compileFactory(SANDBOX_SCOPE_PARAM, buildScopedRunnerBody(source)) as unknown as T;
        };

        for (const [name, source] of Object.entries(ctx.definitions)) {
          const cached = ctx.definitionCache.get(name);
          if (cached && cached.source === source) continue;
          const factory: CompiledDefinitionRunner =
            precompiledDefs && Object.prototype.hasOwnProperty.call(precompiledDefs, name)
              ? precompiledDefs[name]!
              : compileScoped<CompiledDefinitionRunner>(source);
          const defScope = createSandboxedScopeProxy({
            __iui: ctx.hostRuntime,
            __budget: ctx.budget.check,
          });
          const fn = factory(defScope);
          if (typeof fn !== "function") {
            throw Object.assign(new TypeError(`Component definition "${name}" did not return a function`), {
              code: "INVALID_COMPONENT_DEFINITION",
            });
          }
          ctx.definitionCache.set(name, { source, factory, impl: fn });
        }

        let runner: CompiledProgramRunner;
        if (stagedPrecompiledRunner) {
          runner = stagedPrecompiledRunner;
          stagedPrecompiledRunner = null;
        } else {
          runner = compileScoped<CompiledProgramRunner>(ctx.code);
        }

        ctx.capturedRender = null;
        ctx.capturedHookSignature = "";
        const programScope = createSandboxedScopeProxy({
          __iui: ctx.llmRuntime,
          __budget: ctx.budget.check,
        });
        runner(programScope);

        if (!ctx.capturedRender) {
          restoreAll();
          return {
            ops: [],
            error: { code: "NO_RENDER_OUTPUT", message: "Compiled program did not call __iui.render(...)" },
          };
        }
        ctx.renderFn = ctx.capturedRender;
        ctx.hookSignature = ctx.capturedHookSignature;
      }

      if (!ctx.renderFn) {
        return {
          ops: [],
          error: { code: "NO_RENDER_OUTPUT", message: "Compiled program did not call __iui.render(...)" },
        };
      }

      ctx.renderRevision += 1;
      if (ctx.hasCommittedTree && ctx.hookSignature !== ctx.committedHookSignature) {
        // Root element key is changing (remounting ProgramRoot); clear prior slot claims
        // before rendering the new tree so identical keys reclaim cleanly without colliding
        // with dying fibers whose unmount cleanups run after render.
        ctx.stateStore.resetSlotClaims();
      }
      ctx.stateStore.beginRenderPass(recompileModule);
      try {
        ctx.reactSession.renderSync(buildRootElement(ctx));
        if (!ctx.fatalError && !ctx.renderError && ctx.reactSession.container.uncaughtError === null) {
          ctx.reactSession.flushEffectsAndSync(() => ctx.fatalError);
        }
      } finally {
        const succeeded =
          !ctx.fatalError && !ctx.renderError && ctx.reactSession.container.uncaughtError === null;
        ctx.stateStore.endRenderPass(recompileModule && succeeded);
      }

      const terminalErr =
        ctx.fatalError ?? ctx.renderError ?? ctx.reactSession.container.uncaughtError;
      if (terminalErr !== null && terminalErr !== undefined) {
        restoreAll();
        return {
          ops: [],
          error: formatErrorResult(terminalErr, "SANDBOX_RUNTIME_ERROR"),
        };
      }

      const stateResult = ctx.stateStore.exportSnapshot();
      if (!stateResult.ok) {
        restoreAll();
        return {
          ops: [],
          error: {
            code: stateResult.code ?? "STATE_VALIDATION_FAILED",
            message: stateResult.message ?? "Program state violated hard quota",
          },
        };
      }

      ctx.hasCommittedTree = true;
      ctx.committedHookSignature = ctx.hookSignature;
      const ops = ctx.reactSession.drainOps();
      const anomalies = detectPatchOpAnomalies(ops);
      const accessedIds = [...ctx.accessedComponentResultIds];

      return {
        ops,
        programState: stateResult.snapshot,
        ...(accessedIds.length > 0 ? { accessedComponentResultIds: accessedIds } : {}),
        emittedActions: ctx.pendingActions.length > 0 ? [...ctx.pendingActions] : undefined,
        nodeErrors: ctx.nodeErrors.length > 0 ? [...ctx.nodeErrors] : undefined,
        ...(anomalies.length > 0 ? { anomalies } : {}),
      };
    } catch (err) {
      stagedPrecompiledRunner = null;
      stagedPrecompiledDefinitions = null;
      restoreAll();
      return {
        ops: [],
        error: formatErrorResult(err, "SANDBOX_RUNTIME_ERROR"),
      };
    }
  };

  return {
    registerPrecompiledRunner(
      runner: CompiledProgramRunner,
      precompiledDefinitions?: Record<string, CompiledDefinitionRunner>
    ) {
      stagedPrecompiledRunner = runner;
      stagedPrecompiledDefinitions = precompiledDefinitions ?? null;
    },

    mount(
      contextId,
      code,
      definitions,
      componentResults = {},
      programState,
      hostContext = { theme: "light", breakpoint: "compact" }
    ) {
      const existing = contexts.get(contextId);
      if (existing) {
        existing.reactSession.unmountSync();
      }

      const safeDefinitions: Record<string, string> = Object.create(null);
      mergeSafeDefinitions(safeDefinitions, definitions);

      const ctxRef: { current: MountedContext | null } = { current: null };

      const ProgramRoot: React.FC<{ revision: number }> = () => {
        const c = ctxRef.current!;
        if (!c.renderFn) return null;
        try {
          const el = c.renderFn();
          c.lastGoodElement = el;
          return el;
        } catch (err) {
          c.renderError = err;
          if (isFatalSandboxError(err) && !c.fatalError) {
            c.fatalError = err;
          }
          if (c.hasCommittedTree && c.hookSignature === c.committedHookSignature) {
            return c.lastGoodElement;
          }
          throw err;
        }
      };

      const ctx: MountedContext = {
        contextId,
        generation: 0,
        code,
        definitions: safeDefinitions,
        definitionCache: new Map(),
        definitionWrappers: new Map(),
        helperWrappers: new WeakMap(),
        componentResults: mergeComponentResults({}, componentResults),
        accessedComponentResultIds: new Set(),
        hostContext: freezeHostContext(hostContext),
        stateStore: new ProgramStateStore(programState),
        reactSession: createReactHostSession(),
        ProgramRoot,
        renderFn: null,
        hookSignature: "",
        committedHookSignature: "",
        renderRevision: 0,
        hasCommittedTree: false,
        lastGoodElement: null,
        renderError: null,
        fatalError: null,
        nodeErrors: [],
        budget: makeStepBudget(maxSteps, (err) => {
          if (!ctx.fatalError) ctx.fatalError = err;
        }),
        pendingActions: [],
        interactionCapability: null,
        hostRuntime: Object.create(null),
        llmRuntime: Object.create(null),
        componentsView: Object.create(null),
        capturedRender: null,
        capturedHookSignature: "",
      };
      ctxRef.current = ctx;
      buildRuntimeFacades(ctx);

      touchLru(ctx);
      const step = evaluateAndCommit(ctx, true);
      if (step.error) {
        ctx.reactSession.unmountSync();
        contexts.delete(contextId);
      }
      return step;
    },

    updateGeneration(contextId, generation, code, definitions, hostContext, componentResults) {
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
      const prevGeneration = ctx.generation;
      const prevCode = ctx.code;
      const prevDefinitions: Record<string, string> = Object.assign(Object.create(null), ctx.definitions);
      const prevComponentResults = ctx.componentResults;

      ctx.generation = generation;
      ctx.code = code;
      if (definitions !== undefined) {
        mergeSafeDefinitions(ctx.definitions, definitions);
      }
      if (componentResults !== undefined) {
        ctx.componentResults = mergeComponentResults(ctx.componentResults, componentResults);
      }
      const step = evaluateAndCommit(ctx, true, hostContext);
      if (step.error) {
        ctx.generation = prevGeneration;
        ctx.code = prevCode;
        for (const k of Object.keys(ctx.definitions)) delete ctx.definitions[k];
        Object.assign(ctx.definitions, prevDefinitions);
        ctx.componentResults = prevComponentResults;
      }
      return step;
    },

    updateComponentResults(contextId, componentResults) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      touchLru(ctx);
      const next = mergeComponentResults(ctx.componentResults, componentResults);
      const prevKeys = Object.keys(ctx.componentResults);
      const nextKeys = Object.keys(next);
      if (
        prevKeys.length === nextKeys.length &&
        nextKeys.every((k) => {
          const a = ctx.componentResults[k];
          const b = next[k];
          return Object.is(a, b) || JSON.stringify(a) === JSON.stringify(b);
        })
      ) {
        return { ops: [] };
      }
      ctx.componentResults = next;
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
      const next = freezeHostContext({
        theme: hostContext.theme ?? ctx.hostContext.theme,
        breakpoint: hostContext.breakpoint ?? ctx.hostContext.breakpoint,
        locale: hostContext.locale ?? ctx.hostContext.locale,
      });
      if (
        next.theme === ctx.hostContext.theme &&
        next.breakpoint === ctx.hostContext.breakpoint &&
        next.locale === ctx.hostContext.locale
      ) {
        return { ops: [] };
      }
      ctx.hostContext = next;
      return evaluateAndCommit(ctx, false);
    },

    updateProgramState(contextId, programState) {
      const ctx = contexts.get(contextId);
      if (!ctx) {
        return {
          ops: [],
          error: { code: "CONTEXT_NOT_FOUND", message: `Context "${contextId}" is not mounted` },
        };
      }
      touchLru(ctx);
      const prevSnap = ctx.stateStore.takeSnapshot();
      const applied = ctx.stateStore.applyExternalSnapshot(programState);
      if (!applied.ok) {
        return {
          ops: [],
          error: { code: applied.code, message: applied.message },
        };
      }
      if (!applied.changed) {
        return { ops: [] };
      }
      const step = evaluateAndCommit(ctx, false);
      if (step.error) {
        ctx.stateStore.restoreSnapshot(prevSnap);
      }
      return step;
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
      const cb = ctx.reactSession.getCallback(callbackId);
      if (!cb) {
        return {
          ops: [],
          error: { code: "CALLBACK_NOT_FOUND", message: `Callback #${callbackId} not found` },
        };
      }

      ctx.budget.reset();
      ctx.pendingActions = [];
      ctx.nodeErrors = [];
      ctx.fatalError = null;
      ctx.renderError = null;
      ctx.reactSession.container.uncaughtError = null;
      ctx.reactSession.drainOps();
      discardPendingQueues();

      const prevStateSnap = ctx.stateStore.takeSnapshot();

      const rollbackCallback = (): void => {
        discardPendingQueues();
        const emitted = ctx.reactSession.drainOps();
        const hadUncaught = ctx.reactSession.container.uncaughtError !== null;
        ctx.reactSession.container.uncaughtError = null;
        ctx.stateStore.restoreSnapshot(prevStateSnap);
        if (emitted.length === 0 && !hadUncaught) return;
        const hasStructural =
          hadUncaught ||
          emitted.some((op) => op[0] === 1 || op[0] === 2 || op[0] === 3 || op[0] === 4);
        if (!hasStructural) {
          ctx.budget.reset();
          ctx.fatalError = null;
          ctx.renderError = null;
          ctx.stateStore.beginRenderPass(false);
          try {
            ctx.reactSession.renderSync(buildRootElement(ctx));
          } catch {
            ctx.reactSession.unmountSync();
            contexts.delete(ctx.contextId);
          } finally {
            ctx.stateStore.endRenderPass(false);
            ctx.reactSession.drainOps();
            discardPendingQueues();
          }
        } else {
          ctx.reactSession.unmountSync();
          contexts.delete(ctx.contextId);
        }
      };

      try {
        runInSyncBatch(() => {
          ctx.stateStore.beginBatch();
          try {
            ctx.interactionCapability = isUserInteraction ? { consumed: false } : null;
            try {
              cb(...args);
            } finally {
              // Revoke one-shot gesture capability immediately after the direct callback body so
              // triggered re-renders and passive useEffects cannot dispatch open_url/share.
              ctx.interactionCapability = null;
            }
            ctx.stateStore.commitBatch();
          } catch (err) {
            ctx.stateStore.abortBatch();
            throw err;
          }
        });
        if (!ctx.fatalError && !ctx.renderError && ctx.reactSession.container.uncaughtError === null) {
          ctx.reactSession.flushEffectsAndSync(() => ctx.fatalError);
        }
      } catch (err) {
        rollbackCallback();
        return {
          ops: [],
          error: formatErrorResult(err, "CALLBACK_RUNTIME_ERROR"),
        };
      } finally {
        ctx.interactionCapability = null;
      }

      const terminalErr =
        ctx.fatalError ?? ctx.renderError ?? ctx.reactSession.container.uncaughtError;
      if (terminalErr !== null && terminalErr !== undefined) {
        rollbackCallback();
        return {
          ops: [],
          error: formatErrorResult(terminalErr, "CALLBACK_RUNTIME_ERROR"),
        };
      }

      const stateResult = ctx.stateStore.exportSnapshot();
      if (!stateResult.ok) {
        rollbackCallback();
        return {
          ops: [],
          error: {
            code: stateResult.code ?? "STATE_VALIDATION_FAILED",
            message: stateResult.message ?? "Program state violated hard quota",
          },
        };
      }

      const ops = ctx.reactSession.drainOps();
      const anomalies = detectPatchOpAnomalies(ops);
      return {
        ops,
        programState: stateResult.snapshot,
        emittedActions: ctx.pendingActions.length > 0 ? [...ctx.pendingActions] : undefined,
        nodeErrors: ctx.nodeErrors.length > 0 ? [...ctx.nodeErrors] : undefined,
        ...(anomalies.length > 0 ? { anomalies } : {}),
      };
    },

    unmount(contextId) {
      const ctx = contexts.get(contextId);
      if (ctx) {
        ctx.reactSession.unmountSync();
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
      const res = ctx.stateStore.exportSnapshot();
      return res.ok ? (res.snapshot ?? null) : null;
    },

    exportProgramState(contextId) {
      const ctx = contexts.get(contextId);
      if (!ctx) return null;
      const res = ctx.stateStore.exportSnapshot();
      if (!res.ok || !res.snapshot) return {};
      try {
        return JSON.parse(JSON.stringify(res.snapshot)) as Record<string, unknown>;
      } catch {
        return {};
      }
    },
  };
}
