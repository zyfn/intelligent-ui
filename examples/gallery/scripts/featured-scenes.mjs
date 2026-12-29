import { cases, controls } from "./experience-specs.mjs";

// Curate a short shelf. Each entry reuses the same MDX and entity data as its
// regression fixture. Additional states live behind the scene picker.
export const featuredSections = [
  { id: "commerce", titleZh: "消费决策", titleEn: "Shopping decisions" },
  { id: "editorial", titleZh: "图文阅读", titleEn: "Visual stories" },
];

const source = new Map([...cases, ...controls()].map(c => [c.id, c]));

function feature(titleZh, titleEn, subtitleZh, subtitleEn, choices) {
  const [first, ...rest] = choices.map(([id, labelZh, labelEn]) => {
    const sample = source.get(id);
    if (!sample) throw new Error("Unknown Gallery example " + id);
    return { ...sample, labelZh, labelEn };
  });
  if (rest.some(item => item.family !== first.family)) throw new Error("Mixed scene families for " + titleEn);
  return { ...first, titleZh, titleEn, subtitleZh, subtitleEn, sectionId: first.group, variants: rest };
}

export const featuredScenes = [
  feature("单品推荐", "Product picks", "一件商品，看看封面、卖点与价格如何配合。", "One product with its cover, highlights and price.", [
    ["C01-01", "台灯", "Lamp"], ["C01-03", "长说明", "Long description"], ["C01-05", "精简信息", "Minimal details"],
  ]),
  feature("工作室选品", "Studio essentials", "对比商品名称占一行和预留两行时的价格位置。", "Compare price alignment with natural and two-line titles.", [
    ["C03-90", "预算取舍", "Budget trade-offs"], ["C03-01", "自然换行", "Natural titles"], ["C03-03", "横竖混排", "Mixed ratios"],
  ]),
  feature("选择灯光规格", "Choosing a light", "切换色温，查看当前规格和价格。", "Switch the lamp option and check the active price.", [
    ["C04-01", "三种规格", "Three options"], ["C04-03", "长选项", "Long labels"], ["C04-04", "精确到分", "Decimal prices"],
  ]),
  feature("优惠后付多少", "After discounts", "从预计实付回看标价、优惠和配送费。", "Read the total, then check the discount and delivery fee.", [
    ["C05-01", "满减", "Coupon"], ["C05-05", "优惠待定", "Pending offer"], ["C05-06", "只付运费", "Delivery only"],
  ]),
  feature("预算内的好物", "Within budget", "拖动预算上限，观察结果增减和空状态。", "Change the budget to filter items or reach an empty result.", [
    ["C08-01", "预算筛选", "Filter"], ["C08-05", "暂无匹配", "Empty results"], ["C08-06", "刚好够买", "Exact threshold"],
  ]),
  feature("住宿账单", "A stay, itemised", "分清实际住宿费和到店要准备的钱。", "Separate nightly rates and cleaning from the refundable deposit.", [
    ["C11-01", "两晚", "Two nights"], ["C11-03", "五晚", "Five nights"], ["C11-05", "押金待定", "Deposit pending"],
  ]),
  feature("封面导读", "Cover stories", "从导语进入画面，比较横幅与竖幅中的阅读顺序。", "Compare the reading order around a wide or tall cover.", [
    ["E01-01", "海岸", "Coast"], ["E01-04", "相机", "Camera"], ["E01-05", "无图注", "No caption"],
  ]),
  feature("白天与夜晚", "Day and night", "同样两幅图，看看分隔线如何影响图注归属。", "Compare the same two figures with and without a divider.", [
    ["E02-90", "分组", "Grouped"], ["E02-01", "连续", "Continuous"], ["E02-03", "四幅连读", "Four figures"],
  ]),
  feature("两张图看光线", "Comparing light", "比较统一画幅与保留原图比例的取舍。", "Switch between aligned captions and uncropped subjects.", [
    ["E03-90", "统一画幅", "Matched ratios"], ["E03-01", "原始比例", "Original ratios"], ["E03-06", "全景与竖图", "Wide and tall"],
  ]),
  feature("全景到局部", "Framing details", "对照窗景原图与裁切图，观察取景怎样改变主次。", "Reframe the same window view and track what stays in the scene.", [
    ["E05-01", "湖景", "Lake view"], ["E05-04", "镜头", "Lens"], ["E05-06", "海岸", "Coast"],
  ]),
  feature("在光线消失之前", "Before the light fades", "跟随封面、分节标题和尾图读完一篇短文。", "Follow a story through its cover, chapters and closing image.", [
    ["E13-01", "夜读", "Evening"], ["E13-03", "长文", "Long read"], ["E13-04", "摄影笔记", "Photo notes"],
  ]),
  feature("展开阅读", "Read more", "点开补充段落，再收起回到正文。", "Reveal an extra paragraph, then collapse it to return to the story.", [
    ["E14-01", "短说明", "Brief note"], ["E14-03", "长说明", "Long note"], ["E14-06", "全景", "Panorama"],
  ]),
];
