/**
 * All 37 canonical Intelligent UI primitive definitions & curated presets
 * for the IUIGallery workbench `Primitives (37)` library.
 *
 * Design discipline:
 *  - Flat by default: non-entity primitives render directly on the response canvas without
 *    an outer `<Card>` wrapper. `<Card>` is reserved strictly for `<Card>` demos, peer items
 *    in `<Carousel>`/`<Grid>`, selectable entity cards, and recessed `variant="soft"` panels.
 *  - Crisp, idiomatic English documentation and presets across all 4 groups (9 + 7 + 15 + 6 = 37).
 */
import { MEDIA } from "./gallery-macros.mjs";

export const COMPONENT_GROUPS = [
  { id: "layout", titleZh: "布局", titleEn: "Layout" },
  { id: "content-media", titleZh: "内容与媒体", titleEn: "Content & Media" },
  { id: "interactive-form", titleZh: "交互与表单", titleEn: "Interactive & Forms" },
  { id: "extended", titleZh: "扩展原语", titleEn: "Extended Primitives" },
];

export const COMPONENT_SPECS = [
  // =========================================================================
  // 1. Layout (9)
  // =========================================================================
  {
    tag: "col",
    groupId: "layout",
    titleZh: "纵向布局",
    titleEn: "Vertical stack",
    signature: '<Col align="start|center|end|stretch" justify="start|center|end|between" surface="clear|subtle|elevated" radius="none|sm|md|lg|xl|full">',
    summaryZh: "纵向排列子元素，并由渲染器根据相邻节点语义自动计算最佳间距。在 Tier-2 宏内额外支持 grow 属性占满行内剩余宽度。",
    summaryEn: "Stacks children vertically with renderer-owned contextual spacing between sibling primitives. Unlocks `grow` inside Tier-2 host macros to fill remaining width in a Row.",
    presets: [
      {
        id: "continuous-reading",
        labelZh: "连续阅读",
        labelEn: "Continuous reading",
        mdx: `<Col>
  <Title level={2}>Morning Pour-Over Guide</Title>
  <Text color="secondary">
    Col applies contextual vertical rhythm automatically—tight spacing from headings to copy, balanced separation across sections, and zero manual gap props.
  </Text>
  <Divider />
  <Title level={3}>Brewing Parameters</Title>
  <Text>1. Use a 1:15 coffee-to-water ratio with medium-fine grind at 92°C.</Text>
  <Text>2. Bloom for 30 seconds to degas, then pour steadily in two concentric pulses.</Text>
  <Text variant="caption" color="tertiary">Target total drawdown: 2m 15s for crisp clarity.</Text>
</Col>`,
      },
      {
        id: "layered-surfaces",
        labelZh: "表面分层",
        labelEn: "Subtle surface rows",
        mdx: `<Col>
  <Title level={3}>Build Pipeline Summary</Title>
  <Col surface="subtle" radius="md">
    <Text variant="caption" color="secondary">Compiler Guard</Text>
    <Text weight="semibold">37 semantic primitives validated with unified incremental Tree Diff</Text>
  </Col>
  <Col surface="subtle" radius="md">
    <Text variant="caption" color="secondary">Cross-Platform Runtime</Text>
    <Text weight="semibold">Byte-exact SHA-256 parity across TypeScript and Swift</Text>
  </Col>
</Col>`,
      },
      {
        id: "alignment-modes",
        labelZh: "居中对齐",
        labelEn: "Centered summary",
        mdx: `<Col align="center">
  <Badge color="secondary" pill={true}>align="center"</Badge>
  <Title level={2} textAlign="center">30-Day Availability</Title>
  <Text variant="number-lg" color="default" tabularNums={true}>99.98%</Text>
  <Text variant="caption" color="secondary" textAlign="center">Global edge routing uptime across 7 regions</Text>
  <Button variant="solid" color="primary" pill={true} label="View Report" action={{ type: \"continue_conversation\", payload: { message: "Show 30-day availability breakdown" } }} />
</Col>`,
      },
    ],
  },

  {
    tag: "row",
    groupId: "layout",
    titleZh: "横向布局",
    titleEn: "Horizontal row",
    signature: '<Row align="start|center|end|stretch|baseline" justify="start|center|end|between|around|evenly" wrap="nowrap|wrap">',
    summaryZh: "横向排列子元素，支持基线对齐、两端分布与自动换行流式布局。在 Tier-2 宏内额外支持 grow 属性进行主轴弹性填充。",
    summaryEn: "Arranges children horizontally with baseline numeral alignment, space-between distribution, and wrapping flow. Unlocks `grow` inside Tier-2 host macros.",
    presets: [
      {
        id: "header-bar",
        labelZh: "两端分布栏",
        labelEn: "Space-between header",
        mdx: `<Col>
  <Row justify="between" align="center">
    <Row align="center">
      <Icon name="sparkles" color="secondary" />
      <Title level={3}>Cluster Latency</Title>
    </Row>
    <Badge color="secondary" pill={true}>Operational</Badge>
  </Row>
  <Divider />
  <Row justify="between" align="baseline">
    <Row align="baseline">
      <Text variant="number-lg" color="default" tabularNums={true}>14.2</Text>
      <Text variant="caption" color="secondary">ms P50</Text>
    </Row>
    <Text variant="caption" color="success" weight="semibold">-12% vs yesterday</Text>
  </Row>
</Col>`,
      },
      {
        id: "wrap-chips",
        labelZh: "流式换行标签",
        labelEn: "Wrapping tag row",
        mdx: `<Col>
  <Title level={3}>Runtime Capabilities</Title>
  <Row wrap="wrap">
    <Badge color="secondary" pill={true}>Incremental diff</Badge>
    <Badge color="secondary" pill={true}>Reactive signals</Badge>
    <Badge color="secondary" pill={true}>Server macros</Badge>
    <Badge color="secondary" pill={true}>Step budget</Badge>
    <Badge color="secondary" pill={true}>Adaptive theme</Badge>
    <Badge color="secondary" pill={true}>VoiceOver</Badge>
  </Row>
</Col>`,
      },
    ],
  },

  {
    tag: "grid",
    groupId: "layout",
    titleZh: "响应式网格",
    titleEn: "Adaptive grid",
    signature: '<Grid columns="sm|md|lg">',
    summaryZh: "按语义列宽档位（sm / md / lg）自适应排布多列子元素，自动适配窄屏与宽屏画布。",
    summaryEn: "Responsive multi-column grid driven by semantic density tokens (`sm`, `md`, `lg`) that adapt cleanly across compact and wide viewports.",
    presets: [
      {
        id: "kpi-sm",
        labelZh: "紧凑指标栅格 (sm)",
        labelEn: "Compact metric grid (sm)",
        mdx: `<Grid columns="sm">
  <Card variant="soft">
    <Text variant="micro" color="tertiary">Primitives</Text>
    <Text variant="number-lg" tabularNums={true}>37</Text>
    <Badge color="secondary" pill={true}>Core + Ext</Badge>
  </Card>
  <Card variant="soft">
    <Text variant="micro" color="tertiary">Patch Ops</Text>
    <Text variant="number-lg" tabularNums={true}>6</Text>
    <Badge color="secondary" pill={true}>Tree Diff</Badge>
  </Card>
  <Card variant="soft">
    <Text variant="micro" color="tertiary">Step Budget</Text>
    <Text variant="number-lg" tabularNums={true}>50k</Text>
    <Badge color="secondary" pill={true}>Guarded</Badge>
  </Card>
</Grid>`,
      },
      {
        id: "media-md",
        labelZh: "双列图卡 (md)",
        labelEn: "Two-column cards (md)",
        mdx: `<Grid columns="md">
  <Card variant="default">
    <Image src="${MEDIA.lamp}" alt="Desk Lamp" aspectRatio={1.5} fit="cover" radius="md" />
    <Title level={3}>Solis Lamp</Title>
    <Text variant="caption" color="secondary">Anodized aluminum · 2700K</Text>
  </Card>
  <Card variant="default">
    <Image src="${MEDIA.espresso}" alt="Espresso Maker" aspectRatio={1.5} fit="cover" radius="md" />
    <Title level={3}>Linea Brewer</Title>
    <Text variant="caption" color="secondary">Dual-boiler PID stability</Text>
  </Card>
</Grid>`,
      },
    ],
  },

  {
    tag: "card",
    groupId: "layout",
    titleZh: "卡片容器",
    titleEn: "Elevated surface",
    signature: '<Card variant="default|soft|clear">',
    summaryZh: "仅用于独立实体对象（商品、票据、轮播项）或封闭交互微应用；顶层 default 呈浮起表面，嵌套层级自动降级为 soft 内凹表面。",
    summaryEn: "Reserved for discrete entity objects (products, tickets, carousel items) or bounded interactive mini-apps. Top-level `default` renders elevated; nested cards automatically recess to `soft`.",
    presets: [
      {
        id: "adaptive-depth",
        labelZh: "层级深度自适应",
        labelEn: "Adaptive depth nesting",
        mdx: `<Card variant="default">
  <Row justify="between" align="center">
    <Title level={3}>Depth 0 · Elevated Card</Title>
    <Badge color="secondary" pill={true}>default</Badge>
  </Row>
  <Text variant="caption" color="secondary">Use default cards for discrete objects; nested containers automatically step down to a quiet recessed surface.</Text>
  <Card variant="soft">
    <Row justify="between" align="center">
      <Text weight="semibold">Depth 1 · Recessed Group</Text>
      <Badge color="secondary">soft</Badge>
    </Row>
    <Text variant="caption" color="secondary">No manual border overrides or padding math required in Light or Dark mode.</Text>
  </Card>
</Card>`,
      },
      {
        id: "soft-panel",
        labelZh: "柔和内嵌块",
        labelEn: "Soft callout surface",
        mdx: `<Card variant="soft">
  <Row justify="between" align="center">
    <Text weight="semibold">Recessed Summary Panel</Text>
    <Badge color="secondary">soft</Badge>
  </Row>
  <Text variant="caption" color="secondary">Ideal for quiet secondary context, tab panels, or grouped KPI tiles on a flat response canvas.</Text>
</Card>`,
      },
      {
        id: "clear-framing",
        labelZh: "透明语义编组",
        labelEn: "Clear borderless group",
        mdx: `<Card variant="clear">
  <Title level={2}>Borderless Framing</Title>
  <Text color="secondary">Use variant="clear" to preserve vertical auto-spacing rhythm without drawing any visual card box.</Text>
  <Divider />
  <Row justify="between" align="center">
    <Text variant="caption" color="tertiary">Updated 10:30 UTC</Text>
    <Badge color="secondary" pill={true}>Synced</Badge>
  </Row>
</Card>`,
      },
    ],
  },

  {
    tag: "carousel",
    groupId: "layout",
    titleZh: "横向滚动",
    titleEn: "Horizontal snap",
    signature: '<Carousel snap="mandatory|proximity" snapAlign="start|center|end" activeIndex={0}>',
    summaryZh: "横向吸附轮播容器，自动统一子卡片高度并提供边缘露边提示，适合多方案横向对比。",
    summaryEn: "Horizontal snap-scrolling strip with equal-height card framing and subtle peek affordance for side-by-side entity comparison.",
    presets: [
      {
        id: "mandatory-snap",
        labelZh: "强吸附对比卡",
        labelEn: "Mandatory snap cards",
        mdx: `<Carousel snap="mandatory" snapAlign="start">
  <Card variant="default">
    <Image src="${MEDIA.lamp}" alt="Desk Lamp" aspectRatio={1.777} fit="cover" radius="lg" />
    <Title level={3}>Solis Brass Desk Lamp</Title>
    <Text variant="caption" color="secondary">Stepless rotary dimmer with glare-free CRI 97+ optics.</Text>
    <Button variant="solid" color="primary" block={true} label="Inspect" action={{ type: \"continue_conversation\", payload: { message: "Compare Solis Lamp specs" } }} />
  </Card>
  <Card variant="default">
    <Image src="${MEDIA.espresso}" alt="Espresso Machine" aspectRatio={1.777} fit="cover" radius="lg" />
    <Title level={3}>Linea Compact Brewer</Title>
    <Text variant="caption" color="secondary">Dual-boiler PID thermal stability in a quiet steel chassis.</Text>
    <Button variant="outline" color="primary" block={true} label="Inspect" action={{ type: \"continue_conversation\", payload: { message: "Compare Linea Brewer specs" } }} />
  </Card>
  <Card variant="default">
    <Image src="${MEDIA.headphones}" alt="Headphones" aspectRatio={1.777} fit="cover" radius="lg" />
    <Title level={3}>Aether Reference Monitor</Title>
    <Text variant="caption" color="secondary">Open-back planar drivers tuned for neutral studio mixing.</Text>
    <Button variant="soft" color="primary" block={true} label="Inspect" action={{ type: \"continue_conversation\", payload: { message: "Compare Aether Monitor specs" } }} />
  </Card>
</Carousel>`,
      },
      {
        id: "proximity-strip",
        labelZh: "自由惯性画廊",
        labelEn: "Proximity media strip",
        mdx: `<Carousel snap="proximity" snapAlign="center">
  <Card variant="default">
    <Image src="${MEDIA.coastal}" alt="Coastal Pavilion" aspectRatio={1.777} fit="cover" radius="md" />
    <Text variant="caption" weight="semibold">Lakeside Glass Pavilion · 01</Text>
  </Card>
  <Card variant="default">
    <Image src="${MEDIA.studio}" alt="Studio Space" aspectRatio={1.777} fit="cover" radius="md" />
    <Text variant="caption" weight="semibold">Daylight Design Atelier · 02</Text>
  </Card>
</Carousel>`,
      },
    ],
  },

  {
    tag: "stack",
    groupId: "layout",
    titleZh: "叠层容器",
    titleEn: "Overlay stack",
    signature: "<Stack block={true}>...</Stack>",
    summaryZh: "Z 轴层叠布局容器，与 StackItem 搭配在图片或媒体上精准叠加角标与浮层标签。",
    summaryEn: "Z-axis overlay container paired with `StackItem` to anchor corner pills and badges cleanly over media.",
    presets: [
      {
        id: "hero-overlay",
        labelZh: "封面双角标叠加",
        labelEn: "Media corner overlays",
        mdx: `<Col>
  <Stack block={true}>
    <Image src="${MEDIA.coastal}" alt="Coastal Pavilion" aspectRatio={1.777} fit="cover" radius="lg" />
    <StackItem placement="top-start">
      <Badge color="secondary" variant="solid" pill={true}>Featured</Badge>
    </StackItem>
    <StackItem placement="bottom-end">
      <Badge color="secondary" variant="solid" pill={true}>16:9 Media</Badge>
    </StackItem>
  </Stack>
  <Title level={3}>Lakeside Glass Pavilion</Title>
  <Text variant="caption" color="secondary">Anchor badges over artwork without hardcoded pixel coordinates.</Text>
</Col>`,
      },
      {
        id: "spotlight-card",
        labelZh: "商品评分浮标",
        labelEn: "Rating overlay",
        mdx: `<Stack block={true}>
  <Image src="${MEDIA.lamp}" alt="Desk Lamp" aspectRatio={1.777} fit="cover" radius="lg" />
  <StackItem placement="top-end">
    <Badge color="secondary" variant="solid" pill={true}>★ 4.9</Badge>
  </StackItem>
</Stack>`,
      },
    ],
  },

  {
    tag: "stack-item",
    groupId: "layout",
    titleZh: "叠层定位项",
    titleEn: "Stack anchor",
    signature: '<StackItem placement="top-start|top-end|bottom-start|bottom-end|center-center" decorative={false}>',
    summaryZh: "定义 Stack 内部九宫格锚点定位，支持 decorative 标记纯视觉浮层以优化无障碍朗读。",
    summaryEn: "Anchors an overlay child to any of 9 semantic placements inside `Stack`, with optional `decorative` exclusion for screen readers.",
    presets: [
      {
        id: "four-corners",
        labelZh: "四角锚点演示",
        labelEn: "Corner placements",
        mdx: `<Stack block={true}>
  <Image src="${MEDIA.studio}" alt="Design Studio" aspectRatio={1.35} fit="cover" radius="lg" />
  <StackItem placement="top-start"><Badge color="secondary" variant="solid">top-start</Badge></StackItem>
  <StackItem placement="top-end"><Badge color="secondary" variant="solid">top-end</Badge></StackItem>
  <StackItem placement="bottom-start"><Badge color="secondary" variant="solid">bottom-start</Badge></StackItem>
  <StackItem placement="bottom-end"><Badge color="secondary" variant="solid">bottom-end</Badge></StackItem>
</Stack>`,
      },
      {
        id: "center-decorative",
        labelZh: "居中装饰标记",
        labelEn: "Decorative center pill",
        mdx: `<Stack block={true}>
  <Image src="${MEDIA.headphones}" alt="Headphones" aspectRatio={1.777} fit="cover" radius="lg" />
  <StackItem placement="center-center" decorative={true}>
    <Badge color="secondary" variant="solid" pill={true}>Studio Reference</Badge>
  </StackItem>
</Stack>`,
      },
    ],
  },

  {
    tag: "divider",
    groupId: "layout",
    titleZh: "分隔线",
    titleEn: "Hairline rule",
    signature: '<Divider orientation="horizontal|vertical" variant="solid|dashed" />',
    summaryZh: "语义视觉分隔线，支持横向/纵向与实线/虚线变体，常用于内容分区、票据底栏与指标列分隔。",
    summaryEn: "Semantic horizontal or vertical hairline divider supporting `solid` and `dashed` variants for section breaks and receipts.",
    presets: [
      {
        id: "solid-dashed",
        labelZh: "实线与票据虚线",
        labelEn: "Solid & dashed rules",
        mdx: `<Col>
  <Row justify="between" align="center">
    <Text weight="semibold">Order Summary</Text>
    <Badge color="secondary" pill={true}>Confirmed</Badge>
  </Row>
  <Divider variant="solid" />
  <Row justify="between"><Text variant="caption" color="secondary">Solis Desk Lamp × 1</Text><Text variant="caption" tabularNums={true}>$340</Text></Row>
  <Row justify="between"><Text variant="caption" color="secondary">Studio Shipping</Text><Text variant="caption" color="secondary">Free</Text></Row>
  <Divider variant="dashed" />
  <Row justify="between" align="baseline">
    <Text weight="semibold">Total</Text>
    <Text variant="number-md" color="default" tabularNums={true}>$340</Text>
  </Row>
</Col>`,
      },
      {
        id: "vertical-split",
        labelZh: "行内竖向分隔",
        labelEn: "Vertical split row",
        mdx: `<Row align="stretch" justify="around">
  <Col align="center">
    <Text variant="micro" color="tertiary">Core</Text>
    <Text variant="number-md" tabularNums={true}>32</Text>
  </Col>
  <Divider orientation="vertical" />
  <Col align="center">
    <Text variant="micro" color="tertiary">Extended</Text>
    <Text variant="number-md" tabularNums={true}>6</Text>
  </Col>
  <Divider orientation="vertical" />
  <Col align="center">
    <Text variant="micro" color="tertiary">Primitives</Text>
    <Text variant="number-md" tabularNums={true}>38</Text>
  </Col>
</Row>`,
      },
    ],
  },

  {
    tag: "message-break",
    groupId: "layout",
    titleZh: "消息分段",
    titleEn: "Message segment break",
    signature: "<MessageBreak />",
    summaryZh: "纯结构分段标记（兼容 `<message_break/>`），将单条回复拆分为多个逻辑气泡，共享同一个沙箱与状态，并自动忽略空分组；视觉分隔线请继续使用 `<Divider />`。",
    summaryEn: "Structural boundary (also accepts `<message_break/>`) that splits one response into multiple host-styled message segments sharing a single sandbox and state while ignoring empty groups.",
    presets: [
      {
        id: "multi-bubble",
        labelZh: "多段回复与共享状态",
        labelEn: "Multi-segment shared state",
        mdx: `const pick = signal("A");

推荐以下两个精选方案。

<MessageBreak />

<Row>
  <Button label="方案 A" variant={pick.value === "A" ? "solid" : "soft"} onClick={() => pick.set("A")} />
  <Button label="方案 B" variant={pick.value === "B" ? "solid" : "soft"} onClick={() => pick.set("B")} />
</Row>

<MessageBreak />

<Text variant="caption" color="secondary">{"当前已跨段同步选择：方案 " + pick.value}</Text>`,
      },
      {
        id: "snake-alias-empty-guard",
        labelZh: "兼容别名与空段忽略",
        labelEn: "Alias & empty-group guard",
        mdx: `<message_break/>

先看核心结论。

<message_break/>
<MessageBreak />

<Card variant="soft">
  <Text weight="semibold">主体卡片</Text>
  <Divider />
  <Text variant="caption" color="secondary">Divider 仅作卡片内视觉分隔，MessageBreak 负责外部分段。</Text>
</Card>

<MessageBreak />`,
      },
    ],
  },

  {
    tag: "spacer",
    groupId: "layout",
    titleZh: "弹性占位",
    titleEn: "Flexible spacer",
    signature: "<Spacer />",
    summaryZh: "在 Row 或 Col 内吸收剩余主轴空间，将两侧元素自然推向两端，并在 Markdown 导出时自动省略。",
    summaryEn: "Expands to fill available space along the parent stack axis and omits itself cleanly from plain-text copy export.",
    presets: [
      {
        id: "push-apart",
        labelZh: "标题栏左右推开",
        labelEn: "Leading & trailing push",
        mdx: `<Col>
  <Row align="center">
    <Icon name="globe" color="secondary" />
    <Title level={3}>Edge Regions</Title>
    <Spacer />
    <Badge color="secondary" pill={true}>7 / 7 Online</Badge>
  </Row>
  <Divider />
  <Row align="center">
    <Text variant="caption" color="secondary">Last checked 2 minutes ago</Text>
    <Spacer />
    <Button variant="ghost" color="primary" label="Refresh" action={{ type: \"continue_conversation\", payload: { message: "Refresh edge health check" } }} />
  </Row>
</Col>`,
      },
      {
        id: "footer-buttons",
        labelZh: "底栏动作分离",
        labelEn: "Split action bar",
        mdx: `<Col>
  <Text>Promote this release channel to Staged 25% rollout?</Text>
  <Row align="center">
    <Button variant="ghost" color="secondary" label="Cancel" action={{ type: \"continue_conversation\", payload: { message: "Cancel rollout" } }} />
    <Spacer />
    <Button variant="solid" color="primary" pill={true} label="Confirm" action={{ type: \"continue_conversation\", payload: { message: "Confirm Staged 25% rollout" } }} />
  </Row>
</Col>`,
      },
    ],
  },

  // =========================================================================
  // 2. Content & Media (7)
  // =========================================================================
  {
    tag: "title",
    groupId: "content-media",
    titleZh: "标题",
    titleEn: "Section heading",
    signature: '<Title level={1|2|3} maxLines={2} truncate={false} tabularNums={false} textAlign="start|center|end">',
    summaryZh: "三级语义标题原语（L1 20.5pt / L2 18.5pt / L3 16.5pt），自动注入无障碍 Header 特征并支持等宽数字与截断。",
    summaryEn: "Three-level semantic heading primitive with accessibility header traits, optional `tabularNums`, and single- or multi-line truncation.",
    presets: [
      {
        id: "levels",
        labelZh: "三级标题阶梯",
        labelEn: "Hierarchy (levels 1–3)",
        mdx: `<Col>
  <Title level={1}>Level 1 · Document Heading</Title>
  <Title level={2}>Level 2 · Section Header</Title>
  <Title level={3}>Level 3 · Compact Subsection</Title>
  <Divider />
  <Title level={2} tabularNums={true}>Q4 2026 Throughput Report</Title>
</Col>`,
      },
      {
        id: "truncate-align",
        labelZh: "截断与对齐",
        labelEn: "Truncation & alignment",
        mdx: `<Col>
  <Title level={3} maxLines={1} truncate={true}>Long heading demonstrating deterministic single-line truncation with trailing ellipsis</Title>
  <Divider />
  <Title level={3} textAlign="center">Centered Heading</Title>
  <Title level={3} textAlign="end">Trailing Heading</Title>
</Col>`,
      },
    ],
  },

  {
    tag: "text",
    groupId: "content-media",
    titleZh: "文本与数字",
    titleEn: "Body & numerals",
    signature: '<Text variant="body|caption|micro|number-sm|number-md|number-lg" color="default|secondary|tertiary|success|warning|danger|info" weight="normal|medium|semibold|bold">',
    summaryZh: "覆盖正文、说明、微标签及三档大号等宽数字排版；常规内容保持中性墨色，语义色仅用于状态与增减幅。",
    summaryEn: "Body, caption, micro, and tabular display numerals. Keep copy and figures neutral by default; reserve semantic colors strictly for deltas, links, and status.",
    presets: [
      {
        id: "scale",
        labelZh: "字阶与数字展示",
        labelEn: "Type & numeral scale",
        mdx: `<Col>
  <Text variant="body">Body copy (16 pt) scales cleanly with Dynamic Type and adaptive WCAG AA contrast.</Text>
  <Text variant="caption" color="secondary">Caption text (13.5 pt) carries supporting context and secondary metadata.</Text>
  <Text variant="micro" color="tertiary">MICRO LABEL (12 PT) · UPDATED 2026-12-27 UTC</Text>
  <Divider />
  <Row align="baseline" wrap="wrap">
    <Text variant="number-lg" color="default" tabularNums={true}>$12,480</Text>
    <Text variant="number-md" tabularNums={true}>98.6%</Text>
    <Text variant="number-sm" color="success" tabularNums={true}>+14.2%</Text>
    <Text variant="caption" color="tertiary" strikethrough={true} tabularNums={true}>$14,200</Text>
  </Row>
</Col>`,
      },
      {
        id: "semantic-colors",
        labelZh: "语义色与样式修饰",
        labelEn: "Semantic ink palette",
        mdx: `<Col>
  <Row wrap="wrap">
    <Text color="default" weight="semibold">Default</Text>
    <Text color="secondary">Secondary</Text>
    <Text color="tertiary">Tertiary</Text>
    <Text color="success" weight="semibold">Success (+14%)</Text>
    <Text color="warning" weight="semibold">Warning (Pending)</Text>
    <Text color="danger" weight="semibold">Danger (Error)</Text>
    <Text color="info" weight="semibold">Info (Link)</Text>
  </Row>
  <Text italic={true} color="secondary">Supports italic emphasis, strikethrough, and inline **bold** runs.</Text>
</Col>`,
      },
    ],
  },

  {
    tag: "badge",
    groupId: "content-media",
    titleZh: "语义徽章",
    titleEn: "Status pill",
    signature: '<Badge color="secondary|success|danger|warning|info|discovery" variant="soft|solid" pill={false}>',
    summaryZh: "轻量状态标签与分类胶囊；常规元数据优先使用中性 secondary，彩色仅用于明确状态语义。",
    summaryEn: "Compact status and category tag. Prefer neutral `secondary` for metadata and reserve chromatic tones strictly for explicit status semantics.",
    presets: [
      {
        id: "soft-pills",
        labelZh: "柔和语义胶囊",
        labelEn: "Soft semantic pills",
        mdx: `<Col>
  <Title level={3}>Soft Variant (Default)</Title>
  <Row wrap="wrap">
    <Badge color="secondary" pill={true}>Secondary</Badge>
    <Badge color="success" pill={true}>Passed</Badge>
    <Badge color="info" pill={true}>Running</Badge>
    <Badge color="warning" pill={true}>Pending</Badge>
    <Badge color="danger" pill={true}>Failed</Badge>
    <Badge color="discovery" pill={true}>Preview</Badge>
  </Row>
</Col>`,
      },
      {
        id: "solid-badges",
        labelZh: "高对比实心徽章",
        labelEn: "Solid high-contrast",
        mdx: `<Col>
  <Title level={3}>Solid Variant</Title>
  <Row wrap="wrap">
    <Badge color="secondary" variant="solid">Default</Badge>
    <Badge color="success" variant="solid" pill={true}>LIVE</Badge>
    <Badge color="info" variant="solid" pill={true}>v2.0</Badge>
    <Badge color="warning" variant="solid" pill={true}>BETA</Badge>
    <Badge color="danger" variant="solid" pill={true}>CRITICAL</Badge>
    <Badge color="discovery" variant="solid" pill={true}>NEW</Badge>
  </Row>
</Col>`,
      },
    ],
  },

  {
    tag: "markdown",
    groupId: "content-media",
    titleZh: "富文本与引用",
    titleEn: "Rich Markdown",
    signature: "<Markdown>{rawMarkdown}</Markdown> (or natural Restricted MDX prose)",
    summaryZh: "原生渲染 CommonMark 与 GFM：标题、列表、标准 > 引用块、代码块、链接与 [1] [2] 可点击引用角标。",
    summaryEn: "Native CommonMark & GFM renderer supporting headings, lists, standard `>` blockquotes, code fences, links, and non-breaking `[1] [2]` citation badges.",
    presets: [
      {
        id: "prose-citations",
        labelZh: "引用块与多角标",
        labelEn: "Prose, blockquote & citations",
        mdx: `## Architecture Notes

Assistant prose preserves **native text selection**, inline \`compileMdx()\` snippets, links like [Protocol Spec](https://example.org/spec), and clickable citations [1] [2].

> Standard CommonMark blockquotes render natively with a refined leading hairline and secondary ink—no custom callout component needed.

- All 37 semantic primitives remain domain-agnostic [1].
- Every streaming frame diffs cleanly inside one singleton sandbox into minimal 6-op patches [2].`,
      },
      {
        id: "code-and-table",
        labelZh: "代码块与 GFM 表格",
        labelEn: "Code fence & GFM table",
        mdx: `### Pipeline Stages

| Stage | Wire Output | Runtime |
| --- | --- | ---: |
| Compile | Flat \`UIProgramPayload\` | Server |
| Reconcile | Minimal 6-op \`PatchOp[]\` | Singleton JSC |

\`\`\`ts
const { payload } = compileMdx(source, { programId: "demo-1", fallbackMarkdown: text });
\`\`\``,
      },
    ],
  },

  {
    tag: "table",
    groupId: "content-media",
    titleZh: "数据表格",
    titleEn: "Data table",
    signature: '<Table columns={[{ key, label, align }]} rows={[...]} dividers={true} stickyHeader={false} emptyLabel="No rows" />',
    summaryZh: "原生自适应比例数据表，直接平铺于画布，自动等宽对齐数值列并在超宽时启用横向平滑滚动。",
    summaryEn: "Native proportional data table rendered flat on the response canvas with right-aligned tabular numerals, optional sticky headers, and overflow scrolling.",
    presets: [
      {
        id: "proportional-5col",
        labelZh: "五列性能基准表",
        labelEn: "5-column benchmark",
        mdx: `<Table
  dividers={true}
  columns={[
    { key: "region", label: "Region", align: "start" },
    { key: "p50", label: "P50", align: "end" },
    { key: "p99", label: "P99", align: "end" },
    { key: "rps", label: "Req/s", align: "end" },
    { key: "sla", label: "Uptime", align: "end" }
  ]}
  rows={[
    { region: "Tokyo", p50: "14ms", p99: "41ms", rps: "18,420", sla: "99.99%" },
    { region: "Frankfurt", p50: "19ms", p99: "54ms", rps: "15,190", sla: "99.98%" },
    { region: "Oregon", p50: "16ms", p99: "46ms", rps: "21,840", sla: "99.99%" },
    { region: "Singapore", p50: "22ms", p99: "63ms", rps: "12,760", sla: "99.97%" }
  ]}
/>`,
      },
      {
        id: "sticky-and-empty",
        labelZh: "吸顶滚动与空态",
        labelEn: "Sticky header & empty state",
        mdx: `<Col>
  <Table
    dividers={true}
    stickyHeader={true}
    columns={[
      { key: "ver", label: "Release", align: "start" },
      { key: "date", label: "Date", align: "start" },
      { key: "notes", label: "Highlight", align: "start" }
    ]}
    rows={[
      { ver: "v1.7", date: "2026-12", notes: "Native desktop workbench" },
      { ver: "v1.6", date: "2026-11", notes: "Pure native Extended primitives" },
      { ver: "v1.5", date: "2026-10", notes: "Two-level compiler visibility" },
      { ver: "v1.4", date: "2026-09", notes: "updateHostContext RPC" },
      { ver: "v1.3", date: "2026-08", notes: "Dual-axis native charts" },
      { ver: "v1.2", date: "2026-07", notes: "Grouped MapKit routes" },
      { ver: "v1.1", date: "2026-06", notes: "Incremental 6-op tree diff" }
    ]}
  />
  <Table
    columns={[
      { key: "task", label: "Check", align: "start" },
      { key: "status", label: "Status", align: "end" }
    ]}
    rows={[]}
    emptyLabel="No anomalies matched the active filter"
  />
</Col>`,
      },
    ],
  },

  {
    tag: "image",
    groupId: "content-media",
    titleZh: "图片媒体",
    titleEn: "Adaptive image",
    signature: '<Image src="..." alt="..." aspectRatio={1.777} fit="cover|contain" radius="none|sm|md|lg|xl|full" hideOnFailure={false} />',
    summaryZh: "自适应比例图片原语，支持缓存加载、极端比例保护与失败静默折叠（hideOnFailure）。在 Tier-2 宏内额外支持 size 缩略图定宽。",
    summaryEn: "Aspect-ratio-aware image primitive with caching, tap preview, extreme-ratio protection, and `hideOnFailure`. Unlocks `size` inside Tier-2 host macros.",
    presets: [
      {
        id: "ratios",
        labelZh: "16:9 / 1:1 / 2:3 比例",
        labelEn: "Aspect ratios & fit",
        mdx: `<Col>
  <Image src="${MEDIA.coastal}" alt="Coastal Pavilion" aspectRatio={1.777} fit="cover" radius="lg" />
  <Grid columns="md">
    <Col>
      <Text variant="caption" color="secondary">1:1 · cover</Text>
      <Image src="${MEDIA.studio}" alt="Studio Square" aspectRatio={1} fit="cover" radius="md" />
    </Col>
    <Col>
      <Text variant="caption" color="secondary">2:3 · contain</Text>
      <Image src="${MEDIA.camera}" alt="Camera Portrait" aspectRatio={0.67} fit="contain" radius="md" />
    </Col>
  </Grid>
</Col>`,
      },
      {
        id: "failure-isolation",
        labelZh: "失败容错与兜底",
        labelEn: "Failure isolation & fallback",
        mdx: `<Col>
  <Title level={3}>Offline Failure Isolation</Title>
  <Text variant="caption" color="secondary">A broken URL with hideOnFailure collapses invisibly; an explicit fallback renders a subtle placeholder.</Text>
  <Image src="${MEDIA.missing}" alt="Hidden Broken Asset" aspectRatio={1.777} hideOnFailure={true} />
  <Image src="${MEDIA.missing}" alt="Fallback Preview" aspectRatio={2.4} radius="md" fallback="Offline asset unavailable" />
</Col>`,
      },
    ],
  },

  {
    tag: "icon",
    groupId: "content-media",
    titleZh: "语义图标",
    titleEn: "Semantic icon",
    signature: '<Icon name="sparkles|star|plane|train|map-pin|..." color="default|secondary|tertiary|success|warning|danger|info" />',
    summaryZh: "严格 47 个白名单图标名直接映射至原生 SF Symbols，零外部图标字体依赖。在 Tier-2 宏内额外支持 size (xs/sm/md/lg)。",
    summaryEn: "47-icon allowlisted symbol vocabulary mapped directly to native SF Symbols with zero icon-font bundles. Unlocks `size` (`xs|sm|md|lg`) inside Tier-2 macros.",
    presets: [
      {
        id: "palette",
        labelZh: "常用图标矩阵",
        labelEn: "Allowlisted symbol grid",
        mdx: `<Col>
  <Title level={3}>Allowlisted SF Symbols</Title>
  <Row wrap="wrap" align="center">
    <Icon name="sparkles" color="default" />
    <Icon name="star" color="default" />
    <Icon name="check-circle" color="default" />
    <Icon name="warning" color="secondary" />
    <Icon name="plane" color="default" />
    <Icon name="train" color="default" />
    <Icon name="car" color="secondary" />
    <Icon name="map-pin" color="secondary" />
    <Icon name="calendar" color="secondary" />
    <Icon name="clock" color="secondary" />
    <Icon name="globe" color="secondary" />
    <Icon name="trending-up" color="default" />
    <Icon name="search" color="secondary" />
    <Icon name="filter" color="secondary" />
    <Icon name="share" color="secondary" />
    <Icon name="heart" color="secondary" />
  </Row>
</Col>`,
      },
      {
        id: "status-list",
        labelZh: "状态说明行",
        labelEn: "Icon callout rows",
        mdx: `<Col>
  <Row align="center"><Icon name="check-circle" color="default" /><Text>SHA-256 runtime bundle verified</Text></Row>
  <Row align="center"><Icon name="info" color="secondary" /><Text>Adaptive Light and Dark tokens active</Text></Row>
  <Row align="center"><Icon name="warning" color="secondary" /><Text>Step budget caps runaway loops deterministically</Text></Row>
</Col>`,
      },
    ],
  },

  // =========================================================================
  // 3. Interactive & Forms (15)
  // =========================================================================
  {
    tag: "button",
    groupId: "interactive-form",
    titleZh: "按钮",
    titleEn: "Action button",
    signature: '<Button variant="solid|soft|outline|ghost" color="primary|secondary|danger" iconStart="..." pill={false} block={false} loading={false} disabled={false} />',
    summaryZh: "支持声明式 ActionEnvelope 与沙箱 onClick 回调两种触发方式，内置前置图标 iconStart；在 Tier-2 宏内额外开放尾部引导图标 iconEnd。",
    summaryEn: "Supports declarative `ActionEnvelope` triggers, sandbox `onClick` callbacks, and leading `iconStart` symbols. Unlocks trailing `iconEnd` inside Tier-2 host macros.",
    presets: [
      {
        id: "variants",
        labelZh: "样式与状态矩阵",
        labelEn: "Variants & states",
        mdx: `<Col>
  <Title level={3}>Button Variants</Title>
  <Row wrap="wrap">
    <Button variant="solid" color="primary" iconStart="sparkles" label="Primary" action={{ type: \"continue_conversation\", payload: { message: "Primary action triggered" } }} />
    <Button variant="soft" color="secondary" iconStart="copy" label="Soft" action={{ type: \"continue_conversation\", payload: { message: "Soft action triggered" } }} />
    <Button variant="outline" color="primary" iconStart="search" label="Outline" action={{ type: \"continue_conversation\", payload: { message: "Outline action triggered" } }} />
    <Button variant="ghost" color="secondary" iconStart="refresh" label="Ghost" action={{ type: \"continue_conversation\", payload: { message: "Ghost action triggered" } }} />
    <Button variant="solid" color="danger" pill={true} label="Delete" action={{ type: \"continue_conversation\", payload: { message: "Destructive action confirmed" } }} />
  </Row>
  <Divider />
  <Row wrap="wrap">
    <Button variant="solid" color="primary" loading={true} label="Saving" />
    <Button variant="outline" color="secondary" disabled={true} label="Disabled" />
  </Row>
  <Button variant="solid" color="primary" block={true} pill={true} label="Full-Width Primary Action" action={{ type: \"continue_conversation\", payload: { message: "Full-width action confirmed" } }} />
</Col>`,
      },
      {
        id: "interactive-counter",
        labelZh: "响应式计数器",
        labelEn: "Reactive click counter",
        mdx: `const count = signal(1);

<Row justify="between" align="center">
  <Col>
    <Text variant="caption" color="secondary">Live Signal Counter</Text>
    <Text variant="number-lg" color="default" tabularNums={true}>{count.value}</Text>
  </Col>
  <Row align="center">
    <Button variant="outline" color="secondary" pill={true} label="−1" onClick={() => { count.value = Math.max(0, count.value - 1); }} />
    <Button variant="solid" color="primary" pill={true} label="+1" onClick={() => { count.value = count.value + 1; }} />
    <Button variant="ghost" color="secondary" pill={true} label="Reset" onClick={() => { count.value = 1; }} />
  </Row>
</Row>`,
      },
    ],
  },

  {
    tag: "pressable",
    groupId: "interactive-form",
    titleZh: "可点容器",
    titleEn: "Pressable surface",
    signature: '<Pressable onClick={...} action={...} disabled={false} ariaLabel="...">',
    summaryZh: "将任意组合表面转化为可点击交互区域，内置嵌套防重触发保护与无障碍 ariaLabel 支持。",
    summaryEn: "Turns any composed subtree into an interactive hit target with automatic nested double-trigger protection and accessible labeling.",
    presets: [
      {
        id: "selectable-options",
        labelZh: "可切换方案卡",
        labelEn: "Selectable entity cards",
        mdx: `const selected = signal("balanced");

<Col>
  <Pressable ariaLabel="Select Incremental Tree Diff" onClick={() => { selected.value = "fast"; }}>
    <Card variant="default">
      <Row justify="between" align="center">
        <Col>
          <Text weight="semibold">Incremental Tree Diff</Text>
          <Text variant="caption" color="secondary">Minimal 6-op patches inside singleton sandbox</Text>
        </Col>
        <Badge color="secondary" variant={selected.value === "fast" ? "solid" : "soft"} pill={true}>
          {selected.value === "fast" ? "Selected" : "Select"}
        </Badge>
      </Row>
    </Card>
  </Pressable>
  <Pressable ariaLabel="Select Interactive Sandbox" onClick={() => { selected.value = "balanced"; }}>
    <Card variant="default">
      <Row justify="between" align="center">
        <Col>
          <Text weight="semibold">Interactive Sandbox</Text>
          <Text variant="caption" color="secondary">Reactive signals & step-guarded ES2020</Text>
        </Col>
        <Badge color="secondary" variant={selected.value === "balanced" ? "solid" : "soft"} pill={true}>
          {selected.value === "balanced" ? "Selected" : "Select"}
        </Badge>
      </Row>
    </Card>
  </Pressable>
</Col>`,
      },
      {
        id: "declarative-row",
        labelZh: "声明式跳转行",
        labelEn: "Declarative action row",
        mdx: `<Pressable ariaLabel="Open architecture overview" action={{ type: \"continue_conversation\", payload: { message: "Explain the two-tier architecture" } }}>
  <Card variant="soft">
    <Row align="center">
      <Icon name="sparkles" color="secondary" />
      <Col>
        <Text weight="semibold">Explore Two-Tier Architecture</Text>
        <Text variant="caption" color="secondary">Triggers a declarative continue_conversation action</Text>
      </Col>
      <Spacer />
      <Icon name="chevron-right" color="tertiary" />
    </Row>
  </Card>
</Pressable>`,
      },
    ],
  },

  {
    tag: "input",
    groupId: "interactive-form",
    titleZh: "单行输入",
    titleEn: "Text input",
    signature: '<Input value={...} placeholder="..." inputType="text|number|email" invalid={false} disabled={false} onChange={(v) => ...} />',
    summaryZh: "带乐观输入防抖动的单行输入框，支持文本、数字、邮箱类型、聚焦描边与校验错误态。",
    summaryEn: "Cursor-stable single-line field backed by `OptimisticControlState`, supporting `text`, `number`, `email`, focus ring, and `invalid` validation states.",
    presets: [
      {
        id: "controlled-validation",
        labelZh: "受控输入与校验",
        labelEn: "Live validation",
        mdx: `const name = signal("IUIGallery");
const email = signal("team@example.org");
const emailValid = computed(() => email.value.includes("@") && email.value.includes("."));

<Col>
  <Title level={3}>Workspace Settings</Title>
  <Text variant="caption" color="secondary">Project Name</Text>
  <Input value={name.value} onChange={(v) => { name.value = v; }} placeholder="Project name" inputType="text" />
  <Text variant="caption" color="secondary">Contact Email</Text>
  <Input value={email.value} onChange={(v) => { email.value = v; }} placeholder="name@domain.org" inputType="email" invalid={!emailValid.value} />
  <Row justify="between" align="center">
    <Text variant="caption" color={emailValid.value ? "secondary" : "danger"}>
      {emailValid.value ? "Valid format · " + name.value : "Enter a valid email address"}
    </Text>
    <Badge color="secondary" pill={true}>{name.value.length} chars</Badge>
  </Row>
</Col>`,
      },
      {
        id: "number-disabled",
        labelZh: "数字输入与禁用态",
        labelEn: "Number & disabled",
        mdx: `<Row>
  <Input defaultValue="390" placeholder="Viewport width" inputType="number" />
  <Input defaultValue="Read-only" disabled={true} />
</Row>`,
      },
    ],
  },

  {
    tag: "textarea",
    groupId: "interactive-form",
    titleZh: "多行文本",
    titleEn: "Multiline input",
    signature: '<Textarea value={...} rows={3} maxRows={6} autoResize={true} invalid={false} onChange={(v) => ...} />',
    summaryZh: "多行文本编辑原语，支持按内容自动撑高（autoResize / maxRows）与实时字数统计。",
    summaryEn: "Multiline text input supporting automatic height expansion (`autoResize`, `rows`, `maxRows`), validation borders, and reactive binding.",
    presets: [
      {
        id: "auto-resize",
        labelZh: "自适应发布说明",
        labelEn: "Auto-resize notes",
        mdx: `const notes = signal("Verify contrast, spacing rhythm, and native form focus across Light and Dark themes.");

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Release Notes</Title>
    <Badge color="secondary" pill={true}>{notes.value.length} chars</Badge>
  </Row>
  <Textarea
    value={notes.value}
    onChange={(v) => { notes.value = v; }}
    placeholder="Describe changes..."
    rows={3}
    maxRows={6}
    autoResize={true}
  />
</Col>`,
      },
      {
        id: "invalid-disabled",
        labelZh: "校验错误与只读态",
        labelEn: "Invalid & disabled",
        mdx: `<Col>
  <Textarea defaultValue="" placeholder="This field is required" rows={2} invalid={true} />
  <Textarea defaultValue="This review summary is archived and read-only." rows={2} disabled={true} />
</Col>`,
      },
    ],
  },

  {
    tag: "checkbox",
    groupId: "interactive-form",
    titleZh: "复选框",
    titleEn: "Checkbox",
    signature: '<Checkbox checked={...} label="..." lineThrough={false} disabled={false} onChange={(v) => ...} />',
    summaryZh: "复选框原语，在纯 Checkbox 列内自动添加分组细分隔线；支持仅用于待办清单的 lineThrough 划线态。",
    summaryEn: "Selection and task checkbox that auto-divides consecutive checklist rows and supports `lineThrough` specifically for todo checklists.",
    presets: [
      {
        id: "checklist",
        labelZh: "发版待办清单",
        labelEn: "Todo checklist (lineThrough)",
        mdx: `const a = signal(true);
const b = signal(true);
const c = signal(false);
const done = computed(() => (a.value ? 1 : 0) + (b.value ? 1 : 0) + (c.value ? 1 : 0));

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Release Checklist</Title>
    <Badge color="secondary" variant={done.value === 3 ? "solid" : "soft"} pill={true}>{done.value} / 3 done</Badge>
  </Row>
  <Col>
    <Checkbox checked={a.value} onChange={(v) => { a.value = v; }} lineThrough={true} label="Architecture & 37-primitive sync gate passed" />
    <Checkbox checked={b.value} onChange={(v) => { b.value = v; }} lineThrough={true} label="Light & Dark visual snapshots verified" />
    <Checkbox checked={c.value} onChange={(v) => { c.value = v; }} lineThrough={true} label="Update changelog and release notes" />
  </Col>
</Col>`,
      },
      {
        id: "feature-options",
        labelZh: "配置选项勾选",
        labelEn: "Configuration options",
        mdx: `const sso = signal(true);
const audit = signal(false);

<Col>
  <Checkbox checked={sso.value} onChange={(v) => { sso.value = v; }} label="SAML SSO & SCIM Directory (+$120/mo)" />
  <Checkbox checked={audit.value} onChange={(v) => { audit.value = v; }} label="365-Day Audit Retention (+$85/mo)" />
  <Checkbox defaultChecked={true} disabled={true} label="TLS 1.3 Encryption (Included)" />
</Col>`,
      },
    ],
  },

  {
    tag: "radio-group",
    groupId: "interactive-form",
    titleZh: "单选组",
    titleEn: "Radio group",
    signature: '<RadioGroup direction="row|col" options={[{ value, label }]} value={...} onChange={(v) => ...} />',
    summaryZh: "单选控件：水平与垂直方向均采用标准圆形单选指示器，提供清晰的二选一与多选一体验。",
    summaryEn: "Single-choice control with native circular radio indicators across both wrapping horizontal rows (`row`) and grouped vertical lists (`col`).",
    presets: [
      {
        id: "row-chips",
        labelZh: "横向单选行 (row)",
        labelEn: "Horizontal row",
        mdx: `const mode = signal("staged");

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Rollout Cadence</Title>
    <Badge color="secondary" pill={true}>{mode.value}</Badge>
  </Row>
  <RadioGroup
    direction="row"
    value={mode.value}
    onChange={(v) => { mode.value = v; }}
    options={[
      { value: "canary", label: "Canary 5%" },
      { value: "staged", label: "Staged 25%" },
      { value: "global", label: "Global 100%" }
    ]}
  />
</Col>`,
      },
      {
        id: "col-list",
        labelZh: "纵向列表单选 (col)",
        labelEn: "Vertical list",
        mdx: `const delivery = signal("express");

<Col>
  <Title level={3}>Delivery Speed</Title>
  <RadioGroup
    direction="col"
    value={delivery.value}
    onChange={(v) => { delivery.value = v; }}
    options={[
      { value: "standard", label: "Standard Courier (3–5 business days · Free)" },
      { value: "express", label: "Next-Day Express (Arrives tomorrow by 18:00)" },
      { value: "pickup", label: "Studio Pickup (Ready today)" }
    ]}
  />
</Col>`,
      },
    ],
  },

  {
    tag: "tabs",
    groupId: "interactive-form",
    titleZh: "分段标签",
    titleEn: "Segmented tabs",
    signature: '<Tabs options={[{ value, label }]} value={...} block={true} onChange={(v) => ...} />',
    summaryZh: "轻量原生分段切换器：少选项等宽排布，多选项自动启用横向滚动；常搭配条件渲染面板使用。",
    summaryEn: "Native segmented control that distributes compact options equally (`block`) and smoothly scrolls overflowing tab sets.",
    presets: [
      {
        id: "panel-switch",
        labelZh: "分段切换面板",
        labelEn: "Live panel switcher",
        mdx: `const tab = signal("overview");

<Col>
  <Tabs
    block={true}
    value={tab.value}
    onChange={(v) => { tab.value = v; }}
    options={[
      { value: "overview", label: "Overview" },
      { value: "security", label: "Security" },
      { value: "tokens", label: "Tokens" }
    ]}
  />
  {tab.value === "overview" ? (
    <Card variant="soft">
      <Text weight="semibold">Two-Tier Architecture</Text>
      <Text variant="caption" color="secondary">37 pure primitives plus server-inlined host macros with incremental Tree Diff.</Text>
    </Card>
  ) : tab.value === "security" ? (
    <Card variant="soft">
      <Text weight="semibold">Hardened ES2020 Sandbox</Text>
      <Text variant="caption" color="secondary">Blocks 4 dynamic Function constructors, freezes 33 built-ins, and enforces a 50,000-step budget.</Text>
    </Card>
  ) : (
    <Card variant="soft">
      <Text weight="semibold">Adaptive Theme Tokens</Text>
      <Text variant="caption" color="secondary">Semantic ink, surface hierarchy, radii, and contextual spacing adapt across Light and Dark mode.</Text>
    </Card>
  )}
</Col>`,
      },
      {
        id: "scrollable-tabs",
        labelZh: "多标签横向滚动",
        labelEn: "Scrollable multi-tabs",
        mdx: `const region = signal("tokyo");

<Col>
  <Tabs
    value={region.value}
    onChange={(v) => { region.value = v; }}
    options={[
      { value: "tokyo", label: "Tokyo" },
      { value: "zurich", label: "Zurich" },
      { value: "frankfurt", label: "Frankfurt" },
      { value: "oregon", label: "Oregon" },
      { value: "singapore", label: "Singapore" },
      { value: "sydney", label: "Sydney" }
    ]}
  />
  <Text variant="caption" color="secondary">Selected region: {region.value}</Text>
</Col>`,
      },
    ],
  },

  {
    tag: "select",
    groupId: "interactive-form",
    titleZh: "下拉选择器",
    titleEn: "Dropdown select",
    signature: '<Select options={[{ value, label }]} value={...} placeholder="..." searchable={false} clearable={false} onChange={(v) => ...} />',
    summaryZh: "原生下拉选择器：常规模式唤起系统 Menu，searchable 模式打开实时搜索列表，支持 clearable 清空。",
    summaryEn: "Native menu picker with optional `searchable` filter sheet and `clearable` reset action.",
    presets: [
      {
        id: "searchable",
        labelZh: "可搜索与可清空",
        labelEn: "Searchable & clearable",
        mdx: `const region = signal("ap-northeast");

<Col>
  <Title level={3}>Deployment Region</Title>
  <Select
    value={region.value}
    onChange={(v) => { region.value = v; }}
    placeholder="Select a cluster region"
    searchable={true}
    clearable={true}
    options={[
      { value: "ap-northeast", label: "Asia Pacific (Tokyo)" },
      { value: "eu-central", label: "Europe Central (Frankfurt)" },
      { value: "eu-alpine", label: "Switzerland (Zurich)" },
      { value: "us-west", label: "US West (Oregon)" }
    ]}
  />
  <Text variant="caption" color="secondary">Selected value: {region.value || "None"}</Text>
</Col>`,
      },
      {
        id: "standard-menu",
        labelZh: "标准下拉菜单",
        labelEn: "Standard menu",
        mdx: `const currency = signal("JPY");

<Col>
  <Row justify="between" align="center">
    <Text weight="medium">Billing Currency</Text>
    <Badge color="secondary">{currency.value}</Badge>
  </Row>
  <Select
    value={currency.value}
    onChange={(v) => { currency.value = v; }}
    options={[
      { value: "USD", label: "USD · US Dollar ($)" },
      { value: "EUR", label: "EUR · Euro (€)" },
      { value: "JPY", label: "JPY · Japanese Yen (¥)" }
    ]}
  />
</Col>`,
      },
    ],
  },

  {
    tag: "slider",
    groupId: "interactive-form",
    titleZh: "滑动条",
    titleEn: "Range slider",
    signature: '<Slider min={0} max={100} step={1} marks={[...]} value={...} onChange={(v) => ...} />',
    summaryZh: "自定义 4pt 轨道与 20pt 圆形滑块，支持精确值对齐刻度（marks）、离散步进点、RTL 与无障碍调节。",
    summaryEn: "Custom 4pt-track / 20pt-thumb range slider with mathematically value-aligned `marks`, discrete step markers, RTL support, and VoiceOver adjustable actions.",
    presets: [
      {
        id: "budget-marks",
        labelZh: "带刻度席位估算",
        labelEn: "Value-aligned marks",
        mdx: `const seats = signal(18);
const monthly = computed(() => seats.value * 24);

<Col>
  <Row justify="between" align="baseline">
    <Text weight="semibold">Active Seats</Text>
    <Text variant="number-md" color="default" tabularNums={true}>{seats.value} seats · \${monthly.value}/mo</Text>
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
</Col>`,
      },
      {
        id: "decimal-step",
        labelZh: "小数步进调节",
        labelEn: "Discrete step control",
        mdx: `const speed = signal(1.0);

<Col>
  <Row justify="between" align="center">
    <Text weight="medium">Streaming Speed</Text>
    <Badge color="secondary" pill={true}>{speed.value.toFixed(1)}×</Badge>
  </Row>
  <Slider min={0.5} max={2.0} step={0.25} value={speed.value} onChange={(v) => { speed.value = v; }} />
</Col>`,
      },
    ],
  },

  {
    tag: "date-picker",
    groupId: "interactive-form",
    titleZh: "日期选择",
    titleEn: "Date picker",
    signature: '<DatePicker value="YYYY-MM-DD" min="..." max="..." placeholder="..." clearable={true} onChange={(v) => ...} />',
    summaryZh: "单层字段式 ISO-8601 日期选择器，点击弹出原生图形日历浮层，支持 min/max 区间约束与清空。",
    summaryEn: "Single-layer ISO-8601 date field opening a native graphical calendar popover, with optional `min`/`max` bounds and clear button.",
    presets: [
      {
        id: "bounded",
        labelZh: "带范围与清空",
        labelEn: "Bounded & clearable",
        mdx: `const launch = signal("2026-11-15");

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Target Launch Date</Title>
    <Badge color="secondary" pill={true}>{launch.value || "Unset"}</Badge>
  </Row>
  <DatePicker
    value={launch.value}
    onChange={(v) => { launch.value = v; }}
    min="2026-01-01"
    max="2027-12-31"
    placeholder="Select launch date"
    clearable={true}
  />
</Col>`,
      },
      {
        id: "trip-dates",
        labelZh: "起止日期组合",
        labelEn: "Start & end pair",
        mdx: `const start = signal("2026-10-12");
const end = signal("2026-10-18");

<Col>
  <Title level={3}>Schedule Window</Title>
  <DatePicker value={start.value} onChange={(v) => { start.value = v; }} placeholder="Start date" />
  <DatePicker value={end.value} onChange={(v) => { end.value = v; }} min={start.value} placeholder="End date" />
  <Text variant="caption" color="secondary">Selected range: {start.value} → {end.value}</Text>
</Col>`,
      },
    ],
  },

  {
    tag: "loading",
    groupId: "interactive-form",
    titleZh: "加载与骨架",
    titleEn: "Loading & skeleton",
    signature: '<Loading variant="skeleton|spinner" label="..." />',
    summaryZh: "轻量加载态原语，提供骨架占位（skeleton）与旋转指示器（spinner）两种模式。",
    summaryEn: "Lightweight progress indicator supporting `skeleton` placeholder lines and inline `spinner` feedback during async hydration.",
    presets: [
      {
        id: "both-variants",
        labelZh: "指示器与骨架屏",
        labelEn: "Spinner & skeleton",
        mdx: `<Col>
  <Loading variant="spinner" label="Syncing live inventory..." />
  <Divider />
  <Loading variant="skeleton" label="Preparing structured comparison" />
</Col>`,
      },
      {
        id: "toggle-ready",
        labelZh: "交互式状态切换",
        labelEn: "Interactive hydration toggle",
        mdx: `const busy = signal(true);

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Async Data Preview</Title>
    <Button variant="soft" color="primary" pill={true} label={busy.value ? "Resolve" : "Reload"} onClick={() => { busy.value = !busy.value; }} />
  </Row>
  {busy.value ? (
    <Loading variant="skeleton" label="Fetching remote metrics..." />
  ) : (
    <Card variant="soft">
      <Text weight="semibold">Hydration Complete · 37 Primitives Ready</Text>
      <Text variant="caption" color="secondary">P50 latency 14ms · Cache hit ratio 98.4%</Text>
    </Card>
  )}
</Col>`,
      },
    ],
  },

  {
    tag: "popover",
    groupId: "interactive-form",
    titleZh: "气泡弹层",
    titleEn: "Popover",
    signature: '<Popover open={...} onOpenChange={(v) => ...}><PopoverTrigger /><PopoverContent /></Popover>',
    summaryZh: "轻量浮层容器，由 PopoverTrigger 触发并在锚点附近弹出 PopoverContent，支持受控与非受控模式。",
    summaryEn: "Anchored overlay container pairing `PopoverTrigger` and `PopoverContent` in controlled or uncontrolled mode.",
    presets: [
      {
        id: "controlled-popover",
        labelZh: "受控信息气泡",
        labelEn: "Controlled info popover",
        mdx: `const open = signal(false);

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Sandbox Quotas</Title>
    <Popover open={open.value} onOpenChange={(v) => { open.value = v; }}>
      <PopoverTrigger ariaLabel="Show sandbox quota details">
        <Row align="center">
          <Icon name="info" color="secondary" />
          <Text variant="caption" color="secondary" weight="semibold">Limits</Text>
        </Row>
      </PopoverTrigger>
      <PopoverContent side="bottom">
        <Col>
          <Title level={3}>Runtime Guardrails</Title>
          <Text variant="caption" color="secondary">State cap: 8 KB · depth 8 · 128 keys</Text>
          <Text variant="caption" color="secondary">Step budget: 50,000 steps per turn</Text>
          <Button variant="soft" color="primary" label="Close" onClick={() => { open.value = false; }} />
        </Col>
      </PopoverContent>
    </Popover>
  </Row>
  <Text variant="caption" color="secondary">Select "Limits" to open the anchored overlay.</Text>
</Col>`,
      },
      {
        id: "uncontrolled",
        labelZh: "非受控说明浮层",
        labelEn: "Uncontrolled popover",
        mdx: `<Row justify="between" align="center">
  <Text weight="semibold">Incremental Tree Diff</Text>
  <Popover>
    <PopoverTrigger ariaLabel="Learn about incremental tree diff">
      <Badge color="secondary" pill={true}>How it works</Badge>
    </PopoverTrigger>
    <PopoverContent side="top">
      <Text variant="caption">Every streaming generation executes in one pre-warmed sandbox and emits only changed 6-op PatchOp[] deltas.</Text>
    </PopoverContent>
  </Popover>
</Row>`,
      },
    ],
  },

  {
    tag: "popover-trigger",
    groupId: "interactive-form",
    titleZh: "弹层触发器",
    titleEn: "Popover trigger",
    signature: '<PopoverTrigger ariaLabel="...">...</PopoverTrigger>',
    summaryZh: "包裹任意徽章、图标或行内视图作为 Popover 的可点击触发锚点，并提供无障碍 ariaLabel。",
    summaryEn: "Wraps any inline label, icon, or badge as an accessible hit target that toggles its enclosing `Popover`.",
    presets: [
      {
        id: "badge-trigger",
        labelZh: "徽章触发器",
        labelEn: "Badge trigger",
        mdx: `<Row align="center" justify="between">
  <Text weight="medium">Wire Protocol</Text>
  <Popover>
    <PopoverTrigger ariaLabel="Inspect protocol details">
      <Badge color="secondary" pill={true}>v1 · Details</Badge>
    </PopoverTrigger>
    <PopoverContent side="bottom">
      <Text variant="caption">6-op incremental patch stream with strictly monotonic generation numbers.</Text>
    </PopoverContent>
  </Popover>
</Row>`,
      },
      {
        id: "icon-trigger",
        labelZh: "图标标签触发器",
        labelEn: "Icon & label trigger",
        mdx: `<Popover>
  <PopoverTrigger ariaLabel="Show keyboard shortcut tip">
    <Row align="center">
      <Icon name="sparkles" color="secondary" />
      <Text color="default" weight="semibold">Keyboard shortcut tip</Text>
    </Row>
  </PopoverTrigger>
  <PopoverContent side="bottom">
    <Text variant="caption">Press ⌘↩ in the right-hand editor to compile live MDX in-process via JavaScriptCore.</Text>
  </PopoverContent>
</Popover>`,
      },
    ],
  },

  {
    tag: "popover-content",
    groupId: "interactive-form",
    titleZh: "弹层内容",
    titleEn: "Popover content",
    signature: '<PopoverContent side="top|right|bottom|left">...</PopoverContent>',
    summaryZh: "定义 Popover 展开后的浮层内容及期望弹出方位（top / right / bottom / left）。",
    summaryEn: "Defines the anchored popover body and preferred attachment edge (`top`, `right`, `bottom`, `left`).",
    presets: [
      {
        id: "bottom-panel",
        labelZh: "下方详情面板",
        labelEn: "Bottom detail panel",
        mdx: `<Popover>
  <PopoverTrigger ariaLabel="Show cost breakdown">
    <Row align="center">
      <Text weight="semibold">Monthly Cost Breakdown</Text>
      <Icon name="chevron-down" color="secondary" />
    </Row>
  </PopoverTrigger>
  <PopoverContent side="bottom">
    <Col>
      <Title level={3}>Line Items</Title>
      <Row justify="between"><Text variant="caption">Core Seats</Text><Text variant="caption" tabularNums={true}>$432</Text></Row>
      <Row justify="between"><Text variant="caption">Security Add-ons</Text><Text variant="caption" tabularNums={true}>$120</Text></Row>
    </Col>
  </PopoverContent>
</Popover>`,
      },
      {
        id: "top-panel",
        labelZh: "上方摘要面板",
        labelEn: "Top summary panel",
        mdx: `<Popover>
  <PopoverTrigger ariaLabel="Show data source">
    <Badge color="secondary" pill={true}>Data source ↑</Badge>
  </PopoverTrigger>
  <PopoverContent side="top">
    <Text variant="caption" color="secondary">Aggregated from 7 edge clusters over the trailing 24 hours.</Text>
  </PopoverContent>
</Popover>`,
      },
    ],
  },

  {
    tag: "collapsible",
    groupId: "interactive-form",
    titleZh: "折叠展开",
    titleEn: "Collapsible disclosure",
    signature: '<Collapsible title="..." subtitle="..." defaultOpen={false} open={...} onOpenChange={(v) => ...}>...</Collapsible>',
    summaryZh: "原生折叠展开原语，通过 defaultOpen 本地平滑展开/收起规则说明、费用明细或 FAQ，无需编写信号代码，并支持受控 open / onOpenChange。",
    summaryEn: "Native disclosure section for policies, fee breakdowns, and FAQs. Works locally via `defaultOpen` with no signal boilerplate, and supports controlled `open` + `onOpenChange`.",
    presets: [
      {
        id: "uncontrolled-disclosure",
        labelZh: "非受控折叠说明",
        labelEn: "Uncontrolled disclosure",
        mdx: `<Col>
  <Collapsible title="Cancellation & Refund Policy" subtitle="Free cancellation until Oct 15, 18:00" defaultOpen={true}>
    <Text variant="caption" color="secondary">Cancel at least 48 hours before check-in for a full refund to the original payment method.</Text>
    <Text variant="caption" color="secondary">Late changes within 48 hours incur a one-night adjustment fee.</Text>
  </Collapsible>
  <Collapsible title="Included Taxes & Fees" subtitle="All local levies included" defaultOpen={false}>
    <Text variant="caption" color="secondary">Includes municipal accommodation tax ($4.50/night) and VAT (8.1%).</Text>
  </Collapsible>
</Col>`,
      },
      {
        id: "controlled-disclosure",
        labelZh: "受控展开联动",
        labelEn: "Controlled disclosure",
        mdx: `const open = signal(false);

<Col>
  <Row justify="between" align="center">
    <Title level={3}>Controlled Panel</Title>
    <Button variant="outline" color="primary" iconStart="filter" label={open.value ? "Collapse" : "Expand"} onClick={() => { open.value = !open.value; }} />
  </Row>
  <Collapsible title="Advanced Runtime Limits" subtitle={open.value ? "Expanded via signal" : "Collapsed"} open={open.value} onOpenChange={(v) => { open.value = v; }}>
    <Text variant="caption" color="secondary">Max state: 8,192 bytes · depth 8 · 128 keys · 50,000 steps per turn.</Text>
  </Collapsible>
</Col>`,
      },
    ],
  },

  // =========================================================================
  // 4. Extended Primitives (6)
  // =========================================================================
  {
    tag: "chart",
    groupId: "extended",
    titleZh: "原生图表",
    titleEn: "Native chart",
    signature: '<Chart xAxis="..." data={[...]} orientation="vertical|horizontal" stacked={true} series={[{ type: "bar|line|area|pie|scatter", dataKey, label, yAxis? }]} showValues={true} />',
    summaryZh: "基于 Swift Charts 的原生数据可视化原语，支持柱线双轴、横向与堆叠柱图、平滑面积图、散点图、环形占比图及全屏放大预览。",
    summaryEn: "Native Swift Charts primitive supporting dual-axis bar+line, horizontal and stacked bars, smooth area trends, scatter plots, donut pies, and fullscreen inspection.",
    presets: [
      {
        id: "dual-bar-line",
        labelZh: "柱线双轴组合",
        labelEn: "Dual-axis bar + line",
        mdx: `<Chart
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
/>`,
      },
      {
        id: "horizontal-stacked",
        labelZh: "横向堆叠柱图",
        labelEn: "Horizontal stacked bar",
        mdx: `<Chart
  xAxis="region"
  orientation="horizontal"
  stacked={true}
  showValues={true}
  valueSuffix="M"
  data={[
    { region: "North America", core: 42, cloud: 28, services: 14 },
    { region: "Europe", core: 35, cloud: 22, services: 12 },
    { region: "Asia-Pacific", core: 48, cloud: 31, services: 18 },
    { region: "Latin America", core: 18, cloud: 11, services: 6 }
  ]}
  series={[
    { type: "bar", dataKey: "core", label: "Core" },
    { type: "bar", dataKey: "cloud", label: "Cloud" },
    { type: "bar", dataKey: "services", label: "Services" }
  ]}
/>`,
      },
      {
        id: "scatter-distribution",
        labelZh: "散点相关性分布",
        labelEn: "Scatter distribution",
        mdx: `<Chart
  xAxis="latency"
  valueSuffix=" req/s"
  data={[
    { latency: 12, diffOps: 920, fullRender: 410 },
    { latency: 18, diffOps: 880, fullRender: 495 },
    { latency: 25, diffOps: 810, fullRender: 540 },
    { latency: 34, diffOps: 760, fullRender: 610 },
    { latency: 48, diffOps: 690, fullRender: 580 }
  ]}
  series={[
    { type: "scatter", dataKey: "diffOps", label: "Incremental Diff" },
    { type: "scatter", dataKey: "fullRender", label: "Full Re-mount" }
  ]}
/>`,
      },
      {
        id: "area-trend",
        labelZh: "平滑面积趋势",
        labelEn: "Smooth area trend",
        mdx: `<Chart
  xAxis="day"
  showValues={true}
  valueSuffix="k"
  data={[
    { day: "Mon", sessions: 28.4 },
    { day: "Tue", sessions: 31.2 },
    { day: "Wed", sessions: 34.8 },
    { day: "Thu", sessions: 33.1 },
    { day: "Fri", sessions: 39.6 },
    { day: "Sat", sessions: 36.4 }
  ]}
  series={[
    { type: "area", dataKey: "sessions", label: "Active Sessions", color: "#6B7280" }
  ]}
/>`,
      },
      {
        id: "donut-pie",
        labelZh: "环形占比分布",
        labelEn: "Donut breakdown",
        mdx: `<Chart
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
/>`,
      },
    ],
  },

  {
    tag: "map",
    groupId: "extended",
    titleZh: "空间地图",
    titleEn: "Spatial map",
    signature: '<Map crs="wgs84|gcj02" center={[lat, lng]} zoom={13} markers={[...]} routes={[...]} />',
    summaryZh: "原生 MapKit 空间卡片，内置 WGS-84 / GCJ-02 坐标系转换、分组筛选胶囊、连线轨迹与底部地点轮播。",
    summaryEn: "Native MapKit canvas with WGS-84/GCJ-02 transforms, group filter pills, route polylines, and a synchronized bottom place carousel.",
    presets: [
      {
        id: "grouped-walk",
        labelZh: "分组标注与路线",
        labelEn: "Grouped pins & routes",
        mdx: `<Map
  crs="wgs84"
  center={[47.3718, 8.5422]}
  zoom={13}
  markers={[
    { id: "pavilion", title: "Lakeside Glass Pavilion", subtitle: "Steel & timber exhibition hall", lat: 47.3562, lng: 8.5540, group: "Day 1", image: "${MEDIA.coastal}" },
    { id: "museum", title: "Central Museum Wing", subtitle: "Daylight galleries & sculpture court", lat: 47.3702, lng: 8.5485, group: "Day 1", image: "${MEDIA.studio}" },
    { id: "viadukt", title: "Viaduct Design Arches", subtitle: "Adaptive-reuse masonry ateliers", lat: 47.3863, lng: 8.5186, group: "Day 2", image: "${MEDIA.lamp}" }
  ]}
  routes={[
    { group: "Day 1", mode: "line" },
    { group: "Day 2", mode: "line" }
  ]}
/>`,
      },
      {
        id: "single-focus",
        labelZh: "单点居中聚焦",
        labelEn: "Focused location pin",
        mdx: `<Map
  crs="wgs84"
  center={[47.3702, 8.5485]}
  zoom={15}
  markers={[
    { id: "studio", title: "Zurich Design Atelier", subtitle: "Exhibition gallery & reference library", lat: 47.3702, lng: 8.5485, image: "${MEDIA.studio}" }
  ]}
/>`,
      },
    ],
  },

  {
    tag: "svg",
    groupId: "extended",
    titleZh: "矢量图形",
    titleEn: "Vector canvas",
    signature: '<Svg viewBox="0 0 360 120" alt="..." elements={[{ tag: "rect|circle|path|line|polygon|text", ... }]} />',
    summaryZh: "零 XSS 原生 SwiftUI Canvas 矢量渲染器，仅允许 8 个白名单几何标签并自动适配暗色模式墨色。",
    summaryEn: "Zero-XSS native Canvas vector renderer limited to 8 geometry primitives with automatic dark-mode surface and ink inversion.",
    presets: [
      {
        id: "pipeline-diagram",
        labelZh: "编译流水线架构图",
        labelEn: "Pipeline diagram",
        mdx: `<Col>
  <Title level={3}>Two-Tier Compilation Flow</Title>
  <Svg
    viewBox="0 0 360 116"
    alt="Restricted MDX to Native Primitives"
    elements={[
      { tag: "rect", x: 8, y: 20, width: 96, height: 68, rx: 12, fill: "#F3F4F6", stroke: "#334155", strokeWidth: 1.4 },
      { tag: "text", x: 56, y: 48, text: "Restricted", textAnchor: "middle", fontSize: 11, fontWeight: "600", fill: "#0F172A" },
      { tag: "text", x: 56, y: 66, text: "MDX + Macros", textAnchor: "middle", fontSize: 10, fill: "#64748B" },
      { tag: "line", x1: 104, y1: 54, x2: 132, y2: 54, stroke: "#64748B", strokeWidth: 1.5 },
      { tag: "polygon", points: "132,49 140,54 132,59", fill: "#64748B" },
      { tag: "rect", x: 140, y: 16, width: 100, height: 76, rx: 12, fill: "#F3F4F6", stroke: "#0F172A", strokeWidth: 1.6 },
      { tag: "text", x: 190, y: 46, text: "Compiler", textAnchor: "middle", fontSize: 11, fontWeight: "700", fill: "#0F172A" },
      { tag: "text", x: 190, y: 66, text: "Guard + Fold", textAnchor: "middle", fontSize: 10, fill: "#475569" },
      { tag: "line", x1: 240, y1: 54, x2: 266, y2: 54, stroke: "#64748B", strokeWidth: 1.5 },
      { tag: "polygon", points: "266,49 274,54 266,59", fill: "#64748B" },
      { tag: "rect", x: 274, y: 20, width: 78, height: 68, rx: 12, fill: "#F3F4F6", stroke: "#334155", strokeWidth: 1.4 },
      { tag: "text", x: 313, y: 48, text: "37 Native", textAnchor: "middle", fontSize: 11, fontWeight: "600", fill: "#0F172A" },
      { tag: "text", x: 313, y: 66, text: "Primitives", textAnchor: "middle", fontSize: 10, fill: "#64748B" }
    ]}
  />
</Col>`,
      },
      {
        id: "progress-rings",
        labelZh: "矢量进度条",
        labelEn: "Vector progress bar",
        mdx: `<Col>
  <Title level={3}>Vector Progress Track</Title>
  <Svg
    viewBox="0 0 280 24"
    alt="Progress 85%"
    elements={[
      { tag: "rect", x: 0, y: 6, width: 280, height: 12, rx: 6, fill: "#E2E8F0" },
      { tag: "rect", x: 0, y: 6, width: 238, height: 12, rx: 6, fill: "currentColor" },
      { tag: "circle", cx: 238, cy: 12, r: 7, fill: "#FFFFFF", stroke: "currentColor", strokeWidth: 2.5 }
    ]}
  />
  <Text variant="caption" color="secondary">85% · Resolution-independent native Canvas vector rendering.</Text>
</Col>`,
      },
    ],
  },

  {
    tag: "math",
    groupId: "extended",
    titleZh: "数学公式",
    titleEn: "LaTeX math",
    signature: '<Math value="LaTeX" block={true|false} />',
    summaryZh: "零 WebView 原生 LaTeX 数学排版引擎，支持分式、根号、积分、上下标及行内/块级自适应缩放。",
    summaryEn: "Zero-WebView native LaTeX typesetter for fractions, radicals, integrals, superscripts, and inline or display equations.",
    presets: [
      {
        id: "display-math",
        labelZh: "经典块级公式",
        labelEn: "Display equations",
        mdx: `<Col>
  <Title level={3}>Display Equations</Title>
  <Math block={true} value="\\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx = \\sqrt{\\pi}" />
  <Math block={true} value="x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}" />
</Col>`,
      },
      {
        id: "inline-math",
        labelZh: "正文行内公式",
        labelEn: "Inline formulas",
        mdx: `<Text>Mass-energy equivalence <Math block={false} value="E = mc^2" /> and Euler's identity <Math block={false} value="e^{i\\pi} + 1 = 0" /> flow inline with body typography.</Text>`,
      },
    ],
  },

  {
    tag: "progress",
    groupId: "extended",
    titleZh: "进度条",
    titleEn: "Progress meter",
    signature: '<Progress value={78} max={100} label="..." subtext="..." />',
    summaryZh: "原生克制单色胶囊进度条扩展原语，统一使用主题主色填充、等宽百分比读数与自适应软底轨道；顶层自动应用卡片浮层，嵌套在 Card 内时自动扁平化。",
    summaryEn: "Restrained monochrome capsule progress primitive using the theme accent fill, tabular percentage readout, and adaptive soft track. Auto-elevates at root depth and renders flat inside Cards.",
    presets: [
      {
        id: "goal-bar",
        labelZh: "单目标进度条",
        labelEn: "Goal bar",
        mdx: `<Progress
  value={78}
  max={100}
  label="Release Verification Gates"
  subtext="7 of 9 cross-platform conformance checks complete"
/>`,
      },
      {
        id: "multi-track",
        labelZh: "多维度状态进度",
        labelEn: "Multi-track status",
        mdx: `<Col>
  <Progress
    value={100}
    max={100}
    label="Primitive Schema Parity"
    subtext="37 / 37 tags & enums synchronized across Spec, TS, and Swift"
  />
  <Progress
    value={72}
    max={100}
    label="Trip Preparation Checklist"
    subtext="Flights & hotel confirmed · Rail pass pending"
  />
  <Progress
    value={38}
    max={100}
    label="Monthly API Budget Used"
    subtext="$38 of $100 soft threshold"
  />
</Col>`,
      },
    ],
  },

  {
    tag: "timeline",
    groupId: "extended",
    titleZh: "时间轴",
    titleEn: "Timeline",
    signature: '<Timeline title="..." subtitle="..." items={[{ time, step, title, subtitle, description, tags }]} />',
    summaryZh: "原生纵向时间轴与步骤轨扩展原语：含时间刻度时绘制空心圆环与连续竖向细线，并将等宽时间紧邻标题展示；无时间刻度时自动切换为圆形序号徽章。",
    summaryEn: "Native vertical chronology and milestone primitive. Pairs hollow ring rails with inline tabular times beside titles, or switches automatically to circular numbered badges for un-timed step sequences.",
    presets: [
      {
        id: "day-itinerary",
        labelZh: "单日行程时间轴",
        labelEn: "Day itinerary",
        mdx: `<Timeline
  title="Day 1 · Higashiyama Walk"
  subtitle="Paced for early morning light and minimal transit transfers"
  items={[
    {
      time: "08:00",
      title: "Kiyomizu-dera Morning Entry",
      subtitle: "East Kyoto · 15 min taxi from station",
      description: "Arrive ahead of tour coaches for quiet views over the cedar terrace.",
      tags: ["90 min", "Cash entry"]
    },
    {
      time: "10:15",
      title: "Ninenzaka & Sannenzaka Lanes",
      description: "Descend stone-paved alleys toward Yasaka Pagoda with a matcha stop.",
      tags: ["Walkable", "Photo spot"]
    },
    {
      time: "13:00",
      title: "Obanzai Lunch in Gion",
      description: "Seasonal Kyoto home-style small plates along Shirakawa Canal.",
      tags: ["Reservation"]
    },
    {
      time: "17:30",
      title: "Philosopher's Path Sunset Stroll",
      description: "Unwind along the canal walk before dinner near Nanzen-ji.",
      tags: ["45 min"]
    }
  ]}
/>`,
      },
      {
        id: "milestone-steps",
        labelZh: "阶段里程碑步骤",
        labelEn: "Milestone steps",
        mdx: `<Timeline
  title="Two-Tier Integration Checklist"
  subtitle="Ship server-driven UI macros without client releases"
  items={[
    {
      title: "Register Host Macros",
      description: "Define reusable domain cards with defineComposite() over the 37 pure primitives.",
      tags: ["Server", "AST Guarded"]
    },
    {
      title: "Inject Deterministic Prompt Schema",
      description: "Call generateSystemPromptSchema() so macro-only props stay hidden from LLM output.",
      tags: ["SSOT"]
    },
    {
      title: "Inline & Diff Automatically",
      description: "Macros inline into one flat payload executed in the singleton sandbox for 100% incremental Tree Diff.",
      tags: ["Zero Release", "Pure Native"]
    }
  ]}
/>`,
      },
    ],
  },
];
