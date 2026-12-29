import test from "node:test";
import assert from "node:assert/strict";
import { PRIMITIVES, VirtualNodeStore, type PatchOp } from "@intelligent-ui/protocol";
import { compileMdx } from "@intelligent-ui/compiler";
import {
  COMPACT_WEB_SPACING,
  DEFAULT_WEB_THEME_TOKENS,
  EmbeddedWebSandboxHost,
  RELAXED_WEB_SPACING,
  STANDARD_WEB_SPACING,
  WEB_SUPPORTED_PRIMITIVES,
  WebProgramSessionController,
  renderStoreToHtml,
  renderStoreToVNode,
  resolvedBodyLineHeight,
  resolveVerticalSpacing,
  withWebSpacing,
} from "../dist-ts/index.js";

test("@intelligent-ui/web renders all 33 primitives safely through unified sandbox and reactive callbacks", async () => {
  assert.equal(WEB_SUPPORTED_PRIMITIVES.length, 33);
  assert.deepEqual([...WEB_SUPPORTED_PRIMITIVES].sort(), PRIMITIVES.map((p) => p.tag).sort());

  // Render every single one of the 33 primitives into safe HTML5
  const store = new VirtualNodeStore();
  const ops: PatchOp[] = [[1, 1, "col"], [4, 1, 0, 0]];
  let nextId = 2;
  for (let i = 0; i < PRIMITIVES.length; i++) {
    const id = nextId++;
    ops.push([1, id, PRIMITIVES[i]!.tag], [4, id, 1, i]);
  }
  store.apply(ops, 1);
  const html = renderStoreToHtml(store);
  assert.ok(html.includes('data-iui="card"'));
  assert.ok(html.includes('data-iui="button"'));
  assert.ok(html.includes('data-iui="svg"'));
  assert.ok(html.includes('data-iui="map"'));
  assert.ok(html.includes('data-iui="math"'));
  assert.ok(html.includes('data-iui="timeline"'));

  // Declarative button action dispatches cleanly on Web (open_url via trusted host macro)
  const { payload } = compileMdx(
    '<TeaCard />',
    {
      programId: "web-static-1",
      fallbackMarkdown: "Tea House",
      composites: {
        TeaCard: {
          source: '() => <Card variant="default"><Title level={3}>Tea House</Title><Button label="Open" action={{ type: "open_url", payload: { url: "/api/redir/tea" } }} /></Card>',
        },
      },
    }
  );
  assert.ok(payload.code.length > 0);
  const ctrl = new WebProgramSessionController("web-static-1");
  await ctrl.load(payload);

  const actions: unknown[] = [];
  const handlers: Array<() => void> = [];
  renderStoreToVNode(
    ctrl.store,
    (tag, props, ...children) => {
      if (tag === "button" && typeof props?.onClick === "function") {
        handlers.push(props.onClick as () => void);
      }
      return { tag, props, children };
    },
    { onAction: (a) => actions.push(a) }
  );
  assert.equal(handlers.length, 1);
  handlers[0]!();
  assert.deepEqual(actions, [{ type: "open_url", payload: { url: "/api/redir/tea" } }]);

  // Clicking an <Image> dispatches standard open_image_lightbox via onAction (or calls onImagePreview if provided)
  const imgStore = new VirtualNodeStore();
  imgStore.apply(
    [
      [1, 1, "image"],
      [5, 1, "src", "https://cdn.example.com/kyoto.jpg"],
      [5, 1, "alt", "Kyoto Garden"],
      [4, 1, 0, 0],
    ],
    1
  );
  const lightboxActions: unknown[] = [];
  let imgClick: (() => void) | undefined;
  renderStoreToVNode(
    imgStore,
    (tag, props, ...children) => {
      if (tag === "img" && typeof props?.onClick === "function") {
        imgClick = props.onClick as () => void;
      }
      return { tag, props, children };
    },
    { onAction: (a) => lightboxActions.push(a) }
  );
  imgClick?.();
  assert.deepEqual(lightboxActions, [
    { type: "open_image_lightbox", payload: { src: "https://cdn.example.com/kyoto.jpg", alt: "Kyoto Garden" } },
  ]);
  const previewCalls: Array<[string, string]> = [];
  let imgPreviewClick: (() => void) | undefined;
  renderStoreToVNode(
    imgStore,
    (tag, props, ...children) => {
      if (tag === "img" && typeof props?.onClick === "function") {
        imgPreviewClick = props.onClick as () => void;
      }
      return { tag, props, children };
    },
    {
      onImagePreview: (url, alt) => previewCalls.push([url, alt]),
      onAction: (a) => lightboxActions.push(a),
    }
  );
  imgPreviewClick?.();
  assert.deepEqual(previewCalls, [["https://cdn.example.com/kyoto.jpg", "Kyoto Garden"]]);
  assert.equal(lightboxActions.length, 1, "Explicit onImagePreview must not double-emit open_image_lightbox");

  // Interactive signal program runs through WebProgramSessionController
  const { payload: interactive } = compileMdx(
    'export const n = signal(1);\n<Card><Text>{"Val " + n.value}</Text><Button label="Inc" onClick={() => n.set(n.value + 1)} /></Card>',
    { programId: "web-int-1", fallbackMarkdown: "Val 1" }
  );
  assert.ok(interactive.code.length > 0);
  const ctrl2 = new WebProgramSessionController("web-int-1");
  await ctrl2.load(interactive);
  assert.match(renderStoreToHtml(ctrl2.store), /Val 1/);
  const btn = ctrl2.store.findElementsByType("button")[0]!;
  const cbId = (btn.props.onClick as { $cb: number }).$cb;
  await ctrl2.dispatchCallback(cbId, []);
  assert.match(renderStoreToHtml(ctrl2.store), /Val 2/);
  const snapshot = await ctrl2.exportStateSnapshot();
  assert.deepEqual(snapshot, { "mdx-signals": { n: 2 } });
  await ctrl2.unmount();

  // Horizontal stacked bar chart, scatter plot, and Table/Chart expand toggles render cleanly on Web
  const { payload: vizPayload } = compileMdx(
    `<Col>
      <Chart xAxis="region" orientation="horizontal" stacked={true} data={[{ region: "APAC", a: 40, b: 25 }]} series={[{ type: "bar", dataKey: "a", label: "Core" }, { type: "bar", dataKey: "b", label: "Cloud" }]} />
      <Chart xAxis="x" data={[{ x: 10, y: 90 }, { x: 20, y: 75 }]} series={[{ type: "scatter", dataKey: "y", label: "Latency" }]} />
      <Table columns={[{ key: "k", label: "Item" }]} rows={[{ k: "Row 1" }]} />
    </Col>`,
    { programId: "web-viz", fallbackMarkdown: "Viz" }
  );
  const vizCtrl = new WebProgramSessionController("web-viz");
  await vizCtrl.load(vizPayload);
  const vizHtml = renderStoreToHtml(vizCtrl.store);
  assert.ok(vizHtml.includes('data-orientation="horizontal"'));
  assert.ok(vizHtml.includes('data-stacked="true"'));
  assert.ok(vizHtml.includes('data-series-types="scatter"'));
  assert.ok(!vizHtml.includes('data-iui-expand="chart"'));
  assert.ok(!vizHtml.includes('data-iui-expand="table"'));

  // Scrollable row macro-only prop renders cleanly on Web
  const { payload: weatherMiniPayload } = compileMdx(`<StripDemo />`, {
    programId: "web-weather-mini",
    fallbackMarkdown: "Weather",
    composites: {
      StripDemo: {
        source: `() => (
          <Row scrollable={true}>
            <Col align="center" surface="subtle" radius="lg"><Text>12/28</Text></Col>
            <Col align="center"><Text>12/29</Text></Col>
          </Row>
        )`,
      },
    },
  });
  const weatherMiniCtrl = new WebProgramSessionController("web-weather-mini");
  await weatherMiniCtrl.load(weatherMiniPayload);
  const weatherMiniHtml = renderStoreToHtml(weatherMiniCtrl.store);
  assert.ok(weatherMiniHtml.includes('data-scrollable="true"'));

  // Orthogonal macro-only primitive props compile cleanly inside a host macro and render on Web
  const { payload: orthogonalPayload } = compileMdx(
    '<ActionRow title="Step 1" cta="Continue" />',
    {
      programId: "web-orthogonal-props",
      fallbackMarkdown: "Step 1",
      composites: {
        ActionRow: {
          source: `(props) => (
            <Row align="stretch">
              <Image src="https://example.com/a.jpg" alt="Thumb" size="thumb" aspectRatio={0.67} radius="md" />
              <Col grow={true} justify="between">
                <Row grow={true} align="center"><Icon name="circle" size="xs" /><Text>{String(props.title)}</Text></Row>
                <Button variant="ghost" block={true} iconEnd="arrow-right" label={String(props.cta)} action={{ type: "continue_conversation", payload: { message: String(props.cta) } }} />
              </Col>
              <Divider orientation="vertical" />
            </Row>
          )`,
        },
      },
    }
  );
  const orthoCtrl = new WebProgramSessionController("web-orthogonal-props");
  await orthoCtrl.load(orthogonalPayload);
  const orthoHtml = renderStoreToHtml(orthoCtrl.store);
  assert.ok(orthoHtml.includes('data-variant="ghost"'));
  assert.ok(orthoHtml.includes('data-icon-end="arrow-right"'));
  assert.ok(orthoHtml.includes('data-size="thumb"'));
  assert.ok(orthoHtml.includes('data-size="xs"'));
  assert.ok(orthoHtml.includes("flex:1 1 0%"));
  assert.ok(orthoHtml.includes("align-items:stretch"));
  assert.ok(orthoHtml.includes("justify-content:space-between"));

  // Theme-owned 5-step spacing presets control Web spacing, card padding, and line-height
  assert.equal(resolveVerticalSpacing("text", "card", false, COMPACT_WEB_SPACING), 18);
  assert.equal(resolveVerticalSpacing("text", "card", false, STANDARD_WEB_SPACING), 24);
  assert.equal(resolveVerticalSpacing("text", "card", false, RELAXED_WEB_SPACING), 28);
  assert.equal(resolvedBodyLineHeight(withWebSpacing(DEFAULT_WEB_THEME_TOKENS, COMPACT_WEB_SPACING)), 1.38);
  assert.equal(resolvedBodyLineHeight(DEFAULT_WEB_THEME_TOKENS), 1.56);
  assert.equal(resolvedBodyLineHeight(withWebSpacing(DEFAULT_WEB_THEME_TOKENS, RELAXED_WEB_SPACING)), 1.75);

  const { payload: densityPayload } = compileMdx(
    '<Col><Text>Intro</Text><Card variant="default"><Text>Inside</Text></Card></Col>',
    { programId: "web-density", fallbackMarkdown: "Intro" }
  );
  const densityCtrl = new WebProgramSessionController("web-density");
  await densityCtrl.load(densityPayload);
  const compactHtml = renderStoreToHtml(densityCtrl.store, {
    tokens: withWebSpacing(DEFAULT_WEB_THEME_TOKENS, COMPACT_WEB_SPACING),
  });
  const relaxedHtml = renderStoreToHtml(densityCtrl.store, {
    tokens: withWebSpacing(DEFAULT_WEB_THEME_TOKENS, RELAXED_WEB_SPACING),
  });
  assert.notEqual(compactHtml, relaxedHtml);
  const { payload: ptPayload } = compileMdx(
    `<Col>
      <Timeline title="Schedule" items={[{ time: "09:00", title: "Kickoff", tags: ["30m"] }]} />
    </Col>`,
    { programId: "web-timeline", fallbackMarkdown: "Timeline" }
  );
  const ptCtrl = new WebProgramSessionController("web-timeline");
  await ptCtrl.load(ptPayload);
  const ptHtml = renderStoreToHtml(ptCtrl.store);
  assert.ok(ptHtml.includes('data-iui="timeline"') && ptHtml.includes("Kickoff") && ptHtml.includes("09:00"));
});

test("P0-4 & P1-12: Web SVG/HTML XSS sanitization, CSS injection guard, protocol-relative URL block, and session auto-remount", async () => {
  // P0-4 & P1-12: SVG elements array + JSX children strip dangerous attrs, url(...), and invalid attr names
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "col"],
      [1, 2, "svg"],
      [5, 2, "viewBox", "0 0 40 40"],
      [
        5,
        2,
        "elements",
        [
          {
            tag: "rect",
            x: 0,
            y: 0,
            width: 20,
            height: 20,
            fill: "url(https://evil.example/x)",
            stroke: "#111111",
            ONMOUSEOVER: "alert(1)",
            "x=1 onfocus": "alert(1)",
            dangerouslySetInnerHTML: { __html: "<img src=x onerror=alert(1)>" },
          },
        ],
      ],
      [1, 3, "chart"],
      [5, 3, "xAxis", "k"],
      [5, 3, "data", [{ k: "A", v: 10 }]],
      [5, 3, "series", [{ type: "bar", dataKey: "v", color: "red;background:url(https://evil.example/a)" }]],
      [1, 4, "table"],
      [5, 4, "columns", [{ key: "k", label: "K", align: "left;color:red" }]],
      [5, 4, "rows", [{ k: "1" }]],
      [1, 5, "image"],
      [5, 5, "src", "//evil.example/img.png"],
      [5, 5, "alt", "Blocked"],
      [1, 6, "image"],
      [5, 6, "src", "/\\evil.example/img.png"],
      [5, 6, "alt", "BlockedSlash"],
      [1, 7, "button"],
      [5, 7, "label", "BadLink"],
      [5, 7, "action", { type: "open_url", payload: { url: "javascript:alert(1)" } }],
      [4, 2, 1, 0],
      [4, 3, 1, 1],
      [4, 4, 1, 2],
      [4, 5, 1, 3],
      [4, 6, 1, 4],
      [4, 7, 1, 5],
      [4, 1, 0, 0],
    ],
    1
  );

  // Verify VNode props never carry dangerouslySetInnerHTML or ONMOUSEOVER
  let sawUnsafeVNodeProp = false;
  const dispatchedActions: unknown[] = [];
  const clickHandlers: Array<() => void> = [];
  renderStoreToVNode(
    store,
    (tag, props, ...children) => {
      if (props) {
        for (const k of Object.keys(props)) {
          if (k === "dangerouslySetInnerHTML" || k === "ONMOUSEOVER" || k.includes("onfocus")) {
            sawUnsafeVNodeProp = true;
          }
        }
        if (tag === "button" && typeof props.onClick === "function") {
          clickHandlers.push(props.onClick as () => void);
        }
      }
      return { tag, props, children };
    },
    { onAction: (a) => dispatchedActions.push(a) }
  );
  assert.equal(sawUnsafeVNodeProp, false);
  for (const fn of clickHandlers) fn();
  assert.deepEqual(dispatchedActions, [], "javascript: declarative action must never dispatch");

  const html = renderStoreToHtml(store);
  assert.ok(!html.toLowerCase().includes("onmouseover"));
  assert.ok(!html.toLowerCase().includes("onfocus"));
  assert.ok(!html.toLowerCase().includes("onerror"));
  assert.ok(!html.includes("evil.example"));
  assert.ok(!html.includes("color:red"));
  assert.ok(html.includes('stroke="#111111"'));

  // P1-12: WebProgramSessionController auto-remounts transparently after CONTEXT_NOT_FOUND (LRU eviction)
  const { payload } = compileMdx(
    `const n = signal(1, "n");\n<Col><Text>{"V=" + n.value}</Text><Button label="Inc" onClick={() => n.set(n.value + 1)} /></Col>`,
    { programId: "web-remount-test", fallbackMarkdown: "V=1" }
  );
  const remountHost = new EmbeddedWebSandboxHost();
  const ctrl = new WebProgramSessionController("web-remount-test", remountHost);
  await ctrl.load(payload);
  await ctrl.unmount(); // Explicit unmount marks controller unmounted
  assert.equal(ctrl.isMounted, false);
  // Load again and simulate external eviction directly on the host
  await ctrl.load(payload);
  const btn = ctrl.store.findElementsByType("button")[0]!;
  const cbId = (btn.props.onClick as { $cb: number }).$cb;
  await ctrl.dispatchCallback(cbId, []);
  assert.match(renderStoreToHtml(ctrl.store), /V=2/);
  // Force-evict host context while controller remains logically mounted -> next dispatch auto-remounts & preserves V=2!
  await remountHost.unmount("web-remount-test");
  await ctrl.dispatchCallback(cbId, []);
  assert.match(renderStoreToHtml(ctrl.store), /V=3/);
  await ctrl.unmount();

  // MessageBreak: 1 payload + 1 sandbox sharing state/callbacks across multiple host-wrapped segments
  const { payload: multiBubblePayload } = compileMdx(
    `const chosen = signal("A");

推荐以下两家酒店。

<message_break/>

<Row>
  <Button label="选 A" onClick={() => chosen.set("A")} />
  <Button label="选 B" onClick={() => chosen.set("B")} />
</Row>

<MessageBreak />

<Text>{"当前选择：" + chosen.value}</Text>`,
    { programId: "web-msg-break", fallbackMarkdown: "hotels" }
  );
  const mbCtrl = new WebProgramSessionController("web-msg-break");
  await mbCtrl.load(multiBubblePayload);
  const segs = mbCtrl.store.getMessageSegments();
  assert.equal(segs.length, 3);
  assert.ok(renderStoreToHtml(mbCtrl.store, { nodeIds: segs[0]!.nodeIds }).includes("推荐以下两家酒店"));
  assert.ok(renderStoreToHtml(mbCtrl.store, { nodeIds: segs[2]!.nodeIds }).includes("当前选择：A"));

  // Trigger button inside segment 1 -> updates text inside segment 2 via the SAME sandbox
  const buttons = mbCtrl.store.findElementsByType("button");
  const pickBCb = (buttons[1]!.props.onClick as { $cb: number }).$cb;
  await mbCtrl.dispatchCallback(pickBCb, []);
  assert.ok(renderStoreToHtml(mbCtrl.store, { nodeIds: mbCtrl.store.getMessageSegments()[2]!.nodeIds }).includes("当前选择：B"));
  await mbCtrl.unmount();

  // Data separation on WebProgramSessionController: Gen 2 omits constants & LRU eviction remounts with cached lastConstants
  const sepWebHost = new EmbeddedWebSandboxHost();
  const sepCtrl = new WebProgramSessionController("web-data-sep", sepWebHost);
  const { payload: w1 } = compileMdx(`<Text>{String(constants.label)}</Text>`, {
    programId: "web-data-sep",
    generation: 1,
    constants: { label: "BoundOnce" },
    fallbackMarkdown: "BoundOnce",
  });
  await sepCtrl.load(w1);
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("BoundOnce"));
  const { payload: w2Raw } = compileMdx(`<Text>{"Stream:" + String(constants.label)}</Text>`, {
    programId: "web-data-sep",
    generation: 2,
    streaming: true,
    fallbackMarkdown: "Stream",
  });
  assert.equal(w2Raw.constants, undefined);
  await sepCtrl.load(w2Raw);
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("Stream:BoundOnce"));
  await sepWebHost.unmount("web-data-sep");
  await sepCtrl.updateHostContext({ theme: "dark" });
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("Stream:BoundOnce"));
  await sepCtrl.unmount();
});
