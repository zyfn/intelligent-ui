import { createHash } from "node:crypto";
import { isCallbackHandle } from "@intelligent-ui/protocol";

// The Playground permits a pristine preview to be opened under a fresh
// program id with its first click. Translate by the rendered control's slot
// only for an exact clone. Never execute anything on the source controller.
function initialProjection(user, program, store, state) {
  const { programId, ...content } = program;
  const slots = new Map();
  const nodes = [];
  const pending = [...store.rootIds];
  const seen = new Set();
  while (pending.length) {
    const id = pending.pop();
    if (seen.has(id)) return undefined;
    seen.add(id);
    const node = store.getNode(id);
    if (!node) return undefined;
    if (node.kind === "text") { nodes.push(node); continue; }
    const props = { ...node.props };
    for (const [name, value] of Object.entries(props)) {
      if (!isCallbackHandle(value)) continue;
      slots.set(id + "/" + name, value.$cb);
      props[name] = { $cb: 0 };
    }
    nodes.push({ ...node, props });
    pending.push(...node.children);
  }
  if (!slots.size) return undefined;
  const signature = createHash("sha256").update(JSON.stringify([user, content, state, nodes])).digest("hex");
  return { signature, slots, programId };
}

export class PlaygroundCallbacks {
  #initial = new WeakMap();

  async render(user, program, controller, request, live) {
    const callback = request.callbackId;
    const cold = !controller.isMounted;
    this.#initial.delete(controller);
    if (typeof callback !== "number") {
      const result = await controller.load(program);
      if (cold && !result.error) {
        const binding = initialProjection(user, program, controller.store, result.programState);
        if (binding) this.#initial.set(controller, binding);
      }
      return result;
    }

    let id = cold ? undefined : callback;
    if (cold) {
      const first = await controller.load(program);
      if (first.error) return first;
      const fresh = initialProjection(user, program, controller.store, first.programState);
      if (fresh) for (const candidate of live.values()) {
        const source = this.#initial.get(candidate);
        if (!source || source.signature !== fresh.signature || source.programId === fresh.programId) continue;
        for (const [slot, handle] of source.slots) {
          if (handle === callback && fresh.slots.has(slot)) id = fresh.slots.get(slot);
        }
      }
    }
    if (id === undefined) {
      return { ops: [], error: { code: "CALLBACK_NOT_FOUND", message: "Open the refreshed control to try again" } };
    }
    const result = await controller.dispatchCallback(id, Array.isArray(request.args) ? request.args : []);
    // A cold preview can only apply local edits. Opening links and all
    // other effects require a new gesture on the new surface.
    return cold ? { ...result, emittedActions: [] } : result;
  }
}
