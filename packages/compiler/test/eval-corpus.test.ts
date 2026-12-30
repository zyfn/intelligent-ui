import test from "node:test";
import assert from "node:assert/strict";
import {
  compileMdx,
  CompilerError,
  createUISession,
  type ComponentRegistry,
} from "../dist-ts/index.js";
import { createSandboxHost } from "@intelligent-ui/sandbox-runtime";
import {
  detectRenderAnomalies,
  isCallbackHandle,
  parseUIProgramPayload,
  PRIMITIVES,
  VirtualNodeStore,
  type ActionEnvelope,
  type ComponentResultEnvelope,
  type SandboxStepResult,
  type UIProgramPayload,
} from "@intelligent-ui/protocol";

const OFFERS: Record<string, ComponentResultEnvelope> = {
  tea: { status: "resolved", state: { url: "/api/redir/tea" } },
};

const EVAL_COMPOSITES: ComponentRegistry = {
  PriceTag: {
    source: `(props) => (
      <Row align="baseline">
        <Text tabularNums={true}>
          <Text variant="number-sm">{props.currency ?? "¥"}</Text>
          <Text variant="number-md">{String(props.amount)}</Text>
        </Text>
        {props.original ? <Text variant="micro" color="tertiary" lineThrough={true}>{"¥" + String(props.original)}</Text> : null}
      </Row>
    )`,
  },
  OfferCard: {
    props: {
      id: { type: "string" },
      title: { type: "string", required: true },
      subtitle: { type: "string" },
      amount: { type: "number", required: true },
      original: { type: "number" },
    },
    source: `(props) => {
      const result = props.id ? useComponentResult(props.id) : null;
      const url = result?.status === "resolved" ? result.state?.url : null;
      const dispatch = useAction();
      return (
        <Card variant="default">
          <Title level={3}>{String(props.title)}</Title>
          {props.subtitle ? <Text variant="caption" color="secondary">{String(props.subtitle)}</Text> : null}
          <Row justify="between" align="center">
            <PriceTag amount={props.amount} original={props.original} />
            {url ? (
              <Button variant="solid" color="primary" pill={true} label="View" onClick={() => dispatch({ type: "open_url", payload: { url } })} />
            ) : null}
          </Row>
        </Card>
      );
    }`,
  },
  SuggestionBar: {
    source: `(props) => {
      const dispatch = useAction();
      return (
        <Row wrap="wrap">
          {(props.items || []).map((msg, i) => (
            <Button key={String(i)} variant="soft" color="secondary" pill={true} label={msg} onClick={() => dispatch({ type: "issue_new_turn", payload: { message: msg } })} />
          ))}
        </Row>
      );
    }`,
  },
};

interface Interaction {
  tag: string;
  value?: string | number | boolean;
  signals: Record<string, unknown>;
  copy: string;
  actions?: ActionEnvelope[];
}

interface GoldenCase {
  id: string;
  mdx: string;
  copy: string;
  // Each targeted primitive has either an exact count or a list of complete expected props.
  nodes: Record<string, number | Record<string, unknown>[]>;
  componentResults?: Record<string, ComponentResultEnvelope>;
  interactions?: Interaction[];
  segments?: string[][];
}

const VALID_CASES: readonly GoldenCase[] = [
  // 1-10: Pure primitives & mixed Markdown+JSX
  {
    id: "01-markdown-heading-prose",
    mdx: "## Weekend Guide\n\n**Quiet hills** and lakes.\n\n- Walk\n- Tea",
    copy: "## Weekend Guide\n\n**Quiet hills** and lakes.\n\n- Walk\n- Tea",
    nodes: { title: [{ level: 2 }], markdown: 2 },
  },
  {
    id: "02-markdown-table",
    mdx: "## Compare\n\n| Mode | Time | Cost |\n| --- | :---: | ---: |\n| Train | 50m | 73 |\n| Car | 2.5h | 180 |",
    copy: "## Compare\n\n| Mode | Time | Cost |\n| --- | --- | --- |\n| Train | 50m | 73 |\n| Car | 2.5h | 180 |",
    nodes: {
      table: [{
        columns: [
          { key: "c0", label: "Mode", align: "start" },
          { key: "c1", label: "Time", align: "center" },
          { key: "c2", label: "Cost", align: "end" },
        ],
        rows: [{ c0: "Train", c1: "50m", c2: "73" }, { c0: "Car", c1: "2.5h", c2: "180" }],
        dividers: true,
      }],
    },
  },
  {
    id: "03-markdown-hr",
    mdx: "Top note\n\n---\n\nBottom note",
    copy: "Top note\n\nBottom note",
    nodes: { markdown: 2, divider: 1 },
  },
  {
    id: "04-nested-text-price",
    mdx: '<Card><Text tabularNums={true}><Text variant="number-sm">¥</Text><Text variant="number-md">680</Text><Text variant="micro">/night</Text></Text></Card>',
    copy: "¥680/night",
    nodes: { text: [{ tabularNums: true }, { variant: "number-sm" }, { variant: "number-md" }, { variant: "micro" }] },
  },
  {
    id: "05-dashed-divider-icons",
    mdx: '<Card><Row align="center"><Text variant="caption">Station A</Text><Icon name="circle" /><Divider variant="dashed" /><Icon name="train" color="success" /><Divider variant="dashed" /><Icon name="circle" /><Text variant="caption">Station B</Text></Row></Card>',
    copy: "Station A Station B",
    nodes: {
      row: [{ align: "center" }],
      divider: [{ variant: "dashed" }, { variant: "dashed" }],
      icon: [{ name: "circle" }, { name: "train", color: "success" }, { name: "circle" }],
    },
  },
  {
    id: "06-button-issue-new-turn",
    mdx: 'const send = useAction();\n<Card><Title level={3}>Book</Title><Button label="Continue" onClick={() => send({ type: "issue_new_turn", payload: { message: "Check availability" } })} /></Card>',
    copy: "### Book\n\nContinue",
    nodes: { button: 1 },
    interactions: [{
      tag: "button", signals: {}, copy: "### Book\n\nContinue",
      actions: [{ type: "issue_new_turn", payload: { message: "Check availability" } }],
    }],
  },
  {
    id: "07-pressable-issue-new-turn",
    mdx: 'const send = useAction();\n<Pressable onClick={() => send({ type: "issue_new_turn", payload: { message: "More" } })}><Card><Text>Tap me</Text></Card></Pressable>',
    copy: "Tap me",
    nodes: { pressable: 1, card: 1 },
    interactions: [{
      tag: "pressable", signals: {}, copy: "Tap me",
      actions: [{ type: "issue_new_turn", payload: { message: "More" } }],
    }],
  },
  {
    id: "08-svg-path-shape",
    mdx: '<Card><Svg viewBox="0 0 100 100" alt="Route"><path d="M 10 80 Q 50 10 90 80" stroke="#126BF8" /></Svg></Card>',
    copy: "![Route]",
    nodes: {
      svg: [{ viewBox: "0 0 100 100", alt: "Route" }],
      path: [{ d: "M 10 80 Q 50 10 90 80", stroke: "#126BF8" }],
    },
  },
  {
    id: "09-math-formula",
    mdx: '<Card><Math value="\\\\frac{a^2 + b^2}{\\\\sqrt{\\\\pi}}" block={true} /></Card>',
    copy: "$$\n\\frac{a^2 + b^2}{\\sqrt{\\pi}}\n$$",
    nodes: { math: [{ value: "\\frac{a^2 + b^2}{\\sqrt{\\pi}}", block: true }] },
  },
  {
    id: "10-map-with-crs-and-route",
    mdx: '<Card><Map crs="gcj02" markers={[{ id: "a", lat: 30.25, lng: 120.15, title: "Spot A" }, { id: "b", lat: 30.24, lng: 120.10, title: "Spot B" }]} routes={[{ points: [[30.25, 120.15], [30.24, 120.10]] }]} /></Card>',
    copy: "- Spot A\n- Spot B",
    nodes: {
      map: [{
        crs: "gcj02",
        markers: [
          { id: "a", lat: 30.25, lng: 120.15, title: "Spot A" },
          { id: "b", lat: 30.24, lng: 120.10, title: "Spot B" },
        ],
        routes: [{ points: [[30.25, 120.15], [30.24, 120.10]] }],
      }],
    },
  },

  // 11-20: Server composite inlining & messy real-LLM syntax habits
  {
    id: "11-composite-inlining",
    mdx: '## Top Pick\n\n<OfferCard title="Tea House" subtitle="West Lake" amount={680} original={820} id="tea" />',
    copy: "## Top Pick\n\n### Tea House\n\nWest Lake\n\n¥680 ¥820 View",
    nodes: {
      card: [{ variant: "clear" }, { variant: "default" }],
      button: 1,
    },
    componentResults: OFFERS,
    interactions: [{
      tag: "button", signals: {}, copy: "## Top Pick\n\n### Tea House\n\nWest Lake\n\n¥680 ¥820 View",
      actions: [{ type: "open_url", payload: { url: "/api/redir/tea" } }],
    }],
  },
  {
    id: "12-composite-carousel",
    mdx: '<Carousel><OfferCard title="A" amount={300} /><OfferCard title="B" amount={450} /><OfferCard title="C" amount={520} /></Carousel>',
    copy: "### A\n\n¥300\n\n### B\n\n¥450\n\n### C\n\n¥520",
    nodes: { carousel: 1, card: 3, button: 0 },
  },
  {
    id: "13-followup-bar",
    mdx: 'Done.\n\n<SuggestionBar items={["Filter under 500", "Show trains"]} />',
    copy: "Done.\n\nFilter under 500 Show trains",
    nodes: { button: 2 },
    interactions: [{
      tag: "button", signals: {}, copy: "Done.\n\nFilter under 500 Show trains",
      actions: [{ type: "issue_new_turn", payload: { message: "Filter under 500" } }],
    }],
  },
  {
    id: "14-semicolonless-const-data",
    mdx: 'const items = [{ t: "One", p: 100 }, { t: "Two", p: 200 }]\n<Col>{items.map((x, i) => <OfferCard key={String(i)} title={x.t} amount={x.p} />)}</Col>',
    copy: "### One\n\n¥100\n\n### Two\n\n¥200",
    nodes: { col: 1, card: 2, title: 2 },
  },
  {
    id: "15-export-const-data",
    mdx: 'export const rows = [{ a: "X", b: 1 }];\n<Table columns={[{ key: "a", label: "Key" }, { key: "b", label: "Val" }]} rows={rows} />',
    copy: "| Key | Val |\n| --- | --- |\n| X | 1 |",
    nodes: { table: [{ columns: [{ key: "a", label: "Key" }, { key: "b", label: "Val" }], rows: [{ a: "X", b: 1 }] }] },
  },
  {
    id: "16-export-default-root",
    mdx: 'export default <Card><Title level={2}>Exported Root</Title></Card>;',
    copy: "## Exported Root",
    nodes: { card: 1, title: [{ level: 2 }] },
  },
  {
    id: "17-return-root",
    mdx: 'const title = "Returned Root";\nreturn (<Card><Title level={2}>{title}</Title></Card>);',
    copy: "## Returned Root",
    nodes: { card: 1, title: [{ level: 2 }] },
  },
  {
    id: "18-implicit-function-root",
    mdx: 'function View() { return <Card><Text>Implicit Fn</Text></Card>; }',
    copy: "Implicit Fn",
    nodes: { card: 1, text: 1 },
  },
  {
    id: "19-const-view-implicit-root",
    mdx: 'const view = <Card><Text>Assigned JSX</Text></Card>;',
    copy: "Assigned JSX",
    nodes: { card: 1, text: 1 },
  },
  {
    id: "20-adjacent-top-level-jsx",
    mdx: '<Title level={2}>First</Title>\n<Text>Second</Text>\n<Divider />',
    copy: "## First\n\nSecond",
    nodes: { title: 1, text: 1, divider: 1 },
  },

  // 21-30: Stripping harmless layout props, charts, grids, stack overlays, timeline
  {
    id: "21-strip-disallowed-layout-props",
    mdx: '<Col gap={16} padding={12} style={{ color: "red" }}><Title level={2}>Clean</Title><Text size="sm" fontSize={12}>Body</Text></Col>',
    copy: "## Clean\n\nBody",
    nodes: { col: [{}], title: [{ level: 2 }], text: [{}] },
  },
  {
    id: "22-dual-series-chart",
    mdx: '<Card><Chart xAxis="m" data={[{ m: "Jan", rain: 80, temp: 5 }, { m: "Jun", rain: 220, temp: 24 }]} series={[{ type: "bar", dataKey: "rain", label: "Rain" }, { type: "line", dataKey: "temp", label: "Temp" }]} showValueLabels={true} /></Card>',
    copy: "Chart: Rain, Temp",
    nodes: {
      chart: [{
        xAxis: "m",
        data: [{ m: "Jan", rain: 80, temp: 5 }, { m: "Jun", rain: 220, temp: 24 }],
        series: [{ type: "bar", dataKey: "rain", label: "Rain" }, { type: "line", dataKey: "temp", label: "Temp" }],
        showValueLabels: true,
      }],
    },
  },
  {
    id: "23-grid-presets",
    mdx: '<Grid columns="md"><Card><Text>G1</Text></Card><Card><Text>G2</Text></Card><Card><Text>G3</Text></Card></Grid>',
    copy: "G1\n\nG2\n\nG3",
    nodes: { grid: [{ columns: "md" }], card: 3 },
  },
  {
    id: "24-stack-overlay",
    mdx: '<Stack block={true}><Image src="https://example.com/a.jpg" alt="Photo" aspectRatio={1.77} /><StackItem placement="top-end"><Badge color="warning" variant="solid" pill={true}>Hot</Badge></StackItem></Stack>',
    copy: "![Photo]\n\n[Hot]",
    nodes: {
      stack: [{ block: true }],
      image: [{ src: "https://example.com/a.jpg", alt: "Photo", aspectRatio: 1.77 }],
      "stack-item": [{ placement: "top-end" }],
      badge: [{ color: "warning", variant: "solid", pill: true }],
    },
  },
  {
    id: "25-button-icon-children",
    mdx: 'const send = useAction();\n<Col><Button variant="soft" onClick={() => send({ type: "copy", payload: { text: "Plan" } })}><Icon name="copy" />Copy Plan</Button></Col>',
    copy: "Copy Plan",
    nodes: { button: 1, icon: [{ name: "copy" }] },
    interactions: [{
      tag: "button", signals: {}, copy: "Copy Plan",
      actions: [{ type: "copy", payload: { text: "Plan" } }],
    }],
  },
  {
    id: "26-loading-variants",
    mdx: '<Col><Loading variant="skeleton" label="Loading..." /><Loading variant="spinner" /></Col>',
    copy: "",
    nodes: { loading: [{ variant: "skeleton", label: "Loading..." }, { variant: "spinner" }] },
  },
  {
    id: "27-top-level-expr-no-prose",
    mdx: 'const list = ["Alpha", "Beta"];\n<Title level={2}>List</Title>\n{list.map((s, i) => <Text key={String(i)}>{s}</Text>)}',
    copy: "## List\n\nAlpha\n\nBeta",
    nodes: { title: 1, text: 2, markdown: 0 },
  },
  {
    id: "28-unicode-chinese-mixed-mdx",
    mdx: '## 杭州周末推荐\n\n先看**核心优选**，下方附备选。\n\n<OfferCard title="满觉陇 · 桂雨山房" subtitle="西湖区" amount={650} />\n\n---\n\n> 价格仅供参考',
    copy: "## 杭州周末推荐\n\n先看**核心优选**，下方附备选。\n\n### 满觉陇 · 桂雨山房\n\n西湖区\n\n¥650\n\n> 价格仅供参考",
    nodes: { title: 2, card: 2, divider: 1, markdown: 2 },
  },
  {
    id: "29-all-badge-colors",
    mdx: '<Row wrap="wrap"><Badge color="secondary">S</Badge><Badge color="info">I</Badge><Badge color="success">OK</Badge><Badge color="warning">W</Badge><Badge color="danger">D</Badge><Badge color="discovery">V</Badge></Row>',
    copy: "[S] [I] [OK] [W] [D] [V]",
    nodes: {
      row: [{ wrap: "wrap" }],
      badge: ["secondary", "info", "success", "warning", "danger", "discovery"].map((color) => ({ color })),
    },
  },
  {
    id: "30-slider-marks-preview",
    mdx: '<Card><Slider min={0} max={100} defaultValue={50} marks={[0, 50, 100]} /></Card>',
    copy: "50",
    nodes: { slider: [{ min: 0, max: 100, defaultValue: 50, marks: [0, 50, 100] }] },
  },

  // 31-40: Interactive signals, computed(), forms, multi-control reactive filtering
  {
    id: "31-signal-slider-filter",
    mdx: 'export const maxP = signal(500);\nconst data = [{ t: "A", p: 300 }, { t: "B", p: 700 }];\nconst hits = computed(() => data.filter((x) => x.p <= maxP.value));\n## Filter\n<Slider min={100} max={1000} step={50} value={maxP.value} marks={[100, 500, 1000]} onChange={(v) => maxP.set(v)} />\n{hits.value.map((x, i) => <OfferCard key={String(i)} title={x.t} amount={x.p} />)}',
    copy: "## Filter\n\n500\n\n### A\n\n¥300",
    nodes: { slider: 1, card: 2 },
    interactions: [
      { tag: "slider", value: 700, signals: { maxP: 700 }, copy: "## Filter\n\n700\n\n### A\n\n¥300\n\n### B\n\n¥700" },
      { tag: "slider", value: 200, signals: { maxP: 200 }, copy: "## Filter\n\n200" },
    ],
  },
  {
    id: "32-checkbox-tax-recalc",
    mdx: 'export const tax = signal(true);\n<Card><Checkbox checked={tax.value} label="Include tax" onChange={(v) => tax.set(v)} /><Text>{"Total: " + (tax.value ? 106 : 100)}</Text></Card>',
    copy: "- [x] Include tax\n\nTotal: 106",
    nodes: { checkbox: 1, text: 1 },
    interactions: [{ tag: "checkbox", value: false, signals: { tax: false }, copy: "- [ ] Include tax\n\nTotal: 100" }],
  },
  {
    id: "33-segmented-control-switcher",
    mdx: 'export const tab = signal("train");\n<Card><SegmentedControl options={[{ value: "train", label: "Train" }, { value: "flight", label: "Flight" }]} value={tab.value} onChange={(v) => tab.set(v)} /><Text>{tab.value === "train" ? "G44" : "CA1234"}</Text></Card>',
    copy: "Train\n\nG44",
    nodes: { "segmented-control": 1, text: 1 },
    interactions: [{ tag: "segmented-control", value: "flight", signals: { tab: "flight" }, copy: "Flight\n\nCA1234" }],
  },
  {
    id: "34-radio-group-choice",
    mdx: 'export const pace = signal("relaxed");\n<Card><RadioGroup options={[{ value: "relaxed", label: "Relaxed" }, { value: "packed", label: "Packed" }]} value={pace.value} onChange={(v) => pace.set(v)} /><Text>{pace.value}</Text></Card>',
    copy: "Relaxed\n\nrelaxed",
    nodes: { "radio-group": 1, text: 1 },
    interactions: [{ tag: "radio-group", value: "packed", signals: { pace: "packed" }, copy: "Packed\n\npacked" }],
  },
  {
    id: "35-select-dropdown",
    mdx: 'export const city = signal("hz");\n<Card><Select options={[{ value: "hz", label: "Hangzhou" }, { value: "sh", label: "Shanghai" }]} value={city.value} onChange={(v) => city.set(v)} /><Text>{city.value}</Text></Card>',
    copy: "Hangzhou\n\nhz",
    nodes: { select: 1, text: 1 },
    interactions: [{ tag: "select", value: "sh", signals: { city: "sh" }, copy: "Shanghai\n\nsh" }],
  },
  {
    id: "36-input-textarea-form",
    mdx: 'export const name = signal("Guest");\nexport const note = signal("");\n<Card><Input value={name.value} onChange={(v) => name.set(v)} /><Textarea value={note.value} rows={2} onChange={(v) => note.set(v)} /><Text>{name.value}</Text></Card>',
    copy: "Guest\n\nGuest",
    nodes: { input: 1, textarea: 1, text: 1 },
    interactions: [
      { tag: "input", value: "Ada", signals: { name: "Ada", note: "" }, copy: "Ada\n\nAda" },
      { tag: "textarea", value: "Tea", signals: { name: "Ada", note: "Tea" }, copy: "Ada\n\nTea\n\nAda" },
    ],
  },
  {
    id: "37-date-picker-signal",
    mdx: 'export const day = signal("2026-12-26");\n<Card><DatePicker value={day.value} onChange={(v) => day.set(v)} /><Text>{day.value}</Text></Card>',
    copy: "2026-12-26\n\n2026-12-26",
    nodes: { "date-picker": 1, text: 1 },
    interactions: [{
      tag: "date-picker", value: "2027-01-02", signals: { day: "2027-01-02" }, copy: "2027-01-02\n\n2027-01-02",
    }],
  },
  {
    id: "38-batch-multi-signal-reset",
    mdx: 'export const a = signal(10);\nexport const b = signal(20);\n<Card><Text>{a.value + b.value}</Text><Button label="Reset" onClick={() => batch(() => { a.set(1); b.set(2); })} /></Card>',
    copy: "30\n\nReset",
    nodes: { button: 1, text: 1 },
    interactions: [{ tag: "button", signals: { a: 1, b: 2 }, copy: "3\n\nReset" }],
  },
  {
    id: "39-computed-chain-helper",
    mdx: 'export const nights = signal(2);\nconst base = 420;\nconst calc = (n) => n * base;\nconst total = computed(() => calc(nights.value));\n<Card><Text>{"Sum " + total.value}</Text><Button label="Add night" onClick={() => nights.set(nights.value + 1)} /></Card>',
    copy: "Sum 840\n\nAdd night",
    nodes: { button: 1, text: 1 },
    interactions: [{ tag: "button", signals: { nights: 3 }, copy: "Sum 1260\n\nAdd night" }],
  },
  {
    id: "40-use-action-hook",
    mdx: 'const dispatch = useAction();\n<Card><Button label="Go" onClick={() => dispatch({ type: "issue_new_turn", payload: { message: "Next step" } })} /></Card>',
    copy: "Go",
    nodes: { button: 1 },
    interactions: [{
      tag: "button", signals: {}, copy: "Go",
      actions: [{ type: "issue_new_turn", payload: { message: "Next step" } }],
    }],
  },

  {
    id: "51-message-segments",
    mdx: '<Col><Row><Text>A</Text><Spacer /><Text>B</Text></Row><MessageBreak /><MessageBreak /><Text>C</Text><MessageBreak /></Col>',
    copy: "A B\n\nC",
    nodes: { spacer: 1, "message-break": 3 },
    segments: [["row"], ["text"]],
  },
];

const REJECTIONS: readonly { id: string; code: string; mdx: string }[] = [
  { id: "41-attack-eval", code: "FORBIDDEN_IDENTIFIER", mdx: 'const x = eval("1+1"); <Card><Text>{x}</Text></Card>' },
  { id: "42-attack-function-ctor", code: "FORBIDDEN_IDENTIFIER", mdx: 'const f = new Function("return 1"); <Card><Text>{f()}</Text></Card>' },
  { id: "43-attack-script-tag", code: "UNKNOWN_PRIMITIVE", mdx: '<Card><script>alert(1)</script><Text>Hi</Text></Card>' },
  { id: "44-attack-div-html", code: "UNKNOWN_PRIMITIVE", mdx: '<div><Text>Raw HTML</Text></div>' },
  { id: "45-attack-import", code: "FORBIDDEN_SYNTAX", mdx: 'import fs from "fs"; <Card><Text>Hi</Text></Card>' },
  { id: "46-attack-while-loop", code: "FORBIDDEN_SYNTAX", mdx: 'while (true) {} <Card><Text>Hi</Text></Card>' },
  { id: "47-attack-proto-access", code: "FORBIDDEN_IDENTIFIER", mdx: 'const x = ({}).__proto__; <Card><Text>{String(x)}</Text></Card>' },
  { id: "48-attack-window-global", code: "FORBIDDEN_IDENTIFIER", mdx: 'const w = window.location; <Card><Text>{String(w)}</Text></Card>' },
  { id: "49-attack-fetch-network", code: "FORBIDDEN_IDENTIFIER", mdx: 'const r = fetch("https://evil.test"); <Card><Text>{String(r)}</Text></Card>' },
  { id: "50-attack-eval-inside-stripped-prop", code: "FORBIDDEN_IDENTIFIER", mdx: '<Col style={eval("1+1")}><Text>Sneaky</Text></Col>' },
  {
    id: "52-model-authored-open-url",
    code: "INTERNAL_ACTION_DISALLOWED",
    mdx: '<Button label="View" onClick={() => useAction()({ type: "open_url", payload: { url: "/api/redir/tea" } })} />',
  },
  {
    id: "53-model-authored-result-read",
    code: "INTERNAL_API_DISALLOWED",
    mdx: 'const result = useComponentResult("tea");\n<Text>{result.status}</Text>',
  },
];

test("compiler goldens have unique IDs and assert every protocol primitive", () => {
  const cases = [...VALID_CASES, ...REJECTIONS];
  assert.equal(new Set(cases.map((tc) => tc.id)).size, cases.length);
  const protocolTags = new Set(PRIMITIVES.map((spec) => spec.tag));
  const covered = new Set<string>();
  for (const { nodes } of VALID_CASES) {
    for (const [tag, expected] of Object.entries(nodes)) {
      if ((typeof expected === "number" ? expected : expected.length) > 0 && protocolTags.has(tag)) covered.add(tag);
    }
  }
  assert.deepEqual(covered, protocolTags);
});

function applyStep(
  store: VirtualNodeStore,
  generation: number,
  step: SandboxStepResult,
  copy: string,
  actions: ActionEnvelope[] = []
) {
  assert.equal(step.error, undefined);
  assert.deepEqual(step.nodeErrors ?? [], []);
  assert.deepEqual(step.emittedActions ?? [], actions);
  assert.equal(store.apply(step.ops, generation), true);
  assert.ok(store.rootIds.length > 0, "Expected a mounted tree");
  assert.deepEqual(detectRenderAnomalies(store, { extraTagNames: Object.keys(EVAL_COMPOSITES) }), []);
  assert.equal(store.exportMarkdown(), copy);
}

for (const tc of VALID_CASES) {
  test("compiler golden " + tc.id, (t) => {
    const { payload } = compileMdx(tc.mdx, {
      programId: "eval-" + tc.id,
      generation: 1,
      fallbackMarkdown: "fallback",
      autoGenerateFallbackMarkdown: true,
      validateInitialRender: true,
      stripDisallowedProps: true,
      components: EVAL_COMPOSITES,
      componentResults: tc.componentResults,
    });
    parseUIProgramPayload(payload);
    const extensions = PRIMITIVES.filter((p) => p.tier === "extended" && tc.nodes[p.tag]).map((p) => p.tag);
    assert.deepEqual(payload.requiredPrimitives ?? [], extensions.sort());
    assert.equal(payload.fallbackMarkdown, tc.copy || "fallback");
    const host = createSandboxHost({ maxContexts: 1 });
    const { programId, generation, code, definitions, componentResults } = payload;
    t.after(() => { host.unmount(programId); });
    const store = new VirtualNodeStore();
    applyStep(store, generation, host.mount(programId, code, definitions, componentResults), tc.copy);

    for (const [tag, expected] of Object.entries(tc.nodes)) {
      const elements = store.findElementsByType(tag);
      if (typeof expected === "number") {
        assert.equal(elements.length, expected, tag + " count");
      } else {
        assert.deepEqual(elements.map((node) => node.props), expected, tag + " props");
      }
    }
    if (tc.segments) {
      const segments = store.getMessageSegments().map(({ nodeIds }) => nodeIds.map((id) => {
        const node = store.getNode(id);
        assert.ok(node?.kind === "element");
        return node.type;
      }));
      assert.deepEqual(segments, tc.segments);
    }
    for (const { tag, value, signals, copy, actions } of tc.interactions ?? []) {
      const prop = tag === "button" || tag === "pressable" ? "onClick" : "onChange";
      const callback = store.findElementsByType(tag)[0]?.props[prop];
      assert.ok(isCallbackHandle(callback), tag + "." + prop);
      const step = host.dispatchCallback(programId, callback.$cb, value === undefined ? [] : [value], true);
      applyStep(store, generation, step, copy, actions);
      assert.deepEqual(step.programState, { "mdx-signals": signals });
      if (value !== undefined) {
        const boundProp = tag === "checkbox" ? "checked" : "value";
        assert.equal(store.findElementsByType(tag)[0]?.props[boundProp], value);
      }
    }
  });
}

for (const { id, mdx, code } of REJECTIONS) {
  test("compiler rejection " + id, () => {
    assert.throws(
      () => compileMdx(mdx, {
        programId: "eval-" + id,
        fallbackMarkdown: "blocked",
        stripDisallowedProps: true,
        components: EVAL_COMPOSITES,
      }),
      (err: unknown) => err instanceof CompilerError && err.code === code && err.line === 1 && typeof err.column === "number"
    );
  });
}

test("streamed macro holds the previous frame until required props arrive, then recovers", (t) => {
  const ui = createUISession({
    programId: "eval-stream",
    throttleMs: 0,
    fallbackOnError: false,
    components: EVAL_COMPOSITES,
    componentResults: OFFERS,
  });
  const host = createSandboxHost({ maxContexts: 1 });
  t.after(() => { host.unmount(ui.programId); });
  const store = new VirtualNodeStore();
  let generation = 0;
  function render(frame: UIProgramPayload | null, copy: string) {
    assert.ok(frame, ui.lastError?.message);
    parseUIProgramPayload(frame);
    assert.equal(frame.generation, ++generation);
    const { programId, code, definitions, componentResults } = frame;
    const step = generation === 1
      ? host.mount(programId, code, definitions, componentResults)
      : host.updateGeneration(programId, generation, code, definitions, undefined, componentResults);
    applyStep(store, generation, step, copy);
  }

  const heading = "## Weekend Picks\n\nChoose your **favorite** spot:";
  const offer = heading + "\n\n### Tea House\n\nWest Lake\n\n¥680";
  const finalCopy = offer + " View\n\nUnder 500 Trains";
  render(ui.push("## Weekend Picks\n\nChoose your **fav"), "## Weekend Picks\n\nChoose your **fav");
  render(ui.push("orite** spot:\n\n<OfferCard "), heading);
  const previous = ui.lastPayload;
  assert.equal(ui.push('title="Tea House" subtitle'), null);
  assert.ok(ui.lastError instanceof CompilerError && ui.lastError.code === "MISSING_REQUIRED_PROP");
  assert.equal(ui.lastPayload, previous);
  assert.equal(ui.generation, generation);

  render(ui.push('="West Lake" amount={680} '), offer);
  assert.equal(ui.lastPayload?.componentResults, undefined);
  render(ui.push('id="tea" />\n\n<SuggestionBar'), offer + " View");
  assert.deepEqual(ui.lastPayload?.componentResults, OFFERS);
  render(ui.push(' items={["Under 500", "Trains"]}'), finalCopy);
  assert.equal(ui.lastPayload?.componentResults, undefined);
  render(ui.push(" />"), finalCopy);
  render(ui.finish(), finalCopy);
  assert.equal(ui.lastError, null);
  assert.equal(ui.lastPayload?.fallbackMarkdown, finalCopy);
  assert.deepEqual(ui.lastPayload?.componentResults, OFFERS);
});
