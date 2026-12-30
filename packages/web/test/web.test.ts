import test from "node:test";
import assert from "node:assert/strict";
import { PRIMITIVES, VirtualNodeStore, type PatchOp } from "@intelligent-ui/protocol";
import { compileMdx, defineComponent } from "@intelligent-ui/compiler";
import { createHydratingPrimitiveWrappers } from "../../../examples/shared/components/index.mjs";
import {
  COMPACT_WEB_SPACING,
  DEFAULT_WEB_THEME_TOKENS,
  EmbeddedWebSandboxHost,
  RELAXED_WEB_SPACING,
  STANDARD_WEB_SPACING,
  WEB_ICON_NAMES,
  WEB_SUPPORTED_PRIMITIVES,
  WebProgramSessionController,
  parseMathLatex,
  renderStoreToHtml,
  renderStoreToVNode,
  resolvedBodyLineHeight,
  resolveVerticalSpacing,
  withWebSpacing,
} from "../dist-ts/index.js";

test("@intelligent-ui/web renders all 32 primitives safely through unified sandbox and reactive callbacks", async () => {
  assert.equal(WEB_SUPPORTED_PRIMITIVES.length, 32);
  assert.deepEqual([...WEB_SUPPORTED_PRIMITIVES].sort(), PRIMITIVES.map((p) => p.tag).sort());

  // Render every single one of the 32 primitives into safe HTML5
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
  assert.ok(html.includes('data-iui="segmented-control"'));
  assert.ok(html.includes('data-iui="svg"'));
  assert.ok(html.includes('data-iui="map"'));
  assert.ok(html.includes('data-iui="math"'));

  // Button onClick + useAction() dispatches cleanly on Web (open_url via trusted host component)
  const { payload } = compileMdx(
    '<TeaCard />',
    {
      programId: "web-static-1",
      fallbackMarkdown: "Tea House",
      components: {
        TeaCard: {
          source: '() => { const send = useAction(); return <Card variant="default"><Title level={3}>Tea House</Title><Button label="Open" onClick={() => send({ type: "open_url", payload: { url: "/api/redir/tea" } })} /></Card>; }',
        },
      },
    }
  );
  assert.ok(payload.code.length > 0);
  const ctrl = new WebProgramSessionController("web-static-1");
  await ctrl.load(payload);

  const actions: unknown[] = [];
  const callbacks: number[] = [];
  const handlers: Array<() => void> = [];
  renderStoreToVNode(
    ctrl.store,
    (tag, props, ...children) => {
      if (tag === "button" && typeof props?.onClick === "function") {
        handlers.push(props.onClick as () => void);
      }
      return { tag, props, children };
    },
    { onCallback: (cb) => callbacks.push(cb) }
  );
  assert.equal(handlers.length, 1);
  handlers[0]!();
  assert.equal(callbacks.length, 1);
  const clickRes = await ctrl.dispatchCallback(callbacks[0]!, []);
  actions.push(...(clickRes.emittedActions ?? []));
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

  // Interactive React useState program runs through WebProgramSessionController
  const { payload: interactive } = compileMdx(
    'const [n, setN] = useState(1);\n<Card><Text>{"Val " + n}</Text><Button label="Inc" onClick={() => setN(v => v + 1)} /></Card>',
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
  const snapshot = await ctrl2.exportProgramState();
  assert.deepEqual(snapshot, { n: 2 });
  await ctrl2.unmount();

  // Horizontal stacked bar chart, scatter plot, and Table/Chart expand toggles render cleanly on Web
  const { payload: vizPayload } = compileMdx(
    `<Col>
      <Chart xAxis="region" layout="horizontal" stacked={true} data={[{ region: "APAC", a: 40, b: 25 }]} series={[{ type: "bar", dataKey: "a", label: "Core" }, { type: "bar", dataKey: "b", label: "Cloud" }]} />
      <Chart xAxis="x" data={[{ x: 10, y: 90 }, { x: 20, y: 75 }]} series={[{ type: "scatter", dataKey: "y", label: "Latency" }]} />
      <Table columns={[{ key: "k", label: "Item" }]} rows={[{ k: "Row 1" }]} />
    </Col>`,
    { programId: "web-viz", fallbackMarkdown: "Viz" }
  );
  const vizCtrl = new WebProgramSessionController("web-viz");
  await vizCtrl.load(vizPayload);
  const vizHtml = renderStoreToHtml(vizCtrl.store);
  assert.ok(vizHtml.includes('data-layout="horizontal"'));
  assert.ok(vizHtml.includes('data-stacked="true"'));
  assert.ok(vizHtml.includes('data-series-types="scatter"'));
  assert.ok(!vizHtml.includes('data-iui-expand="chart"'));
  assert.ok(!vizHtml.includes('data-iui-expand="table"'));

  // Scrollable row internal prop renders cleanly on Web
  const { payload: weatherMiniPayload } = compileMdx(`<StripDemo />`, {
    programId: "web-weather-mini",
    fallbackMarkdown: "Weather",
    components: {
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

  // Internal primitive layout props compile cleanly inside a host component and render on Web
  const { payload: orthogonalPayload } = compileMdx(
    '<ActionRow title="Step 1" cta="Continue" />',
    {
      programId: "web-orthogonal-props",
      fallbackMarkdown: "Step 1",
      components: {
        ActionRow: {
          source: `(props) => {
            const send = useAction();
            return (
              <Row align="stretch">
                <Image src="https://example.com/a.jpg" alt="Thumb" size="thumb" aspectRatio={0.67} radius="md" />
                <Col grow={true} justify="between">
                  <Row grow={true} align="center"><Icon name="circle" size="xs" /><Text>{String(props.title)}</Text></Row>
                  <Button variant="ghost" block={true} onClick={() => send({ type: "issue_new_turn", payload: { message: String(props.cta) } })}>{String(props.cta)}<Spacer /><Icon name="arrow-right" size="sm" color="tertiary" /></Button>
                </Col>
                <Divider orientation="vertical" />
              </Row>
            );
          }`,
        },
      },
    }
  );
  const orthoCtrl = new WebProgramSessionController("web-orthogonal-props");
  await orthoCtrl.load(orthogonalPayload);
  const orthoHtml = renderStoreToHtml(orthoCtrl.store);
  assert.ok(orthoHtml.includes('data-variant="ghost"'));
  assert.ok(orthoHtml.includes('data-icon="arrow-right"'));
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
});

test("P0-4 & P1-12: Web SVG/HTML XSS sanitization, CSS injection guard, protocol-relative URL block, and session auto-remount", async () => {
  // P0-4 & P1-12: SVG JSX children strip dangerous attrs, url(...), and invalid attr names
  const store = new VirtualNodeStore();
  store.apply(
    [
      [1, 1, "col"],
      [1, 2, "svg"],
      [5, 2, "viewBox", "0 0 40 40"],
      [1, 20, "rect"],
      [5, 20, "x", 0],
      [5, 20, "y", 0],
      [5, 20, "width", 20],
      [5, 20, "height", 20],
      [5, 20, "fill", "url(https://evil.example/x)"],
      [5, 20, "stroke", "#111111"],
      [5, 20, "ONMOUSEOVER", "alert(1)"],
      [5, 20, "x=1 onfocus", "alert(1)"],
      [5, 20, "dangerouslySetInnerHTML", { __html: "<img src=x onerror=alert(1)>" }],
      [4, 20, 2, 0],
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
      [4, 2, 1, 0],
      [4, 3, 1, 1],
      [4, 4, 1, 2],
      [4, 5, 1, 3],
      [4, 6, 1, 4],
      [4, 1, 0, 0],
    ],
    1
  );

  // Verify VNode props never carry dangerouslySetInnerHTML or ONMOUSEOVER
  let sawUnsafeVNodeProp = false;
  renderStoreToVNode(
    store,
    (tag, props, ...children) => {
      if (props) {
        for (const k of Object.keys(props)) {
          if (k === "dangerouslySetInnerHTML" || k === "ONMOUSEOVER" || k.includes("onfocus")) {
            sawUnsafeVNodeProp = true;
          }
        }
      }
      return { tag, props, children };
    }
  );
  assert.equal(sawUnsafeVNodeProp, false);

  const html = renderStoreToHtml(store);
  assert.ok(!html.toLowerCase().includes("onmouseover"));
  assert.ok(!html.toLowerCase().includes("onfocus"));
  assert.ok(!html.toLowerCase().includes("onerror"));
  assert.ok(!html.includes("evil.example"));
  assert.ok(!html.includes("color:red"));
  assert.ok(html.includes('stroke="#111111"'));

  // P1-12: WebProgramSessionController auto-remounts transparently after CONTEXT_NOT_FOUND (LRU eviction)
  const { payload } = compileMdx(
    `const [n, setN] = useState(1);\n<Col><Text>{"V=" + n}</Text><Button label="Inc" onClick={() => setN(v => v + 1)} /></Col>`,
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
    `const [chosen, setChosen] = useState("A");

推荐以下两家酒店。

<message_break/>

<Row>
  <Button label="选 A" onClick={() => setChosen("A")} />
  <Button label="选 B" onClick={() => setChosen("B")} />
</Row>

<MessageBreak />

<Text>{"当前选择：" + chosen}</Text>`,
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

  // Data separation & deduplicated definitions on WebProgramSessionController:
  // Gen 2 omits definitions & componentResults, and LRU eviction remounts cleanly from cached maps
  const sepWebHost = new EmbeddedWebSandboxHost();
  const sepCtrl = new WebProgramSessionController("web-data-sep", sepWebHost);
  const { payload: w1 } = compileMdx(`<LabelCard id="e1" />`, {
    programId: "web-data-sep",
    generation: 1,
    components: {
      LabelCard: {
        props: { id: { type: "string", required: true } },
        source: `(props) => {
          const r = useComponentResult(props.id);
          return r.status === "resolved" ? <Text>{String(r.state.label)}</Text> : null;
        }`,
      },
    },
    componentResults: {
      e1: { status: "resolved", state: { label: "BoundOnce" } },
    },
    fallbackMarkdown: "BoundOnce",
  });
  assert.ok(w1.definitions?.LabelCard);
  await sepCtrl.load(w1);
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("BoundOnce"));
  const { payload: w2Raw } = compileMdx(`<Col><Text>Stream:</Text><LabelCard id="e1" /></Col>`, {
    programId: "web-data-sep",
    generation: 2,
    components: {
      LabelCard: {
        props: { id: { type: "string", required: true } },
        source: `(props) => {
          const r = useComponentResult(props.id);
          return r.status === "resolved" ? <Text>{String(r.state.label)}</Text> : null;
        }`,
      },
    },
    streaming: true,
    fallbackMarkdown: "Stream",
  });
  const w2WithoutDefs = { ...w2Raw, definitions: undefined, componentResults: undefined };
  await sepCtrl.load(w2WithoutDefs);
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("Stream:") && renderStoreToHtml(sepCtrl.store).includes("BoundOnce"));
  await sepWebHost.unmount("web-data-sep");
  await sepCtrl.updateHostContext({ theme: "dark" });
  assert.ok(renderStoreToHtml(sepCtrl.store).includes("BoundOnce"));
  await sepCtrl.unmount();
});

test("Production Web Icon (full Lucide library), LaTeX Math typesetter, Vector Map + onMarkerClick, and Loading skeleton sizing", async () => {
  // 1. Full open-source Lucide library (2,200+ icons + aliases) renders real <svg viewBox="0 0 24 24">
  assert.ok(WEB_ICON_NAMES.length > 2000, `Expected >2000 Lucide icons, got ${WEB_ICON_NAMES.length}`);
  const iconStore = new VirtualNodeStore();
  iconStore.apply(
    [
      [1, 1, "row"],
      [1, 2, "icon"],
      [5, 2, "name", "utensils"],
      [5, 2, "size", "lg"],
      [1, 3, "icon"],
      [5, 3, "name", "sun"],
      [1, 4, "button"],
      [1, 40, "icon"],
      [5, 40, "name", "coffee"],
      [2, 41, "Reserve"],
      [1, 42, "icon"],
      [5, 42, "name", "arrow-right"],
      [4, 40, 4, 0],
      [4, 41, 4, 1],
      [4, 42, 4, 2],
      [1, 5, "icon"],
      [5, 5, "name", "warning"],
      [1, 6, "icon"],
      [5, 6, "name", "not-a-real-icon-xyz"],
      [4, 2, 1, 0],
      [4, 3, 1, 1],
      [4, 4, 1, 2],
      [4, 5, 1, 3],
      [4, 6, 1, 4],
      [4, 1, 0, 0],
    ],
    1
  );
  const iconHtml = renderStoreToHtml(iconStore);
  assert.ok(iconHtml.includes('viewBox="0 0 24 24"'));
  assert.ok(iconHtml.includes('stroke-width="1.9"') || iconHtml.includes('stroke-width="2.1"'));
  assert.ok(iconHtml.includes('data-icon="utensils"'));
  assert.ok(iconHtml.includes('data-icon="warning"') && !iconHtml.includes('data-icon="warning" aria-hidden="true" style="display:none"'));
  assert.ok(iconHtml.includes("#F59E0B"), "Weather sun icon should use warm amber accent");
  assert.ok(iconHtml.includes('data-icon="coffee"') && iconHtml.includes('data-icon="arrow-right"'));
  assert.ok(iconHtml.includes('data-icon="not-a-real-icon-xyz" aria-hidden="true" style="display:none"'));
  assert.ok(!iconHtml.includes(">•<"), "Lucide icons must render real SVG paths, never bullet placeholders");

  // Verify broad Lucide coverage beyond legacy 55 + collision/alias safety
  for (const name of [
    "bed", "wifi", "ticket", "camera", "shopping-bag", "credit-card", "umbrella",
    "close", "cloud-bolt", "location", "more", "refresh", "train",
    "arrow-down-0-1", "arrow-down-01", "axis-3d", "letter-s", "letters", "bike",
  ]) {
    const s = new VirtualNodeStore();
    s.apply([[1, 1, "icon"], [5, 1, "name", name], [4, 1, 0, 0]], 1);
    const h = renderStoreToHtml(s);
    assert.ok(h.includes('viewBox="0 0 24 24"'), `Expected Lucide SVG for "${name}", got: ${h}`);
  }

  // 2. LaTeX Math parser & typesetter renders fractions, roots, superscripts, and Greek symbols safely
  const parsed = parseMathLatex("\\frac{a^2 + b^2}{\\sqrt{\\pi}}");
  assert.equal(parsed.kind, "frac");
  const { payload: mathPayload } = compileMdx(
    '<Col><Math value="\\frac{a^2 + b^2}{\\sqrt{\\pi}}" block={true} /><Math value="E = mc^2" block={false} /></Col>',
    { programId: "web-math-prod", fallbackMarkdown: "Math" }
  );
  const mathCtrl = new WebProgramSessionController("web-math-prod");
  await mathCtrl.load(mathPayload);
  const mathHtml = renderStoreToHtml(mathCtrl.store);
  assert.ok(mathHtml.includes('data-math-node="frac"'));
  assert.ok(mathHtml.includes('data-math-node="sqrt"'));
  assert.match(mathHtml, /<sup\b[^>]*>2<\/sup>/);
  assert.ok(mathHtml.includes("π"));
  assert.ok(mathHtml.includes('data-block="true"') && mathHtml.includes('data-block="false"'));
  await mathCtrl.unmount();

  // 3. Vector Map renders SVG canvas, dashed walking polyline, numbered pins, and dispatches onMarkerClick
  const { payload: mapPayload } = compileMdx(
    `const [active, setActive] = useState("none");
<Col>
  <Map
    crs="wgs84"
    markers={[
      { id: "kiyomizu", lat: 34.9949, lng: 135.7850, title: "Kiyomizu-dera", subtitle: "08:00" },
      { id: "pontocho", lat: 35.0063, lng: 135.7711, title: "Pontocho", subtitle: "18:00" },
    ]}
    routes={[{ mode: "walking", points: [[34.9949, 135.7850], [35.0063, 135.7711]] }]}
    onMarkerClick={setActive}
  />
  <Text>{"Selected:" + active}</Text>
</Col>`,
    { programId: "web-map-prod", fallbackMarkdown: "Kyoto Map" }
  );
  const mapCtrl = new WebProgramSessionController("web-map-prod");
  await mapCtrl.load(mapPayload);
  const mapHtml = renderStoreToHtml(mapCtrl.store);
  assert.ok(mapHtml.includes('data-iui="map"') && mapHtml.includes('data-markers="2"') && mapHtml.includes('data-routes="1"'));
  assert.ok(mapHtml.includes("<polyline") && mapHtml.includes('stroke-dasharray="5 5"'));
  assert.ok(mapHtml.includes('data-iui="map-poi"') && mapHtml.includes("Kiyomizu-dera"));

  // Click second POI button in VNode renderer -> dispatches onMarkerClick("pontocho")
  const poiClicks: Array<() => void> = [];
  const cbLog: Array<[number, readonly unknown[]]> = [];
  renderStoreToVNode(
    mapCtrl.store,
    (tag, props, ...children) => {
      if (tag === "button" && props?.["data-iui"] === "map-poi" && typeof props.onClick === "function") {
        poiClicks.push(props.onClick as () => void);
      }
      return { tag, props, children };
    },
    { onCallback: (id, args) => cbLog.push([id, args]) }
  );
  assert.equal(poiClicks.length, 2);
  poiClicks[1]!();
  assert.equal(cbLog.length, 1);
  await mapCtrl.dispatchCallback(cbLog[0]![0], cbLog[0]![1] as string[]);
  assert.ok(renderStoreToHtml(mapCtrl.store).includes("Selected:pontocho"));
  await mapCtrl.unmount();

  // 4. Internal Loading skeleton aspectRatio + lines render cleanly on Web (and stay blocked in raw LLM MDX)
  assert.throws(
    () => compileMdx('<Loading variant="skeleton" aspectRatio={1.77} lines={3} />', { programId: "llm-bad-load", fallbackMarkdown: "" }),
    { code: "INTERNAL_PROP_DISALLOWED" }
  );
  const { payload: skelPayload } = compileMdx("<SkelCard />", {
    programId: "web-skel-card",
    fallbackMarkdown: "Loading",
    components: {
      SkelCard: {
        source: '() => <Card><Loading variant="skeleton" aspectRatio={16 / 9} lines={3} label="Fetching..." /></Card>',
      },
    },
  });
  const skelCtrl = new WebProgramSessionController("web-skel-card");
  await skelCtrl.load(skelPayload);
  const skelHtml = renderStoreToHtml(skelCtrl.store);
  assert.ok(skelHtml.includes('data-variant="skeleton"') && skelHtml.includes('data-lines="3"'));
  assert.ok(skelHtml.includes('data-iui="skeleton-media"') && skelHtml.includes("Fetching..."));
  await skelCtrl.unmount();

  // 5. Web Map renders hydrated entity thumbnail + safe open_url link action via A2 Map wrapper
  const { payload: hydratedMapPayload } = compileMdx(
    '<Map crs="wgs84" markers={[{ id: "h1", group: "Day 1" }, { id: "station", lat: 30.291, lng: 120.213, title: "East Station", group: "Day 1" }]} routes={[{ group: "Day 1", mode: "walking" }]} />',
    {
      programId: "web-map-hydrated",
      fallbackMarkdown: "Hangzhou Map",
      components: createHydratingPrimitiveWrappers(defineComponent),
      componentResults: {
        h1: {
          status: "resolved",
          state: {
            id: "h1",
            title: "West Lake Villa",
            subtitle: "Beishan Rd 18",
            lat: 30.261,
            lng: 120.145,
            imageUrl: "https://cdn.example/villa.jpg",
            bookingUrl: "https://book.example/villa",
          },
        },
      },
    }
  );
  const hydratedMapCtrl = new WebProgramSessionController("web-map-hydrated");
  await hydratedMapCtrl.load(hydratedMapPayload);
  const hydratedHtml = renderStoreToHtml(hydratedMapCtrl.store);
  assert.ok(hydratedHtml.includes('data-iui="map-poi-image"') && hydratedHtml.includes("https://cdn.example/villa.jpg"));
  assert.ok(hydratedHtml.includes('data-iui="map-poi-link"') && hydratedHtml.includes("West Lake Villa"));
  const emittedMapActions: unknown[] = [];
  renderStoreToVNode(
    hydratedMapCtrl.store,
    (tag, props, ...children) => {
      if (tag === "button" && props?.["data-iui"] === "map-poi-link" && typeof props.onClick === "function") {
        (props.onClick as () => void)();
      }
      return { tag, props, children };
    },
    { onAction: (action) => emittedMapActions.push(action) }
  );
  assert.deepEqual(emittedMapActions, [{ type: "open_url", payload: { url: "https://book.example/villa" } }]);
  await hydratedMapCtrl.unmount();
});
