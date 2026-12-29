import { createHash } from "node:crypto";
import { compileMdx } from "@intelligent-ui/compiler";
import { detectRenderAnomalies, parseUIProgramPayload, PRIMITIVES, VirtualNodeStore } from "@intelligent-ui/protocol";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { renderStoreToVNode } from "@intelligent-ui/web";
import { AGENT_COMPOSITES } from "../examples/chat-agent/composites.mjs";

export const sha = data => createHash("sha256").update(data).digest("hex");
export const groups = { design: "01", primitives: "02", composition: "03", commerce: "04", editorial: "04", expressiveness: "05" };
export const hasText = value => typeof value === "string" && value.trim().length > 0;
export const idPattern = /^[DCELPXG]\d{2}-\d{2}$/;
const known = new Set(PRIMITIVES.map(p => p.tag));

export function validateCases(cases) {
  const ids = new Set();
  for (const c of cases) {
    if (ids.has(c.id) || !idPattern.test(c.id) || !c.id.startsWith(c.family + "-") ||
        !Object.hasOwn(groups, c.group) || groups[c.group] !== c.suite ||
        ![c.title, c.target, c.check, c.mdx, c.variant].every(hasText) ||
        !["macro", "public"].includes(c.tier) ||
        !Array.isArray(c.expect?.tags) || !c.expect.tags.length || !c.expect.tags.every(t => known.has(t)) ||
        !Array.isArray(c.expect.text) || !c.expect.text.every(hasText) ||
        (c.interaction && (!["onChange","onClick"].includes(c.interaction.event) ||
          !Array.isArray(c.interaction.args) || !c.interaction.text?.length || !c.interaction.text.every(hasText)))) {
      throw new Error("Invalid or duplicate fixture " + c.id);
    }
    ids.add(c.id);
  }
  return cases;
}

export function selectCases(cases, opts) {
  const ids = new Set(opts.case ?? []);
  const result = cases.filter(c =>
    (!opts.suite || opts.suite === c.suite) && (!opts.group || opts.group === c.group) &&
    (!opts.pilot || (c.suite === "04" && c.id.endsWith("-01"))) &&
    (!ids.size || ids.has(c.id))
  );
  if (!result.length || (ids.size && result.length !== ids.size)) throw new Error("Empty selection or unknown case ID");
  return result;
}

// Assert the reachable tree, not source strings or the unexpanded macro name.
export function observe(store, expect) {
  const counts = {};
  const strings = [];
  const images = [];
  function visit(id) {
    const n = store.getNode(id);
    if (n.kind === "text") { strings.push(n.text); return; }
    counts[n.type] = (counts[n.type] ?? 0) + 1;
    if (n.type === "image") images.push(n.props.src);
    if (n.type === "map") {
      for (const route of n.props.routes ?? []) {
        for (const [lat,lng] of route.points ?? []) {
          if (!Number.isFinite(lat) || Math.abs(lat)>90 || !Number.isFinite(lng) || Math.abs(lng)>180) {
            throw new Error("Invalid route point. Expected [latitude, longitude]");
          }
        }
      }
    }
    for (const prop of ["label", "title", "placeholder", "children", "alt"]) {
      if (typeof n.props[prop] === "string") strings.push(n.props[prop]);
    }
    n.children.forEach(visit);
  }
  store.rootIds.forEach(visit);
  const markdown = store.exportMarkdown();
  const searchable = [markdown, ...strings, ...store.rootIds.map(id => store.collectPlainText(id))].join("\n");
  const errors = [];
  if (!store.rootIds.length) errors.push("Empty tree");
  for (const t of expect.tags) if (!counts[t]) errors.push("Missing tag " + t);
  for (const s of expect.text) if (!searchable.includes(s)) errors.push("Missing text " + s);
  for (const a of detectRenderAnomalies(store, { extraTagNames: Object.keys(AGENT_COMPOSITES) })) {
    errors.push("Node " + a.nodeId + " " + a.pattern + " " + a.value);
  }
  return { counts, images, markdown, nodeCount: store.nodeCount, errors };
}

export function replay(c) {
  const result = { ...c, caseHash: sha(JSON.stringify(c)), mdxBytes: Buffer.byteLength(c.mdx), errors: [] };
  const host = createSandboxHost({ maxContexts: 1 });
  let phase = "compile";
  try {
    const output = compileMdx(c.mdx, {
      programId: "evaluation-" + c.id, generation: 1, fallbackMarkdown: "EVAL FALLBACK " + c.id,
      composites: c.tier === "macro" ? AGENT_COMPOSITES : {},
      componentResults: c.componentResults, constants: c.constants, stripDisallowedProps: false,
    });
    result.diagnostics = output.diagnostics ?? [];
    phase = "wire";
    const wire = JSON.stringify(output.payload);
    const payload = parseUIProgramPayload(JSON.parse(wire));
    result.payloadBytes = Buffer.byteLength(wire);
    phase = "mount";
    const step = host.mount(c.id, payload.code, payload.constants, payload.componentResults, undefined,
      { theme: "light", breakpoint: "compact", locale: "zh-CN" });
    if (step.error) throw new Error(step.error.message);
    const store = new VirtualNodeStore();
    if (!store.apply(step.ops, payload.generation)) throw new Error("Rejected initial generation");
    Object.assign(result, observe(store, c.expect));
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
      const after = observe(store, { tags: [], text });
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
