declare module "react-reconciler" {
  import type { ReactNode } from "react";

  export interface FiberRootHandle {
    readonly containerInfo: unknown;
  }

  export interface ReconcilerInstance<TContainer> {
    createContainer(
      containerInfo: TContainer,
      tag: number,
      hydrationCallbacks: null,
      isStrictMode: boolean,
      concurrentUpdatesByDefaultOverride: boolean | null,
      identifierPrefix: string,
      onUncaughtError: (error: unknown, errorInfo: { componentStack?: string }) => void,
      onCaughtError: (error: unknown, errorInfo: { componentStack?: string; errorBoundary?: unknown }) => void,
      onRecoverableError: (error: unknown, errorInfo: { componentStack?: string }) => void,
      onDefaultTransitionIndicator?: () => void
    ): FiberRootHandle;
    updateContainer(
      element: ReactNode,
      container: FiberRootHandle,
      parentComponent?: null,
      callback?: (() => void) | null
    ): number;
    updateContainerSync(
      element: ReactNode,
      container: FiberRootHandle,
      parentComponent?: null,
      callback?: (() => void) | null
    ): number;
    flushSyncFromReconciler<R>(fn?: () => R): R;
    flushSyncWork(): boolean;
    flushPassiveEffects(): boolean;
    batchedUpdates<A, R>(fn: (a: A) => R, a?: A): R;
  }

  export default function Reconciler<TContainer>(hostConfig: Record<string, unknown>): ReconcilerInstance<TContainer>;
}

declare module "react-reconciler/constants.js" {
  export const LegacyRoot: number;
  export const ConcurrentRoot: number;
  export const DiscreteEventPriority: number;
  export const ContinuousEventPriority: number;
  export const DefaultEventPriority: number;
  export const IdleEventPriority: number;
  export const NoEventPriority: number;
}
