import React from "react";
import {
  validateAndCloneActionChain,
  type ActionEnvelope,
  type ActionGestureCapability,
  type ComponentResultEnvelope,
  type HostContext,
} from "@intelligent-ui/protocol";
import {
  ComponentErrorBoundary,
  PublicErrorBoundary,
  RenderRevisionCtx,
  useComponentResultHook,
  useComponentResultsHook,
  useHostContextHook,
} from "./react-boundaries.js";
import type { NodeErrorRecord } from "./react-host.js";
import {
  isFatalSandboxError,
  safeKey,
  sanitizeJsxProps,
} from "./runtime-guards.js";
import { useNamedState, type ProgramStateStore } from "./state-store.js";

const WRAPPED_BOUNDARY_MARKER = Symbol("iui.wrappedBoundary");

export type ComponentFn = (props: Record<string, unknown>) => React.ReactNode;
export type CompiledProgramRunner = (...args: unknown[]) => void;
export type CompiledDefinitionRunner = (...args: unknown[]) => ComponentFn;

export interface InternalStepBudget {
  reset(): void;
  readonly check: (limit?: number) => void;
}

export interface CachedDefinitionEntry {
  readonly source: string;
  readonly impl: ComponentFn;
}

export interface FacadeContext {
  readonly stateStore: ProgramStateStore;
  readonly componentResults: Record<string, ComponentResultEnvelope>;
  readonly accessedComponentResultIds: Set<string>;
  readonly definitionCache: Map<string, CachedDefinitionEntry>;
  readonly definitionWrappers: Map<string, ComponentFn>;
  readonly helperWrappers: WeakMap<ComponentFn, ComponentFn>;
  readonly componentsView: Record<string, ComponentFn>;
  readonly pendingActions: ActionEnvelope[];
  readonly nodeErrors: NodeErrorRecord[];
  interactionCapability: ActionGestureCapability | null;
  fatalError: unknown;
  capturedRender: (() => React.ReactNode) | null;
  capturedHookSignature: string;
  hostRuntime: Record<string, unknown>;
  llmRuntime: Record<string, unknown>;
}

function isReactElementObjectType(type: unknown): boolean {
  return typeof type === "object" && type !== null && "$$typeof" in (type as object);
}

export function makeStepBudget(maxSteps: number, onFatal: (err: Error) => void): InternalStepBudget {
  let steps = 0;
  const check = Object.freeze((limit?: number): void => {
    const cap =
      typeof limit === "number" && Number.isFinite(limit) && limit > 0
        ? Math.min(limit, maxSteps)
        : maxSteps;
    if (++steps > cap) {
      const err = Object.assign(new Error("STEP_LIMIT_EXCEEDED"), {
        code: "STEP_LIMIT_EXCEEDED",
      });
      onFatal(err);
      throw err;
    }
  });
  return {
    reset() {
      steps = 0;
    },
    check,
  };
}

export function getOrCreateDefinitionWrapper(ctx: FacadeContext, name: string): ComponentFn {
  const existing = ctx.definitionWrappers.get(name);
  if (existing) return existing;

  const Inner: ComponentFn = (props) => {
    const entry = ctx.definitionCache.get(name);
    if (!entry) {
      throw new TypeError(`Component "${name}" is not initialized`);
    }
    return entry.impl(props);
  };
  const Wrapper: ComponentFn = (props) => {
    const revision = React.useContext(RenderRevisionCtx);
    return React.createElement(
      ComponentErrorBoundary,
      {
        name,
        resetKey: revision,
        onError: (component, error) => {
          if (isFatalSandboxError(error)) {
            if (!ctx.fatalError) ctx.fatalError = error;
            return;
          }
          const message = error instanceof Error ? error.message : String(error);
          ctx.nodeErrors.push({ component, message });
        },
      },
      React.createElement(Inner, props)
    );
  };
  (Wrapper as unknown as Record<symbol, boolean>)[WRAPPED_BOUNDARY_MARKER] = true;
  ctx.definitionWrappers.set(name, Wrapper);
  return Wrapper;
}

function getOrCreateHelperWrapper(ctx: FacadeContext, fn: ComponentFn): ComponentFn {
  if ((fn as unknown as Record<symbol, boolean>)[WRAPPED_BOUNDARY_MARKER]) {
    return fn;
  }
  const existing = ctx.helperWrappers.get(fn);
  if (existing) return existing;
  const compName = fn.name || "Component";
  const Wrapper: ComponentFn = (props) => {
    const revision = React.useContext(RenderRevisionCtx);
    return React.createElement(
      ComponentErrorBoundary,
      {
        name: compName,
        resetKey: revision,
        onError: (component, error) => {
          if (isFatalSandboxError(error)) {
            if (!ctx.fatalError) ctx.fatalError = error;
            return;
          }
          const message = error instanceof Error ? error.message : String(error);
          ctx.nodeErrors.push({ component, message });
        },
      },
      React.createElement(fn as React.ComponentType<Record<string, unknown>>, props)
    );
  };
  (Wrapper as unknown as Record<symbol, boolean>)[WRAPPED_BOUNDARY_MARKER] = true;
  ctx.helperWrappers.set(fn, Wrapper);
  return Wrapper;
}

export function buildRuntimeFacades(ctx: FacadeContext): void {
  const useState = function useState<T>(
    initialValue: T | (() => T),
    options?: { key?: string }
  ): [T, (next: T | ((prev: T) => T)) => void] {
    if (options !== undefined && options !== null && typeof options === "object" && "key" in options) {
      const key = options.key;
      if (typeof key !== "string" || key.length === 0) {
        const err = Object.assign(new Error(`Forbidden state key "${String(key)}"`), {
          code: "STATE_FORBIDDEN_KEY",
        });
        if (!ctx.fatalError) ctx.fatalError = err;
        throw err;
      }
      try {
        return useNamedState(ctx.stateStore, key, initialValue);
      } catch (err) {
        if (isFatalSandboxError(err) && !ctx.fatalError) {
          ctx.fatalError = err;
        }
        throw err;
      }
    }
    return React.useState(initialValue);
  };

  const makeJsx = (isLlm: boolean) =>
    (
      type: unknown,
      props: Record<string, unknown> | null,
      ...children: React.ReactNode[]
    ): React.ReactElement => {
      if (type === React.Fragment) {
        return React.createElement(React.Fragment, props, ...children);
      }
      if (typeof type === "string") {
        const resolved = sanitizeJsxProps(type, props, isLlm);
        return React.createElement(type, resolved, ...children);
      }
      if (typeof type === "function") {
        const target = isLlm ? getOrCreateHelperWrapper(ctx, type as ComponentFn) : type;
        return React.createElement(target as React.ComponentType<Record<string, unknown>>, props, ...children);
      }
      if (!isLlm && isReactElementObjectType(type)) {
        return React.createElement(type as React.ElementType, props, ...children);
      }
      throw new TypeError("Missing element type in the rendered tree");
    };

  const makeUseAction = (allowOpenUrl: boolean) => () =>
    (action: ActionEnvelope): { ok: boolean; code?: string; message?: string } => {
      const check = validateAndCloneActionChain(action, {
        allowOpenUrl,
        requireGestureCheck: true,
        interactionCapability: ctx.interactionCapability,
      });
      if (!check.ok) {
        const err = Object.assign(new Error(check.message), { code: check.code });
        if (!ctx.fatalError) ctx.fatalError = err;
        throw err;
      }
      ctx.pendingActions.push(check.cloned);
      return { ok: true };
    };

  const componentsProxy = new Proxy(ctx.componentsView, {
    get(_target, prop) {
      return typeof prop === "string" ? ctx.componentsView[prop] : undefined;
    },
    set: () => false,
    defineProperty: () => false,
    deleteProperty: () => false,
    has: (_target, prop) =>
      typeof prop === "string" && Object.prototype.hasOwnProperty.call(ctx.componentsView, prop),
    ownKeys: () => Object.keys(ctx.componentsView),
    getOwnPropertyDescriptor(_target, prop) {
      if (typeof prop === "string" && Object.prototype.hasOwnProperty.call(ctx.componentsView, prop)) {
        return { configurable: true, enumerable: true, writable: false, value: ctx.componentsView[prop] };
      }
      return undefined;
    },
  });

  ctx.hostRuntime = Object.freeze(
    Object.assign(Object.create(null), {
      jsx: makeJsx(false),
      Fragment: React.Fragment,
      safeKey,
      components: componentsProxy,
      useState,
      useId: React.useId,
      useMemo: React.useMemo,
      useCallback: React.useCallback,
      useRef: React.useRef,
      useEffect: React.useEffect,
      useReducer: React.useReducer,
      createContext: React.createContext,
      useContext: React.useContext,
      ErrorBoundary: PublicErrorBoundary,
      useHostContext: useHostContextHook,
      useComponentResult: useComponentResultHook,
      useComponentResults: useComponentResultsHook,
      useAction: makeUseAction(true),
    })
  );

  ctx.llmRuntime = Object.freeze(
    Object.assign(Object.create(null), {
      jsx: makeJsx(true),
      Fragment: React.Fragment,
      safeKey,
      safe<T>(evaluate: () => T, fallback: T): T {
        try {
          return evaluate();
        } catch (err) {
          if (isFatalSandboxError(err)) {
            if (!ctx.fatalError) ctx.fatalError = err;
            throw err;
          }
          const message = err instanceof Error ? err.message : String(err);
          ctx.nodeErrors.push({ component: "Expression", message });
          return fallback;
        }
      },
      components: componentsProxy,
      useState,
      useId: React.useId,
      useMemo: React.useMemo,
      useCallback: React.useCallback,
      useRef: React.useRef,
      useHostContext: useHostContextHook,
      useAction: makeUseAction(false),
      render(fnOrTree: (() => React.ReactNode) | React.ReactNode, hookSignature?: string): void {
        ctx.capturedRender =
          typeof fnOrTree === "function" ? (fnOrTree as () => React.ReactNode) : () => fnOrTree;
        ctx.capturedHookSignature = typeof hookSignature === "string" ? hookSignature : "";
      },
    })
  );
}

export function freezeHostContext(hostContext?: Partial<HostContext>): HostContext {
  return Object.freeze({
    theme: hostContext?.theme ?? "light",
    breakpoint: hostContext?.breakpoint ?? "compact",
    locale: hostContext?.locale ?? "en-US",
  });
}
