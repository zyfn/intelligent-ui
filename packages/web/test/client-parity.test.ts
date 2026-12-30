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
