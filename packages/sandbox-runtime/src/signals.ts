import type { HostBreakpoint, HostContext, HostThemeMode, PartialHostContext } from "@intelligent-ui/protocol";
import { RUNTIME_STATE_LIMITS, validateAndCloneState, type GuardedStateResult } from "./state-guard.js";

export interface Signal<T> {
  value: T;
  get(): T;
  set(next: T): void;
}

export interface ReadonlySignal<T> {
  readonly value: T;
  get(): T;
}

type Listener = () => void;

export interface SignalContext {
  signal<T>(initialValue: T, name?: string): Signal<T>;
  computed<T>(fn: () => T): ReadonlySignal<T>;
  batch<T>(fn: () => T): T;
  effect(fn: () => void): () => void;
  useState<T>(initialValue: T, name?: string): [T, (next: T | ((prev: T) => T)) => void];
  readonly theme: ReadonlySignal<HostThemeMode>;
  readonly breakpoint: ReadonlySignal<HostBreakpoint>;
  readonly locale: ReadonlySignal<string>;
  beginModuleHydration(): void;
  markReady(): void;
  updateHostContext(host: PartialHostContext): void;
  exportSnapshot(): GuardedStateResult;
  hasDirtyRender(): boolean;
  clearDirtyRender(): void;
}

export function createSignalContext(
  initialSavedState?: Record<string, unknown>,
  initialHostContext: HostContext = { theme: "light", breakpoint: "compact" }
): SignalContext {
  const signalDict: Record<string, unknown> = {};
  const rawSavedSignals = initialSavedState?.[RUNTIME_STATE_LIMITS.signalStorageKey];
  if (
    rawSavedSignals &&
    typeof rawSavedSignals === "object" &&
    !Array.isArray(rawSavedSignals) &&
    Object.getPrototypeOf(rawSavedSignals) === Object.prototype
  ) {
    for (const [k, v] of Object.entries(rawSavedSignals as Record<string, unknown>)) {
      signalDict[k] = v;
    }
  }

  let syncing = true;
  let ready = false;
  let batchDepth = 0;
  let dirtyRender = false;
  let anonCounter = 0;

  let activeTracker: Set<Set<Listener>> | null = null;
  const queuedListeners = new Set<Listener>();
  const pendingEffects: Array<() => void> = [];
  const activeDisposers: Array<() => void> = [];

  const notifySubscribers = (subs: Set<Listener>): void => {
    dirtyRender = true;
    for (const listener of [...subs]) {
      if (batchDepth > 0) {
        queuedListeners.add(listener);
      } else {
        listener();
      }
    }
  };

  const flushBatch = (): void => {
    if (batchDepth > 0) return;
    while (queuedListeners.size > 0) {
      const listeners = [...queuedListeners];
      queuedListeners.clear();
      for (const l of listeners) l();
    }
  };

  const makeInternalSignal = <T>(
    initialValue: T,
    persistKey: string | null
  ): { sig: Signal<T>; setInternal: (v: T) => void } => {
    const subscribers = new Set<Listener>();
    let currentValue: T =
      persistKey !== null && Object.prototype.hasOwnProperty.call(signalDict, persistKey)
        ? (signalDict[persistKey] as T)
        : initialValue;

    if (persistKey !== null && !Object.prototype.hasOwnProperty.call(signalDict, persistKey)) {
      signalDict[persistKey] = currentValue;
    }

    const getVal = (): T => {
      if (activeTracker) {
        activeTracker.add(subscribers);
      }
      return currentValue;
    };

    const setInternal = (next: T): void => {
      if (Object.is(currentValue, next)) return;
      currentValue = next;
      if (persistKey !== null) {
        signalDict[persistKey] = next;
      }
      if (!syncing) {
        notifySubscribers(subscribers);
      }
    };

    const sig: Signal<T> & { toString(): string; valueOf(): T } = {
      get value() {
        return getVal();
      },
      set value(next: T) {
        setInternal(next);
      },
      get: getVal,
      set: setInternal,
      toString() {
        return String(getVal());
      },
      valueOf() {
        return getVal();
      },
    };
    return { sig, setInternal };
  };

  const hostTheme = makeInternalSignal<HostThemeMode>(initialHostContext.theme, null);
  const hostBreakpoint = makeInternalSignal<HostBreakpoint>(initialHostContext.breakpoint, null);
  const hostLocale = makeInternalSignal<string>(initialHostContext.locale ?? "en-US", null);

  const signal = <T>(initialValue: T, name?: string): Signal<T> => {
    const key = typeof name === "string" && name.length > 0 ? name : `__anon_${++anonCounter}`;
    return makeInternalSignal(initialValue, key).sig;
  };

  const computed = <T>(fn: () => T): ReadonlySignal<T> => {
    const subscribers = new Set<Listener>();
    let cachedValue: T;
    let stale = true;
    let deps = new Set<Set<Listener>>();

    const onDepChange = (): void => {
      if (!stale) {
        stale = true;
        notifySubscribers(subscribers);
      }
    };

    const recompute = (): T => {
      for (const d of deps) d.delete(onDepChange);
      deps = new Set<Set<Listener>>();
      const prevTracker = activeTracker;
      activeTracker = deps;
      try {
        cachedValue = fn();
        stale = false;
      } finally {
        activeTracker = prevTracker;
      }
      for (const d of deps) d.add(onDepChange);
      return cachedValue;
    };

    const getVal = (): T => {
      if (activeTracker) {
        activeTracker.add(subscribers);
      }
      return stale ? recompute() : cachedValue;
    };

    const comp: ReadonlySignal<T> & { toString(): string; valueOf(): T } = {
      get value() {
        return getVal();
      },
      get: getVal,
      toString() {
        return String(getVal());
      },
      valueOf() {
        return getVal();
      },
    };
    return comp;
  };

  const batch = <T>(fn: () => T): T => {
    batchDepth += 1;
    try {
      return fn();
    } finally {
      batchDepth -= 1;
      flushBatch();
    }
  };

  const effect = (fn: () => void): (() => void) => {
    let disposed = false;
    let deps = new Set<Set<Listener>>();

    const run = (): void => {
      if (disposed) return;
      for (const d of deps) d.delete(run);
      deps = new Set<Set<Listener>>();
      const prevTracker = activeTracker;
      activeTracker = deps;
      try {
        fn();
      } finally {
        activeTracker = prevTracker;
      }
      for (const d of deps) d.add(run);
    };

    const dispose = (): void => {
      disposed = true;
      for (const d of deps) d.delete(run);
      deps.clear();
    };
    activeDisposers.push(dispose);

    if (ready) {
      run();
    } else {
      pendingEffects.push(run);
    }
    return dispose;
  };

  const useState = <T>(
    initialValue: T,
    name?: string
  ): [T, (next: T | ((prev: T) => T)) => void] => {
    const sig = signal(initialValue, name);
    const setter = (next: T | ((prev: T) => T)): void => {
      const resolved =
        typeof next === "function" ? (next as (prev: T) => T)(sig.get()) : next;
      sig.set(resolved);
    };
    return [sig.get(), setter];
  };

  const theme = computed(() => hostTheme.sig.get());
  const breakpoint = computed(() => hostBreakpoint.sig.get());
  const locale = computed(() => hostLocale.sig.get());

  return {
    signal,
    computed,
    batch,
    effect,
    useState,
    theme,
    breakpoint,
    locale,
    beginModuleHydration() {
      syncing = true;
      ready = false;
      anonCounter = 0;
      for (const dispose of activeDisposers) dispose();
      activeDisposers.length = 0;
      pendingEffects.length = 0;
    },
    markReady() {
      syncing = false;
      ready = true;
      const toRun = [...pendingEffects];
      pendingEffects.length = 0;
      for (const run of toRun) run();
    },
    updateHostContext(host: PartialHostContext) {
      batch(() => {
        if (host.theme !== undefined) hostTheme.setInternal(host.theme);
        if (host.breakpoint !== undefined) hostBreakpoint.setInternal(host.breakpoint);
        if (host.locale !== undefined) hostLocale.setInternal(host.locale);
      });
    },
    exportSnapshot(): GuardedStateResult {
      return validateAndCloneState({
        [RUNTIME_STATE_LIMITS.signalStorageKey]: signalDict,
      });
    },
    hasDirtyRender() {
      return dirtyRender;
    },
    clearDirtyRender() {
      dirtyRender = false;
    },
  };
}
