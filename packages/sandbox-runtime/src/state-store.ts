import React, { useCallback, useId, useLayoutEffect, useSyncExternalStore } from "react";
import {
  clonePlainJsonValue,
  deepEqual,
  FORBIDDEN_STATE_KEYS,
  STATE_LIMITS,
  validateAndCloneState,
  type GuardedStateResult,
} from "@intelligent-ui/protocol";

const setForEach = Set.prototype.forEach;

function setOwnDataProp(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });
}

function makeStateError(code: string, message: string): Error & { code: string } {
  return Object.assign(new Error(message), { code });
}

interface ProgramStateSnapshot {
  readonly data: Record<string, unknown>;
  readonly dirtyKeys: Set<string>;
  readonly restoredInitialKeys: Set<string>;
  readonly initialDefaults: Map<string, unknown>;
  readonly slotToKey: Map<string, string>;
  readonly keyToSlot: Map<string, string>;
  readonly slotRequestedKey: Map<string, string>;
}

export class ProgramStateStore {
  private data: Record<string, unknown> = {};
  private readonly restoredInitialKeys = new Set<string>();
  private readonly dirtyKeys = new Set<string>();
  private readonly initialDefaults = new Map<string, unknown>();
  private readonly renderedKeys = new Set<string>();
  private readonly syncedKeysInGeneration = new Set<string>();
  private readonly provisionalKeys = new Set<string>();
  private readonly slotToKey = new Map<string, string>();
  private readonly keyToSlot = new Map<string, string>();
  private readonly slotRequestedKey = new Map<string, string>();
  private readonly listeners = new Set<() => void>();
  private isGenerationSync = false;

  // Batched write buffer used during user event callbacks so multiple setState calls
  // validate atomically before notifying React (preventing partial commit desync).
  private batchDepth = 0;
  private stagedData: Record<string, unknown> | null = null;
  private stagedDirtyKeys: Set<string> | null = null;
  private stagedChanged = false;

  constructor(initialProgramState?: Record<string, unknown>) {
    const proto =
      initialProgramState && typeof initialProgramState === "object"
        ? Object.getPrototypeOf(initialProgramState)
        : undefined;
    if (
      initialProgramState &&
      typeof initialProgramState === "object" &&
      !Array.isArray(initialProgramState) &&
      (proto === Object.prototype || proto === null)
    ) {
      for (const [k, v] of Object.entries(initialProgramState)) {
        if (!FORBIDDEN_STATE_KEYS.has(k)) {
          setOwnDataProp(this.data, k, v);
          this.restoredInitialKeys.add(k);
          this.dirtyKeys.add(k);
        }
      }
    }
  }

  claimKey(slotId: string, requestedKey: string): string {
    if (typeof requestedKey !== "string" || requestedKey.length === 0 || FORBIDDEN_STATE_KEYS.has(requestedKey)) {
      throw makeStateError("STATE_FORBIDDEN_KEY", `Forbidden state key "${String(requestedKey)}"`);
    }
    const existing = this.slotToKey.get(slotId);
    const prevRequested = this.slotRequestedKey.get(slotId);
    if (existing !== undefined && prevRequested === requestedKey) {
      return existing;
    }
    if (existing !== undefined) {
      this.releaseSlot(slotId);
    }
    let resolved = requestedKey;
    let suffix = 2;
    while (this.keyToSlot.has(resolved)) {
      resolved = `${requestedKey}:${suffix}`;
      suffix += 1;
    }
    this.slotToKey.set(slotId, resolved);
    this.keyToSlot.set(resolved, slotId);
    this.slotRequestedKey.set(slotId, requestedKey);
    return resolved;
  }

  /**
   * Called in `useLayoutEffect` after unmounting sibling fibers have released their slots.
   * If this slot only received a disambiguated suffix (`key:2`) because a dying sibling held
   * `requestedKey` during render, reclaim `requestedKey` cleanly and drop the provisional suffix.
   */
  reclaimIfFreed(slotId: string, requestedKey: string): boolean {
    const current = this.slotToKey.get(slotId);
    if (!current || current === requestedKey || this.keyToSlot.has(requestedKey)) {
      return false;
    }
    if (this.keyToSlot.get(current) === slotId) {
      this.keyToSlot.delete(current);
    }
    this.slotToKey.set(slotId, requestedKey);
    this.keyToSlot.set(requestedKey, slotId);
    this.slotRequestedKey.set(slotId, requestedKey);
    if (this.provisionalKeys.has(current)) {
      delete this.data[current];
      this.initialDefaults.delete(current);
      this.provisionalKeys.delete(current);
      this.renderedKeys.delete(current);
      this.dirtyKeys.delete(current);
    }
    return true;
  }

  releaseSlot(slotId: string): void {
    const assigned = this.slotToKey.get(slotId);
    if (assigned !== undefined) {
      if (this.keyToSlot.get(assigned) === slotId) {
        this.keyToSlot.delete(assigned);
      }
      this.slotToKey.delete(slotId);
    }
    this.slotRequestedKey.delete(slotId);
  }

  resetSlotClaims(): void {
    this.slotToKey.clear();
    this.keyToSlot.clear();
    this.slotRequestedKey.clear();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private notify(): void {
    const snapshot: Array<() => void> = [];
    setForEach.call(this.listeners, (fn: () => void) => {
      snapshot.push(fn);
    });
    for (let i = 0; i < snapshot.length; i++) {
      snapshot[i]!();
    }
  }

  takeSnapshot(): ProgramStateSnapshot {
    const cloned = validateAndCloneState(this.data);
    const copy: Record<string, unknown> = {};
    const source = cloned.ok && cloned.snapshot ? cloned.snapshot : this.data;
    for (const [k, v] of Object.entries(source)) {
      setOwnDataProp(copy, k, v);
    }
    return {
      data: copy,
      dirtyKeys: new Set(this.dirtyKeys),
      restoredInitialKeys: new Set(this.restoredInitialKeys),
      initialDefaults: new Map(this.initialDefaults),
      slotToKey: new Map(this.slotToKey),
      keyToSlot: new Map(this.keyToSlot),
      slotRequestedKey: new Map(this.slotRequestedKey),
    };
  }

  restoreSnapshot(snap: ProgramStateSnapshot): void {
    this.data = {};
    for (const [k, v] of Object.entries(snap.data)) {
      setOwnDataProp(this.data, k, v);
    }
    this.dirtyKeys.clear();
    for (const k of snap.dirtyKeys) this.dirtyKeys.add(k);
    this.restoredInitialKeys.clear();
    for (const k of snap.restoredInitialKeys) this.restoredInitialKeys.add(k);
    this.initialDefaults.clear();
    for (const [k, v] of snap.initialDefaults) this.initialDefaults.set(k, v);
    this.slotToKey.clear();
    for (const [slot, key] of snap.slotToKey) this.slotToKey.set(slot, key);
    this.keyToSlot.clear();
    for (const [key, slot] of snap.keyToSlot) this.keyToSlot.set(key, slot);
    this.slotRequestedKey.clear();
    for (const [slot, req] of snap.slotRequestedKey) this.slotRequestedKey.set(slot, req);
    this.provisionalKeys.clear();
    this.batchDepth = 0;
    this.stagedData = null;
    this.stagedDirtyKeys = null;
    this.stagedChanged = false;
  }

  /**
   * Pushes an external `programState` snapshot into a live mounted store without remounting
   * the sandbox. Keys present in `nextState` overwrite live values and are marked dirty; active
   * keys absent from `nextState` revert to their recorded initial defaults. Returns `changed: false`
   * when the effective state is already identical so the runtime skips redundant re-renders.
   */
  applyExternalSnapshot(
    nextState: unknown
  ): { ok: true; changed: boolean } | { ok: false; code: string; message: string } {
    const validated = validateAndCloneState(nextState);
    if (!validated.ok || !validated.snapshot) {
      return {
        ok: false,
        code: validated.code ?? "STATE_VALIDATION_FAILED",
        message: validated.message ?? "External program state violated hard quota",
      };
    }

    const candidate: Record<string, unknown> = {};
    const nextDirty = new Set<string>();
    const nextRestored = new Set<string>();

    for (const [k, v] of Object.entries(validated.snapshot)) {
      setOwnDataProp(candidate, k, v);
      nextDirty.add(k);
      nextRestored.add(k);
    }

    for (const activeKey of this.keyToSlot.keys()) {
      if (
        !Object.prototype.hasOwnProperty.call(candidate, activeKey) &&
        this.initialDefaults.has(activeKey)
      ) {
        setOwnDataProp(candidate, activeKey, this.initialDefaults.get(activeKey));
      }
    }

    const mergedChecked = validateAndCloneState(candidate);
    if (!mergedChecked.ok || !mergedChecked.snapshot) {
      return {
        ok: false,
        code: mergedChecked.code ?? "STATE_VALIDATION_FAILED",
        message: mergedChecked.message ?? "Merged program state violated hard quota",
      };
    }

    if (deepEqual(this.data, mergedChecked.snapshot)) {
      this.dirtyKeys.clear();
      for (const k of nextDirty) this.dirtyKeys.add(k);
      this.restoredInitialKeys.clear();
      for (const k of nextRestored) this.restoredInitialKeys.add(k);
      return { ok: true, changed: false };
    }

    this.data = {};
    for (const [k, v] of Object.entries(mergedChecked.snapshot)) {
      setOwnDataProp(this.data, k, v);
    }
    this.dirtyKeys.clear();
    for (const k of nextDirty) this.dirtyKeys.add(k);
    this.restoredInitialKeys.clear();
    for (const k of nextRestored) this.restoredInitialKeys.add(k);
    this.notify();
    return { ok: true, changed: true };
  }

  beginRenderPass(generationChanged: boolean): void {
    this.renderedKeys.clear();
    this.syncedKeysInGeneration.clear();
    this.provisionalKeys.clear();
    this.isGenerationSync = generationChanged;
  }

  endRenderPass(pruneUnused: boolean): void {
    this.isGenerationSync = false;
    this.syncedKeysInGeneration.clear();
    this.provisionalKeys.clear();
    if (!pruneUnused) return;
    for (const k of Object.keys(this.data)) {
      if (!this.renderedKeys.has(k) && !this.dirtyKeys.has(k) && !this.restoredInitialKeys.has(k)) {
        delete this.data[k];
      }
    }
  }

  beginBatch(): void {
    if (this.batchDepth === 0) {
      const copy: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(this.data)) {
        setOwnDataProp(copy, k, v);
      }
      this.stagedData = copy;
      this.stagedDirtyKeys = new Set();
      this.stagedChanged = false;
    }
    this.batchDepth += 1;
  }

  commitBatch(): void {
    if (this.batchDepth === 0) return;
    this.batchDepth -= 1;
    if (this.batchDepth > 0) return;

    const candidate = this.stagedData;
    const dirty = this.stagedDirtyKeys;
    const changed = this.stagedChanged;
    this.stagedData = null;
    this.stagedDirtyKeys = null;
    this.stagedChanged = false;

    if (!candidate) return;
    if (dirty && dirty.size > 0) {
      const checked = validateAndCloneState(candidate);
      if (!checked.ok || !checked.snapshot) {
        throw makeStateError(
          checked.code ?? "STATE_VALIDATION_FAILED",
          checked.message ?? "Program state violated hard quota"
        );
      }
      for (const k of dirty) this.dirtyKeys.add(k);
      if (changed) {
        for (const k of dirty) {
          if (!Object.is(this.data[k], candidate[k])) {
            setOwnDataProp(this.data, k, checked.snapshot[k]);
          }
        }
        this.notify();
      }
    }
  }

  abortBatch(): void {
    this.batchDepth = 0;
    this.stagedData = null;
    this.stagedDirtyKeys = null;
    this.stagedChanged = false;
  }

  ensureKey<T>(key: string, initialValue: T | (() => T)): T {
    if (typeof key !== "string" || key.length === 0 || FORBIDDEN_STATE_KEYS.has(key)) {
      throw makeStateError("STATE_FORBIDDEN_KEY", `Forbidden state key "${String(key)}"`);
    }
    this.renderedKeys.add(key);

    const hasExisting = Object.prototype.hasOwnProperty.call(this.data, key);
    if (!hasExisting) {
      const resolved =
        typeof initialValue === "function" ? (initialValue as () => T)() : initialValue;
      const candidate: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(this.data)) {
        setOwnDataProp(candidate, k, v);
      }
      setOwnDataProp(candidate, key, resolved);
      const checked = validateAndCloneState(candidate);
      if (!checked.ok || !checked.snapshot) {
        throw makeStateError(
          checked.code ?? "STATE_VALIDATION_FAILED",
          checked.message ?? "Program state violated hard quota"
        );
      }
      // Keep live data and recorded initial default detached so in-place mutations cannot corrupt defaults.
      setOwnDataProp(this.data, key, checked.snapshot[key]);
      this.initialDefaults.set(key, clonePlainJsonValue(checked.snapshot[key], STATE_LIMITS.maxDepth));
      this.provisionalKeys.add(key);
      this.syncedKeysInGeneration.add(key);
      return this.data[key] as T;
    }

    if (!this.initialDefaults.has(key)) {
      const defaultResolved =
        typeof initialValue === "function" ? (initialValue as () => T)() : initialValue;
      const checkedDefault = validateAndCloneState({ [key]: defaultResolved });
      if (checkedDefault.ok && checkedDefault.snapshot) {
        this.initialDefaults.set(key, clonePlainJsonValue(checkedDefault.snapshot[key], STATE_LIMITS.maxDepth));
      }
    }

    if (this.isGenerationSync && !this.dirtyKeys.has(key) && !this.syncedKeysInGeneration.has(key)) {
      this.syncedKeysInGeneration.add(key);
      const resolved =
        typeof initialValue === "function" ? (initialValue as () => T)() : initialValue;
      if (!deepEqual(this.data[key], resolved)) {
        const candidate: Record<string, unknown> = {};
        for (const [k, v] of Object.entries(this.data)) {
          setOwnDataProp(candidate, k, v);
        }
        setOwnDataProp(candidate, key, resolved);
        const checked = validateAndCloneState(candidate);
        if (!checked.ok || !checked.snapshot) {
          throw makeStateError(
            checked.code ?? "STATE_VALIDATION_FAILED",
            checked.message ?? "Program state violated hard quota"
          );
        }
        setOwnDataProp(this.data, key, checked.snapshot[key]);
        this.initialDefaults.set(key, clonePlainJsonValue(checked.snapshot[key], STATE_LIMITS.maxDepth));
      }
    }

    return this.data[key] as T;
  }

  readKey<T>(key: string): T {
    return this.data[key] as T;
  }

  setKey<T>(key: string, next: T | ((prev: T) => T)): void {
    if (typeof key !== "string" || key.length === 0 || FORBIDDEN_STATE_KEYS.has(key)) {
      throw makeStateError("STATE_FORBIDDEN_KEY", `Forbidden state key "${String(key)}"`);
    }

    if (this.batchDepth > 0 && this.stagedData && this.stagedDirtyKeys) {
      const prev = this.stagedData[key] as T;
      const resolved =
        typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
      this.stagedDirtyKeys.add(key);
      if (!Object.is(prev, resolved)) {
        setOwnDataProp(this.stagedData, key, resolved);
        this.stagedChanged = true;
      }
      return;
    }

    const prev = this.data[key] as T;
    const resolved =
      typeof next === "function" ? (next as (prev: T) => T)(prev) : next;
    const candidate: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(this.data)) {
      setOwnDataProp(candidate, k, v);
    }
    setOwnDataProp(candidate, key, resolved);
    const checked = validateAndCloneState(candidate);
    if (!checked.ok || !checked.snapshot) {
      throw makeStateError(
        checked.code ?? "STATE_VALIDATION_FAILED",
        checked.message ?? "Program state violated hard quota"
      );
    }
    this.dirtyKeys.add(key);
    if (!Object.is(prev, resolved)) {
      setOwnDataProp(this.data, key, checked.snapshot[key]);
      this.notify();
    }
  }

  exportSnapshot(): GuardedStateResult {
    return validateAndCloneState(this.data);
  }
}

/**
 * Official React 19 `useSyncExternalStore`-backed hook for keyed top-level program state.
 * Auto-disambiguates duplicate `{ key }` claims across concurrent instances (`key`, `key:2`, ...),
 * rebinds cleanly on dynamic `{ key }` changes or conditional/keyed swaps, and releases claims on unmount.
 */
export function useNamedState<T>(
  store: ProgramStateStore,
  requestedKey: string,
  initialValue: T | (() => T)
): [T, (next: T | ((prev: T) => T)) => void] {
  const slotId = useId();
  const [, bumpRebind] = React.useState(0);
  const key = store.claimKey(slotId, requestedKey);
  useLayoutEffect(() => {
    return () => {
      store.releaseSlot(slotId);
    };
  }, [store, slotId]);
  useLayoutEffect(() => {
    if (store.reclaimIfFreed(slotId, requestedKey)) {
      bumpRebind((n) => n + 1);
    }
  }, [store, slotId, requestedKey]);
  store.ensureKey(key, initialValue);
  const value = useSyncExternalStore(
    store.subscribe,
    () => store.readKey<T>(key),
    () => store.readKey<T>(key)
  );
  const setValue = useCallback(
    (next: T | ((prev: T) => T)) => {
      store.setKey(key, next);
    },
    [store, key]
  );
  return [value, setValue];
}
