import assert from "node:assert/strict";
import { test } from "node:test";
import { EmbeddedWebSandboxHost, WebProgramSessionController } from "../dist-ts/index.js";

const buttonsProgram = `__iui.render(function Program() {
  const [reverse, setReverse] = __iui.useState(false, { key: "reverse" });
  const [, setHit] = __iui.useState("none", { key: "hit" });
  const buttons = (reverse ? ["B", "A"] : ["A", "B"]).map(tag =>
    __iui.jsx("button", { key: tag, label: tag, onClick: () => setHit(tag) }));
  return __iui.jsx("col", null, ...buttons,
    __iui.jsx("button", { key: "R", label: "R", onClick: () => setReverse(r => !r) }));
}, "useState:reverse,useState:hit");`;

const epochDefinitions = {
  EpochButton: `const { useState, useEffect, jsx } = __iui;
return function EpochButton() {
  const [n, setN] = useState(0, { key: "n" });
  const [, setHit] = useState("none", { key: "hit" });
  useEffect(() => { setN(prev => prev + 1); }, []);
  const target = n % 2 ? "A" : "B";
  return jsx("button", { key: "same", label: "Apply", onClick: () => setHit(target) });
};`,
};
const epochProgram = `const { EpochButton } = __iui.components;
__iui.render(() => __iui.jsx(EpochButton, null));`;

const localProgram = `__iui.render(function Program() {
  const [count, setCount] = __iui.useState(1, { key: "count" });
  return __iui.jsx("button", { label: "Add", onClick: () => setCount(c => c + 1) });
}, "useState:count");`;

const hostProgram = `const dispatch = __iui.useAction();
__iui.render(function Program() {
  __iui.useState(1, { key: "n" });
  return __iui.jsx("button", { label: "Go", onClick: () =>
    dispatch({ type: "issue_new_turn", payload: { message: "next" } }) });
}, "useState:n");`;

async function load(id: string, code: string, definitions?: Record<string, string>) {
  const host = new EmbeddedWebSandboxHost();
  const ctrl = new WebProgramSessionController(id, host);
  const payload = {
    version: 1 as const,
    programId: id,
    generation: 1,
    code,
    ...(definitions ? { definitions } : {}),
    fallbackMarkdown: "",
  };
  const result = await ctrl.load(payload);
  assert.equal(result.error, undefined);
  const get = (label: string) =>
    (ctrl.store.findElementsByType("button").find((el) => el.props.label === label)!.props.onClick as { $cb: number })
      .$cb;
  const state = async () => (await ctrl.exportProgramState()) as Record<string, unknown>;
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
  const { ctrl, host, get, state } = await load("epoch", epochProgram, epochDefinitions);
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

test("Failed streaming updateGeneration does not overwrite cached recovery payload before LRU eviction", async () => {
  const { ctrl, host, get, state, payload } = await load("stale-recovery", localProgram);
  await ctrl.dispatchCallback(get("Add"), []);
  assert.equal((await state()).count, 2);

  // Generation 2 throws at runtime -> Stale-While-Error keeps Gen 1 mounted AND must keep Gen 1 as recovery payload
  const bad = await ctrl.load({ ...payload, generation: 2, code: 'throw new Error("gen2-broken");' });
  assert.ok(bad.error);
  assert.equal(ctrl.store.exportMarkdown(), "Add");

  // Evict context from sandbox and trigger updateHostContext -> must recover cleanly to Gen 1 with count=2!
  await host.unmount("stale-recovery");
  const recovered = await ctrl.updateHostContext({ theme: "dark" });
  assert.equal(recovered.error, undefined);
  assert.equal((await state()).count, 2);
  await ctrl.unmount();
});
