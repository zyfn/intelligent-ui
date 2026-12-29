/**
 * All 5 canonical Tier-2 Composite Extension Macro definitions & curated presets
 * for the IUIGallery workbench `Macros (5)` library.
 *
 * Each item mirrors the exact `GalleryComponentDoc` schema used by `components`
 * (`Primitives · 37`) so SwiftUI renders, documents, and live-compiles Tier-2 macros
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
      '<ProductCard id="lamp" reason="..." badge="..." imagePosition="top|leading" />',
    summaryZh:
      "基于数据分离架构的实体卡片宏：模型仅传短 id 与可选推荐理由/角标/版式，真实标题、16:9 或 2:3 封面图、最多 3 枚胶囊标签、<Price> 分级等宽价格与跳转链接全部由服务端经 constants.__byId 旁路注入。",
    summaryEn:
      "Data-separated entity card macro: models pass only a short id plus optional reason, badge, and imagePosition, while verified media, up to 3 pill tags, <Price> readouts, and actions hydrate out-of-band from constants.__byId.",
    allowedProps: ["id", "reason", "badge", "imagePosition"],
    enumProps: {
      imagePosition: ["top", "leading"],
    },
    presets: [
      {
        id: "top-media",
        labelZh: "顶部 16:9 封面",
        labelEn: "Top 16:9 Media",
        constants: {
          __byId: {
            lamp: {
              title: "Linen Studio Desk Lamp",
              subtitle: "Warm 2700K LED · Brushed Brass Stem",
              description: "Diffused linen shade with stepless rotary dimmer crafted for glare-free evening reading.",
              badge: "Editor's Pick",
              image: { src: MEDIA.lamp, alt: "Linen Studio Desk Lamp", position: "top" },
              tags: ["Dimmable", "USB-C Base", "In Stock"],
              price: { amount: 189, currency: "$", original: 239, promotion: "Studio rate · Save 21%", subtext: "Free 2-day shipping" },
              action: { label: "Inspect Specs", message: "Show full dimensions and lighting specs for Linen Studio Desk Lamp" },
            },
          },
        },
        mdx: `<ProductCard
  id="lamp"
  badge="Editor's Pick"
  reason="Diffused linen shade with stepless rotary dimmer crafted for glare-free evening reading."
/>`,
      },
      {
        id: "leading-media",
        labelZh: "左侧 2:3 竖图",
        labelEn: "Leading 2:3 Thumb",
        constants: {
          __byId: {
            chair: {
              title: "Bentwood Lounge Chair",
              subtitle: "White Oak · Natural Boucle Cushion",
              description: "Compact ergonomic frame tuned for small reading corners and minimalist studios.",
              badge: "Fast Ship",
              image: { src: MEDIA.chair, alt: "Bentwood Lounge Chair", position: "leading" },
              tags: ["FSC Oak", "5-Yr Warranty"],
              price: { amount: 420, currency: "$", original: 495, subtext: "Ships assembled" },
              action: { label: "View Details", message: "Compare finish options for Bentwood Lounge Chair" },
            },
          },
        },
        mdx: `<ProductCard
  id="chair"
  badge="Fast Ship"
  imagePosition="leading"
  reason="Compact ergonomic frame tuned for small reading corners and minimalist studios."
/>`,
      },
      {
        id: "equal-height-carousel",
        labelZh: "等高轮播对比",
        labelEn: "Equal-Height Carousel",
        constants: {
          __byId: {
            lamp: {
              title: "Linen Desk Lamp",
              subtitle: "Warm 2700K · Brass",
              badge: "Popular",
              image: { src: MEDIA.lamp, alt: "Linen Desk Lamp" },
              tags: ["Dimmable", "2700K"],
              price: { amount: 189, currency: "$", original: 239 },
              action: { label: "Select", message: "Compare Linen Desk Lamp" },
            },
            espresso: {
              title: "Compact Espresso Machine",
              subtitle: "9-Bar PID · Matte Steel",
              badge: "9-Bar",
              image: { src: MEDIA.espresso, alt: "Compact Espresso Machine" },
              tags: ["PID Control", "Dual Steam"],
              price: { amount: 649, currency: "$", subtext: "2-year warranty" },
              action: { label: "Select", message: "Compare Compact Espresso Machine" },
            },
            headphones: {
              title: "Acoustic Studio Headphones",
              subtitle: "Open-Back · Planar Driver",
              image: { src: MEDIA.headphones, alt: "Acoustic Studio Headphones" },
              tags: ["Open-Back", "280g"],
              price: { amount: 329, currency: "$", original: 379 },
              action: { label: "Select", message: "Compare Acoustic Studio Headphones" },
            },
          },
        },
        mdx: `<Carousel>
  <ProductCard id="lamp" badge="Popular" />
  <ProductCard id="espresso" badge="9-Bar" />
  <ProductCard id="headphones" />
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
    signature: '<TransportCard id="f1" />',
    summaryZh:
      "基于数据分离架构的多程交通票据卡：模型仅传工具返回的短 id，航段/车次、站点虚线轨、大号等宽时刻、跨日 +Nd 标记、票价与预订链接全部由服务端经 constants.__byId 旁路注入。",
    summaryEn:
      "Data-separated multi-leg flight, rail, bus, taxi, or ferry ticket card: models pass only the tool-returned short id, while route segments, tabular times, overnight +Nd offsets, fares, and booking links hydrate out-of-band from constants.__byId.",
    allowedProps: ["id"],
    enumProps: {},
    presets: [
      {
        id: "two-leg-flight",
        labelZh: "两段中转航班",
        labelEn: "2-Leg Flight Transfer",
        constants: {
          __byId: {
            "flight-sfo-itm": {
              segments: [
                {
                  mode: "flight",
                  from: { name: "San Francisco (SFO)", time: "12:15", date: "Oct 12" },
                  to: { name: "Tokyo Haneda (HND)", time: "15:25", date: "Oct 13", dayOffset: 1 },
                  duration: "11h 10m",
                  tag: "Outbound",
                  details: "NH 7 · Boeing 787-9 · Economy Flex",
                },
                {
                  mode: "flight",
                  from: { name: "Tokyo Haneda (HND)", time: "17:40", date: "Oct 13" },
                  to: { name: "Osaka Itami (ITM)", time: "18:50", date: "Oct 13" },
                  duration: "1h 10m",
                  tag: "Transfer",
                  details: "NH 35 · 2h 15m layover · Through-checked bags",
                },
              ],
              tags: ["2 Checked Bags", "Free Changes", "Wi-Fi"],
              price: { amount: 890, currency: "$", original: 1040, subtext: "Taxes & carrier fees included" },
              action: { label: "Check Seats", message: "Inspect seat map and fare rules for NH 7 + NH 35" },
            },
          },
        },
        mdx: `<TransportCard id="flight-sfo-itm" />`,
      },
      {
        id: "direct-rail",
        labelZh: "直达高速铁路",
        labelEn: "Direct High-Speed Rail",
        constants: {
          __byId: {
            "train-g1450": {
              segments: [
                {
                  mode: "train",
                  from: { name: "上海虹桥", time: "06:08" },
                  to: { name: "南京南", time: "07:38" },
                  duration: "1小时30分",
                  details: "G1450 · 二等座",
                },
              ],
              price: { amount: 141, currency: "¥", subtext: "二等座" },
              action: { label: "查看详情", message: "查看 G1450 车次详情与余票" },
            },
          },
        },
        mdx: `<TransportCard id="train-g1450" />`,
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

  // 4. WeatherCard
  {
    tag: "WeatherCard",
    jsxName: "WeatherCard",
    titleZh: "天气实况与趋势视图",
    titleEn: "Weather Forecast View",
    signature:
      '<WeatherCard city="..." date="..." condition="..." temp="19°C" tempRange="11° – 21°" humidity="58%" wind="9 km/h" hourly={[{ time, condition, temp, rainProb }]} daily={[{ day, condition, low, high, rainProb }]} />',
    summaryZh:
      "紧凑卡片式天气实况与预报宏：整数化大字温度与右侧全彩天气图标、自动去重状态副标题，仅在提供 ≥2 时段/天数时渲染横向可滚逐小时或多日预报条带。",
    summaryEn:
      "Compact elevated weather card featuring a rounded integer hero temperature, deduplicated sky summary, right-aligned custom weather artwork, and a horizontally scrollable hourly or multi-day strip rendered only for >= 2 slots.",
    allowedProps: [
      "city",
      "date",
      "condition",
      "temp",
      "tempRange",
      "humidity",
      "wind",
      "hourly",
      "daily",
      "tip",
    ],
    enumProps: {},
    presets: [
      {
        id: "today-hourly",
        labelZh: "当日逐小时预报",
        labelEn: "Today · Hourly Forecast",
        mdx: `<WeatherCard
  city="Tokyo"
  date="Today"
  condition="Partly Cloudy"
  temp="10°C"
  tempRange="3° – 13°"
  humidity="48%"
  wind="8 km/h"
  hourly={[
    { time: "09:00", condition: "Clear", temp: 6, rainProb: "0%" },
    { time: "12:00", condition: "Clear", temp: 10, rainProb: "5%" },
    { time: "15:00", condition: "Partly Cloudy", temp: 13, rainProb: "15%" },
    { time: "18:00", condition: "Light Rain", temp: 9, rainProb: "45%" },
    { time: "21:00", condition: "Light Rain", temp: 7, rainProb: "60%" },
    { time: "00:00", condition: "Cloudy", temp: 5, rainProb: "10%" }
  ]}
/>`,
      },
      {
        id: "multi-day-forecast",
        labelZh: "多日横向预报条带",
        labelEn: "Multi-Day Forecast Strip",
        mdx: `<WeatherCard
  city="Kyoto"
  date="Oct 14 – 19"
  condition="Partly Cloudy"
  temp="19°C"
  tempRange="11° – 21°"
  humidity="58%"
  wind="9 km/h"
  daily={[
    { day: "Tue", condition: "Clear", low: 11, high: 21, rainProb: "5%" },
    { day: "Wed", condition: "Partly Cloudy", low: 12, high: 20, rainProb: "15%" },
    { day: "Thu", condition: "Light Rain", low: 13, high: 17, rainProb: "65%" },
    { day: "Fri", condition: "Sunny", low: 10, high: 22, rainProb: "0%" },
    { day: "Sat", condition: "Partly Cloudy", low: 11, high: 23, rainProb: "10%" },
    { day: "Sun", condition: "Light Rain", low: 12, high: 18, rainProb: "45%" }
  ]}
/>`,
      },
      {
        id: "compact-advisory",
        labelZh: "简洁实况头图",
        labelEn: "Compact Current View",
        mdx: `<WeatherCard
  city="San Francisco"
  date="Today"
  condition="Coastal Wind"
  temp="15°C"
  tempRange="11° – 17°"
  humidity="74%"
  wind="22 km/h"
/>`,
      },
    ],
  },

  // 5. FollowUpBar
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
