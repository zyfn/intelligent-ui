import type { HostBreakpoint, HostContext, HostThemeMode, PartialHostContext } from "@intelligent-ui/protocol";
import { RUNTIME_STATE_LIMITS, validateAndCloneState, type GuardedStateResult } from "./state-guard.js";

const FORBIDDEN_SIGNAL_NAMES = new Set(["__proto__", "constructor", "prototype"]);
// Capture Set.prototype.forEach before any untrusted code runs so internal notifications
// never depend on user-reachable iterator protocols.
const setForEach = Set.prototype.forEach;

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

interface SubscriberEntry {
  readonly fn: Listener;
  readonly syncInvalidate: boolean;
}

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
  beginRenderPass(): void;
  endRenderPass(): void;
  markReady(): void;
  updateHostContext(host: PartialHostContext): void;
  exportSnapshot(): GuardedStateResult;
  hasDirtyRender(): boolean;
  clearDirtyRender(): void;
}

function setOwnDataProp(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function snapshotSet<T>(set: Set<T>): T[] {
  const out: T[] = [];
  setForEach.call(set, (item: T) => {
    out.push(item);
  });
  return out;
}

export function createSignalContext(
  initialProgramState?: Record<string, unknown>,
  initialHostContext: HostContext = { theme: "light", breakpoint: "compact" }
): SignalContext {
  const signalDict: Record<string, unknown> = {};
  const rawSavedSignals = initialProgramState?.[RUNTIME_STATE_LIMITS.signalStorageKey];
  if (
    rawSavedSignals &&
    typeof rawSavedSignals === "object" &&
    !Array.isArray(rawSavedSignals) &&
    Object.getPrototypeOf(rawSavedSignals) === Object.prototype
  ) {
    for (const [k, v] of Object.entries(rawSavedSignals as Record<string, unknown>)) {
      if (!FORBIDDEN_SIGNAL_NAMES.has(k)) {
        setOwnDataProp(signalDict, k, v);
      }
    }
  }

  let syncing = true;
  let ready = false;
  let inRenderPass = false;
  let batchDepth = 0;
  let dirtyRender = false;
  let anonCounter = 0;
  let renderAnonCounter = 0;

  let activeTracker: Set<Set<SubscriberEntry>> | null = null;
  const queuedListeners = new Set<Listener>();
  const pendingEffects: Array<() => void> = [];
  const activeDisposers: Array<() => void> = [];

  const notifySubscribers = (subs: Set<SubscriberEntry>): void => {
    dirtyRender = true;
    const entries = snapshotSet(subs);
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i]!;
      // Computed dirty invalidations must propagate synchronously even inside batch()
      // so reads of computed.value inside event callbacks never see stale cached values.
      if (entry.syncInvalidate || batchDepth === 0) {
        entry.fn();
      } else {
        queuedListeners.add(entry.fn);
      }
    }
  };

  const flushBatch = (): void => {
    if (batchDepth > 0) return;
    while (queuedListeners.size > 0) {
      const listeners = snapshotSet(queuedListeners);
      queuedListeners.clear();
      for (let i = 0; i < listeners.length; i++) {
        listeners[i]!();
      }
    }
  };

  const makeInternalSignal = <T>(
    initialValue: T,
    persistKey: string | null
  ): { sig: Signal<T>; setInternal: (v: T) => void } => {
    const subscribers = new Set<SubscriberEntry>();
    let currentValue: T =
      persistKey !== null && Object.prototype.hasOwnProperty.call(signalDict, persistKey)
        ? (signalDict[persistKey] as T)
        : initialValue;

    if (persistKey !== null && !Object.prototype.hasOwnProperty.call(signalDict, persistKey)) {
      setOwnDataProp(signalDict, persistKey, currentValue);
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
        setOwnDataProp(signalDict, persistKey, next);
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
    if (typeof name === "string" && FORBIDDEN_SIGNAL_NAMES.has(name)) {
      throw Object.assign(new Error(`Forbidden signal name "${name}"`), {
        code: "STATE_FORBIDDEN_KEY",
      });
    }
    const key =
      typeof name === "string" && name.length > 0
        ? name
        : inRenderPass
          ? `__render_anon_${++renderAnonCounter}`
          : `__anon_${++anonCounter}`;
    return makeInternalSignal(initialValue, key).sig;
  };

  const computed = <T>(fn: () => T): ReadonlySignal<T> => {
    const subscribers = new Set<SubscriberEntry>();
    let cachedValue: T;
    let stale = true;
    let deps = new Set<Set<SubscriberEntry>>();

    const onDepChange = (): void => {
      if (!stale) {
        stale = true;
        notifySubscribers(subscribers);
      }
    };
    const depEntry: SubscriberEntry = { fn: onDepChange, syncInvalidate: true };

    const recompute = (): T => {
      const oldDeps = snapshotSet(deps);
      for (let i = 0; i < oldDeps.length; i++) oldDeps[i]!.delete(depEntry);
      deps = new Set<Set<SubscriberEntry>>();
      const prevTracker = activeTracker;
      activeTracker = deps;
      try {
        cachedValue = fn();
        stale = false;
      } finally {
        activeTracker = prevTracker;
      }
      const nextDeps = snapshotSet(deps);
      for (let i = 0; i < nextDeps.length; i++) nextDeps[i]!.add(depEntry);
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
    let deps = new Set<Set<SubscriberEntry>>();

    const run = (): void => {
      if (disposed) return;
      const oldDeps = snapshotSet(deps);
      for (let i = 0; i < oldDeps.length; i++) oldDeps[i]!.delete(effectEntry);
      deps = new Set<Set<SubscriberEntry>>();
      const prevTracker = activeTracker;
      activeTracker = deps;
      try {
        fn();
      } finally {
        activeTracker = prevTracker;
      }
      const nextDeps = snapshotSet(deps);
      for (let i = 0; i < nextDeps.length; i++) nextDeps[i]!.add(effectEntry);
    };
    const effectEntry: SubscriberEntry = { fn: run, syncInvalidate: false };

    const dispose = (): void => {
      disposed = true;
      const oldDeps = snapshotSet(deps);
      for (let i = 0; i < oldDeps.length; i++) oldDeps[i]!.delete(effectEntry);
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
      inRenderPass = false;
      anonCounter = 0;
      renderAnonCounter = 0;
      for (let i = 0; i < activeDisposers.length; i++) activeDisposers[i]!();
      activeDisposers.length = 0;
      pendingEffects.length = 0;
    },
    beginRenderPass() {
      inRenderPass = true;
      renderAnonCounter = 0;
    },
    endRenderPass() {
      inRenderPass = false;
    },
    markReady() {
      syncing = false;
      ready = true;
      const toRun = pendingEffects.slice();
      pendingEffects.length = 0;
      for (let i = 0; i < toRun.length; i++) toRun[i]!();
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
