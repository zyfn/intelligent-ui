import { detectRenderAnomalies } from "@intelligent-ui/protocol";

// Assert the reachable tree, not source strings or unexpanded host component names.
export function observe(store, expect, extraTagNames = []) {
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
  for (const a of detectRenderAnomalies(store, { extraTagNames })) {
    errors.push("Node " + a.nodeId + " " + a.pattern + " " + a.value);
  }
  return { counts, images, markdown, nodeCount: store.nodeCount, errors };
}
