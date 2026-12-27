#!/usr/bin/env node
/**
 * Compiles the full IUIGallery Schema v2 catalog:
 *  - All 35 canonical primitives (`components`, 4 groups: 9 + 7 + 14 + 5) with 2–3 curated presets each
 *  - All 7 canonical Tier-2 Composite Extension Macros (`macros`) with 2–3 curated presets each
 *  - All 20 rich end-to-end scenarios (`items`, 6 sections) + Tier-2 macros + v1→v2 evolution
 *  - Machine-readable `designSpec` metadata sourced directly from `spec/schema/*.json`
 *
 * Writes `examples/gallery/Resources/gallery-catalog.json` and mechanically asserts:
 *  - Exactly 35/35 primitives in `components` matching `@intelligent-ui/protocol` `PRIMITIVES` 1:1
 *  - Exactly 7/7 canonical Tier-2 macros in `macros` matching `CANONICAL_MACROS` 1:1
 *  - Exactly 35/35 primitives emitted across the 20 scenarios (`coveredPrimitives`)
 *  - Every preset, macro preset, scene payload, evolved payload, and prebundled v2 macro validates & mounts cleanly
 *  - Zero product-specific terms leak into the generated JSON
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  PRIMITIVES,
  PRIMITIVE_BY_TAG,
  VirtualNodeStore,
  parseUIProgramPayload,
} from "../../../packages/protocol/dist-ts/index.js";
import { compileMdx } from "../../../packages/compiler/dist-ts/index.js";
import { createSandboxHost } from "../../../packages/sandbox-runtime/dist-ts/index.js";
import {
  CANONICAL_MACROS,
  DEMO_COMPOSITES,
  MEDIA,
  SHOWCASE_PROMO_V2_DEF,
} from "./gallery-macros.mjs";
import { COMPONENT_GROUPS, COMPONENT_SPECS } from "./component-specs.mjs";
import { MACRO_GROUP, MACRO_SPECS } from "./macro-specs.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const GALLERY_ROOT = resolve(__dirname, "..");
const REPO_ROOT = resolve(GALLERY_ROOT, "../..");
const OUTPUT_PATH = resolve(GALLERY_ROOT, "Resources/gallery-catalog.json");

const FORBIDDEN_TERMS = [
  ["chat", "gpt"].join(""),
  ["open", "ai"].join(""),
];
const DISALLOWED_CITATION_SCHEME_RE = /(?<![a-z0-9-])(?!iui-citation:\/\/)[a-z0-9-]+-citation:\/\//i;

function compilePrebundledMacroJs(name, compositeDef) {
  const { payload } = compileMdx(
    `<${name} title="t" subtitle="s" price="0" ctaLabel="Go" />`,
    {
      programId: `extract-${name}`,
      fallbackMarkdown: name,
      composites: { [name]: compositeDef },
      constants: { __extract: true },
      validateInitialRender: true,
    }
  );
  if (payload.body.mode !== "interactive") {
    throw new Error(`Expected interactive body while extracting prebundled macro ${name}`);
  }
  const code = payload.body.code;
  const startMarker = `const ${name} =`;
  const startIdx = code.indexOf(startMarker);
  const renderIdx = code.indexOf("DIL.render(");
  if (startIdx === -1 || renderIdx === -1 || renderIdx <= startIdx) {
    throw new Error(`Could not locate compiled declaration for ${name}`);
  }
  return code.slice(startIdx, renderIdx).trim();
}

const SECTIONS = [
  { id: "layout", titleZh: "布局与容器", titleEn: "Layout & Surfaces" },
  { id: "typography-media", titleZh: "排版、Markdown 与媒体", titleEn: "Typography, Markdown & Media" },
  { id: "data-extended", titleZh: "数据与扩展原语", titleEn: "Data & Extended Primitives" },
  { id: "interactive", titleZh: "交互控件与响应式信号", titleEn: "Interactive Controls & Signals" },
  { id: "macros", titleZh: "Tier-2 动态业务宏", titleEn: "Tier-2 Composite Macros" },
  { id: "architecture", titleZh: "混合宏分发、上下文与兜底", titleEn: "Hybrid Macros, Context & Resilience" },
];

const SCENE_SPECS = [
  // 01
  {
    id: "01-surfaces-layout",
    sectionId: "layout",
    titleZh: "层级容器、栅格与叠层",
    titleEn: "Surfaces, Grid & Overlay Stack",
    subtitleZh: "展示 Card 深度自适应、Row/Col、Grid、Stack/StackItem、Divider、Spacer 与 Pressable",
    subtitleEn: "Adaptive Card depth, Row/Col, Grid, Stack/StackItem, Divider, Spacer & Pressable",
    mdx: `
<Card variant="default">
  <Row align="center">
    <Icon name="sparkles" color="secondary" />
    <Title level={2}>Workspace Surfaces</Title>
    <Spacer />
    <Badge color="secondary" pill={true}>Depth 0</Badge>
  </Row>
  <Text color="secondary">
    Nested cards automatically adapt from elevated surfaces to recessed soft surfaces with renderer-owned spacing.
  </Text>
  <Divider />
  <Grid columns="sm">
    <Card variant="soft">
      <Text variant="micro" color="tertiary">Latency</Text>
      <Text variant="number-md" tabularNums={true}>12ms</Text>
      <Badge color="secondary" pill={true}>Optimal</Badge>
    </Card>
    <Card variant="soft">
      <Text variant="micro" color="tertiary">Primitives</Text>
      <Text variant="number-md" tabularNums={true}>35</Text>
      <Badge color="secondary" pill={true}>Pure</Badge>
    </Card>
    <Card variant="soft">
      <Text variant="micro" color="tertiary">Sandbox Ops</Text>
      <Text variant="number-md" tabularNums={true}>0</Text>
      <Badge color="secondary" pill={true}>Static</Badge>
    </Card>
  </Grid>
  <Divider variant="dashed" />
  <Stack block={true}>
    <Image src="${MEDIA.coastal}" alt="Coastal Pavilion" aspectRatio={1.777} fit="cover" radius="lg" />
    <StackItem placement="top-start">
      <Badge color="secondary" variant="solid" pill={true}>Stack Overlay</Badge>
    </StackItem>
    <StackItem placement="bottom-end" decorative={true}>
      <Badge color="secondary" variant="solid" pill={true}>16:9 Surface</Badge>
    </StackItem>
  </Stack>
  <Pressable
    ariaLabel="Inspect surface spacing tokens"
    action={{ type: "continue_conversation", text: "Explain adaptive surface depth rules" }}
  >
    <Card variant="soft">
      <Row align="center">
        <Col>
          <Text weight="semibold">Interactive Pressable Row</Text>
          <Text variant="caption" color="secondary">Tap to trigger a declarative host ActionEnvelope</Text>
        </Col>
        <Spacer />
        <Icon name="chevron-right" color="tertiary" />
      </Row>
    </Card>
  </Pressable>
</Card>
`.trim(),
  },

  // 02
  {
    id: "02-carousel-snap",
    sectionId: "layout",
    titleZh: "横向等高吸附轮播",
    titleEn: "Snap Carousel & Equal-Height Cards",
    subtitleZh: "Carousel 横向吸附滚动与等高内容卡片布局",
    subtitleEn: "Horizontal mandatory snap scrolling with aligned card footers",
    mdx: `
<Col>
  <Row align="center" justify="between">
    <Title level={2}>Curated Studio Objects</Title>
    <Badge color="secondary" pill={true}>3 items</Badge>
  </Row>
  <Carousel snap="mandatory" snapAlign="start">
    <Card variant="default">
      <Image src="${MEDIA.lamp}" alt="Architectural Desk Lamp" aspectRatio={1.777} fit="cover" radius="lg" />
      <Row justify="between" align="center">
        <Badge color="secondary" pill={true}>Lighting</Badge>
        <Text variant="caption" color="secondary">2700K Warm</Text>
      </Row>
      <Title level={3}>Solis Brass Desk Lamp</Title>
      <Text variant="caption" color="secondary">Machined anodized aluminum arm with stepless rotary dimmer.</Text>
      <Button variant="solid" color="primary" block={true} label="Inspect Specs" action={{ type: "continue_conversation", text: "Compare Solis Lamp specs" }} />
    </Card>
    <Card variant="default">
      <Image src="${MEDIA.espresso}" alt="Compact Espresso Machine" aspectRatio={1.777} fit="cover" radius="lg" />
      <Row justify="between" align="center">
        <Badge color="secondary" pill={true}>Kitchen</Badge>
        <Text variant="caption" color="secondary">PID 93°C</Text>
      </Row>
      <Title level={3}>Linea Compact Brewer</Title>
      <Text variant="caption" color="secondary">Dual-boiler thermal stability in a quiet stainless chassis built for morning rituals.</Text>
      <Button variant="outline" color="primary" block={true} label="Inspect Specs" action={{ type: "continue_conversation", text: "Compare Linea Brewer specs" }} />
    </Card>
    <Card variant="default">
      <Image src="${MEDIA.headphones}" alt="Studio Reference Headphones" aspectRatio={1.777} fit="cover" radius="lg" />
      <Row justify="between" align="center">
        <Badge color="secondary" pill={true}>Audio</Badge>
        <Text variant="caption" color="secondary">Open-Back</Text>
      </Row>
      <Title level={3}>Aether Reference Monitor</Title>
      <Text variant="caption" color="secondary">Planar drivers with breathable velour earpads for long mastering sessions.</Text>
      <Button variant="soft" color="primary" block={true} label="Inspect Specs" action={{ type: "continue_conversation", text: "Compare Aether Monitor specs" }} />
    </Card>
  </Carousel>
</Col>
`.trim(),
  },

  // 03
  {
    id: "03-typography-badges-icons",
    sectionId: "typography-media",
    titleZh: "排版阶梯、徽章与图标集",
    titleEn: "Typography, Badges & Icons",
    subtitleZh: "Title L1–L3、Text 全变体与语义色、tabularNums、Badge 与 Icon 白名单",
    subtitleEn: "Flat type scale (Title L1–L3, Text & tabular numerals), semantic badges, and allowlisted SF Symbols",
    mdx: `
<Col>
  <Title level={1}>Heading Level 1</Title>
  <Title level={2}>Heading Level 2 · Section Header</Title>
  <Title level={3}>Heading Level 3 · Subsection</Title>
  <Divider />
  <Col>
    <Text variant="body">Body copy adapts smoothly to Dynamic Type and Light/Dark WCAG AA ink contrast.</Text>
    <Text variant="caption" color="secondary">Caption text provides concise secondary metadata and helper notes.</Text>
    <Text variant="micro" color="tertiary">MICRO LABEL · TIMESTAMP 2026-10-18 09:42 UTC</Text>
    <Row align="baseline" wrap="wrap">
      <Text variant="number-lg" color="default" tabularNums={true}>12,480</Text>
      <Text variant="number-md" tabularNums={true}>98.6%</Text>
      <Text variant="number-sm" color="success" tabularNums={true}>+14.2%</Text>
      <Text variant="caption" color="tertiary" strikethrough={true} tabularNums={true}>10,920</Text>
      <Text variant="caption" italic={true} color="secondary">italic emphasis</Text>
    </Row>
    <Row wrap="wrap">
      <Text color="success" weight="semibold">Success (+14%)</Text>
      <Text color="warning" weight="semibold">Warning (Pending)</Text>
      <Text color="danger" weight="semibold">Danger (Error)</Text>
      <Text color="info" weight="semibold">Info (Link)</Text>
    </Row>
  </Col>
  <Divider />
  <Row wrap="wrap">
    <Badge color="secondary">Secondary</Badge>
    <Badge color="success" pill={true}>Success Pill</Badge>
    <Badge color="warning" pill={true}>Warning</Badge>
    <Badge color="danger" variant="solid" pill={true}>Solid Danger</Badge>
    <Badge color="info" variant="solid">Solid Info</Badge>
    <Badge color="discovery" pill={true}>Discovery</Badge>
  </Row>
  <Divider />
  <Row wrap="wrap" align="center">
    <Icon name="sparkles" color="default" />
    <Icon name="star" color="default" />
    <Icon name="check-circle" color="default" />
    <Icon name="warning" color="secondary" />
    <Icon name="plane" color="default" />
    <Icon name="train" color="default" />
    <Icon name="map-pin" color="secondary" />
    <Icon name="calendar" color="secondary" />
    <Icon name="clock" color="secondary" />
    <Icon name="globe" color="secondary" />
    <Icon name="trending-up" color="default" />
    <Icon name="search" color="secondary" />
    <Icon name="filter" color="secondary" />
    <Icon name="share" color="secondary" />
  </Row>
</Col>
`.trim(),
  },

  // 04
  {
    id: "04-markdown-rich",
    sectionId: "typography-media",
    titleZh: "富文本 Markdown、引用与代码",
    titleEn: "Rich Markdown, Citations & GFM",
    subtitleZh: "原生渲染标题、列表、CommonMark 引用块、链接、[1]/[2] 引用角标、GFM 表格与行内公式",
    subtitleEn: "Headings, lists, CommonMark blockquotes, links, [1]/[2] citation badges, GFM tables & inline math",
    mdx: `
## Two-Tier Declarative Rendering Notes

Pure semantic primitives keep assistant prose crisp while preserving **native text selection**, inline code \`compileMdx()\`, external links like [Protocol Spec](https://example.org/spec), and clickable numbered citations [1] [2].

> CommonMark blockquotes render natively with a refined leading vertical rule, secondary ink, and balanced line height—no custom callout macro needed.

### Key Architectural Guarantees

- **Zero client business logic**: all 35 primitives remain domain-agnostic [1].
- **Static folding**: stateless compositions compile to pure 6-op patches with zero JS runtime cost.
- **Native accessibility**: headings, citations, tables, and lists preserve VoiceOver and Dynamic Type.

Inline physics notation such as $E = mc^2$ renders seamlessly inside flowing narrative copy.

1. Parse Restricted MDX with code-fence-aware streaming closure.
2. Validate against the 35-primitive schema and two-level visibility guard.
3. Emit deterministic \`static\` patches or step-guarded \`interactive\` code [2].

| Layer | Responsibility | Runtime Overhead |
| --- | --- | ---: |
| Tier 1 Core | 30 semantic primitives | 0 ms (native) |
| Tier 1 Extended | Chart, Map, Svg, Math, HtmlView | Opt-in |
| Tier 2 Macros | Host-defined JSX compositions | Static fold / JSC |

\`\`\`ts
const { payload } = compileMdx(source, { programId: "brief-1", fallbackMarkdown: text });
\`\`\`
`.trim(),
  },

  // 05
  {
    id: "05-media-images",
    sectionId: "typography-media",
    titleZh: "媒体比例、裁切与加载占位",
    titleEn: "Media Ratios, Fit & Loading States",
    subtitleZh: "Image 16:9 / 1:1 / 2:3、cover/contain、圆角、hideOnFailure 容错与 Loading 骨架/指示器",
    subtitleEn: "Flat Image aspect ratios (16:9 / 1:1 / 2:3), cover/contain fit, failure isolation, and Loading primitives",
    mdx: `
<Col>
  <Title level={3}>16:9 Widescreen Cover (radius="lg")</Title>
  <Image src="${MEDIA.coastal}" alt="Architectural coastline at golden hour" aspectRatio={1.777} fit="cover" radius="lg" />
  <Grid columns="md">
    <Col>
      <Text variant="caption" color="secondary">1:1 Square · cover</Text>
      <Image src="${MEDIA.studio}" alt="Minimalist studio workspace" aspectRatio={1} fit="cover" radius="md" />
    </Col>
    <Col>
      <Text variant="caption" color="secondary">2:3 Portrait · contain</Text>
      <Image src="${MEDIA.camera}" alt="Rangefinder camera portrait" aspectRatio={0.67} fit="contain" radius="md" />
    </Col>
  </Grid>
  <Divider />
  <Title level={3}>Failure Isolation & Loading Primitives</Title>
  <Text variant="caption" color="secondary">
    Below, a missing URL with hideOnFailure collapses invisibly, while an explicit fallback shows a subtle placeholder.
  </Text>
  <Image src="${MEDIA.missing}" alt="Hidden missing asset" aspectRatio={1.777} hideOnFailure={true} />
  <Image src="${MEDIA.missing}" alt="Fallback placeholder demo" aspectRatio={2.4} radius="md" fallback="Offline asset unavailable" />
  <Divider />
  <Loading variant="spinner" label="Syncing high-resolution previews..." />
  <Loading variant="skeleton" label="Preparing layout projection" />
</Col>
`.trim(),
  },

  // 06
  {
    id: "06-data-table",
    sectionId: "data-extended",
    titleZh: "多列自适应数据表格",
    titleEn: "Structured Data Table",
    subtitleZh: "5 列自适应比例布局、右对齐等宽数字、stickyHeader 与网格线",
    subtitleEn: "5-column proportional layout, right-aligned tabular numerals, stickyHeader & dividers",
    mdx: `
<Col>
  <Row justify="between" align="center">
    <Title level={2}>Regional Cluster Benchmarks</Title>
    <Badge color="secondary" pill={true}>Q4 Snapshot</Badge>
  </Row>
  <Table
    dividers={true}
    stickyHeader={true}
    columns={[
      { key: "region", label: "Region", align: "start" },
      { key: "p50", label: "P50", align: "end" },
      { key: "p99", label: "P99", align: "end" },
      { key: "rps", label: "Req/s", align: "end" },
      { key: "uptime", label: "Uptime", align: "end" }
    ]}
    rows={[
      { region: "Tokyo East", p50: "14ms", p99: "41ms", rps: "18,420", uptime: "99.99%" },
      { region: "Frankfurt", p50: "19ms", p99: "54ms", rps: "15,190", uptime: "99.98%" },
      { region: "Oregon", p50: "16ms", p99: "46ms", rps: "21,840", uptime: "99.99%" },
      { region: "Singapore", p50: "22ms", p99: "63ms", rps: "12,760", uptime: "99.97%" },
      { region: "Zurich", p50: "17ms", p99: "48ms", rps: "9,840", uptime: "99.99%" },
      { region: "Sydney", p50: "25ms", p99: "68ms", rps: "8,310", uptime: "99.95%" },
      { region: "Toronto", p50: "18ms", p99: "51ms", rps: "11,290", uptime: "99.98%" }
    ]}
  />
  <Text variant="caption" color="secondary">
    All numeric columns use monospaced digits and right alignment for effortless vertical scanning.
  </Text>
</Col>
`.trim(),
  },

  // 07
  {
    id: "07-charts-suite",
    sectionId: "data-extended",
    titleZh: "图表套件（柱线双轴、面积、环形）",
    titleEn: "Charts Suite (Bar+Line, Area, Donut)",
    subtitleZh: "基于 Swift Charts 原生渲染双轴组合图、平滑面积图与交互环形占比图",
    subtitleEn: "Native Swift Charts dual-axis bar+line, smooth area trend, and donut pie breakdown",
    mdx: `
<Col>
  <Title level={3}>Revenue vs. Conversion (Dual-Axis Bar + Line)</Title>
  <Chart
    xAxis="month"
    showValues={true}
    data={[
      { month: "Jan", revenue: 420, rate: 3.1 },
      { month: "Feb", revenue: 485, rate: 3.4 },
      { month: "Mar", revenue: 540, rate: 3.8 },
      { month: "Apr", revenue: 610, rate: 4.1 },
      { month: "May", revenue: 690, rate: 4.5 },
      { month: "Jun", revenue: 745, rate: 4.7 }
    ]}
    series={[
      { type: "bar", dataKey: "revenue", label: "Revenue ($k)", yAxis: "left" },
      { type: "line", dataKey: "rate", label: "Conv (%)", yAxis: "right" }
    ]}
  />

  <Title level={3}>Daily Active Sessions (Smooth Area)</Title>
  <Chart
    xAxis="day"
    showValues={true}
    valueSuffix="k"
    data={[
      { day: "Mon", sessions: 28.4 },
      { day: "Tue", sessions: 31.2 },
      { day: "Wed", sessions: 34.8 },
      { day: "Thu", sessions: 33.1 },
      { day: "Fri", sessions: 39.6 },
      { day: "Sat", sessions: 36.4 },
      { day: "Sun", sessions: 35.2 }
    ]}
    series={[
      { type: "area", dataKey: "sessions", label: "Active Sessions", color: "#6B7280" }
    ]}
  />

  <Title level={3}>Workload Mix (Donut Pie)</Title>
  <Chart
    xAxis="segment"
    valueSuffix="%"
    data={[
      { segment: "Static Cards", share: 54 },
      { segment: "Interactive", share: 24 },
      { segment: "Data Tables", share: 13 },
      { segment: "Charts & Maps", share: 9 }
    ]}
    series={[
      { type: "pie", dataKey: "share", label: "Share" }
    ]}
  />
</Col>
`.trim(),
  },

  // 08
  {
    id: "08-spatial-map",
    sectionId: "data-extended",
    titleZh: "交互空间地图与分组路线",
    titleEn: "Spatial Map, Groups & Routes",
    subtitleZh: "Map 原生标注、分组筛选、连线轨迹、离线地点卡片与 WGS-84 坐标系",
    subtitleEn: "Native MapKit pins, group filter pills, polylines, offline place cards & WGS-84 CRS",
    mdx: `
<Col>
  <Row justify="between" align="center">
    <Title level={2}>Zurich Architecture Walk</Title>
    <Badge color="secondary" pill={true}>WGS-84 · 2 Days</Badge>
  </Row>
  <Map
    crs="wgs84"
    center={[47.3718, 8.5422]}
    zoom={13}
    markers={[
      {
        id: "pavilion",
        title: "Lakeside Glass Pavilion",
        subtitle: "Modernist steel & timber exhibition hall",
        lat: 47.3562,
        lng: 8.5540,
        group: "Day 1",
        image: "${MEDIA.coastal}"
      },
      {
        id: "kunsthaus",
        title: "Central Museum Wing",
        subtitle: "Limestone daylight galleries & sculpture court",
        lat: 47.3702,
        lng: 8.5485,
        group: "Day 1",
        image: "${MEDIA.studio}"
      },
      {
        id: "viadukt",
        title: "Viaduct Design Arches",
        subtitle: "Adaptive-reuse masonry ateliers & studio shops",
        lat: 47.3863,
        lng: 8.5186,
        group: "Day 2",
        image: "${MEDIA.lamp}"
      },
      {
        id: "roastery",
        title: "West End Coffee Lab",
        subtitle: "Single-origin tasting bar & ceramic showcase",
        lat: 47.3894,
        lng: 8.5125,
        group: "Day 2",
        image: "${MEDIA.espresso}"
      }
    ]}
    routes={[
      { group: "Day 1", mode: "line" },
      { group: "Day 2", mode: "line" }
    ]}
  />
</Col>
`.trim(),
  },

  // 09
  {
    id: "09-svg-and-math",
    sectionId: "data-extended",
    titleZh: "矢量 SVG 图解与 LaTeX 数学排版",
    titleEn: "Vector SVG Diagrams & Math Typesetting",
    subtitleZh: "零 XSS 原生 Canvas SVG 架构图（深浅色自适应）与原生 LaTeX 块级公式",
    subtitleEn: "Flat zero-XSS native Canvas SVG diagram (adaptive dark ink) and display LaTeX equations",
    mdx: `
<Col>
  <Row justify="between" align="center">
    <Title level={3}>Two-Tier Compilation Pipeline</Title>
    <Badge color="secondary" pill={true}>Native Canvas</Badge>
  </Row>
  <Svg
    viewBox="0 0 360 128"
    alt="Diagram of Restricted MDX compiling into PatchOps and Native Primitives"
    elements={[
      { tag: "rect", x: 8, y: 24, width: 96, height: 68, rx: 12, fill: "#F3F4F6", stroke: "#334155", strokeWidth: 1.4 },
      { tag: "text", x: 56, y: 52, text: "Restricted", textAnchor: "middle", fontSize: 11, fontWeight: "600", fill: "#0F172A" },
      { tag: "text", x: 56, y: 70, text: "MDX + Macros", textAnchor: "middle", fontSize: 10, fill: "#64748B" },
      { tag: "line", x1: 104, y1: 58, x2: 132, y2: 58, stroke: "#64748B", strokeWidth: 1.5 },
      { tag: "polygon", points: "132,53 140,58 132,63", fill: "#64748B" },
      { tag: "rect", x: 140, y: 18, width: 100, height: 80, rx: 12, fill: "#F3F4F6", stroke: "#0F172A", strokeWidth: 1.6 },
      { tag: "text", x: 190, y: 48, text: "Compiler", textAnchor: "middle", fontSize: 11, fontWeight: "700", fill: "#0F172A" },
      { tag: "text", x: 190, y: 66, text: "AST Guard", textAnchor: "middle", fontSize: 10, fill: "#64748B" },
      { tag: "text", x: 190, y: 82, text: "Static Fold", textAnchor: "middle", fontSize: 10, fill: "#475569" },
      { tag: "line", x1: 240, y1: 58, x2: 266, y2: 58, stroke: "#64748B", strokeWidth: 1.5 },
      { tag: "polygon", points: "266,53 274,58 266,63", fill: "#64748B" },
      { tag: "rect", x: 274, y: 24, width: 78, height: 68, rx: 12, fill: "#F3F4F6", stroke: "#334155", strokeWidth: 1.4 },
      { tag: "text", x: 313, y: 52, text: "35 Native", textAnchor: "middle", fontSize: 11, fontWeight: "600", fill: "#0F172A" },
      { tag: "text", x: 313, y: 70, text: "Primitives", textAnchor: "middle", fontSize: 10, fill: "#64748B" }
    ]}
  />
  <Divider />
  <Row justify="between" align="center">
    <Title level={3}>Native Math Typesetting</Title>
    <Badge color="secondary" pill={true}>LaTeX</Badge>
  </Row>
  <Text variant="caption" color="secondary">Gaussian integral and quadratic roots rendered natively without WebViews:</Text>
  <Math block={true} value="\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}" />
  <Math block={true} value="x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" />
</Col>
`.trim(),
  },

  // 10
  {
    id: "10-html-view",
    sectionId: "data-extended",
    titleZh: "可选沙箱 HTML 逃生舱",
    titleEn: "Opt-In Sandboxed HtmlView",
    subtitleZh: "默认关闭、宿主显式授权开启的只读 HtmlView（支持深浅色自适配）",
    subtitleEn: "Read-only escape hatch enabled explicitly via host capability opt-in (Light & Dark aware)",
    allowHtmlView: true,
    enableHtmlView: true,
    mdx: `
<Col>
  <Row justify="between" align="center">
    <Title level={2}>Opt-In Embedded Widget</Title>
    <Badge color="secondary" pill={true}>allowHtmlView: true</Badge>
  </Row>
  <Text variant="caption" color="secondary">
    HtmlView is disabled by default in both compiler and native renderer, and activates only when explicitly opted in.
  </Text>
  <HtmlView
    title="Sandboxed Editorial Summary"
    html="<!doctype html><html><head><meta name='viewport' content='width=device-width,initial-scale=1'><style>:root{color-scheme:light dark;--bg:#ffffff;--card:#f7f7f8;--ink:#0d0d0d;--muted:#5d5d5d;--border:rgba(0,0,0,.08);--ok:#008040;--info:#0265dc;}@media(prefers-color-scheme:dark){:root{--bg:#1c1c1e;--card:#27272a;--ink:#f4f4f5;--muted:#a1a1aa;--border:rgba(255,255,255,.10);--ok:#34d399;--info:#4da3ff;}}*{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,sans-serif;}body{margin:0;padding:12px 14px;background:var(--bg);color:var(--ink);}.hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;}.t{font-size:13px;font-weight:600;}.tag{font-size:10.5px;font-weight:500;padding:2px 8px;border-radius:999px;background:var(--card);color:var(--muted);border:1px solid var(--border);}.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;}.tile{padding:10px;border-radius:10px;background:var(--card);border:1px solid var(--border);}.k{display:flex;align-items:center;gap:5px;font-size:10.5px;color:var(--muted);margin-bottom:4px;}.dot{width:6px;height:6px;border-radius:999px;background:var(--muted);}.dot.ok{background:var(--ok);}.dot.info{background:var(--info);}.v{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;}</style></head><body><div class='hdr'><span class='t'>Isolated HTML Surface</span><span class='tag'>Read-Only CSP</span></div><div class='grid'><div class='tile'><div class='k'><span class='dot ok'></span>Script</div><div class='v'>Disabled</div></div><div class='tile'><div class='k'><span class='dot info'></span>Network</div><div class='v'>Blocked</div></div><div class='tile'><div class='k'><span class='dot'></span>Storage</div><div class='v'>Ephemeral</div></div></div></body></html>"
  />
</Col>
`.trim(),
  },

  // 11
  {
    id: "11-reactive-calculator",
    sectionId: "interactive",
    titleZh: "响应式信号与实时估算器",
    titleEn: "Reactive Signals & Live Calculator",
    subtitleZh: "signal / computed 驱动 Slider、Checkbox 与 Tabs 实时联动 Text、Table 与 Chart",
    subtitleEn: "Live signal/computed calculator coupling Slider, Checkbox & Tabs to Text, Table & Chart",
    mdx: `
const seats = signal(18);
const annual = signal("annual");
const includeSso = signal(true);
const includeAudit = signal(false);

const unitPrice = computed(() => (annual.value === "annual" ? 24 : 30));
const baseCost = computed(() => seats.value * unitPrice.value);
const addonCost = computed(() => (includeSso.value ? 120 : 0) + (includeAudit.value ? 85 : 0));
const monthlyTotal = computed(() => baseCost.value + addonCost.value);
const annualSavings = computed(() => (annual.value === "annual" ? seats.value * 6 * 12 : 0));

<Card variant="default">
  <Row justify="between" align="center">
    <Title level={2}>Team Capacity Estimator</Title>
    <Badge color="secondary" pill={true}>Live Signals</Badge>
  </Row>
  <Tabs
    block={true}
    value={annual.value}
    onChange={(v) => { annual.value = v; }}
    options={[
      { value: "monthly", label: "Monthly" },
      { value: "annual", label: "Annual (-20%)" }
    ]}
  />
  <Col>
    <Row justify="between" align="center">
      <Text weight="medium">Active Seats</Text>
      <Text variant="number-sm" color="default" weight="semibold" tabularNums={true}>{seats.value} seats</Text>
    </Row>
    <Slider
      min={5}
      max={50}
      step={1}
      value={seats.value}
      onChange={(v) => { seats.value = v; }}
      marks={[
        { value: 5, label: "5" },
        { value: 20, label: "20" },
        { value: 35, label: "35" },
        { value: 50, label: "50" }
      ]}
    />
  </Col>
  <Col>
    <Checkbox
      checked={includeSso.value}
      onChange={(v) => { includeSso.value = v; }}
      label="SAML SSO & SCIM Directory (+$120/mo)"
    />
    <Checkbox
      checked={includeAudit.value}
      onChange={(v) => { includeAudit.value = v; }}
      label="Extended Audit Retention (+$85/mo)"
    />
  </Col>
  <Divider />
  <Row justify="between" align="baseline">
    <Col>
      <Text variant="caption" color="secondary">Estimated Monthly Total</Text>
      <Text variant="number-lg" color="default" tabularNums={true}>{"$" + monthlyTotal.value}</Text>
    </Col>
    <Badge color={annualSavings.value > 0 ? "success" : "secondary"} pill={true}>
      {annualSavings.value > 0 ? ("Save $" + annualSavings.value + "/yr") : "Standard rate"}
    </Badge>
  </Row>
  <Table
    dividers={true}
    columns={[
      { key: "line", label: "Component", align: "start" },
      { key: "qty", label: "Units", align: "end" },
      { key: "cost", label: "Monthly", align: "end" }
    ]}
    rows={[
      { line: "Core Workspace Seats", qty: seats.value + " × $" + unitPrice.value, cost: "$" + baseCost.value },
      { line: "Security Add-ons", qty: (includeSso.value ? 1 : 0) + (includeAudit.value ? 1 : 0) + " active", cost: "$" + addonCost.value }
    ]}
  />
  <Chart
    xAxis="bucket"
    valuePrefix="$"
    showValues={true}
    data={[
      { bucket: "Seats", amount: baseCost.value },
      { bucket: "Add-ons", amount: addonCost.value },
      { bucket: "Total", amount: monthlyTotal.value }
    ]}
    series={[
      { type: "bar", dataKey: "amount", label: "Monthly ($)", color: "#6B7280" }
    ]}
  />
</Card>
`.trim(),
  },

  // 12
  {
    id: "12-form-controls",
    sectionId: "interactive",
    titleZh: "全量原生表单与按钮变体",
    titleEn: "Complete Form Controls & Buttons",
    subtitleZh: "Input、Textarea、Select、DatePicker、RadioGroup、Checkbox、Pressable 与 Button 状态矩阵",
    subtitleEn: "Flat native form controls: Input, Textarea, Select, DatePicker, RadioGroup, Checkbox, Pressable & Buttons",
    mdx: `
const project = signal("Design System Q4");
const email = signal("studio@example.org");
const notes = signal("Verify adaptive surface contrast across Light and Dark themes.");
const region = signal("eu-central");
const launchDate = signal("2026-11-15");
const tier = signal("pro");
const doneCheck = signal(true);
const quickPreset = signal("Standard");

<Col>
  <Title level={2}>Release Configuration</Title>
  <Col>
    <Text variant="caption" color="secondary" weight="medium">Project Name (text)</Text>
    <Input value={project.value} onChange={(v) => { project.value = v; }} placeholder="Project name" inputType="text" />
    <Text variant="caption" color="secondary" weight="medium">Owner Email (email) & Validation State</Text>
    <Row>
      <Input value={email.value} onChange={(v) => { email.value = v; }} placeholder="name@domain.org" inputType="email" />
      <Input defaultValue="0" placeholder="Budget" inputType="number" invalid={true} />
    </Row>
    <Text variant="caption" color="secondary" weight="medium">Release Notes (autoResize Textarea)</Text>
    <Textarea
      value={notes.value}
      onChange={(v) => { notes.value = v; }}
      placeholder="Describe changes..."
      rows={2}
      maxRows={4}
      autoResize={true}
    />
    <Text variant="caption" color="secondary" weight="medium">Target Region (searchable & clearable Select)</Text>
    <Select
      value={region.value}
      onChange={(v) => { region.value = v; }}
      placeholder="Select deployment region"
      searchable={true}
      clearable={true}
      options={[
        { value: "us-west", label: "US West (Oregon)" },
        { value: "eu-central", label: "EU Central (Frankfurt)" },
        { value: "ap-northeast", label: "Asia Pacific (Tokyo)" }
      ]}
    />
    <Text variant="caption" color="secondary" weight="medium">Target Launch Date (bounded DatePicker)</Text>
    <DatePicker
      value={launchDate.value}
      onChange={(v) => { launchDate.value = v; }}
      min="2026-01-01"
      max="2027-12-31"
      placeholder="Launch date"
      clearable={true}
    />
    <Text variant="caption" color="secondary" weight="medium">Rollout Cadence (RadioGroup)</Text>
    <RadioGroup
      direction="row"
      value={tier.value}
      onChange={(v) => { tier.value = v; }}
      options={[
        { value: "canary", label: "Canary 5%" },
        { value: "pro", label: "Staged 25%" },
        { value: "full", label: "Global 100%" }
      ]}
    />
    <Checkbox
      checked={doneCheck.value}
      onChange={(v) => { doneCheck.value = v; }}
      label="Architecture verification gate passed"
    />
    <Pressable
      ariaLabel="Cycle deployment preset"
      onClick={() => { quickPreset.value = quickPreset.value === "Standard" ? "Strict" : "Standard"; }}
    >
      <Card variant="soft">
        <Row justify="between" align="center">
          <Text variant="caption" weight="semibold">Pressable Preset Toggle</Text>
          <Badge color="secondary" pill={true}>{quickPreset.value}</Badge>
        </Row>
      </Card>
    </Pressable>
  </Col>
  <Divider />
  <Row wrap="wrap">
    <Button variant="solid" color="primary" label="Primary" onClick={() => {}} />
    <Button variant="soft" color="secondary" label="Soft" onClick={() => {}} />
    <Button variant="outline" color="primary" label="Outline" onClick={() => {}} />
    <Button variant="ghost" color="secondary" label="Ghost" onClick={() => {}} />
    <Button variant="solid" color="danger" pill={true} label="Danger" onClick={() => {}} />
    <Button variant="solid" color="primary" loading={true} label="Saving" />
    <Button variant="outline" color="secondary" disabled={true} label="Disabled" />
  </Row>
</Col>
`.trim(),
  },

  // 13
  {
    id: "13-tabs-and-popover",
    sectionId: "interactive",
    titleZh: "标签页切换与气泡弹层",
    titleEn: "Tabs Switching & Popover Overlays",
    subtitleZh: "Tabs 分段切换实时面板 + PopoverTrigger / PopoverContent 轻量浮层",
    subtitleEn: "Flat segmented Tabs driving a recessed panel plus anchored PopoverTrigger & PopoverContent",
    mdx: `
const activeTab = signal("overview");
const infoOpen = signal(false);

<Col>
  <Row justify="between" align="center">
    <Title level={2}>Runtime Inspector</Title>
    <Popover open={infoOpen.value} onOpenChange={(v) => { infoOpen.value = v; }}>
      <PopoverTrigger ariaLabel="Show runtime sandbox bounds">
        <Row align="center">
          <Icon name="info" color="secondary" />
          <Text variant="caption" color="secondary" weight="semibold">Limits</Text>
        </Row>
      </PopoverTrigger>
      <PopoverContent side="bottom">
        <Col>
          <Title level={3}>Sandbox Guardrails</Title>
          <Text variant="caption" color="secondary">Max state: 8 KB · depth 8 · 128 keys</Text>
          <Text variant="caption" color="secondary">Step budget: 50,000 steps per turn</Text>
          <Button variant="soft" color="primary" label="Close" onClick={() => { infoOpen.value = false; }} />
        </Col>
      </PopoverContent>
    </Popover>
  </Row>
  <Tabs
    block={true}
    value={activeTab.value}
    onChange={(v) => { activeTab.value = v; }}
    options={[
      { value: "overview", label: "Overview" },
      { value: "security", label: "Security" },
      { value: "tokens", label: "Tokens" }
    ]}
  />
  {activeTab.value === "overview" ? (
    <Card variant="soft">
      <Text weight="semibold">Single Hardened Runtime</Text>
      <Text variant="caption" color="secondary">
        All interactive widgets share one frozen ES2020 realm bundle verified byte-for-byte with SHA-256 across TypeScript and Swift.
      </Text>
    </Card>
  ) : activeTab.value === "security" ? (
    <Card variant="soft">
      <Text weight="semibold">Zero-Escape Hardening</Text>
      <Text variant="caption" color="secondary">
        Blocks 4 dynamic Function constructors, freezes 33 built-in prototypes, and aborts runaway loops deterministically.
      </Text>
    </Card>
  ) : (
    <Card variant="soft">
      <Text weight="semibold">Adaptive Theme Tokens</Text>
      <Text variant="caption" color="secondary">
        Semantic colors, surface depth, typography sizes, and radii adapt seamlessly between Light and Dark mode.
      </Text>
    </Card>
  )}
</Col>
`.trim(),
  },

  // 14
  {
    id: "14-macro-product-top-carousel",
    sectionId: "macros",
    titleZh: "Tier-2 宏：顶部封面商品卡与等高轮播",
    titleEn: "Tier-2 Macro: Top-Media Product Carousel",
    subtitleZh: "DemoProductCard（顶部 16:9 干净封面 + 标题右侧软胶囊 + DemoPrice）独立卡与等高 Carousel",
    subtitleEn: "DemoProductCard (clean 16:9 top media, title-aligned badge, DemoPrice) standalone & equal-height Carousel",
    mdx: `
<Col>
  <Title level={2}>Featured Studio Release</Title>
  <DemoProductCard
    title="Solis Architectural Desk Lamp"
    badge="Editor's Pick"
    subtitle="2700K Warm Optics · 4.9"
    description="Glare-free machined anodized aluminum arm with solid brass counterweight and stepless dimmer."
    image={{ src: "${MEDIA.lamp}", alt: "Solis Architectural Desk Lamp", position: "top" }}
    tags={["CRI 97+", "USB-C Dimmer", "5-Yr Warranty"]}
    price={{ amount: "340", currency: "$", original: "420", promotion: "Launch offer -$80", subtext: "Free studio delivery" }}
    action={{ label: "View Lamp", url: "https://example.org/products/solis-lamp" }}
  />
  <Title level={3}>Compare Studio Essentials</Title>
  <Carousel snap="mandatory" snapAlign="start">
    <DemoProductCard
      title="Linea Compact Espresso"
      badge="Barista Pick"
      subtitle="Dual-Boiler PID · 4.8"
      description="Thermal precision with quiet rotary pump built for daily espresso workflows."
      image={{ src: "${MEDIA.espresso}", alt: "Linea Compact Espresso", position: "top" }}
      tags={["PID 93°C", "9-Bar"]}
      price={{ amount: "1,290", currency: "$", unit: " incl. kit", subtext: "2-year bench warranty" }}
      action={{ label: "Inspect" }}
    />
    <DemoProductCard
      title="Aether Reference Headphones"
      badge="Reference"
      subtitle="Open-Back Planar · 4.9"
      description="Tuned for neutral studio mixing with breathable velour earpads."
      image={{ src: "${MEDIA.headphones}", alt: "Aether Reference Headphones", position: "top" }}
      tags={["32Ω", "Planar", "Balanced"]}
      price={{ amount: "680", currency: "$", original: "760", promotion: "Save $80", subtext: "Balanced cable included" }}
      action={{ label: "Inspect" }}
    />
  </Carousel>
</Col>
`.trim(),
  },

  // 15
  {
    id: "15-macro-product-leading",
    sectionId: "macros",
    titleZh: "Tier-2 宏：左侧竖图商品卡与外币排版",
    titleEn: "Tier-2 Macro: Leading-Media & FX Pricing",
    subtitleZh: "使用宏专属正交属性 image.size=\"thumb\" (2:3) + col.grow + NBSP 外币价格防折行",
    subtitleEn: "Macro-only orthogonal image.size=\"thumb\" (2:3) + col.grow + non-breaking foreign currency prices",
    mdx: `
<Col>
  <Title level={2}>Crafted Editions · Multi-Currency</Title>
  <DemoProductCard
    title="NORD Oak Lounge Chair"
    badge="Kyoto Craft"
    subtitle="Smoked Oak & Linen · 4.9"
    description="Hand-bent smoked oak frame upholstered in natural woven linen."
    image={{ src: "${MEDIA.chair}", alt: "NORD Oak Lounge Chair", position: "leading" }}
    tags={["Solid Oak", "Made to Order"]}
    price={{ amount: "128,000", currency: "JPY", unit: "/piece", original: "145,000", subtext: "Tax-free export eligible" }}
    action={{ label: "Details" }}
  />
  <DemoProductCard
    title="M-Range 35mm Classic Camera"
    badge="Limited"
    subtitle="Brass Rangefinder · 4.8"
    description="Mechanical brass top-plate body with sapphire-coated viewfinder."
    image={{ src: "${MEDIA.camera}", alt: "M-Range 35mm Classic Camera", position: "leading" }}
    tags={["35mm f/2", "Brass Body"]}
    price={{ amount: "2,490", currency: "EUR", promotion: "2 units remaining", subtext: "Insured courier included" }}
    action={{ label: "Details" }}
  />
</Col>
`.trim(),
  },

  // 16
  {
    id: "16-macro-transport-multileg",
    sectionId: "macros",
    titleZh: "Tier-2 宏：多程联运票务卡",
    titleEn: "Tier-2 Macro: Multi-Leg Transit Card",
    subtitleZh: "DemoTicketCard（起终点虚线轨、大号等宽时刻、隔日 +1d 与底栏定价）",
    subtitleEn: "DemoTicketCard (dashed route track, large tabular times, overnight +1d & dashed pricing footer)",
    mdx: `
<Col>
  <Title level={2}>Connecting Flight Itinerary</Title>
  <DemoTicketCard
    segments={[
      {
        mode: "flight",
        from: { name: "Zurich (ZRH T1)", time: "13:15", date: "Oct 18" },
        to: { name: "Helsinki (HEL T2)", time: "16:40" },
        duration: "2h 25m",
        tag: "Leg 1",
        details: "Alpine Air · AL 412 · Economy Flex"
      },
      {
        mode: "flight",
        from: { name: "Helsinki (HEL T2)", time: "18:15", date: "1h 35m transfer" },
        to: { name: "Tokyo Haneda (HND T3)", time: "11:20", date: "Oct 19", dayOffset: 1 },
        duration: "11h 05m",
        tag: "Leg 2",
        details: "Nordic Pacific · NP 073 · Economy Flex"
      }
    ]}
    price={{ amount: "940", currency: "EUR", unit: "/adult", original: "1,120", subtext: "1×23kg checked bag included" }}
    action={{ label: "Select Fare" }}
  />
</Col>
`.trim(),
  },

  // 17
  {
    id: "17-macro-timeline-weather-followup",
    sectionId: "macros",
    titleZh: "Tier-2 宏组合：时间线、天气、进度与追问",
    titleEn: "Tier-2 Macros: Timeline, Weather & Follow-Up",
    subtitleZh: "DemoTimeline + DemoWeatherCard + DemoProgress + DemoFollowUpBar（elevated + iconEnd）",
    subtitleEn: "DemoTimeline + DemoWeatherCard + DemoProgress + DemoFollowUpBar (elevated + iconEnd)",
    mdx: `
<Col>
  <DemoTimeline
    title="Studio Design Review Schedule"
    items={[
      { time: "09:30", title: "Token & Contrast Audit", detail: "Verify Light & Dark WCAG AA tokens across all 35 primitives.", badge: "Done" },
      { time: "11:00", title: "Hybrid Macro Negotiation", detail: "Benchmarks for static fold vs. client-latest prebundle hits.", badge: "Active" },
      { time: "14:30", title: "Snapshot Sign-Off", detail: "Review automated Light & Dark gallery export before release.", badge: "Next" }
    ]}
  />
  <DemoWeatherCard
    location="Zurich, CH"
    temp="18°"
    condition="Partly Sunny"
    range="11° / 20°"
    metrics={[
      { label: "Humidity", value: "54%" },
      { label: "Wind", value: "12 km/h" },
      { label: "UV Index", value: "4 Mod" }
    ]}
    forecast={[
      { day: "Today", cond: "Partly Sunny", low: "11°", high: "20°" },
      { day: "Tomorrow", cond: "Clear Sky", low: "10°", high: "22°" },
      { day: "Friday", cond: "Light Showers", low: "9°", high: "16°" }
    ]}
    tip="Light jacket recommended for evening lakeside walks."
  />
  <DemoProgress
    label="Gallery Primitive Coverage"
    percent={100}
    status="35 / 35 Ready"
    caption="All 30 Core + 5 Extended primitives verified across Light and Dark themes."
  />
  <DemoFollowUpBar
    title="Suggested Next Prompts"
    prompts={[
      "Compare static folding latency vs interactive sandbox mount",
      "Show how client-latest macro upgrades work offline"
    ]}
  />
</Col>
`.trim(),
  },

  // 18
  {
    id: "18-hybrid-macro-evolution",
    sectionId: "architecture",
    titleZh: "混合宏分发与客户端演进（v1 → v2）",
    titleEn: "Hybrid Macro Evolution (v1 → v2)",
    subtitleZh: "同一历史消息在 Server-Inline v1.0 与 Client-Latest Prebundle v2.0 间的无感升级对比",
    subtitleEn: "Same historical message rendered via v1.0 server-inline vs v2.0 client-latest prebundle upgrade",
    supportsMacroEvolutionToggle: true,
    mdx: `
<Col>
  <ShowcasePromoCard
    title="Solis Studio Lighting Bundle"
    subtitle="Precision anodized desk lamp paired with acoustic felt desk mat and braided USB-C cable."
    badge="In Stock"
    price="389"
    currency="$"
    originalPrice="465"
    ctaLabel="Explore Bundle"
    ctaUrl="https://example.org/bundles/solis-studio"
    image="${MEDIA.lamp}"
    features={["CRI 97+ Optics", "Solid Brass", "Zero-Flicker Driver"]}
  />
</Col>
`.trim(),
  },

  // 19
  {
    id: "19-host-context-reactive",
    sectionId: "architecture",
    titleZh: "HostContext 实时响应与状态保活",
    titleEn: "Live HostContext & State Preservation",
    subtitleZh: "切换 Light/Dark 时通过 updateHostContext 实时更新 theme/breakpoint/locale 且不重置 signal 状态",
    subtitleEn: "Flat HostContext monitor with updateHostContext updating theme, breakpoint & locale while preserving live signals",
    mdx: `
const count = signal(3);
const showDetail = signal(true);

<Col>
  <Row justify="between" align="center">
    <Title level={2}>Live Host Context</Title>
    <Badge color="secondary" pill={true}>
      {theme.value === "dark" ? "Dark Mode" : "Light Mode"}
    </Badge>
  </Row>
  <Text variant="caption" color="secondary">
    Toggle appearance in the top bar: theme.value updates in-place via updateHostContext without resetting the counter below.
  </Text>
  <Grid columns="sm">
    <Card variant="soft">
      <Text variant="micro" color="tertiary">theme</Text>
      <Text weight="semibold">{theme.value}</Text>
    </Card>
    <Card variant="soft">
      <Text variant="micro" color="tertiary">breakpoint</Text>
      <Text weight="semibold">{breakpoint.value}</Text>
    </Card>
    <Card variant="soft">
      <Text variant="micro" color="tertiary">locale</Text>
      <Text weight="semibold">{locale.value}</Text>
    </Card>
  </Grid>
  <Divider />
  <Row justify="between" align="center">
    <Col>
      <Text variant="caption" color="secondary">Preserved Sandbox Counter</Text>
      <Text variant="number-lg" color="default" tabularNums={true}>{count.value}</Text>
    </Col>
    <Row align="center">
      <Button variant="outline" color="secondary" pill={true} label="−1" onClick={() => { count.value = Math.max(0, count.value - 1); }} />
      <Button variant="solid" color="primary" pill={true} label="+1" onClick={() => { count.value = count.value + 1; }} />
      <Button variant="ghost" color="secondary" pill={true} label="Reset" onClick={() => { count.value = 3; }} />
    </Row>
  </Row>
  <Checkbox
    checked={showDetail.value}
    onChange={(v) => { showDetail.value = v; }}
    label="Show live contrast status"
  />
  {showDetail.value ? (
    <Card variant="soft">
      <Text variant="caption" color="secondary">
        {theme.value === "dark"
          ? "Active palette: Dark surface (#1C1C1E) with WCAG AA neutral contrast."
          : "Active palette: Light surface (#FFFFFF) with crisp hairline elevation."}
      </Text>
    </Card>
  ) : null}
</Col>
`.trim(),
  },

  // 20
  {
    id: "20-fallback-resilience",
    sectionId: "architecture",
    titleZh: "能力协商与无损 Markdown 兜底",
    titleEn: "Capability Gate & Markdown Fallback",
    subtitleZh: "当负载声明客户端尚未支持的 requiredPrimitives 时，安全降级渲染原生 fallbackMarkdown",
    subtitleEn: "Payload requiring an unavailable primitive degrades deterministically to flat native fallbackMarkdown",
    injectRequiredPrimitives: ["custom-3d-canvas"],
    fallbackMarkdown: `## Graceful Capability Degradation

This payload declares \`requiredPrimitives: ["custom-3d-canvas"]\`, which is not enabled on the current client runtime.

> Rather than crashing or showing a blank card, \`ProgramSessionController\` detects the missing capability before mounting the sandbox and switches cleanly to \`fallbackMarkdown\`.

- **Zero broken frames**: user still receives structured facts immediately.
- **Forward compatible**: newer clients enabling \`custom-3d-canvas\` render the interactive scene automatically.

| Check | Status | Behavior |
| --- | --- | --- |
| Capability Gate | Triggered | Missing \`custom-3d-canvas\` |
| Sandbox Mount | Skipped | 0 ms JS execution |
| User Surface | Native Markdown | Full typography & table parity |`,
    mdx: `
<Col>
  <Title level={2}>3D Scene Placeholder</Title>
  <Text color="secondary">
    Compiled with requiredPrimitives: ["custom-3d-canvas"] so clients without that capability fall back to native Markdown.
  </Text>
</Col>
`.trim(),
  },
];

function collectTagsFromStore(store) {
  const tags = new Set();
  for (const node of store.nodes.values()) {
    if (node.kind === "element" && node.type && node.type !== "root") {
      tags.add(node.type);
    }
  }
  return tags;
}

function evaluatePayloadPrimitives(payload, prebundledSourceMap = {}) {
  const store = new VirtualNodeStore();
  if (payload.body.mode === "static") {
    store.apply(payload.body.ops, payload.generation);
    return collectTagsFromStore(store);
  }
  let code = payload.body.code;
  if (payload.body.componentRefs && Object.keys(payload.body.componentRefs).length > 0) {
    const chunks = [];
    for (const name of Object.keys(payload.body.componentRefs).sort()) {
      const src = prebundledSourceMap[name];
      if (!src) {
        throw new Error(`Missing prebundled source for componentRef "${name}"`);
      }
      chunks.push(src);
    }
    code = chunks.join("\n") + "\n" + code;
  }
  const host = createSandboxHost({ maxContexts: 1 });
  const res = host.mount(
    `verify-${payload.programId}`,
    code,
    payload.body.constants,
    payload.asyncData
  );
  host.unmount(`verify-${payload.programId}`);
  if (res.error) {
    throw new Error(`Sandbox mount failed for ${payload.programId}: [${res.error.code}] ${res.error.message}`);
  }
  if (res.nodeErrors && res.nodeErrors.length > 0) {
    throw new Error(`Node render error in ${payload.programId}: ${JSON.stringify(res.nodeErrors)}`);
  }
  store.apply(res.ops, payload.generation);
  return collectTagsFromStore(store);
}

function stringifyEnumMap(raw) {
  if (!raw) return {};
  const out = {};
  for (const [k, vals] of Object.entries(raw)) {
    out[k] = vals.map(String);
  }
  return out;
}

function buildDesignSpec() {
  const themeSchema = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/schema/theme-tokens.schema.json"), "utf8")
  );
  const primitivesSchema = JSON.parse(
    readFileSync(resolve(REPO_ROOT, "spec/schema/primitives.schema.json"), "utf8")
  );

  const light = themeSchema.presets.light;
  const dark = themeSchema.presets.dark;
  const colorRoles = [
    { key: "textPrimary", roleZh: "主文字墨色 (WCAG AA)", roleEn: "Primary Ink (WCAG AA)" },
    { key: "textSecondary", roleZh: "次级说明墨色", roleEn: "Secondary Ink" },
    { key: "textTertiary", roleZh: "辅助元信息墨色", roleEn: "Tertiary Ink" },
    { key: "accentColor", roleZh: "主强调色 / 主要按钮填充", roleEn: "Primary Accent & Solid CTA" },
    { key: "onAccentColor", roleZh: "强调色上的前景色", roleEn: "Foreground on Accent" },
    { key: "cardSurface", roleZh: "顶层浮起卡片表面 (Depth 0)", roleEn: "Elevated Card Surface (Depth 0)" },
    { key: "cardSoftSurface", roleZh: "内嵌柔和表面 (Depth 1)", roleEn: "Recessed Soft Surface (Depth 1)" },
    { key: "tableHeaderSurface", roleZh: "表格表头底色", roleEn: "Table Header Surface" },
    { key: "cardBorder", roleZh: "卡片细描边", roleEn: "Card Hairline Border" },
    { key: "separatorColor", roleZh: "分隔线与列表割线", roleEn: "Divider & Hairline Rule" },
    { key: "infoColor", roleZh: "语义信息色 / 链接色", roleEn: "Semantic Info & Link" },
    { key: "successColor", roleZh: "正向增量 / 成功状态", roleEn: "Positive Delta & Success" },
    { key: "warningColor", roleZh: "警告 / 隔日提醒", roleEn: "Warning & Caution" },
    { key: "dangerColor", roleZh: "错误 / 危险操作", roleEn: "Error & Destructive" },
    { key: "discoveryColor", roleZh: "新特性 / 版本演进标记", roleEn: "Discovery & Upgrade" },
  ];

  const typoProps = themeSchema.properties.typography.properties;
  const radiiProps = themeSchema.properties.radii.properties;
  const sp = primitivesSchema.autoSpacing;

  const macroOnlyPurpose = {
    row: {
      purposeZh: "主轴弹性伸展（如多程路线虚线轨）",
      purposeEn: "Flexible main-axis expansion (e.g. dashed route tracks)",
    },
    col: {
      purposeZh: "横向行内占满剩余宽度",
      purposeEn: "Expand to fill remaining horizontal width inside rows",
    },
    icon: {
      purposeZh: "精确指示图标字号（xs 6pt / sm 12pt / md 16pt / lg 22pt）",
      purposeEn: "Exact indicator sizing (xs 6pt / sm 12pt / md 16pt / lg 22pt)",
    },
    image: {
      purposeZh: "左侧缩略图固定尺寸档位（thumb 96×128 / sm / md / lg / full）",
      purposeEn: "Fixed leading thumbnail & container sizing tiers",
    },
    button: {
      purposeZh: "浮起追问胶囊按钮（variant=\"elevated\"）与尾部引导图标（iconEnd）",
      purposeEn: "Floating suggestion chips (variant=\"elevated\") with trailing icon",
    },
  };

  const macroOnlyMatrix = PRIMITIVES.filter(
    (p) => (p.macroOnlyProps && p.macroOnlyProps.length > 0) || p.macroOnlyEnumValues
  ).map((p) => ({
    tag: p.tag,
    jsxName: p.jsxName,
    props: [...(p.macroOnlyProps ?? [])],
    enumValues: stringifyEnumMap(p.macroOnlyEnumValues),
    purposeZh: macroOnlyPurpose[p.tag]?.purposeZh ?? "",
    purposeEn: macroOnlyPurpose[p.tag]?.purposeEn ?? "",
  }));

  return {
    primitiveCount: 35,
    coreCount: 30,
    extendedCount: 5,
    summaryZh: "30 个核心原语 + 5 个扩展原语，由渲染器掌控自动间距、自适应深浅色令牌与两层编译可见性。",
    summaryEn: "30 Core + 5 Extended pure semantic primitives with renderer-owned auto-spacing, adaptive Light/Dark tokens, and two-level compiler visibility.",
    colors: {
      light: colorRoles.map((r) => ({
        name: r.key,
        value: String(light[r.key] ?? ""),
        roleZh: r.roleZh,
        roleEn: r.roleEn,
      })),
      dark: colorRoles.map((r) => ({
        name: r.key,
        value: String(dark[r.key] ?? ""),
        roleZh: r.roleZh,
        roleEn: r.roleEn,
      })),
      chartPaletteLight: [...light.chartPalette],
      chartPaletteDark: [...dark.chartPalette],
    },
    typography: [
      { token: "Title L1", sizePt: typoProps.title1Size.default, weight: "bold", sampleZh: "页面主标题", sampleEn: "Primary Heading" },
      { token: "Title L2", sizePt: typoProps.title2Size.default, weight: "semibold", sampleZh: "区块导览标题", sampleEn: "Section Heading" },
      { token: "Title L3", sizePt: typoProps.title3Size.default, weight: "semibold", sampleZh: "卡片标题", sampleEn: "Card Title" },
      { token: "Body", sizePt: typoProps.bodySize.default, weight: "regular", sampleZh: "清晰自然的正文阅读排版", sampleEn: "Readable body typography" },
      { token: "Caption", sizePt: typoProps.captionSize.default, weight: "regular", sampleZh: "次级说明与元信息", sampleEn: "Secondary caption copy" },
      { token: "Micro", sizePt: typoProps.microSize.default, weight: "medium", sampleZh: "时间戳与细粒度标注", sampleEn: "Micro metadata label" },
      { token: "Number LG", sizePt: typoProps.numberLgSize.default, weight: "bold", sampleZh: "12,480", sampleEn: "12,480" },
      { token: "Number MD", sizePt: typoProps.numberMdSize.default, weight: "bold", sampleZh: "98.6%", sampleEn: "98.6%" },
      { token: "Number SM", sizePt: typoProps.numberSmSize.default, weight: "semibold", sampleZh: "+14.2%", sampleEn: "+14.2%" },
    ],
    radii: [
      { token: "sm", radiusPt: radiiProps.sm.default, usageZh: "小徽章与代码标签", usageEn: "Compact badges & pills" },
      { token: "md", radiusPt: radiiProps.md.default, usageZh: "缩略图、输入框与小容器", usageEn: "Thumbnails, inputs & controls" },
      { token: "lg", radiusPt: radiiProps.lg.default, usageZh: "内嵌卡片与封面媒体", usageEn: "Inset cards & cover media" },
      { token: "xl", radiusPt: radiiProps.xl.default, usageZh: "强调区块表面", usageEn: "Feature surfaces" },
      { token: "card", radiusPt: radiiProps.card.default, usageZh: "顶层浮起卡片 & 地图", usageEn: "Top-level elevated cards & maps" },
      { token: "table", radiusPt: radiiProps.table.default, usageZh: "原生数据表格外框", usageEn: "Data table outer frame" },
    ],
    autoSpacing: [
      { rule: "beforeTitleDefault", spacingPt: sp.vertical.beforeTitleDefault, axis: "vertical", summaryZh: "新区块标题前呼吸留白", summaryEn: "Breathing room before a new section title" },
      { rule: "afterTitleToText", spacingPt: sp.vertical.afterTitleToText, axis: "vertical", summaryZh: "标题紧接正文引导间距", summaryEn: "Tight coupling between title and body copy" },
      { rule: "afterTitleDefault", spacingPt: sp.vertical.afterTitleDefault, axis: "vertical", summaryZh: "标题接组件/卡片间距", summaryEn: "Gap from title to controls or cards" },
      { rule: "beforeTextDefault", spacingPt: sp.vertical.beforeTextDefault, axis: "vertical", summaryZh: "正文段落前默认间距", summaryEn: "Default vertical gap before text" },
      { rule: "textToText", spacingPt: sp.vertical.textToText, axis: "vertical", summaryZh: "连续文本行紧凑排布", summaryEn: "Tight rhythm between adjacent text nodes" },
      { rule: "afterMediaDefault", spacingPt: sp.vertical.afterMediaDefault, axis: "vertical", summaryZh: "封面图片下方视觉缓冲", summaryEn: "Visual buffer below cover media" },
      { rule: "aroundDivider", spacingPt: sp.vertical.aroundDivider, axis: "vertical", summaryZh: "分隔线上下对称留白", summaryEn: "Balanced vertical spacing around dividers" },
      { rule: "horizontalDefault", spacingPt: sp.horizontal.default, axis: "horizontal", summaryZh: "横向 Row 默认元素间距", summaryEn: "Default horizontal spacing inside Row" },
      { rule: "controlToControl", spacingPt: sp.horizontal.controlToControl, axis: "horizontal", summaryZh: "相邻交互控件紧凑间距", summaryEn: "Tighter gap between adjacent controls" },
      { rule: "cardDefaultPadding", spacingPt: sp.cardPadding.default, axis: "inset", summaryZh: "顶层卡片内边距 (Depth 0)", summaryEn: "Top-level elevated card padding" },
      { rule: "cardSoftPadding", spacingPt: sp.cardPadding.soft, axis: "inset", summaryZh: "内嵌柔和卡片内边距 (Depth 1)", summaryEn: "Nested soft card padding" },
    ],
    macroOnlyMatrix,
    cardUsageGuidelines: [
      {
        id: "flat-default",
        doUseCard: false,
        titleEn: "Flat Response Canvas by Default",
        titleZh: "默认平铺响应画布",
        ruleEn: "Render prose, headings, Markdown, standalone tables, charts, maps, SVG, math, and standalone form controls directly in <Col>/<Row> with zero outer <Card>.",
        ruleZh: "正文、标题、Markdown、独立表格、图表、地图、SVG、公式与独立表单控件直接平铺于 <Col>/<Row>，禁止外层套 <Card>。",
      },
      {
        id: "discrete-entities",
        doUseCard: true,
        titleEn: "Discrete Entity Objects",
        titleZh: "独立实体对象",
        ruleEn: "Use <Card variant=\"default\"> for self-contained domain entities—product cards, transit tickets, weather/timeline units, promo items, and peer cards inside <Carousel> or <Grid>.",
        ruleZh: "商品卡、交通票据、天气/日程/进度单元、营销推广项以及 <Carousel>/<Grid> 中的并列项使用 <Card variant=\"default\">。",
      },
      {
        id: "bounded-mini-app",
        doUseCard: true,
        titleEn: "Bounded Interactive Mini-Apps",
        titleZh: "封闭交互微应用",
        ruleEn: "Use strictly ONE outer <Card variant=\"default\"> to frame a multi-control interactive widget (such as a capacity or pricing calculator) on the flat thread surface.",
        ruleZh: "多控件联动估算器等自包含微应用在平铺流中仅使用一层 <Card variant=\"default\"> 明确边界，避免双重嵌套。",
      },
      {
        id: "recessed-soft",
        doUseCard: true,
        titleEn: "Recessed Soft Panels",
        titleZh: "柔和内嵌分组",
        ruleEn: "Use <Card variant=\"soft\"> for quiet secondary containers such as KPI metric tiles, switched tab panel bodies, or subtle callouts.",
        ruleZh: "KPI 指标块、Tabs 切换面板内容区或轻量次级提示区使用 <Card variant=\"soft\">。",
      },
    ],
    hybridDistributionModes: [
      {
        id: "static-fold",
        titleZh: "服务端静态折叠",
        titleEn: "Server Static Fold",
        bandwidth: "0 B macro",
        runtime: "0 ms JS",
        summaryZh: "无状态宏在服务端直接求值为 6-op PatchOp[]，首帧原生直出零沙箱开销。",
        summaryEn: "Stateless macros evaluate on the server into 6-op PatchOp[] for frame-0 native rendering.",
      },
      {
        id: "prebundled",
        titleZh: "客户端预置演进 (client-latest)",
        titleEn: "Prebundled Evolution (client-latest)",
        bandwidth: "0 B macro",
        runtime: "JSC Sandbox",
        summaryZh: "历史消息通过 componentRefs 零流量命中客户端预置宏，随 App 升级自动演进体验。",
        summaryEn: "Historical messages resolve via componentRefs with zero macro bandwidth and evolve automatically on client upgrades.",
      },
      {
        id: "hash-cache",
        titleZh: "SHA-256 哈希缓存 (exact-hash)",
        titleEn: "SHA-256 Hash Cache (exact-hash)",
        bandwidth: "0 B on hit",
        runtime: "JSC Sandbox",
        summaryZh: "基于宏源码 SHA-256 摘要强一致协商，命中本地磁盘缓存免传输源码。",
        summaryEn: "Strict content-addressed negotiation matching client disk cache by SHA-256 digest.",
      },
      {
        id: "remote-cdn",
        titleZh: "远程 CDN 校验拉取",
        titleEn: "Remote Verified Fetch",
        bandwidth: "On-demand CDN",
        runtime: "CryptoKit + JSC",
        summaryZh: "超阈值大型宏按 URL 按需拉取，客户端 CryptoKit 校验 SHA-256 失败即 fail-closed。",
        summaryEn: "Large macros fetch on-demand by URL with fail-closed CryptoKit SHA-256 verification.",
      },
    ],
  };
}

function main() {
  const promoV2CompiledJs = compilePrebundledMacroJs("ShowcasePromoCard", SHOWCASE_PROMO_V2_DEF);
  const prebundledMacros = {
    ShowcasePromoCard: {
      version: SHOWCASE_PROMO_V2_DEF.version ?? "2.0.0",
      source: promoV2CompiledJs,
    },
  };
  const prebundledSourceMap = {
    ShowcasePromoCard: promoV2CompiledJs,
  };

  const canonicalTags = new Set(PRIMITIVES.map((p) => p.tag));
  const groupMap = Object.fromEntries(COMPONENT_GROUPS.map((g) => [g.id, g]));

  // 1. Compile all 35 primitives (`components`) with 2–3 curated presets each
  const seenCompTags = new Set();
  const components = [];
  let totalPresets = 0;

  for (const spec of COMPONENT_SPECS) {
    const prim = PRIMITIVE_BY_TAG.get(spec.tag);
    if (!prim) {
      throw new Error(`Unknown primitive tag in COMPONENT_SPECS: "${spec.tag}"`);
    }
    if (seenCompTags.has(spec.tag)) {
      throw new Error(`Duplicate primitive tag in COMPONENT_SPECS: "${spec.tag}"`);
    }
    seenCompTags.add(spec.tag);

    const group = groupMap[spec.groupId];
    if (!group) {
      throw new Error(`Unknown groupId "${spec.groupId}" on component "${spec.tag}"`);
    }
    if (!Array.isArray(spec.presets) || spec.presets.length < 2) {
      throw new Error(`Component "${spec.tag}" must have at least 2 curated presets`);
    }

    const compiledPresets = [];
    for (const preset of spec.presets) {
      const mdx = preset.mdx.trim();
      const { payload } = compileMdx(mdx, {
        programId: `comp-${spec.tag}-${preset.id}`,
        fallbackMarkdown: `${prim.jsxName} (${preset.labelEn})`,
        composites: DEMO_COMPOSITES,
        allowHtmlView: Boolean(spec.enableHtmlView),
        validateInitialRender: true,
        autoGenerateFallbackMarkdown: true,
      });
      parseUIProgramPayload(payload);
      const emittedTags = evaluatePayloadPrimitives(payload);
      if (!emittedTags.has(spec.tag)) {
        throw new Error(
          `Component preset "${spec.tag}/${preset.id}" did not emit primitive <${spec.tag}>! Emitted: [${[...emittedTags].join(", ")}]`
        );
      }
      compiledPresets.push({
        id: preset.id,
        labelZh: preset.labelZh,
        labelEn: preset.labelEn,
        mdx,
        payload,
      });
      totalPresets++;
    }

    components.push({
      tag: prim.tag,
      jsxName: prim.jsxName,
      tier: prim.tier,
      groupId: group.id,
      groupTitleZh: group.titleZh,
      groupTitleEn: group.titleEn,
      titleZh: spec.titleZh,
      titleEn: spec.titleEn,
      signature: spec.signature,
      summaryZh: spec.summaryZh,
      summaryEn: spec.summaryEn,
      allowedProps: prim.allowedProps.filter((p) => p !== "key"),
      enumProps: stringifyEnumMap(prim.enumProps),
      macroOnlyProps: [...(prim.macroOnlyProps ?? [])],
      macroOnlyEnumValues: stringifyEnumMap(prim.macroOnlyEnumValues),
      enableHtmlView: Boolean(spec.enableHtmlView),
      presets: compiledPresets,
    });
  }

  const missingComponents = [...canonicalTags].filter((t) => !seenCompTags.has(t)).sort();
  if (missingComponents.length > 0 || components.length !== 35) {
    throw new Error(
      `Component library must cover all 35 canonical primitives 1:1! count=${components.length}, missing=[${missingComponents.join(", ")}]`
    );
  }

  // 1b. Compile all 7 canonical Tier-2 Composite Extension Macros (`macros`)
  const canonicalMacroNames = new Set(Object.keys(CANONICAL_MACROS));
  const seenMacroTags = new Set();
  const macros = [];
  let totalMacroPresets = 0;

  for (const spec of MACRO_SPECS) {
    if (!canonicalMacroNames.has(spec.tag)) {
      throw new Error(`Unknown canonical macro in MACRO_SPECS: "${spec.tag}"`);
    }
    if (seenMacroTags.has(spec.tag)) {
      throw new Error(`Duplicate canonical macro in MACRO_SPECS: "${spec.tag}"`);
    }
    seenMacroTags.add(spec.tag);

    if (!Array.isArray(spec.presets) || spec.presets.length < 2) {
      throw new Error(`Macro "${spec.tag}" must have at least 2 curated presets`);
    }

    const compiledPresets = [];
    for (const preset of spec.presets) {
      const mdx = preset.mdx.trim();
      if (!mdx.includes(`<${spec.tag}`)) {
        throw new Error(`Macro preset "${spec.tag}/${preset.id}" must invoke <${spec.tag}>`);
      }
      const { payload } = compileMdx(mdx, {
        programId: `macro-${spec.tag.toLowerCase()}-${preset.id}`,
        fallbackMarkdown: `${spec.jsxName} (${preset.labelEn})`,
        composites: DEMO_COMPOSITES,
        validateInitialRender: true,
        autoGenerateFallbackMarkdown: true,
      });
      parseUIProgramPayload(payload);
      const emittedTags = evaluatePayloadPrimitives(payload);
      if (emittedTags.size === 0) {
        throw new Error(`Macro preset "${spec.tag}/${preset.id}" rendered zero primitive nodes`);
      }
      compiledPresets.push({
        id: preset.id,
        labelZh: preset.labelZh,
        labelEn: preset.labelEn,
        mdx,
        payload,
      });
      totalMacroPresets++;
    }

    macros.push({
      tag: spec.tag,
      jsxName: spec.jsxName,
      tier: "macro",
      groupId: MACRO_GROUP.id,
      groupTitleZh: MACRO_GROUP.titleZh,
      groupTitleEn: MACRO_GROUP.titleEn,
      titleZh: spec.titleZh,
      titleEn: spec.titleEn,
      signature: spec.signature,
      summaryZh: spec.summaryZh,
      summaryEn: spec.summaryEn,
      allowedProps: [...(spec.allowedProps ?? [])],
      enumProps: stringifyEnumMap(spec.enumProps),
      macroOnlyProps: [],
      macroOnlyEnumValues: {},
      enableHtmlView: false,
      presets: compiledPresets,
    });
  }

  const missingMacros = [...canonicalMacroNames].filter((n) => !seenMacroTags.has(n)).sort();
  if (missingMacros.length > 0 || macros.length !== 7) {
    throw new Error(
      `Macro library must cover all 7 canonical Tier-2 macros 1:1! count=${macros.length}, missing=[${missingMacros.join(", ")}]`
    );
  }

  // 2. Compile all 20 rich end-to-end scenarios (`items`)
  const globalCovered = new Set();
  const items = [];

  for (const spec of SCENE_SPECS) {
    const compileOpts = {
      programId: spec.id,
      fallbackMarkdown: spec.fallbackMarkdown ?? `${spec.titleEn}: ${spec.subtitleEn}`,
      composites: DEMO_COMPOSITES,
      allowHtmlView: spec.allowHtmlView ?? false,
      validateInitialRender: true,
      autoGenerateFallbackMarkdown: !spec.fallbackMarkdown,
    };

    const compiled = compileMdx(spec.mdx, compileOpts);
    let payload = compiled.payload;
    if (spec.injectRequiredPrimitives) {
      payload = {
        ...payload,
        requiredPrimitives: [...spec.injectRequiredPrimitives],
      };
    }

    parseUIProgramPayload(payload);
    const itemTags = evaluatePayloadPrimitives(payload);

    let evolvedPayload = null;
    if (spec.supportsMacroEvolutionToggle) {
      const evolvedCompiled = compileMdx(spec.mdx, {
        ...compileOpts,
        programId: `${spec.id}-v2`,
        clientCapabilities: {
          prebundledMacros: ["ShowcasePromoCard"],
        },
      });
      evolvedPayload = evolvedCompiled.payload;
      parseUIProgramPayload(evolvedPayload);
      const ref = evolvedPayload.body.mode === "interactive"
        ? evolvedPayload.body.componentRefs?.ShowcasePromoCard
        : undefined;
      if (!ref || ref.resolution !== "client-latest") {
        throw new Error(`Expected client-latest componentRef on evolvedPayload for ${spec.id}`);
      }
      const evolvedTags = evaluatePayloadPrimitives(evolvedPayload, prebundledSourceMap);
      for (const t of evolvedTags) itemTags.add(t);
    }

    const canonicalItemTags = [...itemTags].filter((t) => canonicalTags.has(t)).sort();
    for (const t of canonicalItemTags) globalCovered.add(t);

    items.push({
      id: spec.id,
      sectionId: spec.sectionId,
      titleZh: spec.titleZh,
      titleEn: spec.titleEn,
      subtitleZh: spec.subtitleZh,
      subtitleEn: spec.subtitleEn,
      primitives: canonicalItemTags,
      enableHtmlView: Boolean(spec.enableHtmlView),
      supportsMacroEvolutionToggle: Boolean(spec.supportsMacroEvolutionToggle),
      mdx: spec.mdx,
      payload,
      evolvedPayload,
    });
  }

  const missingPrimitives = [...canonicalTags].filter((t) => !globalCovered.has(t)).sort();
  if (missingPrimitives.length > 0) {
    throw new Error(
      `Scenarios do not cover all 35 canonical primitives! Missing: ${missingPrimitives.join(", ")}`
    );
  }

  const catalog = {
    schemaVersion: 2,
    coveredPrimitives: [...globalCovered].sort(),
    componentGroups: COMPONENT_GROUPS,
    components,
    macros,
    sections: SECTIONS,
    prebundledMacros,
    items,
    designSpec: buildDesignSpec(),
  };

  const json = JSON.stringify(catalog, null, 2) + "\n";

  // Product purity, citation-scheme, & local-path check
  const lowerJson = json.toLowerCase();
  for (const term of FORBIDDEN_TERMS) {
    if (lowerJson.includes(term)) {
      throw new Error(`Product purity violation: forbidden term "${term}" found in generated catalog`);
    }
  }
  const citationLeak = DISALLOWED_CITATION_SCHEME_RE.exec(json);
  if (citationLeak) {
    throw new Error(`Non-standard citation URL scheme "${citationLeak[0]}" leaked into generated catalog`);
  }
  const localPrefixes = [
    ["/", "Users", "/"].join(""),
    ["/", "home", "/"].join(""),
    ["C:", "\\", "Users", "\\"].join(""),
  ];
  for (const prefix of localPrefixes) {
    if (json.includes(prefix)) {
      throw new Error(`Local absolute user path ("${prefix}") leaked into generated catalog`);
    }
  }

  mkdirSync(dirname(OUTPUT_PATH), { recursive: true });
  writeFileSync(OUTPUT_PATH, json, "utf8");

  const staticCount = items.filter((i) => i.payload.body.mode === "static").length;
  const interactiveCount = items.length - staticCount;
  const groupSummary = COMPONENT_GROUPS.map(
    (g) => `${g.id}=${components.filter((c) => c.groupId === g.id).length}`
  ).join(", ");
  console.log(
    `[gallery:catalog] Schema v2 written: ${components.length}/35 components (${groupSummary}, ${totalPresets} presets) + ${macros.length}/7 macros (${totalMacroPresets} presets) + ${items.length} scenes (${staticCount} static, ${interactiveCount} interactive, 35/35 covered) -> ${OUTPUT_PATH}`
  );
}

main();
