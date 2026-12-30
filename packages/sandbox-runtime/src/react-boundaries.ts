import React from "react";
import {
  clonePlainJsonValue,
  deepFreezeValue,
  type ComponentResultEnvelope,
  type HostContext,
} from "@intelligent-ui/protocol";
import { safeKey } from "./runtime-guards.js";

export interface ComponentResultsContextValue {
  readonly results: Record<string, ComponentResultEnvelope>;
  readonly accessedIds: Set<string>;
}

const DEFAULT_HOST_CONTEXT: HostContext = Object.freeze({
  theme: "light",
  breakpoint: "compact",
  locale: "en-US",
});

const UNAVAILABLE_COMPONENT_RESULT: ComponentResultEnvelope = Object.freeze({
  status: "failed",
  code: "unavailable",
  retryable: false,
});

export const HostContextCtx = React.createContext<HostContext>(DEFAULT_HOST_CONTEXT);
export const ComponentResultsCtx = React.createContext<ComponentResultsContextValue>({
  results: Object.freeze({}),
  accessedIds: new Set<string>(),
});
export const RenderRevisionCtx = React.createContext<number>(0);

interface ComponentErrorBoundaryProps {
  readonly name: string;
  readonly resetKey: number;
  readonly onError: (component: string, error: unknown) => void;
  readonly children?: React.ReactNode;
}

interface ComponentErrorBoundaryState {
  readonly hasError: boolean;
  readonly resetKey: number;
}

/**
 * Internal React Class ErrorBoundary defined at module load BEFORE `hardenRealm()`.
 * Isolates host/helper component crashes without blanking sibling elements, while
 * letting `ctx.fatalError` abort step-limit and security violations deterministically.
 */
export class ComponentErrorBoundary extends React.Component<
  ComponentErrorBoundaryProps,
  ComponentErrorBoundaryState
> {
  constructor(props: ComponentErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(): Partial<ComponentErrorBoundaryState> {
    return { hasError: true };
  }

  static getDerivedStateFromProps(
    props: ComponentErrorBoundaryProps,
    state: ComponentErrorBoundaryState
  ): ComponentErrorBoundaryState | null {
    if (!Object.is(props.resetKey, state.resetKey)) {
      return { hasError: false, resetKey: props.resetKey };
    }
    return null;
  }

  override componentDidCatch(error: unknown): void {
    this.props.onError(this.props.name, error);
  }

  override render(): React.ReactNode {
    if (this.state.hasError) return null;
    return this.props.children ?? null;
  }
}

interface PublicErrorBoundaryProps {
  readonly fallback?: React.ReactNode | ((error: unknown) => React.ReactNode);
  readonly resetKey?: unknown;
  readonly children?: React.ReactNode;
}

interface PublicErrorBoundaryState {
  readonly hasError: boolean;
  readonly error: unknown;
  readonly resetKey: unknown;
}

/**
 * Public React Class ErrorBoundary exposed to trusted host `definitions`.
 */
export class PublicErrorBoundary extends React.Component<
  PublicErrorBoundaryProps,
  PublicErrorBoundaryState
> {
  constructor(props: PublicErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null, resetKey: props.resetKey };
  }

  static getDerivedStateFromError(error: unknown): Partial<PublicErrorBoundaryState> {
    return { hasError: true, error };
  }

  static getDerivedStateFromProps(
    props: PublicErrorBoundaryProps,
    state: PublicErrorBoundaryState
  ): PublicErrorBoundaryState | null {
    if (!Object.is(props.resetKey, state.resetKey)) {
      return { hasError: false, error: null, resetKey: props.resetKey };
    }
    return null;
  }

  override render(): React.ReactNode {
    if (this.state.hasError) {
      const fb = this.props.fallback;
      return typeof fb === "function" ? (fb as (err: unknown) => React.ReactNode)(this.state.error) : (fb ?? null);
    }
    return this.props.children ?? null;
  }
}

export function useHostContextHook(): HostContext {
  return React.useContext(HostContextCtx);
}

const frozenEnvelopeCache = new WeakMap<ComponentResultEnvelope, ComponentResultEnvelope>();

function readComponentResult(
  store: ComponentResultsContextValue,
  key: string,
  options?: { readonly optional?: boolean }
): ComponentResultEnvelope {
  const safe = safeKey(key);
  const trimmed = String(safe).trim();
  if (!trimmed) {
    return UNAVAILABLE_COMPONENT_RESULT;
  }
  const hasEntry = Object.prototype.hasOwnProperty.call(store.results, trimmed);
  if (hasEntry || !options?.optional) {
    store.accessedIds.add(trimmed);
  }
  if (hasEntry) {
    const raw = store.results[trimmed];
    if (raw) {
      let cached = frozenEnvelopeCache.get(raw);
      if (!cached) {
        cached = deepFreezeValue(clonePlainJsonValue(raw)) as ComponentResultEnvelope;
        frozenEnvelopeCache.set(raw, cached);
      }
      return cached;
    }
  }
  return UNAVAILABLE_COMPONENT_RESULT;
}

export function useComponentResultHook(key: string): ComponentResultEnvelope {
  const store = React.useContext(ComponentResultsCtx);
  return readComponentResult(store, key);
}

export function useComponentResultsHook(): (
  id: string,
  options?: { readonly optional?: boolean }
) => ComponentResultEnvelope {
  const store = React.useContext(ComponentResultsCtx);
  return React.useCallback(
    (id: string, options?: { readonly optional?: boolean }) =>
      readComponentResult(store, id, options),
    [store]
  );
}
