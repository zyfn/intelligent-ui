import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {displaySize, DEFAULT_WEB_THEME_TOKENS, DARK_WEB_THEME_TOKENS} from "../dist-ts/core/index.js";
import { test } from "node:test";
import { VirtualNodeStore, type PropValue, type PatchOp } from "@intelligent-ui/protocol";
import { renderStoreToHtml, renderStoreToVNode } from "../dist-ts/index.js";

function control(type: string, props: Record<string, PropValue>) {
  const store = new VirtualNodeStore();
  const ops: PatchOp[] = [
    [1, 1, type],
    [4, 1, 0, 0],
    [5, 1, "onChange", { $cb: 3 }],
  ];
  for (const [key, v] of Object.entries(props)) ops.push([5, 1, key, v]);
  store.apply(ops, 1);
  const hits: unknown[] = [];
  const buttons: Record<string, unknown>[] = [];
  function h(name: string, p: Record<string, unknown> | null, ...children: unknown[]) {
    if (name === "button" && p) buttons.push(p);
    return { name, p, children };
  }
  renderStoreToVNode(store, h, { onCallback: (id, args) => hits.push([id, ...args]) });
  return { html: renderStoreToHtml(store, { emitInteractiveAttributes: true }), buttons, hits };
}

test("Disabled options never emit interactive bindings or dispatch synthetic presses", () => {
  const options = [
    { label: "One", value: "a" },
    { label: "Two", value: "b", disabled: true },
    { label: "Three", value: "c" },
  ];
  const { html, buttons, hits } = control("tabs", { options });
  assert.equal(html.match(/data-iui-cb=/g)?.length, 2);
  assert.match(html, /aria-pressed="true"/);
  (buttons[1]!.onClick as () => void)();
  assert.deepEqual(hits, []);
  (buttons[2]!.onClick as () => void)();
  assert.deepEqual(hits, [[3, "c"]]);
  assert.doesNotMatch(control("radio-group", { options, disabled: true }).html, /data-iui-cb/);
});

test("A slider mark with its own nonuniform position survives in HTML", () => {
  const { html } = control("slider", {
    min: 0,
    max: 0.5,
    value: 0.15,
    step: 0.05,
    marks: [0, { value: 0.1, label: "Early" }, 0.5],
  });
  assert.match(html, /max="0.5"/);
  assert.match(html, /step="0.05"/);
  assert.match(html, /left:20%/);
  assert.match(html, />Early<\/span>/);
  assert.match(html, /height:44px/);
});

test("Native fields preserve selected values, escaped notes and invalid state", () => {
  const html = control("textarea", { invalid: true, value: "<test> & next" }).html;
  assert.match(html, /aria-invalid="true"/);
  assert.match(html, />&lt;test&gt; &amp; next<\/textarea>/);
  assert.doesNotMatch(html, /<test>/);
  const select = control("select", {
    value: "one",
    options: [
      { label: "One", value: "one" },
      { label: "Two", value: "two", disabled: true },
    ],
  }).html;
  assert.match(select, /value="one" selected>One/);
  assert.match(select, /value="two" disabled>Two/);
});

test("A nested column and its delayed slider use the full available line, including currency marks", () => {
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "card"],
      [4, 1, 0, 0],
      [2, 2, "Budget"],
      [4, 2, 1, 0],
      [1, 3, "col"],
      [4, 3, 1, 1],
      [2, 4, "Rate"],
      [4, 4, 3, 0],
      [1, 5, "slider"],
      [4, 5, 3, 1],
      [5, 5, "min", 100],
      [5, 5, "max", 450],
      [5, 5, "marks", ["$100", "$220", "$340", "$450"]],
    ],
    1,
  );
  const html = renderStoreToHtml(store);
  assert.equal(html.match(/align-self:stretch/g)?.length, 2);
  assert.doesNotMatch(html, /text-overflow:ellipsis/);
  assert.match(html, />\$450<\/span>/);
});

test("Card actions use a compact visible capsule inside the full clickable target", () => {
  const store = new VirtualNodeStore();
  store.apply([
    [1, 1, "card"], [4, 1, 0, 0],
    [1, 2, "row"], [4, 2, 1, 0], [5, 2, "justify", "between"],
    [1, 3, "col"], [4, 3, 2, 0],
    [1, 4, "button"], [4, 4, 2, 1], [5, 4, "pill", true], [5, 4, "label", "View"],
    [5, 4, "action", { type: "open_url", payload: { url: "https://example.com" } }],
  ], 1);
  const html = renderStoreToHtml(store);
  assert.match(html, /<button[^>]*min-height:44px[^>]*><span[^>]*min-height:32px[^>]*>View<\/span>/);
  assert.match(html, /flex-wrap:wrap/);
  assert.match(html, /padding:6px 12px/);
});

test("Delegated attributes leave VNode inputs uncontrolled and carry no textarea text children", () => {
  for (const type of ["textarea", "select", "input", "checkbox"]) {
    const store = new VirtualNodeStore();
    store.apply([
      [1, 1, type], [4, 1, 0, 0], [5, 1, "onChange", { $cb: 7 }],
      [5, 1, "defaultValue", "draft"], [5, 1, "defaultChecked", true],
      [5, 1, "options", [{ label: "Draft", value: "draft" }]],
    ], 1);
    const controls: Record<string, unknown>[] = [];
    renderStoreToVNode(store, (name, props, ...children) => {
      if (name === "option") assert.equal(props?.selected, undefined);
      if (name === "textarea") assert.ok(children.every(c => c == null));
      if (props?.["data-iui-cb"]) controls.push(props);
      return {};
    }, { emitInteractiveAttributes: true });
    assert.equal(controls.length, 1);
    assert.equal(controls[0]!["data-iui-cb"], "7");
    assert.equal(controls[0]!.value, undefined);
    assert.equal(controls[0]!.checked, undefined);
    if (type === "checkbox") assert.equal(controls[0]!.defaultChecked, true);
    else assert.equal(controls[0]!.defaultValue, "draft");
  }
});

test("Button shape, hit area and type roles are independent of event binding", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../spec/schema/theme-tokens.schema.json", import.meta.url), "utf8"));
  const {button, typeRole} = spec.componentDefaults;
  for (const theme of [DEFAULT_WEB_THEME_TOKENS, DARK_WEB_THEME_TOKENS]) {
    for (const [name, size] of Object.entries(typeRole)) assert.equal(displaySize(theme, name), size);
    assert.equal(displaySize(theme, undefined), undefined);
  }
  const store = new VirtualNodeStore();
  store.apply([
    [1,1,"row"],[4,1,0,0],[5,1,"justify","between"],
    [1,2,"col"],[4,2,1,0],[1,3,"text"],[4,3,2,0],[5,3,"variant","number-lg"],
    [1,4,"button"],[4,4,1,1],[5,4,"label","View"],
    [5,4,"action",{type:"continue_conversation", payload:{message:"view"}}]
  ],1);
  const declarative = renderStoreToHtml(store);
  store.apply([[5,4,"action",null],[5,4,"onClick",{$cb:1}],[5,4,"pill",true]],2);
  assert.equal(renderStoreToHtml(store),declarative);
  assert.ok(declarative.includes("font-size:28px"));
  assert.ok(declarative.includes("border-radius:999px"));
  assert.ok(declarative.includes("min-height:"+button.hitTarget+"px"));
  assert.ok(declarative.includes("min-height:"+button.inlineHeight+"px"));
  store.apply([[5,4,"loading",true]],3);
  assert.match(renderStoreToHtml(store), /aria-busy="true"/);
});

test("Large images and their loading slots share the documented inline limit", () => {
  const spec = JSON.parse(readFileSync(new URL("../../../spec/schema/theme-tokens.schema.json", import.meta.url), "utf8"));
  const limit = spec.componentDefaults.image.maxHeight;
  for (const tag of ["image","loading"]) {
    const store = new VirtualNodeStore();
    store.apply([[1,1,tag],[4,1,0,0],[5,1,"aspectRatio",0.08]],1);
    if (tag === "image") store.apply([[5,1,"src","https://example.org/poster.jpg"]],2);
    const html = renderStoreToHtml(store);
    assert.ok(html.includes("max-height:"+limit+"px"));
    if (tag === "image") assert.match(html,/object-fit:contain/);
  }
});
