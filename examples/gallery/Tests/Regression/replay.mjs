import { compileMdx } from "@intelligent-ui/compiler";
import { parseUIProgramPayload, VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { renderStoreToVNode } from "@intelligent-ui/web";
import { STANDARD_COMPONENTS } from "../../scripts/gallery-components.mjs";
import { observe } from "../../../shared/observe-tree.mjs";

const componentNames = Object.keys(STANDARD_COMPONENTS);

export function replay(c) {
  const result = { errors: [] };
  const host = createSandboxHost({ maxContexts: 1 });
  let phase = "compile";
  try {
    const output = compileMdx(c.mdx, {
      programId: "evaluation-" + c.id, generation: 1, fallbackMarkdown: "EVAL FALLBACK " + c.id,
      components: c.tier === "component" ? STANDARD_COMPONENTS : {},
      componentResults: c.componentResults, stripDisallowedProps: false,
    });
    result.diagnostics = output.diagnostics ?? [];
    phase = "wire";
    const wire = JSON.stringify(output.payload);
    const payload = parseUIProgramPayload(JSON.parse(wire));
    phase = "mount";
    const step = host.mount(c.id, payload.code, payload.definitions, payload.componentResults, undefined,
      { theme: "light", breakpoint: "compact", locale: "zh-CN" });
    if (step.error) throw new Error(step.error.message);
    if (step.nodeErrors?.length) throw new Error(JSON.stringify(step.nodeErrors));
    const store = new VirtualNodeStore();
    if (!store.apply(step.ops, payload.generation)) throw new Error("Rejected initial generation");
    Object.assign(result, observe(store, c.expect, componentNames));
    // Exercise the public Web adapter without pretending a VNode is a screenshot.
    phase = "web-vnode";
    const vnode = renderStoreToVNode(store, (tag, props, ...children) => ({ tag, props, children }));
    if (!vnode || vnode.props?.["data-iui"] === "surface-empty") result.errors.push("Empty Web surface");
    if (c.interaction) {
      phase = "callback";
      const { event, args, text, tag } = c.interaction;
      const callbacks = (tag ? [tag] : Object.keys(result.counts))
        .flatMap(t => store.findElementsByType(t))
        .map(node => node.props[event]?.$cb).filter(Number.isInteger);
      if (callbacks.length !== 1) throw new Error("Expected a single " + event + " target");
      const next = host.dispatchCallback(c.id, callbacks[0], args, true);
      if (next.error) throw new Error(next.error.message);
      if (!next.ops.length || !store.apply(next.ops, payload.generation)) throw new Error("No visible state update");
      const after = observe(store, { tags: [], text }, componentNames);
      result.after = { markdown: after.markdown, opCount: next.ops.length };
      result.errors.push(...after.errors.map(s => "After " + event + ": " + s));
    }
    return { result, payload };
  } catch (error) {
    result.errors.push(phase + ": " + error.message);
    return { result };
  } finally {
    host.unmount(c.id);
  }
}
