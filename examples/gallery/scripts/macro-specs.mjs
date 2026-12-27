/**
 * All 7 canonical Tier-2 Composite Extension Macro definitions & curated presets
 * for the IUIGallery workbench `Macros (7)` library.
 *
 * Each item mirrors the exact `GalleryComponentDoc` schema used by `components`
 * (`Primitives · 35`) so SwiftUI renders, documents, and live-compiles Tier-2 macros
 * as first-class inspectable components alongside Tier-1 primitives.
 */
import { MEDIA } from "./gallery-macros.mjs";

export const MACRO_GROUP = {
  id: "macros",
  titleZh: "扩展宏组件",
  titleEn: "Composite Macros",
};

export const MACRO_SPECS = [
  // 1. ProductCard
  {
    tag: "ProductCard",
    jsxName: "ProductCard",
    titleZh: "商品与实体卡片",
    titleEn: "Entity Product Card",
    signature:
      '<ProductCard title="..." subtitle="..." description="..." badge="..." image={{ src, alt, position: "top|leading" }} tags={[...]} price={{ amount, currency, unit, original, promotion, subtext }} action={{ label, url, message }} />',
    summaryZh:
      "基于 Tier-1 原语组合的通用实体卡片，支持顶部 16:9 封面或左侧 2:3 缩略图布局，自动限制最多 3 枚亮点标签并内置等宽价格区与主操作胶囊按钮。",
    summaryEn:
      "Reusable entity card for products, hotels, or venues. Supports top 16:9 hero media or compact leading 2:3 thumbnails, caps tags at 3 for clean visual density, and composes tabular <Price> with a primary pill CTA.",
    allowedProps: [
      "title",
      "subtitle",
      "description",
      "badge",
      "image",
      "imagePosition",
      "tags",
      "highlights",
      "price",
      "action",
    ],
    enumProps: {
      imagePosition: ["top", "leading"],
    },
    presets: [
      {
        id: "top-media",
        labelZh: "顶部 16:9 封面",
        labelEn: "Top 16:9 Media",
        mdx: `<ProductCard
  title="Linen Studio Desk Lamp"
  subtitle="Warm 2700K LED · Brushed Brass Stem"
  description="Diffused linen shade with stepless rotary dimmer crafted for glare-free evening reading."
  badge="Editor's Pick"
  image={{ src: "${MEDIA.lamp}", alt: "Linen Studio Desk Lamp", position: "top" }}
  tags={["Dimmable", "USB-C Base", "In Stock"]}
  price={{ amount: 189, currency: "$", original: 239, promotion: "Studio rate · Save 21%", subtext: "Free 2-day shipping" }}
  action={{ label: "Inspect Specs", message: "Show full dimensions and lighting specs for Linen Studio Desk Lamp" }}
/>`,
      },
      {
        id: "leading-media",
        labelZh: "左侧 2:3 缩略图",
        labelEn: "Leading 2:3 Media",
        mdx: `<ProductCard
  title="Bentwood Lounge Chair"
  subtitle="White Oak · Natural Boucle Cushion"
  description="Compact ergonomic frame tuned for small reading corners and minimalist studios."
  badge="Fast Ship"
  image={{ src: "${MEDIA.chair}", alt: "Bentwood Lounge Chair", position: "leading" }}
  tags={["FSC Oak", "5-Yr Warranty"]}
  price={{ amount: 420, currency: "$", original: 495, subtext: "Ships assembled" }}
  action={{ label: "View Details", message: "Compare finish options for Bentwood Lounge Chair" }}
/>`,
      },
      {
        id: "equal-height-carousel",
        labelZh: "等高轮播对比",
        labelEn: "Equal-Height Carousel",
        mdx: `<Carousel>
  <ProductCard
    title="Linen Desk Lamp"
    subtitle="Warm 2700K · Brass"
    badge="Popular"
    image={{ src: "${MEDIA.lamp}", alt: "Linen Desk Lamp" }}
    tags={["Dimmable", "2700K"]}
    price={{ amount: 189, currency: "$", original: 239 }}
    action={{ label: "Select", message: "Compare Linen Desk Lamp" }}
  />
  <ProductCard
    title="Compact Espresso Machine"
    subtitle="9-Bar PID · Matte Steel"
    badge="9-Bar"
    image={{ src: "${MEDIA.espresso}", alt: "Compact Espresso Machine" }}
    tags={["PID Control", "Dual Steam"]}
    price={{ amount: 649, currency: "$", subtext: "2-year warranty" }}
    action={{ label: "Select", message: "Compare Compact Espresso Machine" }}
  />
  <ProductCard
    title="Acoustic Studio Headphones"
    subtitle="Open-Back · Planar Driver"
    image={{ src: "${MEDIA.headphones}", alt: "Acoustic Studio Headphones" }}
    tags={["Open-Back", "280g"]}
    price={{ amount: 329, currency: "$", original: 379 }}
    action={{ label: "Select", message: "Compare Acoustic Studio Headphones" }}
  />
</Carousel>`,
      },
    ],
  },

  // 2. TransportCard
  {
    tag: "TransportCard",
    jsxName: "TransportCard",
    titleZh: "交通行程票据卡",
    titleEn: "Transit Itinerary Card",
    signature:
      '<TransportCard segments={[{ mode: "flight|train|bus|taxi|ferry", from: { name, time, date }, to: { name, time, date, dayOffset }, duration, tag, details }]} tags={[...]} price={{ amount, currency, unit, subtext }} action={{ label, url, message }} />',
    summaryZh:
      "支持多程联运的航班、高铁、巴士与渡轮票据卡，自动渲染起终点虚线轨迹、跨日 +Nd 角标、最多 3 枚权益标签与底部虚线报价栏。",
    summaryEn:
      "Multi-leg flight, high-speed rail, bus, taxi, or ferry ticket card featuring dashed origin-to-destination tracks, tabular times, overnight +Nd offsets, 3-tag highlight cap, and a dashed pricing footer.",
    allowedProps: ["segments", "tags", "highlights", "price", "action"],
    enumProps: {
      "segments[].mode": ["flight", "train", "bus", "taxi", "ferry"],
    },
    presets: [
      {
        id: "two-leg-flight",
        labelZh: "两段中转航班",
        labelEn: "2-Leg Flight Transfer",
        mdx: `<TransportCard
  segments={[
    {
      mode: "flight",
      from: { name: "San Francisco (SFO)", time: "12:15", date: "Oct 12" },
      to: { name: "Tokyo Haneda (HND)", time: "15:25", date: "Oct 13", dayOffset: 1 },
      duration: "11h 10m",
      tag: "Outbound",
      details: "NH 7 · Boeing 787-9 · Economy Flex"
    },
    {
      mode: "flight",
      from: { name: "Tokyo Haneda (HND)", time: "17:40", date: "Oct 13" },
      to: { name: "Osaka Itami (ITM)", time: "18:50", date: "Oct 13" },
      duration: "1h 10m",
      tag: "Transfer",
      details: "NH 35 · 2h 15m layover · Through-checked bags"
    }
  ]}
  tags={["2 Checked Bags", "Free Changes", "Wi-Fi"]}
  price={{ amount: 890, currency: "$", original: 1040, subtext: "Taxes & carrier fees included" }}
  action={{ label: "Check Seats", message: "Inspect seat map and fare rules for NH 7 + NH 35" }}
/>`,
      },
      {
        id: "direct-rail",
        labelZh: "直达高速铁路",
        labelEn: "Direct High-Speed Rail",
        mdx: `<TransportCard
  segments={[
    {
      mode: "train",
      from: { name: "Tokyo Station", time: "08:33", date: "Oct 14" },
      to: { name: "Kyoto Station", time: "10:44", date: "Oct 14" },
      duration: "2h 11m",
      tag: "Direct",
      details: "Nozomi 17 · Track 16 · Ordinary Reserved Car 7"
    }
  ]}
  tags={["Mount Fuji Window", "Power Outlet", "QR Boarding"]}
  price={{ amount: 14170, currency: "JPY", unit: "/seat", subtext: "Base fare + Shinkansen supplement" }}
  action={{ label: "Book Rail", message: "Show earlier and later Nozomi departures to Kyoto" }}
/>`,
      },
    ],
  },

  // 3. Price
  {
    tag: "Price",
    jsxName: "Price",
    titleZh: "等宽价格排版块",
    titleEn: "Tabular Price Readout",
    signature:
      '<Price amount={189} currency="$|EUR|GBP|JPY|CNY" unit="/night" original={239} promotion="..." subtext="..." />',
    summaryZh:
      "面向金融与电商场景的等宽数字价格块，支持币种自动归一化、整数与小数分级字号、高于现价的原价删除线以及促销与税费说明。",
    summaryEn:
      "Tabular-numeral price display normalizing ISO currency codes (USD/EUR/GBP/JPY/CNY), splitting whole and fractional typography, rendering strikethrough original prices, and supporting promotion and tax notes.",
    allowedProps: ["amount", "currency", "unit", "original", "promotion", "subtext"],
    enumProps: {},
    presets: [
      {
        id: "discount-subtext",
        labelZh: "折扣原价与补充说明",
        labelEn: "Discount + Subtext",
        mdx: `<Card variant="default">
  <Text variant="caption" color="secondary">Member Tier · Flexible Cancellation</Text>
  <Price
    amount={189.5}
    currency="USD"
    original={239}
    unit="/night"
    promotion="Member rate · Save $49.50"
    subtext="Includes 10% local accommodation tax"
  />
</Card>`,
      },
      {
        id: "compact-unit",
        labelZh: "紧凑单位与多币种",
        labelEn: "Compact Unit & Currencies",
        mdx: `<Grid columns="sm">
  <Card variant="soft">
    <Text variant="micro" color="tertiary">United States</Text>
    <Price amount={29} currency="USD" unit="/mo" subtext="Billed monthly" />
  </Card>
  <Card variant="soft">
    <Text variant="micro" color="tertiary">Europe</Text>
    <Price amount={26.95} currency="EUR" unit="/mo" original={32} />
  </Card>
  <Card variant="soft">
    <Text variant="micro" color="tertiary">Japan</Text>
    <Price amount={4200} currency="JPY" unit="/mo" subtext="Tax included" />
  </Card>
  <Card variant="soft">
    <Text variant="micro" color="tertiary">China</Text>
    <Price amount={198} currency="CNY" unit="/月" original={258} />
  </Card>
</Grid>`,
      },
    ],
  },

  // 4. Timeline
  {
    tag: "Timeline",
    jsxName: "Timeline",
    titleZh: "时间轴与步骤轨",
    titleEn: "Chronological Timeline",
    signature:
      '<Timeline title="..." subtitle="..." items={[{ time, step, title, subtitle, description, tags }]} />',
    summaryZh:
      "纵向行程与阶段步骤组件：含时间刻度时使用实心 xs 圆点与竖向连线，无时间刻度时自动切换为序号胶囊徽章。",
    summaryEn:
      "Vertical itinerary and milestone component. Uses crisp solid xs circle markers with vertical dividers for timed schedules, and automatically switches to numbered pill badges for un-timed step sequences.",
    allowedProps: ["title", "subtitle", "items"],
    enumProps: {},
    presets: [
      {
        id: "day-itinerary",
        labelZh: "单日行程时间轴",
        labelEn: "Day Itinerary",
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
        labelEn: "Milestone Steps",
        mdx: `<Timeline
  title="Two-Tier Integration Checklist"
  subtitle="Ship server-driven UI macros without client releases"
  items={[
    {
      title: "Register Host Macros",
      description: "Define reusable domain cards with defineComposite() over the 35 pure primitives.",
      tags: ["Server", "AST Guarded"]
    },
    {
      title: "Inject Deterministic Prompt Schema",
      description: "Call generateSystemPromptSchema() so macro-only props stay hidden from LLM output.",
      tags: ["SSOT"]
    },
    {
      title: "Enable Hybrid Client Negotiation",
      description: "Pass clientCapabilities so upgraded apps resolve prebundled macros at zero bandwidth.",
      tags: ["client-latest", "SHA-256"]
    }
  ]}
/>`,
      },
    ],
  },

  // 5. WeatherCard
  {
    tag: "WeatherCard",
    jsxName: "WeatherCard",
    titleZh: "天气实况与预报卡",
    titleEn: "Weather Forecast Card",
    signature:
      '<WeatherCard city="..." date="..." condition="..." temp="19°C" tempRange="11° – 21°" humidity="58%" wind="9 km/h" daily={[{ day, condition, low, high, rainProb }]} tip="..." />',
    summaryZh:
      "展示城市实况温度、气象条件徽章、湿度/风速指标、多日温差与降水概率列表及穿衣出行建议，自动防止重复度数符号。",
    summaryEn:
      "Displays current conditions, normalized single-degree temperatures, humidity/wind badges, multi-day outlook rows with precipitation probability, and a concise packing advisory.",
    allowedProps: [
      "city",
      "date",
      "condition",
      "temp",
      "tempRange",
      "humidity",
      "wind",
      "daily",
      "tip",
    ],
    enumProps: {},
    presets: [
      {
        id: "multi-day-forecast",
        labelZh: "多日天气预报",
        labelEn: "Multi-Day Forecast",
        mdx: `<WeatherCard
  city="Kyoto"
  date="Oct 14 – 17"
  condition="Partly Cloudy"
  temp="19°C"
  tempRange="11° – 21°"
  humidity="58%"
  wind="9 km/h"
  daily={[
    { day: "Tue", condition: "Clear", low: 11, high: 21, rainProb: "5%" },
    { day: "Wed", condition: "Partly Cloudy", low: 12, high: 20, rainProb: "15%" },
    { day: "Thu", condition: "Light Rain", low: 13, high: 17, rainProb: "65%" },
    { day: "Fri", condition: "Sunny", low: 10, high: 22, rainProb: "0%" }
  ]}
  tip="Crisp mornings and mild afternoons—pack a light overshirt and a compact umbrella for Thursday."
/>`,
      },
      {
        id: "compact-advisory",
        labelZh: "简洁实况与出行提示",
        labelEn: "Compact Advisory",
        mdx: `<WeatherCard
  city="San Francisco"
  date="Today"
  condition="Coastal Fog"
  temp="15°C"
  tempRange="11° – 17°"
  humidity="74%"
  wind="22 km/h"
  tip="Bay gusts pick up after 15:00—bring a windproof shell if walking across the Embarcadero."
/>`,
      },
    ],
  },

  // 6. Progress
  {
    tag: "Progress",
    jsxName: "Progress",
    titleZh: "进度条状态卡",
    titleEn: "Progress Meter Card",
    signature:
      '<Progress value={78} max={100} label="..." subtext="..." color="default|success|warning|danger" />',
    summaryZh:
      "基于原生矢量 Svg 构建的极简进度条卡片，轨道采用深浅色自适应半透明灰，支持 default/success/warning/danger 语义填充。",
    summaryEn:
      "Minimal progress meter built on native vector <Svg> with an adaptive Light/Dark translucent track and semantic fill tones (default, success, warning, danger).",
    allowedProps: ["value", "max", "label", "subtext", "color"],
    enumProps: {
      color: ["default", "success", "warning", "danger"],
    },
    presets: [
      {
        id: "goal-bar",
        labelZh: "单目标进度条",
        labelEn: "Goal Bar",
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
        labelEn: "Multi-Track Status",
        mdx: `<Col>
  <Progress
    value={100}
    max={100}
    color="success"
    label="Primitive Schema Parity"
    subtext="35 / 35 tags & enums synchronized across Spec, TS, and Swift"
  />
  <Progress
    value={72}
    max={100}
    color="default"
    label="Trip Preparation Checklist"
    subtext="Flights & hotel confirmed · Rail pass pending"
  />
  <Progress
    value={38}
    max={100}
    color="warning"
    label="Monthly API Budget Used"
    subtext="$38 of $100 soft threshold"
  />
</Col>`,
      },
    ],
  },

  // 7. FollowUpBar
  {
    tag: "FollowUpBar",
    jsxName: "FollowUpBar",
    titleZh: "细线追问建议栏",
    titleEn: "Hairline Follow-Up Bar",
    signature: '<FollowUpBar items={["...", { label, message }]} />',
    summaryZh:
      "置于回复末尾的细线分隔平铺追问列表，采用无边框 ghost 按钮与尾部右箭头，轻触后以 continue_conversation 动作无缝衔接下一轮对话。",
    summaryEn:
      "Hairline-separated flat follow-up suggestion rows rendered at the end of a response using borderless ghost buttons with trailing arrow cues and continue_conversation actions.",
    allowedProps: ["items"],
    enumProps: {},
    presets: [
      {
        id: "hairline-suggestions",
        labelZh: "细线平铺后续建议",
        labelEn: "Hairline Suggestions",
        mdx: `<FollowUpBar
  items={[
    "Compare boutique stays under $250/night",
    "Show walking map & rail transfer times",
    "Build a rainy-day indoor backup plan"
  ]}
/>`,
      },
      {
        id: "labeled-prompts",
        labelZh: "自定义提示词建议",
        labelEn: "Labeled Action Prompts",
        mdx: `<FollowUpBar
  items={[
    {
      label: "Trim total trip budget by 20%",
      message: "Recalculate this itinerary with a 20% lower accommodation and dining budget"
    },
    {
      label: "Switch short flights to high-speed rail",
      message: "Replace all domestic flights in this plan with direct high-speed rail options"
    },
    {
      label: "Generate weather-aware packing list",
      message: "Create a concise carry-on packing checklist based on this 4-day Kyoto forecast"
    }
  ]}
/>`,
      },
    ],
  },
];
