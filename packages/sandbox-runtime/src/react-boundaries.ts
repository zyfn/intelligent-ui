import React from "react";
import type { ComponentResultEnvelope, HostContext } from "@intelligent-ui/protocol";
import { clonePlainJsonValue, deepFreezeValue, safeKey } from "./runtime-guards.js";

export interface ComponentResultsContextValue {
  readonly results: Record<string, ComponentResultEnvelope>;
  readonly accessedIds: Set<string>;
}

export const DEFAULT_HOST_CONTEXT: HostContext = Object.freeze({
  theme: "light",
  breakpoint: "compact",
  locale: "en-US",
});

const UNAVAILABLE_COMPONENT_RESULT: ComponentResultEnvelope = Object.freeze({
  status: "failed",
  code: "unavailable",
  retryable: false,
});

const PENDING_COMPONENT_RESULT: ComponentResultEnvelope = Object.freeze({
  status: "pending",
});

export const HostContextCtx = React.createContext<HostContext>(DEFAULT_HOST_CONTEXT);
export const ComponentResultsCtx = React.createContext<ComponentResultsContextValue>({
  results: Object.freeze({}),
  accessedIds: new Set<string>(),
});
export const RenderRevisionCtx = React.createContext<number>(0);

export interface ComponentErrorBoundaryProps {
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

export interface PublicErrorBoundaryProps {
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

export function useComponentResultHook(key: string): ComponentResultEnvelope {
  const store = React.useContext(ComponentResultsCtx);
  const safe = safeKey(key);
  const trimmed = String(safe).trim();
  if (!trimmed) {
    return UNAVAILABLE_COMPONENT_RESULT;
  }
  store.accessedIds.add(trimmed);
  if (Object.prototype.hasOwnProperty.call(store.results, trimmed)) {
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
  if (Object.keys(store.results).length > 0) {
    return UNAVAILABLE_COMPONENT_RESULT;
  }
  return PENDING_COMPONENT_RESULT;
}
