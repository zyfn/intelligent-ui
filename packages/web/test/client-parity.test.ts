import assert from "node:assert/strict";
import test from "node:test";
import { VirtualNodeStore, patchOp, type UIProgramPayload } from "@intelligent-ui/protocol";
import {
  createNodeErrorBoundary,
  EmbeddedWebSandboxHost,
  IframeSandboxHost,
  NodeFailureTracker,
  renderStoreToVNode,
  VisibilityAwareWatchdog,
  WebControlEventStore,
  WebInteractionCapabilityGate,
  WebProgramSessionController,
  type WebSandboxHostContract,
  type WebSandboxStepResult,
} from "@intelligent-ui/web";

interface MockVNode {
  tag: unknown;
  props: Record<string, unknown> | null;
  children: unknown[];
}

const mockH = (tag: string, props: Record<string, unknown> | null, ...children: unknown[]): MockVNode => ({
  tag,
  props,
  children,
});

test("G2 Web: WebInteractionCapabilityGate enforces isTrusted, single-use consume, and revokeAll", () => {
  const gate = new WebInteractionCapabilityGate();
  try {
    // Synthetic/untrusted events are rejected
    assert.equal(gate.captureFromEvent({ isTrusted: false }), null);

    // Trusted gesture mints a one-shot capability
    const cap = gate.captureFromEvent({ isTrusted: true });
    assert.ok(cap);
    assert.equal(gate.consume(cap), true);
    assert.equal(gate.consume(cap), false, "Capability must not be consumed twice");

    // revokeAll invalidates unclaimed tokens
    const cap2 = gate.captureFromEvent({ isTrusted: true });
    assert.ok(cap2);
    gate.revokeAll();
    assert.equal(gate.consume(cap2), false);
  } finally {
    gate.dispose();
  }
});

test("G4 Web: IframeSandboxHost enforces cross-origin runner URLs and rejects unsupported protocols", () => {
  assert.throws(() => IframeSandboxHost.fromRunnerUrl("javascript:alert(1)"), /Unsupported runnerUrl protocol/);
  const origWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = { location: { origin: "https://app.example.com" } };
  try {
    assert.throws(
      () => IframeSandboxHost.fromRunnerUrl("https://app.example.com/runner.html"),
      /different origin/
    );
    const crossOrigin = IframeSandboxHost.fromRunnerUrl("https://sandbox-cdn.example.net/runner.html");
    assert.ok(crossOrigin instanceof IframeSandboxHost);
    crossOrigin.dispose();
  } finally {
    if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
    else (globalThis as { window?: unknown }).window = origWindow;
  }
});

test("G6 Web: WebControlEventStore gates stale remote slider echoes while async callback is in flight", async () => {
  const store = new VirtualNodeStore();
  store.apply(
    [
      patchOp.createElement(1, "slider"),
      patchOp.setProp(1, "min", 0),
      patchOp.setProp(1, "max", 100),
      patchOp.setProp(1, "value", 20),
      patchOp.setProp(1, "onChange", { $cb: 1 }),
      patchOp.moveNode(1, 0, 0),
    ],
    1
  );

  const eventStore = new WebControlEventStore();
  let resolveCallback!: () => void;
  const inflight = new Promise<void>((r) => {
    resolveCallback = r;
  });

  const renderSlider = () =>
    renderStoreToVNode<MockVNode>(store, mockH, {
      controlEventStore: eventStore,
      onCallback: () => inflight,
    });

  const v1 = renderSlider();
  const sliderDiv = v1.children[0] as MockVNode;
  const input1 = sliderDiv.children[0] as MockVNode;
  assert.equal(input1.props?.value, 20);

  // User drags slider to 75 -> optimistic value takes effect immediately while async callback is pending
  (input1.props?.onChange as (ev: { target: { value: string } }) => void)({ target: { value: "75" } });
  assert.equal(eventStore.hasPendingEvent("n-1"), true);

  // Even if remote store still reports stale 20, rendered input displays 75 (zero snap-back)
  const v2 = renderSlider();
  const input2 = (v2.children[0] as MockVNode).children[0] as MockVNode;
  assert.equal(input2.props?.value, 75);

  // Sandbox commits normalized value 80 and resolves callback -> gate clears and reconciles cleanly
  store.apply([patchOp.setProp(1, "value", 80)], 1);
  resolveCallback();
  await Promise.resolve();
  await Promise.resolve();

  assert.equal(eventStore.hasPendingEvent("n-1"), false);
  const v3 = renderSlider();
  const input3 = (v3.children[0] as MockVNode).children[0] as MockVNode;
  assert.equal(input3.props?.value, 80);
});

test("G7 Web: VisibilityAwareWatchdog pauses while hidden and resumes with remaining budget", async () => {
  let now = 1000;
  const wd = new VisibilityAwareWatchdog(() => now);
  let fired = false;
  try {
    wd.schedule(60, () => {
      fired = true;
    });
    // Advance clock 20ms and pause (backgrounded)
    now += 20;
    wd.pauseAll();
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(fired, false, "Watchdog must not fire while paused/hidden");

    // Resume: remaining budget is ~40ms -> fires after resume
    wd.resumeAll();
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(fired, true, "Watchdog must fire after resuming with remaining budget");
  } finally {
    wd.dispose();
  }
});

test("G7 + G9 Web: WebProgramSessionController quarantines timed-out sessions and coalesces queued load/hostContext bursts", async () => {
  let mountCalls = 0;
  let updateGenCalls = 0;
  let updateHostCalls = 0;
  let releaseFirstMount!: () => void;
  const firstMountGate = new Promise<void>((r) => {
    releaseFirstMount = r;
  });

  const seenGenerations: number[] = [];
  const seenDefinitions: Array<Record<string, string> | undefined> = [];
  const seenThemes: string[] = [];

  const mockSandbox: WebSandboxHostContract = {
    async mount(_ctxId, code) {
      mountCalls += 1;
      if (code === "TIMEOUT_CODE") {
        return { ops: [], error: { code: "SANDBOX_TIMEOUT", message: "timed out" } };
      }
      await firstMountGate;
      return { ops: [patchOp.createElement(1, "text"), patchOp.moveNode(1, 0, 0)] };
    },
    async updateGeneration(_ctxId, generation, _code, definitions) {
      updateGenCalls += 1;
      seenGenerations.push(generation);
      seenDefinitions.push(definitions);
      return { ops: [] };
    },
    async updateComponentResults() {
      return { ops: [] };
    },
    async updateHostContext(_ctxId, hostContext) {
      updateHostCalls += 1;
      if (hostContext.theme) seenThemes.push(hostContext.theme);
      return { ops: [] };
    },
    async dispatchCallback() {
      return { ops: [] };
    },
    async exportProgramState() {
      return {};
    },
    async unmount() {},
    async prewarm() {},
  };

  // 1. Queue tail coalescing preserves definitions across superseded streaming frames
  const ctrl = new WebProgramSessionController("coalesce-1", mockSandbox);
  const makePayload = (
    programId: string,
    generation: number,
    code: string,
    definitions?: Record<string, string>
  ): UIProgramPayload => ({
    version: 1,
    programId,
    generation,
    code,
    ...(definitions ? { definitions } : {}),
    fallbackMarkdown: "fb",
  });

  const p1 = ctrl.load(makePayload("prog-a", 1, "gen1"));
  // Let gen1 enter mount() and block on firstMountGate before enqueuing streaming burst
  await Promise.resolve();
  // Enqueue 3 rapid streaming frames while gen1 mount is in flight
  const p2 = ctrl.load(makePayload("prog-a", 2, "gen2", { CardA: "return () => null;" }));
  const p3 = ctrl.load(makePayload("prog-a", 3, "gen3"));
  const p4 = ctrl.load(makePayload("prog-a", 4, "gen4"));

  // Enqueue 3 rapid hostContext flips while busy
  const h1 = ctrl.updateHostContext({ theme: "dark" });
  const h2 = ctrl.updateHostContext({ theme: "light" });
  const h3 = ctrl.updateHostContext({ theme: "dark" });

  releaseFirstMount();
  await Promise.all([p1, p2, p3, p4, h1, h2, h3]);

  assert.equal(mountCalls, 1);
  assert.equal(updateGenCalls, 1, "Intermediate queued streaming frames should coalesce to 1 call");
  assert.deepEqual(seenGenerations, [4]);
  assert.deepEqual(seenDefinitions, [{ CardA: "return () => null;" }]);
  assert.equal(updateHostCalls, 1, "Queued hostContext updates should coalesce to 1 call");
  assert.deepEqual(seenThemes, ["dark"]);

  // 2. Per-owner permanent quarantine after SANDBOX_TIMEOUT
  const badCtrl = new WebProgramSessionController("bad-1", mockSandbox);
  const failRes = await badCtrl.load(makePayload("prog-bad", 1, "TIMEOUT_CODE"));
  assert.equal(failRes.error?.code, "SANDBOX_TIMEOUT");
  assert.equal(badCtrl.isPermanentlyFailed, true);

  const callsBefore = mountCalls;
  const repeatRes = await badCtrl.load(makePayload("prog-bad", 2, "TIMEOUT_CODE"));
  assert.equal(repeatRes.error?.code, "SANDBOX_TIMEOUT");
  assert.equal(mountCalls, callsBefore, "Quarantined session must not re-invoke sandbox for same programId");

  // Switching to a new programId resets quarantine cleanly
  const newProgRes = await badCtrl.load(makePayload("prog-fresh", 1, "OK_CODE"));
  assert.equal(newProgRes.error, undefined);
  assert.equal(badCtrl.isPermanentlyFailed, false);

  // EmbeddedWebSandboxHost.prewarm resolves cleanly
  const embedded = new EmbeddedWebSandboxHost();
  await embedded.prewarm();
});

test("G8 Web: per-node ErrorBoundary + synchronous render isolation keeps sibling nodes alive and tracks failures", () => {
  const store = new VirtualNodeStore();
  store.apply(
    [
      patchOp.createElement(1, "icon"),
      patchOp.setProp(1, "name", "boom"),
      patchOp.moveNode(1, 0, 0),
      patchOp.createElement(2, "text"),
      patchOp.createText(3, "Healthy Sibling"),
      patchOp.moveNode(3, 2, 0),
      patchOp.moveNode(2, 0, 1),
    ],
    1
  );

  const tracker = new NodeFailureTracker();
  const captured: Array<{ nodeId: number; type: string }> = [];

  const tree = renderStoreToVNode<MockVNode>(store, mockH, {
    failureTracker: tracker,
    onNodeError: (rec) => captured.push({ nodeId: rec.nodeId, type: rec.type }),
    iconResolver: (name) => {
      if (name === "boom") throw new Error("Simulated icon renderer crash");
      return null;
    },
  });

  assert.equal(tracker.hasFailed(1), true);
  assert.deepEqual(captured, [{ nodeId: 1, type: "icon" }]);
  assert.ok(JSON.stringify(tree).includes("Healthy Sibling"), "Healthy sibling must survive single-node render error");

  // Verify createNodeErrorBoundary factory produces a compliant ErrorBoundary class with resetKey recovery
  class FakeComponent {
    props: Record<string, unknown>;
    state: Record<string, unknown> = {};
    constructor(props: Record<string, unknown>) {
      this.props = props;
    }
  }
  const Boundary = createNodeErrorBoundary(FakeComponent) as {
    new (props: Record<string, unknown>): {
      state: { failed: boolean; lastResetKey: number };
      componentDidCatch: (err: unknown) => void;
      render: () => unknown;
    };
    getDerivedStateFromError: () => { failed: boolean };
    getDerivedStateFromProps: (
      props: { resetKey: number },
      state: { failed: boolean; lastResetKey: number }
    ) => { failed?: boolean; lastResetKey?: number } | null;
  };
  const b = new Boundary({ nodeId: 9, nodeType: "card", resetKey: 1, failureTracker: tracker, children: "ok" });
  assert.equal(b.render(), "ok");
  b.state = { ...b.state, ...Boundary.getDerivedStateFromError() };
  b.componentDidCatch(new Error("boom"));
  assert.equal(b.render(), null);
  assert.equal(tracker.hasFailed(9), true);
  const resetPatch = Boundary.getDerivedStateFromProps({ resetKey: 2 }, b.state);
  assert.equal(resetPatch?.failed, false);
});

test("G10 Web: WebProgramSessionController.updateProgramState syncs and resets live mounted state without remounting", async () => {
  const ctrl = new WebProgramSessionController("g10-web-sync", new EmbeddedWebSandboxHost());
  const payload: UIProgramPayload = {
    version: 1,
    programId: "g10-web",
    generation: 1,
    code: `__iui.render(() => {
      const id = __iui.useId();
      const [count] = __iui.useState(5, { key: "count" });
      return __iui.jsx("text", null, "count=" + count + "|id=" + Boolean(id));
    });`,
    fallbackMarkdown: "fb",
  };

  const mounted = await ctrl.load(payload);
  assert.equal(mounted.error, undefined);
  assert.equal(ctrl.store.exportMarkdown(), "count=5|id=true");

  const updated = await ctrl.updateProgramState({ count: 42 });
  assert.equal(updated.error, undefined);
  assert.equal(ctrl.store.exportMarkdown(), "count=42|id=true");
  assert.deepEqual(await ctrl.exportProgramState(), { count: 42 });

  const reset = await ctrl.updateProgramState({});
  assert.equal(reset.error, undefined);
  assert.equal(ctrl.store.exportMarkdown(), "count=5|id=true");
  await ctrl.unmount();
});

test("Audit regressions Web: controller unmount/barrier/retention/requiredPrimitives, gate StrictMode, form recovery, and markdown currency+math", async () => {
  // 1. P0 #8 & P1 #18: Gate rejects undefined/{} and survives React StrictMode dispose + reuse
  const gate = new WebInteractionCapabilityGate();
  assert.equal(gate.captureFromEvent(undefined), null);
  assert.equal(gate.captureFromEvent({}), null);
  gate.dispose();
  const reusedCap = gate.captureFromEvent({ isTrusted: true });
  assert.ok(reusedCap, "Gate must remain usable after StrictMode dispose");
  assert.equal(gate.consume(reusedCap), true);
  gate.dispose();

  // 2. P0 #6, P0 #7, P1 #10, P1 #22: WebProgramSessionController unmount reset, cross-program barrier, definition retention, requiredPrimitives
  const events: string[] = [];
  let failOnce = true;
  let releaseGate!: () => void;
  const hold = new Promise<void>((r) => { releaseGate = r; });
  const mockHost: WebSandboxHostContract = {
    async mount(_ctxId, code, defs) {
      events.push(`mount:${code}:${Object.keys(defs ?? {}).join(",")}`);
      if (code === "HOLD_A") await hold;
      return { ops: [patchOp.createElement(1, "text"), patchOp.moveNode(1, 0, 0)] };
    },
    async updateGeneration(_ctxId, gen, _code, defs) {
      events.push(`update:${gen}:${Object.keys(defs ?? {}).join(",")}`);
      if (failOnce) {
        failOnce = false;
        return { ops: [], error: { code: "SANDBOX_RUNTIME_ERROR", message: "transient" } };
      }
      return { ops: [] };
    },
    async updateComponentResults(_ctxId, results) {
      events.push(`results:${Object.keys(results).join(",")}`);
      return { ops: [] };
    },
    async updateHostContext() { return { ops: [] }; },
    async dispatchCallback() { return { ops: [] }; },
    async exportProgramState() { return {}; },
    async unmount() { events.push("unmount"); },
    async prewarm() {},
  };

  const ctrl = new WebProgramSessionController("audit-web-ctrl", mockHost);

  // P1 #22: Unsupported primitive fails immediately without mounting
  const badPrim = await ctrl.load({
    version: 1,
    programId: "bad-prim",
    generation: 1,
    code: "BAD",
    requiredPrimitives: ["totally-unknown-tag"],
    fallbackMarkdown: "fb",
  });
  assert.equal(badPrim.error?.code, "UNSUPPORTED_PRIMITIVE");
  assert.equal(events.length, 0);

  // P0 #7: Barrier ordering keeps progA results before progB mount
  const loadA = ctrl.load({ version: 1, programId: "A", generation: 1, code: "HOLD_A", fallbackMarkdown: "a" });
  await Promise.resolve();
  const resA = ctrl.updateComponentResults({ r1: { status: "resolved", state: { v: 1 } } });
  const loadB = ctrl.load({ version: 1, programId: "B", generation: 1, code: "CODE_B", fallbackMarkdown: "b" });
  releaseGate();
  await Promise.all([loadA, resA, loadB]);
  assert.deepEqual(events, ["mount:HOLD_A:", "results:r1", "unmount", "mount:CODE_B:"]);

  // P1 #10: Failed streaming update retains deduplicated definitions for the next frame
  const failFrame = await ctrl.load({
    version: 1, programId: "B", generation: 2, code: "CODE_B2",
    definitions: { CompX: "return () => null;" }, fallbackMarkdown: "b",
  });
  assert.equal(failFrame.error?.code, "SANDBOX_RUNTIME_ERROR");
  const okFrame = await ctrl.load({
    version: 1, programId: "B", generation: 3, code: "CODE_B3", fallbackMarkdown: "b",
  });
  assert.equal(okFrame.error, undefined);
  assert.equal(events.at(-1), "update:3:CompX", "Retained definition from failed frame must be re-sent on next frame");

  // P0 #6: unmount() resets mountedProgramId/mountedGeneration/sentDefinitions so lower gen remounts cleanly
  await ctrl.unmount();
  const remount = await ctrl.load({
    version: 1, programId: "B", generation: 1, code: "CODE_B_FRESH",
    definitions: { CompX: "return () => null;" }, fallbackMarkdown: "b",
  });
  assert.equal(remount.error, undefined);
  assert.equal(events.at(-1), "mount:CODE_B_FRESH:CompX");

  // 3. P1 #10 & #13 & #15: Sync throw in form callback doesn't lock event store; date-picker wrapper stable; markdown currency + math
  const formStore = new VirtualNodeStore();
  formStore.apply([
    patchOp.createElement(1, "input"),
    patchOp.setProp(1, "value", "a"),
    patchOp.setProp(1, "onChange", { $cb: 10 }),
    patchOp.moveNode(1, 0, 0),
    patchOp.createElement(2, "date-picker"),
    patchOp.setProp(2, "value", ""),
    patchOp.setProp(2, "clearable", true),
    patchOp.moveNode(2, 0, 1),
    patchOp.createElement(3, "markdown"),
    patchOp.setProp(3, "children", "Price is $50 and $x+1$ plus $5 + $x=2$."),
    patchOp.moveNode(3, 0, 2),
  ], 1);
  const evStore = new WebControlEventStore();
  const tree = renderStoreToVNode<MockVNode>(formStore, mockH, {
    controlEventStore: evStore,
    onCallback: () => { throw new Error("sync-cb-boom"); },
  });
  const inputNode = tree.children[0] as MockVNode;
  assert.throws(() => (inputNode.props?.onChange as (ev: { target: { value: string } }) => void)({ target: { value: "b" } }), /sync-cb-boom/);
  assert.equal(evStore.hasPendingEvent("n-1"), false, "Sync throw in onCallback must release pending control gate");

  const datePickerNode = tree.children[1] as MockVNode;
  assert.equal(datePickerNode.tag, "div", "clearable date-picker must keep stable div wrapper even when empty");

  const mdJson = JSON.stringify(tree.children[2]);
  assert.ok(mdJson.includes("$50"), "Currency $50 must remain intact");
  assert.ok(mdJson.includes('"role":"math"') && mdJson.includes('"aria-label":"x+1"'), "Inline math $x+1$ after currency must render as math");
  assert.ok(mdJson.includes('"aria-label":"x=2"'), "Inline math $x=2$ after $5 + must render as math");

  // 4. WebProgramSessionController enabledExtendedPrimitives parity with Swift ProgramSessionController
  const restrictedEvents: string[] = [];
  const restrictedHost: WebSandboxHostContract = {
    async mount(_ctxId, code) {
      restrictedEvents.push(`mount:${code}`);
      return { ops: [patchOp.createElement(1, "text"), patchOp.moveNode(1, 0, 0)] };
    },
    async updateGeneration() { return { ops: [] }; },
    async updateComponentResults() { return { ops: [] }; },
    async updateHostContext() { return { ops: [] }; },
    async dispatchCallback() { return { ops: [] }; },
    async exportProgramState() { return {}; },
    async unmount() { restrictedEvents.push("unmount"); },
  };
  const noMapCtrl = new WebProgramSessionController("no-map-ctrl", restrictedHost, {
    enabledExtendedPrimitives: new Set(["chart", "svg", "math"]),
  });
  const missingMap = await noMapCtrl.load({
    version: 1,
    programId: "needs-map",
    generation: 1,
    code: "MAP_CODE",
    requiredPrimitives: ["map"],
    fallbackMarkdown: "map fb",
  });
  assert.equal(missingMap.error?.code, "MISSING_CAPABILITY");
  assert.match(missingMap.error?.message ?? "", /\bmap\b/);
  assert.equal(restrictedEvents.length, 0);

  const okChart = await noMapCtrl.load({
    version: 1,
    programId: "needs-chart",
    generation: 1,
    code: "CHART_CODE",
    requiredPrimitives: ["card", "chart"],
    fallbackMarkdown: "chart fb",
  });
  assert.equal(okChart.error, undefined);
  assert.deepEqual(restrictedEvents, ["mount:CHART_CODE"]);
});
