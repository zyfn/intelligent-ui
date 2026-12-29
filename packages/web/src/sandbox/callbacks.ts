import { isCallbackHandle, type PatchOp, type VirtualNodeStore } from "@intelligent-ui/protocol";

// A VM's callback numbering restarts on mount. Never hand that raw number
// to a host gesture that can outlive the VM instance or its controller.
let issued = 0;
type Target = { node: number; property: string; wire: number };
export class CallbackHandles {
  readonly active = new Map<number, Target>();

  apply(store: VirtualNodeStore, ops: readonly PatchOp[], generation: number) {
    if (generation < store.generation) return [];
    let copy: PatchOp[] | undefined;
    let sweep = false;
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i]!;
      if (op[0] === 5 && isCallbackHandle(op[3])) {
        const id = ++issued;
        this.active.set(id, { node: op[1], property: op[2], wire: op[3].$cb });
        (copy ??= ops.slice())[i] = [5, op[1], op[2], { $cb: id }];
        sweep = true;
      } else if (op[0] <= 3 || (op[0] === 5 && op[2].startsWith("on"))) {
        sweep = true;
      }
    }
    const translated = copy ?? ops;
    store.apply(translated, generation);
    if (sweep)
      for (const [id, target] of this.active) {
        const node = store.getNode(target.node);
        const value = node?.kind === "element" ? node.props[target.property] : undefined;
        if (!isCallbackHandle(value) || value.$cb !== id) this.active.delete(id);
      }
    return translated;
  }

  // Compare a complete, stateful, single-handler surface only after a
  // cache miss. Multiple handlers cannot be matched by label or position.
  localIdentity(store: VirtualNodeStore, state: Record<string, unknown> | undefined) {
    if (this.active.size !== 1 || !state || Object.keys(state).length === 0) return null;
    const [handle, target] = this.active.entries().next().value!;
    const ids = [...store.rootIds];
    const nodes = [];
    const visited = new Set<number>();
    while (ids.length) {
      const id = ids.pop()!;
      if (visited.has(id)) return null;
      visited.add(id);
      const node = store.getNode(id);
      if (!node) return null;
      if (node.kind === "element") {
        ids.push(...node.children);
        if (node.id === target.node) {
          const c = node.props[target.property];
          if (!isCallbackHandle(c) || c.$cb !== handle) return null;
          nodes.push({ ...node, props: { ...node.props, [target.property]: { $cb: target.wire } } });
          continue;
        }
      }
      nodes.push(node);
    }
    if (!visited.has(target.node)) return null;
    return JSON.stringify([target, state, store.generation, nodes]);
  }
}
