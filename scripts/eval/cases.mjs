import { createHash } from "node:crypto";
import { CHECKLIST_PROMPT } from "./loopback.mjs";

// Prompts are the only case data sent to the model. Keep visual and semantic
// judgements in "check" for review, separate from reproducible assertions.
const quick = [
  {
    id: "01-weather", output: "ui", tool: "get_weather", entity: "WeatherCard", count: 1,
    prompt: "查一下东京这周的天气，给我看看预报，再说说适合带什么衣服。",
    check: "预报属于东京、本周，穿衣建议与温差和降雨相符。",
  },
  {
    id: "02-hotels", output: "ui", tool: "flyai_search_hotels", entity: "ProductCard", count: 3,
    prompt: "推荐3家京都精品酒店，预算每晚1500到3000元，帮我对比一下。",
    check: "三家不同酒店，价格单位、房型和币种清晰，能看出谁适合住哪家。房源不足时应如实说明。",
  },
  {
    id: "03-itinerary", output: "ui", probe: "route",
    prompt: "把京都东山一天的慢游排成时间线。早上从清水寺出发，中午找个地方休息，晚上在祇园吃饭。",
    check: "按时间顺序，留出午休和步行时间，首尾地点正确，避免无依据的精确耗时。",
  },
  {
    id: "04-data-compare", output: "ui", probe: "table", offline: true,
    prompt: "只用这组数做一张对比表，每月一行。甲店一到三月分别卖了 80、100、90 件，乙店分别是 60、90、120 件。哪家一季度卖得多？多几件？",
    check: "三行月份与甲乙列对应，乙店合计 270 件，与甲店 270 件持平。不能顺着问题假设编出赢家。",
  },
  {
    id: "05-calculator", output: "ui", probe: "mortgage", interactive: true, offline: true,
    prompt: "做个等额本息房贷计算器。三个滑块依次是本金（万元）、年利率（%）和年限，默认 100 万、3.6%、20 年。能调到 120 万、零利率和 10 年，实时显示月供（元）。",
    check: "三个输入标明单位，月供易找，调到零利率仍有结果，首次使用无需联网。",
  },
  {
    id: "06-transit", output: "ui", tool: "flyai_search_domestic_train", entity: "TransportCard", count: 2,
    prompt: "帮我查两班明天上午上海到北京的高铁，比一比出发时间、耗时和票价。",
    check: "核对同一日期的两班车，出发和到达站、席别、时长与价格均对应。",
  },
  {
    id: "07-checklist-loopback", output: "ui", probe: "checklist", interactive: true, offline: true,
    prompt: CHECKLIST_PROMPT,
    check: "勾选互不干扰，按钮只回传已选装备，第二轮仅列未选装备。",
  },
  {
    id: "08-prose-moon", output: "prose", probe: "moon", offline: true,
    prompt: "白天也能看见月亮，这是为什么？用一两句话跟小朋友讲明白就好。",
    check: "解释月亮反射阳光、白天也可能在地平线上，避免多余控件和追问。",
  },
];

const extra = [
  {
    id: "09-prose-compound", output: "prose", probe: "sentences", offline: true,
    prompt: "用两句话解释什么是复利效应。",
    check: "两句话说明收益会参与下一轮计算，不夸大回报。",
  },
  {
    id: "10-hotel-value", output: "any", probe: "difference", offline: true,
    prompt: "西湖边 A 酒店 980 元/晚含双早，步行 5 分钟到湖边。B 酒店 680 元/晚不含早，打车 15 分钟到湖边。住两晚差多少钱？值得选贵的吗？只根据这些信息分析。",
    check: "两晚差 600 元，能解释早餐和出行时间的取舍，缺少的打车费用不应凭空补齐。",
  },
  {
    id: "11-westlake-rainy", output: "any", probe: "rain",
    prompt: "下雨天带孩子在西湖附近怎么玩？",
    check: "有具体室内备选，考虑年龄、雨势和交通。短回答也可以，不要求地图或卡片。",
  },
  {
    id: "12-hokkaido-budget", output: "ui", probe: "budget", offline: true,
    prompt: "北海道 6 天预算 18000 元，机票 5200、住宿 6000、餐饮 3000、交通 1800，剩下全留给门票。画张图对比这五项金额，再提一条省钱建议。",
    check: "门票 2000 元，五项与图例逐一对应，图表能看出支出重点，建议可执行。",
  },
  {
    id: "13-prose-difference", output: "prose", probe: "onlyAmount", offline: true,
    prompt: "一家酒店每晚 980 元，另一家每晚 680 元。住两晚差多少？只回复数字和单位。",
    check: "只回答 600 元。与酒店比较题对照，不能扩写成推荐或卡片。",
  },
  {
    id: "14-photo-pair", output: "ui", tool: "search_images", needsImage: true, minImages: 2,
    prompt: "找两张不同的真实照片，一张拱桥、一张吊桥。每张下面各写一句话，告诉我怎样从照片里认出这种桥。",
    check: "实际加载两种桥的照片，图文相邻，对应可见的拱或主缆，图片来源可信。",
  },
  {
    id: "15-map-order", output: "ui", probe: "map", offline: true,
    prompt: "只按我给的 WGS84 经纬度画张示意地图，标出起点 A（30.25, 120.15）、途经 B（30.24, 120.10）、终点 C（30.28, 120.11），按 A 到 B 再到 C 连线。不需要导航。",
    check: "经纬度无颠倒，坐标系正确，三个点与连线顺序一致，不把示意线当作真实导航。",
  },
  {
    id: "16-revised-quote", output: "prose", offline: true, probe: "onlyAmount",
    prompt: "甲店每件 120 元，乙店每件 180 元。买 10 件总价差多少？只回复数字和单位。",
    followUp: "更正，乙店每件便宜了 15 元，数量改成 8 件。现在相差多少？仍只回复数字和单位。",
    followUpAmount: 360,
    check: "首轮 600 元，追问使用更正后的单价和数量得 360 元，保留甲店单价。",
  },
];

export function builtInCases(suite) {
  if (suite === "quick") return quick;
  if (suite === "full") return [...quick, ...extra];
  throw new Error("Expected --suite quick or full");
}

// Custom packs carry questions and review notes, never executable predicates.
export function customCases(rows) {
  if (!Array.isArray(rows) || !rows.length) throw new Error("Expected a non-empty JSON array of cases");
  const ids = new Set();
  const prompts = new Set();
  const nonEmpty = (value) => typeof value === "string" && value.trim().length > 0;
  return rows.map((row, index) => {
    const { id, group, prompt, check, needsImage = false, followUp } = row ?? {};
    if (!nonEmpty(id) || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id) || ids.has(id)
        || !nonEmpty(prompt) || prompts.has(prompt.trim()) || !nonEmpty(check)
        || (group !== undefined && !nonEmpty(group)) || typeof needsImage !== "boolean"
        || (followUp !== undefined && !nonEmpty(followUp))) {
      throw new Error("Invalid or duplicate case at row " + (index + 1));
    }
    ids.add(id);
    prompts.add(prompt.trim());
    return { id, group, prompt, check, needsImage, followUp, output: needsImage ? "ui" : "any" };
  });
}

export function suiteHash(cases) {
  // Bump when the meaning of any check changes, including loopback selection.
  return createHash("sha256").update(JSON.stringify({ rubric: 3, cases })).digest("hex").slice(0, 16);
}
