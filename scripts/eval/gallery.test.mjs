import assert from "node:assert/strict";
import test from "node:test";
import { detectRenderAnomalies, parseUIProgramPayload } from "@intelligent-ui/protocol";
import {
  DARK_WEB_THEME_TOKENS,
  renderStoreToHtml,
  renderStoreToVNode,
  WEB_SUPPORTED_PRIMITIVES,
  WebProgramSessionController,
} from "@intelligent-ui/web";
import catalog from "../../examples/gallery/Resources/gallery-catalog.json" with { type: "json" };

// Replay shipped payloads as-is. Recompiling here would hide incompatible changes to the Web client.
const hostComponentTargets = {
  ProductCard: ["card", "image", "title", "button"],
  TransportCard: ["card", "icon", "button"],
  WeatherCard: ["card", "text", "icon"],
  Timeline: ["card", "title", "text"],
  FollowUp: ["button", "divider"],
};
const presets = [...catalog.components, ...catalog.hostComponents].flatMap(({ tag, presets }) =>
  presets.map(({ payload }) => ({ payload, targets: hostComponentTargets[tag] ?? [tag] }))
);

test("gallery replay covers every Web primitive and host component with distinct programs", () => {
  assert.deepEqual(catalog.components.map((c) => c.tag).sort(), [...WEB_SUPPORTED_PRIMITIVES].sort());
  assert.deepEqual(catalog.hostComponents.map((c) => c.tag).sort(), Object.keys(hostComponentTargets).sort());
  assert.ok([...catalog.components, ...catalog.hostComponents].every((d) => d.presets.length > 0));
  const ids = [...presets, ...catalog.items].map(({ payload }) => payload.programId);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(catalog.items.length, 18);
});

function render(controller, step, tokens) {
  assert.equal(step.error, undefined);
  assert.deepEqual(step.nodeErrors ?? [], []);
  assert.ok(controller.isMounted && controller.store.rootIds.length > 0);
  assert.deepEqual(detectRenderAnomalies(controller.store, { extraTagNames: Object.keys(hostComponentTargets) }), []);
  const html = renderStoreToHtml(controller.store, { tokens });
  assert.doesNotMatch(html, /data-iui="surface-empty"|\[object Object\]|\bNaN\b/);
  return html;
}

const interactions = {
  "10-reactive-calculator": { match: (p) => p.type === "range", value: "20", result: />\$600</ },
  "11-form-controls": { match: (p) => p["data-iui"] === "pressable", result: />Strict</ },
  "12-tabs-inspector": { match: (_, children) => children.includes("Security"), result: />Zero-Escape Hardening</ },
  "17-host-context-reactive": { match: (p) => p["data-iui"] === "button" && p["aria-label"] === "+1", result: />4</ },
};
for (const id of Object.keys(interactions)) assert.ok(catalog.items.some((s) => s.id === id), "Missing scene " + id);

// Invoke the renderer's own event adapter, including range input string-to-number conversion.
async function interact(controller, { match, value, result }) {
  const calls = [];
  const controls = [];
  renderStoreToVNode(controller.store, (tag, props, ...children) => {
    if (props && match(props, children)) controls.push(props);
    return { tag, props, children };
  }, { onCallback: (id, args) => calls.push([id, args]) });
  assert.equal(controls.length, 1);
  if (value === undefined) controls[0].onClick();
  else controls[0].onChange({ target: { value } });
  assert.equal(calls.length, 1);
  if (value !== undefined) assert.deepEqual(calls[0][1], [Number(value)]);
  const step = await controller.dispatchCallback(...calls[0]);
  assert.ok(step.ops.length > 0);
  assert.match(render(controller, step), result);
}

const fallbackId = "18-fallback-resilience";
test("gallery fallback fixture declares an unavailable capability and supplies Markdown", () => {
  // Capability negotiation belongs to the native host. Do not execute the placeholder as a Web success.
  const { payload } = catalog.items.find(({ id }) => id === fallbackId);
  parseUIProgramPayload(payload);
  assert.equal(payload.programId, fallbackId);
  assert.deepEqual(payload.requiredPrimitives, ["custom-3d-canvas"]);
  assert.ok(!WEB_SUPPORTED_PRIMITIVES.includes("custom-3d-canvas"));
  assert.match(payload.fallbackMarkdown, /Graceful Capability Degradation[\s\S]+custom-3d-canvas/);
});

const scenes = catalog.items.filter(({ id }) => id !== fallbackId);
for (const { payload, id = payload.programId, primitives, targets = primitives } of [...presets, ...scenes]) {
  test("gallery Web replay " + id, async (t) => {
    assert.equal(payload.programId, id);
    assert.deepEqual((payload.requiredPrimitives ?? []).filter((tag) => !WEB_SUPPORTED_PRIMITIVES.includes(tag)), []);
    const controller = new WebProgramSessionController(id);
    t.after(() => controller.unmount());
    const html = render(controller, await controller.load(parseUIProgramPayload(payload)));
    const { store } = controller;
    const mounted = WEB_SUPPORTED_PRIMITIVES.filter((tag) => store.findElementsByType(tag).length);
    if (primitives) assert.deepEqual(mounted.sort(), primitives);
    for (const tag of targets) {
      assert.ok(mounted.includes(tag), "Missing mounted " + tag);
      // Columns become flex stacks. Segmentation unwraps clear root cards and consumes break markers.
      if (tag === "col") assert.match(html, /flex-direction:column/);
      else if (tag === "message-break") assert.match(html, /data-iui="message-segments"/);
      else if (tag !== "card" || !primitives?.includes("message-break")) {
        assert.ok(html.includes('data-iui="' + tag + '"'), "Missing rendered " + tag);
      }
    }
    if (id === "comp-math-inline-math" || id === "04-markdown-rich") assert.match(html, /E = mc\^2/);
    if (interactions[id]) {
      assert.doesNotMatch(html, interactions[id].result);
      await interact(controller, interactions[id]);
    }
    if (id === "10-reactive-calculator") {
      assert.deepEqual(store.findElementsByType("chart")[0].props.data.map((r) => r.amount), [480, 120, 600]);
      assert.match(renderStoreToHtml(store), />20 × \$24</);
    }
    if (id === "17-host-context-reactive") {
      assert.match(html, />Light Mode</);
      const before = await controller.exportProgramState();
      assert.equal(before["mdx-signals"].count, 4);
      const change = await controller.updateHostContext({ theme: "dark", breakpoint: "regular", locale: "fr-FR" });
      const dark = render(controller, change, DARK_WEB_THEME_TOKENS);
      assert.match(dark, />Dark Mode<[\s\S]+>regular<[\s\S]+>fr-FR<[\s\S]+>4</);
      assert.deepEqual(await controller.exportProgramState(), before);
    }
  });
}
