import {
  detectPatchOpAnomalies,
  isAllowedActionUrl,
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type HostContext,
  type PartialHostContext,
  type PropValue,
  type SandboxStepResult,
} from "@intelligent-ui/protocol";
import { captureFunctionConstructor } from "./harden.js";
import { FRAGMENT_TYPE, jsx, Reconciler, type ComponentFn, type VNodeChild } from "./reconciler.js";
import { createSignalContext, type SignalContext } from "./signals.js";

const DEFAULT_MAX_CONTEXTS = 32;
const DEFAULT_MAX_STEPS = 50000;
const COMPONENT_NAME_RE = /^[A-Z][A-Za-z0-9_]*$/;
const GESTURE_REQUIRED_ACTIONS = new Set([
  "open_url",
  "share",
]);
const FORBIDDEN_ACCESS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

export type CompiledProgramRunner = (
  __iui: unknown,
  __budget: unknown,
  globalThis: undefined,
  window: undefined,
  self: undefined,
  Function: undefined,
  evalFn?: undefined
) => void;

export type CompiledDefinitionRunner = (
  __iui: unknown,
  __budget: unknown,
  globalThis: undefined,
  window: undefined,
  self: undefined,
  Function: undefined,
  evalFn?: undefined
) => ComponentFn;

interface StepBudget {
  steps: number;
  limit: number;
  abort(): never;
}

interface CachedDefinitionFactory {
  readonly source: string;
  readonly factory: CompiledDefinitionRunner;
}

interface MountedContext {
  readonly contextId: string;
  generation: number;
  code: string;
  definitions: Record<string, string>;
  definitionFactories: Map<string, CachedDefinitionFactory>;
  componentResults: Record<string, ComponentResultEnvelope>;
  accessedComponentResultIds: Set<string>;
  hostContext: HostContext;
  signals: SignalContext;
  reconciler: Reconciler;
  renderFn: (() => VNodeChild) | null;
  budget: StepBudget;
  pendingActions: ActionEnvelope[];
  isUserInteraction: boolean;
}

function clonePlainJsonValue(val: unknown, depth = 0, seen?: Set<object>): PropValue {
  if (depth > 16 || val === null || val === undefined) return null;
  if (typeof val === "boolean" || typeof val === "string") return val;
  if (typeof val === "number") return Number.isFinite(val) ? val : null;
  if (typeof val !== "object") return null;
  const tracker = seen ?? new Set<object>();
  if (tracker.has(val)) return null;
  tracker.add(val);
  try {
    if (Array.isArray(val)) {
      const arr: PropValue[] = [];
      for (let i = 0; i < val.length; i++) {
        arr.push(clonePlainJsonValue(val[i], depth + 1, tracker));
      }
      return arr;
    }
    const out: Record<string, PropValue> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (FORBIDDEN_ACCESS_KEYS.has(k) || k === "$cb" || v === undefined || typeof v === "function") continue;
      Object.defineProperty(out, k, {
        value: clonePlainJsonValue(v, depth + 1, tracker),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  } finally {
    tracker.delete(val);
  }
}

function deepFreezeValue<T>(val: T, seen = new Set<object>()): T {
  if (!val || typeof val !== "object") return val;
  if (seen.has(val as object)) return val;
  seen.add(val as object);
  if (Array.isArray(val)) {
    for (let i = 0; i < val.length; i++) deepFreezeValue(val[i], seen);
  } else {
    for (const k of Object.keys(val as Record<string, unknown>)) {
      deepFreezeValue((val as Record<string, unknown>)[k], seen);
    }
  }
  try {
    Object.freeze(val);
  } catch {
    // Best-effort freeze
  }
  return val;
}

function validateAndCloneActionChain(
  action: ActionEnvelope,
  isUserInteraction: boolean
): { ok: true; cloned: ActionEnvelope } | { ok: false; code: string; message: string } {
  if (typeof action !== "object" || action === null || Array.isArray(action)) {
    return { ok: false, code: "ACTION_INVALID", message: "Action must be a non-null object" };
  }
  const rawChain: Record<string, unknown>[] = [];
  const seen = new Set<object>();
  let cur: unknown = action;
  let depth = 0;
  while (cur !== undefined && cur !== null) {
    if (typeof cur !== "object" || Array.isArray(cur)) {
      return { ok: false, code: "ACTION_INVALID", message: "Action must be a non-null object" };
    }
    if (seen.has(cur)) {
      return { ok: false, code: "ACTION_CYCLE", message: "Cyclic fallbackAction chain detected" };
    }
    if (depth > 8) {
      return { ok: false, code: "ACTION_MAX_DEPTH", message: "Action fallback chain exceeded max depth" };
    }
    seen.add(cur);
    const rec = cur as Record<string, unknown>;
    rawChain.push(rec);
    cur = rec.fallbackAction;
    depth++;
  }

  let nextFallback: ActionEnvelope | undefined;
  for (let i = rawChain.length - 1; i >= 0; i--) {
    const rec = rawChain[i]!;
    const rawType = rec.type;
    if (typeof rawType !== "string" || rawType.trim().length === 0) {
      return { ok: false, code: "ACTION_INVALID", message: "Action type must be non-empty" };
    }
    const actionType = rawType.trim();

    if (GESTURE_REQUIRED_ACTIONS.has(actionType) && !isUserInteraction) {
      return {
        ok: false,
        code: "ACTION_GESTURE_REQUIRED",
        message: `Action "${actionType}" requires a direct user interaction gesture`,
      };
    }

    let clonedPayload: Record<string, PropValue> | undefined;
    if (rec.payload !== undefined && rec.payload !== null) {
      if (typeof rec.payload !== "object" || Array.isArray(rec.payload)) {
        return { ok: false, code: "ACTION_INVALID", message: "Action payload must be a plain object" };
      }
      clonedPayload = clonePlainJsonValue(rec.payload) as Record<string, PropValue>;
    }

    if (actionType === "open_url") {
      if (!isAllowedActionUrl(clonedPayload?.url)) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_url action requires an http://, https://, or single-slash relative URL",
        };
      }
    } else if (actionType === "open_image_lightbox") {
      const images = clonedPayload?.images;
      const imagesValid =
        images === undefined ||
        images === null ||
        (Array.isArray(images) &&
          images.every((item) =>
            typeof item === "string"
              ? isAllowedActionUrl(item)
              : Boolean(
                  item &&
                    typeof item === "object" &&
                    !Array.isArray(item) &&
                    isAllowedActionUrl((item as Record<string, unknown>).src)
                )
          ));
      if (!isAllowedActionUrl(clonedPayload?.src) || !imagesValid) {
        return {
          ok: false,
          code: "ACTION_UNSAFE_URL",
          message: "open_image_lightbox action requires http://, https://, or single-slash relative image URLs",
        };
      }
    } else if (
      actionType === "share" &&
      clonedPayload?.url !== undefined &&
      !isAllowedActionUrl(clonedPayload.url)
    ) {
      return {
        ok: false,
        code: "ACTION_UNSAFE_URL",
        message: `${actionType} action url must be an http://, https://, or single-slash relative URL`,
      };
    }

    nextFallback = Object.freeze({
      type: actionType,
      ...(clonedPayload ? { payload: deepFreezeValue(clonedPayload) } : {}),
      ...(nextFallback ? { fallbackAction: nextFallback } : {}),
    });
  }

  return { ok: true, cloned: nextFallback! };
}

function mergeSafeDefinitions(
  target: Record<string, string>,
  incoming: Record<string, string> | undefined
): void {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return;
  for (const [name, src] of Object.entries(incoming)) {
    if (
      !FORBIDDEN_ACCESS_KEYS.has(name) &&
      COMPONENT_NAME_RE.test(name) &&
      typeof src === "string" &&
      src.length > 0
    ) {
      target[name] = src;
    }
  }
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
  exportProgramState(contextId: string): Record<string, unknown>;
  /** Stages a precompiled runner (used in V8 vm contexts with codeGeneration.strings=false). */
  registerPrecompiledRunner?(
    runner: CompiledProgramRunner,
    precompiledDefinitions?: Record<string, CompiledDefinitionRunner>
  ): void;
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

  const safeKey = (key: unknown): string | number => {
    if (typeof key === "symbol") {
      throw Object.assign(new TypeError("Symbol property access is forbidden inside intelligent-ui sandbox"), {
        code: "FORBIDDEN_PROPERTY_ACCESS",
      });
    }
    if (typeof key === "number") return key;
    const strKey = String(key);
    if (FORBIDDEN_ACCESS_KEYS.has(strKey)) {
      throw Object.assign(new TypeError(`Property access "${strKey}" is forbidden inside intelligent-ui sandbox`), {
        code: "FORBIDDEN_PROPERTY_ACCESS",
      });
    }
    return strKey;
  };

  const parseFiniteCoord = (raw: unknown, min: number, max: number): number | undefined => {
    if (raw === null || raw === undefined || raw === "") return undefined;
    const n = typeof raw === "number" ? raw : Number(String(raw).trim());
    return Number.isFinite(n) && n >= min && n <= max ? n : undefined;
  };

  const nonEmptyString = (raw: unknown): string | undefined => {
    if (typeof raw !== "string") return undefined;
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  };

  const hydrateMapProps = (ctx: MountedContext, props: Record<string, unknown>): Record<string, unknown> => {
    if (!Array.isArray(props.markers)) return props;
    let changed = false;
    const hydratedMarkers = props.markers.map((rawMarker) => {
      if (!rawMarker || typeof rawMarker !== "object" || Array.isArray(rawMarker)) return rawMarker;
      const marker = rawMarker as Record<string, unknown>;
      const id = nonEmptyString(marker.id);
      if (!id || !Object.prototype.hasOwnProperty.call(ctx.componentResults, id)) return rawMarker;
      ctx.accessedComponentResultIds.add(id);
      const env = ctx.componentResults[id];
      if (!env || env.status !== "resolved" || !env.state || typeof env.state !== "object" || Array.isArray(env.state)) {
        return rawMarker;
      }
      const s = env.state as Record<string, unknown>;
      const stateLat = parseFiniteCoord(s.lat ?? s.latitude, -90, 90);
      const stateLng = parseFiniteCoord(s.lng ?? s.lon ?? s.longitude, -180, 180);
      const hasStateCoords = stateLat !== undefined && stateLng !== undefined;
      const stateTitle = nonEmptyString(s.title) ?? nonEmptyString(s.name);
      const stateSubtitle = nonEmptyString(s.subtitle) ?? nonEmptyString(s.address);
      const stateCrs = nonEmptyString(s.crs);
      const rawImg = s.imageUrl ?? s.image;
      const stateImage =
        nonEmptyString(rawImg) ??
        (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
          ? nonEmptyString((rawImg as Record<string, unknown>).src) ?? nonEmptyString((rawImg as Record<string, unknown>).url)
          : undefined);
      const rawAction = s.action && typeof s.action === "object" && !Array.isArray(s.action)
        ? (s.action as Record<string, unknown>)
        : null;
      const stateUrl =
        nonEmptyString(s.bookingUrl) ??
        nonEmptyString(s.url) ??
        (rawAction ? nonEmptyString(rawAction.url) : undefined);

      const next: Record<string, unknown> = { ...marker };
      if (hasStateCoords) {
        next.lat = stateLat;
        next.lng = stateLng;
      }
      if (!nonEmptyString(next.title) && stateTitle) next.title = stateTitle;
      if (!nonEmptyString(next.subtitle) && stateSubtitle) next.subtitle = stateSubtitle;
      if (!nonEmptyString(next.crs) && stateCrs) next.crs = stateCrs;
      if (!nonEmptyString(next.imageUrl) && !nonEmptyString(next.image) && stateImage) next.imageUrl = stateImage;
      if (!nonEmptyString(next.url) && stateUrl) next.url = stateUrl;
      changed = true;
      return next;
    });
    return changed ? { ...props, markers: hydratedMarkers } : props;
  };

  const hydrateImageProps = (ctx: MountedContext, props: Record<string, unknown>): Record<string, unknown> => {
    const id = nonEmptyString(props.id);
    if (!id || !Object.prototype.hasOwnProperty.call(ctx.componentResults, id)) return props;
    ctx.accessedComponentResultIds.add(id);
    const env = ctx.componentResults[id];
    if (!env || env.status !== "resolved" || !env.state || typeof env.state !== "object" || Array.isArray(env.state)) {
      return props;
    }
    const s = env.state as Record<string, unknown>;
    const rawImg = s.imageUrl ?? s.src ?? s.image;
    const stateSrc =
      nonEmptyString(rawImg) ??
      (rawImg && typeof rawImg === "object" && !Array.isArray(rawImg)
        ? nonEmptyString((rawImg as Record<string, unknown>).src) ?? nonEmptyString((rawImg as Record<string, unknown>).url)
        : undefined);
    const stateAlt = nonEmptyString(s.alt) ?? nonEmptyString(s.title) ?? nonEmptyString(s.name);
    if (!stateSrc && (!stateAlt || nonEmptyString(props.alt))) return props;
    const next: Record<string, unknown> = { ...props };
    if (stateSrc) next.src = stateSrc;
    if (!nonEmptyString(next.alt) && stateAlt) next.alt = stateAlt;
    return next;
  };

  const buildRuntimeApi = (ctx: MountedContext) => {
    let capturedRender: (() => VNodeChild) | null = null;
    const components: Record<string, ComponentFn> = Object.create(null);
    const runtimeJsx = (
      type: string | ComponentFn,
      props: Record<string, unknown> | null,
      ...children: VNodeChild[]
    ) => {
      const resolvedProps =
        props && type === "map"
          ? hydrateMapProps(ctx, props)
          : props && type === "image"
            ? hydrateImageProps(ctx, props)
            : props;
      return jsx(type, resolvedProps, ...children);
    };
    const runtime = Object.assign(Object.create(null), {
      jsx: runtimeJsx,
      Fragment: FRAGMENT_TYPE,
      safeKey,
      components,
      signal: ctx.signals.signal,
      computed: ctx.signals.computed,
      batch: ctx.signals.batch,
      effect: ctx.signals.effect,
      useState: ctx.signals.useState,
      theme: ctx.signals.theme,
      breakpoint: ctx.signals.breakpoint,
      locale: ctx.signals.locale,
      useComponentResult(key: string): ComponentResultEnvelope {
        const safe = safeKey(key);
        const trimmed = String(safe).trim();
        if (!trimmed) {
          return Object.freeze({
            status: "failed",
            code: "unavailable",
            retryable: false,
          }) as ComponentResultEnvelope;
        }
        ctx.accessedComponentResultIds.add(trimmed);
        if (Object.prototype.hasOwnProperty.call(ctx.componentResults, trimmed)) {
          const raw = ctx.componentResults[trimmed];
          if (raw) return deepFreezeValue(clonePlainJsonValue(raw)) as ComponentResultEnvelope;
        }
        if (Object.keys(ctx.componentResults).length > 0) {
          return Object.freeze({
            status: "failed",
            code: "unavailable",
            retryable: false,
          }) as ComponentResultEnvelope;
        }
        return Object.freeze({ status: "pending" }) as ComponentResultEnvelope;
      },
      useAction() {
        return (action: ActionEnvelope): { ok: boolean; code?: string; message?: string } => {
          const check = validateAndCloneActionChain(action, ctx.isUserInteraction);
          if (!check.ok) {
            throw Object.assign(new Error(check.message), { code: check.code });
          }
          ctx.pendingActions.push(check.cloned);
          return { ok: true };
        };
      },
      render(fnOrTree: (() => VNodeChild) | VNodeChild): void {
        capturedRender = typeof fnOrTree === "function" ? (fnOrTree as () => VNodeChild) : () => fnOrTree;
      },
    });
    Object.freeze(runtime);
    return {
      runtime,
      components,
      getRenderFn: () => capturedRender,
    };
  };

  const evaluateAndCommit = (ctx: MountedContext, recompileModule: boolean): SandboxStepResult => {
    ctx.budget.steps = 0;
    ctx.pendingActions = [];
    ctx.accessedComponentResultIds.clear();

    try {
      if (recompileModule) {
        ctx.signals.beginModuleHydration();
        const { runtime, components, getRenderFn } = buildRuntimeApi(ctx);

        const precompiledDefs = stagedPrecompiledDefinitions;
        stagedPrecompiledDefinitions = null;

        // Definitions cross a JSON object / native Dictionary boundary. A factory
        // may destructure a dependency before its entry is visited, even when
        // the server emitted the two definitions in dependency order. Provide
        // forward references scoped to this render generation only.
        for (const name of Object.keys(ctx.definitions)) {
          const forward: ComponentFn = props => {
            const implementation = components[name];
            if (!implementation || implementation === forward) {
              throw new TypeError(`Component "${name}" is not initialized`);
            }
            return implementation(props);
          };
          components[name] = forward;
        }

        // Materialize deduplicated host component definitions (cached by exact source string).
        for (const [name, source] of Object.entries(ctx.definitions)) {
          let factory: CompiledDefinitionRunner;
          const cached = ctx.definitionFactories.get(name);
          if (cached && cached.source === source) {
            factory = cached.factory;
          } else if (precompiledDefs && Object.prototype.hasOwnProperty.call(precompiledDefs, name)) {
            factory = precompiledDefs[name]!;
            ctx.definitionFactories.set(name, { source, factory });
          } else {
            factory = compileFactory(
              "__iui",
              "__budget",
              "globalThis",
              "window",
              "self",
              "Function",
              `"use strict";\n${source}`
            ) as unknown as CompiledDefinitionRunner;
            ctx.definitionFactories.set(name, { source, factory });
          }
          const fn = factory(runtime, ctx.budget, undefined, undefined, undefined, undefined);
          if (typeof fn !== "function") {
            throw Object.assign(new TypeError(`Component definition "${name}" did not return a function`), {
              code: "INVALID_COMPONENT_DEFINITION",
            });
          }
          components[name] = fn;
        }
        Object.freeze(components);

        let runner: CompiledProgramRunner;
        if (stagedPrecompiledRunner) {
          runner = stagedPrecompiledRunner;
          stagedPrecompiledRunner = null;
        } else {
          runner = compileFactory(
            "__iui",
            "__budget",
            "globalThis",
            "window",
            "self",
            "Function",
            `"use strict";\n${ctx.code}`
          ) as unknown as CompiledProgramRunner;
        }
        runner(runtime, ctx.budget, undefined, undefined, undefined, undefined);
        ctx.renderFn = getRenderFn();
        ctx.signals.markReady();
      }

      if (!ctx.renderFn) {
        return {
          ops: [],
          error: { code: "NO_RENDER_OUTPUT", message: "Compiled program did not call __iui.render(...)" },
        };
      }

      // Evaluate render tree cleanly with a fresh render-scoped hook cursor.
      let tree: VNodeChild;
      ctx.signals.beginRenderPass();
      try {
        tree = ctx.renderFn();
      } finally {
        ctx.signals.endRenderPass();
      }

      // Validate program state BEFORE mutating Reconciler.mountedRoots so a state quota
      // rejection never leaves JS Reconciler out of sync with client VirtualNodeStore.
      const stateResult = ctx.signals.exportSnapshot();
      if (!stateResult.ok) {
        return {
          ops: [],
          error: {
            code: stateResult.code ?? "STATE_VALIDATION_FAILED",
            message: stateResult.message ?? "Program state violated hard quota",
          },
        };
      }

      const { ops, nodeErrors } = ctx.reconciler.commit(tree);
      ctx.signals.clearDirtyRender();
      const anomalies = detectPatchOpAnomalies(ops);
      const accessedIds = [...ctx.accessedComponentResultIds];

      return {
        ops,
        programState: stateResult.snapshot,
        ...(accessedIds.length > 0 ? { accessedComponentResultIds: accessedIds } : {}),
        emittedActions: ctx.pendingActions.length > 0 ? [...ctx.pendingActions] : undefined,
        nodeErrors: nodeErrors.length > 0 ? nodeErrors : undefined,
        ...(anomalies.length > 0 ? { anomalies } : {}),
      };
    } catch (err) {
      stagedPrecompiledRunner = null;
      stagedPrecompiledDefinitions = null;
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
    registerPrecompiledRunner(runner: CompiledProgramRunner, precompiledDefinitions?: Record<string, CompiledDefinitionRunner>) {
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
        existing.reconciler.clear();
      }

      const resolvedHostContext: HostContext = {
        theme: hostContext?.theme ?? "light",
        breakpoint: hostContext?.breakpoint ?? "compact",
        locale: hostContext?.locale ?? "en-US",
      };
      const safeDefinitions: Record<string, string> = Object.create(null);
      mergeSafeDefinitions(safeDefinitions, definitions);

      const ctx: MountedContext = {
        contextId,
        generation: 0,
        code,
        definitions: safeDefinitions,
        definitionFactories: new Map(),
        componentResults: { ...componentResults },
        accessedComponentResultIds: new Set(),
        hostContext: resolvedHostContext,
        signals: createSignalContext(programState, resolvedHostContext),
        reconciler: new Reconciler(),
        renderFn: null,
        budget: makeBudget(),
        pendingActions: [],
        isUserInteraction: false,
      };

      touchLru(ctx);
      return evaluateAndCommit(ctx, true);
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
      ctx.generation = generation;
      ctx.code = code;
      if (definitions !== undefined) {
        mergeSafeDefinitions(ctx.definitions, definitions);
      }
      if (componentResults !== undefined) {
        const merged = { ...ctx.componentResults };
        for (const [k, v] of Object.entries(componentResults)) {
          if (v?.status === "pending" && merged[k] && merged[k]!.status !== "pending") {
            continue;
          }
          merged[k] = v;
        }
        ctx.componentResults = merged;
      }
      if (hostContext) {
        ctx.hostContext = hostContext;
        ctx.signals.updateHostContext(hostContext);
      }
      return evaluateAndCommit(ctx, true);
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
      ctx.componentResults = { ...ctx.componentResults, ...componentResults };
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

    exportProgramState(contextId) {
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
