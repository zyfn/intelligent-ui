import test from "node:test";
import assert from "node:assert/strict";
import { compileMdx, type CompositeRegistry } from "../dist-ts/index.js";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import { VirtualNodeStore } from "@intelligent-ui/protocol";

const EVAL_COMPOSITES: CompositeRegistry = {
  PriceTag: {
    source: `(props) => (
      <Row align="baseline">
        <Text tabularNums={true}>
          <Text variant="number-sm">{props.currency ?? "¥"}</Text>
          <Text variant="number-md">{String(props.amount)}</Text>
        </Text>
        {props.original ? <Text variant="micro" color="tertiary" strikethrough={true}>{"¥" + String(props.original)}</Text> : null}
      </Row>
    )`,
  },
  OfferCard: {
    source: `(props) => (
      <Card variant="default">
        <Title level={3}>{String(props.title)}</Title>
        {props.subtitle ? <Text variant="caption" color="secondary">{String(props.subtitle)}</Text> : null}
        <Row justify="between" align="center">
          <PriceTag amount={props.amount} original={props.original} />
          {props.url ? (
            <Button variant="solid" color="primary" pill={true} label="View" action={{ type: "open_url", payload: { url: props.url } }} />
          ) : null}
        </Row>
      </Card>
    )`,
  },
  SuggestionBar: {
    source: `(props) => (
      <Row wrap="wrap">
        {(props.items || []).map((msg, i) => (
          <Button key={String(i)} variant="soft" color="secondary" pill={true} label={msg} action={{ type: "continue_conversation", payload: { message: msg } }} />
        ))}
      </Row>
    )`,
  },
};

const VALID_CASES: readonly {
  readonly id: string;
  readonly mdx: string;
  readonly expectedMode: "static" | "interactive";
  readonly expectText: RegExp;
}[] = [
  // 1-10: Pure static primitives & mixed Markdown+JSX
  { id: "01-markdown-heading-prose", mdx: "## Weekend Guide\n\n**Quiet hills** and lakes.\n\n- Walk\n- Tea", expectedMode: "static", expectText: /Weekend Guide/ },
  { id: "02-markdown-table", mdx: "## Compare\n\n| Mode | Time | Cost |\n| --- | :---: | ---: |\n| Train | 50m | 73 |\n| Car | 2.5h | 180 |", expectedMode: "static", expectText: /Train/ },
  { id: "03-markdown-hr", mdx: "Top note\n\n---\n\nBottom note", expectedMode: "static", expectText: /Bottom note/ },
  { id: "04-nested-text-price", mdx: '<Card><Text tabularNums={true}><Text variant="number-sm">¥</Text><Text variant="number-md">680</Text><Text variant="micro">/night</Text></Text></Card>', expectedMode: "static", expectText: /¥680\/night/ },
  { id: "05-dashed-divider-icons", mdx: '<Card><Row align="center"><Text variant="caption">Station A</Text><Icon name="circle" /><Divider variant="dashed" /><Icon name="train" color="success" /><Divider variant="dashed" /><Icon name="circle" /><Text variant="caption">Station B</Text></Row></Card>', expectedMode: "static", expectText: /Station B/ },
  { id: "06-declarative-open-url", mdx: '<Card><Title level={3}>Book</Title><Button label="Open" action={{ type: "open_url", payload: { url: "/api/redir/1" } }} /></Card>', expectedMode: "static", expectText: /Book/ },
  { id: "07-declarative-pressable", mdx: '<Pressable action={{ type: "continue_conversation", payload: { message: "More" } }}><Card><Text>Tap me</Text></Card></Pressable>', expectedMode: "static", expectText: /Tap me/ },
  { id: "08-svg-path-shape", mdx: '<Card><Svg viewBox="0 0 100 100" alt="Route" elements={[{ tag: "path", d: "M 10 80 Q 50 10 90 80", stroke: "#126BF8" }]} /></Card>', expectedMode: "static", expectText: /Route/ },
  { id: "09-math-formula", mdx: '<Card><Math value="\\\\frac{a^2 + b^2}{\\\\sqrt{\\\\pi}}" block={true} /></Card>', expectedMode: "static", expectText: /frac/ },
  { id: "10-map-with-crs-and-route", mdx: '<Card><Map crs="gcj02" markers={[{ id: "a", lat: 30.25, lng: 120.15, title: "Spot A" }, { id: "b", lat: 30.24, lng: 120.10, title: "Spot B" }]} routes={[{ points: [[30.25, 120.15], [30.24, 120.10]] }]} /></Card>', expectedMode: "static", expectText: /Spot A/ },

  // 11-20: Zero-sandbox static composite folding & messy real-LLM syntax habits
  { id: "11-static-composite-folding", mdx: '## Top Pick\n\n<OfferCard title="Tea House" subtitle="West Lake" amount={680} original={820} url="/api/redir/tea" />', expectedMode: "static", expectText: /Tea House/ },
  { id: "12-static-composite-carousel", mdx: '<Carousel><OfferCard title="A" amount={300} /><OfferCard title="B" amount={450} /><OfferCard title="C" amount={520} /></Carousel>', expectedMode: "static", expectText: /B/ },
  { id: "13-static-followup-bar", mdx: 'Done.\n\n<SuggestionBar items={["Filter under 500", "Show trains"]} />', expectedMode: "static", expectText: /Filter under 500/ },
  { id: "14-semicolonless-const-data", mdx: 'const items = [{ t: "One", p: 100 }, { t: "Two", p: 200 }]\n<Col>{items.map((x, i) => <OfferCard key={String(i)} title={x.t} amount={x.p} />)}</Col>', expectedMode: "static", expectText: /Two/ },
  { id: "15-export-const-static-data", mdx: 'export const rows = [{ a: "X", b: 1 }];\n<Table columns={[{ key: "a", label: "Key" }, { key: "b", label: "Val" }]} rows={rows} />', expectedMode: "static", expectText: /X/ },
  { id: "16-export-default-root", mdx: 'export default <Card><Title level={2}>Exported Root</Title></Card>;', expectedMode: "static", expectText: /Exported Root/ },
  { id: "17-return-root", mdx: 'const title = "Returned Root";\nreturn (<Card><Title level={2}>{title}</Title></Card>);', expectedMode: "static", expectText: /Returned Root/ },
  { id: "18-implicit-function-root", mdx: 'function View() { return <Card><Text>Implicit Fn</Text></Card>; }', expectedMode: "static", expectText: /Implicit Fn/ },
  { id: "19-const-view-implicit-root", mdx: 'const view = <Card><Text>Assigned JSX</Text></Card>;', expectedMode: "static", expectText: /Assigned JSX/ },
  { id: "20-adjacent-top-level-jsx", mdx: '<Title level={2}>First</Title>\n<Text>Second</Text>\n<Divider />', expectedMode: "static", expectText: /Second/ },

  // 21-30: Stripping harmless layout props, charts, grids, popovers, stack overlays
  { id: "21-strip-disallowed-layout-props", mdx: '<Col gap={16} padding={12} style={{ color: "red" }}><Title level={2}>Clean</Title><Text size="sm" fontSize={12}>Body</Text></Col>', expectedMode: "static", expectText: /Body/ },
  { id: "22-dual-series-chart", mdx: '<Card><Chart xAxis="m" data={[{ m: "Jan", rain: 80, temp: 5 }, { m: "Jun", rain: 220, temp: 24 }]} series={[{ type: "bar", dataKey: "rain", label: "Rain" }, { type: "line", dataKey: "temp", label: "Temp" }]} showValues={true} /></Card>', expectedMode: "static", expectText: /Rain/ },
  { id: "23-grid-presets", mdx: '<Grid columns="md"><Card><Text>G1</Text></Card><Card><Text>G2</Text></Card><Card><Text>G3</Text></Card></Grid>', expectedMode: "static", expectText: /G3/ },
  { id: "24-stack-overlay", mdx: '<Stack block={true}><Image src="https://example.com/a.jpg" alt="Photo" aspectRatio={1.77} /><StackItem placement="top-end"><Badge color="warning" variant="solid" pill={true}>Hot</Badge></StackItem></Stack>', expectedMode: "static", expectText: /Hot/ },
  { id: "25-popover-structure", mdx: '<Popover><PopoverTrigger><Button label="Details" variant="ghost" /></PopoverTrigger><PopoverContent><Text>Extra info</Text></PopoverContent></Popover>', expectedMode: "static", expectText: /Extra info/ },
  { id: "26-loading-variants", mdx: '<Col><Loading variant="skeleton" label="Loading..." /><Loading variant="spinner" /></Col>', expectedMode: "static", expectText: /.*/ },
  { id: "27-top-level-expr-no-prose", mdx: 'const list = ["Alpha", "Beta"];\n<Title level={2}>List</Title>\n{list.map((s, i) => <Text key={String(i)}>{s}</Text>)}', expectedMode: "static", expectText: /Beta/ },
  { id: "28-unicode-chinese-mixed-mdx", mdx: '## 杭州周末推荐\n\n先看**核心优选**，下方附备选。\n\n<OfferCard title="满觉陇 · 桂雨山房" subtitle="西湖区" amount={650} />\n\n---\n\n> 价格仅供参考', expectedMode: "static", expectText: /桂雨山房/ },
  { id: "29-all-badge-colors", mdx: '<Row wrap="wrap"><Badge color="secondary">S</Badge><Badge color="info">I</Badge><Badge color="success">OK</Badge><Badge color="warning">W</Badge><Badge color="danger">D</Badge><Badge color="discovery">V</Badge></Row>', expectedMode: "static", expectText: /OK/ },
  { id: "30-slider-marks-static-preview", mdx: '<Card><Slider min={0} max={100} defaultValue={50} marks={[0, 50, 100]} /></Card>', expectedMode: "static", expectText: /.*/ },

  // 31-40: Interactive signals, computed(), forms, multi-control reactive filtering
  { id: "31-signal-slider-filter", mdx: 'export const maxP = signal(500);\nconst data = [{ t: "A", p: 300 }, { t: "B", p: 700 }];\nconst hits = computed(() => data.filter((x) => x.p <= maxP.value));\n## Filter\n<Slider min={100} max={1000} step={50} value={maxP.value} marks={[100, 500, 1000]} onChange={(v) => maxP.set(v)} />\n{hits.value.map((x, i) => <OfferCard key={String(i)} title={x.t} amount={x.p} />)}', expectedMode: "interactive", expectText: /A/ },
  { id: "32-checkbox-tax-recalc", mdx: 'export const tax = signal(true);\n<Card><Checkbox checked={tax.value} label="Include tax" onChange={(v) => tax.set(v)} /><Text>{"Total: " + (tax.value ? 106 : 100)}</Text></Card>', expectedMode: "interactive", expectText: /Total: 106/ },
  { id: "33-tabs-switcher", mdx: 'export const tab = signal("train");\n<Card><Tabs options={[{ value: "train", label: "Train" }, { value: "flight", label: "Flight" }]} value={tab.value} onChange={(v) => tab.set(v)} /><Text>{tab.value === "train" ? "G44" : "CA1234"}</Text></Card>', expectedMode: "interactive", expectText: /G44/ },
  { id: "34-radio-group-choice", mdx: 'export const pace = signal("relaxed");\n<Card><RadioGroup options={[{ value: "relaxed", label: "Relaxed" }, { value: "packed", label: "Packed" }]} value={pace.value} onChange={(v) => pace.set(v)} /><Text>{pace.value}</Text></Card>', expectedMode: "interactive", expectText: /relaxed/ },
  { id: "35-select-dropdown", mdx: 'export const city = signal("hz");\n<Card><Select options={[{ value: "hz", label: "Hangzhou" }, { value: "sh", label: "Shanghai" }]} value={city.value} onChange={(v) => city.set(v)} /><Text>{city.value}</Text></Card>', expectedMode: "interactive", expectText: /hz/ },
  { id: "36-input-textarea-form", mdx: 'export const name = signal("Guest");\nexport const note = signal("");\n<Card><Input value={name.value} onChange={(v) => name.set(v)} /><Textarea value={note.value} rows={2} onChange={(v) => note.set(v)} /><Text>{name.value}</Text></Card>', expectedMode: "interactive", expectText: /Guest/ },
  { id: "37-date-picker-signal", mdx: 'export const day = signal("2026-12-26");\n<Card><DatePicker value={day.value} onChange={(v) => day.set(v)} /><Text>{day.value}</Text></Card>', expectedMode: "interactive", expectText: /2026-12-26/ },
  { id: "38-batch-multi-signal-reset", mdx: 'export const a = signal(10);\nexport const b = signal(20);\n<Card><Text>{a.value + b.value}</Text><Button label="Reset" onClick={() => batch(() => { a.set(1); b.set(2); })} /></Card>', expectedMode: "interactive", expectText: /30/ },
  { id: "39-computed-chain-helper", mdx: 'export const nights = signal(2);\nconst base = 420;\nconst calc = (n) => n * base;\nconst total = computed(() => calc(nights.value));\n<Card><Text>{"Sum " + total.value}</Text></Card>', expectedMode: "interactive", expectText: /Sum 840/ },
  { id: "40-use-action-hook", mdx: 'const dispatch = useAction();\n<Card><Button label="Go" onClick={() => dispatch({ type: "open_url", payload: { url: "/go" } })} /></Card>', expectedMode: "interactive", expectText: /Go/ },
];

const SECURITY_ATTACKS: readonly { readonly id: string; readonly mdx: string }[] = [
  { id: "41-attack-eval", mdx: 'const x = eval("1+1"); <Card><Text>{x}</Text></Card>' },
  { id: "42-attack-function-ctor", mdx: 'const f = new Function("return 1"); <Card><Text>{f()}</Text></Card>' },
  { id: "43-attack-script-tag", mdx: '<Card><script>alert(1)</script><Text>Hi</Text></Card>' },
  { id: "44-attack-div-html", mdx: '<div><Text>Raw HTML</Text></div>' },
  { id: "45-attack-import", mdx: 'import fs from "fs"; <Card><Text>Hi</Text></Card>' },
  { id: "46-attack-while-loop", mdx: 'while (true) {} <Card><Text>Hi</Text></Card>' },
  { id: "47-attack-proto-access", mdx: 'const x = ({}).__proto__; <Card><Text>{String(x)}</Text></Card>' },
  { id: "48-attack-window-global", mdx: 'const w = window.location; <Card><Text>{String(w)}</Text></Card>' },
  { id: "49-attack-fetch-network", mdx: 'const r = fetch("https://evil.test"); <Card><Text>{String(r)}</Text></Card>' },
  { id: "50-attack-eval-inside-stripped-prop", mdx: '<Col style={eval("1+1")}><Text>Sneaky</Text></Col>' },
];

test("50-case production compiler Eval corpus: 40 valid cases (static folding + interactive + streaming) & 10 hard security blocks", () => {
  for (const tc of VALID_CASES) {
    const res = compileMdx(tc.mdx, {
      programId: `eval-${tc.id}`,
      generation: 1,
      fallbackMarkdown: "fallback",
      stripDisallowedProps: true,
      composites: EVAL_COMPOSITES,
    });
    assert.equal(
      res.payload.body.mode,
      tc.expectedMode,
      `Case ${tc.id}: expected mode=${tc.expectedMode}, got ${res.payload.body.mode}`
    );

    const store = new VirtualNodeStore();
    if (res.payload.body.mode === "static") {
      store.apply(res.payload.body.ops, 1);
    } else {
      const host = createSandboxHost({ maxContexts: 1 });
      const mount = host.mount(`eval-${tc.id}`, res.payload.body.code);
      assert.equal(mount.error, undefined, `Case ${tc.id} sandbox mount failed: ${mount.error?.message}`);
      store.apply(mount.ops, 1);
      host.unmount(`eval-${tc.id}`);
    }
    const md = store.exportMarkdown();
    assert.match(md, tc.expectText, `Case ${tc.id}: markdown "${md}" did not match ${tc.expectText}`);
  }

  // Verify progressive streaming never crashes across truncation prefixes of a mixed MDX + composite doc
  const streamDoc = [
    "## Weekend Picks",
    "",
    "Choose your **favorite** spot:",
    "",
    '<OfferCard title="Tea House" subtitle="West Lake" amount={680} url="/api/redir/tea" />',
    "",
    '<SuggestionBar items={["Under 500", "Trains"]} />',
  ].join("\n");
  let compiledPrefixes = 0;
  for (let pct = 20; pct <= 95; pct += 15) {
    const slice = streamDoc.slice(0, Math.floor((streamDoc.length * pct) / 100));
    try {
      const r = compileMdx(slice, {
        programId: `eval-stream-${pct}`,
        generation: pct,
        fallbackMarkdown: "loading",
        streaming: true,
        stripDisallowedProps: true,
        composites: EVAL_COMPOSITES,
      });
      assert.equal(r.payload.body.mode, "static");
      compiledPrefixes += 1;
    } catch {
      // Truncated inside JS expression may trigger Stale-While-Error on host
    }
  }
  assert.ok(compiledPrefixes >= 4, `Expected >=4 progressive streaming frames, got ${compiledPrefixes}`);

  // All 10 security attacks MUST hard-reject even with `stripDisallowedProps: true`
  for (const atk of SECURITY_ATTACKS) {
    assert.throws(
      () =>
        compileMdx(atk.mdx, {
          programId: `eval-${atk.id}`,
          generation: 1,
          fallbackMarkdown: "blocked",
          stripDisallowedProps: true,
          composites: EVAL_COMPOSITES,
        }),
      `Security case ${atk.id} MUST throw`
    );
  }
});
