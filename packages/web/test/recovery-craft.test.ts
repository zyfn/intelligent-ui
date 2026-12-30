import assert from "node:assert/strict";
import { test } from "node:test";
import { EmbeddedWebSandboxHost, WebProgramSessionController } from "../dist-ts/index.js";

const buttonsProgram = `const reverse = __iui.signal(false, "reverse");
const hit = __iui.signal("none", "hit");
__iui.render(() => {
  const buttons=(reverse.value ? ["B","A"] : ["A","B"]).map(tag =>
    __iui.jsx("button", { key:tag, label:tag, onClick:()=>hit.set(tag) }));
  return __iui.jsx("col",null,...buttons,
    __iui.jsx("button",{key:"R",label:"R",onClick:()=>reverse.set(!reverse.value)}));
});`;

const epochProgram = `const n = __iui.signal(0, "n"), hit = __iui.signal("none","hit");
__iui.effect(() => n.set(n.value + 1));
__iui.render(() => {
  const target = n.value % 2 ? "A" : "B";
  return __iui.jsx("button", { key:"same", label:"Apply", onClick:()=>hit.set(target) });
});`;

const localProgram = `const count = __iui.signal(1, "count");
__iui.render(() => __iui.jsx("button", { label:"Add", onClick:()=>count.set(count.value + 1) }));`;

const hostProgram = `const dispatch = __iui.useAction();
const n = __iui.signal(1, "n");
__iui.render(() => __iui.jsx("button", { label:"Go", onClick:()=>
  dispatch({type:"continue_conversation", payload:{message:"next"}}) }));`;

async function load(id: string, code: string) {
  const host = new EmbeddedWebSandboxHost();
  const ctrl = new WebProgramSessionController(id, host);
  const payload = { version: 1, programId: id, generation: 1, code, fallbackMarkdown: "" };
  const result = await ctrl.load(payload);
  assert.equal(result.error, undefined);
  const get = (label: string) =>
    (ctrl.store.findElementsByType("button").find((el) => el.props.label === label)!.props.onClick as { $cb: number })
      .$cb;
  const state = async () => (await ctrl.exportProgramState())["mdx-signals"] as Record<string, unknown>;
  return { ctrl, host, get, state, payload };
}

test("Web callback routing fails closed after keyed reordering, even with two queued clicks", async () => {
  const { ctrl, host, get, state } = await load("target", buttonsProgram);
  const oldA = get("A");
  await ctrl.dispatchCallback(get("R"), []);
  assert.equal(oldA, get("A"));
  for (let i = 0; i < 34; i++) await host.mount("fill-" + i, '__iui.render(()=>__iui.jsx("text",null,"fill"));');
  const clicks = await Promise.all([ctrl.dispatchCallback(oldA, []), ctrl.dispatchCallback(oldA, [])]);
  for (const click of clicks) assert.equal(click.error?.code, "CALLBACK_NOT_FOUND");
  assert.equal((await state()).hit, "none");
  assert.notEqual(get("A"), oldA);
  await ctrl.dispatchCallback(get("A"), []);
  assert.equal((await state()).hit, "A");
  await ctrl.unmount();
  assert.equal((await ctrl.dispatchCallback(oldA, [])).error?.code, "CALLBACK_NOT_FOUND");
  assert.equal(ctrl.isMounted, false);
});

test("A single identical-looking button with changed captured state cannot receive the old click", async () => {
  const { ctrl, host, get, state } = await load("epoch", epochProgram);
  const old = get("Apply");
  await ctrl.dispatchCallback(old, []);
  assert.equal((await state()).hit, "A");
  await host.unmount("epoch");
  assert.equal((await ctrl.dispatchCallback(old, [])).error?.code, "CALLBACK_NOT_FOUND");
  assert.equal((await state()).n, 2);
  assert.equal((await state()).hit, "A");
  await ctrl.dispatchCallback(get("Apply"), []);
  assert.equal((await state()).hit, "B");
  await ctrl.unmount();
});

test("Counters recover once, host actions wait for a new gesture and stale loads cannot replace the recovery source", async () => {
  const { ctrl, host, get, state, payload } = await load("counter", localProgram);
  const old = get("Add");
  await ctrl.load({ ...payload, generation: 3 });
  await ctrl.load({ ...payload, generation: 2, code: hostProgram });
  await host.unmount("counter");
  await ctrl.dispatchCallback(old, []);
  assert.equal((await state()).count, 2);
  assert.notEqual(get("Add"), old);
  await ctrl.dispatchCallback(old, []);
  assert.equal((await state()).count, 2);
  await ctrl.unmount();

  const next = await load("other", hostProgram);
  await next.host.unmount("other");
  const result = await next.ctrl.dispatchCallback(next.get("Go"), []);
  assert.deepEqual(result.emittedActions, []);
  const fresh = await next.ctrl.dispatchCallback(next.get("Go"), []);
  assert.equal(fresh.emittedActions?.length, 1);
  await next.ctrl.unmount();
});
