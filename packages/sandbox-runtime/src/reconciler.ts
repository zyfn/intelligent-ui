import type { PatchOp, PropValue } from "@intelligent-ui/protocol";

export const FRAGMENT_TYPE = "__fragment__";

export type ComponentFn = (props: Record<string, unknown>) => VNodeChild;

export interface ElementVNode {
  readonly kind: "element";
  readonly type: string | ComponentFn;
  readonly key: string | null;
  readonly props: Record<string, unknown>;
  readonly children: readonly NormalizedVNode[];
}

export interface TextVNode {
  readonly kind: "text";
  readonly key: string | null;
  readonly text: string;
}

export type NormalizedVNode = ElementVNode | TextVNode;

export type VNodeChild =
  | NormalizedVNode
  | string
  | number
  | boolean
  | null
  | undefined
  | readonly VNodeChild[];

export interface NodeErrorRecord {
  readonly component: string;
  readonly message: string;
}

function flattenChildren(input: VNodeChild, out: NormalizedVNode[]): void {
  if (input === null || input === undefined || typeof input === "boolean") {
    return;
  }
  if (Array.isArray(input)) {
    for (const item of input) {
      flattenChildren(item, out);
    }
    return;
  }
  if (typeof input === "string" || typeof input === "number") {
    out.push({ kind: "text", key: null, text: String(input) });
    return;
  }
  if (typeof input === "object" && !("kind" in input) && typeof (input as unknown as { get?: unknown }).get === "function") {
    flattenChildren((input as unknown as { get(): VNodeChild }).get(), out);
    return;
  }
  if (typeof input === "object" && "kind" in input) {
    if (input.kind === "element" && input.type === FRAGMENT_TYPE) {
      for (const c of input.children) out.push(c);
      return;
    }
    out.push(input);
  }
}

export function jsx(
  type: string | ComponentFn,
  rawProps: Record<string, unknown> | null,
  ...rawChildren: VNodeChild[]
): NormalizedVNode {
  const props: Record<string, unknown> = {};
  let key: string | null = null;
  const children: NormalizedVNode[] = [];

  if (rawProps) {
    for (const [k, v] of Object.entries(rawProps)) {
      if (k === "key") {
        if (v !== null && v !== undefined) key = String(v);
      } else if (k === "children" && rawChildren.length === 0) {
        if (type === "markdown" && typeof v === "string") {
          props.children = v;
        } else {
          flattenChildren(v as VNodeChild, children);
        }
      } else {
        props[k] = v;
      }
    }
  }

  for (const child of rawChildren) {
    flattenChildren(child, children);
  }

  return {
    kind: "element",
    type,
    key,
    props,
    children,
  };
}

interface MountedElement {
  readonly kind: "element";
  readonly id: number;
  readonly type: string;
  readonly key: string | null;
  props: Record<string, PropValue>;
  callbackIds: Map<string, number>;
  children: MountedNode[];
}

interface MountedText {
  readonly kind: "text";
  readonly id: number;
  readonly key: string | null;
  text: string;
}

type MountedNode = MountedElement | MountedText;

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

const FORBIDDEN_PROP_KEYS = new Set(["__proto__", "constructor", "prototype", "$cb"]);
const MAX_PROP_DEPTH = 24;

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

export class Reconciler {
  private nextNodeId = 1;
  private nextCallbackId = 1;
  private mountedRoots: MountedNode[] = [];
  private callbacks = new Map<number, (...args: unknown[]) => unknown>();

  getCallback(callbackId: number): ((...args: unknown[]) => unknown) | undefined {
    return this.callbacks.get(callbackId);
  }

  clear(): PatchOp[] {
    const ops: PatchOp[] = [];
    for (const root of this.mountedRoots) {
      this.destroyNode(root, ops);
    }
    this.mountedRoots = [];
    this.callbacks.clear();
    return ops;
  }

  commit(tree: VNodeChild): { ops: PatchOp[]; nodeErrors: NodeErrorRecord[] } {
    const ops: PatchOp[] = [];
    const nodeErrors: NodeErrorRecord[] = [];
    const nextRoots: NormalizedVNode[] = [];
    flattenChildren(tree, nextRoots);
    const expandedRoots = this.expandComposites(nextRoots, nodeErrors);
    // The compiler adds a transparent card when a second top-level block
    // arrives. Move the existing root under it to preserve control identity,
    // focus and callback handles while the rest of the message streams in.
    const wrapper = expandedRoots[0];
    const previous = this.mountedRoots[0];
    if (expandedRoots.length === 1 && this.mountedRoots.length === 1 &&
        wrapper?.kind === "element" && wrapper.type === "card" && wrapper.props.variant === "clear" &&
        wrapper.key === null && wrapper.children.length > 1 && previous?.kind === "element" &&
        !(previous.type === "card" && previous.props.variant === "clear") &&
        previous.key === wrapper.children[0]!.key && this.canReuse(previous,wrapper.children[0]!)) {
      const shell = this.mountNode({...wrapper,children:[]},0,0,ops);
      if (shell.kind === "element") {
        shell.children = [previous];
        ops.push([4,previous.id,shell.id,0]);
        this.mountedRoots = [shell];
      }
    }
    this.mountedRoots = this.reconcileList(0, this.mountedRoots, expandedRoots, ops);
    return { ops, nodeErrors };
  }

  private expandComposites(nodes: readonly NormalizedVNode[], nodeErrors: NodeErrorRecord[]): NormalizedVNode[] {
    const out: NormalizedVNode[] = [];
    for (const node of nodes) {
      if (node.kind === "text") {
        out.push(node);
        continue;
      }
      if (typeof node.type === "function") {
        const compName = node.type.name || "AnonymousComposite";
        try {
          const rendered = node.type({ ...node.props, children: node.children });
          const rawOut: NormalizedVNode[] = [];
          flattenChildren(rendered, rawOut);
          for (const expanded of this.expandComposites(rawOut, nodeErrors)) {
            out.push(expanded);
          }
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          // Re-throw fatal step limit errors immediately so execution aborts deterministically.
          if ((err as { code?: string })?.code === "STEP_LIMIT_EXCEEDED" || message === "STEP_LIMIT_EXCEEDED") {
            throw err;
          }
          // Isolate non-fatal node-level component errors.
          nodeErrors.push({ component: compName, message });
        }
        continue;
      }
      if (typeof node.type !== "string" || !node.type) {
        throw new TypeError("Missing element type in the rendered tree");
      }
      if (node.type === FRAGMENT_TYPE) {
        for (const expanded of this.expandComposites(node.children, nodeErrors)) {
          out.push(expanded);
        }
        continue;
      }
      out.push({
        kind: "element",
        type: node.type,
        key: node.key,
        props: node.props,
        children: this.expandComposites(node.children, nodeErrors),
      });
    }
    return out;
  }

  private reconcileList(
    parentId: number,
    oldList: MountedNode[],
    newList: readonly NormalizedVNode[],
    ops: PatchOp[]
  ): MountedNode[] {
    const usedOld = new Set<number>();
    const keyedOld = new Map<string, number>();
    for (let i = 0; i < oldList.length; i++) {
      const k = oldList[i]?.key;
      if (k !== null && k !== undefined) {
        keyedOld.set(k, i);
      }
    }

    // Phase 1: determine reuse matches before mutating client child positions.
    const matches: Array<number | undefined> = new Array(newList.length);
    // Reserve the common unkeyed tail when an optional middle block
    // appears/disappears. Positional matching still owns the unchanged prefix,
    // and explicit keys always use the key map. Never claim an index twice.
    let tail = newList.length;
    if (oldList.length !== newList.length && oldList.length && newList.length) {
      let prefix = 0;
      while (prefix < Math.min(oldList.length, newList.length) &&
             oldList[prefix]!.key === newList[prefix]!.key &&
             this.canReuse(oldList[prefix]!, newList[prefix]!)) prefix++;
      let oldTail = oldList.length;
      while (oldTail > prefix && tail > prefix) {
        const prev = oldList[oldTail - 1]!;
        const next = newList[tail - 1]!;
        if (prev.key !== null || next.key !== null || !this.canReuse(prev, next)) break;
        matches[--tail] = --oldTail;
        usedOld.add(oldTail);
      }
    }
    for (let i = 0; i < tail; i++) {
      const next = newList[i]!;
      let matchIdx: number | undefined;
      if (next.key !== null) {
        const candidate = keyedOld.get(next.key);
        if (candidate !== undefined && !usedOld.has(candidate) && this.canReuse(oldList[candidate]!, next)) {
          matchIdx = candidate;
        }
      } else if (i < oldList.length && !usedOld.has(i) && oldList[i]!.key === null && this.canReuse(oldList[i]!, next)) {
        matchIdx = i;
      }
      if (matchIdx !== undefined) {
        usedOld.add(matchIdx);
        matches[i] = matchIdx;
      }
    }

    // Phase 2: destroy unreferenced old nodes FIRST and mirror exact surviving child order in VirtualNodeStore.
    const liveIds: number[] = [];
    for (let i = 0; i < oldList.length; i++) {
      if (usedOld.has(i)) {
        liveIds.push(oldList[i]!.id);
      } else {
        this.destroyNode(oldList[i]!, ops);
      }
    }

    // Phase 3: patch/reorder surviving nodes and mount new nodes against the live child order.
    const result: MountedNode[] = [];
    for (let i = 0; i < newList.length; i++) {
      const next = newList[i]!;
      const matchIdx = matches[i];
      if (matchIdx !== undefined) {
        const existing = oldList[matchIdx]!;
        this.patchNode(existing, next, ops);
        if (liveIds[i] !== existing.id) {
          ops.push([4, existing.id, parentId, i]);
          const curIdx = liveIds.indexOf(existing.id);
          if (curIdx !== -1) liveIds.splice(curIdx, 1);
          liveIds.splice(i, 0, existing.id);
        }
        result.push(existing);
      } else {
        const created = this.mountNode(next, parentId, i, ops);
        liveIds.splice(i, 0, created.id);
        result.push(created);
      }
    }

    return result;
  }

  private canReuse(existing: MountedNode, next: NormalizedVNode): boolean {
    if (existing.kind !== next.kind) return false;
    if (existing.kind === "text" && next.kind === "text") return true;
    if (existing.kind === "element" && next.kind === "element") {
      return existing.type === next.type;
    }
    return false;
  }

  private mountNode(node: NormalizedVNode, parentId: number, index: number, ops: PatchOp[]): MountedNode {
    const id = this.nextNodeId++;
    if (node.kind === "text") {
      ops.push([2, id, node.text]);
      ops.push([4, id, parentId, index]);
      return { kind: "text", id, key: node.key, text: node.text };
    }

    const tag = node.type as string;
    ops.push([1, id, tag]);
    const mountedProps: Record<string, PropValue> = {};
    const callbackIds = new Map<string, number>();

    for (const [propName, rawVal] of Object.entries(node.props)) {
      if (rawVal === undefined) continue;
      if (typeof rawVal === "function") {
        const cbId = this.nextCallbackId++;
        this.callbacks.set(cbId, rawVal as (...args: unknown[]) => unknown);
        callbackIds.set(propName, cbId);
        const handle: PropValue = { $cb: cbId };
        mountedProps[propName] = handle;
        ops.push([5, id, propName, handle]);
      } else {
        const sanitized = sanitizePropValue(rawVal);
        mountedProps[propName] = sanitized;
        ops.push([5, id, propName, sanitized]);
      }
    }

    ops.push([4, id, parentId, index]);

    const children: MountedNode[] = [];
    for (let i = 0; i < node.children.length; i++) {
      children.push(this.mountNode(node.children[i]!, id, i, ops));
    }

    return {
      kind: "element",
      id,
      type: tag,
      key: node.key,
      props: mountedProps,
      callbackIds,
      children,
    };
  }

  private patchNode(existing: MountedNode, next: NormalizedVNode, ops: PatchOp[]): void {
    if (existing.kind === "text" && next.kind === "text") {
      if (existing.text !== next.text) {
        existing.text = next.text;
        ops.push([6, existing.id, next.text]);
      }
      return;
    }

    if (existing.kind !== "element" || next.kind !== "element") return;

    // Remove props absent from next
    for (const prevKey of Object.keys(existing.props)) {
      if (!Object.prototype.hasOwnProperty.call(next.props, prevKey) || next.props[prevKey] === undefined) {
        const prevCb = existing.callbackIds.get(prevKey);
        if (prevCb !== undefined) {
          this.callbacks.delete(prevCb);
          existing.callbackIds.delete(prevKey);
        }
        delete existing.props[prevKey];
        ops.push([5, existing.id, prevKey, null]);
      }
    }

    // Set or update props
    for (const [propName, rawVal] of Object.entries(next.props)) {
      if (rawVal === undefined) continue;
      if (typeof rawVal === "function") {
        const existingCbId = existing.callbackIds.get(propName);
        if (existingCbId !== undefined) {
          // Keep callback ID stable so no redundant SetProp op is emitted on re-render!
          this.callbacks.set(existingCbId, rawVal as (...args: unknown[]) => unknown);
        } else {
          const cbId = this.nextCallbackId++;
          this.callbacks.set(cbId, rawVal as (...args: unknown[]) => unknown);
          existing.callbackIds.set(propName, cbId);
          const handle: PropValue = { $cb: cbId };
          existing.props[propName] = handle;
          ops.push([5, existing.id, propName, handle]);
        }
      } else {
        const prevCb = existing.callbackIds.get(propName);
        if (prevCb !== undefined) {
          this.callbacks.delete(prevCb);
          existing.callbackIds.delete(propName);
        }
        const sanitized = sanitizePropValue(rawVal);
        if (!deepEqual(existing.props[propName], sanitized)) {
          existing.props[propName] = sanitized;
          ops.push([5, existing.id, propName, sanitized]);
        }
      }
    }

    existing.children = this.reconcileList(existing.id, existing.children, next.children, ops);
  }

  private destroyNode(node: MountedNode, ops: PatchOp[]): void {
    if (node.kind === "element") {
      for (const cbId of node.callbackIds.values()) {
        this.callbacks.delete(cbId);
      }
      for (const child of node.children) {
        this.releaseCallbacksRecursive(child);
      }
    }
    ops.push([3, node.id]);
  }

  private releaseCallbacksRecursive(node: MountedNode): void {
    if (node.kind === "element") {
      for (const cbId of node.callbackIds.values()) {
        this.callbacks.delete(cbId);
      }
      for (const child of node.children) {
        this.releaseCallbacksRecursive(child);
      }
    }
  }
}
