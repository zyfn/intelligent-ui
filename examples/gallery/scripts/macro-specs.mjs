/**
 * All 4 canonical Tier-2 Composite Extension Macro definitions & curated presets
 * for the IUIGallery workbench `Macros (4)` library.
 *
 * Each item mirrors the exact `GalleryComponentDoc` schema used by `components`
 * (`Primitives · 33`) so SwiftUI renders, documents, and live-compiles Tier-2 macros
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
    titleEn: "Commerce Product Card",
    signature: '<ProductCard id="lamp" />',
    summaryZh:
      "面向电商商品、酒店与景区门票的统一数据分离卡片：模型仅传短 id，版式（顶部 16:9 / 左侧 2:3）、封面图、标签（最多 3 个）、分级等宽价格与主操作按钮全部经 useComponentResult(id) 从服务端三态 componentResults 旁路注入。",
    summaryEn:
      "Unified data-separated commerce card for retail products, hotels, and attractions: models pass only the short id, while layout (16:9 top or 2:3 leading), media, up to 3 tags, tabular price readouts, and CTA actions hydrate via three-state useComponentResult(id).",
    allowedProps: ["id"],
    enumProps: {},
    presets: [
      {
        id: "top-media",
        labelZh: "顶部 16:9 封面",
        labelEn: "Top 16:9 Media",
        componentResults: {
          lamp: {
            status: "resolved",
            state: {
              title: "Linen Studio Desk Lamp",
              subtitle: "Warm 2700K LED · Brushed Brass Stem",
              description: "Diffused linen shade with stepless rotary dimmer crafted for glare-free evening reading.",
              badge: "Editor's Pick",
              tags: ["Dimmable", "USB-C Base", "In Stock"],
              price: { amount: 189, currency: "$", original: 239, promotion: "Studio rate · Save 21%", subtext: "Free 2-day shipping" },
            },
            meta: {
              image: { src: MEDIA.lamp, alt: "Linen Studio Desk Lamp", position: "top" },
              action: { label: "Inspect Specs", message: "Show full dimensions and lighting specs for Linen Studio Desk Lamp" },
            },
          },
        },
        mdx: `<ProductCard id="lamp" />`,
      },
      {
        id: "leading-media",
        labelZh: "左侧 2:3 竖图",
        labelEn: "Leading 2:3 Thumb",
        componentResults: {
          chair: {
            status: "resolved",
            state: {
              title: "Bentwood Lounge Chair",
              subtitle: "White Oak · Natural Boucle Cushion",
              description: "Compact ergonomic frame tuned for small reading corners and minimalist studios.",
              badge: "Fast Ship",
              renderAs: "leading",
              tags: ["FSC Oak", "5-Yr Warranty"],
              price: { amount: 420, currency: "$", original: 495, subtext: "Ships assembled" },
            },
            meta: {
              image: { src: MEDIA.chair, alt: "Bentwood Lounge Chair", position: "leading" },
              action: { label: "View Details", message: "Compare finish options for Bentwood Lounge Chair" },
            },
          },
        },
        mdx: `<ProductCard id="chair" />`,
      },
      {
        id: "equal-height-carousel",
        labelZh: "等高轮播对比",
        labelEn: "Equal-Height Carousel",
        componentResults: {
          lamp: {
            status: "resolved",
            state: {
              title: "Linen Desk Lamp",
              subtitle: "Warm 2700K · Brass",
              badge: "Popular",
              tags: ["Dimmable", "2700K"],
              price: { amount: 189, currency: "$", original: 239 },
            },
            meta: {
              image: { src: MEDIA.lamp, alt: "Linen Desk Lamp" },
              action: { label: "Select", message: "Compare Linen Desk Lamp" },
            },
          },
          espresso: {
            status: "resolved",
            state: {
              title: "Compact Espresso Machine",
              subtitle: "9-Bar PID · Matte Steel",
              badge: "9-Bar",
              tags: ["PID Control", "Dual Steam"],
              price: { amount: 649, currency: "$", subtext: "2-year warranty" },
            },
            meta: {
              image: { src: MEDIA.espresso, alt: "Compact Espresso Machine" },
              action: { label: "Select", message: "Compare Compact Espresso Machine" },
            },
          },
          headphones: {
            status: "resolved",
            state: {
              title: "Acoustic Studio Headphones",
              subtitle: "Open-Back · Planar Driver",
              tags: ["Open-Back", "280g"],
              price: { amount: 329, currency: "$", original: 379 },
            },
            meta: {
              image: { src: MEDIA.headphones, alt: "Acoustic Studio Headphones" },
              action: { label: "Select", message: "Compare Acoustic Studio Headphones" },
            },
          },
        },
        mdx: `<Carousel>
  <ProductCard id="lamp" />
  <ProductCard id="espresso" />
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
      "基于 useComponentResult(id) 三态数据分离的多程交通票据卡：模型仅传工具返回的短 id，承运商、多交通航段/车次、时刻轴、跨日 +Nd、票规明细与虚线票根价格底栏全部从服务端 componentResults 旁路注入。",
    summaryEn:
      "Three-state data-separated multi-modal transit card via useComponentResult(id): models pass only the tool-returned short id, while carrier headers, route segments, tabular times, overnight +Nd offsets, booking details, and the perforated fare stub footer hydrate out-of-band.",
    allowedProps: ["id"],
    enumProps: {},
    presets: [
      {
        id: "two-leg-flight",
        labelZh: "两段中转航班",
        labelEn: "2-Leg Flight Transfer",
        componentResults: {
          "flight-sfo-itm": {
            status: "resolved",
            state: {
              carrierName: "ANA · All Nippon Airways",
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
              bookingDetails: ["2×23kg checked bags · Free date changes"],
              tags: ["2 Checked Bags", "Free Changes", "Wi-Fi"],
              price: { amount: 890, currency: "$", original: 1040, subtext: "Taxes & carrier fees included" },
            },
            meta: {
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
        componentResults: {
          "train-g1450": {
            status: "resolved",
            state: {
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
            },
            meta: {
              action: { label: "查看详情", message: "查看 G1450 车次详情与余票" },
            },
          },
        },
        mdx: `<TransportCard id="train-g1450" />`,
      },
    ],
  },

  // 3. WeatherCard
  {
    tag: "WeatherCard",
    jsxName: "WeatherCard",
    titleZh: "天气实况与趋势视图",
    titleEn: "Weather Forecast View",
    signature: '<WeatherCard id="w1" />',
    summaryZh:
      "基于 useComponentResult(id) 三态数据分离的紧凑天气预报宏：模型仅传工具返回的短 id，整数大字温度、天气图标、自动去重副标题与横向可滚逐小时/多日条带（≥2 项）全部从服务端 componentResults 旁路注入。",
    summaryEn:
      "Three-state data-separated weather forecast card via useComponentResult(id): models pass only the tool-returned short id, while rounded integer hero temperatures, weather artwork, deduplicated sky summary, and scrollable hourly/daily strips (>= 2 slots) hydrate out-of-band.",
    allowedProps: ["id"],
    enumProps: {},
    presets: [
      {
        id: "today-hourly",
        labelZh: "当日逐小时预报",
        labelEn: "Today · Hourly Forecast",
        componentResults: {
          "tokyo-today": {
            status: "resolved",
            state: {
              city: "Tokyo",
              date: "Today",
              condition: "Partly Cloudy",
              temp: "10°C",
              tempRange: "3° – 13°",
              humidity: "48%",
              wind: "8 km/h",
              hourly: [
                { time: "09:00", condition: "Clear", temp: 6, rainProb: "0%" },
                { time: "12:00", condition: "Clear", temp: 10, rainProb: "5%" },
                { time: "15:00", condition: "Partly Cloudy", temp: 13, rainProb: "15%" },
                { time: "18:00", condition: "Light Rain", temp: 9, rainProb: "45%" },
                { time: "21:00", condition: "Light Rain", temp: 7, rainProb: "60%" },
                { time: "00:00", condition: "Cloudy", temp: 5, rainProb: "10%" },
              ],
            },
          },
        },
        mdx: `<WeatherCard id="tokyo-today" />`,
      },
      {
        id: "multi-day-forecast",
        labelZh: "多日横向预报条带",
        labelEn: "Multi-Day Forecast Strip",
        componentResults: {
          "kyoto-6d": {
            status: "resolved",
            state: {
              city: "Kyoto",
              date: "Oct 14 – 19",
              condition: "Partly Cloudy",
              temp: "19°C",
              tempRange: "11° – 21°",
              humidity: "58%",
              wind: "9 km/h",
              daily: [
                { day: "Tue", condition: "Clear", low: 11, high: 21, rainProb: "5%" },
                { day: "Wed", condition: "Partly Cloudy", low: 12, high: 20, rainProb: "15%" },
                { day: "Thu", condition: "Light Rain", low: 13, high: 17, rainProb: "65%" },
                { day: "Fri", condition: "Sunny", low: 10, high: 22, rainProb: "0%" },
                { day: "Sat", condition: "Partly Cloudy", low: 11, high: 23, rainProb: "10%" },
                { day: "Sun", condition: "Light Rain", low: 12, high: 18, rainProb: "45%" },
              ],
            },
          },
        },
        mdx: `<WeatherCard id="kyoto-6d" />`,
      },
      {
        id: "compact-advisory",
        labelZh: "简洁实况头图",
        labelEn: "Compact Current View",
        componentResults: {
          "sf-now": {
            status: "resolved",
            state: {
              city: "San Francisco",
              date: "Today",
              condition: "Coastal Wind",
              temp: "15°C",
              tempRange: "11° – 17°",
              humidity: "74%",
              wind: "22 km/h",
            },
          },
        },
        mdx: `<WeatherCard id="sf-now" />`,
      },
    ],
  },

  // 4. FollowUp
  {
    tag: "FollowUp",
    jsxName: "FollowUp",
    titleZh: "原子追问建议项",
    titleEn: "Follow-Up Suggestion",
    signature: '<FollowUp value="..." query?="..." />',
    summaryZh:
      "单个可流式独立输出的后续追问建议项，采用无边框 ghost 按钮与尾部右箭头，轻触后以 continue_conversation 动作发出 query（默认等于 value）衔接下一轮对话。",
    summaryEn:
      "Atomic streamable follow-up suggestion row rendered as a borderless ghost button with a trailing arrow cue that dispatches continue_conversation with query (or value) on tap.",
    allowedProps: ["value", "query"],
    enumProps: {},
    presets: [
      {
        id: "stacked-suggestions",
        labelZh: "流式后续建议项",
        labelEn: "Stacked Suggestions",
        mdx: `<Col>
  <FollowUp value="Compare boutique stays under $250/night" />
  <Divider />
  <FollowUp value="Show walking map & rail transfer times" />
  <Divider />
  <FollowUp value="Build a rainy-day indoor backup plan" />
</Col>`,
      },
      {
        id: "custom-query-prompts",
        labelZh: "自定义提示词建议",
        labelEn: "Custom Query Prompts",
        mdx: `<Col>
  <FollowUp
    value="Trim total trip budget by 20%"
    query="Recalculate this itinerary with a 20% lower accommodation and dining budget"
  />
  <Divider />
  <FollowUp
    value="Switch short flights to high-speed rail"
    query="Replace all domestic flights in this plan with direct high-speed rail options"
  />
  <Divider />
  <FollowUp
    value="Generate weather-aware packing list"
    query="Create a concise carry-on packing checklist based on this 4-day Kyoto forecast"
  />
</Col>`,
      },
    ],
  },
];
