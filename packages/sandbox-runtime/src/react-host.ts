import "./jsc-shim.js";
import React from "react";
import Reconciler, { type FiberRootHandle } from "react-reconciler";
import { ConcurrentRoot, DiscreteEventPriority } from "react-reconciler/constants.js";
import type { PatchOp, PropValue } from "@intelligent-ui/protocol";
import { drainJscShimTimers } from "./jsc-shim.js";

const FORBIDDEN_PROP_KEYS = new Set(["__proto__", "constructor", "prototype", "$cb"]);
const SKIPPED_HOST_PROPS = new Set(["children", "key", "ref"]);
const MAX_PROP_DEPTH = 24;
const MAX_EFFECT_FLUSH_ROUNDS = 8;
const MAX_MICROTASK_DRAINS = 64;

export interface NodeErrorRecord {
  readonly component: string;
  readonly message: string;
}

export interface HostElement {
  readonly kind: "element";
  id: number;
  readonly type: string;
  mounted: boolean;
  rawProps: Record<string, unknown>;
  committedProps: Record<string, PropValue>;
  callbackIds: Map<string, number>;
  children: HostNode[];
  parent: HostElement | HostContainer | null;
  publicHandle: Readonly<{ id: number; type: string }>;
}

export interface HostText {
  readonly kind: "text";
  id: number;
  text: string;
  mounted: boolean;
  parent: HostElement | HostContainer | null;
}

export type HostNode = HostElement | HostText;

export interface HostContainer {
  readonly kind: "container";
  readonly id: 0;
  readonly mounted: true;
  children: HostNode[];
  ops: PatchOp[];
  nextNodeId: number;
  nextCallbackId: number;
  callbacks: Map<number, (...args: unknown[]) => unknown>;
  uncaughtError: unknown;
}

function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  if (typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a as Record<string, unknown>);
    const kb = Object.keys(b as Record<string, unknown>);
    if (ka.length !== kb.length) return false;
    for (const k of ka) {
      if (
        !Object.prototype.hasOwnProperty.call(b, k) ||
        !deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k])
      ) {
        return false;
      }
    }
    return true;
  }
  return false;
}

function sanitizePropValue(value: unknown, depth = 0, seen?: Set<object>): PropValue {
  if (depth > MAX_PROP_DEPTH) return null;
  if (value === null || value === undefined) return null;
  if (typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "object") return null;

  const tracker = seen ?? new Set<object>();
  if (tracker.has(value)) return null;
  tracker.add(value);
  try {
    if (Array.isArray(value)) {
      const arr: PropValue[] = [];
      for (let i = 0; i < value.length; i++) {
        arr.push(sanitizePropValue(value[i], depth + 1, tracker));
      }
      return arr;
    }
    const out: Record<string, PropValue> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (FORBIDDEN_PROP_KEYS.has(k)) continue;
      if (v !== undefined && typeof v !== "function") {
        Object.defineProperty(out, k, {
          value: sanitizePropValue(v, depth + 1, tracker),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
    }
    return out;
  } finally {
    tracker.delete(value);
  }
}

function findContainer(node: HostElement | HostContainer): HostContainer | null {
  let cur: HostElement | HostContainer | null = node;
  while (cur) {
    if (cur.kind === "container") return cur;
    cur = cur.parent;
  }
  return null;
}

function emitMountSubtree(container: HostContainer, node: HostNode, parentId: number, index: number): void {
  const id = container.nextNodeId++;
  node.id = id;
  node.mounted = true;

  if (node.kind === "text") {
    container.ops.push([2, id, node.text]);
    container.ops.push([4, id, parentId, index]);
    return;
  }

  container.ops.push([1, id, node.type]);
  node.publicHandle = Object.freeze({ id, type: node.type });
  node.committedProps = Object.create(null);
  node.callbackIds.clear();

  for (const [propName, rawVal] of Object.entries(node.rawProps)) {
    if (SKIPPED_HOST_PROPS.has(propName) || FORBIDDEN_PROP_KEYS.has(propName) || rawVal === undefined) {
      continue;
    }
    if (typeof rawVal === "function") {
      const cbId = container.nextCallbackId++;
      container.callbacks.set(cbId, rawVal as (...args: unknown[]) => unknown);
      node.callbackIds.set(propName, cbId);
      const handle: PropValue = { $cb: cbId };
      node.committedProps[propName] = handle;
      container.ops.push([5, id, propName, handle]);
    } else {
      const sanitized = sanitizePropValue(rawVal);
      node.committedProps[propName] = sanitized;
      container.ops.push([5, id, propName, sanitized]);
    }
  }

  container.ops.push([4, id, parentId, index]);

  for (let i = 0; i < node.children.length; i++) {
    emitMountSubtree(container, node.children[i]!, id, i);
  }
}

function detachChild(parent: HostElement | HostContainer, child: HostNode): void {
  const idx = parent.children.indexOf(child);
  if (idx !== -1) {
    parent.children.splice(idx, 1);
  }
}

function releaseSubtreeCallbacks(container: HostContainer, node: HostNode): void {
  node.mounted = false;
  if (node.kind === "element") {
    for (const cbId of node.callbackIds.values()) {
      container.callbacks.delete(cbId);
    }
    node.callbackIds.clear();
    for (let i = 0; i < node.children.length; i++) {
      releaseSubtreeCallbacks(container, node.children[i]!);
    }
  }
}

function attachChild(
  parent: HostElement | HostContainer,
  child: HostNode,
  before: HostNode | null
): void {
  if (child.parent) {
    detachChild(child.parent, child);
  }
  const targetIndex = before ? parent.children.indexOf(before) : -1;
  const insertAt = targetIndex >= 0 ? targetIndex : parent.children.length;
  parent.children.splice(insertAt, 0, child);
  child.parent = parent;

  if (!parent.mounted) return;
  const container = findContainer(parent);
  if (!container) return;

  if (!child.mounted) {
    emitMountSubtree(container, child, parent.id, insertAt);
  } else {
    container.ops.push([4, child.id, parent.id, insertAt]);
  }
}

function removeChildNode(parent: HostElement | HostContainer, child: HostNode): void {
  detachChild(parent, child);
  child.parent = null;

  if (!child.mounted) return;
  const container = findContainer(parent);
  if (!container) return;

  const id = child.id;
  releaseSubtreeCallbacks(container, child);
  container.ops.push([3, id]);
}

function patchMountedElementProps(
  container: HostContainer,
  instance: HostElement,
  nextProps: Record<string, unknown>
): void {
  instance.rawProps = nextProps;
  if (!instance.mounted) return;

  for (const prevKey of Object.keys(instance.committedProps)) {
    if (
      !Object.prototype.hasOwnProperty.call(nextProps, prevKey) ||
      nextProps[prevKey] === undefined ||
      SKIPPED_HOST_PROPS.has(prevKey) ||
      FORBIDDEN_PROP_KEYS.has(prevKey)
    ) {
      const prevCb = instance.callbackIds.get(prevKey);
      if (prevCb !== undefined) {
        container.callbacks.delete(prevCb);
        instance.callbackIds.delete(prevKey);
      }
      delete instance.committedProps[prevKey];
      container.ops.push([5, instance.id, prevKey, null]);
    }
  }

  for (const [propName, rawVal] of Object.entries(nextProps)) {
    if (SKIPPED_HOST_PROPS.has(propName) || FORBIDDEN_PROP_KEYS.has(propName) || rawVal === undefined) {
      continue;
    }
    if (typeof rawVal === "function") {
      const existingCbId = instance.callbackIds.get(propName);
      if (existingCbId !== undefined) {
        // Reuse stable callback ID so re-renders never emit churn SetProp ops.
        container.callbacks.set(existingCbId, rawVal as (...args: unknown[]) => unknown);
      } else {
        const cbId = container.nextCallbackId++;
        container.callbacks.set(cbId, rawVal as (...args: unknown[]) => unknown);
        instance.callbackIds.set(propName, cbId);
        const handle: PropValue = { $cb: cbId };
        instance.committedProps[propName] = handle;
        container.ops.push([5, instance.id, propName, handle]);
      }
    } else {
      const prevCb = instance.callbackIds.get(propName);
      if (prevCb !== undefined) {
        container.callbacks.delete(prevCb);
        instance.callbackIds.delete(propName);
      }
      const sanitized = sanitizePropValue(rawVal);
      if (!deepEqual(instance.committedProps[propName], sanitized)) {
        instance.committedProps[propName] = sanitized;
        container.ops.push([5, instance.id, propName, sanitized]);
      }
    }
  }
}

const ROOT_HOST_CONTEXT = Object.freeze({});
const HostTransitionContext = React.createContext<unknown>(null);
let currentUpdatePriority: number = DiscreteEventPriority;
const pendingMicrotasks: Array<() => void> = [];

function drainMicrotasks(): void {
  let count = 0;
  while (pendingMicrotasks.length > 0 && count < MAX_MICROTASK_DRAINS) {
    count += 1;
    const batch = pendingMicrotasks.splice(0, pendingMicrotasks.length);
    for (let i = 0; i < batch.length; i++) {
      batch[i]!();
    }
  }
  pendingMicrotasks.length = 0;
}

export function discardPendingQueues(): void {
  pendingMicrotasks.length = 0;
  drainJscShimTimers();
}

const reconciler = Reconciler<HostContainer>({
  rendererPackageName: "@intelligent-ui/sandbox-runtime",
  rendererVersion: "0.1.0",
  isPrimaryRenderer: true,
  warnsIfNotActing: false,
  supportsMutation: true,
  supportsPersistence: false,
  supportsHydration: false,
  supportsResources: false,
  supportsSingletons: false,
  supportsTestSelectors: false,
  supportsMicrotasks: true,
  scheduleMicrotask(fn: () => void) {
    pendingMicrotasks.push(fn);
  },
  noTimeout: -1,
  scheduleTimeout() {
    return -1;
  },
  cancelTimeout() {},
  NotPendingTransition: null,
  HostTransitionContext,
  getRootHostContext() {
    return ROOT_HOST_CONTEXT;
  },
  getChildHostContext(parentHostContext: unknown) {
    return parentHostContext;
  },
  getPublicInstance(instance: HostElement) {
    return instance.publicHandle;
  },
  prepareForCommit() {
    return null;
  },
  resetAfterCommit() {},
  preparePortalMount() {},
  shouldSetTextContent() {
    return false;
  },
  createInstance(type: string, props: Record<string, unknown>): HostElement {
    const el: HostElement = {
      kind: "element",
      id: 0,
      type,
      mounted: false,
      rawProps: props ?? {},
      committedProps: Object.create(null),
      callbackIds: new Map(),
      children: [],
      parent: null,
      publicHandle: Object.freeze({ id: 0, type }),
    };
    return el;
  },
  createTextInstance(text: string): HostText {
    return {
      kind: "text",
      id: 0,
      text: String(text),
      mounted: false,
      parent: null,
    };
  },
  appendInitialChild(parent: HostElement, child: HostNode) {
    attachChild(parent, child, null);
  },
  finalizeInitialChildren() {
    return false;
  },
  appendChild(parent: HostElement, child: HostNode) {
    attachChild(parent, child, null);
  },
  appendChildToContainer(container: HostContainer, child: HostNode) {
    attachChild(container, child, null);
  },
  insertBefore(parent: HostElement, child: HostNode, before: HostNode) {
    attachChild(parent, child, before);
  },
  insertInContainerBefore(container: HostContainer, child: HostNode, before: HostNode) {
    attachChild(container, child, before);
  },
  removeChild(parent: HostElement, child: HostNode) {
    removeChildNode(parent, child);
  },
  removeChildFromContainer(container: HostContainer, child: HostNode) {
    removeChildNode(container, child);
  },
  commitUpdate(
    instance: HostElement,
    _type: string,
    _prevProps: Record<string, unknown>,
    nextProps: Record<string, unknown>
  ) {
    const container = findContainer(instance);
    if (container) {
      patchMountedElementProps(container, instance, nextProps ?? {});
    } else {
      instance.rawProps = nextProps ?? {};
    }
  },
  commitTextUpdate(textInstance: HostText, oldText: string, newText: string) {
    textInstance.text = String(newText);
    if (!textInstance.mounted || oldText === newText) return;
    const container = textInstance.parent ? findContainer(textInstance.parent) : null;
    if (container) {
      container.ops.push([6, textInstance.id, textInstance.text]);
    }
  },
  commitMount() {},
  resetTextContent() {},
  clearContainer(container: HostContainer) {
    const existing = [...container.children];
    for (let i = 0; i < existing.length; i++) {
      removeChildNode(container, existing[i]!);
    }
  },
  detachDeletedInstance() {},
  hideInstance() {},
  hideTextInstance() {},
  unhideInstance() {},
  unhideTextInstance() {},
  maySuspendCommit() {
    return false;
  },
  maySuspendCommitOnUpdate() {
    return false;
  },
  maySuspendCommitInSyncRender() {
    return false;
  },
  preloadInstance() {
    return true;
  },
  startSuspendingCommit() {},
  suspendInstance() {},
  waitForCommitToBeReady() {
    return null;
  },
  shouldAttemptEagerTransition() {
    return false;
  },
  setCurrentUpdatePriority(newPriority: number) {
    currentUpdatePriority = newPriority;
  },
  getCurrentUpdatePriority() {
    return currentUpdatePriority;
  },
  resolveUpdatePriority() {
    return DiscreteEventPriority;
  },
  resolveEventType() {
    return null;
  },
  resolveEventTimeStamp() {
    return -1.1;
  },
  trackSchedulerEvent() {},
  requestPostPaintCallback() {},
  beforeActiveInstanceBlur() {},
  afterActiveInstanceBlur() {},
  getInstanceFromNode() {
    return null;
  },
  getInstanceFromScope() {
    return null;
  },
  prepareScopeUpdate() {},
  bindToConsole() {
    return () => {};
  },
});

export interface ReactHostSession {
  readonly container: HostContainer;
  readonly fiberRoot: FiberRootHandle;
  renderSync(element: React.ReactNode): void;
  flushEffectsAndSync(checkFatal?: () => unknown): void;
  unmountSync(): void;
  drainOps(): PatchOp[];
  getCallback(callbackId: number): ((...args: unknown[]) => unknown) | undefined;
}

export function createReactHostSession(): ReactHostSession {
  const container: HostContainer = {
    kind: "container",
    id: 0,
    mounted: true,
    children: [],
    ops: [],
    nextNodeId: 1,
    nextCallbackId: 1,
    callbacks: new Map(),
    uncaughtError: null,
  };

  const fiberRoot = reconciler.createContainer(
    container,
    ConcurrentRoot,
    null,
    false,
    null,
    "",
    (error) => {
      if (container.uncaughtError === null) {
        container.uncaughtError = error;
      }
    },
    () => {},
    () => {}
  );

  const flushEffectsAndSync = (checkFatal?: () => unknown): void => {
    drainMicrotasks();
    reconciler.flushSyncWork();
    let rounds = 0;
    while (reconciler.flushPassiveEffects()) {
      rounds += 1;
      if (checkFatal && checkFatal() != null) {
        break;
      }
      if (rounds > MAX_EFFECT_FLUSH_ROUNDS) {
        throw Object.assign(
          new Error(`useEffect flush loop exceeded maximum depth (${MAX_EFFECT_FLUSH_ROUNDS})`),
          { code: "EFFECT_LOOP_EXCEEDED" }
        );
      }
      drainMicrotasks();
      reconciler.flushSyncWork();
    }
    drainMicrotasks();
    drainJscShimTimers();
  };

  return {
    container,
    fiberRoot,
    renderSync(element: React.ReactNode): void {
      reconciler.flushSyncFromReconciler(() => {
        reconciler.updateContainer(element, fiberRoot, null, null);
      });
    },
    flushEffectsAndSync,
    unmountSync(): void {
      container.ops = [];
      container.uncaughtError = null;
      reconciler.flushSyncFromReconciler(() => {
        reconciler.updateContainer(null, fiberRoot, null, null);
      });
      flushEffectsAndSync();
      container.callbacks.clear();
      container.ops = [];
    },
    drainOps(): PatchOp[] {
      const out = container.ops;
      container.ops = [];
      return out;
    },
    getCallback(callbackId: number) {
      return container.callbacks.get(callbackId);
    },
  };
}

export function runInSyncBatch<R>(fn: () => R): R {
  return reconciler.flushSyncFromReconciler(fn);
}
